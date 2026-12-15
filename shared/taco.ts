import { temGluten, type AlergenicoId } from './norma.ts'
import { composicaoVazia, novoIngrediente, type ChaveComposicao, type Ingrediente } from './tipos.ts'

/** [id, nome, categoria, kcal, carboidratos, proteínas, gorduras, saturadas, trans, fibras, sódio] por 100 g. */
export type LinhaTaco = [number, string, string, ...(number | null)[]]
/** id da TACO → [açúcares totais em g, nome do alimento na base do USDA]. */
export type Acucares = Record<string, [number, string]>

const TACO = 'TACO 4ª ed.'
const semAcento = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

const VEGETAIS = ['Verduras, hortaliças e derivados', 'Frutas e derivados', 'Leguminosas e derivados', 'Nozes e sementes', 'Cereais e derivados']
const PROCESSADO = /biscoito|bolo|calda|doce em|goiaba, doce|doce, |pastel|lasanha|curau|pamonha|canjica, com leite|mingau|cereais, (mingau|mistura)|cereal matinal|farinha, lactea|pao|torrada|farofa|nhoque|pacoca|pe-de-moleque|xarope|molho|seleta|enlatad|conserva|chips|salgad|polenta|instantaneo|extrato soluvel|suco concentrado/
const GORDURA_HIDROGENADA = /biscoito|bolo|pastel|pipoca|margarina|chips|pao|lasanha|nhoque|torrada|instantaneo|frit[ao]/

/** Palpites de alergênicos pelo nome; o usuário sempre confere antes de o ingrediente valer num rótulo. */
function alergenicosProvaveis(nome: string, categoria: string): Ingrediente['alergenicos'] {
  const n = semAcento(nome)
  const r: AlergenicoId[] = []
  const derivados = new Set<AlergenicoId>()
  const soma = (id: AlergenicoId, derivado = false): void => { r.push(id); if (derivado) derivados.add(id) }
  if (categoria.startsWith('Pescados')) soma(/camarao|caranguejo|lagosta|siri/.test(n) ? 'crustaceos' : 'peixe')
  if (categoria.startsWith('Ovos')) soma('ovo')
  if (/maionese|quindim|com ovos/.test(n)) soma('ovo', true)
  if (categoria.startsWith('Leite')) soma('leite', !/^leite, de (vaca|cabra)/.test(n))
  else if (/manteiga, (com|sem) sal|^(pao|pastel), de queijo|capuccino|chocolate, ao leite|doce, de leite|farinha, lactea|com leite|estrogonofe/.test(n)) soma('leite', true)
  if (/trigo|macarrao|^pao|biscoito|^bolo|^pastel|lasanha|nhoque|^torrada|farinha, (de rosca|lactea)|^quibe,|shoyu|empanad|milanesa/.test(n) && !/polvilho|pao, de queijo/.test(n)) soma('trigo', !/^farinha, de trigo/.test(n))
  if (/aveia/.test(n)) soma('aveia')
  if (/centeio/.test(n)) soma('centeio')
  if (/cevada|cerveja/.test(n)) soma('cevada')
  if (/soja|shoyu|margarina/.test(n)) soma('soja', !/^soja/.test(n))
  if (/amendoim/.test(n)) soma('amendoim')
  if (/^amendoa/.test(n)) soma('amendoa')
  if (/castanha-de-caju/.test(n)) soma('castanha-de-caju')
  if (/castanha-do-brasil|castanha do para/.test(n)) soma('castanha-do-para')
  if (/^noz/.test(n)) soma('nozes')
  return [...new Set(r)].map((id) => ({ id, derivado: derivados.has(id) }))
}

const ESTADOS = /^(cru|crua|cozid[oa].*|assad[oa]|grelhad[oa]|frit[oa]|refogad[oa]|fresco|com pele|sem pele|sem gordura|com gordura|com casca|com semente|salada|drenad[oa]|extra virgem|integral, cozido|tipo 1|tipo 2|inteiro|file|torrad[oa]|flocos|de vaca|de galinha)$/

/** "Carne, bovina, coxão mole, sem gordura, cru" → "carne bovina coxão mole". */
export function nomeParaRotulo(nome: string): string {
  const partes = nome.split(',').map((p) => p.trim()).filter(Boolean)
  const [primeira, ...resto] = partes
  return [primeira!, ...resto.filter((p) => !ESTADOS.test(semAcento(p)))].join(' ').toLowerCase()
}

