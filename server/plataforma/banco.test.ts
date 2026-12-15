import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, test } from 'node:test'
import { Erro } from '../http.ts'
import { bancoDoEsquema } from '../pg/banco.ts'
import { criarEsquemaPlataforma } from '../pg/esquema.ts'
import { encerrarPool, poolDeTeste } from '../pg/teste.ts'
import { criarConta, criarEmpresa, empresasDaConta, entrarConta, sair, sessao, situacaoEfetiva, trocarEmpresa, vincular } from './banco.ts'

const esquemas: string[] = []
/** O schema de cada restaurante é global no banco: o nome ganha um sufixo para os testes não se cruzarem. */
const unico = (nome: string, sufixo = randomBytes(3).toString('hex')): string => `${nome} ${sufixo}`

/** Uma plataforma num schema aleatório; no fim, apaga ela e os schemas das empresas que criou. */
async function novo() {
  const esquema = `p_${randomBytes(4).toString('hex')}`
  esquemas.push(esquema)
  await criarEsquemaPlataforma({ query: (s) => poolDeTeste().query(s) }, esquema)
  return bancoDoEsquema(poolDeTeste(), esquema)
}

after(async () => {
  for (const esquema of esquemas) {
    const empresas = await poolDeTeste().query(`SELECT esquema FROM ${esquema}.empresas`)
    for (const { esquema: e } of empresas.rows) await poolDeTeste().query(`DROP SCHEMA IF EXISTS ${e} CASCADE`)
    await poolDeTeste().query(`DROP SCHEMA IF EXISTS ${esquema} CASCADE`)
  }
  await encerrarPool()
})

const perfis = { perfis: ['admin' as const], unidades: [], ativo: true }

test('entra com login em qualquer caixa e espaços', async () => {
  const p = await novo()
  const e = await criarEmpresa(p, { nome: unico('Bistrô') })
  const c = await criarConta(p, { login: 'ana@bistro.com', nome: 'Ana', senha: 'segredo1' })
  await vincular(p, c.id, e.id, perfis)
  const r = await entrarConta(p, ' Ana@Bistro.com ', 'segredo1', '1.1.1.1')
  assert.ok(r)
  assert.equal(r.contaId, c.id)
  assert.equal(r.empresaId, e.id)
})

test('senha errada ou conta sem vínculo ativo não entra', async () => {
  const p = await novo()
  const e = await criarEmpresa(p, { nome: unico('Bistrô') })
  const c = await criarConta(p, { login: 'ana', nome: 'Ana', senha: 'segredo1' })
  assert.equal(await entrarConta(p, 'ana', 'segredo1', ''), null)
  await vincular(p, c.id, e.id, perfis)
  assert.equal(await entrarConta(p, 'ana', 'outra', ''), null)
})

test('escolhe a empresa da última sessão', async () => {
  const p = await novo()
  const a = await criarEmpresa(p, { nome: unico('Alfa') })
  const b = await criarEmpresa(p, { nome: unico('Beta') })
  const c = await criarConta(p, { login: 'ana', nome: 'Ana', senha: 'segredo1' })
  await vincular(p, c.id, a.id, perfis)
  await vincular(p, c.id, b.id, perfis)
  const r1 = (await entrarConta(p, 'ana', 'segredo1', ''))!
  assert.equal(r1.empresaId, a.id)
  await trocarEmpresa(p, r1.token, b.id)
  await sair(p, r1.token)
  assert.equal(await sessao(p, r1.token), null)
  assert.equal((await entrarConta(p, 'ana', 'segredo1', ''))!.empresaId, b.id)
  assert.deepEqual((await empresasDaConta(p, c.id)).map((x) => x.id).sort(), [a.id, b.id].sort())
})

test('sessao monta o usuário do vínculo', async () => {
  const p = await novo()
  const e = await criarEmpresa(p, { nome: unico('Alfa') })
  const c = await criarConta(p, { login: 'ana', nome: 'Ana', senha: 'segredo1' })
  await vincular(p, c.id, e.id, { perfis: ['operador'], unidades: ['u1'], ativo: true })
  const s = (await sessao(p, (await entrarConta(p, 'ana', 'segredo1', ''))!.token))!
  assert.equal(s.usuario.id, c.id)
  assert.deepEqual(s.usuario.perfis, ['operador'])
  assert.deepEqual(s.usuario.unidades, ['u1'])
  assert.equal(s.empresa.id, e.id)
})

