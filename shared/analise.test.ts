import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analisar, assinatura, situacao } from './analise.ts'
import { calcularReceita } from './calculo.ts'
import { fraseAlergenicos } from './advertencias.ts'
import { PARAMETROS_PADRAO as P, PORCOES, PRATO_PRONTO } from './norma.ts'
import { precoParaCmv } from './preco.ts'
import { novoIngrediente, novoPrato, type ChaveComposicao, type Contexto, type Ingrediente, type Item, type Prato } from './tipos.ts'

const completa: Record<ChaveComposicao, number> = {
  energia: 0, carboidratos: 0, acucaresTotais: 0, acucaresAdicionados: 0, proteinas: 0, gordurasTotais: 0, gordurasSaturadas: 0, gordurasTrans: 0, fibras: 0, sodio: 0, lactose: 0,
}
function ing(id: string, v: Partial<Record<ChaveComposicao, number | null>>, extra: Partial<Ingrediente> = {}): Ingrediente {
  const i = { ...novoIngrediente(id, id), conferido: true, ...extra }
  for (const [k, x] of Object.entries({ ...completa, ...v })) i.composicao[k as ChaveComposicao] = { v: x, fonte: 'teste', estimado: false }
  i.composicao.energia.v = null
  return i
}
const item = (id: string, qtd: number | null, o: Partial<Item> = {}): Item => ({ id: `i-${id}`, ref: { tipo: 'ingrediente', id }, qtd, unidade: 'g', estado: 'cru', fator: 1, preparo: '', ...o })
const ctx = (is: Ingrediente[], ps: Prato[] = []): Contexto => ({ ingredientes: new Map(is.map((i) => [i.id, i])), pratos: new Map(ps.map((p) => [p.id, p])) })
const prato = (itens: Item[], o: Partial<Prato> = {}): Prato => ({ ...novoPrato('p', 'Prato', PRATO_PRONTO), itens, semContaminacaoGluten: true, ...o })
const rodar = (p: Prato, c: Contexto) => analisar(p, c, P, 0.35)
const linha = (a: ReturnType<typeof rodar>, k: string) => a.tabela!.linhas.find((l) => l.chave === k)!

test('carboidrato desconta a fibra só quando a fonte a inclui; energia 4-4-9-2', () => {
  const v = { carboidratos: 30, fibras: 10, proteinas: 5, gordurasTotais: 2, gordurasSaturadas: 1 }
  const taco = rodar(prato([item('a', 100)]), ctx([ing('a', v, { carboidratoIncluiFibra: true })]))
  const rotulo = rodar(prato([item('a', 100)]), ctx([ing('a', v)]))
  assert.equal(linha(taco, 'carboidratos').por100, 20)
  assert.equal(linha(taco, 'energia').por100, 20 * 4 + 5 * 4 + 2 * 9 + 10 * 2)
  assert.equal(linha(rotulo, 'carboidratos').por100, 30)
})

test('peso cru e pronto: a composição é aplicada ao peso do mesmo estado', () => {
  const salmao = ing('salmao', { proteinas: 20 }, { estado: 'cru', fatorCorrecao: 1.1 })
  const cru = calcularReceita(prato([item('salmao', 100, { fator: 0.74 })]), ctx([salmao]))
  assert.equal(cru.totais.proteinas, 20)
  assert.equal(cru.pesoFinal, 74)
  const pronto = calcularReceita(prato([item('salmao', 74, { estado: 'pronto', fator: 0.74 })]), ctx([salmao]))
  assert.ok(Math.abs(pronto.totais.proteinas! - 20) < 1e-9)
  assert.ok(Math.abs(pronto.linhas[0]!.compra! - 110) < 1e-9)
})

test('peso real prevalece e diferença acima de 10% gera aviso (376 g × 536 g)', () => {
  const a = rodar(prato([item('a', 376)], { pesoFinal: 536 }), ctx([ing('a', { proteinas: 10 })]))
  assert.equal(a.receita.pesoFinal, 536)
  assert.ok(a.avisos.some((x) => x.includes('376 g') && x.includes('536 g')))
})