const DENSIDADES: [RegExp, number][] = [[/^azeite, de oliva/, 0.916], [/^(oleo|azeite)/, 0.92], [/^melado/, 1.38], [/^mel,/, 1.42], [/^leite, condensado/, 1.3], [/^leite, de coco/, 1], [/^leite/, 1.03], [/^shoyu/, 1.15], [/suco/, 1.04]]
const FATORES: [RegExp, { nome: string; fator: number }[]][] = [
  [/^salmao/, [{ nome: 'assado', fator: 0.74 }]],
  [/^arroz, integral, cru/, [{ nome: 'cozido', fator: 2.9 }]],
]

/** Categorias em que "cru ou pronto?" não faz sentido: o peso não muda. */
export const PESO_NAO_MUDA = /Gorduras|açucarados|Leite|Bebidas|Nozes|Miscel|industrializados|preparados/

export function ingredienteDaTaco(linha: LinhaTaco, acucares: Acucares, id: string): Ingrediente {
  const [tacoId, nome, categoria, energia, carbo, prot, gord, sat, trans, fibras, sodio] = linha
  const n = semAcento(nome)
  const ing = novoIngrediente(id, nome)
  const c = composicaoVazia()
  const poe = (k: ChaveComposicao, v: number | null | undefined, fonte = TACO, estimado = false): void => {
    if (v !== null && v !== undefined) c[k] = { v, fonte, estimado }
  }
  poe('energia', energia); poe('carboidratos', carbo); poe('proteinas', prot); poe('gordurasTotais', gord)
  poe('gordurasSaturadas', sat); poe('gordurasTrans', trans); poe('fibras', fibras); poe('sodio', sodio)

  const vegetal = VEGETAIS.includes(categoria)
  const industrial = PROCESSADO.test(n)
  if (c.gordurasSaturadas.v === null && gord !== null && gord !== undefined && gord > 0 && gord <= 1 && vegetal && !industrial)
    poe('gordurasSaturadas', Math.round(gord * 250) / 1000, 'Estimativa: 25% da gordura total', true)
  if (c.gordurasTrans.v === null && !GORDURA_HIDROGENADA.test(n) && ((vegetal && !industrial) || /^(Pescados|Ovos|Gorduras)/.test(categoria)))
    poe('gordurasTrans', 0, 'Estimativa: sem gordura hidrogenada nem de ruminante', true)
  if (c.sodio.v === null && /^(oleo|azeite)/.test(n)) poe('sodio', 0, 'Estimativa: óleo puro não tem sódio', true)

  const ac = acucares[String(tacoId)]
  if (ac) poe('acucaresTotais', ac[0], `Estimativa: USDA SR Legacy, "${ac[1]}"`, true)
  ing.ehAcucar = /^(acucar|mel,|melado|rapadura|glicose)/.test(n)
  if (ing.ehAcucar && carbo) poe('acucaresTotais', carbo, 'Estimativa: todo o carboidrato é açúcar', true)
  const carneSimples = categoria.startsWith('Carnes') && !/empanad|milanesa|hamburguer|linguica|salsicha|mortadela|presunto|salame|apresuntado|almondega|quibe|bacon|toucinho|lingui|peito, sem pele, defumado|blanquet|peru/.test(n)
  const semAdicao = !industrial && (vegetal || carneSimples || /^(Pescados|Ovos|Gorduras)/.test(categoria) || /^(creme de leite|leite, de (vaca|cabra)|queijo, (minas|mozarela|parmesao|prato|ricota)|iogurte, natural)/.test(n))
  if (!ing.ehAcucar && semAdicao && !/achocolatado/.test(n)) poe('acucaresAdicionados', 0, 'Alimento sem açúcar adicionado', false)

  ing.nomeRotulo = nomeParaRotulo(nome)
  ing.categoria = categoria
  ing.estado = /cozid|assad|grelhad|frit|refogad|saute|torrad|pronto|preparad/.test(n) ? 'pronto' : 'cru'
  ing.composicao = c
  ing.carboidratoIncluiFibra = true
  ing.densidade = DENSIDADES.find(([r]) => r.test(n))?.[1] ?? null
  ing.preparos = FATORES.find(([r]) => r.test(n))?.[1] ?? []
  ing.alergenicos = alergenicosProvaveis(nome, categoria)
  ing.gluten = ing.alergenicos.some((a) => temGluten(a.id))
  ing.tacoId = tacoId
  return ing
}
