import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Hono } from 'hono'
import { z } from 'zod'
import { sugerir, type Candidato, type Sugestao } from '../shared/busca.ts'
import { valoresPor100 } from '../shared/fornecedor.ts'
import { converterMedida, type Conversao } from '../shared/medidas.ts'
import { EDITA_FICHA, MEXE_NO_PRECO, type Prato } from '../shared/tipos.ts'
import { auditar, agora, gravarConfig, json, lerConfig, type Banco } from './db.ts'
import type { Mapeamento } from '../shared/planilha.ts'
import { contexto, TACO } from './estado.ts'
import { corpo, Erro, exigir, type Vars } from './http.ts'
import { ErroIa, type Bloco, type Leitor, type ReceitaLida, type Transcritor } from './ia.ts'

export type OpcoesEntrada = { leitor: Leitor | null; transcrever: Transcritor | null; pastaArquivos: string; antesDaIa?: (grupo: 'claude' | 'transcricao' | 'ilustracao') => Promise<void> }

const TIPOS: Record<string, string> = {
  'image/jpeg': 'imagem', 'image/png': 'imagem', 'image/webp': 'imagem', 'image/gif': 'imagem', 'application/pdf': 'pdf',
  'audio/webm': 'audio', 'audio/ogg': 'audio', 'audio/mpeg': 'audio', 'audio/mp4': 'audio', 'audio/x-m4a': 'audio', 'audio/m4a': 'audio', 'audio/wav': 'audio', 'audio/x-wav': 'audio', 'audio/aac': 'audio', 'video/webm': 'audio',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'documento',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'planilha', 'text/csv': 'planilha', 'text/plain': 'texto',
  // Só para o logo da identidade visual: a IA não lê SVG.
  'image/svg+xml': 'logo',
}
export const tipoDeArquivo = (tipo: string): string | undefined => TIPOS[tipo]
const LIMITE = 20 * 1024 * 1024

export type Arquivo = { id: string; nome: string; tipo: string; tamanho: number }

/** Candidatos para associar um nome à base: ingredientes da casa, preparações e a TACO ainda não importada. */
async function candidatos(db: Banco, excluirPrato?: string): Promise<Candidato[]> {
  const ctx = await contexto(db)
  const proprios = [...ctx.ingredientes.values()].filter((i) => !i.arquivado)
  const importados = new Set(proprios.map((i) => i.tacoId))
  return [
    ...proprios.map((i) => ({ tipo: 'ingrediente' as const, id: i.id, nome: i.nome })),
    ...[...ctx.pratos.values()].filter((p) => p.tipo === 'preparo' && !p.arquivado && p.id !== excluirPrato).map((p) => ({ tipo: 'preparo' as const, id: p.id, nome: p.nome })),
    ...TACO.filter((l) => !importados.has(l[0])).map((l) => ({ tipo: 'taco' as const, id: String(l[0]), nome: l[1] })),
  ]
}

export const mapeamentos = (db: Banco): Promise<Record<string, Mapeamento>> => lerConfig(db, 'mapeamentos', {})

export type ItemLido = ReceitaLida['itens'][number] & { conversao: Conversao | null; sugestoes: Sugestao[] }

export type Ferramentas = {
  arquivo: (id: string) => Promise<Arquivo & { bytes: Uint8Array }>
  salvarArquivo: (usuario: string, nome: string, tipo: string, bytes: Uint8Array) => Promise<Arquivo>
  registrar: <T>(usuario: string, tipo: string, alvo: string, arquivos: string[], pedido: unknown, f: () => Promise<T>) => Promise<{ registroId: string; resposta: T }>
  transcrever: (id: string) => Promise<string>
  blocosDe: (ids: string[]) => Promise<Bloco[]>
}

/** Cabeçalhos para servir um arquivo enviado: SVG nunca executa script. */
export const cabecalhosArquivo = (a: Arquivo): Record<string, string> => ({
  'content-type': a.tipo, 'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:",
  'content-disposition': `inline; filename="${encodeURIComponent(a.nome)}"`,
})

