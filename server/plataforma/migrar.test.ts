import { randomBytes } from 'node:crypto'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { analisar, assinatura } from '../../shared/analise.ts'
import { novoCardapio } from '../../shared/cardapio.ts'
import { PARAMETROS_PADRAO } from '../../shared/norma.ts'
import type { Ingrediente, Prato } from '../../shared/tipos.ts'
import { hashSenha } from '../auth.ts'
import { bancoDoEsquema } from '../pg/banco.ts'
import { criarEsquemaPlataforma } from '../pg/esquema.ts'
import { encerrarPool, poolDeTeste } from '../pg/teste.ts'
import { criarConta } from './banco.ts'
import { migrar } from './migrar.ts'
import { criarPlataforma } from './roteador.ts'

type Doc<T> = { dados: T; rev: number }
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9])
const esquemas: string[] = []

after(async () => {
  for (const esquema of esquemas) {
    const empresas = await poolDeTeste().query(`SELECT esquema FROM ${esquema}.empresas`)
    for (const { esquema: e } of empresas.rows) await poolDeTeste().query(`DROP SCHEMA IF EXISTS ${e} CASCADE`)
    await poolDeTeste().query(`DROP SCHEMA IF EXISTS ${esquema} CASCADE`)
  }
  await encerrarPool()
})

// As tabelas do app.db antigo (server/db.ts do tempo do SQLite).
const DDL_ANTIGO = `
  CREATE TABLE usuarios (id TEXT PRIMARY KEY, nome TEXT NOT NULL, login TEXT NOT NULL UNIQUE COLLATE NOCASE, senha TEXT NOT NULL, perfis TEXT NOT NULL, unidades TEXT NOT NULL, ativo INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE sessoes (token TEXT PRIMARY KEY, usuario_id TEXT NOT NULL REFERENCES usuarios(id), expira INTEGER NOT NULL);
  CREATE TABLE docs (tipo TEXT NOT NULL, id TEXT NOT NULL, dados TEXT NOT NULL, rev INTEGER NOT NULL, atualizado TEXT NOT NULL, por TEXT NOT NULL, PRIMARY KEY (tipo, id));
  CREATE TABLE config (chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
  CREATE TABLE versoes (id TEXT PRIMARY KEY, prato_id TEXT NOT NULL, numero INTEGER NOT NULL, assinatura TEXT NOT NULL, snapshot TEXT NOT NULL, aprovado_por TEXT NOT NULL, aprovado_em TEXT NOT NULL, UNIQUE (prato_id, numero));
  CREATE TABLE impressoes (id TEXT PRIMARY KEY, em TEXT NOT NULL, usuario TEXT NOT NULL, unidade_id TEXT, prato_id TEXT NOT NULL, versao_id TEXT NOT NULL, registro TEXT NOT NULL, copias INTEGER NOT NULL, situacao TEXT NOT NULL);
  CREATE TABLE auditoria (id INTEGER PRIMARY KEY AUTOINCREMENT, em TEXT NOT NULL, usuario TEXT NOT NULL, acao TEXT NOT NULL, alvo TEXT NOT NULL, detalhe TEXT NOT NULL);
  CREATE TABLE arquivos (id TEXT PRIMARY KEY, em TEXT NOT NULL, usuario TEXT NOT NULL, nome TEXT NOT NULL, tipo TEXT NOT NULL, tamanho INTEGER NOT NULL);
  CREATE TABLE ia_registros (id TEXT PRIMARY KEY, em TEXT NOT NULL, usuario TEXT NOT NULL, tipo TEXT NOT NULL, alvo TEXT NOT NULL, arquivos TEXT NOT NULL, pedido TEXT NOT NULL, resposta TEXT NOT NULL, situacao TEXT NOT NULL, confirmado_por TEXT, confirmado_em TEXT, aplicado TEXT);
  CREATE TABLE agentes (id TEXT PRIMARY KEY, nome TEXT NOT NULL, token TEXT NOT NULL UNIQUE, criado TEXT NOT NULL, visto_em TEXT, info TEXT NOT NULL DEFAULT '{}');
  CREATE TABLE trabalhos (id TEXT PRIMARY KEY, criado TEXT NOT NULL, usuario TEXT NOT NULL, impressora_id TEXT NOT NULL, impressao_id TEXT, tipo TEXT NOT NULL, descricao TEXT NOT NULL, zpl TEXT NOT NULL, copias INTEGER NOT NULL, situacao TEXT NOT NULL, erro TEXT, atualizado TEXT NOT NULL);
  CREATE TABLE precos_validados (prato_id TEXT PRIMARY KEY, preco REAL NOT NULL, custo REAL, cmv REAL, validado_por TEXT NOT NULL, validado_em TEXT NOT NULL);
  CREATE TABLE vitrine (prato_id TEXT PRIMARY KEY, descricao TEXT NOT NULL, descricao_ia INTEGER NOT NULL, imagem_id TEXT, imagem_ia INTEGER NOT NULL, atualizado TEXT NOT NULL, por TEXT NOT NULL);
  CREATE TABLE cardapio_versoes (id TEXT PRIMARY KEY, cardapio_id TEXT NOT NULL, numero INTEGER NOT NULL, snapshot TEXT NOT NULL, publicado_por TEXT NOT NULL, publicado_em TEXT NOT NULL, UNIQUE (cardapio_id, numero));
`
const ORDEM: Record<string, string> = { docs: 'ordem', auditoria: 'id' }
const TABELAS = ['docs', 'config', 'versoes', 'impressoes', 'auditoria', 'arquivos', 'ia_registros', 'agentes', 'trabalhos', 'precos_validados', 'vitrine', 'cardapio_versoes']

