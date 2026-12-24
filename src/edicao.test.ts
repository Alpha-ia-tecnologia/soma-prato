import { test } from 'node:test'
import assert from 'node:assert/strict'
import { novoCardapio, type Cardapio } from '../shared/cardapio.ts'
import { ErroApi } from './api.ts'
import { dadosNaTela, enviarEdicao, juntarCardapio, passageiro, type DocCardapio } from './edicao.ts'
import { FilaDeSalvar } from './fila.ts'

const base = novoCardapio('c1', 'abcdefgh2345', 'executivo', 'a4')
const com = (titulo: string): Cardapio => ({ ...base, titulo })
const pausa = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Guarda um cardápio como o servidor de verdade: apara o texto, confere a revisão e devolve o documento dentro de `doc`. */
function servidorFalso(inicial: Cardapio) {
  const s = { dados: inicial, rev: 1, rede: true, perdeResposta: false, pedidos: [] as string[] }
  const doc = () => ({ dados: s.dados, rev: s.rev, atualizado: '', por: 'Ana' })
  const inteiro = () => ({ doc: doc(), publicado: { numero: 2, em: '', por: 'Ana' }, mudancas: [], pendentes: [], pronto: { titulo: s.dados.titulo }, versoes: [], elegiveis: [] })
  const pedir = async <T>(metodo: string, url: string, corpo?: unknown): Promise<T> => {
    s.pedidos.push(`${metodo} ${url}`)
    if (!s.rede) throw new ErroApi(0, 'Sem conexão com o servidor.')
    if (metodo === 'PUT') {
      const { dados, rev } = corpo as { dados: Cardapio; rev: number }
      if (rev !== s.rev) throw new ErroApi(409, 'Alguém salvou este cardápio antes de você.', doc())
      s.dados = { ...dados, titulo: dados.titulo.trim() }
      s.rev++
      if (s.perdeResposta) { s.perdeResposta = false; throw new ErroApi(0, 'Sem conexão com o servidor.') }
    }
    return inteiro() as T
  }
  return { s, pedir }
}

test('cardápio salvo volta com a revisão nova e com a prévia do servidor', async () => {
  const { pedir } = servidorFalso(com('Antes'))
  const d = (await enviarEdicao({ tipo: 'cardapio', dados: com('Depois') }, 1, pedir)) as DocCardapio
  assert.deepEqual([d.dados.titulo, d.rev, d.publicado?.numero, d.pronto.titulo], ['Depois', 2, 2, 'Depois'])
})

test('cardápio editado sem rede fica "nao-salvo" na fila e é salvo quando a rede volta', async () => {
  const { s, pedir } = servidorFalso(com('Antes'))
  let rev = 1
  const fila = new FilaDeSalvar<Cardapio>({
    espera: 1, tentativas: [10_000], repetir: passageiro, desistiu: () => {}, mudou: () => {},
    enviar: async (_id, dados) => { rev = (await enviarEdicao({ tipo: 'cardapio', dados }, rev, pedir)).rev },
  })
  s.rede = false
  fila.agendar('c1', com('Sem rede'))
  await pausa(20)
  assert.equal(fila.situacao, 'nao-salvo')
  assert.equal(s.dados.titulo, 'Antes')
  s.rede = true
  assert.equal(await fila.tentarAgora(), true)
  assert.equal(s.dados.titulo, 'Sem rede')
  assert.equal(rev, 2)
  assert.equal(fila.situacao, 'salvo')
})

test('se só a resposta se perdeu, o conflito com a própria edição conta como salvo, mesmo com espaço no fim', async () => {
  const { s, pedir } = servidorFalso(com('Antes'))
  s.perdeResposta = true
  const edicao = { tipo: 'cardapio', dados: com('Depois ') } as const
  await assert.rejects(enviarEdicao(edicao, 1, pedir), passageiro)
  const d = (await enviarEdicao(edicao, 1, pedir)) as DocCardapio
  assert.deepEqual([d.dados.titulo, d.rev, d.pronto.titulo], ['Depois', 2, 'Depois'])
})

test('conflito com a edição de outra pessoa continua sendo conflito', async () => {
  const { s, pedir } = servidorFalso(com('De outra pessoa'))
  s.rev = 5
  await assert.rejects(enviarEdicao({ tipo: 'cardapio', dados: com('Meu') }, 4, pedir), (e) => e instanceof ErroApi && e.status === 409 && !passageiro(e))
})

test('ficha e ingrediente seguem no endereço e no formato de sempre', async () => {
  const vistos: string[] = []
  const doc = { dados: { id: 'x' }, rev: 3, atualizado: '', por: '' }
  const pedir = async <T>(metodo: string, url: string): Promise<T> => { vistos.push(`${metodo} ${url}`); return doc as T }
  assert.equal(await enviarEdicao({ tipo: 'prato', dados: { id: 'x' } as never }, 2, pedir), doc)
  await enviarEdicao({ tipo: 'ingrediente', dados: { id: 'x' } as never }, 2, pedir)
  assert.deepEqual(vistos, ['PUT /api/pratos/x', 'PUT /api/ingredientes/x'])
})

test('abrir o cardápio de novo não apaga o que falta salvar nem volta para uma resposta atrasada', () => {
  const doc = (titulo: string, rev: number, numero = 1) => ({ dados: com(titulo), rev, atualizado: '', por: '', publicado: { numero, em: '', por: '' }, mudancas: [], pendentes: [], pronto: { titulo } }) as unknown as DocCardapio
  const ver = (d: DocCardapio[]) => d.map((x) => [x.dados.titulo, x.rev, x.publicado!.numero])
  assert.deepEqual(ver(juntarCardapio([], doc('A', 3), false)), [['A', 3, 1]])
  // Falta salvar: fica o texto daqui com a revisão antiga, para o servidor notar conflito. O resto vem do servidor.
  assert.deepEqual(ver(juntarCardapio([doc('Editado', 3)], doc('Do servidor', 4, 2), true)), [['Editado', 3, 2]])
  // Resposta pedida antes do último envio, que chegou depois dele.
  assert.deepEqual(ver(juntarCardapio([doc('Novo', 5)], doc('Velho', 4), false)), [['Novo', 5, 1]])
  // O servidor recusou a edição: vale a versão dele, mesmo com a revisão igual.
  assert.deepEqual(ver(juntarCardapio([doc('Recusado', 5)], doc('Do servidor', 5), false)), [['Do servidor', 5, 1]])
})

test('depois de salvar, a tela fica com o texto digitado: o espaço do fim não some no meio da digitação', () => {
  assert.equal(dadosNaTela(com('Prato '), com('Prato'), false).titulo, 'Prato ')
  assert.equal(dadosNaTela(com('Prato do dia'), com('Prato'), true).titulo, 'Prato do dia')
  // O servidor mudou o conteúdo: vale o dele.
  assert.equal(dadosNaTela(com('Prato'), com('Outro'), false).titulo, 'Outro')
  assert.equal(dadosNaTela(undefined, com('Prato'), false).titulo, 'Prato')
})
