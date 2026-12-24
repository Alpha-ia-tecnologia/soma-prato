import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { analisar, assinatura } from '../shared/analise.ts'
import { PARAMETROS_PADRAO } from '../shared/norma.ts'
import type { Ingrediente, Prato } from '../shared/tipos.ts'
import { criarApp } from './app.ts'
import { bancoDeTeste, encerrarPool } from './pg/teste.ts'

const fechares: (() => Promise<void>)[] = []
after(async () => {
  for (const f of fechares) await f()
  await encerrarPool()
})

type Doc<T> = { dados: T; rev: number }
type Estado = { pratos: Doc<Prato>[]; ingredientes: Doc<Ingrediente>[]; aprovacoes: Record<string, { versaoId: string }> }

async function novoApp() {
  const { db, fechar } = await bancoDeTeste()
  fechares.push(fechar)
  const app = criarApp(db, { leitor: null, transcrever: null, criador: null, ilustrador: null, pastaArquivos: mkdtempSync(join(tmpdir(), 'arq-')) })
  const chamar = async (metodo: string, url: string, corpo?: unknown, cookie = '') => {
    const r = await app.request(url, { method: metodo, headers: { 'content-type': 'application/json', cookie }, body: corpo === undefined ? undefined : JSON.stringify(corpo) })
    return { status: r.status, cookie: (r.headers.get('set-cookie') ?? '').split(';')[0]!, dados: (await r.json()) as any }
  }
  const adm = (await chamar('POST', '/api/configurar', { empresa: 'Teste', nome: 'Ana RT', login: 'ana', senha: 'segredo1', rt: true, exemplos: true })).cookie
  return { chamar, adm }
}
const ctx = (e: Estado) => ({ ingredientes: new Map(e.ingredientes.map((d) => [d.dados.id, d.dados])), pratos: new Map(e.pratos.map((d) => [d.dados.id, d.dados])) })

test('exemplos: só o pudim leva lupa, com cerca de 34 g de açúcar adicionado', async () => {
  const { chamar, adm } = await novoApp()
  const e = (await chamar('GET', '/api/estado', undefined, adm)).dados as Estado
  const porNome = (n: string) => e.pratos.find((p) => p.dados.nome.startsWith(n))!.dados
  // Como se o RT já tivesse conferido os alergênicos de tudo.
  for (const i of e.ingredientes) i.dados.conferido = true
  const a = (n: string) => analisar(porNome(n), ctx(e), PARAMETROS_PADRAO, 0.35)
  const pudim = a('Pudim')
  assert.deepEqual(pudim.lupas, ['acucaresAdicionados'])
  const ac = pudim.tabela!.linhas.find((l) => l.chave === 'acucaresAdicionados')!.por100
  assert.ok(ac >= 30 && ac <= 38, `açúcar adicionado ${ac}`)
  assert.equal(pudim.advertencias.lactose, 'CONTÉM LACTOSE')
  const salmao = a('Salmão')
  assert.ok(salmao.completo, JSON.stringify([salmao.faltas, salmao.faltasPrato]))
  assert.deepEqual(salmao.lupas, [])
  assert.equal(salmao.advertencias.alergicos, 'ALÉRGICOS: CONTÉM PEIXE.')
  assert.ok(salmao.custo.total! > 15 && salmao.custo.total! < 30, String(salmao.custo.total))
  assert.deepEqual(a('Cochão').lupas, [])
})

