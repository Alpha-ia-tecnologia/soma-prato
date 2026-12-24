import { randomBytes, randomUUID } from 'node:crypto'
import type { Hono } from 'hono'
import { z } from 'zod'
import { analisar } from '../shared/analise.ts'
import { numero } from '../shared/arredondar.ts'
import { NOME_LUPA } from '../shared/advertencias.ts'
import {
  barrarAlegacao, CardapioZ, FORMATOS, IDENTIDADE_PADRAO, IdentidadeZ, LAYOUT_PADRAO, LayoutZ, itemPronto, montarCardapio, mudancas, nomesAlergenicos,
  pratosElegiveis, TIPOS_CARDAPIO, type Cardapio, type CardapioPronto, type Fontes, type Identidade, type ItemPronto, type Layout, type Mostrar, type Validacao,
  type VersaoAprovada, type Vitrine,
} from '../shared/cardapio.ts'
import type { Prato } from '../shared/tipos.ts'
import { agora, auditar, gravarConfig, gravarDoc, json, lerConfig, lerDoc, lerDocs, transacao, type Banco } from './db.ts'
import { cabecalhosArquivo, tipoDeArquivo, type Ferramentas } from './entrada.ts'
import { analiseServidor, contexto, empresa } from './estado.ts'
import { corpo, Erro, exigir, type Vars } from './http.ts'
import { ErroIa, type Criador, type Ilustrador, type LayoutIA } from './ia.ts'

export type OpcoesCardapio = { criador: Criador | null; ilustrador: Ilustrador | null; reservarCodigo?: (codigo: string) => Promise<boolean> }

export const identidade = (db: Banco): Promise<Identidade> => lerConfig(db, 'identidade', IDENTIDADE_PADRAO)

export async function validacoes(db: Banco): Promise<Record<string, Validacao>> {
  const rs = await db.todos<{ prato_id: string; preco: number; custo: number | null; cmv: number | null; validado_por: string; validado_em: string }>('SELECT * FROM precos_validados')
  return Object.fromEntries(rs.map((r) => [r.prato_id, { preco: r.preco, custo: r.custo, cmv: r.cmv, por: r.validado_por, em: r.validado_em }]))
}

export async function vitrines(db: Banco): Promise<Record<string, Vitrine>> {
  const rs = await db.todos<{ prato_id: string; descricao: string; descricao_ia: number; imagem_id: string | null; imagem_ia: number; atualizado: string; por: string }>('SELECT * FROM vitrine')
  return Object.fromEntries(rs.map((r) => [r.prato_id, { pratoId: r.prato_id, descricao: r.descricao, descricaoIa: Boolean(r.descricao_ia), imagemId: r.imagem_id, imagemIa: Boolean(r.imagem_ia), atualizado: r.atualizado, por: r.por }]))
}

async function gravarVitrine(db: Banco, v: Omit<Vitrine, 'atualizado'>): Promise<Vitrine> {
  const novo = { ...v, atualizado: agora() }
  await db.rodar(`INSERT INTO vitrine (prato_id, descricao, descricao_ia, imagem_id, imagem_ia, atualizado, por) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (prato_id) DO UPDATE SET descricao = excluded.descricao, descricao_ia = excluded.descricao_ia, imagem_id = excluded.imagem_id,
    imagem_ia = excluded.imagem_ia, atualizado = excluded.atualizado, por = excluded.por`,
    v.pratoId, v.descricao, v.descricaoIa ? 1 : 0, v.imagemId, v.imagemIa ? 1 : 0, novo.atualizado, v.por)
  return novo
}

/** Tudo o que o cardápio pode usar: versões aprovadas, preços validados, vitrine e o preço de venda de agora. */
export async function fontesDe(db: Banco): Promise<Fontes> {
  const ctx = await contexto(db)
  const e = await empresa(db)
  const vs = await db.todos<{ prato_id: string; numero: number; snapshot: string }>(`SELECT prato_id, numero, snapshot FROM versoes v WHERE numero = (SELECT MAX(numero) FROM versoes w WHERE w.prato_id = v.prato_id)`)
  const versoes = new Map(vs.map((r) => [r.prato_id, { numero: r.numero, snapshot: json<VersaoAprovada['snapshot']>(r.snapshot) }]))
  const vals = await validacoes(db)
  const vit = await vitrines(db)
  const precos = new Map<string, number | null>()
  return {
    pratos: ctx.pratos,
    versao: (id) => versoes.get(id) ?? null,
    validacao: (id) => vals[id] ?? null,
    vitrine: (id) => vit[id] ?? null,
    precoAtual: (id) => {
      if (!precos.has(id)) {
        const p = ctx.pratos.get(id)
        const c = p ? analisar(p, ctx, e.parametros, e.cmvPadrao).custo : null
        precos.set(id, c ? (c.praticado ?? c.sugerido) : null)
      }
      return precos.get(id) ?? null
    },
  }
}

