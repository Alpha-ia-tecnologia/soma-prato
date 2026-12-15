import { numero } from '../arredondar.ts'
import type { Tabela } from '../calculo.ts'
import { NUTRIENTES } from '../norma.ts'
import { alturaLinha, celula, paragrafo, type Prim, type Trecho } from './desenho.ts'
import { larguraTexto, PT } from './metricas.ts'

export type DadosTabela = { tabela: Tabela; medidaCaseira: string }
export type Bloco = { prims: Prim[]; w: number; h: number }

const RODAPE = '*Percentual de valores diários fornecidos pela porção.'
const unidadeTexto = (d: DadosTabela): string => `${numero(d.tabela.porcao.qtd, 1)} ${d.tabela.unidade}`
const textoPorcao = (d: DadosTabela): string => `Porção: ${unidadeTexto(d)} (${d.medidaCaseira})`
/** P&R 99 da ANVISA: com porção de 100 g, a coluna de 100 g pode ser suprimida. */
const semColuna100 = (d: DadosTabela): boolean => Math.abs(d.tabela.porcao.qtd - 100) < 1e-9

/** Modelo vertical do Anexo IX, com a tipografia do Anexo XII. `null` se não couber na largura. */
export function tabelaVertical(d: DadosTabela, largura: number, reduzida: boolean): Bloco | null {
  const pt = reduzida ? 6 : 8
  const ptTitulo = reduzida ? 8 : 10
  const lh = alturaLinha(pt) * 1.04
  const pad = 0.7
  const u = d.tabela.unidade
  const cols = [...(semColuna100(d) ? [] : [{ titulo: `100 ${u}`, valor: (i: number) => numero(d.tabela.linhas[i]!.por100) }]),
    { titulo: unidadeTexto(d), valor: (i: number) => numero(d.tabela.linhas[i]!.porPorcao) },
    { titulo: '%VD*', valor: (i: number) => { const v = d.tabela.linhas[i]!.vd; return v === null ? '' : numero(v) } }]
  const wCols = cols.map((c) => Math.max(larguraTexto(c.titulo, pt, true), ...d.tabela.linhas.map((_, i) => larguraTexto(c.valor(i), pt))) + pad * 2)
  const n = larguraTexto('n', pt)
  const nomes = (abrev: boolean): { s: string; x: number }[] => NUTRIENTES.map((k) => ({ s: `${abrev ? k.curto : k.nome} (${k.unidade})`, x: pad + n * k.nivel }))
  const cabe = (ns: { s: string; x: number }[]): boolean => Math.max(...ns.map((k) => k.x + larguraTexto(k.s, pt))) + pad + wCols.reduce((a, b) => a + b, 0) <= largura + 1e-6
  // Abreviação é recurso de compactação: só na formatação reduzida (RDC 429, art. 16, §3º).
  const linhas = cabe(nomes(false)) ? nomes(false) : reduzida && cabe(nomes(true)) ? nomes(true) : null
  if (!linhas || larguraTexto('INFORMAÇÃO NUTRICIONAL', ptTitulo, true) + pad * 2 > largura) return null

  const prims: Prim[] = []
  const inicioCols = largura - wCols.reduce((a, b) => a + b, 0)
  const fio = 0.18
  let y = pad * 0.6
  const hTitulo = alturaLinha(ptTitulo)
  prims.push(celula('INFORMAÇÃO NUTRICIONAL', 0, y, largura, hTitulo, ptTitulo, { negrito: true, centro: true }))
  y += hTitulo + 0.3
  prims.push({ t: 'linha', x1: 0, y1: y, x2: largura, y2: y, esp: fio })
  y += 0.3
  const subs = [...(d.tabela.porcao.porcoes ? [`Porções por embalagem: ${d.tabela.porcao.porcoes}`] : []), textoPorcao(d)]
  for (const s of subs) {
    const p = paragrafo([{ s }], largura - pad * 2, pt)
    prims.push(...p.prims.map((q) => (q.t === 'texto' ? { ...q, x: q.x + pad, y: q.y + y } : q)))
    y += p.h
  }
  y += 0.4
  const barra = reduzida ? 0.8 : 1
  prims.push({ t: 'ret', x: 0, y, w: largura, h: barra, cheio: true })
  y += barra
  const topoGrade = y
  const hTit = lh * 1.1
  let x = inicioCols
  cols.forEach((c, j) => {
    prims.push(celula(c.titulo, x, y, wCols[j]!, hTit, pt, { negrito: true, centro: true }))
    x += wCols[j]!
  })
  y += hTit
  linhas.forEach((l, i) => {
    prims.push({ t: 'linha', x1: 0, y1: y, x2: largura, y2: y, esp: fio })
    prims.push(celula(l.s, l.x, y, 0, lh, pt))
    let cx = inicioCols
    cols.forEach((c, j) => {
      const v = c.valor(i)
      if (v) prims.push(celula(v, cx, y, wCols[j]!, lh, pt, { centro: true }))
      cx += wCols[j]!
    })
    y += lh
  })
  let cx = inicioCols
  for (const w of wCols) {
    prims.push({ t: 'linha', x1: cx, y1: topoGrade, x2: cx, y2: y, esp: fio })
    cx += w
  }
  prims.push({ t: 'linha', x1: 0, y1: y, x2: largura, y2: y, esp: 0.45 })
  y += 0.3
  const r = paragrafo([{ s: RODAPE }], largura - pad * 2, 6)
  prims.push(...r.prims.map((q) => (q.t === 'texto' ? { ...q, x: q.x + pad, y: q.y + y } : q)))
  y += r.h + 0.4
  prims.push({ t: 'ret', x: 0, y: 0, w: largura, h: y, cheio: false, esp: 0.25 })
  return { prims, w: largura, h: y }
}

