import { CHAVES_NUTRIENTE, FATORES_ENERGIA, NUTRIENTES, type Nutriente, type Parametros } from './norma.ts'
import { declarar, naoSignificativos, percentualVD, type Porcao, type Valores } from './arredondar.ts'
import { CHAVES_COMPOSICAO, type ChaveComposicao, type Contexto, type Ingrediente, type Item, type Prato, type Unidade, type Valor } from './tipos.ts'

/** O que falta saber para usar um ingrediente ou item. */
export type Falta =
  | { tipo: 'nutriente'; ingredienteId: string; chave: ChaveComposicao }
  | { tipo: 'densidade' | 'pesoUnidade' | 'conferir' | 'preco'; ingredienteId: string }
  | { tipo: 'qtd' | 'estado' | 'fator'; itemId: string }
  | { tipo: 'preparoPeso' | 'ciclo' | 'unidadePreparo' | 'sumiu'; itemId: string; nome: string }

export const chaveFalta = (f: Falta): string => JSON.stringify(f)

/**
 * Composição com o que dá para concluir sem chutar: sem carboidrato não há açúcar nem fibra; sem gordura não há
 * saturada nem trans; sem açúcar ou sem leite não há lactose. O resto continua `null`.
 */
export function composicaoEfetiva(ing: Ingrediente): Record<ChaveComposicao, Valor> {
  const c = { ...ing.composicao }
  const deduz = (k: ChaveComposicao, v: number, fonte: string, estimado = false): void => {
    if (c[k].v === null) c[k] = { v, fonte, estimado }
  }
  if (c.carboidratos.v === 0) {
    deduz('fibras', 0, 'Sem carboidrato')
    deduz('acucaresTotais', 0, 'Sem carboidrato')
  }
  if (c.gordurasTotais.v === 0) {
    deduz('gordurasSaturadas', 0, 'Sem gordura')
    deduz('gordurasTrans', 0, 'Sem gordura')
  }
  if (c.acucaresTotais.v === 0) {
    deduz('acucaresAdicionados', 0, 'Sem açúcar')
    deduz('lactose', 0, 'Sem açúcar')
  } else if (ing.ehAcucar && c.acucaresTotais.v !== null) {
    deduz('acucaresAdicionados', c.acucaresTotais.v, 'Todo o açúcar é adicionado', c.acucaresTotais.estimado)
  }
  if (ing.conferido && !ing.alergenicos.some((a) => a.id === 'leite')) deduz('lactose', 0, 'Sem leite')
  return c
}

/** Carboidrato declarado: sem as fibras (RF-24). */
export const carboidratoLiquido = (carbo: number, fibras: number, incluiFibra: boolean): number =>
  incluiFibra ? Math.max(0, carbo - fibras) : carbo

/** Converte a quantidade para gramas; `null` quando falta a densidade ou o peso da unidade. */
export function emGramas(ing: Ingrediente, qtd: number, unidade: Unidade | 'L'): number | null {
  if (unidade === 'g') return qtd
  if (unidade === 'kg') return qtd * 1000
  if (unidade === 'un') return ing.pesoUnidade === null ? null : qtd * ing.pesoUnidade
  return ing.densidade === null ? null : qtd * (unidade === 'L' ? 1000 : 1) * ing.densidade
}

export type LinhaCalculo = {
  itemId: string
  nome: string
  /** Peso como foi informado, em g (ou ml de um preparo líquido). */
  informado: number
  cru: number | null
  pronto: number | null
  /** Peso a comprar, já com o fator de correção. */
  compra: number | null
  custo: number | null
  /** Contribuição para cada nutriente da tabela, e a lactose. */
  nutrientes: Record<ChaveComposicao, number | null>
  fontes: string[]
  estimado: boolean
}

export type Receita = {
  linhas: LinhaCalculo[]
  totais: Record<ChaveComposicao, number | null>
  /** Soma dos pesos prontos; `null` se faltar algum fator. */
  pesoEstimado: number | null
  pesoFinal: number | null
  custo: number | null
  faltas: Falta[]
  /** Há algum ingrediente com açúcar adicionado (regra qualitativa do Anexo IV). */
  temAcucarAdicionado: boolean
}

const soma = (vs: (number | null)[]): number | null => (vs.some((v) => v === null) ? null : (vs as number[]).reduce((a, b) => a + b, 0))

/** Preço mais recente por grama comprada. */
export function precoPorGrama(ing: Ingrediente): number | null {
  const p = precoAtual(ing)
  if (!p) return null
  const g = emGramas(ing, p.tamanho, p.unidade)
  return g ? p.valor / g : null
}
export function precoAtual(ing: Ingrediente): Ingrediente['precos'][number] | null {
  return ing.precos.reduce<Ingrediente['precos'][number] | null>((m, p) => (!m || p.data >= m.data ? p : m), null)
}

