import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { z } from 'zod'
import type { Analise } from '../shared/analise.ts'
import { PARAMETROS_PADRAO } from '../shared/norma.ts'
import { ingredienteDaTaco } from '../shared/taco.ts'
import { CamposZ, EDITA_FICHA, IngredienteZ, MEXE_NO_PRECO, ModeloZ, PERFIS, PratoZ, type Ingrediente, type Perfil, type Prato } from '../shared/tipos.ts'
import { entrar, hashSenha, sair, tem, usuarioDaSessao, usuarioDe, type Usuario } from './auth.ts'
import { corpo, Erro, exigir, type Vars } from './http.ts'
import { agora, auditar, gravarConfig, gravarDoc, json, lerDoc, lerDocs, transacao, type Banco } from './db.ts'
import { analiseServidor, aprovacoes, empresa, modelos, unidades, ACUCARES, TACO } from './estado.ts'
import { mapeamentos, rotasEntrada } from './entrada.ts'
import { carregarExemplos } from './exemplos.ts'
import { iaConfigurada, ilustracaoConfigurada, ilustrarOpenAI, LeitorClaude, transcreverOpenAI, transcricaoConfigurada, type Criador, type Ilustrador, type Leitor, type Transcritor } from './ia.ts'
import { identidade, rotasCardapio, validacoes, vitrines } from './cardapio.ts'
import { enfileirar, estadoImpressoras, impressoras, rotasAgente, rotasImpressao } from './impressao.ts'

const COOKIE = 'sessao'
const semAcento = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Campos de primeiro nível que mudaram entre dois objetos. */
const mudou = (a: object, b: object): string[] => {
  const x = a as Record<string, unknown>
  const y = b as Record<string, unknown>
  return Object.keys({ ...x, ...y }).filter((k) => JSON.stringify(x[k]) !== JSON.stringify(y[k]))
}

/** O operador não vê custo nem preço. */
const veCusto = (u: Usuario): boolean => tem(u, 'admin', 'rt', 'gestor')
function paraPerfil<T extends Ingrediente | Prato>(u: Usuario, d: T): T {
  if (veCusto(u)) return d
  return ('precos' in d ? { ...d, precos: [] } : { ...d, preco: { cmvAlvo: null, extras: [], praticado: null, concorrentes: [] } }) as T
}
/** O registro da impressão guarda o custo e o preço daquele dia. */
function registroPara(u: Usuario, registro: string): object {
  const r = json<Record<string, unknown>>(registro)
  if (veCusto(u)) return r
  const { custo: _custo, preco: _preco, ...resto } = r
  return resto
}
type SnapshotVersao = { prato: Prato; analise: Omit<Analise, 'custo'>; ingredientes?: Ingrediente[] }
/** A versão aprovada guarda os preços de compra e o custo de cada linha da receita. */
function snapshotPara(u: Usuario, s: SnapshotVersao): object {
  if (veCusto(u)) return s
  const r = s.analise.receita
  return {
    prato: paraPerfil(u, s.prato),
    analise: { ...s.analise, receita: { ...r, custo: null, linhas: r.linhas.map((l) => ({ ...l, custo: null })) } },
    ingredientes: s.ingredientes?.map((i) => paraPerfil(u, i)),
  }
}
const cookie = { httpOnly: true, sameSite: 'Strict', path: '/', maxAge: 30 * 86400 } as const

export type Ganchos = {
  reservarCodigo(codigo: string): Promise<boolean>
  registrarAgente(hash: string): Promise<void>
  removerAgente(hash: string): Promise<void>
  empresaRenomeada(nome: string): Promise<void>
  antesDaIa(grupo: 'claude' | 'transcricao' | 'ilustracao'): Promise<void>
}

export type Opcoes = { ganchos?: Ganchos; leitor?: Leitor | null; transcrever?: Transcritor | null; criador?: Criador | null; ilustrador?: Ilustrador | null; pastaArquivos?: string }

