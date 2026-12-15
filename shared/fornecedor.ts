import { CHAVES_COMPOSICAO, type ChaveComposicao } from './tipos.ts'

/** Tabela nutricional de um rótulo de fornecedor, transcrita como está impressa. */
export type RotuloLido = {
  porcaoQtd: number | null
  porcaoUnidade: 'g' | 'ml' | null
  /** Valores da coluna "por porção", como impressos. */
  porPorcao: Partial<Record<ChaveComposicao, number | null>>
  /** Valores da coluna "100 g" ou "100 ml", quando o rótulo tem essa coluna. */
  por100: Partial<Record<ChaveComposicao, number | null>>
}

export type ValorProposto = { chave: ChaveComposicao; valor100: number; origem: string }

const r3 = (v: number): number => Math.round(v * 1000) / 1000

/**
 * Leva cada valor para 100 g (ou 100 ml): usa a coluna de 100 quando existe; senão, converte a da porção.
 * Regra fixa, sem IA (RF-83).
 */
export function valoresPor100(l: RotuloLido): ValorProposto[] {
  const u = l.porcaoUnidade ?? 'g'
  const r: ValorProposto[] = []
  for (const k of CHAVES_COMPOSICAO) {
    const v100 = l.por100[k]
    const vp = l.porPorcao[k]
    if (v100 != null && v100 >= 0) r.push({ chave: k, valor100: r3(v100), origem: `coluna de 100 ${u}` })
    else if (vp != null && vp >= 0 && l.porcaoQtd && l.porcaoQtd > 0)
      r.push({ chave: k, valor100: r3((vp * 100) / l.porcaoQtd), origem: `convertido da porção de ${String(l.porcaoQtd).replace('.', ',')} ${u}` })
  }
  return r
}
