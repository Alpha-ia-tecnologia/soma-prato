import { randomBytes } from 'node:crypto'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { analisar, assinatura } from '../../shared/analise.ts'
import { novoCardapio } from '../../shared/cardapio.ts'
import { novaImpressora } from '../../shared/impressora.ts'
import { PARAMETROS_PADRAO } from '../../shared/norma.ts'
import type { Ingrediente, Prato } from '../../shared/tipos.ts'
import type { Leitor } from '../ia.ts'
import { bancoDoEsquema } from '../pg/banco.ts'
import { criarEsquemaPlataforma } from '../pg/esquema.ts'
import { criarConta } from './banco.ts'
import { encerrarPool, poolDeTeste } from '../pg/teste.ts'
import { PLANOS } from './planos.ts'
import { criarPlataforma } from './roteador.ts'

type Doc<T> = { dados: T; rev: number }
type Estado = { pratos: Doc<Prato>[]; ingredientes: Doc<Ingrediente>[] }

const ABA_ANTIGA = 'Você trocou de restaurante em outra aba. Recarregue a página.'
const SUSPENSA = 'O período de teste acabou ou a assinatura está em aberto. Você ainda pode consultar tudo.'
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9])

const esquemas: string[] = []
/** O schema de cada restaurante é global no banco: o nome ganha um sufixo para os testes não se cruzarem. */
const unico = (nome: string): string => `${nome} ${randomBytes(3).toString('hex')}`

after(async () => {
  for (const esquema of esquemas) {
    const empresas = await poolDeTeste().query(`SELECT esquema FROM ${esquema}.empresas`)
    for (const { esquema: e } of empresas.rows) await poolDeTeste().query(`DROP SCHEMA IF EXISTS ${e} CASCADE`)
    await poolDeTeste().query(`DROP SCHEMA IF EXISTS ${esquema} CASCADE`)
  }
  await encerrarPool()
})

async function montar(leitor: Leitor | null = null) {
  const arquivos = mkdtempSync(join(tmpdir(), 'plataforma-'))
  const esquema = `p_${randomBytes(4).toString('hex')}`
  esquemas.push(esquema)
  await criarEsquemaPlataforma({ query: (s) => poolDeTeste().query(s) }, esquema)
  const p = bancoDoEsquema(poolDeTeste(), esquema)
  const app = criarPlataforma({ pool: poolDeTeste(), esquema, arquivos, ia: { leitor, transcrever: null, criador: null, ilustrador: async () => jpeg } })
  const chamar = async (metodo: string, url: string, corpo?: unknown, cookie = '', extra: Record<string, string> = {}) => {
    const r = await app.request(url, { method: metodo, headers: { 'content-type': 'application/json', cookie, ...extra }, body: corpo === undefined ? undefined : JSON.stringify(corpo) })
    return { status: r.status, cookie: (r.headers.get('set-cookie') ?? '').split(';')[0]!, dados: (await r.json().catch(() => null)) as any }
  }
  const cadastrar = async (empresa: string, login: string) => {
    const r = await chamar('POST', '/api/cadastro', { empresa: unico(empresa), nome: `Admin ${empresa}`, login, senha: 'segredo1', rt: true, exemplos: true })
    assert.equal(r.status, 200, JSON.stringify(r.dados))
    return { cookie: r.cookie, id: r.dados.empresaAtual.id as string }
  }
  const estado = async (cookie: string) => (await chamar('GET', '/api/estado', undefined, cookie)).dados as Estado
  const enviar = async (cookie: string) => {
    const f = new FormData()
    f.append('arquivo', new File([jpeg as BlobPart], 'foto.jpg', { type: 'image/jpeg' }))
    const r = await app.request('/api/arquivos', { method: 'POST', headers: { cookie }, body: f })
    return (await r.json()) as { id: string }
  }
  const aprovarSalmao = async (cookie: string) => {
    const e = await estado(cookie)
    const ctx = { ingredientes: new Map(e.ingredientes.map((d) => [d.dados.id, d.dados])), pratos: new Map(e.pratos.map((d) => [d.dados.id, d.dados])) }
    const s = e.pratos.find((p) => p.dados.nome.startsWith('Salmão'))!.dados
    const an = analisar(s, ctx, PARAMETROS_PADRAO, 0.35)
    const ap = await chamar('POST', `/api/pratos/${s.id}/aprovar`, { assinatura: assinatura(s, an), avisosRevisados: true }, cookie)
    assert.equal(ap.status, 200, JSON.stringify(ap.dados))
    return { prato: s, versaoId: ap.dados.versaoId as string, preco: an.custo.sugerido! }
  }
  /** Publica um cardápio com o salmão e a ilustração dele. */
  const publicar = async (cookie: string, codigo: string) => {
    const { prato, preco } = await aprovarSalmao(cookie)
    assert.equal((await chamar('POST', `/api/pratos/${prato.id}/validar-preco`, { preco }, cookie)).status, 200)
    const ilus = await chamar('POST', '/api/ia/ilustracao', { pratoId: prato.id }, cookie)
    assert.equal(ilus.status, 200, JSON.stringify(ilus.dados))
    assert.equal((await chamar('PUT', `/api/vitrine/${prato.id}`, { descricao: 'Salmão assado com arroz branco e legumes.', descricaoIa: false, imagemId: ilus.dados.arquivo.id }, cookie)).status, 200)
    const cd = { ...novoCardapio('c1', codigo, 'fit', 'instagram'), secoes: [{ id: 's1', titulo: 'Pratos', itens: [{ pratoId: prato.id, destaque: false }] }] }
    const salvo = await chamar('PUT', '/api/cardapios/c1', { dados: cd, rev: 0 }, cookie)
    assert.equal(salvo.status, 200, JSON.stringify(salvo.dados))
    assert.equal(salvo.dados.doc.dados.codigo, codigo)
    assert.equal((await chamar('POST', '/api/cardapios/c1/publicar', undefined, cookie)).status, 200)
    return { imagemId: ilus.dados.arquivo.id as string }
  }
  return { p, esquema, arquivos, app, chamar, cadastrar, estado, enviar, aprovarSalmao, publicar }
}

