import { randomBytes } from 'node:crypto'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bancoDoEsquema } from '../pg/banco.ts'
import { criarEsquemaPlataforma } from '../pg/esquema.ts'
import { encerrarPool, poolDeTeste } from '../pg/teste.ts'
import { criarConta, criarEmpresa, vincular } from './banco.ts'
import { apagarDemo } from './demo.ts'
import { criarPlataforma } from './roteador.ts'

const esquemas: string[] = []
after(async () => {
  for (const esquema of esquemas) {
    const empresas = await poolDeTeste().query(`SELECT esquema FROM ${esquema}.empresas`)
    for (const { esquema: e } of empresas.rows) await poolDeTeste().query(`DROP SCHEMA IF EXISTS ${e} CASCADE`)
    await poolDeTeste().query(`DROP SCHEMA IF EXISTS ${esquema} CASCADE`)
  }
  await encerrarPool()
})

async function plataforma() {
  const esquema = `p_${randomBytes(4).toString('hex')}`
  esquemas.push(esquema)
  await criarEsquemaPlataforma({ query: (s) => poolDeTeste().query(s) }, esquema)
  return { esquema, p: bancoDoEsquema(poolDeTeste(), esquema) }
}

test('cadastro com o nome "Demo" não ganha o apelido demo', async () => {
  const { esquema } = await plataforma()
  const app = criarPlataforma({ pool: poolDeTeste(), esquema, arquivos: mkdtempSync(join(tmpdir(), 'demo-')), ia: { leitor: null, transcrever: null, criador: null, ilustrador: null } })
  const r = await app.request('/api/cadastro', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ empresa: ' Demo ', nome: 'Dona', login: 'dona@x.com', senha: 'segredo1', rt: true, exemplos: false }) })
  assert.equal(r.status, 200)
  const d = (await r.json()) as { empresaAtual: { apelido: string } }
  assert.notEqual(d.empresaAtual.apelido, 'demo')
  assert.equal(d.empresaAtual.apelido, 'demo-2')
})

test('só o pedido explícito pega o apelido reservado', async () => {
  const { p } = await plataforma()
  const apelido = `dm${randomBytes(3).toString('hex')}`
  const e = await criarEmpresa(p, { nome: 'Qualquer', apelido })
  assert.equal(e.apelido, apelido)
})

test('apagarDemo recusa se há conta de fora e não apaga nada; sem ela, apaga só o demo', async () => {
  const { p } = await plataforma()
  const apelido = `dm${randomBytes(3).toString('hex')}`
  const arquivos = mkdtempSync(join(tmpdir(), 'demo-'))
  const e = await criarEmpresa(p, { nome: 'Demonstração', apelido })
  const outra = await criarEmpresa(p, { nome: `Outra ${apelido}` })
  const ana = await criarConta(p, { login: `ana@${apelido}`, nome: 'Ana', senha: 'segredo1' })
  const cliente = await criarConta(p, { login: `cliente-${apelido}@loja.com`, nome: 'Cliente', senha: 'segredo1' })
  const v = { perfis: ['admin' as const], unidades: [], ativo: true }
  await vincular(p, ana.id, e.id, v)
  await vincular(p, cliente.id, e.id, v)
  await vincular(p, cliente.id, outra.id, v)
  const existe = async (esq: string) => (await poolDeTeste().query('SELECT 1 FROM pg_namespace WHERE nspname = $1', [esq])).rowCount
  await assert.rejects(apagarDemo(p, { arquivos, apelido, ip: 'x' }), /Nada foi apagado/)
  assert.ok(await p.um('SELECT 1 FROM empresas WHERE id = ?', e.id))
  assert.ok(await p.um('SELECT 1 FROM contas WHERE id = ?', ana.id))
  assert.equal(await existe(e.esquema), 1)

  await p.rodar('DELETE FROM vinculos WHERE conta_id = ? AND empresa_id = ?', cliente.id, e.id)
  await apagarDemo(p, { arquivos, apelido, ip: 'x' })
  assert.equal(await p.um('SELECT 1 FROM empresas WHERE id = ?', e.id), undefined)
  assert.equal(await p.um('SELECT 1 FROM contas WHERE id = ?', ana.id), undefined)
  assert.ok(await p.um('SELECT 1 FROM contas WHERE id = ?', cliente.id), 'conta de outro restaurante fica')
  assert.ok(await p.um('SELECT 1 FROM empresas WHERE id = ?', outra.id))
  assert.equal(await existe(e.esquema), 0)
  assert.equal(await existe(outra.esquema), 1)
})