export function rotasEntrada(app: Hono<Vars>, db: Banco, o: OpcoesEntrada): Ferramentas {
  mkdirSync(o.pastaArquivos, { recursive: true })
  const caminho = (id: string): string => join(o.pastaArquivos, id.replace(/[^\w-]/g, ''))
  const arquivo = async (id: string): Promise<Arquivo & { bytes: Uint8Array }> => {
    const r = await db.um<Arquivo>('SELECT id, nome, tipo, tamanho FROM arquivos WHERE id = ?', id)
    if (!r) throw new Erro(404, 'Arquivo não encontrado.')
    // Registrado no banco, mas sem o arquivo no disco: a pasta de arquivos foi apagada (volume não persistente).
    if (!existsSync(caminho(id))) throw new Erro(404, `O arquivo "${r.nome}" não está mais no servidor. Envie de novo.`)
    return { ...r, bytes: new Uint8Array(readFileSync(caminho(id))) }
  }
  const salvarArquivo = async (usuario: string, nome: string, tipo: string, bytes: Uint8Array): Promise<Arquivo> => {
    const id = randomUUID()
    writeFileSync(caminho(id), bytes)
    const a = { id, nome: nome.slice(0, 200), tipo, tamanho: bytes.length }
    await db.rodar('INSERT INTO arquivos (id, em, usuario, nome, tipo, tamanho) VALUES (?, ?, ?, ?, ?, ?)', id, agora(), usuario, a.nome, tipo, a.tamanho)
    return a
  }
  const leitor = (): Leitor => {
    if (!o.leitor) throw new Erro(503, 'A IA não está configurada: preencha ANTHROPIC_API_KEY no .env e reinicie o app.')
    return o.leitor
  }
  /** Executa a IA e guarda o pedido e a resposta (RF-84), mesmo quando dá erro. */
  async function registrar<T>(usuario: string, tipo: string, alvo: string, arquivos: string[], pedido: unknown, f: () => Promise<T>): Promise<{ registroId: string; resposta: T }> {
    await o.antesDaIa?.(tipo === 'ilustracao' ? 'ilustracao' : 'claude')
    const id = randomUUID()
    const gravar = async (resposta: unknown, situacao: string): Promise<void> => {
      await db.rodar('INSERT INTO ia_registros (id, em, usuario, tipo, alvo, arquivos, pedido, resposta, situacao) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id, agora(), usuario, tipo, alvo, JSON.stringify(arquivos), JSON.stringify(pedido), JSON.stringify(resposta), situacao)
    }
    try {
      const resposta = await f()
      await gravar(resposta, 'proposto')
      return { registroId: id, resposta }
    } catch (e) {
      await gravar({ erro: (e as Error).message }, 'erro')
      if (e instanceof ErroIa) throw new Erro(400, e.message)
      throw e
    }
  }
  const blocosDe = (ids: string[]): Promise<Bloco[]> => Promise.all(ids.map(async (id) => {
    const a = await arquivo(id)
    const b64 = Buffer.from(a.bytes).toString('base64')
    if (TIPOS[a.tipo] === 'imagem') return { tipo: 'imagem', mime: a.tipo as 'image/jpeg', base64: b64 }
    if (a.tipo === 'application/pdf') return { tipo: 'pdf', base64: b64 }
    throw new Erro(400, `"${a.nome}" não é imagem nem PDF.`)
  }))
  const transcrever = async (id: string): Promise<string> => {
    if (!o.transcrever) throw new Erro(503, 'A transcrição de áudio não está configurada: preencha OPENAI_API_KEY no .env.')
    await o.antesDaIa?.('transcricao')
    const a = await arquivo(id)
    if (TIPOS[a.tipo] !== 'audio') throw new Erro(400, 'Este arquivo não é um áudio.')
    try {
      const t = await o.transcrever(a.bytes, a.nome, a.tipo)
      if (!t) throw new Erro(400, 'Não deu para entender o áudio. Grave de novo, mais perto do microfone.')
      return t
    } catch (e) {
      if (e instanceof ErroIa) throw new Erro(400, e.message)
      throw e
    }
  }
  const comSugestoes = async (lida: ReceitaLida, excluirPrato?: string): Promise<ItemLido[]> => {
    const base = await candidatos(db, excluirPrato)
    return lida.itens.map((i) => ({
      ...i,
      confianca: Math.max(0, Math.min(1, i.confianca)),
      conversao: i.qtd !== null && i.unidade ? converterMedida(i.qtd, i.unidade) : null,
      sugestoes: sugerir([i.nomeBusca, i.nome], base),
    }))
  }

  app.post('/api/arquivos', async (c) => {
    const u = c.get('u')
    exigir(u, ...MEXE_NO_PRECO)
    const form = await c.req.parseBody().catch(() => null)
    const f = form?.arquivo
    if (!(f instanceof File)) throw new Erro(400, 'Envie um arquivo.')
    if (f.size > LIMITE) throw new Erro(413, 'O arquivo passa de 20 MB. Envie um menor ou em partes.')
    const tipo = f.type.split(';')[0]!.trim() || 'application/octet-stream'
    if (!TIPOS[tipo]) throw new Erro(400, `Tipo de arquivo não aceito (${tipo}). Use foto, PDF, Word, Excel, CSV ou áudio.`)
    return c.json(await salvarArquivo(u.nome, f.name || 'arquivo', tipo, new Uint8Array(await f.arrayBuffer())))
  })

  app.get('/api/arquivos/:id', async (c) => {
    const id = c.req.param('id')
    // A foto do prato no cardápio é pública; quem imprime etiquetas também a vê. O resto fica com RT, gestor e admin.
    const foto = await db.um<{ prato_id: string }>('SELECT prato_id FROM vitrine WHERE imagem_id = ?', id)
    if (!foto) exigir(c.get('u'), 'rt', 'gestor', 'admin')
    const a = await arquivo(id)
    return c.body(a.bytes as Uint8Array<ArrayBuffer>, 200, cabecalhosArquivo(a))
  })

  /** Mapeamento de colunas lembrado pelo cabeçalho da planilha (RF-11). */
  app.put('/api/mapeamentos', async (c) => {
    exigir(c.get('u'), ...EDITA_FICHA)
    const d = await corpo(c, z.object({ assinatura: z.string().min(1).max(2000), mapa: z.object({ produto: z.number().int().min(0), qtd: z.number().int().min(0).nullable(), unidade: z.number().int().min(0).nullable(), preco: z.number().int().min(0).nullable() }) }))
    const todos = { ...(await mapeamentos(db)), [d.assinatura]: d.mapa }
    // Guarda só os 100 mais recentes.
    await gravarConfig(db, 'mapeamentos', Object.fromEntries(Object.entries(todos).slice(-100)))
    return c.json({ ok: true })
  })

  app.post('/api/sugestoes', async (c) => {
    exigir(c.get('u'), ...MEXE_NO_PRECO)
    const { nomes, pratoId } = await corpo(c, z.object({ nomes: z.array(z.string().max(200)).max(300), pratoId: z.string().optional() }))
    const base = await candidatos(db, pratoId)
    return c.json(Object.fromEntries(nomes.map((n) => [n, sugerir([n], base)])))
  })

  app.post('/api/ia/transcrever', async (c) => {
    exigir(c.get('u'), ...EDITA_FICHA)
    const { arquivoId } = await corpo(c, z.object({ arquivoId: z.string() }))
    return c.json({ texto: await transcrever(arquivoId) })
  })

  app.post('/api/ia/receita', async (c) => {
    const u = c.get('u')
    exigir(u, ...EDITA_FICHA)
    const d = await corpo(c, z.object({ pratoId: z.string(), arquivoIds: z.array(z.string()).max(10), texto: z.string().max(20000).optional() }))
    const l = leitor()
    let texto = d.texto?.trim() ?? ''
    const visuais: string[] = []
    let transcricao: string | null = null
    for (const id of d.arquivoIds) {
      const a = await db.um<{ tipo: string }>('SELECT tipo FROM arquivos WHERE id = ?', id)
      if (!a) throw new Erro(404, 'Arquivo não encontrado.')
      if (TIPOS[a.tipo] === 'audio') { transcricao = await transcrever(id); texto = [texto, transcricao].filter(Boolean).join('\n') }
      else visuais.push(id)
    }
    if (!texto && !visuais.length) throw new Erro(400, 'Envie um arquivo ou escreva a receita.')
    const blocos: Bloco[] = [...(await blocosDe(visuais)), ...(texto ? [{ tipo: 'texto' as const, texto }] : [])]
    const { registroId, resposta } = await registrar(u.nome, 'receita', d.pratoId, d.arquivoIds, { texto: texto || null, transcricao }, () => l.receita(blocos))
    return c.json({ registroId, transcricao, leitura: { ...resposta, itens: await comSugestoes(resposta, d.pratoId) } })
  })

  app.post('/api/ia/rotulo', async (c) => {
    const u = c.get('u')
    exigir(u, ...EDITA_FICHA)
    const d = await corpo(c, z.object({ ingredienteId: z.string(), arquivoIds: z.array(z.string()).min(1).max(4) }))
    const l = leitor()
    const blocos = await blocosDe(d.arquivoIds)
    const { registroId, resposta } = await registrar(u.nome, 'rotulo', d.ingredienteId, d.arquivoIds, {}, () => l.rotulo(blocos))
    return c.json({ registroId, leitura: resposta, valores: valoresPor100(resposta) })
  })

  app.post('/api/ia/conversa', async (c) => {
    const u = c.get('u')
    exigir(u, ...EDITA_FICHA)
    const d = await corpo(c, z.object({
      pratoId: z.string(),
      mensagens: z.array(z.object({ de: z.enum(['usuario', 'app']), texto: z.string().max(4000) })).min(1).max(40),
      pendentes: z.array(z.string().max(400)).max(30),
    }))
    const l = leitor()
    const ctx = await contexto(db)
    const prato = ctx.pratos.get(d.pratoId) as Prato | undefined
    if (!prato) throw new Erro(404, 'Prato não encontrado.')
    const nome = (i: Prato['itens'][number]): string => (i.ref.tipo === 'ingrediente' ? ctx.ingredientes.get(i.ref.id)?.nome : ctx.pratos.get(i.ref.id)?.nome) ?? 'apagado'
    const ficha = [
      `Prato: ${prato.nome} (${prato.estado === 'liquido' ? 'líquido' : 'sólido'})`,
      `Rendimento informado: ${prato.pesoFinal ?? 'não informado'}; embalagem: ${prato.conteudo ?? 'a receita inteira'}`,
      'Itens:', ...prato.itens.map((i) => `- itemId=${i.id}: ${nome(i)}, ${i.qtd ?? '?'} ${i.unidade}, ${i.estado ?? 'cru ou pronto?'}`),
      'Perguntas pendentes do app:', ...d.pendentes.map((p) => `- ${p}`),
    ].join('\n')
    const { registroId, resposta } = await registrar(u.nome, 'conversa', d.pratoId, [], { ficha, mensagens: d.mensagens }, () => l.conversa(ficha, d.mensagens))
    const base = await candidatos(db, d.pratoId)
    const ids = new Set(prato.itens.map((i) => i.id))
    // Ações que apontam para itens que não existem são descartadas aqui: a IA não inventa item.
    const acoes = resposta.acoes.filter((a) => !['alterar', 'retirar'].includes(a.tipo) || (a.itemId && ids.has(a.itemId))).map((a) => ({
      ...a,
      conversao: a.qtd !== null && a.unidade ? converterMedida(a.qtd, a.unidade) : null,
      sugestoes: a.tipo === 'adicionar' ? sugerir([a.nomeBusca ?? '', a.nome ?? ''], base) : [],
    }))
    return c.json({ registroId, resposta: resposta.resposta, acoes })
  })

  app.post('/api/ia/registros/:id', async (c) => {
    const u = c.get('u')
    exigir(u, 'rt', 'gestor', 'admin')
    const d = await corpo(c, z.object({ situacao: z.enum(['confirmado', 'descartado']), aplicado: z.unknown() }))
    const r = await db.rodar('UPDATE ia_registros SET situacao = ?, confirmado_por = ?, confirmado_em = ?, aplicado = ? WHERE id = ?',
      d.situacao, u.nome, agora(), JSON.stringify(d.aplicado ?? null), c.req.param('id'))
    if (!r.changes) throw new Erro(404, 'Registro não encontrado.')
    if (d.situacao === 'confirmado') await auditar(db, u.nome, 'confirmou leitura da IA', c.req.param('id'), d.aplicado ?? {})
    return c.json({ ok: true })
  })

  app.get('/api/ia/registros/:id', async (c) => {
    exigir(c.get('u'), 'rt', 'admin', 'gestor')
    const r = await db.um<Record<string, string>>('SELECT * FROM ia_registros WHERE id = ?', c.req.param('id'))
    if (!r) throw new Erro(404, 'Registro não encontrado.')
    return c.json({ ...r, arquivos: json(r.arquivos!), pedido: json(r.pedido!), resposta: json(r.resposta!), aplicado: r.aplicado ? json(r.aplicado) : null })
  })

  return { arquivo, salvarArquivo, registrar, transcrever, blocosDe }
}