/** A e B cadastrados; Rita, RT de A, também é incluída em B pelo admin de B. */
async function doisRestaurantes() {
  const m = await montar()
  const a = await m.cadastrar('Bistrô Alfa', 'ana@alfa.com')
  const b = await m.cadastrar('Cantina Beta', 'bia@beta.com')
  const novo = await m.chamar('PUT', '/api/usuarios/rita-a', { nome: 'Rita', login: 'rita@consultoria.com', senha: 'segredo1', perfis: ['rt', 'gestor'], unidades: [], ativo: true }, a.cookie)
  assert.equal(novo.status, 200, JSON.stringify(novo.dados))
  return { ...m, a, b }
}

test('isolamento: A não lê prato, versão, arquivo nem estado de B', async () => {
  const { chamar, estado, enviar, aprovarSalmao, a, b } = await doisRestaurantes()
  const { versaoId } = await aprovarSalmao(b.cookie)
  const arquivoB = await enviar(b.cookie)
  assert.equal((await chamar('GET', `/api/versoes/${versaoId}`, undefined, b.cookie)).status, 200)
  assert.equal((await chamar('GET', `/api/versoes/${versaoId}`, undefined, a.cookie)).status, 404)
  assert.equal((await chamar('GET', `/api/arquivos/${arquivoB.id}`, undefined, a.cookie)).status, 404)

  const eb = await estado(b.cookie)
  const idsB = [...eb.pratos, ...eb.ingredientes].map((d) => d.dados.id)
  assert.ok(idsB.length > 5)
  const ea = JSON.stringify(await estado(a.cookie))
  for (const id of [...idsB, versaoId, arquivoB.id, b.id]) assert.ok(!ea.includes(id), `estado de A contém ${id}`)
  assert.equal((await chamar('GET', '/api/estado')).status, 401)
})

test('aba antiga: gravar com x-empresa de A depois de trocar para B dá 409 e nada é gravado', async () => {
  const { chamar, estado, a, b } = await doisRestaurantes()
  const e = await estado(a.cookie)
  const prato = { ...structuredClone(e.pratos[0]!.dados), id: 'x', nome: 'Prato da aba antiga' }
  // Ana entra também em B, e troca para B em outra aba.
  assert.equal((await chamar('PUT', '/api/usuarios/ana-em-b', { nome: 'Ana', login: 'ana@alfa.com', perfis: ['rt', 'gestor'], unidades: [], ativo: true }, b.cookie)).status, 200)
  assert.equal((await chamar('POST', '/api/trocar-empresa', { empresaId: b.id }, a.cookie)).status, 200)
  const r = await chamar('PUT', '/api/pratos/x', { dados: prato, rev: 0 }, a.cookie, { 'x-empresa': a.id })
  assert.equal(r.status, 409)
  assert.equal(r.dados.erro, ABA_ANTIGA)
  assert.equal((await chamar('GET', '/api/estado', undefined, a.cookie, { 'x-empresa': a.id })).status, 409)
  assert.ok(!(await estado(b.cookie)).pratos.some((p) => p.dados.id === 'x'), 'B ficou sem o prato')
  assert.ok(!(await estado(a.cookie)).pratos.some((p) => p.dados.id === 'x'))
  // Com o cabeçalho certo, grava em B.
  assert.equal((await chamar('PUT', '/api/pratos/x', { dados: prato, rev: 0 }, a.cookie, { 'x-empresa': b.id })).status, 200)
})

test('imagem pública de outro restaurante dá 404', async () => {
  const { chamar, app, enviar, publicar, a, b } = await doisRestaurantes()
  const { imagemId } = await publicar(a.cookie, 'alfa00000001')
  const arquivoB = await enviar(b.cookie)
  assert.equal((await chamar('GET', '/publico/cardapio/alfa00000001')).status, 200)
  assert.equal((await app.request(`/publico/cardapio/alfa00000001/imagem/${imagemId}`)).status, 200)
  assert.equal((await app.request(`/publico/cardapio/alfa00000001/imagem/${arquivoB.id}`)).status, 404)
  assert.equal((await chamar('GET', '/publico/cardapio/naoexiste000')).status, 404)
  // B não pode tomar o código de A: o roteador troca o código do cardápio novo de B.
  const cd = novoCardapio('c9', 'alfa00000001', 'fit', 'instagram')
  const salvo = await chamar('PUT', '/api/cardapios/c9', { dados: cd, rev: 0 }, b.cookie)
  assert.equal(salvo.status, 200)
  assert.notEqual(salvo.dados.doc.dados.codigo, 'alfa00000001')
  assert.equal((await chamar('GET', '/publico/cardapio/alfa00000001')).status, 200)
})

