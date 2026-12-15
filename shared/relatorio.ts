import { alturaLinha, quebrar, type Desenho, type Prim } from './rotulo/desenho.ts'
import { larguraTexto } from './rotulo/metricas.ts'
import { paraPdf } from './rotulo/pdf.ts'
import { numero } from './arredondar.ts'
import type { Aba, Celula } from './xlsx.ts'

/**
 * Relatórios em PDF (A4) com o gerador próprio do app: tabelas que quebram de página
 * repetindo o cabeçalho, pares "rótulo: valor" e parágrafos. Usado pela ficha de custo,
 * pela memória de cálculo e pelos relatórios.
 */
/** Números ficam números (no .xlsx) e são formatados no PDF: moeda em reais, porcentagem já de 0 a 100. */
export type Coluna = { titulo: string; peso?: number; direita?: boolean; formato?: 'moeda' | 'pct' | 'num'; casas?: number }
export type BlocoRelatorio =
  | { tipo: 'tabela'; titulo?: string; colunas: Coluna[]; linhas: Celula[][]; negrito?: number[] }
  | { tipo: 'pares'; titulo?: string; pares: [string, string][] }
  | { tipo: 'texto'; texto: string }
export type Relatorio = { titulo: string; subtitulo?: string; blocos: BlocoRelatorio[]; deitado?: boolean }