test('vínculo inativo derruba a sessão', async () => {
  const p = await novo()
  const e = await criarEmpresa(p, { nome: unico('Alfa') })
  const c = await criarConta(p, { login: 'ana', nome: 'Ana', senha: 'segredo1' })
  await vincular(p, c.id, e.id, perfis)
  const { token } = (await entrarConta(p, 'ana', 'segredo1', ''))!
  assert.ok(await sessao(p, token))
  await vincular(p, c.id, e.id, { ...perfis, ativo: false })
  assert.equal(await sessao(p, token), null)
})

test('trocar para empresa sem vínculo dá 403', async () => {
  const p = await novo()
  const a = await criarEmpresa(p, { nome: unico('Alfa') })
  const b = await criarEmpresa(p, { nome: unico('Beta') })
  const c = await criarConta(p, { login: 'ana', nome: 'Ana', senha: 'segredo1' })
  await vincular(p, c.id, a.id, perfis)
  const { token } = (await entrarConta(p, 'ana', 'segredo1', ''))!
  await assert.rejects(trocarEmpresa(p, token, b.id), (e: unknown) => e instanceof Erro && e.status === 403)
})

test('limite de tentativas', async () => {
  const p = await novo()
  const e = await criarEmpresa(p, { nome: unico('Alfa') })
  const c = await criarConta(p, { login: 'ana', nome: 'Ana', senha: 'segredo1' })
  await vincular(p, c.id, e.id, perfis)
  for (let i = 0; i < 10; i++) assert.equal(await entrarConta(p, 'ana', 'errada', '9.9.9.9'), null)
  await assert.rejects(entrarConta(p, 'ana', 'segredo1', '9.9.9.9'), (x: unknown) => x instanceof Erro && x.status === 429)
  assert.ok(await entrarConta(p, 'ana', 'segredo1', '8.8.8.8'))
})

test('teste vencido vira suspensa', async () => {
  const ontem = new Date(Date.now() - 864e5).toISOString()
  const amanha = new Date(Date.now() + 864e5).toISOString()
  assert.equal(situacaoEfetiva({ situacao: 'teste', teste_ate: ontem }), 'suspensa')
  assert.equal(situacaoEfetiva({ situacao: 'teste', teste_ate: amanha }), 'teste')
  assert.equal(situacaoEfetiva({ situacao: 'ativa', teste_ate: ontem }), 'ativa')
})

test('apelidos não colidem', async () => {
  const p = await novo()
  const sufixo = randomBytes(3).toString('hex')
  const a = await criarEmpresa(p, { nome: unico('Bistrô Sabor', sufixo) })
  const b = await criarEmpresa(p, { nome: unico('Bistrô Sabor', sufixo) })
  assert.equal(a.apelido, `bistro-sabor-${sufixo}`)
  assert.equal(b.apelido, `bistro-sabor-${sufixo}-2`)
  assert.equal(a.situacao, 'teste')
  assert.ok(a.teste_ate)
})

test('duas empresas com o mesmo nome ao mesmo tempo ficam com apelidos e schemas diferentes', async () => {
  const p = await novo()
  const sufixo = randomBytes(3).toString('hex')
  const rs = await Promise.all([1, 2, 3].map(() => criarEmpresa(p, { nome: unico('Bistrô Sabor', sufixo) })))
  assert.equal(new Set(rs.map((e) => e.apelido)).size, 3)
  assert.equal(new Set(rs.map((e) => e.esquema)).size, 3)
  assert.equal(rs[0]!.plano, 'teste')
  const t = await poolDeTeste().query(`SELECT to_regclass($1) AS t`, [`${rs[0]!.esquema}.docs`])
  assert.ok(t.rows[0].t)
})

test('criarEmpresa dentro de uma transação que falha não deixa schema', async () => {
  const p = await novo()
  let esquema = ''
  await assert.rejects(p.transacao(async () => {
    esquema = (await criarEmpresa(p, { nome: unico('Fugaz') })).esquema
    throw new Error('falhou')
  }), /falhou/)
  assert.equal((await poolDeTeste().query('SELECT 1 FROM pg_namespace WHERE nspname = $1', [esquema])).rowCount, 0)
  assert.equal((await p.um('SELECT 1 FROM empresas')), undefined)
})

test('login repetido por maiúsculas dá 409 na conta', async () => {
  const p = await novo()
  await criarConta(p, { login: 'ana@x.com', nome: 'Ana', senha: 'segredo1' })
  await assert.rejects(criarConta(p, { login: ' Ana@X.com ', nome: 'Ana', senha: 'segredo1' }), (e: unknown) => e instanceof Erro && e.status === 409)
})

