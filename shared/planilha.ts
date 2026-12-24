import { strFromU8, unzipSync } from 'fflate'
import { normalizar } from './busca.ts'
import { converterMedida } from './medidas.ts'
import { unidadeGrande } from './tipos.ts'

/**
 * Leitura de planilhas (xlsx e csv) e de documentos Word sem IA: o texto é extraído aqui, no navegador.
 * Funções puras sobre bytes, para testar sem arquivo.
 */
const entidades = (s: string): string =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(+n)).replace(/&amp;/g, '&')

const indiceColuna = (letras: string): number => [...letras].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1

/** O arquivo guarda 0,125 como "0.125" e 0,012 como "1.2E-2". Aqui o número volta a ter vírgula, como no Excel, para não parecer milhar. */
const numeroDaCelula = (bruto: string): string =>
  bruto.trim() && Number.isFinite(Number(bruto)) ? Number(bruto).toLocaleString('pt-BR', { maximumFractionDigits: 10, useGrouping: false }) : bruto

/** Primeira aba de um .xlsx, como linhas de texto. `celula` diz como escrever o número guardado no arquivo. */
export function lerXlsx(bytes: Uint8Array, celula: (bruto: string) => string = numeroDaCelula): string[][] {
  const zip = unzipSync(bytes)
  const arq = (n: string): string | null => (zip[n] ? strFromU8(zip[n]) : null)
  const compartilhadas = [...(arq('xl/sharedStrings.xml') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
    entidades([...m[1]!.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')),
  )
  const nomeAba = Object.keys(zip).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.match(/\d+/)![0]) - parseInt(b.match(/\d+/)![0]))[0]
  if (!nomeAba) return []
  const linhas: string[][] = []
  for (const r of arq(nomeAba)!.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const linha: string[] = []
    for (const c of r[1]!.matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = c[1]!.match(/r="([A-Z]+)/)?.[1]
      const col = ref ? indiceColuna(ref) : linha.length
      const tipo = c[1]!.match(/t="(\w+)"/)?.[1]
      const corpo = c[2] ?? ''
      let v = ''
      if (tipo === 'inlineStr') v = entidades([...corpo.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(''))
      else {
        const bruto = corpo.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? ''
        v = tipo === 's' ? (compartilhadas[+bruto] ?? '') : !tipo || tipo === 'n' ? celula(bruto) : entidades(bruto)
      }
      while (linha.length < col) linha.push('')
      linha[col] = v.trim()
    }
    if (linha.some(Boolean)) linhas.push(linha)
  }
  return linhas
}

/** CSV com vírgula, ponto e vírgula ou tabulação; aspas como no Excel. */
export function lerCsv(texto: string): string[][] {
  const t = texto.replace(/^﻿/, '')
  const primeira = t.split(/\r?\n/, 1)[0] ?? ''
  const sep = [';', '\t', ','].map((s) => [s, primeira.split(s).length] as const).sort((a, b) => b[1] - a[1])[0]![0]
  const linhas: string[][] = []
  let campo = ''
  let linha: string[] = []
  let aspas = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!
    if (aspas) {
      if (c === '"' && t[i + 1] === '"') { campo += '"'; i++ }
      else if (c === '"') aspas = false
      else campo += c
    } else if (c === '"') aspas = true
    else if (c === sep) { linha.push(campo.trim()); campo = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++
      linha.push(campo.trim()); campo = ''
      if (linha.some(Boolean)) linhas.push(linha)
      linha = []
    } else campo += c
  }
  linha.push(campo.trim())
  if (linha.some(Boolean)) linhas.push(linha)
  return linhas
}

/** Texto corrido de um .docx: um parágrafo por linha, células de tabela separadas por tabulação. */
export function textoDoDocx(bytes: Uint8Array): string {
  const zip = unzipSync(bytes, { filter: (f) => f.name === 'word/document.xml' })
  const xml = zip['word/document.xml']
  if (!xml) return ''
  return entidades(
    strFromU8(xml).replace(/<\/w:p>/g, '\n').replace(/<\/w:tc>/g, '\t').replace(/<w:tab\/>/g, '\t').replace(/<w:br\/>/g, '\n').replace(/<[^>]+>/g, ''),
  ).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

export type Mapeamento = { produto: number; qtd: number | null; unidade: number | null; preco: number | null }
export const CAMPOS_MAPA: [keyof Mapeamento, string][] = [['produto', 'Produto'], ['qtd', 'Quantidade'], ['unidade', 'Unidade'], ['preco', 'Preço']]

/** Assinatura do cabeçalho: o mesmo modelo de planilha reaproveita o mapeamento salvo (RF-11). */
export const assinaturaCabecalho = (cab: string[]): string => cab.map(normalizar).join('|')

/** Palpite pelo nome das colunas. `null` se não achar a coluna do produto. */
export function sugerirMapeamento(cab: string[]): Mapeamento | null {
  const n = cab.map(normalizar)
  const achar = (re: RegExp, menos: number[] = []): number | null => {
    const i = n.findIndex((c, k) => re.test(c) && !menos.includes(k))
    return i < 0 ? null : i
  }
  const produto = achar(/produto|ingrediente|insumo|descri|^item|^nome|materia prima|alimento/)
  if (produto === null) return null
  const preco = achar(/preco|valor|custo|r \$|^rs$|total/, [produto])
  const unidade = achar(/^un(id)?(ade)?\b|^und\b|medida|^u m\b|^um$/, [produto, ...(preco === null ? [] : [preco])])
  const qtd = achar(/qtd|qtde|quant|peso|^qt\b|gramat/, [produto, ...[preco, unidade].filter((x): x is number => x !== null)])
  return { produto, qtd, unidade, preco }
}

/** "1.234,5" ou "1,5" ou "1.5" → número. Texto sem número → null. `semMilhar`: em kg e litro, "1.250" é 1,25, como em `lerNumero`. */
export function numeroBR(s: string, semMilhar = false): number | null {
  const m = s.replace(/r\$\s*/i, '').trim().match(/^-?[\d.,]+/)
  if (!m) return null
  let t = m[0]
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.')
  else if (!semMilhar && /^[1-9]\d{0,2}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '')
  const v = Number(t)
  return Number.isFinite(v) ? v : null
}

export type LinhaPlanilha = { produto: string; qtd: number | null; unidade: string; preco: number | null; texto: string }

/** "Peso (kg)" → "kg". Sem unidade no título, ou com mais de uma, não decide nada. */
function unidadeDoTitulo(titulo: string): string {
  const u = [...new Set(normalizar(titulo).split(' ').filter((t) => ['kg', 'g', 'mg', 'ml', 'l'].includes(t)))]
  return u.length === 1 ? u[0]! : ''
}

/** Linhas de dados conforme o mapeamento; "150 g" numa coluna só também funciona, e a unidade pode estar só no título da quantidade. */
export function aplicarMapeamento(linhas: string[][], m: Mapeamento, cab: string[] = []): LinhaPlanilha[] {
  const doTitulo = m.qtd === null ? '' : unidadeDoTitulo(cab[m.qtd] ?? '')
  return linhas.map((l) => {
    const qtdTexto = m.qtd === null ? '' : (l[m.qtd] ?? '')
    const resto = qtdTexto.replace(/^[\s\d.,]+/, '').trim()
    const escrita = (m.unidade === null ? '' : (l[m.unidade] ?? '')).trim() || resto
    const medida = converterMedida(1, escrita || doTitulo)
    const qtd = numeroBR(qtdTexto, medida !== null && unidadeGrande(medida.unidade))
    return {
      produto: (l[m.produto] ?? '').trim(),
      qtd,
      unidade: escrita || (qtd === null ? '' : doTitulo),
      preco: m.preco === null ? null : numeroBR(l[m.preco] ?? ''),
      texto: l.filter(Boolean).join(' | '),
    }
  }).filter((x) => x.produto)
}
