// Ajudas dos testes que usam o Postgres local (npm run pg:teste).
import { randomBytes } from 'node:crypto'
import type pg from 'pg'
import { abrirPool, bancoDoEsquema, type Banco } from './banco.ts'
import { criarEsquemaEmpresa } from './esquema.ts'

export const URL_TESTE: string = process.env.BANCO_TESTE_URL ?? 'postgres://postgres:teste@127.0.0.1:55432/postgres'

let pool: pg.Pool | undefined

export function poolDeTeste(): pg.Pool {
  pool ??= abrirPool(URL_TESTE, 5)
  return pool
}

export async function bancoDeTeste(): Promise<{ db: Banco; fechar(): Promise<void> }> {
  const esquema = `t_${randomBytes(4).toString('hex')}`
  const db = bancoDoEsquema(poolDeTeste(), esquema)
  await criarEsquemaEmpresa({ query: (s) => db.exec(s) }, esquema)
  return { db, fechar: async () => { await poolDeTeste().query(`DROP SCHEMA IF EXISTS ${esquema} CASCADE`) } }
}

export async function encerrarPool(): Promise<void> {
  const p = pool
  pool = undefined
  await p?.end()
}