type Base = { identidade: Awaited<ReturnType<typeof identidade>>; nome: string }
const pronto = async (db: Banco, c: Cardapio, f?: Fontes, base?: Base): Promise<CardapioPronto> =>
  montarCardapio(c, f ?? await fontesDe(db), base?.identidade ?? await identidade(db), base?.nome ?? (await empresa(db)).nome)

type LinhaVersao = { id: string; cardapio_id: string; numero: number; snapshot: string; publicado_por: string; publicado_em: string }
const ultimaVersao = (db: Banco, cardapioId: string): Promise<LinhaVersao | undefined> =>
  db.um<LinhaVersao>('SELECT * FROM cardapio_versoes WHERE cardapio_id = ? ORDER BY numero DESC LIMIT 1', cardapioId)

const itensDe = (p: CardapioPronto): ItemPronto[] => p.secoes.flatMap((s) => s.itens)
const mesmoPreco = (a: number, b: number): boolean => Math.abs(a - b) <= 0.004

/** Situação de um cardápio para a lista e o editor: o que mudou desde a última publicação (RF-79). */
async function resumo(db: Banco, c: Cardapio, f: Fontes, base?: Base): Promise<{ publicado: { numero: number; em: string; por: string } | null; mudancas: ReturnType<typeof mudancas>; pendentes: CardapioPronto['pendentes']; pronto: CardapioPronto }> {
  const atual = await pronto(db, c, f, base)
  const v = await ultimaVersao(db, c.id)
  return {
    publicado: v ? { numero: v.numero, em: v.publicado_em, por: v.publicado_por } : null,
    mudancas: v ? mudancas(json<CardapioPronto>(v.snapshot), atual) : [],
    pendentes: atual.pendentes,
    pronto: atual,
  }
}

/** O nome da empresa já aparece no topo do cardápio; repetido no subtítulo, sai. */
const semEmpresa = (s: string, nome: string): string => {
  const n = (x: string): string => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/gi, ' ').trim().toLowerCase()
  return n(s) === n(nome) ? '' : s.trim()
}

const novoCodigo = (): string => randomBytes(9).toString('base64url').toLowerCase().replace(/[^a-z0-9]/g, '').padEnd(12, '0').slice(0, 12)

const limitarLayout = (l: LayoutIA, i: number): Layout => LayoutZ.parse({ ...l, id: `opcao-${i + 1}-${randomUUID().slice(0, 8)}`, nome: l.nome.trim().slice(0, 60) || `Opção ${i + 1}`, colunas: Math.max(1, Math.min(3, Math.round(l.colunas) || 1)) })

/** Os pratos que podem entrar, descritos para a IA (sem preço: a IA não precisa nem pode mexer nele). */
function descreverPratos(f: Fontes, ids: string[]): string {
  return ids.map((id) => {
    const v = f.versao(id)!
    const a = v.snapshot.analise
    const linha = (k: string): number | undefined => a.tabela?.linhas.find((l) => l.chave === k)?.porPorcao
    const vit = f.vitrine(id)
    const partes = [
      `id: ${id}`, v.snapshot.prato.nome,
      `ingredientes: ${a.ingredientes.replace(/^ingredientes:\s*/i, '').slice(0, 400)}`,
      a.alergenicos.contem.length || a.alergenicos.derivados.length ? `alergênicos: ${nomesAlergenicos([...a.alergenicos.contem, ...a.alergenicos.derivados])}` : 'sem alergênicos declarados',
      a.lupas.length ? `lupa ALTO EM ${a.lupas.map((k) => NOME_LUPA[k]).join(', ')}` : '',
      a.porcao ? `porção ${numero(a.porcao.qtd, 0)} ${a.unidade}: ${numero(linha('energia') ?? 0, 0)} kcal, ${numero(linha('proteinas') ?? 0, 1)} g de proteínas` : '',
      a.advertencias.gluten === 'NÃO CONTÉM GLÚTEN' ? 'sem glúten' : '',
      vit?.descricao ? `descrição atual: ${vit.descricao}` : 'SEM DESCRIÇÃO',
      vit?.imagemId ? 'tem imagem' : 'sem imagem',
    ]
    return `- ${partes.filter(Boolean).join(' | ')}`
  }).join('\n')
}

