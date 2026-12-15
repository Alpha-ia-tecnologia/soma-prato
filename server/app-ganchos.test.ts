import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { novoCardapio } from '../shared/cardapio.ts'
import { criarApp, type Ganchos } from './app.ts'
import type { Usuario } from './auth.ts'
import { bancoDeTeste, encerrarPool } from './pg/teste.ts'
import { Erro } from './http.ts'
import type { Leitor } from './ia.ts'

const fechares: (() => Promise<void>)[] = []
after(async () => {
  for (const f of fechares) await f()
  await encerrarPool()
})

const usuario: Usuario = { id: 'u1', nome: 'Ana', login: 'ana@bistro', perfis: ['admin', 'rt', 'gestor'], unidades: [], ativo: true }

async function montar(sobre: Partial<Ganchos> = {}, leitor: Leitor | null = null) {
  const { db, fechar } = await bancoDeTeste()
  fechares.push(fechar)
  const chamadas: string[] = []
  const ganchos: Ganchos = {
    reservarCodigo: async (c) => (chamadas.push(`reservar:${c}`), true),
    registrarAgente: async (h) => void chamadas.push(`registrar:${h}`),
    removerAgente: async (h) => void chamadas.push(`remover:${h}`),
    empresaRenomeada: async (n) => void chamadas.push(`renomeada:${n}`),
    antesDaIa: async (g) => void chamadas.push(`ia:${g}`),
    ...sobre,
  }
  const app = criarApp(db, { ganchos, leitor, transcrever: null, criador: null, ilustrador: null, pastaArquivos: mkdtempSync(join(tmpdir(), 'arq-')) })
  const chamar = async (metodo: string, url: string, corpo?: unknown, env: object = { usuario }) => {
    const r = await app.request(url, { method: metodo, headers: { 'content-type': 'application/json' }, body: corpo === undefined ? undefined : JSON.stringify(corpo) }, env)
    return { status: r.status, dados: (await r.json().catch(() => null)) as any }
  }
  return { chamar, chamadas }
}

test('sem usuário no env responde 401', async () => {
  const { chamar } = await montar()
  assert.equal((await chamar('GET', '/api/estado', undefined, {})).status, 401)
})

test('/api/entrar não existe com ganchos', async () => {
  const { chamar } = await montar()
  assert.equal((await chamar('POST', '/api/entrar', { login: 'a', senha: 'b' })).status, 404)
})

test('criar e apagar agente avisa o roteador', async () => {
  const { chamar, chamadas } = await montar()
  const a = await chamar('POST', '/api/agentes', { nome: 'Cozinha' })
  assert.equal(a.status, 200)
  assert.equal((await chamar('DELETE', `/api/agentes/${a.dados.id}`)).status, 200)
  const [reg, rem] = chamadas.filter((c) => /^(registrar|remover):/.test(c))
  assert.match(reg!, /^registrar:[0-9a-f]{64}$/)
  assert.equal(rem, reg!.replace('registrar', 'remover'))
})

test('código em uso por outro restaurante é trocado', async () => {
  let n = 0
  const { chamar } = await montar({ reservarCodigo: async () => ++n > 1 })
  const c = novoCardapio('c1', 'abcdefgh1234', 'fit', 'instagram')
  const r = await chamar('PUT', '/api/cardapios/c1', { dados: c, rev: 0 })
  assert.equal(r.status, 200)
  assert.notEqual(r.dados.doc.dados.codigo, 'abcdefgh1234')
  assert.equal(n, 2)
})

test('empresa renomeada avisa o roteador', async () => {
  const { chamar, chamadas } = await montar()
  const e = (await chamar('GET', '/api/estado')).dados.empresa
  assert.equal((await chamar('PUT', '/api/empresa', { ...e, nome: 'Novo Nome' })).status, 200)
  assert.ok(chamadas.includes('renomeada:Novo Nome'))
})

test('limite de IA bloqueia antes de chamar', async () => {
  let chamou = false
  const leitor = { receita: async () => { chamou = true; throw new Error('não deveria') } } as unknown as Leitor
  const { chamar } = await montar({ antesDaIa: async () => { throw new Erro(429, 'Limite de IA atingido.') } }, leitor)
  const r = await chamar('POST', '/api/ia/receita', { pratoId: 'p', arquivoIds: [], texto: 'arroz 100 g' })
  assert.equal(r.status, 429)
  assert.equal(chamou, false)
})