test('perfis, conflito de edição, aprovação e impressão', async () => {
  const { chamar, adm } = await novoApp()
  const usuario = (login: string, perfis: string[]) => chamar('PUT', `/api/usuarios/${login}`, { nome: login, login, senha: 'segredo1', perfis, unidades: [], ativo: true }, adm)
  await usuario('gil', ['gestor'])
  await usuario('olga', ['operador'])
  const gil = (await chamar('POST', '/api/entrar', { login: 'gil', senha: 'segredo1' })).cookie
  const olga = (await chamar('POST', '/api/entrar', { login: 'olga', senha: 'segredo1' })).cookie
  assert.equal((await chamar('POST', '/api/entrar', { login: 'olga', senha: 'errada' })).status, 400)

  let e = (await chamar('GET', '/api/estado', undefined, adm)).dados as Estado
  const s = e.pratos.find((p) => p.dados.nome.startsWith('Salmão'))!
  const ing = e.ingredientes.find((i) => i.dados.nome.startsWith('Salmão'))!

  // O operador não vê preços.
  const doOperador = (await chamar('GET', '/api/estado', undefined, olga)).dados as Estado
  assert.equal(doOperador.ingredientes.find((i) => i.dados.id === ing.dados.id)!.dados.precos.length, 0)

  // Gestor muda preço, não composição.
  const comp = structuredClone(ing.dados)
  comp.composicao.proteinas.v = 1
  assert.equal((await chamar('PUT', `/api/ingredientes/${ing.dados.id}`, { dados: comp, rev: ing.rev }, gil)).status, 403)
  const caro = structuredClone(ing.dados)
  caro.precos[0]!.valor = 120
  const r1 = await chamar('PUT', `/api/ingredientes/${ing.dados.id}`, { dados: caro, rev: ing.rev }, gil)
  assert.equal(r1.status, 200)
  // A mesma revisão de novo: conflito, nada é sobrescrito.
  assert.equal((await chamar('PUT', `/api/ingredientes/${ing.dados.id}`, { dados: caro, rev: ing.rev }, adm)).status, 409)

  e = (await chamar('GET', '/api/estado', undefined, adm)).dados as Estado
  const an = analisar(s.dados, ctx(e), PARAMETROS_PADRAO, 0.35)
  assert.equal((await chamar('POST', `/api/pratos/${s.dados.id}/aprovar`, { assinatura: assinatura(s.dados, an), avisosRevisados: true }, gil)).status, 403)
  assert.equal((await chamar('POST', `/api/pratos/${s.dados.id}/aprovar`, { assinatura: 'velha', avisosRevisados: true }, adm)).status, 409)
  const ap = await chamar('POST', `/api/pratos/${s.dados.id}/aprovar`, { assinatura: assinatura(s.dados, an), avisosRevisados: true }, adm)
  assert.equal(ap.status, 200)

  const modelo = { id: 'm', nome: 'm', larguraMm: 60, alturaMm: 60, dpi: 203, secoes: { nome: false, tabela: true, advertencias: true, ingredientes: false, lupa: false, validade: false } }
  const padrao = { nome: s.dados.nome, pesoLiquido: '404 g', ingredientes: an.ingredientes, lote: '', fabricacao: '', validade: '' }
  const imprimir = (campos: object, cookie: string) =>
    chamar('POST', '/api/impressoes', { pratoId: s.dados.id, versaoId: ap.dados.versaoId, unidadeId: null, modelo, padrao, campos: { ...padrao, copias: 2, ...campos }, formato: 'pdf' }, cookie)
  assert.equal((await imprimir({ lote: 'L1', validade: '2026-12-20' }, olga)).status, 200)
  assert.equal((await imprimir({ nome: 'Outro nome' }, olga)).status, 403)
  assert.equal((await imprimir({}, gil)).status, 403)

  // Composição mudou depois da aprovação: impressão recusada.
  const rt = (await chamar('GET', '/api/estado', undefined, adm)).dados as Estado
  const atual = rt.ingredientes.find((i) => i.dados.id === ing.dados.id)!
  const mudado = structuredClone(atual.dados)
  mudado.composicao.sodio.v = 80
  assert.equal((await chamar('PUT', `/api/ingredientes/${ing.dados.id}`, { dados: mudado, rev: atual.rev }, adm)).status, 200)
  assert.equal((await imprimir({}, olga)).status, 409)

  const h = (await chamar('GET', `/api/historico?prato=${s.dados.id}`, undefined, adm)).dados
  assert.equal(h.impressoes.length, 1)
  assert.deepEqual(h.impressoes[0].editados, ['lote', 'validade'])
})

test('sem sessão, a API recusa; configurar só uma vez', async () => {
  const { chamar } = await novoApp()
  assert.equal((await chamar('GET', '/api/estado')).status, 401)
  assert.equal((await chamar('POST', '/api/configurar', { empresa: 'x', nome: 'x', login: 'xx', senha: 'segredo1', rt: true, exemplos: false })).status, 409)
})

test('dois salvamentos com o mesmo rev: um 200 e um 409', async () => {
  const { chamar, adm } = await novoApp()
  const e = (await chamar('GET', '/api/estado', undefined, adm)).dados as Estado
  const p = e.pratos[0]!
  const a = structuredClone(p.dados)
  a.nome = 'Versão A'
  const b = structuredClone(p.dados)
  b.nome = 'Versão B'
  const salvar = (dados: Prato) => chamar('PUT', `/api/pratos/${dados.id}`, { dados, rev: p.rev }, adm)
  const rs = await Promise.all([salvar(a), salvar(b)])
  assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409])
  const depois = (await chamar('GET', '/api/estado', undefined, adm)).dados as Estado
  const salvo = depois.pratos.find((x) => x.dados.id === p.dados.id)!
  assert.equal(salvo.rev, p.rev + 1)
  assert.equal(salvo.dados.nome, rs.find((r) => r.status === 200)!.dados.dados.nome)
})

