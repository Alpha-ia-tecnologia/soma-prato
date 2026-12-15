// Traz um restaurante do app.db antigo (SQLite) para o Postgres.
//   npm run migrar -- <app.db> <pasta-arquivos>
// Usa BANCO_URL e ARQUIVOS (pasta onde ficam os arquivos dos restaurantes; padrão dados/arquivos).
import { existsSync } from 'node:fs'
import { abrirPool } from '../server/pg/banco.ts'
import { criarEsquemaPlataforma } from '../server/pg/esquema.ts'
import { migrar } from '../server/plataforma/migrar.ts'

const [sqlite, arquivos] = process.argv.slice(2)
const url = process.env.BANCO_URL
if (!url) {
  console.error('Preencha BANCO_URL com o endereço do Postgres.')
  process.exit(1)
}
if (!sqlite || !arquivos) {
  console.error('Uso: npm run migrar -- <app.db> <pasta-arquivos>')
  process.exit(1)
}
if (!existsSync(sqlite)) {
  console.error(`Não achei o arquivo ${sqlite}.`)
  process.exit(1)
}

const pool = abrirPool(url, 2)
try {
  await criarEsquemaPlataforma(pool)
  const r = await migrar({ sqlite, arquivos, pool, destinoArquivos: process.env.ARQUIVOS ?? 'dados/arquivos' })
  const contas = await pool.query<{ login: string }>('SELECT c.login FROM plataforma.vinculos v JOIN plataforma.contas c ON c.id = v.conta_id WHERE v.empresa_id = $1 ORDER BY c.login', [r.empresaId])
  console.log(`Restaurante migrado. Apelido: ${r.apelido}. Contas: ${r.contas}.`)
  console.log('Logins novos:')
  for (const c of contas.rows) console.log(`  ${c.login}`)
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e))
  process.exitCode = 1
} finally {
  await pool.end()
}