function calcularItem(item: Item, ctx: Contexto, precisaPronto: boolean, caminho: string[]): { linha: LinhaCalculo | null; faltas: Falta[]; acucarAdicionado: boolean } {
  const faltas: Falta[] = []
  if (item.ref.tipo === 'preparo') {
    const sub = ctx.pratos.get(item.ref.id)
    if (!sub) return { linha: null, faltas: [{ tipo: 'sumiu', itemId: item.id, nome: 'Preparo' }], acucarAdicionado: false }
    if (caminho.includes(sub.id)) return { linha: null, faltas: [{ tipo: 'ciclo', itemId: item.id, nome: sub.nome }], acucarAdicionado: false }
    const r = calcularReceita(sub, ctx, caminho)
    faltas.push(...r.faltas)
    if (item.qtd === null) faltas.push({ tipo: 'qtd', itemId: item.id })
    const unidadeOk = sub.estado === 'liquido' ? item.unidade === 'ml' || item.unidade === 'L' : item.unidade === 'g' || item.unidade === 'kg'
    if (!unidadeOk) faltas.push({ tipo: 'unidadePreparo', itemId: item.id, nome: sub.nome })
    if (!r.pesoFinal) faltas.push({ tipo: 'preparoPeso', itemId: item.id, nome: sub.nome })
    if (item.qtd === null || !unidadeOk || !r.pesoFinal) return { linha: null, faltas, acucarAdicionado: r.temAcucarAdicionado }
    const qtd = item.qtd * (item.unidade === 'kg' || item.unidade === 'L' ? 1000 : 1)
    const parte = qtd / r.pesoFinal
    return {
      linha: {
        itemId: item.id, nome: sub.nome, informado: qtd, cru: qtd, pronto: qtd, compra: qtd,
        custo: r.custo === null ? null : r.custo * parte,
        nutrientes: Object.fromEntries(CHAVES_COMPOSICAO.map((k) => [k, r.totais[k] === null ? null : r.totais[k]! * parte])) as LinhaCalculo['nutrientes'],
        fontes: ['Preparação própria'], estimado: r.linhas.some((l) => l.estimado),
      },
      faltas, acucarAdicionado: r.temAcucarAdicionado,
    }
  }

  const ing = ctx.ingredientes.get(item.ref.id)
  if (!ing) return { linha: null, faltas: [{ tipo: 'sumiu', itemId: item.id, nome: 'Ingrediente' }], acucarAdicionado: false }
  if (!ing.conferido) faltas.push({ tipo: 'conferir', ingredienteId: ing.id })
  if (item.qtd === null) faltas.push({ tipo: 'qtd', itemId: item.id })
  if (item.estado === null) faltas.push({ tipo: 'estado', itemId: item.id })
  if (item.unidade === 'un' && ing.pesoUnidade === null) faltas.push({ tipo: 'pesoUnidade', ingredienteId: ing.id })
  if (((item.unidade === 'ml' || item.unidade === 'L') || ing.base === '100ml') && ing.densidade === null) faltas.push({ tipo: 'densidade', ingredienteId: ing.id })

  const c = composicaoEfetiva(ing)
  for (const k of CHAVES_COMPOSICAO) if (k !== 'energia' && c[k].v === null) faltas.push({ tipo: 'nutriente', ingredienteId: ing.id, chave: k })
  const precoG = precoPorGrama(ing)
  if (precoG === null) faltas.push({ tipo: 'preco', ingredienteId: ing.id })

  const g = item.qtd === null ? null : emGramas(ing, item.qtd, item.unidade)
  const acucarAdicionado = ing.ehAcucar || (c.acucaresAdicionados.v ?? 0) > 0
  if (g === null || item.estado === null) return { linha: null, faltas, acucarAdicionado }

  const { fator } = item
  const cru = item.estado === 'cru' ? g : fator === null ? null : g / fator
  const pronto = item.estado === 'pronto' ? g : fator === null ? null : g * fator
  const nutricional = ing.estado === 'cru' ? cru : pronto
  if (fator === null && (nutricional === null || cru === null || (precisaPronto && pronto === null))) faltas.push({ tipo: 'fator', itemId: item.id })
  const compra = cru === null ? null : cru * ing.fatorCorrecao
  // Composição por 100 ml: converte o peso em volume.
  const centos = nutricional === null ? null : ing.base === '100g' ? nutricional / 100 : ing.densidade === null ? null : nutricional / ing.densidade / 100
  const valor = (k: ChaveComposicao): number | null => {
    if (centos === null) return null
    if (k === 'carboidratos') {
      if (c.carboidratos.v === null || (ing.carboidratoIncluiFibra && c.fibras.v === null)) return null
      return carboidratoLiquido(c.carboidratos.v, c.fibras.v ?? 0, ing.carboidratoIncluiFibra) * centos
    }
    return c[k].v === null ? null : c[k].v! * centos
  }
  const nutrientes = Object.fromEntries(CHAVES_COMPOSICAO.map((k) => [k, valor(k)])) as LinhaCalculo['nutrientes']
  nutrientes.energia = energiaDe(nutrientes)
  return {
    linha: {
      itemId: item.id, nome: ing.nome, informado: g, cru, pronto, compra,
      custo: compra === null || precoG === null ? null : compra * precoG,
      nutrientes,
      fontes: [...new Set(CHAVES_COMPOSICAO.map((k) => c[k].fonte).filter((f) => f && !/^(Sem|Todo)/.test(f)))],
      estimado: CHAVES_COMPOSICAO.some((k) => c[k].estimado),
    },
    faltas, acucarAdicionado,
  }
}

