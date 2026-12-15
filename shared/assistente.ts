import { precoPorGrama } from './calculo.ts'
import type { Cardapio, TipoCardapio } from './cardapio.ts'
import { PRATO_PRONTO } from './norma.ts'
import { novoPrato, type Contexto, type Item, type PrecoCompra, type Prato, type Unidade } from './tipos.ts'

/**
 * Assistente de nova ficha: perguntas fixas, uma por vez. Este módulo decide quais perguntas
 * valem para as opções marcadas e transforma as respostas em prato, preços e cardápio.
 */

export type Opcao = 'ficha' | 'preco' | 'cardapio'

export type ItemConferido = {
  ref: { tipo: 'ingrediente' | 'preparo'; id: string }
  nome: string; qtd: number | null; unidade: Unidade; estado: 'cru' | 'pronto' | null
}

export type PrecoResposta = { ingredienteId: string; valor: number; tamanho: number; unidade: PrecoCompra['unidade']; fornecedor: string }

export type RespostaCardapio = { cardapioId: string; tipoNovo: TipoCardapio; secaoId: string; secaoNova: string }

export type Respostas = {
  pratoExistente: string | null
  nome: string
  estado: 'solido' | 'liquido'
  itens: ItemConferido[]
  pesoFinal: number | null
  conteudo: number | null
  porcaoRef: string
  precos: Record<string, PrecoResposta | 'pular'>
  extras: { nome: string; custo: number }[]
  cmvAlvo: number | null
  praticado: number | null
  cardapio: RespostaCardapio | null
}

/** `cardapioId` e `secaoId` com este valor = criar um novo. */
export const NOVO = 'novo'

export const respostasVazias = (): Respostas => ({
  pratoExistente: null, nome: '', estado: 'solido', itens: [], pesoFinal: null, conteudo: null, porcaoRef: PRATO_PRONTO,
  precos: {}, extras: [], cmvAlvo: null, praticado: null, cardapio: null,
})

export type IdPergunta = 'prato' | 'nome' | 'estado' | 'ingredientes' | 'pesoFinal' | 'embalagem' | 'porcao' | 'extras' | 'cmv' | 'cardapio'
export type Pergunta = { id: IdPergunta } | { id: 'preco'; ingredienteId: string; nome: string }

export const chavePergunta = (p: Pergunta): string => (p.id === 'preco' ? `preco:${p.ingredienteId}` : p.id)

/** Itens que a ficha vai ter: os conferidos agora, ou os do prato existente. */
function itensDaFicha(opcoes: Opcao[], r: Respostas, ctx: Contexto): ItemConferido[] {
  if (opcoes.includes('ficha')) return r.itens
  const p = r.pratoExistente ? ctx.pratos.get(r.pratoExistente) : undefined
  return (p?.itens ?? []).map((i) => ({
    ref: i.ref,
    nome: (i.ref.tipo === 'ingrediente' ? ctx.ingredientes.get(i.ref.id)?.nome : ctx.pratos.get(i.ref.id)?.nome) ?? 'item',
    qtd: i.qtd, unidade: i.unidade, estado: i.estado,
  }))
}

/** Ingredientes sem preço de compra que dê para usar. Ingrediente ainda não cadastrado (da TACO) também não tem. */
export function semPreco(opcoes: Opcao[], r: Respostas, ctx: Contexto): { ingredienteId: string; nome: string }[] {
  const vistos = new Set<string>()
  const lista: { ingredienteId: string; nome: string }[] = []
  for (const i of itensDaFicha(opcoes, r, ctx)) {
    if (i.ref.tipo !== 'ingrediente' || vistos.has(i.ref.id)) continue
    vistos.add(i.ref.id)
    const ing = ctx.ingredientes.get(i.ref.id)
    if (!ing || precoPorGrama(ing) === null) lista.push({ ingredienteId: i.ref.id, nome: ing?.nome ?? i.nome })
  }
  return lista
}

export function perguntas(opcoes: Opcao[], r: Respostas, ctx: Contexto): Pergunta[] {
  const lista: Pergunta[] = []
  const ficha = opcoes.includes('ficha')
  if (!ficha) lista.push({ id: 'prato' })
  else for (const id of ['nome', 'estado', 'ingredientes', 'pesoFinal', 'embalagem', 'porcao'] as const) lista.push({ id })
  if (opcoes.includes('preco')) {
    for (const s of semPreco(opcoes, r, ctx)) lista.push({ id: 'preco', ...s })
    lista.push({ id: 'extras' }, { id: 'cmv' })
  }
  if (opcoes.includes('cardapio')) lista.push({ id: 'cardapio' })
  return lista
}

export function montarPrato(id: string, opcoes: Opcao[], r: Respostas, base: Prato | null, novoId: () => string): Prato {
  const p: Prato = base ? structuredClone(base) : novoPrato(id, r.nome.trim() || 'Novo prato', r.porcaoRef || PRATO_PRONTO)
  if (!base) {
    p.estado = r.estado
    p.itens = r.itens.map((i): Item => ({ id: novoId(), ref: i.ref, qtd: i.qtd, unidade: i.unidade, estado: i.estado, fator: null, preparo: '' }))
    p.pesoFinal = r.pesoFinal
    p.conteudo = r.conteudo
  }
  if (opcoes.includes('preco')) {
    p.preco = {
      ...p.preco,
      cmvAlvo: r.cmvAlvo,
      praticado: r.praticado,
      extras: [...p.preco.extras, ...r.extras.filter((e) => e.nome.trim()).map((e) => ({ id: novoId(), nome: e.nome.trim(), custo: e.custo }))],
    }
  }
  return p
}

export function precosParaGravar(r: Respostas, data: string, novoId: () => string): { ingredienteId: string; preco: PrecoCompra }[] {
  return Object.values(r.precos).flatMap((p) => (p === 'pular' ? [] : [{
    ingredienteId: p.ingredienteId,
    preco: { id: novoId(), data, fornecedor: p.fornecedor.trim(), tamanho: p.tamanho, unidade: p.unidade, valor: p.valor },
  }]))
}

export function colocarNoCardapio(c: Cardapio, pratoId: string, secaoId: string, secaoNova: string, novoId: () => string): Cardapio {
  const n = structuredClone(c)
  let secao = secaoId === NOVO ? undefined : n.secoes.find((s) => s.id === secaoId)
  if (!secao) {
    secao = { id: novoId(), titulo: secaoNova.trim() || 'Pratos', itens: [] }
    n.secoes.push(secao)
  }
  if (!n.secoes.some((s) => s.itens.some((i) => i.pratoId === pratoId))) secao.itens.push({ pratoId, destaque: false })
  return n
}
