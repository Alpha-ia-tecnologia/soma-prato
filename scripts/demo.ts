/**
 * Semeia a demonstração no Postgres de BANCO_URL: o restaurante "demo" (Bistrô Sabor da Terra) com equipe, pratos aprovados,
 * preços validados, cardápios publicados e seis semanas de etiquetas impressas.
 * Tudo entra pela API da plataforma (como nos testes); o SQL só recua as datas para o histórico.
 * Uso: node scripts/demo.ts [--confirmo-remoto] (apaga o restaurante de apelido "demo" e o refaz a cada vez; nenhum outro é tocado).
 * Os arquivos ficam em ARQUIVOS (padrão dados-demo/arquivos).
 */
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { numero } from '../shared/arredondar.ts'
import { calcularReceita, composicaoEfetiva } from '../shared/calculo.ts'
import { barrarAlegacao, LAYOUT_PADRAO, MOSTRAR_PADRAO, type Cardapio } from '../shared/cardapio.ts'
import { PORCOES, PARAMETROS_PADRAO, temGluten, type AlergenicoId } from '../shared/norma.ts'
import { MODELOS_PADRAO } from '../shared/rotulo/etiqueta.ts'
import { CHAVES_COMPOSICAO, novoIngrediente, novoPrato, type ChaveComposicao, type Ingrediente, type Item, type PrecoCompra, type Prato } from '../shared/tipos.ts'
import { analiseServidor, aprovacoes } from '../server/estado.ts'
import { abrirPool, bancoDoEsquema } from '../server/pg/banco.ts'
import { criarEsquemaPlataforma, esquemaDaEmpresa, PLATAFORMA } from '../server/pg/esquema.ts'
import { apagarDemo } from '../server/plataforma/demo.ts'
import { criarPlataforma } from '../server/plataforma/roteador.ts'

// ---------- Banco e pasta: só o restaurante "demo", nunca dados/ ----------
const APELIDO = 'demo'
const raiz = fileURLToPath(new URL('..', import.meta.url))
const url = process.env.BANCO_URL
if (!url) {
  console.error('Preencha BANCO_URL com o endereço do Postgres.')
  process.exit(1)
}
const hospedeiro = (() => { try { return new URL(url).hostname } catch { return '' } })()
if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(hospedeiro) && !process.argv.includes('--confirmo-remoto')) {
  console.error('BANCO_URL aponta para um servidor remoto. Para semear a demonstração lá, rode de novo com --confirmo-remoto.')
  process.exit(1)
}
const pastaArquivos = resolve(raiz, process.env.ARQUIVOS ?? 'dados-demo/arquivos')
const real = (p: string): string => (existsSync(p) ? realpathSync(p) : p)
const proibida = real(resolve(raiz, 'dados'))
const alvo = real(pastaArquivos)
// Com --confirmo-remoto (servidor), as fotos vão para o volume: a semeadura só mexe na subpasta do restaurante demo.
const remoto = process.argv.includes('--confirmo-remoto')
if (!remoto && (alvo === proibida || alvo.startsWith(proibida + sep) || proibida.startsWith(alvo + sep))) throw new Error(`Recusado: ${alvo} aponta para os dados reais.`)

const pool = abrirPool(url, 4)
await criarEsquemaPlataforma(pool)
const central = bancoDoEsquema(pool, PLATAFORMA)
const IP = 'demo-semeadura'

try {
  await apagarDemo(central, { arquivos: pastaArquivos, apelido: APELIDO, ip: IP })
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e))
  await pool.end()
  process.exit(1)
}

const app = criarPlataforma({ pool, apelido: APELIDO, arquivos: pastaArquivos, ia: { leitor: null, transcrever: null, criador: null, ilustrador: null } })
const db = bancoDoEsquema(pool, esquemaDaEmpresa(APELIDO))

// ---------- Chamadas à API ----------
type Doc<T> = { dados: T; rev: number }
const sessoes: Record<string, string> = {}
async function chamar<T = unknown>(quem: string, metodo: string, url: string, corpo?: unknown): Promise<T> {
  const form = corpo instanceof FormData
  const r = await app.request(url, {
    method: metodo,
    headers: { ...(form ? {} : { 'content-type': 'application/json' }), cookie: sessoes[quem] ?? '', 'x-forwarded-for': IP },
    body: corpo === undefined ? undefined : form ? corpo : JSON.stringify(corpo),
  })
  const d = await r.json().catch(() => null)
  if (!r.ok) throw new Error(`${quem}: ${metodo} ${url} respondeu ${r.status}: ${JSON.stringify(d)}`)
  const c = r.headers.get('set-cookie')
  if (c) sessoes[quem] = c.split(';')[0]!
  return d as T
}
const entrar = (login: string): Promise<unknown> => chamar(login, 'POST', '/api/entrar', { login: `${login}@${APELIDO}`, senha: SENHA })

// ---------- Datas: o histórico se espalha pelas últimas seis semanas ----------
const inicio = Date.now()
const FUSO = 'America/Sao_Paulo'
const dia = (atras: number): string => new Date(inicio - atras * 864e5).toLocaleDateString('sv-SE', { timeZone: FUSO })
const semana = (atras: number): number => new Date(`${dia(atras)}T12:00:00-03:00`).getUTCDay()
/** Hora de Brasília, `atras` dias antes de hoje; nunca depois de agora. */
const quando = (atras: number, h: string): number => Math.min(new Date(`${dia(atras)}T${h}:00-03:00`).getTime(), inicio - 3600e3)
const hora = (minutos: number): string => `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`
const somarDias = (data: string, n: number): string => new Date(new Date(`${data}T12:00:00Z`).getTime() + n * 864e5).toISOString().slice(0, 10)

/** Leva para `em` tudo o que a API gravou com a hora de agora (a partir de `desde`). */
async function datar(desde: string, em: number): Promise<void> {
  const iso = (k: number): string => new Date(em + k * 7000).toISOString()
  const tabelas: [tabela: string, coluna: string, chave: string, ordem: string][] = [
    ['auditoria', 'em', 'id', 'id'], ['docs', 'atualizado', 'ordem', 'ordem'], ['versoes', 'aprovado_em', 'id', 'aprovado_em, id'],
    ['precos_validados', 'validado_em', 'prato_id', 'validado_em, prato_id'], ['vitrine', 'atualizado', 'prato_id', 'atualizado, prato_id'],
    ['cardapio_versoes', 'publicado_em', 'id', 'publicado_em, id'], ['arquivos', 'em', 'id', 'em, id'],
  ]
  for (const [t, col, chave, ordem] of tabelas) {
    const rs = await db.todos<{ k: unknown }>(`SELECT ${chave} AS k FROM ${t} WHERE ${col} >= ? ORDER BY ${ordem}`, desde)
    for (const [k, x] of rs.entries()) await db.rodar(`UPDATE ${t} SET ${col} = ? WHERE ${chave} = ?`, iso(k), x.k)
  }
  const ims = await db.todos<{ id: string }>('SELECT id FROM impressoes WHERE em >= ? ORDER BY em, id', desde)
  for (const [k, x] of ims.entries()) await db.rodar(`UPDATE impressoes SET em = ?, registro = jsonb_set(registro::jsonb, '{em}', to_jsonb(?::text))::text WHERE id = ?`, iso(k), iso(k), x.id)
}

