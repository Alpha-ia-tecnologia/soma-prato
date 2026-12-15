import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import type { Server } from 'node:http'
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Hono } from 'hono'
import { abrirPool } from './pg/banco.ts'
import { criarEsquemaPlataforma } from './pg/esquema.ts'
import { criarPlataforma } from './plataforma/roteador.ts'

const raiz = fileURLToPath(new URL('..', import.meta.url))
const dev = process.argv.includes('--dev')
const porta = Number(process.env.PORTA ?? 3000)

const pastaArquivos = process.env.ARQUIVOS ?? 'dados/arquivos'
try {
  mkdirSync(pastaArquivos, { recursive: true })
  const prova = join(pastaArquivos, `.prova-${process.pid}`)
  writeFileSync(prova, '')
  unlinkSync(prova)
} catch {
  console.error(`Não consigo gravar em ${pastaArquivos} (fotos e arquivos). Confira o volume e o dono da pasta: veja a seção Hospedar no Easypanel do README.`)
  process.exit(1)
}

const url = process.env.BANCO_URL
if (!url) {
  console.error('Preencha BANCO_URL com o endereço do Postgres.')
  process.exit(1)
}
const semUrl = (texto: string): string => texto.split(url).join('***')
const pool = abrirPool(url)
pool.on('error', (e) => console.error(`Conexão ociosa do Postgres falhou: ${semUrl(e.message)}`))
try {
  await criarEsquemaPlataforma(pool)
} catch (e) {
  const texto = e instanceof Error ? (e.message || (e as { code?: string }).code || e.name) : String(e)
  console.error(`Não consegui conectar no Postgres: ${semUrl(texto)}.`)
  await pool.end().catch(() => {})
  process.exit(1)
}

const app = new Hono()
app.get('/api/saude', async (c) => {
  try {
    await pool.query('SELECT 1')
    return c.json({ ok: true })
  } catch {
    return c.json({ ok: false }, 503)
  }
})
app.route('/', criarPlataforma({ pool, arquivos: pastaArquivos, ia: {} }))

if (dev) {
  const { createServer } = await import('vite')
  const vite = await createServer({ root: raiz, server: { port: 5173, host: true, proxy: { '/api': `http://localhost:${porta}`, '/publico': `http://localhost:${porta}` } } })
  await vite.listen()
  console.log('Abra http://localhost:5173')
} else {
  const dist = `${raiz}dist`
  if (!existsSync(dist)) throw new Error('Rode "npm run build" antes de "npm start".')
  const indice = readFileSync(`${dist}/index.html`, 'utf8')
  // A página sempre é buscada de novo (o WebView do celular guardava a antiga); os arquivos em /assets têm o hash no nome e podem ficar guardados.
  const guardar = (caminho: string): string => (caminho.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache')
  app.use('/*', serveStatic({ root: relative(process.cwd(), dist) || '.', onFound: (caminho, c) => { c.header('Cache-Control', guardar(caminho)) } }))
  app.get('*', (c) => { c.header('Cache-Control', 'no-cache'); return c.html(indice) })
}

const servidor = serve({ fetch: app.fetch, port: porta, hostname: process.env.HOST ?? '0.0.0.0' }, (i) => {
  if (dev) return
  console.log(`Abra http://localhost:${i.port}`)
  // O endereço que o celular (no mesmo Wi-Fi) usa no app SomaPrato.
  const rede = Object.values(networkInterfaces()).flat().filter((n) => n && n.family === 'IPv4' && !n.internal && !/^172\.(1[6-9]|2\d|3[01])\./.test(n.address))
  for (const n of rede) console.log(`No celular, no mesmo Wi-Fi: http://${n!.address}:${i.port}`)
}) as Server

// docker stop manda SIGTERM: fecha o servidor e o pool e sai; passando de 10 s, sai à força.
let encerrando = false
function encerrar(sinal: string): void {
  if (encerrando) return
  encerrando = true
  console.log(`${sinal} recebido: encerrando.`)
  setTimeout(() => process.exit(1), 10000).unref()
  setTimeout(() => servidor.closeAllConnections(), 3000).unref()
  servidor.close()
  servidor.closeIdleConnections()
  pool.end().catch(() => {}).finally(() => process.exit(0))
}
process.on('SIGTERM', () => encerrar('SIGTERM'))
process.on('SIGINT', () => encerrar('SIGINT'))
