// Lista as fichas que entraram por planilha com peso ou preço errado (0,125 kg lido como 125 kg). Só lê: não altera nada.
//   npm run planilhas:conferir
// Usa BANCO_URL e ARQUIVOS (a mesma pasta do servidor; padrão dados/arquivos), onde estão as planilhas originais.
import { existsSync } from 'node:fs'
import { abrirPool, bancoDoEsquema } from '../server/pg/banco.ts'
import { PLATAFORMA } from '../server/pg/esquema.ts'
import { conferirPlanilhas, relatorioTexto } from '../server/plataforma/planilhas.ts'

const url = process.env.BANCO_URL
if (!url) {
  console.error('Preencha BANCO_URL com o endereço do Postgres.')
  process.exit(1)
}
const pasta = process.env.ARQUIVOS ?? 'dados/arquivos'
const servidor = (() => { try { return new URL(url).host } catch { return 'BANCO_URL' } })()
console.log(`Lendo o banco em ${servidor} e as planilhas em ${pasta}. Nada é alterado.\n`)
if (!existsSync(pasta)) console.log(`Atenção: não achei a pasta ${pasta}. Sem as planilhas originais só dá para apontar o que foge do comum. Rode este comando no servidor, onde os arquivos estão.\n`)

const pool = abrirPool(url, 2)
try {
  const rs = await conferirPlanilhas(bancoDoEsquema(pool, PLATAFORMA), (esquema) => bancoDoEsquema(pool, esquema), pasta)
  console.log(relatorioTexto(rs))
  if (rs.some((r) => r.erro)) process.exitCode = 1
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e))
  process.exitCode = 1
} finally {
  await pool.end()
}
