import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PARAMETROS_PADRAO as P } from './norma.ts'
import { declarar, definirPorcao, fracaoDaEmbalagem, lerNumero, naoSignificativos, percentualVD, type Valores } from './arredondar.ts'

const base: Valores = { energia: 100, carboidratos: 10, acucaresTotais: 3, acucaresAdicionados: 0, proteinas: 5, gordurasTotais: 4, gordurasSaturadas: 1, gordurasTrans: 0, fibras: 2, sodio: 100 }

test('Anexo III: faixas de arredondamento', () => {
  assert.equal(declarar('proteinas', 10.5), 11)
  assert.equal(declarar('proteinas', 10.49), 10)
  assert.equal(declarar('proteinas', 9.95), 10)
  assert.equal(declarar('proteinas', 1.25), 1.3)
  assert.equal(declarar('proteinas', 2.04), 2)
  assert.equal(declarar('gordurasSaturadas', 0.04), 0)
  assert.equal(declarar('gordurasSaturadas', 0.15), 0.2)
  assert.equal(declarar('sodio', 7.46), 7.5)
  assert.equal(declarar('sodio', 0.456), 0.46)
  assert.equal(declarar('energia', 7.4), 7)
})

test('Anexo IV: só é zero se for não significativo por 100 g E por porção', () => {
  const pouco = { ...base, sodio: 4 }
  assert.ok(naoSignificativos(pouco, { ...pouco, sodio: 5 }, false, P).has('sodio'))
  assert.ok(!naoSignificativos(pouco, { ...pouco, sodio: 5.1 }, false, P).has('sodio'))
})

test('Anexo IV: gordura total só zera se saturada e trans também zerarem', () => {
  const v = { ...base, gordurasTotais: 0.4, gordurasSaturadas: 0.2 }
  assert.ok(!naoSignificativos(v, v, false, P).has('gordurasTotais'))
  const w = { ...base, gordurasTotais: 0.4, gordurasSaturadas: 0.1 }
  assert.ok(naoSignificativos(w, w, false, P).has('gordurasTotais'))
})

test('Anexo IV: com açúcar adicionado, nada de açúcar é forçado a zero', () => {
  const v = { ...base, carboidratos: 0.4, acucaresTotais: 0.3, acucaresAdicionados: 0.3 }
  const z = naoSignificativos(v, v, true, P)
  assert.ok(!z.has('acucaresAdicionados') && !z.has('acucaresTotais') && !z.has('carboidratos'))
})

test('%VD usa o valor declarado; açúcares totais não têm %VD', () => {
  assert.equal(percentualVD('gordurasTrans', declarar('gordurasTrans', 0.15), P), 10) // 0,2 ÷ 2; cru daria 8
  assert.equal(percentualVD('sodio', 600, P), 30)
  assert.equal(percentualVD('acucaresTotais', 10, P), null)
})

test('porção: exemplos da ANVISA (P&R 99, 103, 104 e 113)', () => {
  assert.deepEqual([definirPorcao(150, 200, 'norma', null).qtd, definirPorcao(150, 200, 'norma', null).porcoes], [150, null])
  assert.equal(definirPorcao(60, 30, 'norma', null).qtd, 60)
  assert.equal(definirPorcao(250, 100, 'norma', null).qtd, 100)
  assert.equal(definirPorcao(75, 25, 'norma', null).porcoes, '3')
  assert.equal(definirPorcao(500, 200, 'norma', null).porcoes, 'Cerca de 3')
})

test('medida caseira em fração irredutível', () => {
  assert.equal(fracaoDaEmbalagem(100, 350), '2/7 da embalagem')
  assert.equal(fracaoDaEmbalagem(100, 347), null)
})

test('número digitado: ponto de milhar, vírgula e ponto decimal', () => {
  // O app escreve "2.000 g": quem digita igual quer dizer dois mil.
  assert.equal(lerNumero('2.000'), 2000)
  assert.equal(lerNumero('1.234.567'), 1234567)
  assert.equal(lerNumero('1.250,50'), 1250.5)
  assert.equal(lerNumero('2,5'), 2.5)
  // O teclado de alguns celulares só tem ponto.
  assert.equal(lerNumero('1.5'), 1.5)
  assert.equal(lerNumero('12.50'), 12.5)
  // Nenhum milhar começa com zero.
  assert.equal(lerNumero('0.125'), 0.125)
  // Em kg, litro, fator e densidade não existe milhar: a balança mostra 1.250 e quer dizer 1,25 kg.
  assert.equal(lerNumero('1.250', true), 1.25)
  assert.equal(lerNumero('1,250', true), 1.25)
  assert.equal(lerNumero('1.092', true), 1.092)
  assert.equal(lerNumero(' '), null)
  assert.equal(lerNumero('abc'), undefined)
  assert.equal(lerNumero('-1'), undefined)
})