async function plataforma() {
  const arquivos = mkdtempSync(join(tmpdir(), 'migrar-'))
  const esquema = `p_${randomBytes(4).toString('hex')}`
  esquemas.push(esquema)
  await criarEsquemaPlataforma({ query: (s) => poolDeTeste().query(s) }, esquema)
  const app = criarPlataforma({ pool: poolDeTeste(), esquema, arquivos, ia: { leitor: null, transcrever: null, criador: null, ilustrador: null } })
  const chamar = async (metodo: string, url: string, corpo?: unknown, cookie = '') => {
    const r = await app.request(url, { method: metodo, headers: { 'content-type': 'application/json', cookie }, body: corpo === undefined ? undefined : JSON.stringify(corpo) })
    return { status: r.status, cookie: (r.headers.get('set-cookie') ?? '').split(';')[0]!, dados: (await r.json().catch(() => null)) as any }
  }
  return { arquivos, esquema, app, chamar, banco: bancoDoEsquema(poolDeTeste(), esquema) }
}

/** Cria um restaurante com prato aprovado, arquivo, cardápio publicado e agente, e o despeja num app.db no formato antigo. */
async function montarAntigo(nome: string) {
  const o = await plataforma()
  const cad = await o.chamar('POST', '/api/cadastro', { empresa: nome, nome: 'Ana', login: 'ana@origem.com', senha: 'segredo1', rt: true, exemplos: true })
  assert.equal(cad.status, 200, JSON.stringify(cad.dados))
  const cookie = cad.cookie
  const empresaId = cad.dados.empresaAtual.id as string
  const estado = async () => (await o.chamar('GET', '/api/estado', undefined, cookie)).dados as { pratos: Doc<Prato>[]; ingredientes: Doc<Ingrediente>[]; aprovacoes: unknown; validacoes: unknown }
  const e = await estado()
  const ctx = { ingredientes: new Map(e.ingredientes.map((d) => [d.dados.id, d.dados])), pratos: new Map(e.pratos.map((d) => [d.dados.id, d.dados])) }
  const prato = e.pratos.find((p) => p.dados.nome.startsWith('Salmão'))!.dados
  const an = analisar(prato, ctx, PARAMETROS_PADRAO, 0.35)
  assert.equal((await o.chamar('POST', `/api/pratos/${prato.id}/aprovar`, { assinatura: assinatura(prato, an), avisosRevisados: true }, cookie)).status, 200)
  assert.equal((await o.chamar('POST', `/api/pratos/${prato.id}/validar-preco`, { preco: an.custo.sugerido! }, cookie)).status, 200)
  const f = new FormData()
  f.append('arquivo', new File([jpeg as BlobPart], 'foto.jpg', { type: 'image/jpeg' }))
  const arq = (await (await o.app.request('/api/arquivos', { method: 'POST', headers: { cookie }, body: f })).json()) as { id: string }
  assert.equal((await o.chamar('PUT', `/api/vitrine/${prato.id}`, { descricao: 'Salmão assado com arroz.', descricaoIa: false, imagemId: arq.id }, cookie)).status, 200)
  const codigo = `m${randomBytes(5).toString('hex')}x`
  const cd = { ...novoCardapio('c1', codigo, 'fit', 'instagram'), secoes: [{ id: 's1', titulo: 'Pratos', itens: [{ pratoId: prato.id, destaque: false }] }] }
  assert.equal((await o.chamar('PUT', '/api/cardapios/c1', { dados: cd, rev: 0 }, cookie)).status, 200)
  assert.equal((await o.chamar('POST', '/api/cardapios/c1/publicar', undefined, cookie)).status, 200)
  const ag = await o.chamar('POST', '/api/agentes', { nome: 'Cozinha' }, cookie)
  assert.equal(ag.status, 200)

  const { esquema: esquemaEmpresa } = (await o.banco.um<{ esquema: string }>('SELECT esquema FROM empresas WHERE id = ?', empresaId))!
  const dir = mkdtempSync(join(tmpdir(), 'antigo-'))
  const sqlite = join(dir, 'app.db')
  const lite = new DatabaseSync(sqlite)
  lite.exec(DDL_ANTIGO)
  const novoUsuario = lite.prepare('INSERT INTO usuarios (id, nome, login, senha, perfis, unidades, ativo) VALUES (?, ?, ?, ?, ?, ?, ?)')
  novoUsuario.run('u-ana', 'Ana', 'ana', hashSenha('segredo1'), '["admin","rt","gestor"]', '[]', 1)
  novoUsuario.run('u-bia', 'Bia', 'Bia@Origem.com', hashSenha('outra123'), '["operador"]', '["central"]', 0)
  lite.prepare('INSERT INTO sessoes (token, usuario_id, expira) VALUES (?, ?, ?)').run('tok', 'u-ana', Date.now() + 1e6)
  for (const t of TABELAS) {
    const { rows } = await poolDeTeste().query(`SELECT * FROM ${esquemaEmpresa}.${t} ${ORDEM[t] ? `ORDER BY ${ORDEM[t]}` : ''}`)
    for (const r of rows) {
      const { ordem: _ordem, ...linha } = r
      const cols = Object.keys(linha)
      lite.prepare(`INSERT INTO ${t} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...Object.values(linha) as any[])
    }
  }
  lite.close()
  const pastaArquivos = join(dir, 'arquivos')
  mkdirSync(pastaArquivos)
  for (const f of readdirSync(join(o.arquivos, empresaId))) writeFileSync(join(pastaArquivos, f), readFileSync(join(o.arquivos, empresaId, f)))
  return { sqlite, pastaArquivos, codigo, agente: ag.dados.token as string, arquivoId: arq.id, pratoId: prato.id, estado: await estado(), esquemaEmpresa, nomeEmpresa: nome }
}

test('migra sem perder nada', async () => {
  const antigo = await montarAntigo(`Origem ${randomBytes(3).toString('hex')}`)
  const destino = await plataforma()
  const r = await migrar({ sqlite: antigo.sqlite, arquivos: antigo.pastaArquivos, pool: poolDeTeste(), esquemaPlataforma: destino.esquema, destinoArquivos: destino.arquivos })
  assert.equal(r.contas, 2)

  const entrou = await destino.chamar('POST', '/api/entrar', { login: ` Ana@${r.apelido} `, senha: 'segredo1' })
  assert.equal(entrou.status, 200, JSON.stringify(entrou.dados))
  assert.equal(entrou.dados.empresaAtual.id, r.empresaId)
  assert.equal(entrou.dados.empresaAtual.situacao, 'ativa')
  assert.equal(entrou.dados.empresaAtual.plano, 'interno')
  assert.equal(entrou.dados.empresaAtual.nome, antigo.nomeEmpresa)
  assert.equal(entrou.dados.usuario.id, 'u-ana')

  const novo = (await destino.chamar('GET', '/api/estado', undefined, entrou.cookie)).dados
  assert.ok(novo.pratos.length > 2)
  assert.deepEqual(novo.pratos.map((p: Doc<Prato>) => [p.dados.id, p.rev]), antigo.estado.pratos.map((p) => [p.dados.id, p.rev]))
  assert.deepEqual(novo.pratos.map((p: Doc<Prato>) => p.dados), antigo.estado.pratos.map((p) => p.dados))
  assert.ok(novo.aprovacoes[antigo.pratoId])
  assert.deepEqual(novo.aprovacoes, antigo.estado.aprovacoes)
  assert.deepEqual(novo.validacoes, antigo.estado.validacoes)
  assert.deepEqual(novo.ingredientes, antigo.estado.ingredientes)

  assert.equal((await destino.app.request(`/publico/cardapio/${antigo.codigo}`)).status, 200)
  assert.equal((await destino.app.request('/api/agente/trabalhos', { headers: { authorization: `Bearer ${antigo.agente}` } })).status, 200)
  assert.equal((await destino.app.request(`/api/arquivos/${antigo.arquivoId}`, { headers: { cookie: entrou.cookie } })).status, 200)
  assert.ok(readdirSync(join(destino.arquivos, r.empresaId)).length > 0)

  // A segunda conta mantém o login (com @), o hash e o vínculo inativo.
  assert.equal((await destino.chamar('POST', '/api/entrar', { login: 'bia@origem.com', senha: 'outra123' })).status, 400)
  const conta = await destino.banco.um<{ id: string; login: string }>('SELECT id, login FROM contas WHERE id = ?', 'u-bia')
  assert.equal(conta?.login, 'bia@origem.com')

  // Auditoria vem sem o id antigo, na mesma ordem.
  const { rows: auditoria } = await poolDeTeste().query(`SELECT acao FROM ${(await destino.banco.um<{ esquema: string }>('SELECT esquema FROM empresas WHERE id = ?', r.empresaId))!.esquema}.auditoria ORDER BY id`)
  const { rows: auditoriaAntiga } = await poolDeTeste().query(`SELECT acao FROM ${antigo.esquemaEmpresa}.auditoria ORDER BY id`)
  assert.deepEqual(auditoria, auditoriaAntiga)

  // Os hashes só vivem em plataforma.contas: a tabela usuarios do restaurante não os recebe.
  const { rows: copiados } = await poolDeTeste().query(`SELECT id, senha FROM ${(await destino.banco.um<{ esquema: string }>('SELECT esquema FROM empresas WHERE id = ?', r.empresaId))!.esquema}.usuarios`)
  assert.deepEqual(copiados.map((u) => u.id).sort(), ['u-ana', 'u-bia'])
  assert.ok(copiados.every((u) => u.senha === ''))
})

async function semNada(destino: Awaited<ReturnType<typeof plataforma>>, pasta: string) {
  assert.equal((await destino.banco.todos('SELECT id FROM empresas')).length, 0)
  assert.equal((await destino.banco.todos('SELECT id FROM contas')).length, 0)
  assert.deepEqual(readdirSync(pasta), [])
}

test('pasta de origem ausente com arquivos cadastrados: falha com mensagem clara e não grava nada', async () => {
  const antigo = await montarAntigo(`Sem pasta ${randomBytes(3).toString('hex')}`)
  const destino = await plataforma()
  const pasta = mkdtempSync(join(tmpdir(), 'destino-'))
  await assert.rejects(
    migrar({ sqlite: antigo.sqlite, arquivos: join(tmpdir(), `nao-existe-${randomBytes(4).toString('hex')}`), pool: poolDeTeste(), esquemaPlataforma: destino.esquema, destinoArquivos: pasta }),
    /pasta de arquivos.*não existe/i)
  await semNada(destino, pasta)
})

test('arquivo da tabela que não está na pasta: desfaz tudo e lista os ids', async () => {
  const antigo = await montarAntigo(`Falta arquivo ${randomBytes(3).toString('hex')}`)
  const destino = await plataforma()
  const pasta = mkdtempSync(join(tmpdir(), 'destino-'))
  rmSync(join(antigo.pastaArquivos, antigo.arquivoId))
  await assert.rejects(
    migrar({ sqlite: antigo.sqlite, arquivos: antigo.pastaArquivos, pool: poolDeTeste(), esquemaPlataforma: destino.esquema, destinoArquivos: pasta }),
    new RegExp(`Nada foi migrado.*${antigo.arquivoId}`))
  await semNada(destino, pasta)
})

test('login repetido: para sem gravar', async () => {
  const antigo = await montarAntigo(`Repetido ${randomBytes(3).toString('hex')}`)
  const destino = await plataforma()
  await criarConta(destino.banco, { login: 'bia@origem.com', nome: 'Outra Bia', senha: 'qualquer1' })
  const pasta = mkdtempSync(join(tmpdir(), 'destino-'))
  await assert.rejects(
    migrar({ sqlite: antigo.sqlite, arquivos: antigo.pastaArquivos, pool: poolDeTeste(), esquemaPlataforma: destino.esquema, destinoArquivos: pasta }),
    /bia@origem\.com/)
  assert.equal((await destino.banco.todos('SELECT id FROM empresas')).length, 0)
  assert.equal((await destino.banco.todos('SELECT id FROM contas')).length, 1)
  assert.equal((await destino.banco.todos('SELECT 1 FROM codigos_publicos')).length, 0)
  const slug = antigo.nomeEmpresa.toLowerCase().replace(/ /g, '_')
  const { rows } = await poolDeTeste().query('SELECT nspname FROM pg_namespace WHERE nspname = $1', [`empresa_${slug}_2`])
  assert.equal(rows.length, 0, 'nenhum schema novo ficou')
  assert.deepEqual(readdirSync(pasta), [])
})

test('pasta de destino igual à de origem: copia os arquivos para a subpasta da empresa', async () => {
  const antigo = await montarAntigo(`Mesma pasta ${randomBytes(3).toString('hex')}`)
  const destino = await plataforma()
  const antes = readdirSync(antigo.pastaArquivos)
  assert.ok(antes.length > 0)
  const r = await migrar({ sqlite: antigo.sqlite, arquivos: antigo.pastaArquivos, pool: poolDeTeste(), esquemaPlataforma: destino.esquema, destinoArquivos: antigo.pastaArquivos })
  assert.deepEqual(readdirSync(join(antigo.pastaArquivos, r.empresaId)).sort(), antes.sort())
  assert.deepEqual(readdirSync(antigo.pastaArquivos).sort(), [...antes, r.empresaId].sort())
})
