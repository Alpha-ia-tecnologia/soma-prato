import type { NutrienteLupa } from '../advertencias.ts'
import type { Analise } from '../analise.ts'
import type { Campos, Modelo } from '../tipos.ts'
import { mover, paragrafo, type Desenho, type Prim } from './desenho.ts'
import { lupaQueCabe } from './lupa.ts'
import { tabelaLinear, tabelaVertical, type Bloco } from './tabela.ts'

export type DadosRotulo = {
  tabela: NonNullable<Analise['tabela']>
  medidaCaseira: string
  advertencias: string[]
  lupas: NutrienteLupa[]
  declaracoes: string[]
}

export type Formato = 'padrao' | 'reduzido' | 'linear'
export const NOME_FORMATO: Record<Formato, string> = {
  padrao: 'Padrão (letra de 8 pontos)', reduzido: 'Reduzido (letra de 6 pontos)', linear: 'Linear (texto corrido)',
}

export type Etiqueta = Desenho & {
  formato: Formato | null
  cabe: boolean
  /** Medida mínima quando não cabe. */
  precisa: { w: number; h: number } | null
}

export const MARGEM = 1.5
const VAO = 1.1

export const dataBR = (iso: string): string => iso.split('-').reverse().join('/')

function bloquear(prims: Prim[], w: number, h: number): Bloco {
  return { prims, w, h }
}

function montarBlocos(d: DadosRotulo, campos: Campos, s: Modelo['secoes'], largura: number, formato: Formato): { topo: Bloco[]; tabela: Bloco[]; resto: Bloco[] } | null {
  const texto = (trechos: { s: string; negrito?: boolean }[], pt: number): Bloco => {
    const p = paragrafo(trechos, largura, pt)
    return bloquear(p.prims, largura, p.h)
  }
  const topo: Bloco[] = []
  const resto: Bloco[] = []
  if (s.nome) {
    topo.push(texto([{ s: campos.nome, negrito: true }], formato === 'padrao' ? 11 : 9))
    if (campos.pesoLiquido) topo.push(texto([{ s: `Peso líquido: ${campos.pesoLiquido}` }], 7))
  }
  // A lupa vai na metade de cima (RDC 429, art. 21, II).
  if (s.lupa && d.lupas.length) {
    const l = lupaQueCabe(d.lupas, largura)
    if (!l) return null
    topo.push(l)
  }
  if (s.ingredientes && campos.ingredientes) resto.push(texto([{ s: 'INGREDIENTES: ', negrito: true }, { s: `${campos.ingredientes.replace(/\.$/, '')}.` }], formato === 'padrao' ? 7 : 6))
  if (s.advertencias) {
    // 8 pontos em maiúsculas = 2 mm de altura: não reduz em nenhum formato.
    const a = [...d.advertencias, ...d.declaracoes.map((x) => x.toUpperCase())].map((x) => texto([{ s: x, negrito: true }], 8))
    if (a.length) {
      let y = 0
      const prims = a.flatMap((b) => { const m = mover(b.prims, 0, y); y += b.h; return m })
      resto.push(bloquear(prims, largura, y))
    }
  }
  const validade = [campos.lote && `Lote: ${campos.lote}`, campos.fabricacao && `Fab.: ${dataBR(campos.fabricacao)}`, campos.validade && `Val.: ${dataBR(campos.validade)}`].filter(Boolean)
  if (s.validade && validade.length) resto.push(texto([{ s: validade.join('   ') }], 7))

  const tabela: Bloco[] = []
  if (s.tabela) {
    const t = formato === 'linear' ? tabelaLinear(d, largura) : tabelaVertical(d, largura, formato === 'reduzido')
    if (!t) return null
    tabela.push(t)
  }
  return { topo, tabela, resto }
}

const altura = (bs: Bloco[]): number => bs.reduce((h, b) => h + b.h, 0) + Math.max(0, bs.length - 1) * VAO
const empilhar = (bs: Bloco[], x: number, y0: number): Prim[] => {
  let y = y0
  return bs.flatMap((b) => { const m = mover(b.prims, x, y); y += b.h + VAO; return m })
}