test('RT consultora: vê as duas empresas, troca, e só ela muda a própria senha', async () => {
  const { chamar, a, b } = await doisRestaurantes()
  const incluir = await chamar('PUT', '/api/usuarios/qualquer-id', { nome: 'Outro nome', login: ' Rita@Consultoria.com ', senha: 'outrasenha', perfis: ['rt'], unidades: [], ativo: true }, b.cookie)
  assert.equal(incluir.status, 200, JSON.stringify(incluir.dados))
  const listaB = (await chamar('GET', '/api/usuarios', undefined, b.cookie)).dados as { id: string; nome: string; login: string; perfis: string[] }[]
  const rita = listaB.find((u) => u.login === 'rita@consultoria.com')!
  assert.equal(rita.id, 'rita-a', 'é a mesma conta, não uma nova')
  assert.equal(rita.nome, 'Rita', 'incluir não muda o nome')
  assert.deepEqual(rita.perfis, ['rt'])
  assert.ok(!listaB.some((u) => u.login === 'ana@alfa.com'), 'B não vê a equipe de A')

  // A senha antiga continua valendo: incluir não mudou a senha.
  const entrou = await chamar('POST', '/api/entrar', { login: 'rita@consultoria.com', senha: 'segredo1' })
  assert.equal(entrou.status, 200)
  const rc = entrou.cookie
  const ini = (await chamar('GET', '/api/inicio', undefined, rc)).dados
  assert.deepEqual(ini.empresas.map((e: { id: string }) => e.id).sort(), [a.id, b.id].sort())
  assert.equal((await chamar('POST', '/api/trocar-empresa', { empresaId: b.id }, rc)).status, 200)
  assert.equal((await chamar('GET', '/api/inicio', undefined, rc)).dados.empresaAtual.id, b.id)
  const eb = await chamar('GET', '/api/estado', undefined, rc)
  assert.equal(eb.status, 200)
  assert.deepEqual(eb.dados.usuario.perfis, ['rt'])

  const senha = await chamar('PUT', '/api/usuarios/rita-a', { nome: 'Rita', login: 'rita@consultoria.com', senha: 'tomada1', perfis: ['rt'], unidades: [], ativo: true }, b.cookie)
  assert.equal(senha.status, 403)
  assert.equal(senha.dados.erro, 'Só a própria pessoa muda o nome e a senha dessa conta.')
  assert.equal((await chamar('PUT', '/api/usuarios/rita-a', { nome: 'Rita Mudada', login: 'rita@consultoria.com', perfis: ['rt'], unidades: [], ativo: true }, b.cookie)).status, 403)
  // Os perfis em B, o admin de B muda.
  assert.equal((await chamar('PUT', '/api/usuarios/rita-a', { nome: 'Rita', login: 'rita@consultoria.com', perfis: ['rt', 'gestor'], unidades: [], ativo: true }, b.cookie)).status, 200)
  // Ela mesma muda, com a senha atual.
  assert.equal((await chamar('PUT', '/api/minha-conta', { nome: 'Rita Souza', senhaAtual: 'errada', senhaNova: 'novasenha' }, rc)).status, 400)
  const minha = await chamar('PUT', '/api/minha-conta', { nome: 'Rita Souza', senhaAtual: 'segredo1', senhaNova: 'novasenha' }, rc)
  assert.equal(minha.status, 200, JSON.stringify(minha.dados))
  assert.equal((await chamar('POST', '/api/entrar', { login: 'rita@consultoria.com', senha: 'novasenha' })).status, 200)
  // Quem não é admin de B não lista nem cria gente.
  assert.equal((await chamar('GET', '/api/usuarios', undefined, rc)).status, 403)
})

test('desligar derruba: a próxima chamada dá 401 e a troca para essa empresa dá 403', async () => {
  const { chamar, a, b } = await doisRestaurantes()
  assert.equal((await chamar('PUT', '/api/usuarios/x', { nome: 'Rita', login: 'rita@consultoria.com', perfis: ['rt'], unidades: [], ativo: true }, b.cookie)).status, 200)
  const rc = (await chamar('POST', '/api/entrar', { login: 'rita@consultoria.com', senha: 'segredo1' })).cookie
  assert.equal((await chamar('GET', '/api/inicio', undefined, rc)).dados.empresaAtual.id, a.id)
  assert.equal((await chamar('GET', '/api/estado', undefined, rc)).status, 200)

  assert.equal((await chamar('PUT', '/api/usuarios/rita-a', { nome: 'Rita', login: 'rita@consultoria.com', perfis: ['rt', 'gestor'], unidades: [], ativo: false }, a.cookie)).status, 200)
  assert.equal((await chamar('GET', '/api/estado', undefined, rc)).status, 401)
  assert.equal((await chamar('PUT', '/api/minha-conta', { nome: 'Rita', senhaAtual: 'segredo1' }, rc)).status, 401)
  assert.equal((await chamar('POST', '/api/trocar-empresa', { empresaId: a.id }, rc)).status, 403)

  // Entrando de novo, cai em B, e A continua fechada.
  const de = await chamar('POST', '/api/entrar', { login: 'rita@consultoria.com', senha: 'segredo1' })
  assert.equal(de.status, 200)
  assert.equal(de.dados.empresaAtual.id, b.id)
  assert.deepEqual(de.dados.empresas.map((e: { id: string }) => e.id), [b.id])
  const troca = await chamar('POST', '/api/trocar-empresa', { empresaId: a.id }, de.cookie)
  assert.equal(troca.status, 403)
  assert.equal(troca.dados.erro, 'Você não tem acesso a esse restaurante.')
  // A continua listando Rita, sem acesso.
  const lista = (await chamar('GET', '/api/usuarios', undefined, a.cookie)).dados as { login: string; ativo: boolean }[]
  assert.equal(lista.find((u) => u.login === 'rita@consultoria.com')!.ativo, false)
  // O admin não tira o próprio acesso.
  const ana = (await chamar('GET', '/api/inicio', undefined, a.cookie)).dados.usuario
  assert.equal((await chamar('PUT', `/api/usuarios/${ana.id}`, { nome: 'Ana', login: 'ana@alfa.com', perfis: ['rt'], unidades: [], ativo: true }, a.cookie)).status, 400)
})