/** RF-25: 4 × carboidratos + 4 × proteínas + 9 × gorduras + 2 × fibras. */
export function energiaDe(n: Partial<Record<Nutriente, number | null>>): number | null {
  return soma(Object.entries(FATORES_ENERGIA).map(([k, f]) => (n[k as Nutriente] == null ? null : n[k as Nutriente]! * f)))
}

export function calcularReceita(prato: Prato, ctx: Contexto, caminho: string[] = []): Receita {
  const daqui = [...caminho, prato.id]
  const partes = prato.itens.map((i) => calcularItem(i, ctx, prato.pesoFinal === null, daqui))
  const linhas = partes.flatMap((p) => (p.linha ? [p.linha] : []))
  const completa = linhas.length === prato.itens.length && linhas.length > 0
  const somar = (f: (l: LinhaCalculo) => number | null): number | null => (completa ? soma(linhas.map(f)) : null)
  const pesoEstimado = somar((l) => l.pronto)
  const vistas = new Map(partes.flatMap((p) => p.faltas).map((f) => [chaveFalta(f), f]))
  return {
    linhas,
    totais: Object.fromEntries(CHAVES_COMPOSICAO.map((k) => [k, somar((l) => l.nutrientes[k])])) as Receita['totais'],
    pesoEstimado,
    // Num líquido a estimativa em gramas não serve: o rendimento é em ml e precisa ser medido.
    pesoFinal: prato.pesoFinal ?? (prato.estado === 'liquido' ? null : pesoEstimado),
    custo: somar((l) => l.custo),
    faltas: [...vistas.values()],
    temAcucarAdicionado: partes.some((p) => p.acucarAdicionado),
  }
}

export type LinhaTabela = {
  chave: Nutriente
  /** Valores sem arredondar. */
  bruto100: number
  brutoPorcao: number
  /** Valores declarados no rótulo. */
  por100: number
  porPorcao: number
  vd: number | null
  ajustado: boolean
}
export type Tabela = { linhas: LinhaTabela[]; unidade: 'g' | 'ml'; porcao: Porcao }

export function montarTabela(prato: Prato, receita: Receita, porcao: Porcao, p: Parametros): Tabela | null {
  const { pesoFinal, totais } = receita
  if (!pesoFinal || CHAVES_NUTRIENTE.some((k) => totais[k] === null)) return null
  const ajuste = (k: Nutriente) => prato.ajustes.find((a) => a.chave === k)
  const v100 = Object.fromEntries(CHAVES_NUTRIENTE.map((k) => [k, ajuste(k)?.valor100 ?? (totais[k]! / pesoFinal) * 100])) as Valores
  const vPorcao = Object.fromEntries(CHAVES_NUTRIENTE.map((k) => [k, (v100[k] * porcao.qtd) / 100])) as Valores
  const temAcucar = receita.temAcucarAdicionado || v100.acucaresAdicionados > 0
  const zeros = naoSignificativos(v100, vPorcao, temAcucar, p)
  return {
    unidade: prato.estado === 'liquido' ? 'ml' : 'g',
    porcao,
    linhas: NUTRIENTES.map(({ chave: k }) => {
      const zero = zeros.has(k)
      const porPorcao = zero ? 0 : declarar(k, vPorcao[k])
      return {
        chave: k, bruto100: v100[k], brutoPorcao: vPorcao[k],
        por100: zero ? 0 : declarar(k, v100[k]), porPorcao,
        vd: percentualVD(k, porPorcao, p), ajustado: Boolean(ajuste(k)),
      }
    }),
  }
}