/**
 * Tenta, nesta ordem, a formatação padrão, a reduzida e o modelo linear, em uma ou duas colunas.
 * Nunca corta texto: se nada couber, devolve a medida mínima.
 */
export function montarEtiqueta(d: DadosRotulo, campos: Campos, modelo: Pick<Modelo, 'larguraMm' | 'alturaMm' | 'secoes'>): Etiqueta {
  const [W, H] = [modelo.larguraMm, modelo.alturaMm]
  const util = W - MARGEM * 2
  let melhor: { prims: Prim[]; h: number; formato: Formato } | null = null
  const tentar = (prims: Prim[], h: number, formato: Formato): Etiqueta | null => {
    if (h <= H + 1e-6) return { w: W, h: H, prims, formato, cabe: true, precisa: null }
    if (!melhor || h < melhor.h) melhor = { prims, h, formato }
    return null
  }
  for (const f of modelo.secoes.tabela ? (['padrao', 'reduzido', 'linear'] as const) : (['padrao', 'reduzido'] as const)) {
    const uma = montarBlocos(d, campos, modelo.secoes, util, f)
    if (uma) {
      const ordem = [...uma.topo, ...uma.tabela, ...uma.resto]
      const r = tentar(empilhar(ordem, MARGEM, MARGEM), altura(ordem) + MARGEM * 2, f)
      if (r) return r
    }
    if (W >= 80 && modelo.secoes.tabela && f !== 'linear') {
      const wc = (util - 2) / 2
      const duas = montarBlocos(d, campos, modelo.secoes, wc, f)
      const lado = duas && [...duas.topo, ...duas.resto]
      if (duas && lado?.length) {
        const r = tentar([...empilhar(lado, MARGEM, MARGEM), ...empilhar(duas.tabela, MARGEM + wc + 2, MARGEM)], Math.max(altura(duas.tabela), altura(lado)) + MARGEM * 2, f)
        if (r) return r
      }
    }
  }
  const m = melhor as { prims: Prim[]; h: number; formato: Formato } | null
  if (!m) return { w: W, h: H, prims: [], formato: null, cabe: false, precisa: { w: 50, h: Math.ceil(H) } }
  return { w: W, h: m.h, prims: m.prims, formato: m.formato, cabe: false, precisa: { w: W, h: Math.ceil(m.h) } }
}

export const MODELOS_PADRAO: Modelo[] = [
  { id: 'completa-60', nome: 'Tabela e advertências 60 × 60', larguraMm: 60, alturaMm: 60, dpi: 203, secoes: { nome: false, tabela: true, advertencias: true, ingredientes: false, lupa: false, validade: false } },
  { id: 'tabela-60', nome: 'Só a tabela 60 × 60', larguraMm: 60, alturaMm: 60, dpi: 203, secoes: { nome: false, tabela: true, advertencias: false, ingredientes: false, lupa: false, validade: false } },
  { id: 'rotulo-100', nome: 'Rótulo completo 100 × 80', larguraMm: 100, alturaMm: 80, dpi: 203, secoes: { nome: true, tabela: true, advertencias: true, ingredientes: true, lupa: true, validade: true } },
  { id: 'rotulo-60', nome: 'Rótulo completo 60 × 100', larguraMm: 60, alturaMm: 100, dpi: 203, secoes: { nome: true, tabela: true, advertencias: true, ingredientes: true, lupa: true, validade: true } },
]

export const dadosDoRotulo = (a: Analise, declaracoes: string[]): DadosRotulo | null =>
  a.tabela && { tabela: a.tabela, medidaCaseira: a.medidaCaseira, lupas: a.lupas, declaracoes, advertencias: [a.advertencias.alergicos, a.advertencias.lactose, a.advertencias.gluten].filter((x): x is string => Boolean(x)) }
