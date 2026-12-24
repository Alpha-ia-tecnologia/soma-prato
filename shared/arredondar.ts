import { NUTRIENTES, type Nutriente, type Parametros } from './norma.ts'

/** Arredonda meio para cima, sem tropeçar em erros de ponto flutuante (1,005 → 1,01). */
export function arredondar(v: number, casas = 0): number {
  const f = 10 ** casas
  return Math.round(v * f + 1e-7) / f
}

/** Anexo III da IN 75/2020 e art. 7º, §1º, da RDC 429/2020 (energia sempre inteira). */
export function declarar(k: Nutriente, v: number): number {
  if (k === 'energia' || v >= 10) return arredondar(v)
  if (v < 1 && NUTRIENTES.find((n) => n.chave === k)!.unidade === 'mg') return arredondar(v, 2)
  return arredondar(v, 1)
}

/** Número no formato brasileiro, sem zeros à direita: 1 → "1", 0.5 → "0,5". */
export const numero = (v: number, casasMax = 2): string =>
  v.toLocaleString('pt-BR', { maximumFractionDigits: casasMax, useGrouping: true })

/**
 * Lê "1,5", "1.5", "2.000" ou "1.234,5". Vazio = null. Texto inválido = undefined.
 * Ponto seguido de três dígitos é milhar, como o app escreve. `semMilhar` é para o que nunca chega a mil
 * (kg, litro, fator, densidade): ali "1.250" é 1,25, como a balança mostra.
 */
export function lerNumero(s: string, semMilhar = false): number | null | undefined {
  const t = s.trim()
  if (!t) return null
  const milhar = t.includes(',') || (!semMilhar && /^[1-9]\d{0,2}(\.\d{3})+$/.test(t))
  const n = Number(milhar ? t.replace(/\./g, '').replace(',', '.') : t)
  return Number.isFinite(n) && n >= 0 ? n : undefined
}

export type Valores = Record<Nutriente, number>

/**
 * Anexo IV: quais nutrientes têm quantidade não significativa por 100 g e por porção ao mesmo tempo.
 * Carboidratos, açúcares totais e gorduras totais dependem também das frações declaradas abaixo deles.
 */
export function naoSignificativos(v100: Valores, vPorcao: Valores, temAcucarAdicionado: boolean, p: Parametros): Set<Nutriente> {
  const abaixo = (k: Nutriente): boolean => {
    const lim = p.naoSignificativo[k]
    return lim !== null && v100[k] <= lim + 1e-9 && vPorcao[k] <= lim + 1e-9
  }
  const z = new Set<Nutriente>()
  for (const k of ['energia', 'proteinas', 'gordurasSaturadas', 'gordurasTrans', 'fibras', 'sodio'] as const) if (abaixo(k)) z.add(k)
  if (!temAcucarAdicionado) {
    z.add('acucaresAdicionados')
    if (abaixo('acucaresTotais')) z.add('acucaresTotais')
  }
  if (abaixo('carboidratos') && z.has('acucaresTotais')) z.add('carboidratos')
  if (abaixo('gordurasTotais') && z.has('gordurasSaturadas') && z.has('gordurasTrans')) z.add('gordurasTotais')
  return z
}

/** RDC 429/2020, art. 12: %VD sobre o valor da porção já arredondado. */
export function percentualVD(k: Nutriente, declaradoPorcao: number, p: Parametros): number | null {
  const vdr = p.vdr[k]
  return vdr === null ? null : arredondar((declaradoPorcao / vdr) * 100)
}

export type Porcao = {
  /** Conteúdo da embalagem em g ou ml. */
  conteudo: number
  /** Porção declarada em g ou ml. */
  qtd: number
  individual: boolean
  /** Texto de "Porções por embalagem:"; `null` quando não se declara (embalagem individual). */
  porcoes: string | null
  numero: number
}

/** RDC 429/2020, arts. 3º, XII, 9º, I, e 10, com o Anexo VI da IN 75/2020. */
export function definirPorcao(conteudo: number, referencia: number, modo: 'norma' | 'embalagem' | 'outra', outra: number | null): Porcao {
  const individual = modo === 'embalagem' || (modo === 'norma' && conteudo <= referencia * 2 + 1e-9)
  if (individual) return { conteudo, qtd: conteudo, individual: true, porcoes: null, numero: 1 }
  const qtd = modo === 'outra' && outra ? outra : referencia
  const n = conteudo / qtd
  const inteiro = Math.abs(n - Math.round(n)) < 1e-6
  return { conteudo, qtd, individual: false, porcoes: inteiro ? String(Math.round(n)) : `Cerca de ${arredondar(n)}`, numero: n }
}

/** "2/7 da embalagem", quando a fração é simples o bastante para ser útil. */
export function fracaoDaEmbalagem(qtd: number, conteudo: number): string | null {
  let a = Math.round(qtd * 10)
  let b = Math.round(conteudo * 10)
  while (b) [a, b] = [b, a % b]
  const num = Math.round(qtd * 10) / a
  const den = Math.round(conteudo * 10) / a
  return den <= 12 && num < den ? `${num}/${den} da embalagem` : null
}
