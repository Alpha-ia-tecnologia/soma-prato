import { ALTURA_MAIUSCULA, larguraTexto, PT } from './metricas.ts'

/** Primitivas em milímetros, com a origem no canto superior esquerdo. */
export type Prim =
  | { t: 'texto'; x: number; y: number; s: string; pt: number; negrito?: boolean; branco?: boolean; /** escala horizontal */ ex?: number }
  | { t: 'ret'; x: number; y: number; w: number; h: number; cheio: boolean; esp?: number; raio?: number }
  | { t: 'linha'; x1: number; y1: number; x2: number; y2: number; esp: number; redonda?: boolean }
  | { t: 'circulo'; x: number; y: number; r: number; esp: number }

export type Desenho = { w: number; h: number; prims: Prim[] }

export type Trecho = { s: string; negrito?: boolean }

/** Quebra trechos (regulares e em negrito) em linhas que caibam na largura. Palavra maior que a linha é partida. */
export function quebrar(trechos: Trecho[], largura: number, pt: number): Trecho[][] {
  const linhas: Trecho[][] = [[]]
  let usado = 0
  const poe = (s: string, negrito: boolean | undefined): void => {
    const atual = linhas.at(-1)!
    const ult = atual.at(-1)
    if (ult && Boolean(ult.negrito) === Boolean(negrito)) ult.s += s
    else atual.push({ s, negrito })
    usado += larguraTexto(s, pt, negrito)
  }
  for (const { s, negrito } of trechos)
    for (let palavra of s.split(/(?<= )/)) {
      if (usado + larguraTexto(palavra.trimEnd(), pt, negrito) > largura && usado > 0) {
        linhas.push([])
        usado = 0
      }
      while (larguraTexto(palavra.trimEnd(), pt, negrito) > largura && palavra.length > 1) {
        let n = palavra.length - 1
        while (n > 1 && larguraTexto(palavra.slice(0, n), pt, negrito) > largura) n--
        poe(palavra.slice(0, n), negrito)
        palavra = palavra.slice(n)
        linhas.push([])
        usado = 0
      }
      poe(palavra, negrito)
    }
  return linhas.filter((l) => l.some((t) => t.s.trim()))
}

export const alturaLinha = (pt: number): number => pt * PT * 1.18

/** Desloca primitivas. */
export const mover = (ps: Prim[], dx: number, dy: number): Prim[] =>
  ps.map((p) => (p.t === 'linha' ? { ...p, x1: p.x1 + dx, x2: p.x2 + dx, y1: p.y1 + dy, y2: p.y2 + dy } : { ...p, x: p.x + dx, y: p.y + dy }))

/** Parágrafo a partir de (0, 0). */
export function paragrafo(trechos: Trecho[], largura: number, pt: number): { prims: Prim[]; h: number } {
  const lh = alturaLinha(pt)
  const prims: Prim[] = []
  const linhas = quebrar(trechos, largura, pt)
  linhas.forEach((l, i) => {
    let x = 0
    for (const t of l) {
      prims.push({ t: 'texto', x, y: i * lh + lh * 0.8, s: t.s, pt, negrito: t.negrito })
      x += larguraTexto(t.s, pt, t.negrito)
    }
  })
  return { prims, h: linhas.length * lh }
}

/** Texto numa célula, centralizado na vertical pela altura das maiúsculas. */
export function celula(s: string, x: number, y: number, w: number, h: number, pt: number, o: { negrito?: boolean; centro?: boolean; branco?: boolean; ex?: number } = {}): Prim {
  const larg = larguraTexto(s, pt, o.negrito) * (o.ex ?? 1)
  return { t: 'texto', x: o.centro ? x + (w - larg) / 2 : x, y: y + h / 2 + (pt * PT * ALTURA_MAIUSCULA) / 2, s, pt, negrito: o.negrito, branco: o.branco, ex: o.ex }
}
