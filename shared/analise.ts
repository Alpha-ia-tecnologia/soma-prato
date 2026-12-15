import { arredondar, definirPorcao, fracaoDaEmbalagem, numero, type Porcao } from './arredondar.ts'
import { alergenicosDoPrato, barrarDeclaracao, fraseAlergenicos, listaIngredientes, lupas, NOME_LUPA, type Alergenicos, type NutrienteLupa } from './advertencias.ts'
import { calcularReceita, carboidratoLiquido, composicaoEfetiva, energiaDe, montarTabela, type Falta, type Receita, type Tabela } from './calculo.ts'
import { nomeNutriente, PORCOES, PRATO_PRONTO, type Parametros } from './norma.ts'
import { calcularCusto, type Custo } from './preco.ts'
import type { Contexto, Ingrediente, Prato } from './tipos.ts'

/** Uma pergunta sobre o próprio prato (as dos itens e ingredientes vêm em `faltas`). */
export type FaltaPrato = { tipo: 'semItens' | 'pesoFinal' | 'conteudo' | 'medidaCaseira' | 'porcaoOutra' | 'gluten' | 'ajusteVelho' | 'declaracao'; texto: string; chave?: string }

export type Analise = {
  receita: Receita
  unidade: 'g' | 'ml'
  conteudo: number | null
  porcao: Porcao | null
  medidaCaseira: string
  tabela: Tabela | null
  alergenicos: Alergenicos
  advertencias: { alergicos: string | null; gluten: 'CONTÉM GLÚTEN' | 'NÃO CONTÉM GLÚTEN' | null; lactose: string | null }
  lactose100: number | null
  lupas: NutrienteLupa[]
  ingredientes: string
  custo: Custo
  /** Impedem a aprovação. */
  faltas: Falta[]
  faltasPrato: FaltaPrato[]
  /** Só impedem o preço. */
  faltasPreco: Falta[]
  /** O RT precisa marcar que revisou. */
  avisos: string[]
  completo: boolean
}

/** Avisos sobre a composição de um ingrediente: somas que não fecham. */
export function avisosIngrediente(ing: Ingrediente): string[] {
  const c = composicaoEfetiva(ing)
  const r: string[] = []
  const maior = (a: keyof typeof c, b: keyof typeof c): void => {
    if (c[a].v !== null && c[b].v !== null && c[a].v! > c[b].v! + 0.05) r.push(`${nomeNutriente(a)} (${numero(c[a].v!)}) maior que ${nomeNutriente(b).toLowerCase()} (${numero(c[b].v!)}).`)
  }
  maior('acucaresTotais', 'carboidratos'); maior('acucaresAdicionados', 'acucaresTotais')
  maior('gordurasSaturadas', 'gordurasTotais'); maior('lactose', 'acucaresTotais')
  const massa = ['carboidratos', 'proteinas', 'gordurasTotais'].reduce((s, k) => s + (c[k as 'proteinas'].v ?? 0), 0)
  if (ing.base === '100g' && massa > 105) r.push(`Carboidratos, proteínas e gorduras somam ${numero(massa, 0)} g em 100 g.`)
  if (c.energia.v !== null && c.carboidratos.v !== null && c.fibras.v !== null) {
    const e = energiaDe({ carboidratos: carboidratoLiquido(c.carboidratos.v, c.fibras.v, ing.carboidratoIncluiFibra), proteinas: c.proteinas.v, gordurasTotais: c.gordurasTotais.v, fibras: c.fibras.v })
    if (e !== null && Math.abs(e - c.energia.v) > Math.max(15, c.energia.v * 0.15))
      r.push(`A energia informada (${numero(c.energia.v, 0)} kcal) não bate com os nutrientes (${numero(e, 0)} kcal). Confira se falta algum valor ou se há álcool.`)
  }
  return r
}

