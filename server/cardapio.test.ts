import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { analisar, assinatura } from '../shared/analise.ts'
import { PARAMETROS_PADRAO } from '../shared/norma.ts'
import { novoCardapio, type Cardapio } from '../shared/cardapio.ts'
import type { Ingrediente, Prato } from '../shared/tipos.ts'
import { criarApp } from './app.ts'
import { bancoDeTeste, encerrarPool } from './pg/teste.ts'
import type { Criador } from './ia.ts'

const fechares: (() => Promise<void>)[] = []
after(async () => {
  for (const f of fechares) await f()
  await encerrarPool()
})

type Doc<T> = { dados: T; rev: number }
type Estado = { pratos: Doc<Prato>[]; ingredientes: Doc<Ingrediente>[]; validacoes: Record<string, { preco: number }>; vitrine: Record<string, { imagemIa: boolean }> }

const layout = { nome: 'Grade', modelo: 'cartoes' as const, colunas: 9, logo: 'grande' as const, alinhamento: 'centro' as const, fundo: 'escuro' as const, separador: 'nenhum' as const, densidade: 'normal' as const, imagens: true }
const pedidos: string[] = []
const falso: Criador = {
  cardapio: async (ctx, pedido) => {
    pedidos.push(ctx, pedido)
    const ids = [...ctx.matchAll(/id: (\S+) \| ([^|]+)/g)].map((m) => m[1]!)
    return {
      titulo: 'Marmitas da semana', subtitulo: 'TESTE', rodape: 'Peça pelo WhatsApp',
      secoes: [{ titulo: 'Pratos', pratoIds: [...ids, ids[0]!, 'inventado'] }],
      destacar: [ids[0]!, 'inventado'],
      descricoes: [{ pratoId: ids[0]!, texto: 'Salmão assado, saudável e leve' }],
      layouts: [layout],
      mostrar: { preco: true, porcao: true, kcal: true, proteinas: true, alergenicos: true, selos: true, descricao: true, imagens: true },
      resposta: 'Montei com o salmão.',
    }
  },
  ajustarCardapio: async (ctx) => {
    const id = ctx.match(/id: (\S+)/)![1]!
    return { resposta: 'Aumentei o logo.', layout: { ...layout, colunas: 0 }, destacar: [id, 'nao-esta'], tirarDestaque: [], mostrar: null, ordem: null }
  },
  descricoes: async (ctx) => ({ itens: [{ pratoId: ctx.match(/id: (\S+)/)![1]!, texto: 'Salmão assado com arroz branco, brócolis e cenoura.' }] }),
  paleta: async () => ({ cores: { fundo: 'branco', texto: '#1a1a1a', destaque: '#c0392b', apoio: '#2e7346' }, estilo: 'moderno', fonteTitulo: 'archivo', fonteTexto: 'arimo', explicacao: 'Vermelho do logo.' }),
}

async function novoApp() {
  const { db, fechar } = await bancoDeTeste()
  fechares.push(fechar)
  const app = criarApp(db, {
    leitor: null, transcrever: null, criador: falso, ilustrador: async () => new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), pastaArquivos: mkdtempSync(join(tmpdir(), 'arq-')),
  })
  const chamar = async (metodo: string, url: string, corpo?: unknown, cookie = '') => {
    const r = await app.request(url, { method: metodo, headers: { 'content-type': 'application/json', cookie }, body: corpo === undefined ? undefined : JSON.stringify(corpo) })
    return { status: r.status, cookie: (r.headers.get('set-cookie') ?? '').split(';')[0]!, dados: (await r.json().catch(() => null)) as any, r }
  }
  const bruto = (url: string) => app.request(url)
  const enviar = async (nome: string, tipo: string, bytes: Uint8Array, cookie: string) => {
    const f = new FormData()
    f.append('arquivo', new File([bytes as BlobPart], nome, { type: tipo }))
    const r = await app.request('/api/arquivos', { method: 'POST', headers: { cookie }, body: f })
    return (await r.json()) as any
  }
  const adm = (await chamar('POST', '/api/configurar', { empresa: 'Teste', nome: 'Ana RT', login: 'ana', senha: 'segredo1', rt: true, exemplos: true })).cookie
  const estado = async () => (await chamar('GET', '/api/estado', undefined, adm)).dados as Estado
  return { chamar, bruto, enviar, adm, estado }
}
const ctx = (e: Estado) => ({ ingredientes: new Map(e.ingredientes.map((d) => [d.dados.id, d.dados])), pratos: new Map(e.pratos.map((d) => [d.dados.id, d.dados])) })