/** Os passos da história, em ordem de data; cada um roda pela API e depois tem a data recuada. */
const eventos: { em: number; f: () => Promise<void> }[] = []
const em = (atras: number, h: string, f: () => Promise<void>): void => void eventos.push({ em: quando(atras, h), f })

/** Sorteio repetível: a mesma base a cada execução. */
let semente = 20261214
const sorte = (): number => {
  semente = (semente + 0x6d2b79f5) | 0
  let t = Math.imul(semente ^ (semente >>> 15), 1 | semente)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const entre = (a: number, b: number): number => a + Math.floor(sorte() * (b - a + 1))

// ---------- Empresa e equipe ----------
const SENHA = 'somaprato'
const UNIDADES = [{ id: 'central', nome: 'Cozinha central' }, { id: 'centro', nome: 'Loja Centro' }, { id: 'shopping', nome: 'Loja Shopping' }]
const EQUIPE = [
  { login: 'carlos', nome: 'Carlos Mendes', perfis: ['gestor'], unidades: [] },
  { login: 'joana', nome: 'Joana Silva', perfis: ['operador'], unidades: ['centro'] },
  { login: 'rafael', nome: 'Rafael Costa', perfis: ['operador'], unidades: ['central', 'shopping'] },
]

// ---------- Ingredientes ----------
const HORTI = 'Hortifruti Bom Preço'
const FRIGO = 'Frigorífico Serra Azul'
const ATACADO = 'Atacadão do Chef'
type Preco = [atras: number, fornecedor: string, tamanho: number, unidade: PrecoCompra['unidade'], valor: number]
type DefIngrediente = {
  taco?: number; proprio?: string; nome?: string; rotulo: string; fc?: number; densidade?: number; pesoUnidade?: number
  alergenicos?: [AlergenicoId, boolean][]; rotuloFornecedor?: Partial<Record<ChaveComposicao, number>>; estimativa?: Partial<Record<ChaveComposicao, number>>
  base?: Ingrediente['base']; precos: Preco[]
}
const ROTULO = 'Rótulo do fornecedor'
const ESTIMATIVA = 'Estimativa da RT por produto similar'

const INGREDIENTES: Record<string, DefIngrediente> = {
  salmao: { taco: 316, nome: 'Salmão, filé sem pele', rotulo: 'salmão', fc: 1.08, precos: [[44, ATACADO, 1, 'kg', 86.9], [16, ATACADO, 1, 'kg', 89.9]] },
  arroz: { taco: 3, nome: 'Arroz branco tipo 1', rotulo: 'arroz branco', precos: [[44, ATACADO, 5, 'kg', 29.9]] },
  brocolis: { taco: 100, nome: 'Brócolis ninja', rotulo: 'brócolis', fc: 1.6, precos: [[44, HORTI, 1, 'kg', 13.9], [23, HORTI, 1, 'kg', 14.9]] },
  cenoura: { taco: 109, nome: 'Cenoura', rotulo: 'cenoura', fc: 1.15, precos: [[44, HORTI, 1, 'kg', 5.49]] },
  azeite: { taco: 260, nome: 'Azeite de oliva extra virgem', rotulo: 'azeite de oliva extra virgem', precos: [[44, ATACADO, 500, 'ml', 36.9]] },
  sal: { taco: 517, nome: 'Sal', rotulo: 'sal', precos: [[44, ATACADO, 1, 'kg', 2.99]] },
  coxao: { taco: 352, nome: 'Coxão mole, sem gordura', rotulo: 'coxão mole', fc: 1.05, precos: [[44, FRIGO, 1, 'kg', 45.9], [23, FRIGO, 1, 'kg', 46.9]] },
  integral: { taco: 1, nome: 'Arroz integral', rotulo: 'arroz integral', precos: [[44, ATACADO, 1, 'kg', 8.49]] },
  melado: { taco: 508, nome: 'Melado de cana', rotulo: 'melado de cana', rotuloFornecedor: { acucaresTotais: 74 }, precos: [[44, ATACADO, 500, 'ml', 16.9]] },
  condensado: { taco: 453, nome: 'Leite condensado', rotulo: 'leite condensado', rotuloFornecedor: { acucaresTotais: 54, acucaresAdicionados: 43, lactose: 11 }, precos: [[44, ATACADO, 395, 'g', 6.99]] },
  creme: { taco: 447, nome: 'Creme de leite', rotulo: 'creme de leite', rotuloFornecedor: { lactose: 2.9 }, precos: [[44, ATACADO, 200, 'g', 3.99]] },
  ovo: { taco: 489, nome: 'Ovo de galinha', rotulo: 'ovo', pesoUnidade: 50, precos: [[44, ATACADO, 30, 'un', 24.9]] },
  acucar: { taco: 494, nome: 'Açúcar refinado', rotulo: 'açúcar', precos: [[44, ATACADO, 1, 'kg', 4.59]] },
  frango: { taco: 409, nome: 'Peito de frango, sem pele', rotulo: 'peito de frango', fc: 1.05, precos: [[44, FRIGO, 1, 'kg', 22.9], [23, FRIGO, 1, 'kg', 21.9]] },
  batata: { taco: 92, nome: 'Batata inglesa', rotulo: 'batata', fc: 1.15, precos: [[44, HORTI, 1, 'kg', 5.99]] },
  leite: {
    proprio: 'leite', nome: 'Leite integral UHT', rotulo: 'leite integral', base: '100ml', densidade: 1.03, alergenicos: [['leite', false]],
    rotuloFornecedor: { energia: 60, carboidratos: 4.7, acucaresTotais: 4.7, acucaresAdicionados: 0, lactose: 4.7, proteinas: 3.1, gordurasTotais: 3.2, gordurasSaturadas: 2, gordurasTrans: 0, fibras: 0, sodio: 65 },
    precos: [[44, ATACADO, 12, 'L', 62.9]],
  },
  manteiga: { taco: 262, nome: 'Manteiga sem sal', rotulo: 'manteiga', rotuloFornecedor: { acucaresTotais: 0, lactose: 0.6 }, precos: [[44, ATACADO, 200, 'g', 12.9]] },
  carneSeca: { taco: 384, nome: 'Carne seca dessalgada', rotulo: 'carne bovina seca', fc: 1.05, precos: [[44, FRIGO, 1, 'kg', 69.9], [5, FRIGO, 1, 'kg', 84.9]] },
  mandioca: { taco: 130, nome: 'Mandioca', rotulo: 'mandioca', fc: 1.25, precos: [[44, HORTI, 1, 'kg', 6.9]] },
  mozarela: { taco: 463, nome: 'Queijo mozarela', rotulo: 'queijo mozarela', rotuloFornecedor: { acucaresTotais: 0.5, acucaresAdicionados: 0, lactose: 0.5 }, precos: [[44, ATACADO, 1, 'kg', 44.9]] },
  parmesao: { taco: 464, nome: 'Queijo parmesão', rotulo: 'queijo parmesão', rotuloFornecedor: { acucaresTotais: 0, acucaresAdicionados: 0, lactose: 0 }, precos: [[44, ATACADO, 1, 'kg', 89.9]] },
  cebola: { taco: 107, nome: 'Cebola', rotulo: 'cebola', fc: 1.1, precos: [[44, HORTI, 1, 'kg', 4.99]] },
  alho: { taco: 82, nome: 'Alho', rotulo: 'alho', fc: 1.15, precos: [[44, HORTI, 1, 'kg', 29.9]] },
  tomate: { taco: 157, nome: 'Tomate', rotulo: 'tomate', fc: 1.05, precos: [[44, HORTI, 1, 'kg', 7.49], [23, HORTI, 1, 'kg', 8.29]] },
  feijao: { taco: 568, nome: 'Feijão preto', rotulo: 'feijão preto', precos: [[44, ATACADO, 1, 'kg', 8.99], [23, ATACADO, 1, 'kg', 8.49]] },
  charque: { taco: 338, nome: 'Charque dessalgado', rotulo: 'charque', fc: 1.05, precos: [[44, FRIGO, 1, 'kg', 54.9]] },
  lombo: { taco: 433, nome: 'Lombo suíno', rotulo: 'lombo suíno', fc: 1.05, estimativa: { gordurasTrans: 0 }, precos: [[44, FRIGO, 1, 'kg', 26.9]] },
  linguica: { taco: 421, nome: 'Linguiça de porco', rotulo: 'linguiça de porco', precos: [[44, FRIGO, 1, 'kg', 24.9]] },
  couve: { taco: 115, nome: 'Couve manteiga', rotulo: 'couve', fc: 1.3, precos: [[44, HORTI, 1, 'kg', 11.9]] },
  farinha: { taco: 122, nome: 'Farinha de mandioca torrada', rotulo: 'farinha de mandioca', estimativa: { acucaresTotais: 1.5, acucaresAdicionados: 0, gordurasTrans: 0 }, precos: [[44, ATACADO, 1, 'kg', 9.9]] },
  lasanha: { taco: 38, nome: 'Massa fresca para lasanha', rotulo: 'massa fresca para lasanha (farinha de trigo, ovos)', alergenicos: [['trigo', true], ['ovo', true]], estimativa: { acucaresTotais: 1.5, acucaresAdicionados: 0, gordurasTrans: 0 }, precos: [[3, ATACADO, 500, 'g', 14.9]] },
  acem: { taco: 327, nome: 'Acém moído', rotulo: 'carne bovina moída', precos: [[3, FRIGO, 1, 'kg', 36.9]] },
  molho: { taco: 159, nome: 'Molho de tomate', rotulo: 'molho de tomate', rotuloFornecedor: { acucaresTotais: 4.5, acucaresAdicionados: 1.2 }, precos: [[44, ATACADO, 340, 'g', 3.49]] },
  alface: { taco: 78, nome: 'Alface crespa', rotulo: 'alface', fc: 1.25, precos: [[44, HORTI, 1, 'kg', 11.9]] },
  rucula: { taco: 152, nome: 'Rúcula', rotulo: 'rúcula', fc: 1.2, precos: [[44, HORTI, 1, 'kg', 24.9]] },
  pepino: { taco: 142, nome: 'Pepino japonês', rotulo: 'pepino', fc: 1.1, precos: [[44, HORTI, 1, 'kg', 5.99]] },
  grao: { taco: 575, nome: 'Grão-de-bico', rotulo: 'grão-de-bico', precos: [[44, ATACADO, 500, 'g', 11.9]] },
  caju: { taco: 588, nome: 'Castanha-de-caju torrada', rotulo: 'castanha-de-caju', estimativa: { acucaresAdicionados: 0 }, precos: [[44, ATACADO, 1, 'kg', 84.9]] },
  limao: { taco: 219, nome: 'Suco de limão', rotulo: 'suco de limão', fc: 2.4, precos: [[44, HORTI, 1, 'kg', 4.99]] },
  salsa: { taco: 153, nome: 'Salsinha', rotulo: 'salsa', fc: 1.3, precos: [[44, HORTI, 1, 'kg', 19.9]] },
  cebolinha: { taco: 108, nome: 'Cebolinha', rotulo: 'cebolinha', fc: 1.3, estimativa: { acucaresTotais: 1.9 }, precos: [[44, HORTI, 1, 'kg', 19.9]] },
  abobora: { taco: 65, nome: 'Abóbora cabotiá', rotulo: 'abóbora cabotiá', fc: 1.3, precos: [[44, HORTI, 1, 'kg', 4.49]] },
  agua: {
    proprio: 'agua', nome: 'Água filtrada', rotulo: 'água', densidade: 1,
    rotuloFornecedor: { energia: 0, carboidratos: 0, proteinas: 0, gordurasTotais: 0, fibras: 0, sodio: 0 },
    precos: [[44, ATACADO, 20, 'L', 12]],
  },
  maracuja: { taco: 233, nome: 'Polpa de maracujá', rotulo: 'polpa de maracujá', estimativa: { acucaresTotais: 7.9 }, precos: [[44, ATACADO, 1, 'kg', 22.9]] },
  chocolate: {
    taco: 498, nome: 'Chocolate meio amargo', rotulo: 'chocolate meio amargo', alergenicos: [['leite', true], ['soja', true]],
    rotuloFornecedor: { acucaresTotais: 47, acucaresAdicionados: 45, lactose: 1.5 }, precos: [[44, ATACADO, 1, 'kg', 64.9]],
  },
  trigo: { taco: 35, nome: 'Farinha de trigo', rotulo: 'farinha de trigo', estimativa: { gordurasTrans: 0, acucaresAdicionados: 0 }, precos: [[44, ATACADO, 1, 'kg', 5.49]] },
}

// Nova nota de compra há 3 semanas, com o mesmo preço, para quase tudo; os que ficam de fora aparecem em "Preços desatualizados".
const SEM_NOTA_NOVA = new Set(['sal', 'alho', 'salsa', 'cebolinha', 'melado', 'grao', 'caju', 'farinha', 'lasanha', 'acem', 'carneSeca'])
for (const [k, d] of Object.entries(INGREDIENTES)) {
  const ultimo = d.precos[d.precos.length - 1]!
  if (!SEM_NOTA_NOVA.has(k) && ultimo[0] > 23) d.precos.push([23, ...ultimo.slice(1)] as Preco)
}

/** Fatores de cocção usados nas receitas (peso pronto ÷ peso cru). */
const PREPAROS: Record<string, { nome: string; fator: number }[]> = {
  salmao: [{ nome: 'assado', fator: 0.74 }], arroz: [{ nome: 'cozido', fator: 2.5 }], integral: [{ nome: 'cozido', fator: 2.9 }],
  coxao: [{ nome: 'grelhado', fator: 0.65 }], frango: [{ nome: 'grelhado', fator: 0.72 }, { nome: 'refogado', fator: 0.75 }],
  batata: [{ nome: 'cozida', fator: 0.97 }], carneSeca: [{ nome: 'dessalgada e cozida', fator: 0.9 }], mandioca: [{ nome: 'cozida', fator: 1 }],
  cebola: [{ nome: 'refogada', fator: 0.8 }], feijao: [{ nome: 'cozido', fator: 2.4 }], charque: [{ nome: 'dessalgado e cozido', fator: 0.95 }],
  lombo: [{ nome: 'cozido', fator: 0.7 }], linguica: [{ nome: 'cozida', fator: 0.85 }], couve: [{ nome: 'refogada', fator: 0.7 }],
  lasanha: [{ nome: 'assada', fator: 1.5 }], acem: [{ nome: 'refogado', fator: 0.75 }], grao: [{ nome: 'cozido', fator: 2.2 }],
  abobora: [{ nome: 'cozida', fator: 0.95 }], agua: [{ nome: 'fervida', fator: 0.7 }],
}

const ing: Record<string, Doc<Ingrediente>> = {}
const precosDe = (d: DefIngrediente, ate: number): PrecoCompra[] =>
  d.precos.filter((p) => p[0] >= ate).map(([atras, fornecedor, tamanho, unidade, valor]) => ({ id: crypto.randomUUID(), data: dia(atras), fornecedor, tamanho, unidade, valor }))

/** A RT cria (ou acha) o ingrediente, completa a composição e confere os alergênicos. */
async function prepararIngrediente(chave: string): Promise<void> {
  const d = INGREDIENTES[chave]!
  let doc: Doc<Ingrediente>
  if (d.taco) doc = await chamar<Doc<Ingrediente>>('ana', 'POST', '/api/ingredientes/taco', { tacoId: d.taco })
  else doc = { dados: novoIngrediente(crypto.randomUUID(), d.nome!), rev: 0 }
  const i = structuredClone(doc.dados)
  if (d.nome) i.nome = d.nome
  i.nomeRotulo = d.rotulo
  if (d.base) i.base = d.base
  if (d.fc) i.fatorCorrecao = d.fc
  if (d.densidade) i.densidade = d.densidade
  if (d.pesoUnidade) i.pesoUnidade = d.pesoUnidade
  if (PREPAROS[chave]) i.preparos = PREPAROS[chave]!
  if (d.alergenicos) i.alergenicos = d.alergenicos.map(([id, derivado]) => ({ id, derivado }))
  i.gluten = i.alergenicos.some((a) => temGluten(a.id))
  if (!d.taco) i.carboidratoIncluiFibra = false
  for (const [k, v] of Object.entries(d.rotuloFornecedor ?? {})) i.composicao[k as ChaveComposicao] = { v, fonte: ROTULO, estimado: false }
  for (const [k, v] of Object.entries(d.estimativa ?? {})) i.composicao[k as ChaveComposicao] = { v, fonte: ESTIMATIVA, estimado: true }
  i.conferido = true
  i.precos = []
  const falta = CHAVES_COMPOSICAO.filter((k) => k !== 'energia' && composicaoEfetiva(i)[k].v === null)
  if (falta.length) throw new Error(`${i.nome}: falta ${falta.join(', ')}`)
  ing[chave] = await chamar<Doc<Ingrediente>>('ana', 'PUT', `/api/ingredientes/${i.id}`, { dados: i, rev: doc.rev })
}

/** O gestor lança as notas de compra até a data `ate` (dias atrás). */
async function lancarPrecos(chave: string, ate: number): Promise<void> {
  const atual = ing[chave]!
  const precos = precosDe(INGREDIENTES[chave]!, ate)
  if (JSON.stringify(precos.map((p) => p.data)) === JSON.stringify(atual.dados.precos.map((p) => p.data))) return
  const antigos = new Map(atual.dados.precos.map((p) => [p.data, p]))
  const dados = { ...atual.dados, precos: precos.map((p) => antigos.get(p.data) ?? p) }
  ing[chave] = await chamar<Doc<Ingrediente>>('carlos', 'PUT', `/api/ingredientes/${dados.id}`, { dados, rev: atual.rev })
}

// ---------- Pratos ----------
type DefItem = [chave: string, qtd: number, unidade: Item['unidade'], estado: 'cru' | 'pronto', fator: number, preparo?: string]
type DefPrato = {
  chave: string; nome: string; porcao: string; itens: DefItem[]; pesoFinal?: number; conteudo?: number
  extras: [string, number][]; concorrentes?: [string, number][]; semGluten?: boolean; sugerido?: boolean
  descricao: string; criado: number; aprovado: number | null
}
const MARMITA: [string, number][] = [['Marmita com tampa', 1.35], ['Etiqueta e ribbon', 0.12]]
const POTE: [string, number][] = [['Pote de 120 g com tampa', 0.65], ['Etiqueta e ribbon', 0.12]]
const SALADA: [string, number][] = [['Bowl de salada 750 ml', 1.1], ['Etiqueta e ribbon', 0.12]]
const PRONTO = 'Pratos preparados, prontos ou semiprontos'

const PRATOS: DefPrato[] = [
  {
    chave: 'salmao', nome: 'Salmão com arroz branco e legumes', porcao: PRONTO, criado: 43, aprovado: 41, semGluten: true, extras: MARMITA,
    concorrentes: [['Cantina da esquina', 56.9], ['Média do delivery na região', 54]],
    itens: [['salmao', 120, 'g', 'cru', 0.74, 'assado'], ['arroz', 160, 'g', 'pronto', 2.5, 'cozido'], ['brocolis', 60, 'g', 'pronto', 1], ['cenoura', 50, 'g', 'pronto', 1], ['azeite', 10, 'ml', 'cru', 1], ['sal', 1.5, 'g', 'cru', 1]],
    descricao: 'Filé de salmão assado com azeite, arroz branco soltinho, brócolis e cenoura no vapor.',
  },
  {
    chave: 'coxao', nome: 'Coxão mole com arroz integral', porcao: PRONTO, criado: 43, aprovado: 41, semGluten: true, extras: MARMITA,
    itens: [['coxao', 150, 'g', 'cru', 0.65, 'grelhado'], ['integral', 120, 'g', 'pronto', 2.9, 'cozido'], ['melado', 15, 'ml', 'cru', 1], ['brocolis', 50, 'g', 'pronto', 1], ['cenoura', 40, 'g', 'pronto', 1], ['azeite', 5, 'ml', 'cru', 1], ['sal', 1.5, 'g', 'cru', 1]],
    descricao: 'Coxão mole grelhado e glaceado com melado de cana, arroz integral, brócolis e cenoura.',
  },
  {
    chave: 'frango', nome: 'Frango grelhado com purê de batata', porcao: PRONTO, criado: 42, aprovado: 40, semGluten: true, extras: MARMITA,
    concorrentes: [['Cantina da esquina', 34.9]],
    itens: [['frango', 170, 'g', 'cru', 0.72, 'grelhado'], ['batata', 190, 'g', 'cru', 0.97, 'cozida'], ['leite', 40, 'ml', 'cru', 1], ['manteiga', 10, 'g', 'cru', 1], ['brocolis', 50, 'g', 'pronto', 1], ['azeite', 5, 'ml', 'cru', 1], ['sal', 2, 'g', 'cru', 1]],
    descricao: 'Peito de frango grelhado, purê de batata com manteiga e brócolis no vapor.',
  },
  {
    chave: 'escondidinho', nome: 'Escondidinho de carne seca', porcao: PRONTO, criado: 42, aprovado: 40, semGluten: true, extras: MARMITA,
    itens: [['mandioca', 220, 'g', 'cru', 1, 'cozida'], ['carneSeca', 95, 'g', 'cru', 0.9, 'dessalgada e cozida'], ['leite', 40, 'ml', 'cru', 1], ['manteiga', 10, 'g', 'cru', 1], ['mozarela', 30, 'g', 'cru', 1], ['cebola', 25, 'g', 'cru', 0.8, 'refogada'], ['alho', 3, 'g', 'cru', 1], ['azeite', 5, 'ml', 'cru', 1], ['sal', 1, 'g', 'cru', 1], ['cebolinha', 3, 'g', 'cru', 1]],
    descricao: 'Purê de mandioca na manteiga sobre carne seca desfiada e acebolada, gratinado com mozarela.',
  },
  {
    chave: 'strogonoff', nome: 'Strogonoff de frango com arroz', porcao: PRONTO, criado: 42, aprovado: 40, semGluten: true, extras: MARMITA,
    concorrentes: [['Praça de alimentação do shopping', 36.9]],
    itens: [['frango', 190, 'g', 'cru', 0.75, 'refogado'], ['creme', 50, 'g', 'cru', 1], ['molho', 40, 'g', 'cru', 1], ['cebola', 25, 'g', 'cru', 0.8, 'refogada'], ['alho', 3, 'g', 'cru', 1], ['azeite', 5, 'ml', 'cru', 1], ['sal', 1.5, 'g', 'cru', 1], ['arroz', 170, 'g', 'pronto', 2.5, 'cozido']],
    descricao: 'Cubos de frango no molho cremoso de tomate e creme de leite, com arroz branco.',
  },
  {
    chave: 'feijoada', nome: 'Feijoada com couve e farofa', porcao: PRONTO, criado: 41, aprovado: 39, semGluten: true, extras: MARMITA,
    itens: [['feijao', 160, 'g', 'pronto', 2.4, 'cozido'], ['charque', 40, 'g', 'pronto', 0.95, 'dessalgado e cozido'], ['lombo', 50, 'g', 'cru', 0.7, 'cozido'], ['linguica', 35, 'g', 'cru', 0.85, 'cozida'], ['arroz', 120, 'g', 'pronto', 2.5, 'cozido'], ['couve', 50, 'g', 'cru', 0.7, 'refogada'], ['cebola', 20, 'g', 'cru', 0.8, 'refogada'], ['alho', 3, 'g', 'cru', 1], ['azeite', 5, 'ml', 'cru', 1], ['farinha', 20, 'g', 'cru', 1], ['sal', 1, 'g', 'cru', 1]],
    descricao: 'Feijão preto com charque, lombo e linguiça, arroz branco, couve refogada no alho e farofa.',
  },
  {
    chave: 'graoDeBico', nome: 'Salada de grão-de-bico com castanha', porcao: PRONTO, criado: 41, aprovado: 39, semGluten: true, extras: SALADA,
    itens: [['grao', 130, 'g', 'pronto', 2.2, 'cozido'], ['tomate', 70, 'g', 'cru', 1], ['pepino', 60, 'g', 'cru', 1], ['alface', 30, 'g', 'cru', 1], ['cebola', 15, 'g', 'cru', 1], ['caju', 15, 'g', 'cru', 1], ['salsa', 5, 'g', 'cru', 1], ['azeite', 10, 'ml', 'cru', 1], ['limao', 10, 'g', 'cru', 1], ['sal', 1, 'g', 'cru', 1]],
    descricao: 'Grão-de-bico, tomate, pepino e folhas, com castanha-de-caju torrada, salsinha, azeite e limão.',
  },
  {
    chave: 'folhas', nome: 'Salada de folhas com frango e parmesão', porcao: PRONTO, criado: 41, aprovado: 39, semGluten: true, extras: SALADA,
    itens: [['alface', 50, 'g', 'cru', 1], ['rucula', 30, 'g', 'cru', 1], ['tomate', 60, 'g', 'cru', 1], ['frango', 110, 'g', 'cru', 0.72, 'grelhado'], ['parmesao', 15, 'g', 'cru', 1], ['azeite', 10, 'ml', 'cru', 1], ['limao', 8, 'g', 'cru', 1], ['sal', 1, 'g', 'cru', 1]],
    descricao: 'Alface crespa e rúcula com tiras de frango grelhado, tomate, lascas de parmesão, azeite e limão.',
  },
  {
    chave: 'sopa', nome: 'Creme de abóbora cabotiá', porcao: PRONTO, criado: 36, aprovado: 35, semGluten: true, extras: [['Pote de sopa 500 ml', 0.95], ['Etiqueta e ribbon', 0.12]],
    itens: [['abobora', 280, 'g', 'cru', 0.95, 'cozida'], ['cebola', 30, 'g', 'cru', 0.8, 'refogada'], ['alho', 4, 'g', 'cru', 1], ['azeite', 8, 'ml', 'cru', 1], ['agua', 160, 'g', 'cru', 0.7, 'fervida'], ['creme', 25, 'g', 'cru', 1], ['cebolinha', 3, 'g', 'cru', 1], ['sal', 2, 'g', 'cru', 1]],
    descricao: 'Abóbora cabotiá cozida com cebola e alho, batida até ficar aveludada e finalizada com creme de leite.',
  },
  {
    chave: 'pudim', nome: 'Pudim de leite condensado', porcao: 'Sobremesas lácteas', criado: 43, aprovado: 41, semGluten: true, extras: POTE, pesoFinal: 760, conteudo: 120,
    itens: [['condensado', 395, 'g', 'cru', 1], ['creme', 200, 'g', 'cru', 1], ['ovo', 3, 'un', 'cru', 1], ['acucar', 100, 'g', 'cru', 1]],
    descricao: 'Pudim de leite condensado assado em banho-maria, com calda de caramelo.',
  },
  {
    chave: 'mousse', nome: 'Mousse de maracujá', porcao: 'Sobremesas lácteas', criado: 22, aprovado: 20, semGluten: true, extras: POTE, pesoFinal: 780, conteudo: 120,
    itens: [['condensado', 395, 'g', 'cru', 1], ['creme', 200, 'g', 'cru', 1], ['maracuja', 200, 'g', 'cru', 1]],
    descricao: 'Mousse aerada de maracujá com leite condensado e creme de leite, servida gelada.',
  },
  {
    chave: 'brownie', nome: 'Brownie de chocolate meio amargo', porcao: 'Brownies e alfajores', criado: 16, aprovado: 14, extras: [['Saquinho kraft', 0.28], ['Etiqueta e ribbon', 0.12]], pesoFinal: 820, conteudo: 80,
    itens: [['chocolate', 200, 'g', 'cru', 1], ['manteiga', 150, 'g', 'cru', 1], ['acucar', 250, 'g', 'cru', 1], ['ovo', 4, 'un', 'cru', 1], ['trigo', 120, 'g', 'cru', 1], ['sal', 1, 'g', 'cru', 1]],
    descricao: 'Brownie úmido de chocolate meio amargo, casquinha crocante por cima e miolo macio.',
  },
  {
    chave: 'lasanha', nome: 'Lasanha à bolonhesa', porcao: PRONTO, criado: 2, aprovado: null, extras: MARMITA,
    itens: [['lasanha', 90, 'g', 'cru', 1.5, 'assada'], ['acem', 110, 'g', 'cru', 0.75, 'refogado'], ['molho', 120, 'g', 'cru', 1], ['mozarela', 50, 'g', 'cru', 1], ['parmesao', 8, 'g', 'cru', 1], ['cebola', 25, 'g', 'cru', 0.8, 'refogada'], ['alho', 3, 'g', 'cru', 1], ['azeite', 5, 'ml', 'cru', 1], ['sal', 1, 'g', 'cru', 1]],
    descricao: 'Camadas de massa fresca, molho bolonhesa de carne moída e tomate, mozarela e parmesão gratinados.',
  },
]

const pratos: Record<string, Doc<Prato>> = {}
const porcaoId = (nome: string): string => PORCOES.find((p) => p.nome === nome)!.id
const ctxLocal = () => ({ ingredientes: new Map(Object.values(ing).map((d) => [d.dados.id, d.dados])), pratos: new Map() })

function montarItens(d: DefPrato): Item[] {
  return d.itens.map(([chave, qtd, unidade, estado, fator, preparo]) => ({
    id: crypto.randomUUID(), ref: { tipo: 'ingrediente', id: ing[chave]!.dados.id }, qtd, unidade, estado, fator, preparo: preparo ?? '',
  }))
}

/** Preço de cardápio: o menor "x,90" que deixa o CMV em até 33%. */
const precoDeVenda = (custo: number): number => Math.ceil(custo / 0.33 - 0.9) + 0.9

async function criarPrato(d: DefPrato, existente: Doc<Prato> | null): Promise<void> {
  const base = existente?.dados ?? novoPrato(crypto.randomUUID(), d.nome, porcaoId(d.porcao))
  const p: Prato = { ...structuredClone(base), nome: d.nome, porcaoRef: porcaoId(d.porcao), itens: montarItens(d), pesoFinal: d.pesoFinal ?? null }
  p.semContaminacaoGluten = d.semGluten ?? null
  p.preco = {
    cmvAlvo: null, praticado: null,
    extras: d.extras.map(([nome, custo]) => ({ id: crypto.randomUUID(), nome, custo })),
    concorrentes: (d.concorrentes ?? []).map(([nome, preco]) => ({ id: crypto.randomUUID(), nome, preco })),
  }
  // Conteúdo da embalagem: o peso pronto arredondado a 50 g (a fração da embalagem fica simples).
  if (d.conteudo) p.conteudo = d.conteudo
  else {
    const peso = calcularReceita(p, ctxLocal()).pesoEstimado!
    p.conteudo = Math.round(peso / 50) * 50
  }
  pratos[d.chave] = await chamar<Doc<Prato>>('ana', 'PUT', `/api/pratos/${p.id}`, { dados: p, rev: existente?.rev ?? 0 })
  if (d.sugerido) return
  const custo = (await analiseServidor(db, p.id))!.analise.custo.total
  if (custo === null) throw new Error(`${d.nome}: custo incompleto`)
  const comPreco = { ...pratos[d.chave]!.dados, preco: { ...p.preco, praticado: precoDeVenda(custo) } }
  pratos[d.chave] = await chamar<Doc<Prato>>('carlos', 'PUT', `/api/pratos/${p.id}`, { dados: comPreco, rev: pratos[d.chave]!.rev })
}

async function aprovar(chave: string): Promise<void> {
  const s = (await analiseServidor(db, pratos[chave]!.dados.id))!
  if (!s.analise.completo) throw new Error(`${s.prato.nome} não está completo: ${JSON.stringify([s.analise.faltas, s.analise.faltasPrato])}`)
  await chamar('ana', 'POST', `/api/pratos/${s.prato.id}/aprovar`, { assinatura: s.assinatura, avisosRevisados: true })
}
async function validarPreco(chave: string): Promise<void> {
  const c = (await analiseServidor(db, pratos[chave]!.dados.id))!.analise.custo
  await chamar('carlos', 'POST', `/api/pratos/${pratos[chave]!.dados.id}/validar-preco`, { preco: c.praticado ?? c.sugerido })
}
const recarregar = async (chave: string): Promise<void> => {
  const r = (await db.um<{ dados: string; rev: number }>(`SELECT dados, rev FROM docs WHERE tipo = 'prato' AND id = ?`, pratos[chave]!.dados.id))!
  pratos[chave] = { dados: JSON.parse(r.dados) as Prato, rev: r.rev }
}

// ---------- Identidade visual: verde-musgo e açafrão-da-terra ----------
const CORES = { fundo: '#F1F0E6', texto: '#1F2E22', destaque: '#A8641C', apoio: '#55663A' }
const LOGO = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 580 160" width="580" height="160">
  <circle cx="80" cy="80" r="70" fill="${CORES.texto}"/>
  <path d="M32 104 Q80 90 128 104" fill="none" stroke="${CORES.destaque}" stroke-width="6" stroke-linecap="round"/>
  <path d="M42 121 Q80 110 118 121" fill="none" stroke="${CORES.destaque}" stroke-width="6" stroke-linecap="round"/>
  <path d="M80 98 V60" stroke="${CORES.fundo}" stroke-width="5" stroke-linecap="round"/>
  <path d="M80 76 C61 76 47 64 45 43 C65 43 80 55 80 76Z" fill="#B7C48C"/>
  <path d="M80 64 C99 64 113 52 115 31 C95 31 80 43 80 64Z" fill="${CORES.fundo}"/>
  <text x="172" y="86" font-family="Georgia, 'Times New Roman', serif" font-size="56" fill="${CORES.texto}">Sabor da Terra</text>
  <text x="176" y="127" font-family="Georgia, 'Times New Roman', serif" font-size="20" letter-spacing="9" fill="${CORES.destaque}">BISTRÔ</text>
</svg>
`

// ---------- Etiquetas: seis semanas de produção ----------
const VALIDADE: Record<string, number> = { pudim: 4, mousse: 3, brownie: 5, graoDeBico: 2, folhas: 2, sopa: 3 }
const PESO_PRATO: Record<string, number> = { frango: 3, strogonoff: 3, salmao: 2, coxao: 2, escondidinho: 2, graoDeBico: 1.5, folhas: 1.5, sopa: 1, pudim: 1.5, mousse: 1.2, brownie: 1.5 }
const SOBREMESAS = new Set(['pudim', 'mousse', 'brownie'])
const SALADAS = new Set(['graoDeBico', 'folhas'])

const aprovadoAntes = (chave: string, atras: number): boolean => {
  const d = PRATOS.find((x) => x.chave === chave)!
  return d.aprovado !== null && d.aprovado > atras
}
function sortearPrato(atras: number, usados: Set<string>): string | null {
  const pode = Object.entries(PESO_PRATO).filter(([k]) => aprovadoAntes(k, atras) && !usados.has(k))
  // Feijoada só às quartas e aos sábados.
  if ([3, 6].includes(semana(atras)) && aprovadoAntes('feijoada', atras) && !usados.has('feijoada')) pode.push(['feijoada', 4])
  const total = pode.reduce((s, [, p]) => s + p, 0)
  let r = sorte() * total
  for (const [k, p] of pode) if ((r -= p) <= 0) return k
  return pode[0]?.[0] ?? null
}

async function imprimir(quem: string, unidadeId: string, chave: string, data: string, lote: string, copias: number): Promise<void> {
  const s = (await analiseServidor(db, pratos[chave]!.dados.id))!
  const ap = (await aprovacoes(db))[s.prato.id]!
  const modelo = MODELOS_PADRAO.find((m) => m.id === (SOBREMESAS.has(chave) ? 'rotulo-60' : 'rotulo-100'))!
  const padrao = {
    nome: s.prato.nome, pesoLiquido: `${numero(s.analise.conteudo!, 0)} ${s.analise.unidade}`, ingredientes: s.analise.ingredientes,
    lote, fabricacao: data, validade: somarDias(data, VALIDADE[chave] ?? 3),
  }
  await chamar(quem, 'POST', '/api/impressoes', { pratoId: s.prato.id, versaoId: ap.versaoId, unidadeId, modelo, padrao, campos: { ...padrao, copias }, formato: 'pdf' })
}

/** Uma manhã de produção: quem imprime, onde e quantas. */
function agendarDia(atras: number): void {
  const ds = semana(atras)
  const turnos: [string, string, number][] = []
  if (ds >= 1 && ds <= 5) turnos.push(['rafael', 'central', entre(3, 6)], ['joana', 'centro', entre(1, 3)])
  if (ds === 6) turnos.push(['rafael', 'shopping', entre(1, 3)], ['joana', 'centro', entre(0, 1)])
  if (ds === 0) turnos.push(['rafael', 'shopping', entre(0, 1)])
  if (ds >= 1 && ds <= 5 && sorte() < 0.15) turnos.push(['ana', 'central', 1])
  for (const [quem, unidade, n] of turnos) {
    const usados = new Set<string>()
    let minuto = quem === 'joana' ? 8 * 60 + entre(0, 40) : 6 * 60 + 30 + entre(0, 30)
    for (let k = 0; k < n; k++) {
      const chave = sortearPrato(atras, usados)
      if (!chave) break
      usados.add(chave)
      minuto += entre(6, 35)
      const data = dia(atras)
      const lote = `L${data.slice(2).replace(/-/g, '')}${unidade === 'central' ? '' : unidade === 'centro' ? 'C' : 'S'}`
      const copias = SOBREMESAS.has(chave) ? entre(6, 20) : SALADAS.has(chave) ? entre(4, 12) : entre(8, 30)
      // Etiqueta de hoje só entra se a hora já passou.
      if (new Date(`${data}T${hora(minuto)}:00-03:00`).getTime() > inicio - 60e3) break
      em(atras, hora(minuto), () => imprimir(quem, unidade, chave, data, lote, copias))
    }
  }
}

// ---------- Cardápios ----------
const MOSTRAR = { ...MOSTRAR_PADRAO, imagens: false }
const secao = (titulo: string, chaves: string[], destaque = ''): Cardapio['secoes'][number] =>
  ({ id: crypto.randomUUID(), titulo, itens: chaves.map((k) => ({ pratoId: pratos[k]!.dados.id, destaque: k === destaque })) })
const cardapios: Record<string, Doc<Cardapio>> = {}

function almoco(sobremesas: string[]): Cardapio {
  return {
    id: cardapios.almoco?.dados.id ?? crypto.randomUUID(), nome: 'Almoço executivo', tipo: 'executivo', formato: 'a4', pedido: '',
    titulo: 'Almoço executivo', subtitulo: 'De segunda a sábado, das 11h30 às 15h', rodape: 'Marmitas preparadas todas as manhãs na nossa cozinha central. Peça no balcão ou pelo WhatsApp (11) 4000-0000.',
    mostrar: { ...MOSTRAR, imagens: true },
    secoes: [
      secao('Pratos principais', ['frango', 'salmao', 'coxao', 'strogonoff', 'escondidinho', 'feijoada', 'sopa'], 'frango'),
      secao('Saladas', ['graoDeBico', 'folhas']),
      secao('Sobremesas', sobremesas),
    ],
    layout: { ...LAYOUT_PADRAO, id: 'destaque', nome: 'Prato do dia em destaque', modelo: 'destaque', imagens: true, logo: 'grande', alinhamento: 'centro', separador: 'pontilhado', densidade: 'compacto' },
    opcoes: [], codigo: 'almocoexecutivo', arquivado: false,
  }
}
const doces = (): Cardapio => ({
  id: crypto.randomUUID(), nome: 'Doces da casa', tipo: 'outro', formato: 'tv', pedido: '',
  titulo: 'Doces da casa', subtitulo: 'Feitos aqui, todos os dias', rodape: 'Peça junto com a sua marmita.',
  mostrar: { ...MOSTRAR, kcal: true, porcao: true, imagens: true },
  secoes: [secao('Sobremesas', ['pudim', 'mousse', 'brownie'], 'brownie')],
  layout: { ...LAYOUT_PADRAO, id: 'cartoes', nome: 'Cartões com foto', modelo: 'cartoes', colunas: 3, imagens: true, logo: 'grande', alinhamento: 'centro', separador: 'linha', densidade: 'arejado' },
  opcoes: [], codigo: 'docesdacasa', arquivado: false,
})
async function salvarCardapio(chave: string, c: Cardapio): Promise<void> {
  const r = await chamar<{ doc: Doc<Cardapio> }>('ana', 'PUT', `/api/cardapios/${c.id}`, { dados: c, rev: cardapios[chave]?.rev ?? 0 })
  cardapios[chave] = r.doc
}
const publicar = async (chave: string): Promise<void> => void await chamar('ana', 'POST', `/api/cardapios/${cardapios[chave]!.dados.id}/publicar`)

// ---------- A história ----------
async function montar(): Promise<void> {
  em(45, '08:10', async () => {
    // O apelido sai do nome da empresa: ela nasce "demo" e ganha o nome de verdade logo depois.
    const cad = await chamar<{ empresaAtual: { apelido: string } }>('ana', 'POST', '/api/cadastro', { empresa: APELIDO, nome: 'Ana Ribeiro', login: 'ana', senha: SENHA, rt: true, exemplos: true })
    if (cad.empresaAtual.apelido !== APELIDO) throw new Error(`O apelido saiu ${cad.empresaAtual.apelido}, e não ${APELIDO}.`)
    // A demonstração não vence: fica ativa, sem limite de IA.
    await central.rodar("UPDATE empresas SET situacao = 'ativa', plano = 'interno', teste_ate = NULL WHERE apelido = ?", APELIDO)
    const [eu] = (await chamar<{ id: string; login: string }[]>('ana', 'GET', '/api/usuarios')).filter((u) => u.login === `ana@${APELIDO}`)
    await chamar('ana', 'PUT', `/api/usuarios/${eu!.id}`, { nome: 'Ana Ribeiro', login: `ana@${APELIDO}`, perfis: ['admin', 'rt'], unidades: [], ativo: true })
    await chamar('ana', 'PUT', '/api/unidades', UNIDADES)
    for (const u of EQUIPE) await chamar('ana', 'PUT', `/api/usuarios/${crypto.randomUUID()}`, { ...u, senha: SENHA, ativo: true })
    for (const u of EQUIPE) await entrar(u.login)
  })
  em(45, '08:40', async () => {
    await chamar('ana', 'PUT', '/api/empresa', { nome: 'Bistrô Sabor da Terra', cmvPadrao: 0.35, parametros: PARAMETROS_PADRAO })
  })
  em(44, '09:15', async () => { for (const k of Object.keys(INGREDIENTES)) if (k !== 'lasanha' && k !== 'acem') await prepararIngrediente(k) })
  em(44, '14:20', async () => { for (const k of Object.keys(ing)) await lancarPrecos(k, 44) })

  // Os três pratos que vieram de exemplo são revistos; os outros são criados.
  const exemplos = async (): Promise<Record<string, Doc<Prato>>> => {
    const e = await chamar<{ pratos: Doc<Prato>[] }>('ana', 'GET', '/api/estado')
    const por = (ini: string) => e.pratos.find((p) => p.dados.nome.startsWith(ini)) ?? null
    return { salmao: por('Salmão')!, coxao: por('Cochão')!, pudim: por('Pudim')! }
  }
  for (const [k, d] of PRATOS.entries()) {
    em(d.criado, hora(10 * 60 + 5 + k * 11), async () => {
      const ex = ['salmao', 'coxao', 'pudim'].includes(d.chave) ? (await exemplos())[d.chave]! : null
      if (d.chave === 'lasanha') { await prepararIngrediente('lasanha'); await prepararIngrediente('acem'); await lancarPrecos('lasanha', 2); await lancarPrecos('acem', 2) }
      await criarPrato(d, ex)
    })
    if (d.aprovado !== null) {
      em(d.aprovado, hora(15 * 60 + 10 + k * 13), () => aprovar(d.chave))
      em(d.aprovado - (d.aprovado > 30 ? 1 : 0), hora(17 * 60 + 40 + k * 4), () => validarPreco(d.chave))
      em(Math.min(d.aprovado, 30), hora(9 * 60 + 15 + k * 6), async () => {
        if (barrarAlegacao(d.descricao)) throw new Error(`Descrição barrada: ${d.descricao}`)
        await chamar('ana', 'PUT', `/api/vitrine/${pratos[d.chave]!.dados.id}`, { descricao: d.descricao, descricaoIa: false, imagemId: await fotoDe(d.chave) })
      })
    } else {
      em(d.criado, hora(10 * 60 + 35 + k * 11), async () => { await chamar('ana', 'PUT', `/api/vitrine/${pratos[d.chave]!.dados.id}`, { descricao: d.descricao, descricaoIa: false, imagemId: await fotoDe(d.chave) }) })
    }
  }

  /** Foto do prato, se existir em scripts/demo-fotos/<chave>.jpg (imagens geradas para a demonstração). */
  async function fotoDe(chave: string): Promise<string | null> {
    const caminho = fileURLToPath(new URL(`demo-fotos/${chave}.jpg`, import.meta.url))
    if (!existsSync(caminho)) return null
    const f = new FormData()
    f.append('arquivo', new File([readFileSync(caminho)], `${chave}.jpg`, { type: 'image/jpeg' }))
    return (await chamar<{ id: string }>('ana', 'POST', '/api/arquivos', f)).id
  }

  // Notas de compra novas: alguns preços mudam (o preço de venda praticado não muda).
  em(23, '09:30', async () => { for (const k of Object.keys(ing)) await lancarPrecos(k, 23) })
  em(16, '09:30', async () => { for (const k of Object.keys(ing)) await lancarPrecos(k, 16) })

  // O strogonoff ganhou salsinha e menos creme de leite: versão 2.
  em(18, '15:00', async () => {
    await recarregar('strogonoff')
    const p = structuredClone(pratos.strogonoff!.dados)
    const creme = p.itens.find((i) => i.ref.id === ing.creme!.dados.id)!
    creme.qtd = 40
    p.itens.push({ id: crypto.randomUUID(), ref: { tipo: 'ingrediente', id: ing.salsa!.dados.id }, qtd: 3, unidade: 'g', estado: 'cru', fator: 1, preparo: '' })
    pratos.strogonoff = await chamar<Doc<Prato>>('ana', 'PUT', `/api/pratos/${p.id}`, { dados: p, rev: pratos.strogonoff!.rev })
  })
  em(18, '15:40', () => aprovar('strogonoff'))

  // A carne seca subiu depois da validação: o CMV do escondidinho passa da meta e o Início avisa.
  em(5, '10:15', () => lancarPrecos('carneSeca', 5))

  em(33, '10:00', async () => {
    const f = new FormData()
    f.append('arquivo', new File([LOGO], 'logo-sabor-da-terra.svg', { type: 'image/svg+xml' }))
    const logo = await chamar<{ id: string }>('ana', 'POST', '/api/arquivos', f)
    await chamar('ana', 'PUT', '/api/identidade', { logoId: logo.id, logoTipo: null, cores: CORES, fonteTitulo: 'fraunces', fonteTexto: 'archivo', estilo: 'rustico' })
  })
  em(28, '15:30', () => salvarCardapio('almoco', almoco(['pudim'])))
  em(27, '09:00', () => publicar('almoco'))
  em(10, '14:00', async () => { await salvarCardapio('doces', doces()); await publicar('doces') })
  em(7, '16:20', () => salvarCardapio('almoco', almoco(['pudim', 'mousse', 'brownie'])))
  em(6, '09:00', () => publicar('almoco'))

  for (let atras = 40; atras >= 0; atras--) agendarDia(atras)

  eventos.sort((a, b) => a.em - b.em)
  for (const e of eventos) {
    const desde = new Date().toISOString()
    await e.f()
    await datar(desde, e.em)
  }
}

await montar()

// ---------- Resumo ----------
const linhas = await Promise.all(PRATOS.map(async (d) => {
  const s = (await analiseServidor(db, pratos[d.chave]!.dados.id))!
  const c = s.analise.custo
  const venda = c.praticado ?? c.sugerido
  const ap = (await aprovacoes(db))[s.prato.id]
  return [
    s.prato.nome.padEnd(42), `${numero(s.analise.conteudo ?? 0, 0)} g`.padStart(6), `custo ${numero(c.total ?? 0, 2)}`.padEnd(12), `venda ${numero(venda ?? 0, 2)}`.padEnd(12),
    `CMV ${venda && c.total ? numero((c.total / venda) * 100, 1) : '?'}%`.padEnd(10), s.analise.completo ? 'completo' : 'INCOMPLETO',
    ap ? (ap.assinatura === s.assinatura ? `aprovado v${ap.numero}` : 'MUDOU') : 'esperando o RT', s.analise.lupas.length ? `lupa ${s.analise.lupas.join(', ')}` : '',
  ].join('  ')
}))
const n = async (sql: string): Promise<number> => Number((await db.um<{ n: number }>(sql))!.n)
console.log(linhas.join('\n'))
console.log(`\n${await n('SELECT COUNT(*) n FROM impressoes')} impressões, ${await n('SELECT SUM(copias) n FROM impressoes')} etiquetas, ${await n('SELECT COUNT(*) n FROM versoes')} aprovações, ${await n('SELECT COUNT(*) n FROM precos_validados')} preços validados, ${await n('SELECT COUNT(*) n FROM auditoria')} alterações.`)
console.log(`Base pronta: restaurante ${APELIDO} em ${pastaArquivos}. Logins: ana@${APELIDO}, carlos@${APELIDO}, joana@${APELIDO}, rafael@${APELIDO}. Senha de todos: ${SENHA}.`)
await pool.end()