export function analisar(prato: Prato, ctx: Contexto, p: Parametros, cmvPadrao: number): Analise {
  const receita = calcularReceita(prato, ctx)
  const unidade = prato.estado === 'liquido' ? 'ml' : 'g'
  const conteudo = prato.conteudo ?? receita.pesoFinal
  const ref = PORCOES.find((x) => x.id === prato.porcaoRef) ?? PORCOES.find((x) => x.id === PRATO_PRONTO)!
  const porcao = conteudo ? definirPorcao(conteudo, ref.qtd, prato.porcaoModo, prato.porcaoOutra) : null
  const tabela = porcao ? montarTabela(prato, receita, porcao, p) : null
  const alergenicos = alergenicosDoPrato(prato, ctx)
  const faltas = receita.faltas.filter((f) => f.tipo !== 'preco')
  const faltasPrato: FaltaPrato[] = []
  const avisos: string[] = []
  const peso = (v: number): string => `${numero(v, 0)} ${unidade}`

  if (!prato.itens.length) faltasPrato.push({ tipo: 'semItens', texto: 'Coloque os ingredientes da receita.' })
  if (prato.itens.length && !receita.pesoFinal && prato.estado === 'liquido') faltasPrato.push({ tipo: 'pesoFinal', texto: 'Quanto rende a receita pronta, em ml?' })
  if (prato.porcaoModo === 'outra' && !prato.porcaoOutra) faltasPrato.push({ tipo: 'porcaoOutra', texto: 'Qual é o tamanho da porção?' })

  const medida = porcao ? (porcao.individual ? '1 embalagem' : prato.medidaCaseira || (fracaoDaEmbalagem(porcao.qtd, porcao.conteudo) ?? '')) : ''
  if (porcao && !medida) faltasPrato.push({ tipo: 'medidaCaseira', texto: `Que medida caseira corresponde a ${peso(porcao.qtd)}?` })

  const lactose100 = receita.totais.lactose !== null && receita.pesoFinal ? (receita.totais.lactose / receita.pesoFinal) * 100 : null
  const contemLactose = lactose100 === null ? null : lactose100 > p.lactose
  let gluten: Analise['advertencias']['gluten'] = null
  if (alergenicos.gluten) gluten = 'CONTÉM GLÚTEN'
  else if (prato.semContaminacaoGluten !== null) gluten = prato.semContaminacaoGluten ? 'NÃO CONTÉM GLÚTEN' : 'CONTÉM GLÚTEN'
  else if (prato.itens.length) faltasPrato.push({ tipo: 'gluten', texto: 'Nenhum ingrediente tem glúten. A cozinha garante que não há contaminação por trigo, centeio, cevada ou aveia?' })

  const lupa = tabela ? lupas(tabela, prato, p) : []
  for (const d of prato.declaracoes) {
    const motivo = barrarDeclaracao(d.texto, { lupas: lupa, alergenicos, contemLactose, temAcucarAdicionado: receita.temAcucarAdicionado, frase: gluten })
    if (motivo) faltasPrato.push({ tipo: 'declaracao', chave: d.texto, texto: `Retire "${d.texto}". ${motivo}` })
  }
  for (const a of prato.ajustes) {
    const total = receita.totais[a.chave]
    if (total === null || !receita.pesoFinal) continue
    const agora = (total / receita.pesoFinal) * 100
    if (Math.abs(agora - a.calculado100) > 1e-6)
      faltasPrato.push({ tipo: 'ajusteVelho', chave: a.chave, texto: `${nomeNutriente(a.chave)} foi ajustado à mão, e a receita mudou depois. Refaça ou retire o ajuste.` })
  }

  const { pesoEstimado } = receita
  if (pesoEstimado && prato.pesoFinal && prato.estado === 'solido' && Math.abs(pesoEstimado - prato.pesoFinal) / prato.pesoFinal > 0.1)
    avisos.push(`Os ingredientes somam ${peso(pesoEstimado)}, mas o prato pronto pesa ${peso(prato.pesoFinal)}. Falta ou sobra algum item?`)
  if (conteudo && receita.pesoFinal && conteudo > receita.pesoFinal * 1.1)
    avisos.push(`A embalagem tem ${peso(conteudo)}, mas a receita rende só ${peso(receita.pesoFinal)}.`)
  if (porcao && prato.porcaoModo === 'embalagem' && porcao.conteudo > ref.qtd * 2)
    avisos.push(`A RDC 429 só aceita a embalagem inteira como porção até ${numero(ref.qtd * 2)} ${unidade} (2 porções de ${numero(ref.qtd)} ${ref.un}). Esta tem ${peso(porcao.conteudo)}.`)
  if (porcao && prato.porcaoModo === 'outra' && Math.abs(porcao.qtd - ref.qtd) > 0.01) avisos.push(`A porção de ${peso(porcao.qtd)} é diferente da referência da ANVISA para "${ref.nome}" (${numero(ref.qtd)} ${ref.un}).`)
  if (ref.un !== unidade) avisos.push(`A porção de referência de "${ref.nome}" é em ${ref.un}, e o prato está em ${unidade}.`)
  const estimados = receita.linhas.filter((l) => l.estimado).map((l) => l.nome)
  if (estimados.length) avisos.push(`Há valores estimados em: ${estimados.join('; ')}.`)
  for (const i of prato.itens) {
    const ing = i.ref.tipo === 'ingrediente' ? ctx.ingredientes.get(i.ref.id) : undefined
    if (ing) for (const a of avisosIngrediente(ing)) avisos.push(`${ing.nome}: ${a}`)
  }
  if (tabela && prato.ajustes.length) {
    const v = Object.fromEntries(tabela.linhas.map((l) => [l.chave, l.bruto100]))
    const e = energiaDe(v)!
    if (Math.abs(e - v.energia!) > Math.max(4, v.energia! * 0.1)) avisos.push(`Energia declarada (${numero(v.energia!, 0)} kcal) e nutrientes (${numero(e, 0)} kcal) diferem em mais de 10%.`)
  }
  if (prato.ajustes.length) avisos.push(`Valores ajustados à mão: ${prato.ajustes.map((a) => nomeNutriente(a.chave)).join(', ')}.`)
  if (prato.declaracoes.length) avisos.push(`Declarações voluntárias: ${prato.declaracoes.map((d) => d.texto).join('; ')}.`)
  if (lupa.length) avisos.push(`Leva a lupa ALTO EM ${lupa.map((k) => NOME_LUPA[k]).join(', ')} na frente da embalagem.`)

  return {
    receita, unidade, conteudo, porcao, medidaCaseira: medida, tabela, alergenicos, lactose100, lupas: lupa,
    advertencias: { alergicos: fraseAlergenicos(alergenicos), gluten, lactose: contemLactose ? 'CONTÉM LACTOSE' : null },
    ingredientes: listaIngredientes(prato, ctx, receita),
    custo: calcularCusto(prato, receita, conteudo, porcao?.qtd ?? null, cmvPadrao),
    faltas, faltasPrato, faltasPreco: receita.faltas.filter((f) => f.tipo === 'preco'), avisos,
    completo: tabela !== null && gluten !== null && !faltas.length && !faltasPrato.length,
  }
}

/**
 * Tudo o que afeta o rótulo, em texto. A aprovação vale enquanto a assinatura não mudar; preço não entra.
 */
export function assinatura(prato: Prato, a: Analise): string {
  const n = (v: number | null): number | null => (v === null ? null : arredondar(v, 4))
  return JSON.stringify([
    prato.nome, prato.estado, a.conteudo, a.porcao, a.medidaCaseira, a.ingredientes, a.advertencias, a.lupas, n(a.lactose100),
    a.tabela?.linhas.map((l) => [l.chave, n(l.bruto100), l.por100, l.porPorcao, l.vd, l.ajustado]),
    a.receita.linhas.map((l) => [l.nome, n(l.cru), n(l.pronto), l.fontes, l.estimado]),
    prato.declaracoes.map((d) => d.texto), prato.ajustes.map((x) => [x.chave, x.valor100, x.justificativa]),
  ])
}

export type Situacao = 'completar' | 'aprovar' | 'imprimir'
export function situacao(prato: Prato, a: Analise, aprovada: string | null): Situacao {
  if (!a.completo) return 'completar'
  return aprovada !== null && aprovada === assinatura(prato, a) ? 'imprimir' : 'aprovar'
}