test('valor desconhecido vira falta, nunca zero', () => {
  const a = rodar(prato([item('a', 100)]), ctx([ing('a', { carboidratos: 10, acucaresTotais: null })]))
  assert.equal(a.tabela, null)
  assert.equal(a.completo, false)
  assert.ok(a.faltas.some((f) => f.tipo === 'nutriente' && f.chave === 'acucaresTotais'))
})

test('sem carboidrato e sem gordura, açúcares e saturadas são zero com certeza', () => {
  const a = rodar(prato([item('a', 100)]), ctx([ing('a', { proteinas: 20, acucaresTotais: null, acucaresAdicionados: null, gordurasSaturadas: null, gordurasTrans: null, lactose: null, fibras: null })]))
  assert.equal(a.faltas.length, 0)
})

test('quantidade vazia, "cru ou pronto" e fator sem resposta bloqueiam', () => {
  const c = ctx([ing('a', { proteinas: 1 })])
  const tipos = (i: Item) => rodar(prato([i]), c).faltas.map((f) => f.tipo)
  assert.deepEqual(tipos(item('a', null)), ['qtd'])
  assert.deepEqual(tipos(item('a', 10, { estado: null })), ['estado'])
  assert.deepEqual(tipos(item('a', 10, { fator: null })), ['fator'])
  // Com o peso real informado, o fator do item cru deixa de ser necessário.
  assert.deepEqual(rodar(prato([item('a', 10, { fator: null })], { pesoFinal: 8 }), c).faltas, [])
})

test('preparação própria soma composição, custo e alergênicos; ciclo é recusado sem travar', () => {
  const ovo = ing('ovo', { proteinas: 10 }, { alergenicos: [{ id: 'ovo', derivado: false }], precos: [{ id: 'x', data: '2026-01-01', fornecedor: '', tamanho: 1, unidade: 'kg', valor: 10 }] })
  const maio: Prato = { ...novoPrato('maio', 'Maionese', PRATO_PRONTO, 'preparo'), itens: [item('ovo', 200)] }
  const p = prato([{ ...item('m', 50), ref: { tipo: 'preparo', id: 'maio' } }])
  const a = rodar(p, ctx([ovo], [maio, p]))
  assert.equal(a.receita.totais.proteinas, 5)
  assert.ok(Math.abs(a.custo.total! - 0.5) < 1e-9)
  assert.equal(a.advertencias.alergicos, 'ALÉRGICOS: CONTÉM OVO.')
  assert.equal(a.ingredientes, 'maionese (ovo)')
  maio.itens.push({ ...item('p', 10), ref: { tipo: 'preparo', id: 'p' } })
  assert.ok(rodar(p, ctx([ovo], [maio, p])).faltas.some((f) => f.tipo === 'ciclo'))
})

test('frase de alérgicos', () => {
  assert.equal(fraseAlergenicos({ contem: ['ovo'], derivados: ['leite'], gluten: false }), 'ALÉRGICOS: CONTÉM OVO E DERIVADOS DE LEITE.')
  assert.equal(fraseAlergenicos({ contem: ['ovo', 'peixe'], derivados: [], gluten: false }), 'ALÉRGICOS: CONTÉM OVO E PEIXE.')
  assert.equal(fraseAlergenicos({ contem: [], derivados: ['leite', 'soja'], gluten: false }), 'ALÉRGICOS: CONTÉM DERIVADOS DE LEITE E SOJA.')
  assert.equal(fraseAlergenicos({ contem: [], derivados: [], gluten: false }), null)
})

test('glúten exige resposta do RT; com risco, declara CONTÉM', () => {
  const c = ctx([ing('a', { proteinas: 1 })])
  assert.ok(rodar(prato([item('a', 10)], { semContaminacaoGluten: null }), c).faltasPrato.some((f) => f.tipo === 'gluten'))
  assert.equal(rodar(prato([item('a', 10)], { semContaminacaoGluten: false }), c).advertencias.gluten, 'CONTÉM GLÚTEN')
})

