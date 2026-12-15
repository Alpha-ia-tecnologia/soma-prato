import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { abrirPool, bancoDoEsquema, paraPg } from './banco.ts'
import { criarEsquemaPlataforma } from './esquema.ts'
import { bancoDeTeste, encerrarPool, poolDeTeste, URL_TESTE } from './teste.ts'

after(encerrarPool)

test('paraPg troca ? em ordem e ignora textos entre aspas', () => {
  assert.equal(paraPg('SELECT ? , ? FROM t'), 'SELECT $1 , $2 FROM t')
  assert.equal(paraPg("SELECT 'a?b', ? FROM t"), "SELECT 'a?b', $1 FROM t")
  assert.equal(paraPg('SELECT "x?", ?'), 'SELECT "x?", $1')
  assert.equal(paraPg("SELECT 'it''s ?', ?"), "SELECT 'it''s ?', $1")
})

test('um, todos e rodar', async () => {
  const { db, fechar } = await bancoDeTeste()
  try {
    await db.rodar('INSERT INTO config (chave, valor) VALUES (?, ?)', 'a', '1')
    await db.rodar('INSERT INTO config (chave, valor) VALUES (?, ?)', 'b', '2')
    assert.deepEqual(await db.um('SELECT valor FROM config WHERE chave = ?', 'a'), { valor: '1' })
    assert.equal(await db.um('SELECT valor FROM config WHERE chave = ?', 'z'), undefined)
    assert.equal((await db.todos('SELECT * FROM config ORDER BY chave')).length, 2)
    assert.deepEqual(await db.rodar("UPDATE config SET valor = 'x'"), { changes: 2 })
    assert.deepEqual(await db.rodar('DELETE FROM config WHERE chave = ?', 'a'), { changes: 1 })
    assert.deepEqual(await db.rodar('DELETE FROM config WHERE chave = ?', 'nada'), { changes: 0 })
  } finally { await fechar() }
})

test('bigint volta como number', async () => {
  const { db, fechar } = await bancoDeTeste()
  try {
    const r = await db.um<{ n: number }>('SELECT count(*) AS n FROM config')
    assert.equal(r?.n, 0)
    assert.equal(typeof r?.n, 'number')
  } finally { await fechar() }
})

test('transacao confirma no sucesso e desfaz quando f lança', async () => {
  const { db, fechar } = await bancoDeTeste()
  try {
    await db.transacao(async () => { await db.rodar("INSERT INTO config VALUES ('ok', '1')") })
    assert.ok(await db.um("SELECT 1 AS x FROM config WHERE chave = 'ok'"))
    await assert.rejects(db.transacao(async () => {
      await db.rodar("INSERT INTO config VALUES ('falha', '1')")
      throw new Error('boom')
    }), /boom/)
    assert.equal(await db.um("SELECT 1 AS x FROM config WHERE chave = 'falha'"), undefined)
  } finally { await fechar() }
})

test('transacao com comando que falha desfaz e relança o erro original', async () => {
  const { db, fechar } = await bancoDeTeste()
  try {
    await assert.rejects(db.transacao(async () => {
      await db.rodar("INSERT INTO config VALUES ('a', '1')")
      await db.rodar('SELECT sintaxe errada')
    }), /syntax|sintaxe|column/i)
    assert.equal(await db.um("SELECT 1 AS x FROM config WHERE chave = 'a'"), undefined)
    assert.equal((await db.um<{ n: number }>('SELECT count(*) AS n FROM config'))?.n, 0)
  } finally { await fechar() }
})

test('dentro da transacao o INSERT aparece, também em outro Banco do mesmo schema e pool', async () => {
  const { db, fechar } = await bancoDeTeste()
  const outro = bancoDoEsquema(poolDeTeste(), db.esquema)
  try {
    await db.transacao(async () => {
      await db.rodar("INSERT INTO config VALUES ('t', '1')")
      assert.ok(await db.um("SELECT 1 AS x FROM config WHERE chave = 't'"))
      assert.ok(await outro.um("SELECT 1 AS x FROM config WHERE chave = 't'"))
    })
  } finally { await fechar() }
})

