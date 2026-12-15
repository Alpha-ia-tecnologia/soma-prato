import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { EventEmitter, once } from 'node:events'
import type { Hono } from 'hono'
import { z } from 'zod'
import { ajustarZpl, ImpressoraZ, zplTeste, ZPL_CALIBRAR, type EstadoImpressora, type Impressora } from '../shared/impressora.ts'
import { tem, type Usuario } from './auth.ts'
import { agora, auditar, gravarConfig, json, lerConfig, transacao, type Banco } from './db.ts'
import { analiseServidor, aprovacoes } from './estado.ts'
import { corpo, Erro, exigir, type Vars } from './http.ts'

export const impressoras = (db: Banco): Promise<Impressora[]> => lerConfig(db, 'impressoras', [])

/** O agente que não aparece há mais que isso é dado como desligado. */
const OFFLINE_MS = 60_000
/** Um envio que não terminou nesse tempo é dado como falho: o agente caiu no meio. */
const ENVIO_MS = 120_000
const ESPERA_MS = 20_000

export type SituacaoTrabalho = 'na_fila' | 'pausado' | 'enviando' | 'enviado' | 'impresso' | 'falhou' | 'cancelado'
export type Trabalho = {
  id: string; criado: string; usuario: string; impressoraId: string; impressaoId: string | null; tipo: 'etiqueta' | 'teste' | 'calibrar'
  descricao: string; copias: number; situacao: SituacaoTrabalho; erro: string | null; atualizado: string
}
type LinhaTrabalho = { id: string; criado: string; usuario: string; impressora_id: string; impressao_id: string | null; tipo: Trabalho['tipo']; descricao: string; zpl: string; copias: number; situacao: SituacaoTrabalho; erro: string | null; atualizado: string }
const trabalhoDe = (r: LinhaTrabalho): Trabalho => ({
  id: r.id, criado: r.criado, usuario: r.usuario, impressoraId: r.impressora_id, impressaoId: r.impressao_id, tipo: r.tipo,
  descricao: r.descricao, copias: r.copias, situacao: r.situacao, erro: r.erro, atualizado: r.atualizado,
})

/** O que o agente informa de cada impressora. */
const EstadoZ = z.object({
  situacao: z.enum(['pronta', 'sem-etiqueta', 'tampa-aberta', 'sem-ribbon', 'pausada', 'temperatura', 'desconectada', 'enviado']),
  detalhe: z.string().max(300).nullable(),
  estado: z.object({ semEtiqueta: z.boolean(), pausada: z.boolean(), tampaAberta: z.boolean(), semRibbon: z.boolean(), pendentes: z.number(), restantes: z.number(), temperatura: z.boolean() }).nullable(),
})
const DescobertaZ = z.object({ conexao: z.enum(['rede', 'sistema']), endereco: z.string().max(120), nome: z.string().max(120), modelo: z.string().max(120).nullable() })
type InfoAgente = { impressoras?: Record<string, z.infer<typeof EstadoZ> & { em: string }>; descobertas?: (z.infer<typeof DescobertaZ> & { em: string })[]; descobrir?: boolean; versao?: string; sistema?: string }
type LinhaAgente = { id: string; nome: string; criado: string; visto_em: string | null; info: string }

export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex')
const online = (visto: string | null): boolean => Boolean(visto && Date.now() - Date.parse(visto) < OFFLINE_MS)

/** Estado ao vivo das impressoras, como o último contato do agente informou (RF-60, RF-61). */
export async function estadoImpressoras(db: Banco): Promise<Record<string, EstadoImpressora>> {
  const agentes = new Map((await db.todos<LinhaAgente>('SELECT * FROM agentes')).map((a) => [a.id, a]))
  return Object.fromEntries((await impressoras(db)).map((imp) => {
    const a = imp.agenteId ? agentes.get(imp.agenteId) : undefined
    const vivo = online(a?.visto_em ?? null)
    const e = a ? json<InfoAgente>(a.info).impressoras?.[imp.id] : undefined
    const r: EstadoImpressora = !a
      ? { situacao: 'desconectada', detalhe: 'Nenhum agente de impressão ligado a esta impressora.', em: null, agenteOnline: false, estado: null }
      : !vivo
        ? { situacao: 'desconectada', detalhe: `O computador da impressora ("${a.nome}") não responde${a.visto_em ? ` desde ${new Date(a.visto_em).toLocaleString('pt-BR')}` : ''}.`, em: a.visto_em, agenteOnline: false, estado: null }
        : e
          ? { situacao: e.situacao, detalhe: e.detalhe, em: e.em, agenteOnline: true, estado: e.estado }
          : { situacao: 'desconectada', detalhe: 'O agente ainda não informou o estado desta impressora.', em: null, agenteOnline: true, estado: null }
    return [imp.id, r]
  }))
}

