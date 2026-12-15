import { NOME_LUPA, type NutrienteLupa } from '../advertencias.ts'
import { celula, mover, type Prim } from './desenho.ts'
import { ALTURA_MAIUSCULA, larguraTexto, PT } from './metricas.ts'
import type { Bloco } from './tabela.ts'

/**
 * Rotulagem frontal nos modelos do Anexo XVII, com as proporções do Anexo XVIII:
 * Y = altura do "A" de "ALTO EM"; Z = largura do "I" de "SÓDIO"; módulos de 8Y × 3Y.
 * A norma pede Arial Narrow: aqui é Arial Bold condensada a 82%, que tem a mesma largura.
 */
const NARROW = 0.82

export type ArranjoLupa = 'linha' | 'coluna' | 'grade'

export function desenharLupa(ns: NutrienteLupa[], pt: number, arranjo: ArranjoLupa): Bloco {
  const Y = pt * PT * ALTURA_MAIUSCULA
  const Z = Y * 0.21
  const [mw, mh] = [8 * Y, 3 * Y]
  const n = ns.length + 1
  const cols = arranjo === 'linha' ? n : arranjo === 'coluna' ? 1 : 2
  const linhas = Math.ceil(n / cols)
  const margem = Z * 3
  const pos = (i: number): [number, number] => [margem + (i % cols) * (mw + 2 * Z), margem + Math.floor(i / cols) * (mh + 2 * Z)]
  const w = margem * 2 + cols * mw + (cols - 1) * 2 * Z
  const h = margem * 2 + linhas * mh + (linhas - 1) * 2 * Z
  const prims: Prim[] = [{ t: 'ret', x: Z / 2, y: Z / 2, w: w - Z, h: h - Z, cheio: false, esp: Z, raio: Y * 0.55 }]

  // Bloco "ALTO EM" com a lupa inclinada a 30°.
  const [bx, by] = pos(0)
  const b: Prim[] = [{ t: 'ret', x: Z * 0.2, y: Z * 0.2, w: mw - Z * 0.4, h: mh - Z * 0.4, cheio: false, esp: Z * 0.4, raio: Y * 0.4 }]
  const r = (1.7 * Y) / 2 - (1.4 * Z) / 2
  const [cx, cy] = [Z * 2.4 + 0.95 * Y, Z * 1.6 + 0.85 * Y]
  b.push({ t: 'circulo', x: cx, y: cy, r, esp: 1.4 * Z * 0.75 })
  const [dx, dy] = [-Math.sin(Math.PI / 6), Math.cos(Math.PI / 6)]
  const ini = r + 1.4 * Z
  const fim = ini + 0.62 * Y
  b.push({ t: 'linha', x1: cx + dx * r, y1: cy + dy * r, x2: cx + dx * ini, y2: cy + dy * ini, esp: 0.9 * Z })
  b.push({ t: 'linha', x1: cx + dx * ini, y1: cy + dy * ini, x2: cx + dx * fim, y2: cy + dy * fim, esp: 1.8 * Z, redonda: true })
  const wAlto = larguraTexto('ALTO EM', pt, true) * NARROW
  b.push(celula('ALTO EM', mw - wAlto - 2 * Z, 0, wAlto, mh, pt, { negrito: true, ex: NARROW }))
  prims.push(...mover(b, bx, by))

  ns.forEach((k, i) => {
    const [x, y] = pos(i + 1)
    prims.push({ t: 'ret', x, y, w: mw, h: mh, cheio: true, raio: Y * 0.4 })
    const ls = NOME_LUPA[k].split(' ')
    const hl = Y * 1.22
    ls.forEach((s, j) => prims.push(celula(s, x, y + mh / 2 - (ls.length * hl) / 2 + j * hl, mw, hl, pt, { negrito: true, centro: true, branco: true, ex: NARROW })))
  })
  return { prims, w, h }
}

/** Maior arranjo oficial que cabe na largura: em linha, em grade (3 nutrientes) ou em coluna. */
export function lupaQueCabe(ns: NutrienteLupa[], largura: number, pt = 9): Bloco | null {
  const ordem: ArranjoLupa[] = ns.length === 3 ? ['linha', 'grade', 'coluna'] : ['linha', 'coluna']
  for (const a of ordem) {
    const b = desenharLupa(ns, pt, a)
    if (b.w <= largura + 1e-6) return b
  }
  return null
}