test('transacao aninhada só executa f', async () => {
  const { db, fechar } = await bancoDeTeste()
  try {
    await assert.rejects(db.transacao(async () => {
      await db.transacao(async () => { await db.rodar("INSERT INTO config VALUES ('n', '1')") })
      throw new Error('fora')
    }), /fora/)
    assert.equal(await db.um("SELECT 1 AS x FROM config WHERE chave = 'n'"), undefined)
  } finally { await fechar() }
})

test('banco do mesmo schema fora da transacao não enxerga o que ainda não foi confirmado', async () => {
  const { db, fechar } = await bancoDeTeste()
  const outro = bancoDoEsquema(poolDeTeste(), db.esquema)
  try {
    let liberar!: () => void
    const sinal = new Promise<void>((r) => { liberar = r })
    const forasteiro = (async () => {
      await sinal
      return outro.um("SELECT 1 AS x FROM config WHERE chave = 't'")
    })()
    await db.transacao(async () => {
      await db.rodar("INSERT INTO config VALUES ('t', '1')")
      liberar()
      assert.equal(await forasteiro, undefined)
    })
    assert.ok(await outro.um("SELECT 1 AS x FROM config WHERE chave = 't'"))
  } finally { await fechar() }
})

test('dois schemas no mesmo pool com max 1 não se misturam', async () => {
  const pool = abrirPool(URL_TESTE, 1)
  const a = `t_${randomBytes(4).toString('hex')}`
  const b = `t_${randomBytes(4).toString('hex')}`
  try {
    await pool.query(`CREATE SCHEMA ${a}; CREATE SCHEMA ${b};
      CREATE TABLE ${a}.k (v text); CREATE TABLE ${b}.k (v text)`)
    const da = bancoDoEsquema(pool, a)
    const db = bancoDoEsquema(pool, b)
    for (let i = 0; i < 3; i++) {
      await da.rodar("INSERT INTO k VALUES ('a')")
      await db.rodar("INSERT INTO k VALUES ('b')")
      await assert.rejects(da.rodar('SELECT sintaxe errada'))
      await assert.rejects(db.transacao(async () => { await db.rodar("INSERT INTO k VALUES ('b')"); await db.rodar('SELECT sintaxe errada') }))
    }
    assert.deepEqual(await da.todos('SELECT DISTINCT v FROM k'), [{ v: 'a' }])
    assert.deepEqual(await db.todos('SELECT DISTINCT v FROM k'), [{ v: 'b' }])
    assert.equal((await da.um<{ n: number }>('SELECT count(*) AS n FROM k'))?.n, 3)
    assert.equal((await db.um<{ n: number }>('SELECT count(*) AS n FROM k'))?.n, 3)
  } finally {
    await pool.query(`DROP SCHEMA ${a} CASCADE; DROP SCHEMA ${b} CASCADE`)
    await pool.end()
  }
})

test('Banco de outro schema dentro da transacao usa outra conexão', async () => {
  const pool = abrirPool(URL_TESTE, 2)
  const a = `t_${randomBytes(4).toString('hex')}`
  const b = `t_${randomBytes(4).toString('hex')}`
  try {
    await pool.query(`CREATE SCHEMA ${a}; CREATE SCHEMA ${b};
      CREATE TABLE ${a}.k (v text); CREATE TABLE ${b}.k (v text)`)
    const da = bancoDoEsquema(pool, a)
    const db = bancoDoEsquema(pool, b)
    await assert.rejects(da.transacao(async () => {
      await da.rodar("INSERT INTO k VALUES ('a')")
      await db.rodar("INSERT INTO k VALUES ('b')")
      throw new Error('desfaz')
    }), /desfaz/)
    assert.equal((await da.um<{ n: number }>('SELECT count(*) AS n FROM k'))?.n, 0)
    assert.equal((await db.um<{ n: number }>('SELECT count(*) AS n FROM k'))?.n, 1)
  } finally {
    await pool.query(`DROP SCHEMA ${a} CASCADE; DROP SCHEMA ${b} CASCADE`)
    await pool.end()
  }
})

