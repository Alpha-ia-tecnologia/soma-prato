import type { Desenho, Prim } from './desenho.ts'

/** Gera um PDF vetorial com as fontes Helvetica padrão. Sem dependências. */
const CP1252: Record<string, number> = { '€': 128, '…': 133, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '™': 153 }
const K = 72 / 25.4
const f = (n: number): string => String(Math.round(n * 1000) / 1000)

function textoPdf(s: string): string {
  let r = ''
  for (const c of s) {
    const b = CP1252[c] ?? (c.codePointAt(0)! < 256 ? c.codePointAt(0)! : 63)
    r += b === 40 || b === 41 || b === 92 ? `\\${String.fromCharCode(b)}` : String.fromCharCode(b)
  }
  return r
}

function primPdf(p: Prim, H: number): string {
  const X = (x: number): string => f(x * K)
  const Y = (y: number): string => f((H - y) * K)
  switch (p.t) {
    case 'texto':
      return `${p.branco ? '1 g' : '0 g'} BT /${p.negrito ? 'F2' : 'F1'} ${p.pt} Tf ${f((p.ex ?? 1) * 100)} Tz ${X(p.x)} ${Y(p.y)} Td (${textoPdf(p.s)}) Tj ET`
    case 'ret': {
      const op = p.cheio ? '0 g' : `0 G ${f((p.esp ?? 0.2) * K)} w`
      const fim = p.cheio ? 'f' : 'S'
      if (!p.raio) return `${op} ${X(p.x)} ${Y(p.y + p.h)} ${f(p.w * K)} ${f(p.h * K)} re ${fim}`
      const r = Math.min(p.raio, p.w / 2, p.h / 2)
      const c = r * 0.5523
      const [x0, y0, x1, y1] = [p.x, p.y, p.x + p.w, p.y + p.h]
      const pt = (...v: number[]): string => v.map((n, i) => (i % 2 ? Y(n) : X(n))).join(' ')
      return `${op} ${pt(x0 + r, y0)} m ${pt(x1 - r, y0)} l ${pt(x1 - r + c, y0, x1, y0 + r - c, x1, y0 + r)} c ${pt(x1, y1 - r)} l ${pt(x1, y1 - r + c, x1 - r + c, y1, x1 - r, y1)} c ${pt(x0 + r, y1)} l ${pt(x0 + r - c, y1, x0, y1 - r + c, x0, y1 - r)} c ${pt(x0, y0 + r)} l ${pt(x0, y0 + r - c, x0 + r - c, y0, x0 + r, y0)} c h ${fim}`
    }
    case 'linha':
      return `0 G ${p.redonda ? 1 : 0} J ${f(p.esp * K)} w ${X(p.x1)} ${Y(p.y1)} m ${X(p.x2)} ${Y(p.y2)} l S`
    case 'circulo': {
      const { x, y, r } = p
      const c = r * 0.5523
      const pt = (...v: number[]): string => v.map((n, i) => (i % 2 ? Y(n) : X(n))).join(' ')
      return `0 G ${f(p.esp * K)} w ${pt(x + r, y)} m ${pt(x + r, y + c, x + c, y + r, x, y + r)} c ${pt(x - c, y + r, x - r, y + c, x - r, y)} c ${pt(x - r, y - c, x - c, y - r, x, y - r)} c ${pt(x + c, y - r, x + r, y - c, x + r, y)} c h S`
    }
  }
}

/** Página com uma imagem JPEG ocupando a página inteira (cardápio exportado em alta resolução). */
export type ImagemPdf = { jpeg: Uint8Array; px: number; py: number }
export type PaginaPdf = Desenho & { imagem?: ImagemPdf }

const latin1 = (b: Uint8Array): string => {
  let s = ''
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192))
  return s
}

export function paraPdf(paginas: PaginaPdf[], titulo: string): Uint8Array {
  const objs: string[] = []
  const novo = (o = ''): number => objs.push(o)
  novo('<< /Type /Catalog /Pages 2 0 R >>')
  novo('')
  const f1 = novo('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
  const f2 = novo('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')
  const info = novo(`<< /Title (${textoPdf(titulo)}) /Producer (Tabela nutricional) >>`)
  const kids: number[] = []
  for (const d of paginas) {
    let c = d.prims.map((p) => primPdf(p, d.h)).join('\n')
    let xobj = ''
    if (d.imagem) {
      const { jpeg, px, py } = d.imagem
      const im = novo(`<< /Type /XObject /Subtype /Image /Width ${px} /Height ${py} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n${latin1(jpeg)}\nendstream`)
      xobj = ` /XObject << /Im1 ${im} 0 R >>`
      c = `q ${f(d.w * K)} 0 0 ${f(d.h * K)} 0 0 cm /Im1 Do Q\n${c}`
    }
    const conteudo = novo(`<< /Length ${c.length} >>\nstream\n${c}\nendstream`)
    kids.push(novo(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(d.w * K)} ${f(d.h * K)}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >>${xobj} >> /Contents ${conteudo} 0 R >>`))
  }
  objs[1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] >>`
  let s = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'
  const pos: number[] = []
  objs.forEach((o, i) => {
    pos.push(s.length)
    s += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = s.length
  s += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${pos.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}`
  s += `trailer << /Size ${objs.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF`
  return Uint8Array.from(s, (ch) => ch.charCodeAt(0))
}
