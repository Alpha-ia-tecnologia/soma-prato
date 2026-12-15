import type { Receita } from './calculo.ts'
import type { Prato } from './tipos.ts'

export const CMV_PADRAO = 0.35

/** Arredonda para cima no centavo, para o CMV nunca passar da meta por causa do arredondamento. */
export const precoParaCmv = (custo: number, cmv: number): number => Math.ceil(Math.round((custo / cmv) * 1e6) / 1e4) / 100

export type Custo = {
  /** Custo da embalagem vendida. */
  total: number | null
  /** Custo de uma porção do rótulo, quando a embalagem tem mais de uma. */
  porPorcao: number | null
  partes: { id: string; nome: string; custo: number | null; parte: number | null }[]
  faltam: string[]
  cmvAlvo: number
  sugerido: number | null
  praticado: number | null
  cmvPraticado: number | null
  margem: number | null
  acimaDaMeta: boolean
}

export function calcularCusto(prato: Prato, receita: Receita, conteudo: number | null, porcaoQtd: number | null, cmvPadrao: number): Custo {
  const parteReceita = conteudo && receita.pesoFinal ? conteudo / receita.pesoFinal : null
  const itens = prato.itens.map((i) => {
    const l = receita.linhas.find((x) => x.itemId === i.id)
    return { id: i.id, nome: l?.nome ?? 'Ingrediente incompleto', custo: l?.custo != null && parteReceita ? l.custo * parteReceita : null }
  })
  const partes = [...itens, ...prato.preco.extras.map((e) => ({ id: e.id, nome: e.nome, custo: e.custo }))]
  const completo = itens.length > 0 && partes.every((p) => p.custo !== null)
  const total = completo ? partes.reduce((s, p) => s + p.custo!, 0) : null
  const cmvAlvo = prato.preco.cmvAlvo ?? cmvPadrao
  const { praticado } = prato.preco
  const sugerido = total ? precoParaCmv(total, cmvAlvo) : null
  const cmvPraticado = total !== null && praticado ? total / praticado : null
  const base = praticado ?? sugerido
  return {
    total,
    porPorcao: total !== null && conteudo && porcaoQtd ? (total * porcaoQtd) / conteudo : null,
    partes: partes.map((p) => ({ ...p, parte: total && p.custo !== null ? p.custo / total : null })).sort((a, b) => (b.custo ?? -1) - (a.custo ?? -1)),
    faltam: partes.filter((p) => p.custo === null).map((p) => p.nome),
    cmvAlvo, sugerido, praticado, cmvPraticado,
    margem: total !== null && base ? base - total : null,
    acimaDaMeta: cmvPraticado !== null && cmvPraticado > cmvAlvo + 1e-9,
  }
}