test('schema de fora com o nome da empresa nova não é adotado', async () => {
  const p = await novo()
  const sufixo = randomBytes(3).toString('hex')
  const alheio = `empresa_fora_${sufixo}`
  await poolDeTeste().query(`CREATE SCHEMA ${alheio}`)
  try {
    const e = await criarEmpresa(p, { nome: `Fora ${sufixo}` })
    assert.equal(e.apelido, `fora-${sufixo}-2`)
    assert.equal(e.esquema, `${alheio}_2`)
    assert.equal((await poolDeTeste().query('SELECT 1 FROM information_schema.tables WHERE table_schema = $1', [alheio])).rowCount, 0)
  } finally {
    await poolDeTeste().query(`DROP SCHEMA IF EXISTS ${alheio} CASCADE`)
  }
})

test('criarEmpresa com id já usado dá erro e não fica em laço', async () => {
  const p = await novo()
  await criarEmpresa(p, { nome: unico('Alfa'), id: 'fixo' })
  await assert.rejects(criarEmpresa(p, { nome: unico('Alfa'), id: 'fixo' }), /id fixo/)
  assert.equal((await p.todos('SELECT 1 FROM empresas')).length, 1)
})

test('tentativas simultâneas: no máximo 10 avaliadas, o resto leva 429', async () => {
  const p = await novo()
  const e = await criarEmpresa(p, { nome: unico('Alfa') })
  const c = await criarConta(p, { login: 'ana', nome: 'Ana', senha: 'segredo1' })
  await vincular(p, c.id, e.id, perfis)
  const rs = await Promise.allSettled(Array.from({ length: 15 }, () => entrarConta(p, 'ana', 'errada', '3.3.3.3')))
  assert.equal(rs.filter((r) => r.status === 'fulfilled').length, 10)
  assert.equal(rs.filter((r) => r.status === 'rejected' && (r.reason as Erro).status === 429).length, 5)
  // Acertar não gasta tentativa.
  assert.ok(await entrarConta(p, 'ana', 'segredo1', '4.4.4.4'))
  assert.equal((await p.todos("SELECT 1 FROM tentativas WHERE chave = 'ana|4.4.4.4'")).length, 0)
})

test('criarEmpresa pula o apelido que já é domínio de login', async () => {
  const p = await novo()
  const nome = unico('Casa Nova')
  await criarConta(p, { login: `x@${nome.toLowerCase().replace(/ /g, '-')}`, nome: 'Alguém', senha: 'segredo1' })
  const e = await criarEmpresa(p, { nome })
  assert.equal(e.apelido, `${nome.toLowerCase().replace(/ /g, '-')}-2`)
})

test('limite por login: 30 tentativas de IPs diferentes, a 31ª leva 429', async () => {
  const p = await novo()
  const e = await criarEmpresa(p, { nome: unico('Alfa') })
  const c = await criarConta(p, { login: 'ana', nome: 'Ana', senha: 'segredo1' })
  await vincular(p, c.id, e.id, perfis)
  for (let i = 0; i < 30; i++) assert.equal(await entrarConta(p, 'ana', 'errada', `7.7.0.${i}`), null)
  await assert.rejects(entrarConta(p, 'ana', 'segredo1', '7.7.1.1'), (x: unknown) => x instanceof Erro && x.status === 429)
})

test('limite por IP: 50 tentativas com logins diferentes, a 51ª leva 429; acertar apaga as três chaves', async () => {
  const p = await novo()
  const e = await criarEmpresa(p, { nome: unico('Alfa') })
  const c = await criarConta(p, { login: 'ana', nome: 'Ana', senha: 'segredo1' })
  await vincular(p, c.id, e.id, perfis)
  for (let i = 0; i < 50; i++) assert.equal(await entrarConta(p, `fulano${i}`, 'errada', '6.6.6.6'), null)
  await assert.rejects(entrarConta(p, 'ana', 'segredo1', '6.6.6.6'), (x: unknown) => x instanceof Erro && x.status === 429)
  assert.ok(await entrarConta(p, 'ana', 'segredo1', '6.6.6.7'))
  assert.equal((await p.todos("SELECT 1 FROM tentativas WHERE chave IN ('ana|6.6.6.7', 'login|ana', 'ip|6.6.6.7')")).length, 0)
})