export function criarApp(db: Banco, opcoes: Opcoes = {}): Hono<Vars> {
  const app = new Hono<Vars>()
  const ganchos = opcoes.ganchos
  // Sem chave no .env, a IA e a transcrição ficam desligadas e as rotas respondem 503.
  const claude = iaConfigurada() ? new LeitorClaude() : null
  const leitor = opcoes.leitor !== undefined ? opcoes.leitor : claude
  const criador = opcoes.criador !== undefined ? opcoes.criador : claude
  const ilustrador = opcoes.ilustrador !== undefined ? opcoes.ilustrador : ilustracaoConfigurada() ? ilustrarOpenAI : null
  const transcrever = opcoes.transcrever !== undefined ? opcoes.transcrever : transcricaoConfigurada() ? transcreverOpenAI : null
  app.onError((e, c) => {
    if (e instanceof Erro) return c.json({ erro: e.message, extra: e.extra }, e.status)
    console.error(e)
    return c.json({ erro: 'Erro inesperado no servidor. Tente de novo.' }, 500)
  })

  const temUsuarios = async (): Promise<boolean> => Boolean(await db.um('SELECT 1 FROM usuarios LIMIT 1'))

  if (!ganchos) {
    app.get('/api/inicio', async (c) => c.json({ precisaConfigurar: !(await temUsuarios()), usuario: await usuarioDaSessao(db, getCookie(c, COOKIE)) }))

    app.post('/api/configurar', async (c) => {
      const d = await corpo(c, z.object({ empresa: z.string().trim().min(1).max(120), nome: z.string().trim().min(1).max(120), login: z.string().trim().min(2).max(40), senha: z.string().min(6).max(200), rt: z.boolean(), exemplos: z.boolean() }))
      if (await temUsuarios()) throw new Erro(409, 'O app já foi configurado.')
      await transacao(db, async () => {
        const perfis: Perfil[] = d.rt ? ['admin', 'rt', 'gestor'] : ['admin']
        await db.rodar('INSERT INTO usuarios (id, nome, login, senha, perfis, unidades) VALUES (?, ?, ?, ?, ?, ?)', randomUUID(), d.nome, d.login, hashSenha(d.senha), JSON.stringify(perfis), '[]')
        await gravarConfig(db, 'empresa', { ...(await empresa(db)), nome: d.empresa })
        if (d.exemplos) await carregarExemplos(db, d.nome)
      })
      const s = (await entrar(db, d.login, d.senha))!
      setCookie(c, COOKIE, s.token, cookie)
      return c.json({ usuario: s.usuario })
    })

    app.post('/api/entrar', async (c) => {
      const d = await corpo(c, z.object({ login: z.string().max(40), senha: z.string().max(200) }))
      const s = await entrar(db, d.login, d.senha)
      if (!s) throw new Erro(400, 'Usuário ou senha não conferem.')
      setCookie(c, COOKIE, s.token, cookie)
      return c.json({ usuario: s.usuario })
    })
  }

  // O agente de impressão entra com o próprio token, não com a sessão.
  rotasAgente(app, db)

  app.use('/api/*', async (c, next) => {
    const u = ganchos ? c.env?.usuario : await usuarioDaSessao(db, getCookie(c, COOKIE))
    if (!u) return c.json({ erro: 'Entre de novo para continuar.' }, 401)
    c.set('u', u)
    await next()
  })

  if (!ganchos) {
    app.post('/api/sair', async (c) => {
      await sair(db, getCookie(c, COOKIE)!)
      deleteCookie(c, COOKIE, { path: '/' })
      return c.json({ ok: true })
    })
  }

  app.get('/api/estado', async (c) => {
    const u = c.get('u')
    const ultimas = await db.todos<{ prato_id: string; registro: string }>(`SELECT prato_id, registro FROM impressoes i WHERE situacao NOT IN ('falhou', 'cancelada') AND em = (SELECT MAX(em) FROM impressoes j WHERE j.prato_id = i.prato_id AND situacao NOT IN ('falhou', 'cancelada'))`)
    return c.json({
      usuario: u,
      empresa: await empresa(db),
      unidades: await unidades(db),
      modelos: await modelos(db),
      ingredientes: (await lerDocs<Ingrediente>(db, 'ingrediente')).map((d) => ({ ...d, dados: paraPerfil(u, d.dados) })),
      pratos: (await lerDocs<Prato>(db, 'prato')).map((d) => ({ ...d, dados: paraPerfil(u, d.dados) })),
      aprovacoes: await aprovacoes(db),
      ultimasImpressoes: Object.fromEntries(ultimas.map((r) => [r.prato_id, registroPara(u, r.registro)])),
      recursos: { ia: Boolean(leitor), transcricao: Boolean(transcrever), criador: Boolean(criador), ilustracao: Boolean(ilustrador) },
      impressoras: await impressoras(db),
      estadoImpressoras: await estadoImpressoras(db),
      mapeamentos: tem(u, ...EDITA_FICHA) ? await mapeamentos(db) : {},
      // O operador não vê preço.
      validacoes: veCusto(u) ? await validacoes(db) : {},
      vitrine: await vitrines(db),
      identidade: await identidade(db),
    })
  })

  app.get('/api/taco', (c) => {
    const q = semAcento(c.req.query('q') ?? '').split(/[\s,]+/).filter(Boolean)
    const r = TACO.filter((l) => q.every((p) => semAcento(l[1]).includes(p))).slice(0, 12)
    return c.json(r.map((l) => ({ tacoId: l[0], nome: l[1], categoria: l[2] })))
  })

  app.post('/api/ingredientes/taco', async (c) => {
    exigir(c.get('u'), ...EDITA_FICHA)
    const { tacoId } = await corpo(c, z.object({ tacoId: z.number().int() }))
    const linha = TACO.find((l) => l[0] === tacoId)
    if (!linha) throw new Erro(404, 'Alimento não encontrado na TACO.')
    const ja = (await lerDocs<Ingrediente>(db, 'ingrediente')).find((d) => d.dados.tacoId === tacoId && !d.dados.arquivado)
    if (ja) return c.json(ja)
    const d = (await gravarDoc(db, 'ingrediente', ingredienteDaTaco(linha, ACUCARES, randomUUID()), 0, c.get('u').nome))!
    await auditar(db, c.get('u').nome, 'criou ingrediente da TACO', d.dados.id, { nome: d.dados.nome })
    return c.json(d)
  })

  app.put('/api/ingredientes/:id', async (c) => {
    const u = c.get('u')
    exigir(u, ...MEXE_NO_PRECO)
    const { dados, rev } = await corpo(c, z.object({ dados: IngredienteZ, rev: z.number().int() }))
    if (dados.id !== c.req.param('id')) throw new Erro(400, 'Identificador não confere.')
    const atual = await lerDoc<Ingrediente>(db, 'ingrediente', dados.id)
    const campos = atual ? mudou(atual.dados, dados) : Object.keys(dados)
    if (!tem(u, ...EDITA_FICHA) && campos.some((k) => k !== 'precos')) throw new Erro(403, 'Seu perfil só pode mudar os preços.')
    const d = await gravarDoc(db, 'ingrediente', dados, rev, u.nome)
    if (!d) throw new Erro(409, 'Alguém salvou este ingrediente antes de você.', atual)
    await auditar(db, u.nome, atual ? 'alterou ingrediente' : 'criou ingrediente', dados.id, { nome: dados.nome, campos })
    return c.json(d)
  })

  app.put('/api/pratos/:id', async (c) => {
    const u = c.get('u')
    exigir(u, ...MEXE_NO_PRECO)
    const { dados, rev } = await corpo(c, z.object({ dados: PratoZ, rev: z.number().int() }))
    if (dados.id !== c.req.param('id')) throw new Erro(400, 'Identificador não confere.')
    const atual = await lerDoc<Prato>(db, 'prato', dados.id)
    const campos = atual ? mudou(atual.dados, dados) : Object.keys(dados)
    // Antes dos perfis: numa cópia velha, a mudança de outra pessoa pareceria ser de quem está salvando.
    if (rev !== (atual?.rev ?? 0)) throw new Erro(409, 'Alguém salvou este prato antes de você.', atual)
    if (!tem(u, ...EDITA_FICHA) && campos.some((k) => k !== 'preco')) throw new Erro(403, 'Seu perfil só pode mudar o preço.')
    if (!tem(u, 'rt') && JSON.stringify(dados.ajustes) !== JSON.stringify(atual?.dados.ajustes ?? [])) throw new Erro(403, 'Só o RT ajusta os valores da tabela.')
    // Quem fez um ajuste ou uma declaração é sempre quem salvou: o navegador não decide a autoria.
    const antes = (atual?.dados.ajustes ?? []).map((a) => JSON.stringify(a))
    for (const a of dados.ajustes) if (!antes.includes(JSON.stringify(a))) { a.por = u.nome; a.em = agora() }
    const declAntes = (atual?.dados.declaracoes ?? []).map((a) => JSON.stringify(a))
    for (const a of dados.declaracoes) if (!declAntes.includes(JSON.stringify(a))) { a.por = u.nome; a.em = agora() }
    const d = await gravarDoc(db, 'prato', dados, rev, u.nome)
    if (!d) throw new Erro(409, 'Alguém salvou este prato antes de você.', atual)
    await auditar(db, u.nome, atual ? 'alterou prato' : 'criou prato', dados.id, { nome: dados.nome, campos })
    return c.json(d)
  })

  app.post('/api/pratos/:id/aprovar', async (c) => {
    const u = c.get('u')
    exigir(u, 'rt')
    const { assinatura, avisosRevisados } = await corpo(c, z.object({ assinatura: z.string(), avisosRevisados: z.boolean() }))
    const s = await analiseServidor(db, c.req.param('id'))
    if (!s) throw new Erro(404, 'Prato não encontrado.')
    if (!s.analise.completo) throw new Erro(400, 'Ainda falta responder perguntas deste prato.')
    if (s.analise.avisos.length && !avisosRevisados) throw new Erro(400, 'Marque que revisou os avisos.')
    if (s.assinatura !== assinatura) throw new Erro(409, 'O prato ou um ingrediente mudou enquanto você revisava. Confira de novo.')
    const id = randomUUID()
    const ingredientes = s.prato.itens.flatMap((i) => (i.ref.tipo === 'ingrediente' ? [s.ctx.ingredientes.get(i.ref.id)] : []))
    const snapshot = { prato: s.prato, analise: { ...s.analise, custo: undefined }, ingredientes }
    // O número sai e é gravado sob um lock do prato: duas aprovações juntas não repetem o número.
    const numero = await transacao(db, async () => {
      await db.um(`SELECT pg_advisory_xact_lock(hashtext(current_schema() || ':versao:' || ?::text))`, s.prato.id)
      const n = ((await db.um<{ n: number | null }>('SELECT MAX(numero) n FROM versoes WHERE prato_id = ?', s.prato.id))?.n ?? 0) + 1
      await db.rodar('INSERT INTO versoes (id, prato_id, numero, assinatura, snapshot, aprovado_por, aprovado_em) VALUES (?, ?, ?, ?, ?, ?, ?)', id, s.prato.id, n, s.assinatura, JSON.stringify(snapshot), u.nome, agora())
      return n
    })
    await auditar(db, u.nome, `aprovou a versão ${numero}`, s.prato.id, { nome: s.prato.nome, avisos: s.analise.avisos })
    return c.json({ versaoId: id, numero })
  })

  app.get('/api/versoes/:id', async (c) => {
    const r = await db.um<{ snapshot: string }>('SELECT * FROM versoes WHERE id = ?', c.req.param('id'))
    if (!r) throw new Erro(404, 'Versão não encontrada.')
    return c.json({ ...r, snapshot: snapshotPara(c.get('u'), json<SnapshotVersao>(r.snapshot)) })
  })

  const RegistroZ = z.object({
    pratoId: z.string(), versaoId: z.string(), unidadeId: z.string().nullable(), modelo: ModeloZ, campos: CamposZ,
    padrao: CamposZ.omit({ copias: true }), formato: z.enum(['pdf', 'zpl', 'fila']),
    /** Só para a fila: a impressora e o ZPL gerado no navegador. */
    impressoraId: z.string().max(60).optional(), zpl: z.string().max(4_000_000).optional(),
  })
  app.post('/api/impressoes', async (c) => {
    const u = c.get('u')
    exigir(u, 'operador', ...EDITA_FICHA)
    const r = await corpo(c, RegistroZ)
    const s = await analiseServidor(db, r.pratoId)
    const ap = (await aprovacoes(db))[r.pratoId]
    if (!s || !ap || ap.versaoId !== r.versaoId) throw new Erro(409, 'Esta não é a versão aprovada mais recente do prato.')
    if (ap.assinatura !== s.assinatura) throw new Erro(409, 'O prato mudou depois da aprovação. O RT precisa aprovar de novo.')
    if (r.unidadeId && u.unidades.length && !u.unidades.includes(r.unidadeId)) throw new Erro(403, 'Você não imprime por esta unidade.')
    const { copias: _, ...campos } = r.campos
    const editados = mudou(r.padrao, campos)
    if (!tem(u, 'rt') && editados.some((k) => !['lote', 'fabricacao', 'validade'].includes(k))) throw new Erro(403, 'Seu perfil só pode mudar lote, datas e quantidade.')
    if (r.formato === 'fila' && (!r.impressoraId || !r.zpl?.includes('^XA'))) throw new Erro(400, 'Escolha a impressora.')
    const { zpl, ...semZpl } = r
    const id = randomUUID()
    const registro = { ...semZpl, editados, assinatura: ap.assinatura, versao: ap.numero, prato: s.prato.nome, em: agora(), custo: s.analise.custo.total, preco: s.analise.custo.praticado ?? s.analise.custo.sugerido }
    await db.rodar('INSERT INTO impressoes (id, em, usuario, unidade_id, prato_id, versao_id, registro, copias, situacao) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, registro.em, u.nome, r.unidadeId, r.pratoId, r.versaoId, JSON.stringify(registro), r.campos.copias, 'gerada')
    if (r.formato !== 'fila') return c.json({ id, trabalho: null })
    // A impressão e o trabalho entram juntos: se a impressora não aceitar, a impressão não fica no histórico.
    try {
      const trabalho = await enfileirar(db, { usuario: u, impressoraId: r.impressoraId!, impressaoId: id, tipo: 'etiqueta', descricao: `${s.prato.nome}, ${r.campos.copias} ${r.campos.copias === 1 ? 'etiqueta' : 'etiquetas'}`, zpl: zpl!, copias: r.campos.copias })
      return c.json({ id, trabalho })
    } catch (e) {
      await db.rodar('DELETE FROM impressoes WHERE id = ?', id)
      throw e
    }
  })

  app.patch('/api/impressoes/:id', async (c) => {
    const { situacao } = await corpo(c, z.object({ situacao: z.enum(['impressa', 'falhou']) }))
    const r = await db.rodar('UPDATE impressoes SET situacao = ? WHERE id = ? AND usuario = ?', situacao, c.req.param('id'), c.get('u').nome)
    if (!r.changes) throw new Erro(404, 'Impressão não encontrada.')
    return c.json({ ok: true })
  })

  app.get('/api/historico', async (c) => {
    const u = c.get('u')
    const prato = c.req.query('prato')
    const onde = prato ? 'WHERE prato_id = ?' : ''
    const args = prato ? [prato] : []
    const impressoes = (await db.todos<{ id: string; registro: string; situacao: string; usuario: string; unidade_id: string | null }>(`SELECT * FROM impressoes ${onde} ORDER BY em DESC LIMIT 300`, ...args))
      .filter((r) => veCusto(u) || !u.unidades.length || !r.unidade_id || u.unidades.includes(r.unidade_id))
      .map((r) => ({ ...registroPara(u, r.registro), id: r.id, situacao: r.situacao, usuario: r.usuario }))
    const versoes = await db.todos(`SELECT id, prato_id, numero, aprovado_por, aprovado_em FROM versoes ${onde} ORDER BY aprovado_em DESC LIMIT 300`, ...args)
    const alteracoes = tem(u, 'admin', 'rt', 'gestor') ? await db.todos(`SELECT * FROM auditoria ${prato ? 'WHERE alvo = ?' : ''} ORDER BY id DESC LIMIT 300`, ...args) : []
    const ia = tem(u, 'admin', 'rt', 'gestor')
      ? await db.todos(`SELECT id, em, usuario, tipo, alvo, situacao, confirmado_por, confirmado_em FROM ia_registros ${prato ? 'WHERE alvo = ?' : ''} ORDER BY em DESC LIMIT 300`, ...args)
      : []
    return c.json({ impressoes, versoes, alteracoes, ia })
  })

  const fer = rotasEntrada(app, db, { leitor, transcrever, pastaArquivos: opcoes.pastaArquivos ?? 'dados/arquivos', antesDaIa: ganchos?.antesDaIa })
  rotasCardapio(app, db, { criador, ilustrador, reservarCodigo: ganchos?.reservarCodigo }, fer)
  rotasImpressao(app, db, ganchos)

  // ---------- Administração ----------
  app.put('/api/empresa', async (c) => {
    exigir(c.get('u'), 'admin')
    const num = z.record(z.string(), z.number().nonnegative().nullable())
    const d = await corpo(c, z.object({
      nome: z.string().trim().min(1).max(120), cmvPadrao: z.number().min(0.05).max(0.95),
      parametros: z.object({ vdr: num, naoSignificativo: num, lupa: z.object({ solido: z.record(z.string(), z.number().positive()), liquido: z.record(z.string(), z.number().positive()) }), lactose: z.number().positive() }),
    }))
    const p = d.parametros
    const parametros = {
      vdr: { ...PARAMETROS_PADRAO.vdr, ...p.vdr }, naoSignificativo: { ...PARAMETROS_PADRAO.naoSignificativo, ...p.naoSignificativo },
      lupa: { solido: { ...PARAMETROS_PADRAO.lupa.solido, ...p.lupa.solido }, liquido: { ...PARAMETROS_PADRAO.lupa.liquido, ...p.lupa.liquido } }, lactose: p.lactose,
    }
    await gravarConfig(db, 'empresa', { nome: d.nome, cmvPadrao: d.cmvPadrao, parametros })
    await auditar(db, c.get('u').nome, 'alterou os ajustes da empresa', 'empresa', d)
    await ganchos?.empresaRenomeada(d.nome)
    return c.json(await empresa(db))
  })
  app.put('/api/unidades', async (c) => {
    exigir(c.get('u'), 'admin')
    const d = await corpo(c, z.array(z.object({ id: z.string().min(1).max(60), nome: z.string().trim().min(1).max(80) })).min(1).max(50))
    await gravarConfig(db, 'unidades', d)
    await auditar(db, c.get('u').nome, 'alterou as unidades', 'unidades', d)
    return c.json(d)
  })
  app.put('/api/modelos', async (c) => {
    exigir(c.get('u'), 'admin', 'rt')
    const d = await corpo(c, z.array(ModeloZ).min(1).max(50))
    await gravarConfig(db, 'modelos', d)
    await auditar(db, c.get('u').nome, 'alterou os modelos de etiqueta', 'modelos', d.map((m) => m.nome))
    return c.json(d)
  })
  if (!ganchos) {
    app.get('/api/usuarios', async (c) => {
      exigir(c.get('u'), 'admin')
      return c.json((await db.todos<Parameters<typeof usuarioDe>[0]>('SELECT * FROM usuarios ORDER BY nome')).map(usuarioDe))
    })
    app.put('/api/usuarios/:id', async (c) => {
      const eu = c.get('u')
      exigir(eu, 'admin')
      const d = await corpo(c, z.object({ nome: z.string().trim().min(1).max(120), login: z.string().trim().min(2).max(40), senha: z.string().min(6).max(200).optional(), perfis: z.array(z.enum(PERFIS)).min(1), unidades: z.array(z.string()), ativo: z.boolean() }))
      const id = c.req.param('id')
      const existe = Boolean(await db.um('SELECT 1 FROM usuarios WHERE id = ?', id))
      if (id === eu.id && (!d.ativo || !d.perfis.includes('admin'))) throw new Erro(400, 'Você não pode tirar o seu próprio acesso de administrador.')
      if (await db.um('SELECT 1 FROM usuarios WHERE lower(login) = lower(?) AND id != ?', d.login, id)) throw new Erro(409, 'Já existe alguém com esse usuário.')
      if (!existe && !d.senha) throw new Erro(400, 'Defina uma senha.')
      if (existe) {
        await db.rodar('UPDATE usuarios SET nome = ?, login = ?, perfis = ?, unidades = ?, ativo = ? WHERE id = ?', d.nome, d.login, JSON.stringify(d.perfis), JSON.stringify(d.unidades), d.ativo ? 1 : 0, id)
        if (d.senha) await db.rodar('UPDATE usuarios SET senha = ? WHERE id = ?', hashSenha(d.senha), id)
        if ((!d.ativo || d.senha) && id !== eu.id) await db.rodar('DELETE FROM sessoes WHERE usuario_id = ?', id)
      } else {
        await db.rodar('INSERT INTO usuarios (id, nome, login, senha, perfis, unidades, ativo) VALUES (?, ?, ?, ?, ?, ?, ?)', id, d.nome, d.login, hashSenha(d.senha!), JSON.stringify(d.perfis), JSON.stringify(d.unidades), d.ativo ? 1 : 0)
      }
      await auditar(db, eu.nome, existe ? 'alterou usuário' : 'criou usuário', id, { nome: d.nome, perfis: d.perfis })
      return c.json({ ok: true })
    })
  }

  return app
}