test('teste vencido: lê, não grava, link público no ar e IA dá 402 sem chamar', async () => {
  let chamou = false
  const leitor = { receita: async () => { chamou = true; throw new Error('não deveria') } } as unknown as Leitor
  const m = await montar(leitor)
  const a = await m.cadastrar('Bistrô Alfa', 'ana@alfa.com')
  await m.publicar(a.cookie, 'alfa00000001')
  const e = await m.estado(a.cookie)
  const p = e.pratos[0]!

  await m.p.rodar('UPDATE empresas SET teste_ate = ? WHERE id = ?', new Date(Date.now() - 1000).toISOString(), a.id)

  assert.equal((await m.chamar('GET', '/api/estado', undefined, a.cookie)).status, 200)
  assert.equal((await m.chamar('GET', '/api/inicio', undefined, a.cookie)).dados.empresaAtual.situacao, 'suspensa')
  const put = await m.chamar('PUT', `/api/pratos/${p.dados.id}`, { dados: { ...p.dados, nome: 'Mudou' }, rev: p.rev }, a.cookie)
  assert.equal(put.status, 402)
  assert.equal(put.dados.erro, SUSPENSA)
  assert.equal((await m.estado(a.cookie)).pratos[0]!.dados.nome, p.dados.nome)
  assert.equal((await m.chamar('PUT', '/api/usuarios/novo', { nome: 'Gil', login: 'gil@alfa.com', senha: 'segredo1', perfis: ['gestor'], unidades: [], ativo: true }, a.cookie)).status, 402)
  assert.equal((await m.chamar('GET', '/publico/cardapio/alfa00000001')).status, 200)
  const ia = await m.chamar('POST', '/api/ia/receita', { pratoId: p.dados.id, arquivoIds: [], texto: 'arroz 100 g' }, a.cookie)
  assert.equal(ia.status, 402)
  assert.equal(chamou, false)
  // Sair continua funcionando.
  assert.equal((await m.chamar('POST', '/api/sair', undefined, a.cookie)).status, 200)
  assert.equal((await m.chamar('GET', '/api/estado', undefined, a.cookie)).status, 401)
})

test('agente: o token de A busca os trabalhos de A; token inventado dá 403', async () => {
  const { chamar, app, a, b } = await doisRestaurantes()
  const ag = await chamar('POST', '/api/agentes', { nome: 'Cozinha' }, a.cookie)
  assert.equal(ag.status, 200)
  assert.equal((await chamar('PUT', '/api/impressoras', [{ ...novaImpressora('i1'), agenteId: ag.dados.id }], a.cookie)).status, 200)
  assert.equal((await chamar('POST', '/api/impressoras/i1/teste', undefined, a.cookie)).status, 200)
  const r = await app.request('/api/agente/trabalhos', { headers: { authorization: `Bearer ${ag.dados.token}` } })
  assert.equal(r.status, 200)
  const d = (await r.json()) as { trabalho: { descricao: string } | null }
  assert.equal(d.trabalho?.descricao, 'Etiqueta de teste')
  assert.equal((await app.request('/api/agente/trabalhos', { headers: { authorization: 'Bearer inventado' } })).status, 403)
  assert.equal((await app.request('/api/agente/trabalhos')).status, 403)
  // Apagado o agente, o token deixa de valer no roteador.
  assert.equal((await chamar('DELETE', `/api/agentes/${ag.dados.id}`, undefined, b.cookie)).status, 404, 'B não apaga agente de A')
  assert.equal((await chamar('DELETE', `/api/agentes/${ag.dados.id}`, undefined, a.cookie)).status, 200)
  assert.equal((await app.request('/api/agente/trabalhos', { headers: { authorization: `Bearer ${ag.dados.token}` } })).status, 403)
})

test('limite de IA: com 1 chamada de claude no plano de teste, a segunda dá 429', async () => {
  const antes = PLANOS.teste!.claude
  PLANOS.teste!.claude = 1
  try {
    let n = 0
    const leitor = { receita: async () => { n++; return { nome: null, rendimento: null, itens: [], avisos: [] } } } as unknown as Leitor
    const m = await montar(leitor)
    const a = await m.cadastrar('Bistrô Alfa', 'ana@alfa.com')
    const pedido = { pratoId: 'p', arquivoIds: [], texto: 'arroz 100 g' }
    assert.equal((await m.chamar('POST', '/api/ia/receita', pedido, a.cookie)).status, 200)
    const r = await m.chamar('POST', '/api/ia/receita', pedido, a.cookie)
    assert.equal(r.status, 429)
    assert.equal(r.dados.erro, 'O limite de uso da IA do seu plano neste mês acabou.')
    assert.equal(n, 1)
    const uso = await m.p.todos('SELECT mes, grupo, chamadas FROM uso_ia WHERE empresa_id = ?', a.id)
    assert.deepEqual(uso, [{ mes: new Date().toISOString().slice(0, 7), grupo: 'claude', chamadas: 1 }])
  } finally {
    PLANOS.teste!.claude = antes
  }
})

