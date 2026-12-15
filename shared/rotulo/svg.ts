import type { Desenho, Prim } from './desenho.ts'
import { PT } from './metricas.ts'

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const f = (n: number): string => String(Math.round(n * 1000) / 1000)

function primSvg(p: Prim): string {
  switch (p.t) {
    case 'texto': {
      const pos = p.ex ? `transform="translate(${f(p.x)} ${f(p.y)}) scale(${p.ex} 1)"` : `x="${f(p.x)}" y="${f(p.y)}"`
      return `<text ${pos} font-size="${f(p.pt * PT)}"${p.negrito ? ' font-weight="700"' : ''}${p.branco ? ' fill="#fff"' : ''} xml:space="preserve">${esc(p.s)}</text>`
    }
    case 'ret':
      return `<rect x="${f(p.x)}" y="${f(p.y)}" width="${f(p.w)}" height="${f(p.h)}"${p.raio ? ` rx="${f(p.raio)}"` : ''} ${p.cheio ? '' : `fill="none" stroke="#000" stroke-width="${f(p.esp ?? 0.2)}"`}/>`
    case 'linha':
      return `<line x1="${f(p.x1)}" y1="${f(p.y1)}" x2="${f(p.x2)}" y2="${f(p.y2)}" stroke="#000" stroke-width="${f(p.esp)}"${p.redonda ? ' stroke-linecap="round"' : ''}/>`
    case 'circulo':
      return `<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${f(p.r)}" fill="none" stroke="#000" stroke-width="${f(p.esp)}"/>`
  }
}

/** SVG em escala real (mm). A Arimo tem as mesmas larguras da Arial e da Helvetica. */
export const paraSvg = (d: Desenho): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${f(d.w)}mm" height="${f(d.h)}mm" viewBox="0 0 ${f(d.w)} ${f(d.h)}" font-family="Arimo, Arial, Helvetica, sans-serif" fill="#000"><rect width="100%" height="100%" fill="#fff"/>${d.prims.map(primSvg).join('')}</svg>`
