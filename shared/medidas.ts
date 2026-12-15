import type { Unidade } from './tipos.ts'

/**
 * Medidas caseiras faladas ou escritas, convertidas em ml.
 * Anexo VII da IN 75/2020: xícara de chá e copo 200 ml, colher de sopa 10 ml, colher de chá 5 ml, prato fundo 250 ml.
 * A concha e a colher de sobremesa não estão no anexo: entram como estimativa e a conferência mostra isso.
 */
export const MEDIDAS: { id: string; nome: string; plural: string; ml: number; estimada: boolean; padrao: RegExp }[] = [
  { id: 'colher-sopa', nome: 'colher de sopa', plural: 'colheres de sopa', ml: 10, estimada: false, padrao: /^colher(es)?( de)? sopa$|^c\.? ?s\.?$|^cs$/ },
  { id: 'colher-cha', nome: 'colher de chá', plural: 'colheres de chá', ml: 5, estimada: false, padrao: /^colher(es)?( de)? cha$|^c\.? ?c\.?$|^cc$/ },
  { id: 'colher-sobremesa', nome: 'colher de sobremesa', plural: 'colheres de sobremesa', ml: 7.5, estimada: true, padrao: /^colher(es)?( de)? sobremesa$/ },
  { id: 'xicara', nome: 'xícara de chá', plural: 'xícaras de chá', ml: 200, estimada: false, padrao: /^xicaras?( de cha)?$|^xic\.?$/ },
  { id: 'copo', nome: 'copo', plural: 'copos', ml: 200, estimada: false, padrao: /^copos?( americano)?$/ },
  { id: 'prato-fundo', nome: 'prato fundo', plural: 'pratos fundos', ml: 250, estimada: false, padrao: /^pratos? fundos?$/ },
  { id: 'concha', nome: 'concha', plural: 'conchas', ml: 100, estimada: true, padrao: /^conchas?( media)?$/ },
]

const semAcento = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/\s+/g, ' ')

const UNIDADES_DIRETAS: [RegExp, Unidade, number][] = [
  [/^(g|gr|grs|grama|gramas)$/, 'g', 1],
  [/^(kg|kgs|quilo|quilos|kilo|kilos|quilograma|quilogramas)$/, 'kg', 1],
  [/^(mg|miligrama|miligramas)$/, 'g', 0.001],
  [/^(ml|mililitro|mililitros)$/, 'ml', 1],
  [/^(l|lt|lts|litro|litros)$/, 'L', 1],
  [/^(un|und|unid|unidade|unidades|u|pc|pcs|peca|pecas|dente|dentes|folha|folhas|fatia|fatias|ovo|ovos)$/, 'un', 1],
]

export type Conversao = { qtd: number; unidade: Unidade; medida: string | null; estimada: boolean }

/** "2" + "colheres de sopa" → 20 ml. `null` quando a unidade não é conhecida: a conferência pede para escolher. */
export function converterMedida(qtd: number, unidade: string): Conversao | null {
  const u = semAcento(unidade).replace(/\.$/, '')
  for (const [re, un, k] of UNIDADES_DIRETAS) if (re.test(u)) return { qtd: arredondar3(qtd * k), unidade: un, medida: null, estimada: false }
  const m = MEDIDAS.find((x) => x.padrao.test(u))
  if (m) return { qtd: arredondar3(qtd * m.ml), unidade: 'ml', medida: `${numeroTexto(qtd)} ${qtd >= 2 ? m.plural : m.nome}`, estimada: m.estimada }
  return null
}

const arredondar3 = (v: number): number => Math.round(v * 1000) / 1000
const numeroTexto = (v: number): string => String(v).replace('.', ',')