test('lactose acima de 100 mg por 100 g', () => {
  const com = (g: number) => rodar(prato([item('a', 100)]), ctx([ing('a', { carboidratos: 5, acucaresTotais: 5, lactose: g })])).advertencias.lactose
  assert.equal(com(0.1), null)
  assert.equal(com(0.11), 'CONTÉM LACTOSE')
})

test('lupa segue o valor declarado e barra a alegação contrária', () => {
  const doce = (g: number) => ctx([ing('a', { carboidratos: 40, acucaresTotais: 40, acucaresAdicionados: g }, { ehAcucar: true })])
  assert.deepEqual(rodar(prato([item('a', 100)]), doce(14.4)).lupas, [])
  assert.deepEqual(rodar(prato([item('a', 100)]), doce(14.6)).lupas, ['acucaresAdicionados']) // a tabela mostra 15
  assert.deepEqual(rodar(prato([item('a', 100)], { estado: 'liquido', pesoFinal: 100 }), doce(7.5)).lupas, ['acucaresAdicionados'])
  const a = rodar(prato([item('a', 100)], { declaracoes: [{ texto: 'Sem açúcar', por: 'x', em: '' }] }), doce(34))
  assert.equal(a.completo, false)
})

test('declaração que nega um alergênico presente é barrada; a verdadeira passa', () => {
  const c = ctx([ing('a', { proteinas: 1 }, { alergenicos: [{ id: 'amendoa', derivado: false }] })])
  const com = (t: string) => rodar(prato([item('a', 10)], { declaracoes: [{ texto: t, por: 'x', em: '' }] }), c).completo
  assert.equal(com('NÃO CONTÉM AMÊNDOAS'), false)
  assert.equal(com('NÃO CONTÉM SOJA'), true)
})

test('preço: exemplos do documento e falta de preço não bloqueia a aprovação', () => {
  assert.equal(precoParaCmv(22.87, 0.35), 65.35)
  assert.equal(precoParaCmv(9.51, 0.35), 27.18)
  assert.equal(precoParaCmv(3.5, 0.35), 10)
  const a = rodar(prato([item('a', 100)]), ctx([ing('a', { proteinas: 1 })]))
  assert.equal(a.custo.total, null)
  assert.equal(a.completo, true)
})

test('marmita de 350 g: porção de 100 g, cerca de 4, 2/7 da embalagem', () => {
  const a = rodar(prato([item('a', 350)]), ctx([ing('a', { proteinas: 10 })]))
  assert.deepEqual([a.porcao!.qtd, a.porcao!.porcoes, a.medidaCaseira], [100, 'Cerca de 4', '2/7 da embalagem'])
})

test('aprovação cai quando a composição muda, e não quando o preço muda', () => {
  const i = ing('a', { proteinas: 10 })
  const p = prato([item('a', 100)])
  const aprovada = assinatura(p, rodar(p, ctx([i])))
  assert.equal(situacao(p, rodar(p, ctx([i])), aprovada), 'imprimir')
  const caro = { ...i, precos: [{ id: 'x', data: '2026-01-01', fornecedor: '', tamanho: 1, unidade: 'kg' as const, valor: 99 }] }
  assert.equal(situacao(p, rodar(p, ctx([caro])), aprovada), 'imprimir')
  const outro = ing('a', { proteinas: 10.5 })
  assert.equal(situacao(p, rodar(p, ctx([outro])), aprovada), 'aprovar')
})

test('ajuste manual vale na tabela e caduca se a receita mudar', () => {
  const p = prato([item('a', 100)], { ajustes: [{ chave: 'sodio', valor100: 300, calculado100: 100, justificativa: 'laudo', por: 'RT', em: '' }] })
  const a = rodar(p, ctx([ing('a', { sodio: 100 })]))
  assert.equal(linha(a, 'sodio').por100, 300)
  assert.ok(linha(a, 'sodio').ajustado && a.completo)
  assert.ok(rodar(p, ctx([ing('a', { sodio: 120 })])).faltasPrato.some((f) => f.tipo === 'ajusteVelho'))
})

test('Anexo V: ids únicos', () => assert.equal(new Set(PORCOES.map((p) => p.id)).size, PORCOES.length))