test('entrar: login com espaços e maiúsculas e limite de tentativas pelo IP', async () => {
  const m = await montar()
  await m.cadastrar('Bistrô Alfa', 'ana@bistro.com')
  const ok = await m.chamar('POST', '/api/entrar', { login: ' Ana@Bistro.com ', senha: 'segredo1' })
  assert.equal(ok.status, 200)
  assert.equal(ok.dados.usuario.login, 'ana@bistro.com')
  const ip = { 'x-forwarded-for': '10.0.0.9, 10.0.0.1' }
  for (let i = 0; i < 10; i++) assert.equal((await m.chamar('POST', '/api/entrar', { login: 'ana@bistro.com', senha: 'errada' }, '', ip)).status, 400)
  assert.equal((await m.chamar('POST', '/api/entrar', { login: 'ana@bistro.com', senha: 'segredo1' }, '', ip)).status, 429)
  assert.equal((await m.chamar('POST', '/api/entrar', { login: 'ana@bistro.com', senha: 'segredo1' }, '', { 'x-forwarded-for': '10.0.0.10' })).status, 200)
  const dup = await m.chamar('POST', '/api/cadastro', { empresa: 'Outro', nome: 'Ana', login: 'ANA@bistro.com', senha: 'segredo1', rt: false, exemplos: false })
  assert.equal(dup.status, 409)
  assert.equal(dup.dados.erro, 'Esse login já tem conta no SomaPrato. Entre com ele e peça ao administrador para incluir você.')
  assert.deepEqual((await m.chamar('GET', '/api/inicio')).dados, { usuario: null })
})

const existeEsquema = async (nome: string): Promise<boolean> =>
  (await poolDeTeste().query('SELECT 1 FROM pg_namespace WHERE nspname = $1', [nome])).rowCount === 1

test('dois pedidos no último crédito de IA: só um passa', async () => {
  const antes = PLANOS.teste!.claude
  PLANOS.teste!.claude = 1
  try {
    let n = 0
    const leitor = { receita: async () => { n++; return { nome: null, rendimento: null, itens: [], avisos: [] } } } as unknown as Leitor
    const m = await montar(leitor)
    const a = await m.cadastrar('Bistrô Alfa', 'ana@alfa.com')
    const pedido = { pratoId: 'p', arquivoIds: [], texto: 'arroz 100 g' }
    const rs = await Promise.all([1, 2, 3, 4].map(() => m.chamar('POST', '/api/ia/receita', pedido, a.cookie)))
    assert.deepEqual(rs.map((r) => r.status).sort(), [200, 429, 429, 429])
    assert.equal(n, 1)
    assert.equal((await m.p.um<{ chamadas: number }>('SELECT chamadas FROM uso_ia WHERE empresa_id = ?', a.id))!.chamadas, 1)
  } finally {
    PLANOS.teste!.claude = antes
  }
})

test('limite 0: dá 429 sem gravar uso', async () => {
  const antes = PLANOS.teste!.claude
  PLANOS.teste!.claude = 0
  try {
    const m = await montar({ receita: async () => { throw new Error('não deveria') } } as unknown as Leitor)
    const a = await m.cadastrar('Bistrô Alfa', 'ana@alfa.com')
    assert.equal((await m.chamar('POST', '/api/ia/receita', { pratoId: 'p', arquivoIds: [], texto: 'arroz' }, a.cookie)).status, 429)
    assert.equal(await m.p.um('SELECT 1 FROM uso_ia'), undefined)
  } finally {
    PLANOS.teste!.claude = antes
  }
})

test('dois cardápios de restaurantes diferentes pedindo o mesmo código ao mesmo tempo: cada código tem um dono', async () => {
  const { chamar, p, a, b } = await doisRestaurantes()
  const rs = await Promise.all([a, b].map((x, i) => chamar('PUT', `/api/cardapios/k${i}`, { dados: novoCardapio(`k${i}`, 'mesmo0000001', 'fit', 'instagram'), rev: 0 }, x.cookie)))
  assert.deepEqual(rs.map((r) => r.status), [200, 200])
  const codigos = rs.map((r) => r.dados.doc.dados.codigo as string)
  assert.equal(new Set(codigos).size, 2)
  for (const [i, x] of [a, b].entries()) assert.equal((await p.um<{ empresa_id: string }>('SELECT empresa_id FROM codigos_publicos WHERE codigo = ?', codigos[i]!))!.empresa_id, x.id)
})

test('x-forwarded-for: vale o último endereço', async () => {
  const m = await montar()
  await m.cadastrar('Bistrô Alfa', 'ana@bistro.com')
  const tentar = (xff: string, senha = 'errada') => m.chamar('POST', '/api/entrar', { login: 'ana@bistro.com', senha }, '', { 'x-forwarded-for': xff })
  for (let i = 0; i < 10; i++) assert.equal((await tentar(`1.1.1.${i}, 10.0.0.1`)).status, 400)
  // O cliente inventa outro primeiro valor, mas o proxy acrescentou o mesmo último: continua barrado.
  assert.equal((await tentar('9.9.9.9, 10.0.0.1', 'segredo1')).status, 429)
  assert.equal((await tentar('10.0.0.1', 'segredo1')).status, 429)
  assert.equal((await tentar('1.1.1.0, 10.0.0.2', 'segredo1')).status, 200)
})

