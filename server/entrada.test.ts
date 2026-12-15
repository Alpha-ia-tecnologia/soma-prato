import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { analisar, assinatura } from '../shared/analise.ts'
import { novaImpressora } from '../shared/impressora.ts'
import { PARAMETROS_PADRAO } from '../shared/norma.ts'
import type { Ingrediente, Prato } from '../shared/tipos.ts'
import { criarApp, type Opcoes } from './app.ts'
import { pegar } from './impressao.ts'
import { bancoDeTeste, encerrarPool } from './pg/teste.ts'
import type { Leitor } from './ia.ts'

const fechares: (() => Promise<void>)[] = []
after(async () => {
  for (const f of fechares) await f()
  await encerrarPool()
})

type Doc<T> = { dados: T; rev: number }
type Estado = { pratos: Doc<Prato>[]; ingredientes: Doc<Ingrediente>[]; recursos: { ia: boolean; transcricao: boolean }; estadoImpressoras: Record<string, { situacao: string }> }

const falso: Leitor = {
  receita: async () => ({
    nome: 'Arroz da casa', rendimento: { qtd: 2, unidade: 'kg' }, avisos: [],
    itens: [
      { texto: '1 kg de arroz', nome: 'arroz', nomeBusca: 'Arroz, tipo 1, cru', qtd: 1, unidade: 'kg', estado: 'cru', preco: null, confianca: 0.95 },
      { texto: '2 xíc. de leite', nome: 'leite', nomeBusca: 'Leite, de vaca, integral', qtd: 2, unidade: 'xícara', estado: null, preco: null, confianca: 0.5 },
      { texto: '1 concha de caldo', nome: 'caldo', nomeBusca: 'Caldo de carne', qtd: 1, unidade: 'concha', estado: null, preco: null, confianca: 1.7 },
    ],
  }),
  rotulo: async () => ({
    produto: 'Granola', marca: 'X', porcaoQtd: 40, porcaoUnidade: 'g', confianca: 0.9, avisos: [], ingredientes: 'aveia, mel', gluten: 'contem', lactose: null,
    alergenicos: [{ id: 'aveia', tipo: 'contem' }],
    porPorcao: { energia: 180, carboidratos: 28, acucaresTotais: 8, acucaresAdicionados: 6, proteinas: 4, gordurasTotais: 6, gordurasSaturadas: 1, gordurasTrans: 0, fibras: 3, sodio: 20, lactose: null },
    por100: { energia: null, carboidratos: null, acucaresTotais: null, acucaresAdicionados: null, proteinas: null, gordurasTotais: null, gordurasSaturadas: null, gordurasTrans: null, fibras: null, sodio: null, lactose: null },
  }),
  conversa: async () => ({
    resposta: 'Coloquei 200 g de queijo e tirei um item.',
    acoes: [
      { tipo: 'adicionar', itemId: null, nome: 'queijo', nomeBusca: 'Queijo, minas, frescal', qtd: 200, unidade: 'g', estado: null, liquido: null, semContaminacao: null },
      { tipo: 'retirar', itemId: 'nao-existe', nome: null, nomeBusca: null, qtd: null, unidade: null, estado: null, liquido: null, semContaminacao: null },
    ],
  }),
}

async function novoApp(opcoes: Opcoes = {}) {
  const { db, fechar } = await bancoDeTeste()
  fechares.push(fechar)
  const app = criarApp(db, { leitor: falso, transcrever: async () => 'meio quilo de arroz', criador: null, ilustrador: null, pastaArquivos: mkdtempSync(join(tmpdir(), 'arq-')), ...opcoes })
  const chamar = async (metodo: string, url: string, corpo?: unknown, cookie = '', extra: Record<string, string> = {}) => {
    const r = await app.request(url, { method: metodo, headers: { 'content-type': 'application/json', cookie, ...extra }, body: corpo === undefined ? undefined : JSON.stringify(corpo) })
    return { status: r.status, cookie: (r.headers.get('set-cookie') ?? '').split(';')[0]!, dados: (await r.json()) as any }
  }
  const enviar = async (nome: string, tipo: string, bytes: Uint8Array, cookie: string) => {
    const f = new FormData()
    f.append('arquivo', new File([bytes as BlobPart], nome, { type: tipo }))
    const r = await app.request('/api/arquivos', { method: 'POST', headers: { cookie }, body: f })
    return { status: r.status, dados: (await r.json()) as any }
  }
  const adm = (await chamar('POST', '/api/configurar', { empresa: 'Teste', nome: 'Ana RT', login: 'ana', senha: 'segredo1', rt: true, exemplos: true })).cookie
  const estado = async () => (await chamar('GET', '/api/estado', undefined, adm)).dados as Estado
  return { chamar, enviar, adm, estado, db }
}