const aviso = new EventEmitter()
aviso.setMaxListeners(0)

/** Põe um trabalho na fila. O ZPL recebe a escuridão, o método e o deslocamento da impressora (RF-59). */
export async function enfileirar(db: Banco, d: { usuario: Usuario; impressoraId: string; impressaoId: string | null; tipo: Trabalho['tipo']; descricao: string; zpl: string; copias: number; jaAjustado?: boolean }): Promise<Trabalho> {
  const imp = (await impressoras(db)).find((i) => i.id === d.impressoraId)
  if (!imp || !imp.ativa) throw new Erro(404, 'Impressora não encontrada ou desativada.')
  if (imp.unidadeId && d.usuario.unidades.length && !d.usuario.unidades.includes(imp.unidadeId) && !tem(d.usuario, 'admin')) throw new Erro(403, 'Esta impressora é de outra unidade.')
  if (!imp.agenteId) throw new Erro(400, 'Esta impressora não tem um agente de impressão. Configure em Ajustes.')
  const zpl = d.tipo === 'calibrar' || d.jaAjustado ? d.zpl : ajustarZpl(d.zpl, imp)
  const id = randomUUID()
  const em = agora()
  await db.rodar('INSERT INTO trabalhos (id, criado, usuario, impressora_id, impressao_id, tipo, descricao, zpl, copias, situacao, erro, atualizado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id, em, d.usuario.nome, imp.id, d.impressaoId, d.tipo, d.descricao.slice(0, 200), zpl, d.copias, 'na_fila', null, em)
  aviso.emit('trabalho')
  return trabalhoDe((await db.um<LinhaTrabalho>('SELECT * FROM trabalhos WHERE id = ?', id))!)
}

/** Passa a situação do trabalho para a impressão do histórico (RF-63). */
async function sincronizar(db: Banco, trabalhoId: string): Promise<void> {
  const t = await db.um<{ impressao_id: string | null; situacao: SituacaoTrabalho }>('SELECT impressao_id, situacao FROM trabalhos WHERE id = ?', trabalhoId)
  if (!t?.impressao_id) return
  const s = ({ impresso: 'impressa', falhou: 'falhou', cancelado: 'cancelada' } as Record<string, string>)[t.situacao]
  if (s) await db.rodar(`UPDATE impressoes SET situacao = ? WHERE id = ? AND situacao = 'gerada'`, s, t.impressao_id)
}

async function mudar(db: Banco, id: string, situacao: SituacaoTrabalho, erro: string | null, de: SituacaoTrabalho[]): Promise<boolean> {
  const r = await db.rodar(`UPDATE trabalhos SET situacao = ?, erro = ?, atualizado = ? WHERE id = ? AND situacao IN (${de.map(() => '?').join(',')})`, situacao, erro, agora(), id, ...de)
  if (r.changes) await sincronizar(db, id)
  return Boolean(r.changes)
}

/** Envio preso: o agente caiu no meio e não vai voltar a esse trabalho. */
async function varrerPresos(db: Banco): Promise<void> {
  const limite = new Date(Date.now() - ENVIO_MS).toISOString()
  const presos = await db.todos<{ id: string }>(`SELECT id FROM trabalhos WHERE situacao = 'enviando' AND atualizado < ?`, limite)
  for (const p of presos) await mudar(db, p.id, 'falhou', 'O computador da impressora parou de responder durante o envio. Confira se a etiqueta saiu antes de reimprimir.', ['enviando'])
}

/** Pega o próximo trabalho de uma impressora deste agente, uma etiqueta por vez em cada impressora. */
export async function pegar(db: Banco, agenteId: string): Promise<(Trabalho & { zpl: string; impressora: Impressora }) | null> {
  const minhas = new Map((await impressoras(db)).filter((i) => i.agenteId === agenteId && i.ativa).map((i) => [i.id, i]))
  if (!minhas.size) return null
  return transacao(db, async () => {
    // Um agente por vez na fila deste restaurante: o lock cai sozinho no fim da transação.
    await db.exec(`SELECT pg_advisory_xact_lock(hashtext(current_schema() || ':fila'))`)
    const ocupadas = new Set((await db.todos<{ impressora_id: string }>(`SELECT DISTINCT impressora_id FROM trabalhos WHERE situacao = 'enviando'`)).map((r) => r.impressora_id))
    const fila = await db.todos<LinhaTrabalho>(`SELECT * FROM trabalhos WHERE situacao = 'na_fila' ORDER BY criado`)
    const t = fila.find((r) => minhas.has(r.impressora_id) && !ocupadas.has(r.impressora_id))
    if (!t) return null
    await db.rodar(`UPDATE trabalhos SET situacao = 'enviando', atualizado = ? WHERE id = ?`, agora(), t.id)
    return { ...trabalhoDe({ ...t, situacao: 'enviando' }), zpl: t.zpl, impressora: minhas.get(t.impressora_id)! }
  })
}

/** Rotas do agente: autenticam pelo token e precisam vir antes do middleware de sessão. */
export function rotasAgente(app: Hono<Vars>, db: Banco): void {
  const agente = async (cabecalho: string | undefined): Promise<LinhaAgente> => {
    const token = cabecalho?.match(/^Bearer\s+(\S+)$/)?.[1]
    const a = token ? await db.um<LinhaAgente>('SELECT * FROM agentes WHERE token = ?', hashToken(token)) : undefined
    if (!a) throw new Erro(403, 'Token do agente não reconhecido. Crie um novo em Ajustes, Impressoras.')
    await db.rodar('UPDATE agentes SET visto_em = ? WHERE id = ?', agora(), a.id)
    return a
  }

  app.get('/api/agente/trabalhos', async (c) => {
    const a = await agente(c.req.header('authorization'))
    await varrerPresos(db)
    const fim = Date.now() + ESPERA_MS
    const sinal = c.req.raw.signal
    for (;;) {
      const t = await pegar(db, a.id)
      const info = json<InfoAgente>((await db.um<{ info: string }>('SELECT info FROM agentes WHERE id = ?', a.id))!.info)
      if (t || info.descobrir || Date.now() >= fim || sinal.aborted) {
        return c.json({ trabalho: t, descobrir: Boolean(info.descobrir), impressoras: (await impressoras(db)).filter((i) => i.agenteId === a.id && i.ativa) })
      }
      const ac = new AbortController()
      const relogio = setTimeout(() => ac.abort(), Math.min(1000, fim - Date.now()))
      await once(aviso, 'trabalho', { signal: ac.signal }).catch(() => {})
      clearTimeout(relogio)
      ac.abort()
    }
  })

  app.post('/api/agente/trabalhos/:id', async (c) => {
    const a = await agente(c.req.header('authorization'))
    const d = await corpo(c, z.object({ situacao: z.enum(['enviado', 'impresso', 'falhou']), erro: z.string().max(400).nullable() }))
    const t = await db.um<{ impressora_id: string }>('SELECT impressora_id FROM trabalhos WHERE id = ?', c.req.param('id'))
    if (!t || (await impressoras(db)).find((i) => i.id === t.impressora_id)?.agenteId !== a.id) throw new Erro(404, 'Trabalho não encontrado.')
    // "impresso" pode chegar depois de "enviado" (fila do sistema não chega; na rede, depois que o buffer esvazia).
    const ok = await mudar(db, c.req.param('id'), d.situacao, d.situacao === 'falhou' ? (d.erro ?? 'Falhou sem motivo informado.') : null, d.situacao === 'impresso' ? ['enviando', 'enviado'] : ['enviando'])
    return c.json({ ok })
  })

  app.post('/api/agente/estado', async (c) => {
    const a = await agente(c.req.header('authorization'))
    const d = await corpo(c, z.object({
      impressoras: z.record(z.string(), EstadoZ),
      descobertas: z.array(DescobertaZ).max(200).nullable(),
      versao: z.string().max(40), sistema: z.string().max(80),
    }))
    const em = agora()
    const antes = json<InfoAgente>(a.info)
    const info: InfoAgente = {
      ...antes, versao: d.versao, sistema: d.sistema,
      impressoras: Object.fromEntries(Object.entries(d.impressoras).map(([k, v]) => [k, { ...v, em }])),
      ...(d.descobertas ? { descobertas: d.descobertas.map((x) => ({ ...x, em })), descobrir: false } : {}),
    }
    await db.rodar('UPDATE agentes SET info = ? WHERE id = ?', JSON.stringify(info), a.id)
    return c.json({ impressoras: (await impressoras(db)).filter((i) => i.agenteId === a.id && i.ativa) })
  })
}

/** Rotas de quem usa o app: cadastro de impressoras e agentes, fila, teste e calibração. */
export function rotasImpressao(app: Hono<Vars>, db: Banco, ganchos?: { registrarAgente(hash: string): Promise<void>; removerAgente(hash: string): Promise<void> }): void {
  app.put('/api/impressoras', async (c) => {
    const u = c.get('u')
    exigir(u, 'admin')
    const d = await corpo(c, z.array(ImpressoraZ).max(50))
    if (new Set(d.map((i) => i.id)).size !== d.length) throw new Erro(400, 'Há impressoras repetidas.')
    await gravarConfig(db, 'impressoras', d)
    await auditar(db, u.nome, 'alterou as impressoras', 'impressoras', d.map((i) => ({ nome: i.nome, conexao: i.conexao, endereco: i.endereco })))
    return c.json(d)
  })

  app.get('/api/agentes', async (c) => {
    exigir(c.get('u'), 'admin')
    const r = await db.todos<LinhaAgente>('SELECT id, nome, criado, visto_em, info FROM agentes ORDER BY criado')
    return c.json(r.map((a) => {
      const info = json<InfoAgente>(a.info)
      return { id: a.id, nome: a.nome, criado: a.criado, vistoEm: a.visto_em, online: online(a.visto_em), versao: info.versao ?? null, sistema: info.sistema ?? null, descobertas: info.descobertas ?? [], buscando: Boolean(info.descobrir) }
    }))
  })

  app.post('/api/agentes', async (c) => {
    const u = c.get('u')
    exigir(u, 'admin')
    const { nome } = await corpo(c, z.object({ nome: z.string().trim().min(1).max(80) }))
    const id = randomUUID()
    const token = randomBytes(24).toString('base64url')
    const guardado = hashToken(token)
    await db.rodar('INSERT INTO agentes (id, nome, token, criado) VALUES (?, ?, ?, ?)', id, nome, guardado, agora())
    await ganchos?.registrarAgente(guardado)
    await auditar(db, u.nome, 'criou agente de impressão', id, { nome })
    // O token só aparece agora; o banco guarda só o hash.
    return c.json({ id, nome, token })
  })

  app.delete('/api/agentes/:id', async (c) => {
    const u = c.get('u')
    exigir(u, 'admin')
    const id = c.req.param('id')
    const antigo = await db.um<{ token: string }>('SELECT token FROM agentes WHERE id = ?', id)
    const r = await db.rodar('DELETE FROM agentes WHERE id = ?', id)
    if (!r.changes) throw new Erro(404, 'Agente não encontrado.')
    if (antigo) await ganchos?.removerAgente(antigo.token)
    const imps = await impressoras(db)
    if (imps.some((i) => i.agenteId === id)) await gravarConfig(db, 'impressoras', imps.map((i) => (i.agenteId === id ? { ...i, agenteId: null } : i)))
    await auditar(db, u.nome, 'removeu agente de impressão', id)
    return c.json({ ok: true })
  })

  app.post('/api/agentes/:id/descobrir', async (c) => {
    exigir(c.get('u'), 'admin')
    const a = await db.um<{ info: string }>('SELECT info FROM agentes WHERE id = ?', c.req.param('id'))
    if (!a) throw new Erro(404, 'Agente não encontrado.')
    await db.rodar('UPDATE agentes SET info = ? WHERE id = ?', JSON.stringify({ ...json<InfoAgente>(a.info), descobrir: true }), c.req.param('id'))
    aviso.emit('trabalho')
    return c.json({ ok: true })
  })

  app.get('/api/trabalhos', async (c) => {
    const u = c.get('u')
    exigir(u, 'operador', 'rt', 'admin', 'gestor')
    await varrerPresos(db)
    const visiveis = new Set((await impressoras(db)).filter((i) => !i.unidadeId || !u.unidades.length || u.unidades.includes(i.unidadeId) || tem(u, 'admin')).map((i) => i.id))
    const r = await db.todos<LinhaTrabalho>(`SELECT * FROM trabalhos ORDER BY criado DESC LIMIT 200`)
    return c.json({ trabalhos: r.filter((t) => visiveis.has(t.impressora_id)).map(trabalhoDe), estado: await estadoImpressoras(db) })
  })

  app.get('/api/trabalhos/:id', async (c) => {
    await varrerPresos(db)
    const r = await db.um<LinhaTrabalho>('SELECT * FROM trabalhos WHERE id = ?', c.req.param('id'))
    if (!r) throw new Erro(404, 'Trabalho não encontrado.')
    return c.json(trabalhoDe(r))
  })

  app.patch('/api/trabalhos/:id', async (c) => {
    const u = c.get('u')
    exigir(u, 'operador', 'rt', 'admin')
    const { acao } = await corpo(c, z.object({ acao: z.enum(['pausar', 'retomar', 'cancelar', 'reimprimir']) }))
    const id = c.req.param('id')
    const t = await db.um<LinhaTrabalho>('SELECT * FROM trabalhos WHERE id = ?', id)
    if (!t) throw new Erro(404, 'Trabalho não encontrado.')
    if (acao === 'reimprimir') return c.json(await reimprimir(db, u, t))
    const ok = acao === 'pausar' ? await mudar(db, id, 'pausado', null, ['na_fila'])
      : acao === 'retomar' ? await mudar(db, id, 'na_fila', null, ['pausado'])
        : await mudar(db, id, 'cancelado', null, ['na_fila', 'pausado'])
    if (!ok) throw new Erro(409, acao === 'cancelar' ? 'Este trabalho já foi para a impressora e não pode mais ser cancelado.' : 'O trabalho mudou de situação. Atualize a tela.')
    if (acao === 'retomar') aviso.emit('trabalho')
    await auditar(db, u.nome, `${acao === 'pausar' ? 'pausou' : acao === 'retomar' ? 'retomou' : 'cancelou'} impressão`, id, { descricao: t.descricao })
    return c.json(trabalhoDe((await db.um<LinhaTrabalho>('SELECT * FROM trabalhos WHERE id = ?', id))!))
  })

  app.post('/api/impressoras/:id/teste', async (c) => {
    const u = c.get('u')
    exigir(u, 'admin', 'rt')
    const imp = (await impressoras(db)).find((i) => i.id === c.req.param('id'))
    if (!imp) throw new Erro(404, 'Impressora não encontrada.')
    // zplTeste já aplica os ajustes; enfileirar não pode aplicar de novo.
    return c.json(await enfileirar(db, { usuario: u, impressoraId: imp.id, impressaoId: null, tipo: 'teste', descricao: 'Etiqueta de teste', zpl: zplTeste(imp), copias: 1, jaAjustado: true }))
  })

  app.post('/api/impressoras/:id/calibrar', async (c) => {
    const u = c.get('u')
    exigir(u, 'admin', 'rt')
    const imp = (await impressoras(db)).find((i) => i.id === c.req.param('id'))
    if (!imp) throw new Erro(404, 'Impressora não encontrada.')
    return c.json(await enfileirar(db, { usuario: u, impressoraId: imp.id, impressaoId: null, tipo: 'calibrar', descricao: 'Calibrar o sensor de etiqueta', zpl: ZPL_CALIBRAR, copias: 0 }))
  })
}

/** Reimprime pelo mesmo ZPL, desde que a etiqueta ainda seja da versão aprovada (RF-63). */
async function reimprimir(db: Banco, u: Usuario, t: LinhaTrabalho): Promise<Trabalho> {
  if (['na_fila', 'pausado', 'enviando'].includes(t.situacao)) throw new Erro(409, 'Este trabalho ainda está na fila.')
  let impressaoId: string | null = null
  if (t.impressao_id) {
    const i = await db.um<{ prato_id: string; versao_id: string; registro: string; copias: number; unidade_id: string | null }>('SELECT * FROM impressoes WHERE id = ?', t.impressao_id)
    if (!i) throw new Erro(404, 'A impressão original não existe mais.')
    const ap = (await aprovacoes(db))[i.prato_id]
    const s = await analiseServidor(db, i.prato_id)
    if (!ap || ap.versaoId !== i.versao_id || !s || s.assinatura !== ap.assinatura) {
      throw new Erro(409, 'Esta etiqueta é de uma versão antiga do prato. Imprima de novo pelo passo Etiqueta, com a versão aprovada atual.')
    }
    impressaoId = randomUUID()
    const registro = { ...json<object>(i.registro), em: agora(), reimpressaoDe: t.impressao_id }
    await db.rodar('INSERT INTO impressoes (id, em, usuario, unidade_id, prato_id, versao_id, registro, copias, situacao) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      impressaoId, registro.em, u.nome, i.unidade_id, i.prato_id, i.versao_id, JSON.stringify(registro), i.copias, 'gerada')
  }
  // O ZPL guardado já tem os ajustes da impressora: entra na fila como está.
  const id = randomUUID()
  const em = agora()
  await db.rodar('INSERT INTO trabalhos (id, criado, usuario, impressora_id, impressao_id, tipo, descricao, zpl, copias, situacao, erro, atualizado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id, em, u.nome, t.impressora_id, impressaoId, t.tipo, t.descricao, t.zpl, t.copias, 'na_fila', null, em)
  aviso.emit('trabalho')
  await auditar(db, u.nome, 'reimprimiu', id, { descricao: t.descricao, de: t.id })
  return trabalhoDe((await db.um<LinhaTrabalho>('SELECT * FROM trabalhos WHERE id = ?', id))!)
}
