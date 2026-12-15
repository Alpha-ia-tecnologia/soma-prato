/**
 * Agente de impressão (RF-56 a RF-61). Roda no computador ligado às impressoras:
 *   AGENTE_SERVIDOR=http://endereco-do-app:3000 AGENTE_TOKEN=... npm run agente
 * Busca trabalhos no servidor, envia para as impressoras e informa o estado delas a cada 15 s.
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { networkInterfaces, platform, tmpdir } from 'node:os'
import { join } from 'node:path'
import { lerHS, NOME_SITUACAO, situacaoZebra, type EstadoZebra, type Impressora, type Situacao } from '../shared/impressora.ts'

const VERSAO = '1'
const servidor = (process.env.AGENTE_SERVIDOR ?? '').replace(/\/$/, '')
const token = process.env.AGENTE_TOKEN ?? ''
if (!servidor || !token) {
  console.error('Defina AGENTE_SERVIDOR (ex.: http://192.168.0.10:3000) e AGENTE_TOKEN (criado em Ajustes, Impressoras) no .env deste computador.')
  process.exit(1)
}
const windows = platform() === 'win32'
const log = (...a: unknown[]): void => console.log(new Date().toLocaleTimeString('pt-BR'), ...a)
const dormir = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

async function api<T>(metodo: string, caminho: string, corpo?: unknown, timeout = 30_000): Promise<T> {
  const r = await fetch(servidor + caminho, {
    method: metodo, signal: AbortSignal.timeout(timeout),
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  })
  const d = (await r.json().catch(() => ({}))) as T & { erro?: string }
  if (!r.ok) throw new Error(d.erro ?? `O servidor respondeu ${r.status}.`)
  return d
}

// ---------- Rede (porta 9100) ----------

/** Envia bytes e, se pedido, espera a resposta até ver `etx` caracteres ETX (\x03). */
function tcp(endereco: string, dados: string, etx = 0, timeout = 4000): Promise<string> {
  const [host, porta] = endereco.includes(':') ? [endereco.slice(0, endereco.lastIndexOf(':')), Number(endereco.slice(endereco.lastIndexOf(':') + 1))] : [endereco, 9100]
  return new Promise((ok, falha) => {
    let resposta = ''
    const s = connect({ host, port: porta || 9100 })
    const fim = (e?: Error): void => { clearTimeout(t); s.destroy(); if (e) falha(e); else ok(resposta) }
    const t = setTimeout(() => fim(etx ? new Error('A impressora não respondeu.') : undefined), timeout)
    s.on('connect', () => s.write(dados, 'latin1', () => { if (!etx) s.end() }))
    s.on('data', (b) => { resposta += b.toString('latin1'); if ((resposta.match(/\x03/g) ?? []).length >= etx) fim() })
    s.on('close', () => fim())
    s.on('error', (e) => fim(new Error(`Sem conexão com ${endereco}: ${e.message}`)))
  })
}

const lerEstado = async (endereco: string): Promise<EstadoZebra | null> => lerHS(await tcp(endereco, '~HS', 3).catch(() => ''))

// ---------- Fila do sistema ----------

function rodar(cmd: string, args: string[], entrada?: string): Promise<string> {
  return new Promise((ok, falha) => {
    const p = spawn(cmd, args, { windowsHide: true })
    let saida = ''
    let erro = ''
    p.stdout.on('data', (b) => (saida += b))
    p.stderr.on('data', (b) => (erro += b))
    p.on('error', (e) => falha(new Error(`Não foi possível rodar ${cmd}: ${e.message}`)))
    p.on('close', (c) => (c === 0 ? ok(saida) : falha(new Error(erro.trim() || `${cmd} terminou com erro ${c}.`))))
    if (entrada !== undefined) p.stdin.end(entrada, 'latin1')
  })
}