test('cardápio: só pratos aprovados e com preço validado, sem alegações, publicado com link público', async () => {
  const { chamar, bruto, enviar, adm, estado } = await novoApp()
  let e = await estado()
  const s = e.pratos.find((p) => p.dados.nome.startsWith('Salmão'))!.dados
  const coxao = e.pratos.find((p) => p.dados.nome.startsWith('Cochão'))!.dados

  // Sem prato pronto, a IA nem é chamada.
  assert.equal((await chamar('POST', '/api/ia/cardapio', { tipo: 'fit', formato: 'instagram', pedido: '' }, adm)).status, 400)

  const an = analisar(s, ctx(e), PARAMETROS_PADRAO, 0.35)
  assert.equal((await chamar('POST', `/api/pratos/${s.id}/aprovar`, { assinatura: assinatura(s, an), avisosRevisados: true }, adm)).status, 200)
  const sugerido = an.custo.sugerido!
  assert.equal((await chamar('POST', `/api/pratos/${s.id}/validar-preco`, { preco: sugerido + 1 }, adm)).status, 409)
  assert.equal((await chamar('POST', `/api/pratos/${s.id}/validar-preco`, { preco: sugerido }, adm)).status, 200)
  // O cochão foi aprovado? Não: fica de fora mesmo com preço validado.
  const anC = analisar(coxao, ctx(e), PARAMETROS_PADRAO, 0.35)
  assert.equal((await chamar('POST', `/api/pratos/${coxao.id}/validar-preco`, { preco: anC.custo.sugerido! }, adm)).status, 200)

  // Pedido à IA: só o salmão vai para ela; o id inventado e o repetido caem; a descrição com alegação é barrada.
  const ia = await chamar('POST', '/api/ia/cardapio', { tipo: 'fit', formato: 'instagram', pedido: 'destaque o salmão' }, adm)
  assert.equal(ia.status, 200, JSON.stringify(ia.dados))
  assert.ok(!pedidos[0]!.includes(coxao.id), 'prato sem aprovação não vai para a IA')
  assert.ok(!/R\$|\d+,\d\d/.test(pedidos[0]!.replace(/\d+ kcal|[\d,.]+ g/g, '')), 'a IA não recebe preço')
  const p = ia.dados.proposta
  assert.deepEqual(p.secoes[0].itens.map((i: { pratoId: string }) => i.pratoId), [s.id])
  assert.equal(p.secoes[0].itens[0].destaque, true, 'o prato que o pedido manda destacar vem destacado')
  assert.equal(p.subtitulo, '', 'o nome da empresa não se repete no subtítulo')
  assert.match(p.descricoes[0].barrada, /saudável/)
  assert.equal(p.layouts.length, 2)
  assert.equal(p.layouts[0].colunas, 3)

  // Descrição e imagem do prato.
  assert.equal((await chamar('PUT', `/api/vitrine/${s.id}`, { descricao: 'Leve e rico em proteínas', descricaoIa: true, imagemId: null }, adm)).status, 400)
  const ilus = await chamar('POST', '/api/ia/ilustracao', { pratoId: s.id }, adm)
  assert.equal(ilus.status, 200)
  const v1 = await chamar('PUT', `/api/vitrine/${s.id}`, { descricao: 'Salmão assado com arroz branco e legumes.', descricaoIa: true, imagemId: ilus.dados.arquivo.id }, adm)
  assert.equal(v1.dados.imagemIa, true, 'a ilustração gerada fica marcada')
  const foto = await enviar('foto.jpg', 'image/jpeg', new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), adm)
  const v2 = await chamar('PUT', `/api/vitrine/${s.id}`, { descricao: 'Salmão assado com arroz branco e legumes.', descricaoIa: true, imagemId: foto.id }, adm)
  assert.equal(v2.dados.imagemIa, false, 'foto real não é ilustração, diga o navegador o que disser')
  await chamar('PUT', `/api/vitrine/${s.id}`, { descricao: 'Salmão assado com arroz branco e legumes.', descricaoIa: true, imagemId: ilus.dados.arquivo.id }, adm)

  // Quem só imprime vê a foto do prato, mas não os outros arquivos.
  await chamar('PUT', '/api/usuarios/beto', { nome: 'Beto', login: 'beto', senha: 'segredo1', perfis: ['operador'], unidades: [], ativo: true }, adm)
  const beto = (await chamar('POST', '/api/entrar', { login: 'beto', senha: 'segredo1' })).cookie
  assert.equal((await chamar('GET', `/api/arquivos/${ilus.dados.arquivo.id}`, undefined, beto)).status, 200)
  assert.equal((await chamar('GET', `/api/arquivos/${foto.id}`, undefined, beto)).status, 403)

  // Cardápio com o salmão e o cochão: o cochão fica pendente.
  const cardapio: Cardapio = {
    id: 'c1', nome: 'Fit', tipo: 'fit', formato: 'instagram', pedido: '', titulo: p.titulo, subtitulo: '', rodape: p.rodape, mostrar: p.mostrar,
    secoes: [{ id: 's1', titulo: 'Pratos', itens: [{ pratoId: s.id, destaque: false }, { pratoId: coxao.id, destaque: false }] }],
    layout: p.layouts[0], opcoes: p.layouts, codigo: 'abcdefgh1234', arquivado: false,
  }
  const salvo = await chamar('PUT', '/api/cardapios/c1', { dados: cardapio, rev: 0 }, adm)
  assert.equal(salvo.status, 200, JSON.stringify(salvo.dados))
  const item = salvo.dados.pronto.secoes[0].itens[0]
  assert.equal(salvo.dados.pronto.secoes[0].itens.length, 1)
  assert.equal(item.preco, sugerido)
  assert.equal(item.semGluten, true)
  assert.deepEqual(item.alergenicos, ['peixe'])
  assert.equal(item.imagem.ia, true)
  assert.ok(item.kcal > 0)
  assert.match(salvo.dados.pendentes[0].motivo, /não foi aprovada/)

  // Ajuste em linguagem natural: colunas dentro do limite e destaque só de quem está no cardápio.
  const aj = await chamar('POST', '/api/ia/cardapio/ajustar', { cardapio, pedido: 'aumente o logo e destaque o salmão' }, adm)
  assert.equal(aj.status, 200)
  assert.equal(aj.dados.layout.colunas, 1)
  assert.deepEqual(aj.dados.destacar, [s.id])

  // Publicação e link público, sem login.
  assert.equal((await chamar('GET', '/publico/cardapio/abcdefgh1234')).status, 404)
  const pub = await chamar('POST', '/api/cardapios/c1/publicar', undefined, adm)
  assert.equal(pub.dados.numero, 1)
  const publico = await chamar('GET', '/publico/cardapio/abcdefgh1234')
  assert.equal(publico.status, 200)
  assert.equal(publico.dados.pronto.secoes[0].itens[0].preco, sugerido)
  assert.equal((await bruto(`/publico/cardapio/abcdefgh1234/imagem/${ilus.dados.arquivo.id}`)).status, 200)
  assert.equal((await bruto(`/publico/cardapio/abcdefgh1234/imagem/${foto.id}`)).status, 404, 'imagem fora da versão publicada não sai')
  assert.equal((await chamar('GET', '/api/cardapios')).status, 401, 'o resto continua exigindo login')

  // Preço praticado muda: o cardápio segue com o preço validado até nova validação, e então avisa a mudança.
  e = await estado()
  const atual = e.pratos.find((x) => x.dados.id === s.id)!
  const novo = structuredClone(atual.dados)
  novo.preco.praticado = 59.9
  assert.equal((await chamar('PUT', `/api/pratos/${s.id}`, { dados: novo, rev: atual.rev }, adm)).status, 200)
  let lista = (await chamar('GET', '/api/cardapios', undefined, adm)).dados
  assert.deepEqual(lista[0].mudancas, [])
  assert.equal((await chamar('POST', `/api/pratos/${s.id}/validar-preco`, { preco: 59.9 }, adm)).status, 200)
  lista = (await chamar('GET', '/api/cardapios', undefined, adm)).dados
  assert.deepEqual(lista[0].mudancas.map((m: { campos: string[] }) => m.campos), [['preço']])
  assert.equal((await chamar('POST', '/api/cardapios/c1/publicar', undefined, adm)).dados.numero, 2)
  assert.equal((await chamar('GET', '/publico/cardapio/abcdefgh1234')).dados.pronto.secoes[0].itens[0].preco, 59.9)
})