test('sexto cadastro do mesmo IP na hora: 429', async () => {
  const m = await montar()
  const ip = { 'x-forwarded-for': '7.7.7.7, 10.0.0.5' }
  const cad = (i: number, extra = ip) => m.chamar('POST', '/api/cadastro', { empresa: unico(`Casa ${i}`), nome: 'Dono', login: `dono${i}@casa.com`, senha: 'segredo1', rt: false, exemplos: false }, '', extra)
  for (let i = 1; i <= 5; i++) assert.equal((await cad(i)).status, 200)
  const r = await cad(6)
  assert.equal(r.status, 429)
  assert.equal(r.dados.erro, 'Muitos cadastros a partir deste endereço. Tente de novo mais tarde.')
  assert.ok(await m.p.um("SELECT 1 FROM tentativas WHERE chave = 'cadastro|10.0.0.5'"))
  assert.equal((await cad(7, { 'x-forwarded-for': '7.7.7.7, 10.0.0.6' })).status, 200)
})

test('cadastro que falha no meio não deixa schema para trás', async () => {
  const m = await montar()
  const sufixo = randomBytes(3).toString('hex')
  const meu = `empresa_falha_${sufixo}`
  // Um gatilho no schema da plataforma do teste faz o login falhar depois do commit do cadastro.
  await poolDeTeste().query(`CREATE FUNCTION ${m.esquema}.falhar() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha de teste'; END $$;
    CREATE TRIGGER falhar BEFORE INSERT ON ${m.esquema}.sessoes FOR EACH ROW EXECUTE FUNCTION ${m.esquema}.falhar()`)
  const pedido = { empresa: `Falha ${sufixo}`, nome: 'Dono', login: 'dono@falha.com', senha: 'segredo1', rt: false, exemplos: true }
  const r = await m.chamar('POST', '/api/cadastro', pedido)
  assert.equal(r.status, 500)
  assert.equal(await existeEsquema(meu), false)
  for (const t of ['empresas', 'contas', 'vinculos', 'sessoes']) assert.equal(await m.p.um(`SELECT 1 FROM ${t}`), undefined, t)
  // Nada ficou preso: sem o gatilho, o mesmo cadastro dá certo.
  await poolDeTeste().query(`DROP TRIGGER falhar ON ${m.esquema}.sessoes`)
  assert.equal((await m.chamar('POST', '/api/cadastro', pedido)).status, 200)
  assert.equal(await existeEsquema(meu), true)
})

test('schema de fora com o mesmo nome não é adotado nem apagado', async () => {
  const m = await montar()
  const sufixo = randomBytes(3).toString('hex')
  const alheio = `empresa_alheia_${sufixo}`
  await poolDeTeste().query(`CREATE SCHEMA ${alheio}; CREATE TABLE ${alheio}.marca (x integer); INSERT INTO ${alheio}.marca VALUES (7)`)
  try {
    const r = await m.chamar('POST', '/api/cadastro', { empresa: `Alheia ${sufixo}`, nome: 'Dono', login: 'dono@alheia.com', senha: 'segredo1', rt: false, exemplos: false })
    assert.equal(r.status, 200, JSON.stringify(r.dados))
    assert.equal(r.dados.empresaAtual.apelido, `alheia-${sufixo}-2`)
    const e = await m.p.um<{ esquema: string }>('SELECT esquema FROM empresas')
    assert.equal(e!.esquema, `${alheio}_2`)
    const tabelas = await poolDeTeste().query('SELECT table_name FROM information_schema.tables WHERE table_schema = $1', [alheio])
    assert.deepEqual(tabelas.rows.map((x) => x.table_name), ['marca'])
    assert.equal((await poolDeTeste().query(`SELECT x FROM ${alheio}.marca`)).rows[0].x, 7)
  } finally {
    await poolDeTeste().query(`DROP SCHEMA IF EXISTS ${alheio} CASCADE`)
  }
})

test('login: pedidos simultâneos com senha errada respeitam o limite', async () => {
  const m = await montar()
  await m.cadastrar('Bistrô Alfa', 'ana@bistro.com')
  const rs = await Promise.all(Array.from({ length: 15 }, () =>
    m.chamar('POST', '/api/entrar', { login: 'ana@bistro.com', senha: 'errada' }, '', { 'x-forwarded-for': '5.5.5.5' })))
  assert.equal(rs.filter((r) => r.status === 400).length, 10)
  assert.equal(rs.filter((r) => r.status === 429).length, 5)
})

test('dois cadastros com o mesmo login ao mesmo tempo: só um fica, sem schema sobrando', async () => {
  const m = await montar()
  const sufixo = randomBytes(3).toString('hex')
  const cad = (empresa: string) => m.chamar('POST', '/api/cadastro', { empresa: `${empresa} ${sufixo}`, nome: 'Dono', login: 'dono@casa.com', senha: 'segredo1', rt: false, exemplos: false })
  const rs = await Promise.all([cad('Casa Um'), cad('Casa Dois')])
  assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409])
  assert.equal((await m.p.todos('SELECT 1 FROM empresas')).length, 1)
  const quantos = await poolDeTeste().query(`SELECT count(*)::int AS n FROM pg_namespace WHERE nspname IN ('empresa_casa_um_${sufixo}', 'empresa_casa_dois_${sufixo}')`)
  assert.equal(quantos.rows[0].n, 1)
})

