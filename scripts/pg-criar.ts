// Cria as tabelas do SomaPrato no Postgres. Pode rodar de novo: o que já existe fica como está.
//   npm run pg:criar                      cria o schema "plataforma"
//   npm run pg:criar -- --empresa <apelido>  cria também o schema de um restaurante
// O endereço do banco vem de BANCO_URL (ou URL-DB) no .env. Nunca é impresso.
import pg from 'pg'
import { criarEsquemaEmpresa, criarEsquemaPlataforma, esquemaDaEmpresa, PLATAFORMA } from '../server/pg/esquema.ts'

const url = process.env.BANCO_URL ?? process.env['URL-DB']
if (!url) throw new Error('Preencha BANCO_URL no .env com o endereço do Postgres.')

const i = process.argv.indexOf('--empresa')
const apelido = i > 0 ? process.argv[i + 1] : undefined

const c = new pg.Client({ connectionString: url, connectionTimeoutMillis: 10000 })
await c.connect()
try {
  await c.query('BEGIN')
  await criarEsquemaPlataforma(c)
  if (apelido) await criarEsquemaEmpresa(c, esquemaDaEmpresa(apelido))
  await c.query('COMMIT')

  // Confere o modelo de restaurante sem deixar nada para trás.
  await c.query('BEGIN')
  await criarEsquemaEmpresa(c, 'conferencia_modelo')
  await c.query('ROLLBACK')

  const { rows } = await c.query<{ s: string; n: string }>(
    `SELECT table_schema AS s, count(*)::text AS n FROM information_schema.tables
     WHERE table_schema = $1 OR table_schema LIKE 'empresa\\_%' GROUP BY 1 ORDER BY 1`, [PLATAFORMA])
  for (const r of rows) console.log(`${r.s}: ${r.n} tabelas`)
  console.log('Modelo de restaurante conferido (criado e desfeito).')
} catch (e) {
  await c.query('ROLLBACK').catch(() => {})
  throw e
} finally {
  await c.end()
}
