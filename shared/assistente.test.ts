import assert from 'node:assert/strict'
import { test } from 'node:test'
import { colocarNoCardapio, montarPrato, NOVO, perguntas, precosParaGravar, respostasVazias, type Respostas } from './assistente.ts'
import { novoCardapio } from './cardapio.ts'
import { PRATO_PRONTO } from './norma.ts'
import { novoIngrediente, novoPrato, type Contexto } from './tipos.ts'

const contador = (): (() => string) => { let n = 0; return () => `id${++n}` }

function cenario(): { ctx: Contexto; r: Respostas } {
  const arroz = novoIngrediente('arroz', 'Arroz')
  arroz.precos = [{ id: 'p1', data: '2026-12-01', fornecedor: '', tamanho: 5, unidade: 'kg', valor: 30 }]
  const frango = novoIngrediente('frango', 'Frango')
  const molho = novoPrato('molho', 'Molho da casa', PRATO_PRONTO, 'preparo')
  const ctx: Contexto = { ingredientes: new Map([['arroz', arroz], ['frango', frango]]), pratos: new Map([['molho', molho]]) }
  const r = respostasVazias()
  r.itens = [
    { ref: { tipo: 'ingrediente', id: 'arroz' }, nome: 'Arroz', qtd: 500, unidade: 'g', estado: 'cru' },
    { ref: { tipo: 'ingrediente', id: 'frango' }, nome: 'Frango', qtd: 1, unidade: 'kg', estado: 'cru' },
    { ref: { tipo: 'preparo', id: 'molho' }, nome: 'Molho da casa', qtd: 200, unidade: 'g', estado: 'pronto' },
    { ref: { tipo: 'ingrediente', id: 'novo-taco' }, nome: 'Cebola', qtd: 100, unidade: 'g', estado: 'cru' },
  ]
  return { ctx, r }
}

const ids = (l: ReturnType<typeof perguntas>): string[] => l.map((p) => (p.id === 'preco' ? `preco:${p.ingredienteId}` : p.id))

test('só ficha técnica: as seis perguntas da ficha, na ordem', () => {
  const { ctx, r } = cenario()
  assert.deepEqual(ids(perguntas(['ficha'], r, ctx)), ['nome', 'estado', 'ingredientes', 'pesoFinal', 'embalagem', 'porcao'])
})

test('ficha, preço e cardápio: preço só para ingrediente sem preço, nunca para preparação, e cardápio por último', () => {
  const { ctx, r } = cenario()
  assert.deepEqual(ids(perguntas(['ficha', 'preco', 'cardapio'], r, ctx)), [
    'nome', 'estado', 'ingredientes', 'pesoFinal', 'embalagem', 'porcao', 'preco:frango', 'preco:novo-taco', 'extras', 'cmv', 'cardapio',
  ])
})

test('só preço: começa escolhendo o prato e usa os itens dele', () => {
  const { ctx, r } = cenario()
  const existente = novoPrato('prato1', 'Frango com arroz', PRATO_PRONTO)
  existente.itens = [
    { id: 'i1', ref: { tipo: 'ingrediente', id: 'frango' }, qtd: 1, unidade: 'kg', estado: 'cru', fator: null, preparo: '' },
    { id: 'i2', ref: { tipo: 'preparo', id: 'molho' }, qtd: 1, unidade: 'kg', estado: 'pronto', fator: null, preparo: '' },
  ]
  ctx.pratos.set('prato1', existente)
  r.pratoExistente = 'prato1'
  assert.deepEqual(ids(perguntas(['preco'], r, ctx)), ['prato', 'preco:frango', 'extras', 'cmv'])
})

test('montarPrato cria a ficha com itens, rendimento, embalagem, porção e preço', () => {
  const { r } = cenario()
  Object.assign(r, { nome: '  Frango xadrez ', estado: 'solido', pesoFinal: 1500, conteudo: 400, porcaoRef: PRATO_PRONTO, cmvAlvo: 0.3, praticado: 32 })
  r.extras = [{ nome: 'Embalagem', custo: 1.2 }, { nome: ' ', custo: 9 }]
  const p = montarPrato('pratoX', ['ficha', 'preco'], r, null, contador())
  assert.equal(p.id, 'pratoX')
  assert.equal(p.nome, 'Frango xadrez')
  assert.equal(p.pesoFinal, 1500)
  assert.equal(p.conteudo, 400)
  assert.equal(p.itens.length, 4)
  assert.deepEqual(p.itens[0], { id: 'id1', ref: { tipo: 'ingrediente', id: 'arroz' }, qtd: 500, unidade: 'g', estado: 'cru', fator: null, preparo: '' })
  assert.equal(p.preco.cmvAlvo, 0.3)
  assert.equal(p.preco.praticado, 32)
  assert.deepEqual(p.preco.extras.map((e) => [e.nome, e.custo]), [['Embalagem', 1.2]])
})

test('montarPrato com prato existente mantém a receita e só muda o preço', () => {
  const { r } = cenario()
  const base = novoPrato('b', 'Base', PRATO_PRONTO)
  base.itens = [{ id: 'i1', ref: { tipo: 'ingrediente', id: 'arroz' }, qtd: 1, unidade: 'kg', estado: 'cru', fator: null, preparo: '' }]
  r.cmvAlvo = 0.4
  const p = montarPrato('ignorado', ['preco'], r, base, contador())
  assert.equal(p.id, 'b')
  assert.deepEqual(p.itens, base.itens)
  assert.equal(p.preco.cmvAlvo, 0.4)
  assert.notEqual(p, base)
})

test('precosParaGravar ignora os pulados', () => {
  const { r } = cenario()
  r.precos = { frango: { ingredienteId: 'frango', valor: 25, tamanho: 1, unidade: 'kg', fornecedor: ' Açougue ' }, x: 'pular' }
  assert.deepEqual(precosParaGravar(r, '2026-12-15', contador()), [
    { ingredienteId: 'frango', preco: { id: 'id1', data: '2026-12-15', fornecedor: 'Açougue', tamanho: 1, unidade: 'kg', valor: 25 } },
  ])
})

test('colocarNoCardapio cria a seção nova e não duplica o prato', () => {
  const c = novoCardapio('c1', 'abcdefgh', 'executivo', 'a4')
  const novo = colocarNoCardapio(c, 'p1', NOVO, 'Pratos do dia', contador())
  assert.deepEqual(novo.secoes, [{ id: 'id1', titulo: 'Pratos do dia', itens: [{ pratoId: 'p1', destaque: false }] }])
  assert.equal(c.secoes.length, 0)
  const de_novo = colocarNoCardapio(novo, 'p1', 'id1', '', contador())
  assert.equal(de_novo.secoes[0]!.itens.length, 1)
})