test('cookie de sessão: Secure só quando o proxy avisa https', async () => {
  const m = await montar()
  await m.cadastrar('Bistrô Alfa', 'ana@bistro.com')
  const entrar = async (extra: Record<string, string>) => {
    const r = await m.app.request('/api/entrar', { method: 'POST', headers: { 'content-type': 'application/json', ...extra }, body: JSON.stringify({ login: 'ana@bistro.com', senha: 'segredo1' }) })
    assert.equal(r.status, 200)
    return r.headers.get('set-cookie') ?? ''
  }
  assert.doesNotMatch(await entrar({}), /secure/i)
  assert.doesNotMatch(await entrar({ 'x-forwarded-proto': 'http' }), /secure/i)
  const https = await entrar({ 'x-forwarded-proto': 'https' })
  assert.match(https, /Secure/i)
  assert.match(https, /HttpOnly/i)
})

const APELIDO_DE_OUTRO = 'Esse login usa o apelido de outro restaurante. Use um e-mail ou só o nome.'

test('login com o apelido de outro restaurante: recusado no cadastro e na equipe; o ataque termina sem vínculo', async () => {
  const m = await montar()
  const a = await m.cadastrar('Bistrô Alfa', 'ana@alfa.com')
  const apelidoA = (await m.chamar('GET', '/api/inicio', undefined, a.cookie)).dados.empresaAtual.apelido as string
  // O atacante tenta cadastrar o restaurante dele com um login no apelido de A.
  const ataque = await m.chamar('POST', '/api/cadastro', { empresa: unico('Lanches Mau'), nome: 'Atacante', login: `joao@${apelidoA}`, senha: 'senhadele', rt: false, exemplos: false })
  assert.equal(ataque.status, 409)
  assert.equal(ataque.dados.erro, APELIDO_DE_OUTRO)
  assert.equal((await m.p.todos('SELECT 1 FROM empresas')).length, 1)
  assert.equal((await m.chamar('POST', '/api/entrar', { login: `joao@${apelidoA}`, senha: 'senhadele' })).status, 400)
  // O admin de A inclui "joao": nasce uma conta nova, com a senha dele.
  const incluir = await m.chamar('PUT', '/api/usuarios/novo-joao', { nome: 'João', login: 'joao', senha: 'senhadojoao', perfis: ['gestor'], unidades: [], ativo: true }, a.cookie)
  assert.equal(incluir.status, 200, JSON.stringify(incluir.dados))
  assert.equal(incluir.dados.contaExistente, undefined)
  assert.equal((await m.chamar('POST', '/api/entrar', { login: `joao@${apelidoA}`, senha: 'senhadele' })).status, 400)
  assert.equal((await m.chamar('POST', '/api/entrar', { login: `joao@${apelidoA}`, senha: 'senhadojoao' })).status, 200)

  // Na equipe: login novo ou troca de login com o apelido de outro restaurante.
  const b = await m.cadastrar('Cantina Beta', 'bia@beta.com')
  const apelidoB = (await m.chamar('GET', '/api/inicio', undefined, b.cookie)).dados.empresaAtual.apelido as string
  const novo = await m.chamar('PUT', '/api/usuarios/x1', { nome: 'X', login: `x@${apelidoB}`, senha: 'segredo1', perfis: ['gestor'], unidades: [], ativo: true }, a.cookie)
  assert.equal(novo.status, 409)
  assert.equal(novo.dados.erro, APELIDO_DE_OUTRO)
  const troca = await m.chamar('PUT', '/api/usuarios/novo-joao', { nome: 'João', login: `joao@${apelidoB}`, perfis: ['gestor'], unidades: [], ativo: true }, a.cookie)
  assert.equal(troca.status, 409)
  assert.equal(troca.dados.erro, APELIDO_DE_OUTRO)
  assert.ok(await m.p.um("SELECT 1 FROM contas WHERE login = ?", `joao@${apelidoA}`))
})

test('nome sem @ cuja expansão já é conta de fora do restaurante: 409 e sem vínculo', async () => {
  const m = await montar()
  const a = await m.cadastrar('Bistrô Alfa', 'ana@alfa.com')
  const apelidoA = (await m.chamar('GET', '/api/inicio', undefined, a.cookie)).dados.empresaAtual.apelido as string
  const dono = await criarConta(m.p, { login: `joao@${apelidoA}`, nome: 'Dono de fora', senha: 'segredo1' })
  const r = await m.chamar('PUT', '/api/usuarios/qualquer', { nome: 'João', login: 'joao', senha: 'segredo1', perfis: ['gestor'], unidades: [], ativo: true }, a.cookie)
  assert.equal(r.status, 409)
  assert.equal(r.dados.erro, 'Já existe alguém com esse usuário.')
  assert.equal(await m.p.um('SELECT 1 FROM vinculos WHERE conta_id = ?', dono.id), undefined)
  // Com o e-mail de verdade, vincular continua valendo.
  const email = await criarConta(m.p, { login: 'rita@consultoria.com', nome: 'Rita', senha: 'segredo1' })
  const ok = await m.chamar('PUT', '/api/usuarios/qualquer', { nome: 'Rita', login: 'rita@consultoria.com', perfis: ['rt'], unidades: [], ativo: true }, a.cookie)
  assert.equal(ok.status, 200, JSON.stringify(ok.dados))
  assert.equal(ok.dados.contaExistente, true)
  assert.ok(await m.p.um('SELECT 1 FROM vinculos WHERE conta_id = ?', email.id))
})