test('paleta pelo logo e perfis', async () => {
  const { chamar, enviar, adm } = await novoApp()
  const logo = await enviar('logo.png', 'image/png', new Uint8Array([0x89, 0x50, 0x4e, 0x47]), adm)
  const r = await chamar('POST', '/api/ia/paleta', { arquivoId: logo.id }, adm)
  assert.equal(r.status, 200)
  assert.equal(r.dados.cores.fundo, '#FBF8F1', 'cor inválida da IA volta ao padrão')
  assert.equal(r.dados.cores.destaque, '#C0392B')
  const svg = await enviar('logo.svg', 'image/svg+xml', new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), adm)
  const ident = { logoId: svg.id, logoTipo: null, cores: { fundo: '#FFFFFF', texto: '#111111', destaque: '#C0392B', apoio: '#2E7346' }, fonteTitulo: 'archivo', fonteTexto: 'arimo', estilo: 'moderno' }
  const ok = await chamar('PUT', '/api/identidade', ident, adm)
  assert.equal(ok.dados.logoTipo, 'image/svg+xml')
  const arq = await chamar('GET', `/api/arquivos/${svg.id}`, undefined, adm)
  assert.match(arq.r.headers.get('content-security-policy') ?? '', /default-src 'none'/)
  assert.equal((await chamar('PUT', '/api/identidade', { ...ident, cores: { ...ident.cores, fundo: 'azul' } }, adm)).status, 400)

  await chamar('PUT', '/api/usuarios/olga', { nome: 'Olga', login: 'olga', senha: 'segredo1', perfis: ['operador'], unidades: [], ativo: true }, adm)
  const olga = (await chamar('POST', '/api/entrar', { login: 'olga', senha: 'segredo1' })).cookie
  assert.equal((await chamar('GET', '/api/cardapios', undefined, olga)).status, 403)
  assert.deepEqual((await chamar('GET', '/api/estado', undefined, olga)).dados.validacoes, {})
})