export function formatar(v: Celula, c: Coluna): string {
  if (v === null || v === '') return '—'
  if (typeof v === 'string') return v
  if (c.formato === 'moeda') return `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  if (c.formato === 'pct') return `${numero(v, c.casas ?? 1)}%`
  return numero(v, c.casas ?? 2)
}

/** O mesmo relatório como planilha: cada tabela vira uma aba; os pares, uma aba de resumo. */
export function abasRelatorio(r: Relatorio): Aba[] {
  const abas: Aba[] = []
  for (const b of r.blocos) {
    if (b.tipo === 'pares') abas.push({ nome: b.titulo ?? 'Resumo', linhas: [['Item', 'Valor'], ...b.pares] })
    if (b.tipo === 'tabela') {
      const titulos = b.colunas.map((c) => (c.formato === 'moeda' ? `${c.titulo} (R$)` : c.formato === 'pct' ? `${c.titulo} (%)` : c.titulo))
      abas.push({ nome: b.titulo ?? r.titulo, linhas: [titulos, ...b.linhas], negrito: (b.negrito ?? []).map((i) => i + 1) })
    }
  }
  return abas.length ? abas : [{ nome: r.titulo, linhas: [[r.titulo]] }]
}

const M = 15
const PT_TXT = 8.5
const PT_TIT = 15
const PT_SEC = 10.5

export function paginasRelatorio(r: Relatorio, geradoEm: string): Desenho[] {
  const W = r.deitado ? 297 : 210
  const H = r.deitado ? 210 : 297
  const larg = W - 2 * M
  const paginas: Desenho[] = []
  let prims: Prim[] = []
  let y = 0
  const lh = alturaLinha(PT_TXT)

  const novaPagina = (): void => {
    prims = []
    paginas.push({ w: W, h: H, prims })
    y = M
    if (paginas.length === 1) {
      prims.push({ t: 'texto', x: M, y: y + 5, s: r.titulo, pt: PT_TIT, negrito: true })
      y += 9
      if (r.subtitulo) for (const l of quebrar([{ s: r.subtitulo }], larg, 9.5)) { prims.push({ t: 'texto', x: M, y: y + 3.5, s: l.map((t) => t.s).join(''), pt: 9.5 }); y += alturaLinha(9.5) }
      y += 3
    } else {
      prims.push({ t: 'texto', x: M, y: y + 3, s: r.titulo, pt: 8, negrito: true })
      y += 7
    }
  }
  const cabe = (h: number): boolean => y + h <= H - M - 6
  const garantir = (h: number): boolean => {
    if (cabe(h)) return false
    novaPagina()
    return true
  }
  const tituloSecao = (t: string): void => {
    garantir(alturaLinha(PT_SEC) + lh * 2)
    y += 2
    prims.push({ t: 'texto', x: M, y: y + 3.6, s: t, pt: PT_SEC, negrito: true })
    y += alturaLinha(PT_SEC) + 1
  }

  novaPagina()
  for (const b of r.blocos) {
    if (b.tipo === 'texto') {
      for (const l of quebrar([{ s: b.texto }], larg, PT_TXT)) {
        garantir(lh)
        prims.push({ t: 'texto', x: M, y: y + lh * 0.8, s: l.map((t) => t.s).join(''), pt: PT_TXT })
        y += lh
      }
      y += 2
      continue
    }
    if (b.titulo) tituloSecao(b.titulo)
    if (b.tipo === 'pares') {
      const wRot = Math.min(larg * 0.45, Math.max(...b.pares.map(([k]) => larguraTexto(k, PT_TXT))) + 4)
      for (const [k, v] of b.pares) {
        const linhas = quebrar([{ s: v }], larg - wRot, PT_TXT)
        garantir(lh * Math.max(1, linhas.length))
        prims.push({ t: 'texto', x: M, y: y + lh * 0.8, s: k, pt: PT_TXT })
        linhas.forEach((l, i) => prims.push({ t: 'texto', x: M + wRot, y: y + lh * (i + 0.8), s: l.map((t) => t.s).join(''), pt: PT_TXT, negrito: true }))
        y += lh * Math.max(1, linhas.length)
      }
      y += 3
      continue
    }
    // Tabela
    const soma = b.colunas.reduce((s, c) => s + (c.peso ?? 1), 0)
    const ws = b.colunas.map((c) => (larg * (c.peso ?? 1)) / soma)
    const xs = ws.map((_, i) => M + ws.slice(0, i).reduce((s, w) => s + w, 0))
    const pad = 1.2
    const linhaTabela = (brutas: Celula[], negrito: boolean): void => {
      const cels = brutas.map((v, i) => formatar(v, b.colunas[i] ?? { titulo: '' }))
      const quebradas = cels.map((c, i) => quebrar([{ s: c, negrito }], ws[i]! - 2 * pad, PT_TXT).map((l) => l.map((t) => t.s).join('')))
      const n = Math.max(1, ...quebradas.map((q) => q.length))
      const h = n * lh + 1.6
      if (garantir(h)) cabecalho()
      quebradas.forEach((q, i) => q.forEach((s, k) => {
        const direita = b.colunas[i]!.direita ?? Boolean(b.colunas[i]!.formato)
        const x = direita ? xs[i]! + ws[i]! - pad - larguraTexto(s, PT_TXT, negrito) : xs[i]! + pad
        prims.push({ t: 'texto', x, y: y + 0.8 + lh * (k + 0.8), s, pt: PT_TXT, negrito })
      }))
      y += h
      prims.push({ t: 'linha', x1: M, y1: y, x2: M + larg, y2: y, esp: 0.1 })
    }
    const cabecalho = (): void => {
      linhaTabela(b.colunas.map((c) => c.titulo), true)
      prims.push({ t: 'linha', x1: M, y1: y, x2: M + larg, y2: y, esp: 0.35 })
    }
    garantir(lh * 3)
    cabecalho()
    const negritos = new Set(b.negrito ?? [])
    b.linhas.forEach((l, i) => linhaTabela(l, negritos.has(i)))
    if (!b.linhas.length) { garantir(lh); prims.push({ t: 'texto', x: M + pad, y: y + lh * 0.9, s: 'Nada a listar.', pt: PT_TXT }); y += lh + 1 }
    y += 4
  }
  paginas.forEach((p, i) => {
    const rodape = `${geradoEm}   ·   página ${i + 1} de ${paginas.length}`
    p.prims.push({ t: 'texto', x: W - M - larguraTexto(rodape, 7), y: H - M + 3, s: rodape, pt: 7 })
  })
  return paginas
}

export const relatorioPdf = (r: Relatorio, geradoEm: string): Uint8Array => paraPdf(paginasRelatorio(r, geradoEm), r.titulo)