test('receita por foto: converte medidas, sugere ingredientes e registra a leitura', async () => {
  const { chamar, enviar, adm, estado } = await novoApp()
  const e = await estado()
  assert.deepEqual(e.recursos, { ia: true, transcricao: true, criador: false, ilustracao: false })
  const prato = e.pratos[0]!.dados
  assert.equal((await enviar('virus.exe', 'application/x-msdownload', new Uint8Array([1]), adm)).status, 400)
  const foto = await enviar('ficha.jpg', 'image/jpeg', new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), adm)
  assert.equal(foto.status, 200)

  const r = await chamar('POST', '/api/ia/receita', { pratoId: prato.id, arquivoIds: [foto.dados.id] }, adm)
  assert.equal(r.status, 200, JSON.stringify(r.dados))
  const [arroz, leite, caldo] = r.dados.leitura.itens
  assert.equal(arroz.sugestoes[0].tipo, 'ingrediente')
  assert.match(arroz.sugestoes[0].nome, /^Arroz/)
  assert.deepEqual(leite.conversao, { qtd: 400, unidade: 'ml', medida: '2 xícaras de chá', estimada: false })
  assert.equal(caldo.conversao.estimada, true)
  assert.equal(caldo.confianca, 1, 'confiança fora de 0 a 1 é limitada')

  const id = r.dados.registroId
  assert.equal((await chamar('POST', `/api/ia/registros/${id}`, { situacao: 'confirmado', aplicado: { itens: 2 } }, adm)).status, 200)
  const reg = (await chamar('GET', `/api/ia/registros/${id}`, undefined, adm)).dados
  assert.equal(reg.situacao, 'confirmado')
  assert.equal(reg.confirmado_por, 'Ana RT')
  assert.equal(reg.resposta.itens.length, 3)
  const h = (await chamar('GET', `/api/historico?prato=${prato.id}`, undefined, adm)).dados
  assert.equal(h.ia.length, 1)
})

test('áudio é transcrito antes de ir para a IA; rótulo vira valores por 100 g; conversa não inventa item', async () => {
  const { chamar, enviar, adm, estado } = await novoApp()
  const e = await estado()
  const prato = e.pratos[0]!.dados
  const audio = await enviar('fala.webm', 'audio/webm;codecs=opus', new Uint8Array([1, 2, 3]), adm)
  const r = await chamar('POST', '/api/ia/receita', { pratoId: prato.id, arquivoIds: [audio.dados.id] }, adm)
  assert.equal(r.dados.transcricao, 'meio quilo de arroz')

  const foto = await enviar('rotulo.png', 'image/png', new Uint8Array([1]), adm)
  const ing = e.ingredientes[0]!.dados
  const rot = await chamar('POST', '/api/ia/rotulo', { ingredienteId: ing.id, arquivoIds: [foto.dados.id] }, adm)
  assert.equal(rot.status, 200)
  const energia = rot.dados.valores.find((v: { chave: string }) => v.chave === 'energia')
  assert.equal(energia.valor100, 450)

  const conv = await chamar('POST', '/api/ia/conversa', { pratoId: prato.id, mensagens: [{ de: 'usuario', texto: 'põe 200 g de queijo' }], pendentes: [] }, adm)
  assert.equal(conv.status, 200)
  assert.deepEqual(conv.dados.acoes.map((a: { tipo: string }) => a.tipo), ['adicionar'])
})