async function enviarSistema(fila: string, zpl: string): Promise<void> {
  if (!windows) return void (await rodar('lp', ['-d', fila, '-o', 'raw'], zpl))
  // No Windows a impressora precisa estar compartilhada; "copy /b" manda os bytes sem passar pelo driver.
  const pasta = mkdtempSync(join(tmpdir(), 'etiqueta-'))
  const arq = join(pasta, 'etiqueta.zpl')
  writeFileSync(arq, zpl, 'latin1')
  try {
    await rodar('cmd', ['/c', 'copy', '/b', arq, fila.startsWith('\\\\') ? fila : `\\\\localhost\\${fila}`])
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
}

async function estadoSistema(fila: string): Promise<{ situacao: Situacao; detalhe: string | null }> {
  if (windows) return { situacao: 'enviado', detalhe: null }
  const s = await rodar('lpstat', ['-p', fila]).catch((e: Error) => `erro ${e.message}`)
  if (/desativad|disabled/i.test(s)) return { situacao: 'pausada', detalhe: 'A fila do sistema está pausada.' }
  if (/^erro/.test(s)) return { situacao: 'desconectada', detalhe: `Fila "${fila}" não encontrada neste computador.` }
  return { situacao: 'enviado', detalhe: null }
}

// ---------- Busca de impressoras (RF-56) ----------

type Descoberta = { conexao: 'rede' | 'sistema'; endereco: string; nome: string; modelo: string | null }

async function descobrir(): Promise<Descoberta[]> {
  log('Procurando impressoras...')
  const achadas: Descoberta[] = []
  // Filas do sistema
  const filas = windows
    ? await rodar('powershell', ['-NoProfile', '-Command', 'Get-Printer | ForEach-Object { $_.Name }']).catch(() => '')
    : await rodar('lpstat', ['-e']).catch(() => '')
  for (const f of filas.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)) achadas.push({ conexao: 'sistema', endereco: f, nome: f, modelo: null })
  // Rede: cada /24 das placas deste computador, porta 9100.
  const prefixos = new Set(Object.values(networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i!.address.split('.').slice(0, 3).join('.')))
  const alvos = [...prefixos].flatMap((p) => Array.from({ length: 254 }, (_, i) => `${p}.${i + 1}`))
  const aberta = (ip: string): Promise<boolean> => new Promise((ok) => {
    const s = connect({ host: ip, port: 9100 })
    const t = setTimeout(() => { s.destroy(); ok(false) }, 500)
    s.on('connect', () => { clearTimeout(t); s.destroy(); ok(true) })
    s.on('error', () => { clearTimeout(t); ok(false) })
  })
  for (let i = 0; i < alvos.length; i += 64) {
    const lote = alvos.slice(i, i + 64)
    const r = await Promise.all(lote.map(aberta))
    for (const [k, ip] of lote.entries()) {
      if (!r[k]) continue
      // ~HI: "modelo,versão,pontos por mm,memória" nas Zebra.
      const hi = await tcp(`${ip}:9100`, '~HI', 1, 1500).catch(() => '')
      const modelo = hi.match(/\x02([^,\x03]+)/)?.[1]?.trim() ?? null
      achadas.push({ conexao: 'rede', endereco: `${ip}:9100`, nome: modelo ? `Zebra ${modelo}` : `Impressora em ${ip}`, modelo })
    }
  }
  log(`Encontradas: ${achadas.length}.`)
  return achadas
}

// ---------- Estado e trabalhos ----------

let minhas: Impressora[] = []
const ocupada = new Set<string>()

async function estadoDe(imp: Impressora): Promise<{ situacao: Situacao; detalhe: string | null; estado: EstadoZebra | null }> {
  if (imp.conexao === 'sistema') return { ...(await estadoSistema(imp.endereco)), estado: null }
  const e = await lerEstado(imp.endereco)
  const s = situacaoZebra(e, imp.metodo)
  return { situacao: s, detalhe: s === 'desconectada' ? `Sem resposta em ${imp.endereco}. Confira se está ligada e na rede.` : null, estado: e }
}