test('exec roda vários comandos', async () => {
  const { db, fechar } = await bancoDeTeste()
  try {
    await db.exec("INSERT INTO config VALUES ('x', '1'); INSERT INTO config VALUES ('y', '2')")
    assert.equal((await db.todos('SELECT * FROM config')).length, 2)
  } finally { await fechar() }
})

test('nome de schema inválido lança', () => {
  assert.throws(() => bancoDoEsquema(poolDeTeste(), 'x; drop'))
})

test('criarEsquemaPlataforma com nome próprio, repetido, tem a coluna ordem', async () => {
  const nome = `t_${randomBytes(4).toString('hex')}`
  const pool = poolDeTeste()
  try {
    await criarEsquemaPlataforma(pool, nome)
    await criarEsquemaPlataforma(pool, nome)
    const { rows } = await pool.query(
      `SELECT table_name FROM information_schema.columns WHERE table_schema = $1 AND column_name = 'ordem' ORDER BY 1`, [nome])
    assert.deepEqual(rows.map((r) => r.table_name), ['sessoes', 'vinculos'])
  } finally { await pool.query(`DROP SCHEMA IF EXISTS ${nome} CASCADE`) }
})

test('transacao que falha devolve a mesma conexão ao pool', async () => {
  const pool = abrirPool(URL_TESTE, 1)
  try {
    const d = bancoDoEsquema(pool, 'public')
    const pid = async () => (await d.um<{ p: number }>('SELECT pg_backend_pid() AS p'))?.p
    const antes = await pid()
    await assert.rejects(d.transacao(async () => { throw new Error('409') }), /409/)
    assert.equal(await pid(), antes)
    await assert.rejects(d.transacao(async () => { await d.rodar('SELECT sintaxe errada') }))
    assert.equal(await pid(), antes)
  } finally { await pool.end() }
})

test('callback tardio de uma transação encerrada falha em vez de usar a conexão devolvida', async () => {
  const pool = abrirPool(URL_TESTE, 1)
  const a = `t_${randomBytes(4).toString('hex')}`
  const b = `t_${randomBytes(4).toString('hex')}`
  try {
    await pool.query(`CREATE SCHEMA ${a}; CREATE SCHEMA ${b}; CREATE TABLE ${a}.k (v text); CREATE TABLE ${b}.k (v text)`)
    const da = bancoDoEsquema(pool, a)
    const db = bancoDoEsquema(pool, b)
    let liberarA!: () => void
    let tardia!: Promise<unknown>
    await da.transacao(async () => {
      tardia = new Promise<void>((r) => { liberarA = r }).then(() => da.rodar("INSERT INTO k VALUES ('a-tardio')"))
      tardia.catch(() => {})
    })
    await db.rodar("INSERT INTO k VALUES ('b0')")
    liberarA()
    await db.rodar("INSERT INTO k VALUES ('b1')")
    await assert.rejects(tardia, /fora da transação/)
    assert.deepEqual(await da.todos('SELECT v FROM k'), [])
    assert.deepEqual((await db.todos('SELECT v FROM k ORDER BY v')).map((r) => r.v), ['b0', 'b1'])
  } finally {
    await pool.query(`DROP SCHEMA ${a} CASCADE; DROP SCHEMA ${b} CASCADE`)
    await pool.end()
  }
})

test('consulta que passa do limite falha e a conexão continua boa', async () => {
  const pool = abrirPool(URL_TESTE, 1, 300)
  try {
    await assert.rejects(pool.query('SELECT pg_sleep(5)'), /timeout|cancel/i)
    assert.equal((await pool.query('SELECT 1 AS n')).rows[0].n, 1)
  } finally { await pool.end() }
})

test('o limite padrão do pool é de 30 s', async () => {
  const pool = abrirPool(URL_TESTE, 1)
  try {
    assert.equal((await pool.query('SHOW statement_timeout')).rows[0].statement_timeout, '30s')
  } finally { await pool.end() }
})
