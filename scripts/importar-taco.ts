/**
 * Lê a planilha oficial da TACO (NEPA/UNICAMP, 4ª edição, 2011) e grava server/dados/taco.json.
 *   npm run taco:importar
 *
 * "Tr" (traços) e "NA" (não se aplica) viram 0. "*" (em análise) e célula vazia viram null: o valor não existe
 * na TACO e o app pergunta. Saturadas e trans vêm da aba de ácidos graxos, que não cobre todos os alimentos.
 * A TACO não informa açúcares nem lactose.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'

const raiz = new URL('..', import.meta.url)
const zip = unzipSync(new Uint8Array(readFileSync(new URL('dados-origem/taco.xlsx', raiz))))
const texto = (n: string): string => strFromU8(zip[n]!)
const limpo = (s: string): string =>
  s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim()

const compartilhadas = [...texto('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
  limpo([...m[1]!.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')),
)
function planilha(nome: string): Record<string, string>[] {
  return [...texto(nome).matchAll(/<row [^>]*>([\s\S]*?)<\/row>/g)].map((r) => {
    const linha: Record<string, string> = {}
    for (const c of r[1]!.matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const v = c[2]?.match(/<v>(.*?)<\/v>/)?.[1]
      if (v === undefined) continue
      linha[c[1]!.match(/r="([A-Z]+)/)![1]!] = /t="s"/.test(c[1]!) ? compartilhadas[+v]! : v
    }
    return linha
  })
}
const n3 = (v: number): number => Math.round(v * 1000) / 1000
function valor(s: string | undefined): number | null {
  if (s === undefined || s === '' || s === '*') return null
  if (/^(tr|na)$/i.test(s)) return 0
  const n = Number(s.replace(',', '.'))
  return Number.isFinite(n) ? n3(Math.max(0, n)) : null
}

const graxos = new Map<string, { sat: number | null; trans: number | null }>()
for (const l of planilha('xl/worksheets/sheet2.xml')) {
  if (!/^\d+$/.test(l.A ?? '') || !l.B || /^\d/.test(l.B)) continue
  // Trans = 18:1t + 18:2t. As duas vazias = não analisado.
  const t = [valor(l.X), valor(l.Y)]
  graxos.set(l.A!, { sat: valor(l.C), trans: t.every((v) => v === null) ? null : n3((t[0] ?? 0) + (t[1] ?? 0)) })
}

const saida: unknown[] = []
let categoria = ''
for (const l of planilha('xl/worksheets/sheet1.xml')) {
  // Cabeçalhos repetidos a cada página ("Número do", "Alimento") não são categorias.
  if (l.A && !l.B && !/^\d+$/.test(l.A) && !/^(Número do|Alimento)$/.test(l.A)) categoria = l.A
  if (!/^\d+$/.test(l.A ?? '') || !l.B || /^\d/.test(l.B)) continue
  const macros = [valor(l.F), valor(l.I), valor(l.G)]
  if (macros.every((m) => m === null)) continue
  const g = graxos.get(l.A!)
  saida.push([Number(l.A), l.A === '540' ? 'Feijoada' : l.B, categoria, valor(l.D), valor(l.I), valor(l.F), valor(l.G), g?.sat ?? null, g?.trans ?? null, valor(l.J), valor(l.R)])
}
writeFileSync(new URL('server/dados/taco.json', raiz), '[\n' + saida.map((s) => JSON.stringify(s)).join(',\n') + '\n]\n')
console.log(`${saida.length} alimentos`, [...new Set(saida.map((s) => (s as string[])[2]))])
