import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FilaDeSalvar, manterPendentes, mesmoConteudo, type SituacaoFila } from './fila.ts'

const pausa = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
class SemRede extends Error {}

/** Um servidor de mentira que cai e volta; a fila é a de verdade. */
function montar(o: { tentativas?: number[] } = {}) {
  const servidor = new Map<string, string>()
  const rede = { ligada: true, recusa: false }
  const vistas: SituacaoFila[] = []
  const desistidos: string[] = []
  const fila = new FilaDeSalvar<string>({
    espera: 5,
    tentativas: o.tentativas ?? [15],
    enviar: async (id, dados) => {
      await pausa(5)
      if (!rede.ligada) throw new SemRede()
      if (rede.recusa) throw new Error('recusado')
      servidor.set(id, dados)
    },
    repetir: (e) => e instanceof SemRede,
    desistiu: (id) => void desistidos.push(id),
    mudou: (s) => void vistas.push(s),
  })
  return { fila, servidor, rede, vistas, desistidos }
}

test('sem rede, a edição continua na fila e a situação é "nao-salvo", nunca "salvo"', async () => {
  const { fila, servidor, rede } = montar({ tentativas: [10_000] })
  rede.ligada = false
  fila.agendar('p1', 'R$ 15,90')
  await pausa(40)
  assert.equal(servidor.get('p1'), undefined)
  assert.equal(fila.situacao, 'nao-salvo')
  assert.equal(fila.tamanho, 1)
  assert.equal(fila.pendente('p1'), 'R$ 15,90')
  fila.parar()
})

test('quando a rede volta, tenta de novo sozinha e só então fica "salvo"', async () => {
  const { fila, servidor, rede, vistas } = montar()
  rede.ligada = false
  fila.agendar('p1', 'novo')
  await pausa(30)
  assert.equal(vistas.includes('salvo'), false)
  rede.ligada = true
  await pausa(80)
  assert.equal(servidor.get('p1'), 'novo')
  assert.equal(fila.situacao, 'salvo')
  assert.equal(vistas.at(-1), 'salvo')
})

test('"Tentar agora" manda sem esperar a próxima tentativa e diz se tudo foi salvo', async () => {
  const { fila, servidor, rede } = montar({ tentativas: [10_000] })
  rede.ligada = false
  fila.agendar('p1', 'novo')
  await pausa(30)
  assert.equal(await fila.tentarAgora(), false)
  rede.ligada = true
  assert.equal(await fila.tentarAgora(), true)
  assert.equal(servidor.get('p1'), 'novo')
})

test('o que foi digitado durante um envio vai no envio seguinte', async () => {
  const { fila, servidor } = montar()
  fila.agendar('p1', 'a')
  await pausa(7)
  fila.agendar('p1', 'ab')
  await pausa(60)
  assert.equal(servidor.get('p1'), 'ab')
  assert.equal(fila.situacao, 'salvo')
})

test('erro que não adianta repetir sai da fila e avisa', async () => {
  const { fila, rede, desistidos } = montar()
  rede.recusa = true
  fila.agendar('p1', 'x')
  await pausa(40)
  assert.deepEqual(desistidos, ['p1'])
  assert.equal(fila.tamanho, 0)
})

test('uma ficha que não salvou não some porque outra salvou', async () => {
  const salvos: string[] = []
  const fila = new FilaDeSalvar<string>({
    espera: 1, tentativas: [10_000], repetir: () => true, desistiu: () => {}, mudou: () => {},
    enviar: async (id) => { if (id === 'ruim') throw new SemRede(); salvos.push(id) },
  })
  fila.agendar('ruim', 'x')
  fila.agendar('boa', 'y')
  await pausa(30)
  assert.deepEqual(salvos, ['boa'])
  assert.equal(fila.situacao, 'nao-salvo')
  fila.parar()
})

test('mesmo conteúdo, com as chaves em outra ordem', () => {
  assert.equal(mesmoConteudo({ a: 1, b: { c: [1, { d: 2, e: 3 }] } }, { b: { c: [1, { e: 3, d: 2 }] }, a: 1 }), true)
  assert.equal(mesmoConteudo({ a: 1 }, { a: 2 }), false)
  assert.equal(mesmoConteudo([1, 2], [2, 1]), false)
  assert.equal(mesmoConteudo({ a: undefined, b: 1 }, { b: 1 }), true)
  // O servidor apara os espaços das pontas; os do meio contam.
  assert.equal(mesmoConteudo({ a: 'Prato do dia ' }, { a: 'Prato do dia' }), true)
  assert.equal(mesmoConteudo({ a: 'Prato do dia' }, { a: 'Pratodo dia' }), false)
})

test('recarregar do servidor não apaga o que ainda não foi salvo', () => {
  const doc = (id: string, nome: string, rev: number) => ({ dados: { id, nome }, rev })
  const servidor = [doc('a', 'A do servidor', 5), doc('b', 'B do servidor', 7)]
  const daqui = [doc('a', 'A antigo', 4), doc('b', 'B editado', 6), doc('c', 'C novo', 0)]
  const r = manterPendentes(servidor, daqui, (id) => id === 'b' || id === 'c')
  // B fica com a revisão antiga: se outra pessoa mudou B, o servidor recusa em vez de aceitar por cima.
  assert.deepEqual(r, [doc('a', 'A do servidor', 5), doc('b', 'B editado', 6), doc('c', 'C novo', 0)])
})

test('com o servidor parado, "Tentar agora" desiste de esperar no prazo e a edição continua na fila', async () => {
  let soltar = (): void => {}
  const fila = new FilaDeSalvar<string>({ espera: 1, tentativas: [10_000], repetir: () => true, desistiu: () => {}, mudou: () => {}, enviar: () => new Promise((ok) => { soltar = ok }) })
  fila.agendar('p1', 'x')
  assert.equal(await fila.tentarAgora(30), false)
  assert.equal(fila.situacao, 'salvando')
  soltar()
  await pausa(5)
  assert.equal(fila.situacao, 'salvo')
})
