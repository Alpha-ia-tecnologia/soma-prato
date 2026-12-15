import type { Sugestao } from '../../../shared/busca.ts'
import { converterMedida, type Conversao } from '../../../shared/medidas.ts'
import type { Contexto, Ingrediente, Item, PrecoCompra, Prato, Unidade } from '../../../shared/tipos.ts'
import { api } from '../../api.ts'
import type { Doc, EstadoServidor } from '../../estado.tsx'
import { hoje } from './Perguntas.tsx'

/** Item como o servidor devolve: a leitura da IA, a conversão de medida e as sugestões da base. */
export type ItemLido = {
  texto: string; nome: string; nomeBusca: string; qtd: number | null; unidade: string | null; estado: 'cru' | 'pronto' | null
  preco: { valor: number; qtd: number | null; unidade: string | null } | null; confianca: number
  conversao: Conversao | null; sugestoes: Sugestao[]
}
export type Leitura = { nome: string | null; rendimento: { qtd: number; unidade: string } | null; itens: ItemLido[]; avisos: string[] }
export type Origem = NonNullable<Prato['origens']>[number]

/** O que vai para a receita depois da conferência. */
export type Escolhido = { tipo: 'ingrediente' | 'preparo' | 'taco'; id: string; nome: string }
export type Rascunho = {
  chave: string; texto: string; nome: string; confianca: number; sugestoes: Sugestao[]
  escolha: Escolhido | null; qtd: number | null; unidade: Unidade; estado: 'cru' | 'pronto' | null
  medida: string | null; estimada: boolean; unidadeDesconhecida: string | null
  preco: { valor: number; qtd: number; unidade: Unidade } | null; usarPreco: boolean; incluir: boolean
}

/** Sugestão forte o bastante para já vir marcada. Abaixo disso, a pessoa escolhe. */
const CERTEZA = 0.75

export function rascunhoDe(i: ItemLido, n: number): Rascunho {
  const c = i.conversao ?? (i.qtd !== null && i.unidade ? converterMedida(i.qtd, i.unidade) : null)
  const p = i.preco ? converterMedida(i.preco.qtd ?? 1, i.preco.unidade ?? 'un') : null
  const top = i.sugestoes[0]
  return {
    chave: `${n}-${i.texto}`, texto: i.texto, nome: i.nome, confianca: Math.max(0, Math.min(1, i.confianca)), sugestoes: i.sugestoes,
    escolha: top && top.pontos >= CERTEZA ? { tipo: top.tipo, id: top.id, nome: top.nome } : null,
    qtd: c ? c.qtd : i.qtd, unidade: c?.unidade ?? 'g', estado: i.estado,
    medida: c?.medida ?? null, estimada: c?.estimada ?? false,
    unidadeDesconhecida: !c && i.unidade ? i.unidade : null,
    preco: i.preco && p ? { valor: i.preco.valor, qtd: p.qtd, unidade: p.unidade } : null, usarPreco: Boolean(i.preco && p),
    incluir: Boolean(i.nome.trim()),
  }
}

/** Passa para a base: um alimento da TACO vira ingrediente da casa na hora. */
export async function resolver(e: Escolhido, ctx: Contexto, definir: (f: (s: EstadoServidor) => EstadoServidor) => void): Promise<{ tipo: 'ingrediente' | 'preparo'; id: string; ing: Ingrediente | null }> {
  if (e.tipo === 'preparo') return { tipo: 'preparo', id: e.id, ing: null }
  if (e.tipo === 'ingrediente') return { tipo: 'ingrediente', id: e.id, ing: ctx.ingredientes.get(e.id) ?? null }
  const d = await api<Doc<Ingrediente>>('POST', '/api/ingredientes/taco', { tacoId: Number(e.id) })
  definir((s) => ({ ...s, ingredientes: s.ingredientes.some((x) => x.dados.id === d.dados.id) ? s.ingredientes : [...s.ingredientes, d] }))
  return { tipo: 'ingrediente', id: d.dados.id, ing: d.dados }
}

export function novoItem(ref: { tipo: 'ingrediente' | 'preparo'; id: string }, ctx: Contexto, ing: Ingrediente | null, qtd: number | null, unidade: Unidade, estado: 'cru' | 'pronto' | null): Item {
  const sub = ref.tipo === 'preparo' ? ctx.pratos.get(ref.id) : undefined
  // Preparação se mede em g ou ml, conforme ela é sólida ou líquida.
  const u: Unidade = sub ? (sub.estado === 'liquido' ? (['ml', 'L'].includes(unidade) ? unidade : 'ml') : (['g', 'kg'].includes(unidade) ? unidade : 'g')) : unidade
  return {
    id: crypto.randomUUID(), ref, qtd, unidade: u,
    estado: sub ? 'pronto' : (estado ?? ing?.estado ?? null), fator: sub ? 1 : null, preparo: '',
  }
}

export function precoDe(r: Rascunho): PrecoCompra | null {
  if (!r.preco || !r.usarPreco) return null
  return { id: crypto.randomUUID(), data: hoje(), fornecedor: 'Ficha importada', tamanho: r.preco.qtd, unidade: r.preco.unidade, valor: r.preco.valor }
}

/** Peso ou volume em g/ml para rendimento e embalagem. `null` se a unidade não for de peso nem de volume. */
export function emGramas(qtd: number, unidade: string): number | null {
  const c = converterMedida(qtd, unidade)
  if (!c || c.unidade === 'un') return null
  return c.unidade === 'kg' || c.unidade === 'L' ? c.qtd * 1000 : c.qtd
}

export const confirmarRegistro = (registroId: string | null, situacao: 'confirmado' | 'descartado', aplicado: unknown): Promise<unknown> =>
  registroId ? api('POST', `/api/ia/registros/${registroId}`, { situacao, aplicado }).catch(() => {}) : Promise.resolve()

export const NOME_TIPO: Record<Sugestao['tipo'], string> = { ingrediente: 'cadastrado', preparo: 'preparação própria', taco: 'TACO' }