/** Modelo linear do Anexo XIII, só quando a vertical reduzida não cabe (RDC 429, art. 17). */
export function tabelaLinear(d: DadosTabela, largura: number): Bloco {
  const pad = 0.8
  const w = largura - pad * 2
  const prims: Prim[] = []
  let y = 0.5
  const poe = (t: Trecho[], pt: number, depois = 0.3): void => {
    const p = paragrafo(t, w, pt)
    prims.push(...p.prims.map((q) => (q.t === 'texto' ? { ...q, x: q.x + pad, y: q.y + y } : q)))
    y += p.h + depois
  }
  const fio = (): void => {
    prims.push({ t: 'linha', x1: pad, y1: y, x2: largura - pad, y2: y, esp: 0.15 })
    y += 0.3
  }
  poe([{ s: 'INFORMAÇÃO NUTRICIONAL', negrito: true }], 8)
  fio()
  poe([{ s: `${d.tabela.porcao.porcoes ? `Porções por embalagem: ${d.tabela.porcao.porcoes} • ` : ''}${textoPorcao(d)}` }], 6)
  prims.push({ t: 'ret', x: pad, y, w, h: 0.7, cheio: true })
  y += 1.1
  const u = d.tabela.unidade
  const so = semColuna100(d)
  const t: Trecho[] = so
    ? [{ s: 'Por ' }, { s: unidadeTexto(d), negrito: true }, { s: ' (%VD*): ' }]
    : [{ s: `Por 100 ${u} (` }, { s: unidadeTexto(d), negrito: true }, { s: ', %VD*): ' }]
  const antes: Partial<Record<string, string>> = { acucaresTotais: ', dos quais: ', acucaresAdicionados: ', ', gordurasSaturadas: ', das quais: ', gordurasTrans: ', ' }
  NUTRIENTES.forEach((k, i) => {
    const l = d.tabela.linhas[i]!
    const vd = l.vd === null ? '' : `${numero(l.vd)}%`
    const porcao = `${numero(l.porPorcao)} ${k.unidade}`
    t.push({ s: `${i === 0 ? '' : (antes[k.chave] ?? ' • ')}${k.nome} ` })
    if (so) t.push({ s: porcao, negrito: true }, { s: vd ? ` (${vd})` : '' })
    else t.push({ s: `${numero(l.por100)} ${k.unidade} (` }, { s: porcao, negrito: true }, { s: vd ? `, ${vd})` : ')' })
  })
  t.push({ s: '.' })
  poe(t, 6)
  fio()
  poe([{ s: RODAPE }], 6, 0.5)
  prims.push({ t: 'ret', x: 0, y: 0, w: largura, h: y, cheio: false, esp: 0.25 })
  return { prims, w: largura, h: y }
}

export const alturaPt = (pt: number): number => pt * PT
