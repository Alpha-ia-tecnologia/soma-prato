// Camada de acesso ao Postgres: um Banco é preso a um schema e imita o db.prepare(sql).get/all/run do SQLite,
// só que assíncrono. O SQL continua com "?"; aqui ele vira $1, $2...
import { AsyncLocalStorage } from 'node:async_hooks'
import pg from 'pg'

export type Linha = Record<string, unknown>

export type Banco = {
  readonly esquema: string
  um<T = Linha>(sql: string, ...args: unknown[]): Promise<T | undefined>
  todos<T = Linha>(sql: string, ...args: unknown[]): Promise<T[]>
  rodar(sql: string, ...args: unknown[]): Promise<{ changes: number }>
  exec(sql: string): Promise<void>
  transacao<T>(f: () => Promise<T>): Promise<T>
}

// count(*) e afins voltam como bigint (int8); o app trabalha com number.
pg.types.setTypeParser(20, (v) => Number(v))

type Transacao = { pool: pg.Pool; esquema: string; cliente: pg.PoolClient; aberta: boolean }
const contexto = new AsyncLocalStorage<Transacao[]>()
const caminhoDoCliente = new WeakMap<pg.PoolClient, string>()

export function nomeValido(esquema: string): boolean {
  return /^[a-z_][a-z0-9_]{0,62}$/.test(esquema)
}

/** Consulta presa passa de 30 s e cai. A espera longa do agente é de JavaScript, sem consulta aberta, e não conta. */
export function abrirPool(url: string, max = 10, limiteMs = 30000): pg.Pool {
  const pool = new pg.Pool({ connectionString: url, max, connectionTimeoutMillis: 10000, keepAlive: true, statement_timeout: limiteMs, query_timeout: limiteMs })
  pool.on('error', () => {})
  return pool
}

/** Troca cada ? por $1, $2... deixando de fora o que está entre '...' ou "...". */
export function paraPg(sql: string): string {
  let n = 0
  let saida = ''
  let aspa: string | null = null
  for (const c of sql) {
    if (aspa) { if (c === aspa) aspa = null; saida += c; continue }
    if (c === "'" || c === '"') { aspa = c; saida += c; continue }
    saida += c === '?' ? `$${++n}` : c
  }
  return saida
}

async function usarEsquema(cliente: pg.PoolClient, esquema: string): Promise<void> {
  if (caminhoDoCliente.get(cliente) === esquema) return
  caminhoDoCliente.delete(cliente)
  await cliente.query(`SET search_path TO "${esquema}"`)
  caminhoDoCliente.set(cliente, esquema)
}

// Erro de comando (tem código SQLSTATE) deixa a conexão boa; qualquer outro é falha de conexão e ela é descartada.
const erroDeConexao = (e: unknown): boolean => !(e instanceof Error && typeof (e as { code?: unknown }).code === 'string')

export function bancoDoEsquema(pool: pg.Pool, esquema: string): Banco {
  if (!nomeValido(esquema)) throw new Error(`Nome de schema inválido: ${esquema}`)

  const daTransacao = () => {
    const t = contexto.getStore()?.findLast((x) => x.pool === pool && x.esquema === esquema)
    if (t && !t.aberta) throw new Error('Consulta fora da transação que a abriu.')
    return t
  }

  async function executar(sql: string, args: unknown[]): Promise<pg.QueryResult> {
    const texto = paraPg(sql)
    const emTransacao = daTransacao()
    if (emTransacao) {
      await usarEsquema(emTransacao.cliente, esquema)
      return args.length ? emTransacao.cliente.query(texto, args) : emTransacao.cliente.query(texto)
    }
    const cliente = await pool.connect()
    let falha: unknown
    try {
      await usarEsquema(cliente, esquema)
      return args.length ? await cliente.query(texto, args) : await cliente.query(texto)
    } catch (e) {
      if (erroDeConexao(e)) falha = e
      throw e
    } finally {
      cliente.release(falha as Error | undefined)
    }
  }

  async function transacao<T>(f: () => Promise<T>): Promise<T> {
    if (daTransacao()) return f()
    const cliente = await pool.connect()
    const entrada: Transacao = { pool, esquema, cliente, aberta: false }
    let falha: Error | undefined
    // Só falha de SET/BEGIN/COMMIT/ROLLBACK descarta a conexão; o erro de f não conta.
    const passo = async (sql: string): Promise<void> => {
      try { await cliente.query(sql) } catch (e) { falha = e as Error; throw e }
    }
    try {
      await usarEsquema(cliente, esquema).catch((e) => { falha = e; throw e })
      await passo('BEGIN')
      entrada.aberta = true
      let r: T
      try {
        r = await contexto.run([...(contexto.getStore() ?? []), entrada], f)
      } catch (e) {
        entrada.aberta = false
        await passo('ROLLBACK').catch(() => {})
        caminhoDoCliente.delete(cliente)
        throw e
      }
      entrada.aberta = false
      try { await passo('COMMIT') } catch (e) {
        await passo('ROLLBACK').catch(() => {})
        caminhoDoCliente.delete(cliente)
        throw e
      }
      return r
    } finally {
      entrada.aberta = false
      cliente.release(falha && erroDeConexao(falha) ? falha : undefined)
    }
  }

  return {
    esquema,
    async um<T = Linha>(sql: string, ...args: unknown[]) {
      return (await executar(sql, args)).rows[0] as T | undefined
    },
    async todos<T = Linha>(sql: string, ...args: unknown[]) {
      return (await executar(sql, args)).rows as T[]
    },
    async rodar(sql, ...args) {
      return { changes: (await executar(sql, args)).rowCount ?? 0 }
    },
    async exec(sql) {
      await executar(sql, [])
    },
    transacao,
  }
}