async function marca(db: Banco): Promise<string> {
  const i = await identidade(db)
  return `<marca>Empresa: ${(await empresa(db)).nome}. Estilo: ${i.estilo}. Cores: fundo ${i.cores.fundo}, texto ${i.cores.texto}, destaque ${i.cores.destaque}, apoio ${i.cores.apoio}. Logo: ${i.logoId ? 'sim' : 'não'}.</marca>`
}

export function rotasCardapio(app: Hono<Vars>, db: Banco, o: OpcoesCardapio, fer: Ferramentas): void {
  const criador = (): Criador => {
    if (!o.criador) throw new Erro(503, 'A IA não está configurada: preencha ANTHROPIC_API_KEY no .env e reinicie o app.')
    return o.criador
  }
  const lerCardapio = async (id: string): Promise<Cardapio> => {
    const d = await lerDoc<Cardapio>(db, 'cardapio', id)
    if (!d) throw new Erro(404, 'Cardápio não encontrado.')
    return d.dados
  }

  /** O número da versão sai e é gravado sob este lock: duas publicações juntas não repetem o número. */
  const travarVersoes = (cardapioId: string): Promise<unknown> =>
    db.um(`SELECT pg_advisory_xact_lock(hashtext(current_schema() || ':cardapio:' || ?::text))`, cardapioId)
  const gravarVersao = (id: string, cardapioId: string, numero: number, p: CardapioPronto, por: string): Promise<unknown> =>
    db.rodar('INSERT INTO cardapio_versoes (id, cardapio_id, numero, snapshot, publicado_por, publicado_em) VALUES (?, ?, ?, ?, ?, ?)', id, cardapioId, numero, JSON.stringify(p), por, agora())

  // ---------- Preço validado pelo gestor (RF-72) ----------
  app.post('/api/pratos/:id/validar-preco', async (c) => {
    const u = c.get('u')
    exigir(u, 'gestor', 'admin')
    const { preco } = await corpo(c, z.object({ preco: z.number().positive() }))
    const s = await analiseServidor(db, c.req.param('id'))
    if (!s) throw new Erro(404, 'Prato não encontrado.')
    const custo = s.analise.custo
    const atual = custo.praticado ?? custo.sugerido
    if (atual === null) throw new Erro(400, 'O prato ainda não tem preço de venda: informe o preço praticado ou complete os preços dos ingredientes.')
    if (Math.abs(atual - preco) > 0.004) throw new Erro(409, 'O preço mudou enquanto você conferia. Confira de novo.')
    const cmv = custo.total !== null ? custo.total / preco : null
    await db.rodar(`INSERT INTO precos_validados (prato_id, preco, custo, cmv, validado_por, validado_em) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (prato_id) DO UPDATE SET preco = excluded.preco, custo = excluded.custo, cmv = excluded.cmv, validado_por = excluded.validado_por, validado_em = excluded.validado_em`,
      s.prato.id, preco, custo.total, cmv, u.nome, agora())
    await auditar(db, u.nome, 'validou o preço de venda', s.prato.id, { nome: s.prato.nome, preco, custo: custo.total, cmv })
    return c.json((await validacoes(db))[s.prato.id])
  })
  app.delete('/api/pratos/:id/validar-preco', async (c) => {
    const u = c.get('u')
    exigir(u, 'gestor', 'admin')
    const r = await db.rodar('DELETE FROM precos_validados WHERE prato_id = ?', c.req.param('id'))
    if (r.changes) await auditar(db, u.nome, 'retirou a validação do preço', c.req.param('id'))
    return c.json({ ok: true })
  })

  // ---------- Identidade visual (RF-73) ----------
  app.put('/api/identidade', async (c) => {
    const u = c.get('u')
    exigir(u, 'admin', 'gestor')
    const d = await corpo(c, IdentidadeZ)
    if (d.logoId) {
      const a = await fer.arquivo(d.logoId)
      if (!['image/png', 'image/svg+xml', 'image/jpeg', 'image/webp'].includes(a.tipo)) throw new Erro(400, 'O logo precisa ser PNG, SVG, JPEG ou WebP.')
      d.logoTipo = a.tipo
    } else d.logoTipo = null
    await gravarConfig(db, 'identidade', d)
    await auditar(db, u.nome, 'alterou a identidade visual', 'identidade', d)
    return c.json(d)
  })

  // ---------- Descrição e imagem do prato (RF-75, RF-81) ----------
  app.put('/api/vitrine/:pratoId', async (c) => {
    const u = c.get('u')
    exigir(u, 'rt', 'gestor', 'admin')
    const d = await corpo(c, z.object({ descricao: z.string().trim().max(200), descricaoIa: z.boolean(), imagemId: z.string().max(60).nullable() }))
    const pratoId = c.req.param('pratoId')
    if (!(await lerDoc<Prato>(db, 'prato', pratoId))) throw new Erro(404, 'Prato não encontrado.')
    const barrada = d.descricao ? barrarAlegacao(d.descricao) : null
    if (barrada) throw new Erro(400, `Tire da descrição: ${barrada}`)
    if (d.imagemId) {
      const a = await fer.arquivo(d.imagemId)
      if (tipoDeArquivo(a.tipo) !== 'imagem') throw new Erro(400, 'A imagem do prato precisa ser uma foto (JPEG, PNG ou WebP).')
    }
    // A marca "ilustração" é do servidor: só vale para imagens que ele mesmo gerou (RF-81).
    const ia = d.imagemId ? Boolean(await db.um(`SELECT 1 FROM ia_registros WHERE tipo = 'ilustracao' AND situacao != 'erro' AND arquivos = ?`, JSON.stringify([d.imagemId]))) : false
    const v = await gravarVitrine(db, { pratoId, descricao: d.descricao, descricaoIa: d.descricao ? d.descricaoIa : false, imagemId: d.imagemId, imagemIa: ia, por: u.nome })
    await auditar(db, u.nome, 'alterou a descrição ou a imagem do cardápio', pratoId, { descricao: v.descricao, descricaoIa: v.descricaoIa, imagemIa: v.imagemIa })
    return c.json(v)
  })

  // ---------- Cardápios (RF-74, RF-78, RF-79, RF-80) ----------
  app.get('/api/cardapios', async (c) => {
    exigir(c.get('u'), 'rt', 'gestor', 'admin')
    const f = await fontesDe(db)
    const docs = (await lerDocs<Cardapio>(db, 'cardapio')).filter((d) => !d.dados.arquivado)
    // Em sequência e com identidade e empresa lidas uma vez: não ocupa o pool com uma conexão por cardápio.
    const base = { identidade: await identidade(db), nome: (await empresa(db)).nome }
    const lista = []
    for (const d of docs) lista.push({ ...d, ...(await resumo(db, d.dados, f, base)) })
    return c.json(lista)
  })

  app.get('/api/cardapios/:id', async (c) => {
    exigir(c.get('u'), 'rt', 'gestor', 'admin')
    const d = await lerDoc<Cardapio>(db, 'cardapio', c.req.param('id'))
    if (!d) throw new Erro(404, 'Cardápio não encontrado.')
    const f = await fontesDe(db)
    const versoes = await db.todos('SELECT id, numero, publicado_por, publicado_em FROM cardapio_versoes WHERE cardapio_id = ? ORDER BY numero DESC', d.dados.id)
    return c.json({ doc: d, ...(await resumo(db, d.dados, f)), versoes, elegiveis: pratosElegiveis(f).map((p) => ({ id: p.id, nome: p.nome })) })
  })

  app.put('/api/cardapios/:id', async (c) => {
    const u = c.get('u')
    exigir(u, 'rt', 'gestor', 'admin')
    const { dados, rev } = await corpo(c, z.object({ dados: CardapioZ, rev: z.number().int() }))
    if (dados.id !== c.req.param('id')) throw new Erro(400, 'Identificador não confere.')
    const atual = await lerDoc<Cardapio>(db, 'cardapio', dados.id)
    if (atual && atual.dados.codigo !== dados.codigo) throw new Erro(400, 'O endereço público do cardápio não muda.')
    if (!atual) {
      const usado = async (codigo: string): Promise<boolean> => (await lerDocs<Cardapio>(db, 'cardapio')).some((d) => d.dados.codigo === codigo)
      const indisponivel = async (codigo: string): Promise<boolean> => (await usado(codigo)) || Boolean(o.reservarCodigo && !(await o.reservarCodigo(codigo)))
      if (await indisponivel(dados.codigo)) {
        do dados.codigo = novoCodigo()
        while (await indisponivel(dados.codigo))
      }
    }
    const d = await gravarDoc(db, 'cardapio', dados, rev, u.nome)
    if (!d) throw new Erro(409, 'Alguém salvou este cardápio antes de você.', atual)
    if (!atual) await auditar(db, u.nome, 'criou cardápio', dados.id, { nome: dados.nome })
    const f = await fontesDe(db)
    return c.json({ doc: d, ...(await resumo(db, d.dados, f)) })
  })

  app.post('/api/cardapios/:id/publicar', async (c) => {
    const u = c.get('u')
    exigir(u, 'rt', 'gestor', 'admin')
    const cd = await lerCardapio(c.req.param('id'))
    const p = await pronto(db, cd)
    if (!p.secoes.some((s) => s.itens.length)) throw new Erro(400, 'O cardápio não tem nenhum prato pronto para publicar.')
    const id = randomUUID()
    const numero = await transacao(db, async () => {
      await travarVersoes(cd.id)
      const n = ((await ultimaVersao(db, cd.id))?.numero ?? 0) + 1
      await gravarVersao(id, cd.id, n, p, u.nome)
      return n
    })
    await auditar(db, u.nome, `publicou a versão ${numero} do cardápio`, cd.id, { nome: cd.nome, pendentes: p.pendentes })
    return c.json({ id, numero, codigo: cd.codigo })
  })

  // ---------- Levar só o preço validado ao que está no ar ----------
  /** Cardápios publicados que ainda mostram este prato por um preço diferente do validado. */
  app.get('/api/pratos/:id/precos-no-ar', async (c) => {
    exigir(c.get('u'), 'rt', 'gestor', 'admin')
    const pratoId = c.req.param('id')
    const val = (await validacoes(db))[pratoId]
    const lista: { id: string; nome: string; preco: number }[] = []
    if (!val) return c.json(lista)
    for (const { dados: cd } of await lerDocs<Cardapio>(db, 'cardapio')) {
      const v = cd.arquivado ? undefined : await ultimaVersao(db, cd.id)
      const p = v && json<CardapioPronto>(v.snapshot)
      const item = p?.mostrar.preco ? itensDe(p).find((i) => i.pratoId === pratoId) : undefined
      if (item && !mesmoPreco(item.preco, val.preco)) lista.push({ id: cd.id, nome: cd.nome, preco: item.preco })
    }
    return c.json(lista.sort((x, y) => x.nome.localeCompare(y.nome, 'pt-BR')))
  })
  /** Parte da versão que está no ar, e não do rascunho: o que alguém deixou pela metade no editor não é publicado junto. */
  app.post('/api/cardapios/:id/publicar-preco', async (c) => {
    const u = c.get('u')
    exigir(u, 'rt', 'gestor', 'admin')
    const { pratoId } = await corpo(c, z.object({ pratoId: z.string() }))
    const cd = await lerCardapio(c.req.param('id'))
    const val = (await validacoes(db))[pratoId]
    if (!val) throw new Erro(400, 'Valide o preço antes de publicar.')
    const r = await transacao(db, async () => {
      await travarVersoes(cd.id)
      const v = cd.arquivado ? undefined : await ultimaVersao(db, cd.id)
      if (!v) throw new Erro(404, 'Este cardápio não está publicado.')
      const p = json<CardapioPronto>(v.snapshot)
      const item = itensDe(p).find((i) => i.pratoId === pratoId)
      if (!item) throw new Erro(404, 'Este prato não está no cardápio publicado.')
      if (mesmoPreco(item.preco, val.preco)) return { id: v.id, numero: v.numero, nome: item.nome, antes: null }
      const secoes = p.secoes.map((s) => ({ ...s, itens: s.itens.map((i) => (i.pratoId === pratoId ? { ...i, preco: val.preco } : i)) }))
      const id = randomUUID()
      await gravarVersao(id, cd.id, v.numero + 1, { ...p, secoes }, u.nome)
      return { id, numero: v.numero + 1, nome: item.nome, antes: item.preco }
    })
    if (r.antes !== null) await auditar(db, u.nome, `publicou a versão ${r.numero} do cardápio`, cd.id, { nome: cd.nome, prato: r.nome, preco: { antes: r.antes, agora: val.preco } })
    return c.json({ id: r.id, numero: r.numero, codigo: cd.codigo })
  })

  app.get('/api/cardapios/versoes/:id', async (c) => {
    exigir(c.get('u'), 'rt', 'gestor', 'admin')
    const v = await db.um<LinhaVersao>('SELECT * FROM cardapio_versoes WHERE id = ?', c.req.param('id'))
    if (!v) throw new Erro(404, 'Versão não encontrada.')
    return c.json({ ...v, snapshot: json<CardapioPronto>(v.snapshot) })
  })

  // ---------- Link público, sem login (RF-80) ----------
  const publicado = async (codigo: string): Promise<{ c: Cardapio; v: LinhaVersao }> => {
    const r = await db.um<{ id: string }>(`SELECT id FROM docs WHERE tipo = 'cardapio' AND (dados::jsonb ->> 'codigo') = ?`, codigo)
    const cd = r ? (await lerDoc<Cardapio>(db, 'cardapio', r.id))?.dados : undefined
    const v = cd && !cd.arquivado ? await ultimaVersao(db, cd.id) : undefined
    if (!cd || !v) throw new Erro(404, 'Este cardápio não está publicado.')
    return { c: cd, v }
  }
  app.get('/publico/cardapio/:codigo', async (c) => {
    const { v } = await publicado(c.req.param('codigo'))
    c.header('cache-control', 'no-cache')
    return c.json({ pronto: json<CardapioPronto>(v.snapshot), numero: v.numero, publicadoEm: v.publicado_em })
  })
  app.get('/publico/cardapio/:codigo/imagem/:arquivoId', async (c) => {
    const { v } = await publicado(c.req.param('codigo'))
    const p = json<CardapioPronto>(v.snapshot)
    const id = c.req.param('arquivoId')
    // Só sai a imagem que está na versão publicada.
    const permitidas = new Set([p.identidade.logoId, ...p.secoes.flatMap((s) => s.itens.map((i) => i.imagem?.id))].filter(Boolean))
    if (!permitidas.has(id)) throw new Erro(404, 'Imagem não encontrada.')
    const a = await fer.arquivo(id)
    return c.body(a.bytes as Uint8Array<ArrayBuffer>, 200, { ...cabecalhosArquivo(a), 'cache-control': 'public, max-age=86400' })
  })

  // ---------- IA: montar, ajustar, descrever, paleta e ilustração ----------
  app.post('/api/ia/cardapio', async (c) => {
    const u = c.get('u')
    exigir(u, 'rt', 'gestor', 'admin')
    const d = await corpo(c, z.object({ tipo: z.enum(['executivo', 'fit', 'semanal', 'outro']), formato: z.enum(Object.keys(FORMATOS) as [keyof typeof FORMATOS]), pedido: z.string().max(2000), audioId: z.string().max(60).optional() }))
    const cr = criador()
    const transcricao = d.audioId ? await fer.transcrever(d.audioId) : null
    const pedido = [d.pedido.trim(), transcricao].filter(Boolean).join('\n')
    const f = await fontesDe(db)
    const ids = pratosElegiveis(f).map((p) => p.id)
    if (!ids.length) throw new Erro(400, 'Ainda não há pratos prontos para o cardápio: cada prato precisa da tabela aprovada pelo RT e do preço validado pelo gestor.')
    const fmt = FORMATOS[d.formato]
    const ctx = [
      await marca(db),
      `<tipo>${TIPOS_CARDAPIO.find((t) => t[0] === d.tipo)![1]}</tipo>`,
      `<formato>${fmt.nome} (${fmt.w} × ${fmt.h ?? 'altura livre'} px)</formato>`,
      `<pratos>\n${descreverPratos(f, ids)}\n</pratos>`,
    ].join('\n')
    const { registroId, resposta: r } = await fer.registrar(u.nome, 'cardapio', 'cardapio', d.audioId ? [d.audioId] : [], { contexto: ctx, pedido }, () => cr.cardapio(ctx, pedido))
    const validos = new Set(ids)
    // A IA só escolhe entre os pratos prontos; um id inventado ou repetido é descartado.
    const usados = new Set<string>()
    const secoes = r.secoes.map((s) => ({
      id: randomUUID(), titulo: s.titulo.trim().slice(0, 80),
      itens: s.pratoIds.filter((id) => validos.has(id) && !usados.has(id) && usados.add(id)).map((pratoId) => ({ pratoId, destaque: r.destacar.includes(pratoId) })),
    })).filter((s) => s.itens.length)
    const semDescricao = new Set(ids.filter((id) => !f.vitrine(id)?.descricao))
    const descricoes = r.descricoes.filter((x) => semDescricao.has(x.pratoId)).map((x) => {
      const texto = x.texto.trim().slice(0, 200)
      return { pratoId: x.pratoId, nome: f.pratos.get(x.pratoId)!.nome, texto, barrada: barrarAlegacao(texto) }
    })
    const layouts = r.layouts.slice(0, 3).map(limitarLayout)
    if (layouts.length < 2) layouts.push(...[LAYOUT_PADRAO, { ...LAYOUT_PADRAO, id: 'colunas', nome: 'Duas colunas', modelo: 'colunas' as const, colunas: 2, alinhamento: 'esquerda' as const }].slice(0, 2 - layouts.length))
    return c.json({
      registroId, transcricao,
      // Para a prévia das opções: os pratos como sairiam (preço validado, tabela aprovada) e a identidade atual.
      itens: ids.map((id) => itemPronto(id, false, f)).filter(Boolean), identidade: await identidade(db), empresa: (await empresa(db)).nome,
      proposta: { titulo: r.titulo.trim().slice(0, 120), subtitulo: semEmpresa(r.subtitulo, (await empresa(db)).nome).slice(0, 200), rodape: r.rodape.trim().slice(0, 300), secoes, descricoes, layouts, mostrar: r.mostrar as Mostrar, resposta: r.resposta },
    })
  })

  app.post('/api/ia/cardapio/ajustar', async (c) => {
    const u = c.get('u')
    exigir(u, 'rt', 'gestor', 'admin')
    const d = await corpo(c, z.object({ cardapio: CardapioZ, pedido: z.string().trim().min(2).max(1000), audioId: z.string().max(60).optional() }))
    const cr = criador()
    const transcricao = d.audioId ? await fer.transcrever(d.audioId) : null
    const pedido = [d.pedido, transcricao].filter(Boolean).join('\n')
    const cd = d.cardapio
    const nomes = (await contexto(db)).pratos
    const ctx = [
      await marca(db),
      `<formato>${FORMATOS[cd.formato].nome}</formato>`,
      `<layout>${JSON.stringify({ ...cd.layout, id: undefined })}</layout>`,
      `<mostrar>${JSON.stringify(cd.mostrar)}</mostrar>`,
      `<secoes>\n${cd.secoes.map((s) => `${s.titulo}:\n${s.itens.map((i) => `- id: ${i.pratoId} | ${nomes.get(i.pratoId)?.nome ?? '?'}${i.destaque ? ' | em destaque' : ''}`).join('\n')}`).join('\n')}\n</secoes>`,
    ].join('\n')
    const { registroId, resposta: r } = await fer.registrar(u.nome, 'cardapio-ajuste', cd.id, d.audioId ? [d.audioId] : [], { contexto: ctx, pedido }, () => cr.ajustarCardapio(ctx, pedido))
    const noCardapio = new Set(cd.secoes.flatMap((s) => s.itens.map((i) => i.pratoId)))
    const ordem = r.ordem?.map((s) => ({ secao: s.secao.trim().slice(0, 80), pratoIds: s.pratoIds.filter((id) => noCardapio.has(id)) })) ?? null
    return c.json({
      registroId, transcricao, resposta: r.resposta,
      layout: { ...limitarLayout(r.layout, 0), id: cd.layout.id, nome: cd.layout.nome },
      destacar: r.destacar.filter((id) => noCardapio.has(id)), tirarDestaque: r.tirarDestaque.filter((id) => noCardapio.has(id)),
      mostrar: r.mostrar, ordem,
    })
  })

  app.post('/api/ia/descricoes', async (c) => {
    const u = c.get('u')
    exigir(u, 'rt', 'gestor', 'admin')
    const { pratoIds } = await corpo(c, z.object({ pratoIds: z.array(z.string().max(60)).min(1).max(40) }))
    const cr = criador()
    const f = await fontesDe(db)
    const ids = pratoIds.filter((id) => f.versao(id))
    if (!ids.length) throw new Erro(400, 'A descrição usa a tabela aprovada: aprove o prato antes.')
    const ctx = `<pratos>\n${descreverPratos(f, ids)}\n</pratos>`
    const { registroId, resposta: r } = await fer.registrar(u.nome, 'descricao', ids.join(','), [], { contexto: ctx }, () => cr.descricoes(ctx))
    const validos = new Set(ids)
    return c.json({ registroId, itens: r.itens.filter((x) => validos.has(x.pratoId)).map((x) => ({ pratoId: x.pratoId, texto: x.texto.trim().slice(0, 200), barrada: barrarAlegacao(x.texto) })) })
  })

  app.post('/api/ia/paleta', async (c) => {
    const u = c.get('u')
    exigir(u, 'admin', 'gestor')
    const { arquivoId } = await corpo(c, z.object({ arquivoId: z.string().max(60) }))
    const cr = criador()
    const [bloco] = await fer.blocosDe([arquivoId])
    const { registroId, resposta: r } = await fer.registrar(u.nome, 'paleta', 'identidade', [arquivoId], {}, () => cr.paleta(bloco!))
    const cor = (v: string, padrao: string): string => (/^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim().toUpperCase() : padrao)
    const p = IDENTIDADE_PADRAO.cores
    return c.json({ registroId, cores: { fundo: cor(r.cores.fundo, p.fundo), texto: cor(r.cores.texto, p.texto), destaque: cor(r.cores.destaque, p.destaque), apoio: cor(r.cores.apoio, p.apoio) }, estilo: r.estilo, fonteTitulo: r.fonteTitulo, fonteTexto: r.fonteTexto, explicacao: r.explicacao })
  })

  app.post('/api/ia/ilustracao', async (c) => {
    const u = c.get('u')
    exigir(u, 'rt', 'gestor', 'admin')
    const { pratoId } = await corpo(c, z.object({ pratoId: z.string().max(60) }))
    if (!o.ilustrador) throw new Erro(503, 'As ilustrações não estão configuradas: preencha OPENAI_API_KEY no .env e reinicie o app.')
    const f = await fontesDe(db)
    const v = f.versao(pratoId)
    const prato = f.pratos.get(pratoId)
    if (!prato) throw new Erro(404, 'Prato não encontrado.')
    const ingredientes = (v?.snapshot.analise.ingredientes ?? prato.itens.map((i) => i.ref.id).join(', ')).replace(/^ingredientes:\s*/i, '').slice(0, 300)
    const estilo = { classico: 'classic restaurant plating', moderno: 'modern minimal plating', rustico: 'rustic home-style plating on wood', minimalista: 'minimal plating on a plain background' }[(await identidade(db)).estilo]
    const prompt = `Appetizing food photograph of the Brazilian dish "${prato.nome}" made with: ${ingredientes}. ${estilo}, soft natural light, 45-degree angle, a single portion on a plate. No text, no letters, no logos, no people, no hands.`
    const ilustrador = o.ilustrador
    const { registroId, resposta: bytes } = await fer.registrar(u.nome, 'ilustracao', pratoId, [], { prompt }, async () => {
      try { return await ilustrador(prompt) } catch (e) { if (e instanceof ErroIa) throw e; throw new ErroIa('O serviço de imagens não respondeu. Tente de novo.') }
    })
    const a = await fer.salvarArquivo(u.nome, `ilustracao-${prato.nome}.jpg`, 'image/jpeg', bytes)
    // Guarda qual arquivo saiu desta geração (o registro fica com o id da imagem, não com os bytes).
    await db.rodar('UPDATE ia_registros SET arquivos = ?, resposta = ? WHERE id = ?', JSON.stringify([a.id]), JSON.stringify({ arquivoId: a.id, bytes: bytes.length }), registroId)
    return c.json({ registroId, arquivo: a })
  })

  // ---------- Relatório de etiquetas impressas por período (RF-68) ----------
  app.get('/api/relatorios/impressoes', async (c) => {
    const u = c.get('u')
    exigir(u, 'rt', 'gestor', 'admin')
    const de = c.req.query('de') ?? ''
    const ate = c.req.query('ate') ?? ''
    if (!/^\d{4}-\d{2}-\d{2}$/.test(de) || !/^\d{4}-\d{2}-\d{2}$/.test(ate)) throw new Erro(400, 'Informe o período (de e até).')
    const rs = await db.todos<{ id: string; em: string; usuario: string; unidade_id: string | null; prato_id: string; copias: number; situacao: string; registro: string }>(`SELECT id, em, usuario, unidade_id, prato_id, copias, situacao, registro FROM impressoes
      WHERE em >= ? AND em < ? AND situacao NOT IN ('falhou', 'cancelada') ORDER BY em`, `${de}T00:00:00`, `${ate}T23:59:59.999Z`)
    return c.json(rs.map((r) => {
      const reg = json<{ prato: string; versao: number; campos: { lote: string; validade: string }; formato: string }>(r.registro)
      return { id: r.id, em: r.em, usuario: r.usuario, unidadeId: r.unidade_id, pratoId: r.prato_id, prato: reg.prato, versao: reg.versao, copias: r.copias, situacao: r.situacao, lote: reg.campos.lote, validade: reg.campos.validade, formato: reg.formato }
    }))
  })
}