test('preço validado vai para o cardápio no ar sem levar o rascunho junto', async () => {
  const { chamar, adm, estado } = await novoApp()
  const e = await estado()
  const doc = e.pratos.find((p) => p.dados.nome.startsWith('Salmão'))!
  const s = doc.dados
  const an = analisar(s, ctx(e), PARAMETROS_PADRAO, 0.35)
  const antigo = an.custo.sugerido!
  await chamar('POST', `/api/pratos/${s.id}/aprovar`, { assinatura: assinatura(s, an), avisosRevisados: true }, adm)
  await chamar('POST', `/api/pratos/${s.id}/validar-preco`, { preco: antigo }, adm)
  const base = novoCardapio('c1', 'abcdefgh1234', 'fit', 'a4')
  const cd: Cardapio = { ...base, nome: 'Almoço', titulo: 'Título no ar', secoes: [{ id: 's1', titulo: 'Pratos', itens: [{ pratoId: s.id, destaque: false }] }] }
  assert.equal((await chamar('PUT', '/api/cardapios/c1', { dados: cd, rev: 0 }, adm)).status, 200)
  // Nunca publicado: não há nada no ar para atualizar.
  assert.deepEqual((await chamar('GET', `/api/pratos/${s.id}/precos-no-ar`, undefined, adm)).dados, [])
  assert.equal((await chamar('POST', '/api/cardapios/c1/publicar-preco', { pratoId: s.id }, adm)).status, 404)
  assert.equal((await chamar('POST', '/api/cardapios/c1/publicar', undefined, adm)).status, 200)
  assert.deepEqual((await chamar('GET', `/api/pratos/${s.id}/precos-no-ar`, undefined, adm)).dados, [], 'preço igual não pede nada')

  // Alguém começa a mexer no cardápio e não termina; o preço muda e é validado.
  assert.equal((await chamar('PUT', '/api/cardapios/c1', { dados: { ...cd, titulo: 'Rascunho pela metade' }, rev: 1 }, adm)).status, 200)
  const novo = structuredClone(s)
  novo.preco.praticado = 59.9
  assert.equal((await chamar('PUT', `/api/pratos/${s.id}`, { dados: novo, rev: doc.rev }, adm)).status, 200)
  assert.equal((await chamar('POST', `/api/pratos/${s.id}/validar-preco`, { preco: 59.9 }, adm)).status, 200)
  assert.deepEqual((await chamar('GET', `/api/pratos/${s.id}/precos-no-ar`, undefined, adm)).dados, [{ id: 'c1', nome: 'Almoço', preco: antigo }])

  const pub = await chamar('POST', '/api/cardapios/c1/publicar-preco', { pratoId: s.id }, adm)
  assert.equal(pub.status, 200, JSON.stringify(pub.dados))
  assert.equal(pub.dados.numero, 2)
  const noAr = (await chamar('GET', '/publico/cardapio/abcdefgh1234')).dados
  assert.equal(noAr.pronto.secoes[0].itens[0].preco, 59.9)
  assert.equal(noAr.pronto.titulo, 'Título no ar', 'o rascunho não foi publicado')
  assert.deepEqual((await chamar('GET', `/api/pratos/${s.id}/precos-no-ar`, undefined, adm)).dados, [])
  // Um segundo clique não cria outra versão.
  assert.equal((await chamar('POST', '/api/cardapios/c1/publicar-preco', { pratoId: s.id }, adm)).dados.numero, 2)

  await chamar('PUT', '/api/usuarios/olga', { nome: 'Olga', login: 'olga', senha: 'segredo1', perfis: ['operador'], unidades: [], ativo: true }, adm)
  const olga = (await chamar('POST', '/api/entrar', { login: 'olga', senha: 'segredo1' })).cookie
  assert.equal((await chamar('GET', `/api/pratos/${s.id}/precos-no-ar`, undefined, olga)).status, 403)
  assert.equal((await chamar('POST', '/api/cardapios/c1/publicar-preco', { pratoId: s.id }, olga)).status, 403)
})
