import { IDS_ALERGENICOS, nomeAlergenico, type AlergenicoId, type Nutriente, type Parametros } from './norma.ts'
import type { Receita, Tabela } from './calculo.ts'
import { calcularReceita } from './calculo.ts'
import type { Contexto, Prato } from './tipos.ts'

export type NutrienteLupa = 'acucaresAdicionados' | 'gordurasSaturadas' | 'sodio'
export const NOME_LUPA: Record<NutrienteLupa, string> = {
  acucaresAdicionados: 'AÇÚCAR ADICIONADO', gordurasSaturadas: 'GORDURA SATURADA', sodio: 'SÓDIO',
}

const lista = (ns: string[]): string => (ns.length < 2 ? (ns[0] ?? '') : `${ns.slice(0, -1).join(', ')} E ${ns.at(-1)}`)

export type Alergenicos = { contem: AlergenicoId[]; derivados: AlergenicoId[]; gluten: boolean }

/** Junta os alergênicos de todos os ingredientes, inclusive os das preparações próprias. */
export function alergenicosDoPrato(prato: Prato, ctx: Contexto, caminho: string[] = []): Alergenicos {
  const contem = new Set<AlergenicoId>()
  const derivados = new Set<AlergenicoId>()
  let gluten = false
  if (!caminho.includes(prato.id))
    for (const item of prato.itens) {
      if (item.ref.tipo === 'preparo') {
        const sub = ctx.pratos.get(item.ref.id)
        if (!sub) continue
        const a = alergenicosDoPrato(sub, ctx, [...caminho, prato.id])
        a.contem.forEach((x) => contem.add(x))
        a.derivados.forEach((x) => derivados.add(x))
        gluten ||= a.gluten
      } else {
        const ing = ctx.ingredientes.get(item.ref.id)
        if (!ing) continue
        for (const a of ing.alergenicos) (a.derivado ? derivados : contem).add(a.id)
        gluten ||= ing.gluten
      }
    }
  contem.forEach((x) => derivados.delete(x))
  const ordem = (s: Set<AlergenicoId>): AlergenicoId[] => IDS_ALERGENICOS.filter((x) => s.has(x))
  return { contem: ordem(contem), derivados: ordem(derivados), gluten }
}

export function fraseAlergenicos({ contem, derivados }: Alergenicos): string | null {
  const nomes = (ids: AlergenicoId[]): string[] => ids.map((i) => nomeAlergenico(i).toUpperCase())
  if (!contem.length && !derivados.length) return null
  const c = nomes(contem)
  const d = derivados.length ? `DERIVADOS DE ${lista(nomes(derivados))}` : ''
  if (!c.length) return `ALÉRGICOS: CONTÉM ${d}.`
  return `ALÉRGICOS: CONTÉM ${d ? `${c.join(', ')} E ${d}` : lista(c)}.`
}

/** Usa o valor declarado por 100 g, para a lupa nunca contradizer a tabela impressa ao lado. */
export function lupas(tabela: Tabela, prato: Prato, p: Parametros): NutrienteLupa[] {
  const limites = p.lupa[prato.estado]
  return (Object.keys(NOME_LUPA) as NutrienteLupa[]).filter((k) => tabela.linhas.find((l) => l.chave === k)!.por100 >= limites[k])
}

/** Ingredientes em ordem decrescente de peso; preparações próprias entre parênteses com a própria lista. */
export function listaIngredientes(prato: Prato, ctx: Contexto, receita: Receita, caminho: string[] = []): string {
  const peso = new Map(receita.linhas.map((l) => [l.itemId, l.cru ?? l.informado]))
  return [...prato.itens]
    .sort((a, b) => (peso.get(b.id) ?? 0) - (peso.get(a.id) ?? 0))
    .flatMap((i) => {
      if (i.ref.tipo === 'ingrediente') return ctx.ingredientes.get(i.ref.id)?.nomeRotulo ?? []
      const sub = ctx.pratos.get(i.ref.id)
      if (!sub || [...caminho, prato.id].includes(sub.id)) return []
      return `${sub.nome.toLowerCase()} (${listaIngredientes(sub, ctx, calcularReceita(sub, ctx, caminho), [...caminho, prato.id])})`
    })
    .filter((n, i, t) => t.indexOf(n) === i)
    .join(', ')
}

const semAcento = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const NEGA = /\b(sem|zero|nao contem|livre|isento|isenta|0%)\b/
const ALEGA = /\b(sem|zero|nao contem|livre|isento|isenta|0%|baixo|baixa|pouco|pouca|leve|reduzido|reduzida|menos|light|diet)\b/
const PALAVRAS: Record<NutrienteLupa, RegExp> = { acucaresAdicionados: /acucar/, gordurasSaturadas: /gordura/, sodio: /sodio|sal\b/ }

/** RF-35 e RF-38: motivo para barrar uma declaração voluntária, ou `null` se ela pode entrar. */
export function barrarDeclaracao(
  texto: string,
  r: { lupas: NutrienteLupa[]; alergenicos: Alergenicos; contemLactose: boolean | null; temAcucarAdicionado: boolean; frase: 'CONTÉM GLÚTEN' | 'NÃO CONTÉM GLÚTEN' | null },
): string | null {
  const t = semAcento(texto)
  if (ALEGA.test(t)) for (const k of r.lupas) if (PALAVRAS[k].test(t)) return `O prato leva a lupa ALTO EM ${NOME_LUPA[k]}, então não pode ter essa alegação.`
  if (!NEGA.test(t)) return null
  if (/acucar/.test(t) && r.temAcucarAdicionado) return 'O prato tem ingrediente com açúcar adicionado.'
  if (/lactose/.test(t) && r.contemLactose !== false) return 'O prato tem mais de 100 mg de lactose por 100 g.'
  if (/gluten/.test(t) && r.frase !== 'NÃO CONTÉM GLÚTEN') return 'O prato não está liberado como "NÃO CONTÉM GLÚTEN".'
  for (const id of [...r.alergenicos.contem, ...r.alergenicos.derivados]) {
    const nome = semAcento(nomeAlergenico(id)).replace(/s$/, '')
    if (t.includes(nome) && !(id === 'leite' && /lactose/.test(t))) return `O prato contém ${nomeAlergenico(id)}.`
  }
  return null
}

export type { Nutriente }