test('login sem diferenciar maiúsculas', async () => {
  const { chamar, adm } = await novoApp()
  const novo = (login: string, id: string) => chamar('PUT', `/api/usuarios/${id}`, { nome: 'Bia', login, senha: 'segredo1', perfis: ['operador'], unidades: [], ativo: true }, adm)
  assert.equal((await novo('bia@x.com', 'u1')).status, 200)
  // Maiúsculas e espaços nas pontas entram na mesma conta.
  assert.equal((await chamar('POST', '/api/entrar', { login: ' Bia@X.com ', senha: 'segredo1' })).status, 200)
  assert.equal((await chamar('POST', '/api/entrar', { login: 'BIA@X.COM', senha: 'segredo1' })).status, 200)
  // E não dá para criar uma segunda conta só com outras maiúsculas.
  assert.equal((await novo('Bia@X.com', 'u2')).status, 409)
})

test('operador: custo e preço não saem no estado, no histórico nem na versão aprovada', async () => {
  const { chamar, adm } = await novoApp()
  await chamar('PUT', '/api/usuarios/olga', { nome: 'Olga', login: 'olga', senha: 'segredo1', perfis: ['operador'], unidades: [], ativo: true }, adm)
  const olga = (await chamar('POST', '/api/entrar', { login: 'olga', senha: 'segredo1' })).cookie
  let e = (await chamar('GET', '/api/estado', undefined, adm)).dados as Estado
  const doc = e.pratos.find((p) => p.dados.nome.startsWith('Salmão'))!
  const s = structuredClone(doc.dados)
  s.preco = { ...s.preco, praticado: 97.31, extras: [{ id: 'x1', nome: 'Embalagem', custo: 3.17 }], concorrentes: [{ id: 'k1', nome: 'Vizinho', preco: 88.13 }] }
  assert.equal((await chamar('PUT', `/api/pratos/${s.id}`, { dados: s, rev: doc.rev }, adm)).status, 200)
  e = (await chamar('GET', '/api/estado', undefined, adm)).dados as Estado
  const an = analisar(s, ctx(e), PARAMETROS_PADRAO, 0.35)
  const { versaoId } = (await chamar('POST', `/api/pratos/${s.id}/aprovar`, { assinatura: assinatura(s, an), avisosRevisados: true }, adm)).dados
  const modelo = { id: 'm', nome: 'm', larguraMm: 60, alturaMm: 60, dpi: 203, secoes: { nome: false, tabela: true, advertencias: true, ingredientes: false, lupa: false, validade: false } }
  const padrao = { nome: s.nome, pesoLiquido: '404 g', ingredientes: an.ingredientes, lote: '', fabricacao: '', validade: '' }
  const imp = await chamar('POST', '/api/impressoes', { pratoId: s.id, versaoId, unidadeId: null, modelo, padrao, campos: { ...padrao, copias: 1 }, formato: 'pdf' }, olga)
  assert.equal(imp.status, 200, JSON.stringify(imp.dados))

  const ver = async (cookie: string) => {
    const [estado, historico, versao] = [await chamar('GET', '/api/estado', undefined, cookie), await chamar('GET', '/api/historico', undefined, cookie), await chamar('GET', `/api/versoes/${versaoId}`, undefined, cookie)]
    assert.deepEqual([estado.status, historico.status, versao.status], [200, 200, 200])
    return { ultima: estado.dados.ultimasImpressoes[s.id], impressao: historico.dados.impressoes[0], versao: versao.dados.snapshot, tudo: JSON.stringify([estado.dados, historico.dados, versao.dados]) }
  }
  const o = await ver(olga)
  for (const r of [o.ultima, o.impressao]) {
    assert.equal(r.prato, s.nome, 'o registro continua chegando')
    assert.equal('custo' in r, false)
    assert.equal('preco' in r, false)
  }
  assert.equal(o.versao.prato.preco.praticado, null)
  assert.deepEqual(o.versao.ingredientes.flatMap((i: Ingrediente) => i.precos), [])
  assert.ok(o.versao.analise.tabela.linhas.length, 'a tabela aprovada continua chegando')
  // Nenhum valor em dinheiro sobra em canto nenhum: preço de venda, embalagem, concorrente, custo total e custo de cada item.
  const valores = [97.31, 3.17, 88.13, an.custo.total!, an.receita.custo!, ...an.receita.linhas.map((l) => l.custo!)]
  for (const v of valores) assert.equal(o.tudo.includes(String(v)), false, `vazou ${v}`)

  const g = await ver(adm)
  assert.equal(g.impressao.custo, an.custo.total)
  assert.equal(g.ultima.preco, 97.31)
  assert.equal(g.versao.prato.preco.praticado, 97.31)
})