test('sem chave, as rotas de IA respondem 503; operador não envia arquivos', async () => {
  const { chamar, enviar, adm, estado } = await novoApp({ leitor: null, transcrever: null })
  const e = await estado()
  assert.deepEqual(e.recursos, { ia: false, transcricao: false, criador: false, ilustracao: false })
  const r = await chamar('POST', '/api/ia/receita', { pratoId: e.pratos[0]!.dados.id, arquivoIds: [], texto: '1 kg de arroz' }, adm)
  assert.equal(r.status, 503)
  await chamar('PUT', '/api/usuarios/olga', { nome: 'olga', login: 'olga', senha: 'segredo1', perfis: ['operador'], unidades: [], ativo: true }, adm)
  const olga = (await chamar('POST', '/api/entrar', { login: 'olga', senha: 'segredo1' })).cookie
  assert.equal((await enviar('a.jpg', 'image/jpeg', new Uint8Array([1]), olga)).status, 403)
})

test('fila de impressão: agente, ajustes da impressora, estado, reimpressão e etiqueta desatualizada', async () => {
  const { chamar, adm, estado } = await novoApp()
  const ag = await chamar('POST', '/api/agentes', { nome: 'PC da cozinha' }, adm)
  const bearer = { authorization: `Bearer ${ag.dados.token}` }
  assert.equal((await chamar('GET', '/api/agente/trabalhos', undefined, '', { authorization: 'Bearer errado' })).status, 403)
  const imp = { ...novaImpressora('z1'), nome: 'Zebra', endereco: '192.168.0.50:9100', agenteId: ag.dados.id, escuridao: 22, metodo: 'ribbon' as const }
  assert.equal((await chamar('PUT', '/api/impressoras', [imp], adm)).status, 200)
  assert.equal((await estado()).estadoImpressoras.z1!.situacao, 'desconectada')

  const est = await chamar('POST', '/api/agente/estado', { impressoras: { z1: { situacao: 'pronta', detalhe: null, estado: null } }, descobertas: null, versao: '1', sistema: 'linux' }, '', bearer)
  assert.equal(est.status, 200)
  assert.equal(est.dados.impressoras[0].id, 'z1')
  assert.equal((await estado()).estadoImpressoras.z1!.situacao, 'pronta')

  // Aprova o salmão e manda para a fila.
  let e = await estado()
  const ctx = { ingredientes: new Map(e.ingredientes.map((d) => [d.dados.id, d.dados])), pratos: new Map(e.pratos.map((d) => [d.dados.id, d.dados])) }
  const s = e.pratos.find((p) => p.dados.nome.startsWith('Salmão'))!.dados
  const an = analisar(s, ctx, PARAMETROS_PADRAO, 0.35)
  const ap = await chamar('POST', `/api/pratos/${s.id}/aprovar`, { assinatura: assinatura(s, an), avisosRevisados: true }, adm)
  const modelo = { id: 'm', nome: 'm', larguraMm: 60, alturaMm: 60, dpi: 203, secoes: { nome: false, tabela: true, advertencias: true, ingredientes: false, lupa: false, validade: false } }
  const padrao = { nome: s.nome, pesoLiquido: '404 g', ingredientes: an.ingredientes, lote: '', fabricacao: '', validade: '' }
  const corpo = { pratoId: s.id, versaoId: ap.dados.versaoId, unidadeId: null, modelo, padrao, campos: { ...padrao, copias: 3 }, formato: 'fila', impressoraId: 'z1', zpl: '^XA\n^LH0,0\n^FO0,0^GB10,10,1^FS\n^PQ3\n^XZ\n' }
  assert.equal((await chamar('POST', '/api/impressoes', { ...corpo, impressoraId: 'outra' }, adm)).status, 404)
  const p = await chamar('POST', '/api/impressoes', corpo, adm)
  assert.equal(p.status, 200, JSON.stringify(p.dados))
  assert.equal(p.dados.trabalho.situacao, 'na_fila')

  // Pausado não sai; retomado, o agente pega com os ajustes da impressora.
  assert.equal((await chamar('PATCH', `/api/trabalhos/${p.dados.trabalho.id}`, { acao: 'pausar' }, adm)).dados.situacao, 'pausado')
  await chamar('PATCH', `/api/trabalhos/${p.dados.trabalho.id}`, { acao: 'retomar' }, adm)
  const t = (await chamar('GET', '/api/agente/trabalhos', undefined, '', bearer)).dados.trabalho
  assert.equal(t.id, p.dados.trabalho.id)
  assert.match(t.zpl, /^~SD22\n\^XA\n\^MTT\n\^MNY/)
  assert.equal((await chamar('PATCH', `/api/trabalhos/${t.id}`, { acao: 'cancelar' }, adm)).status, 409)
  await chamar('POST', `/api/agente/trabalhos/${t.id}`, { situacao: 'impresso', erro: null }, '', bearer)
  let h = (await chamar('GET', `/api/historico?prato=${s.id}`, undefined, adm)).dados
  assert.equal(h.impressoes[0].situacao, 'impressa')
  assert.equal(h.impressoes[0].zpl, undefined, 'o ZPL não vai para o histórico')

  const re = await chamar('PATCH', `/api/trabalhos/${t.id}`, { acao: 'reimprimir' }, adm)
  assert.equal(re.status, 200)
  assert.equal(re.dados.situacao, 'na_fila')
  h = (await chamar('GET', `/api/historico?prato=${s.id}`, undefined, adm)).dados
  assert.equal(h.impressoes.length, 2)

  // O prato mudou depois da aprovação: reimprimir a etiqueta velha é recusado.
  e = await estado()
  const ing = e.ingredientes.find((i) => i.dados.nome.startsWith('Salmão'))!
  const mudado = structuredClone(ing.dados)
  mudado.composicao.sodio.v = 80
  await chamar('PUT', `/api/ingredientes/${ing.dados.id}`, { dados: mudado, rev: ing.rev }, adm)
  assert.equal((await chamar('PATCH', `/api/trabalhos/${t.id}`, { acao: 'reimprimir' }, adm)).status, 409)

  // Teste e calibração entram na fila; o teste já vem ajustado, sem ~SD repetido.
  const teste = await chamar('POST', '/api/impressoras/z1/teste', undefined, adm)
  assert.equal(teste.dados.tipo, 'teste')
  const lista = (await chamar('GET', '/api/trabalhos', undefined, adm)).dados.trabalhos
  assert.equal(lista.length, 3)
})