async function informar(descobertas: Descoberta[] | null = null): Promise<void> {
  const impressoras: Record<string, Awaited<ReturnType<typeof estadoDe>>> = {}
  // Durante um envio, a impressora não é consultada à parte para não misturar respostas.
  for (const imp of minhas) if (!ocupada.has(imp.id)) impressoras[imp.id] = await estadoDe(imp)
  const r = await api<{ impressoras: Impressora[] }>('POST', '/api/agente/estado', { impressoras, descobertas, versao: VERSAO, sistema: `${platform()} ${process.version}` })
  // Impressora nova para este agente: informa já, sem esperar os 15 s.
  const novas = r.impressoras.some((i) => !(i.id in impressoras) && !ocupada.has(i.id))
  minhas = r.impressoras
  if (novas) await informar()
}

type Trabalho = { id: string; tipo: 'etiqueta' | 'teste' | 'calibrar'; descricao: string; copias: number; zpl: string; impressora: Impressora }

async function imprimir(t: Trabalho): Promise<void> {
  const imp = t.impressora
  const resultado = (situacao: 'enviado' | 'impresso' | 'falhou', erro: string | null = null): Promise<unknown> =>
    api('POST', `/api/agente/trabalhos/${t.id}`, { situacao, erro }).catch((e: Error) => log('Não consegui avisar o servidor:', e.message))
  log(`Imprimindo "${t.descricao}" em ${imp.nome}.`)
  ocupada.add(imp.id)
  try {
    if (imp.conexao === 'sistema') {
      await enviarSistema(imp.endereco, t.zpl)
      await resultado('enviado')
      return
    }
    // Antes: só envia com a impressora pronta (RF-61).
    const antes = situacaoZebra(await lerEstado(imp.endereco), imp.metodo)
    if (antes !== 'pronta') return void (await resultado('falhou', `${NOME_SITUACAO[antes]}. Resolva na impressora e reimprima.`))
    await tcp(imp.endereco, t.zpl, 0, 15_000)
    await resultado('enviado')
    if (t.tipo === 'calibrar') return void (await resultado('impresso'))
    // Depois: acompanha até o buffer esvaziar ou aparecer um problema.
    const limite = Date.now() + 60_000 + t.copias * 5_000
    await dormir(1500)
    while (Date.now() < limite) {
      const e = await lerEstado(imp.endereco)
      const s = situacaoZebra(e, imp.metodo)
      if (s !== 'pronta' && s !== 'pausada') return void (await resultado('falhou', `${NOME_SITUACAO[s]} durante a impressão. Confira quantas etiquetas saíram antes de reimprimir.`))
      if (e && e.pendentes === 0 && e.restantes === 0 && !e.pausada) return void (await resultado('impresso'))
      await dormir(2000)
    }
    await resultado('falhou', 'A impressora não terminou no tempo esperado. Confira se as etiquetas saíram.')
  } catch (e) {
    await resultado('falhou', (e as Error).message)
  } finally {
    ocupada.delete(imp.id)
  }
}

async function lacoTrabalhos(): Promise<void> {
  for (;;) {
    try {
      const r = await api<{ trabalho: Trabalho | null; descobrir: boolean; impressoras: Impressora[] }>('GET', '/api/agente/trabalhos', undefined, 40_000)
      const novas = r.impressoras.some((i) => !minhas.some((m) => m.id === i.id))
      minhas = r.impressoras
      if (novas) await informar().catch(() => {})
      if (r.descobrir) await informar(await descobrir())
      if (r.trabalho) await imprimir(r.trabalho)
    } catch (e) {
      log('Sem contato com o servidor:', (e as Error).message, '- tentando de novo em 5 s.')
      await dormir(5000)
    }
  }
}

async function lacoEstado(): Promise<void> {
  for (;;) {
    await informar().catch((e: Error) => log('Estado não enviado:', e.message))
    await dormir(15_000)
  }
}

log(`Agente de impressão ligado a ${servidor}.`)
void lacoEstado()
void lacoTrabalhos()