/** Quem cadastra o restaurante sem ser nutricionista, com os pratos de exemplo. */
async function donoSemRt() {
  const m = await montar()
  const r = await m.chamar('POST', '/api/cadastro', { empresa: unico('Cantina do Dono'), nome: 'Davi Dono', login: 'davi@cantina.com', senha: 'segredo1', rt: false, exemplos: true })
  assert.equal(r.status, 200, JSON.stringify(r.dados))
  const e = await m.estado(r.cookie)
  return { ...m, dono: r.cookie, salmao: e.pratos.find((p) => p.dados.nome.startsWith('Salmão'))! }
}

test('dono que não é RT monta a ficha, define e valida o preço', async () => {
  const { chamar, dono, salmao, estado } = await donoSemRt()
  const nova = { ...structuredClone(salmao.dados), id: 'ficha-do-dono', nome: 'Prato do dono' }
  const criada = await chamar('PUT', '/api/pratos/ficha-do-dono', { dados: nova, rev: 0 }, dono)
  assert.equal(criada.status, 200, JSON.stringify(criada.dados))

  const comPreco = structuredClone(salmao.dados)
  comPreco.preco.praticado = 89.9
  assert.equal((await chamar('PUT', `/api/pratos/${salmao.dados.id}`, { dados: comPreco, rev: salmao.rev }, dono)).status, 200)
  assert.equal((await chamar('POST', `/api/pratos/${salmao.dados.id}/validar-preco`, { preco: 89.9 }, dono)).status, 200)

  assert.equal((await chamar('POST', '/api/ingredientes/taco', { tacoId: 1 }, dono)).status, 200)
  const ing = (await estado(dono)).ingredientes[0]!
  const mudado = structuredClone(ing.dados)
  mudado.composicao.sodio = { v: 12, fonte: 'Informado por Davi Dono', estimado: false }
  assert.equal((await chamar('PUT', `/api/ingredientes/${mudado.id}`, { dados: mudado, rev: ing.rev }, dono)).status, 200)
  assert.equal((await chamar('POST', '/api/sugestoes', { nomes: ['arroz'] }, dono)).status, 200)
})

test('dono que não é RT não aprova a tabela nem ajusta valores à mão', async () => {
  const { chamar, dono, salmao, estado } = await donoSemRt()
  const e = await estado(dono)
  const ctx = { ingredientes: new Map(e.ingredientes.map((d) => [d.dados.id, d.dados])), pratos: new Map(e.pratos.map((d) => [d.dados.id, d.dados])) }
  const an = analisar(salmao.dados, ctx, PARAMETROS_PADRAO, 0.35)
  assert.equal((await chamar('POST', `/api/pratos/${salmao.dados.id}/aprovar`, { assinatura: assinatura(salmao.dados, an), avisosRevisados: true }, dono)).status, 403)

  const ajustada = structuredClone(salmao.dados)
  ajustada.ajustes = [{ chave: 'sodio', valor100: 1, calculado100: 50, justificativa: 'Porque sim', por: '', em: '' }]
  const r = await chamar('PUT', `/api/pratos/${salmao.dados.id}`, { dados: ajustada, rev: salmao.rev }, dono)
  assert.equal(r.status, 403, JSON.stringify(r.dados))
  assert.match(r.dados.erro, /RT/)
  // Nem por uma ficha nova que já nasce ajustada.
  assert.equal((await chamar('PUT', '/api/pratos/ja-ajustada', { dados: { ...ajustada, id: 'ja-ajustada' }, rev: 0 }, dono)).status, 403)
})

test('dono que não é RT imprime o que a RT aprovou, sem mudar o texto do rótulo', async () => {
  const { chamar, dono, aprovarSalmao } = await donoSemRt()
  assert.equal((await chamar('PUT', '/api/usuarios/rita', { nome: 'Rita', login: 'rita@nutri.com', senha: 'segredo1', perfis: ['rt'], unidades: [], ativo: true }, dono)).status, 200)
  const rita = (await chamar('POST', '/api/entrar', { login: 'rita@nutri.com', senha: 'segredo1' })).cookie
  const { prato, versaoId } = await aprovarSalmao(rita)
  const modelo = { id: 'm', nome: 'm', larguraMm: 60, alturaMm: 60, dpi: 203, secoes: { nome: false, tabela: true, advertencias: true, ingredientes: false, lupa: false, validade: false } }
  const padrao = { nome: prato.nome, pesoLiquido: '404 g', ingredientes: 'x', lote: '', fabricacao: '', validade: '' }
  const imprimir = (campos: object) => chamar('POST', '/api/impressoes', { pratoId: prato.id, versaoId, unidadeId: null, modelo, padrao, campos: { ...padrao, copias: 1, ...campos }, formato: 'pdf' }, dono)
  assert.equal((await imprimir({ lote: 'L1' })).status, 200)
  assert.equal((await imprimir({ nome: 'Outro nome' })).status, 403)
})