test('dois agentes não pegam o mesmo trabalho', async () => {
  const { chamar, adm, db } = await novoApp()
  const agentes = [(await chamar('POST', '/api/agentes', { nome: 'A' }, adm)).dados.id, (await chamar('POST', '/api/agentes', { nome: 'B' }, adm)).dados.id] as string[]
  const imps = agentes.map((agenteId, i) => ({ ...novaImpressora(`z${i}`), nome: `Zebra ${i}`, endereco: `192.168.0.5${i}:9100`, agenteId }))
  assert.equal((await chamar('PUT', '/api/impressoras', imps, adm)).status, 200)
  // Três trabalhos na impressora da A e um na da B.
  for (const id of ['z0', 'z0', 'z0', 'z1']) assert.equal((await chamar('POST', `/api/impressoras/${id}/teste`, undefined, adm)).status, 200)

  // Muitos pedidos ao mesmo tempo: sai um trabalho por impressora e nenhum sai duas vezes.
  const rodada = await Promise.all([agentes[0]!, agentes[0]!, agentes[0]!, agentes[1]!, agentes[1]!, agentes[0]!].map((a) => pegar(db, a)))
  const pegos = rodada.filter((t) => t !== null)
  assert.equal(pegos.length, 2)
  assert.equal(new Set(pegos.map((t) => t.id)).size, 2)
  assert.deepEqual(pegos.map((t) => t.impressoraId).sort(), ['z0', 'z1'])
  assert.equal((await db.um<{ n: number }>(`SELECT count(*) n FROM trabalhos WHERE situacao = 'enviando'`))!.n, 2)
})
