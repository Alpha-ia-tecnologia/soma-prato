// Acha as fichas que entraram por planilha com peso ou preço errado, sem alterar nada.
//
// Até dezembro de 2026, o app lia 0.125 (como o Excel guarda 0,125) como 125, e ignorava a unidade que só estava no
// título da coluna. Aqui a planilha original de cada importação é lida dos dois jeitos, o antigo e o de hoje, e o valor
// antigo é procurado na ficha: se ainda está lá, está errado; se alguém já corrigiu, não aparece.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { numero } from '../../shared/arredondar.ts'
import { pontuar } from '../../shared/busca.ts'
import { precoAtual } from '../../shared/calculo.ts'
import { converterMedida } from '../../shared/medidas.ts'
import { aplicarMapeamento, assinaturaCabecalho, lerCsv, lerXlsx, sugerirMapeamento, type LinhaPlanilha, type Mapeamento } from '../../shared/planilha.ts'
import { unidadeGrande, type Ingrediente, type Prato, type PrecoCompra, type Unidade } from '../../shared/tipos.ts'
import { lerDocs, type Banco } from '../db.ts'
import { mapeamentos } from '../entrada.ts'

export type Peso = { qtd: number; unidade: Unidade }
export type PrecoLido = { valor: number; tamanho: number; unidade: Unidade }
type Troca<T> = { antes: T; certo: T }
export type Diferenca = { produto: string; peso: Troca<Peso> | null; preco: Troca<PrecoLido> | null }

/** `produto` e `certo` ficam nulos quando não há o arquivo original para comparar. */
type Achado<T> = { ingrediente: string; produto: string | null; antes: T; certo: T | null }
export type FichaSuspeita = {
  id: string; nome: string; arquivada: boolean; aprovada: boolean; semOriginal: boolean
  arquivos: { nome: string; em: string }[]
  pesos: Achado<Peso>[]
  /** `emUso`: é o preço que entra no custo hoje. `mesmoCusto`: valor e tamanho erraram juntos, e o custo por quilo saiu certo. */
  precos: (Achado<PrecoLido> & { emUso: boolean; mesmoCusto: boolean })[]
}
export type Restaurante = { nome: string; apelido: string; importadas: number; semOriginal: number; fichas: FichaSuspeita[]; erro: string | null }

// ---------- As duas leituras ----------
/** Como o app lia os números antes da correção. Não corrigir: é a cópia do erro que se procura. */
function numeroAntigo(s: string): number | null {
  const m = s.replace(/r\$\s*/i, '').trim().match(/^-?[\d.,]+/)
  if (!m) return null
  let t = m[0]
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.')
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '')
  const v = Number(t)
  return Number.isFinite(v) ? v : null
}
function leituraAntiga(linhas: string[][], m: Mapeamento): LinhaPlanilha[] {
  return linhas.map((l) => {
    const qtdTexto = m.qtd === null ? '' : (l[m.qtd] ?? '')
    return {
      produto: (l[m.produto] ?? '').trim(),
      qtd: numeroAntigo(qtdTexto),
      unidade: (m.unidade === null ? '' : (l[m.unidade] ?? '')).trim() || qtdTexto.replace(/^[\s\d.,]+/, '').trim(),
      preco: m.preco === null ? null : numeroAntigo(l[m.preco] ?? ''),
      texto: '',
    }
  }).filter((x) => x.produto)
}

/** O que a conferência da importação grava na receita e no preço de compra para uma linha lida. */
function pesoGravado(l: LinhaPlanilha): Peso | null {
  if (l.qtd === null) return null
  const c = l.unidade ? converterMedida(l.qtd, l.unidade) : null
  return c ? { qtd: c.qtd, unidade: c.unidade } : { qtd: l.qtd, unidade: 'g' }
}
function precoGravado(l: LinhaPlanilha): PrecoLido | null {
  const c = l.preco === null ? null : converterMedida(l.qtd ?? 1, l.unidade || 'un')
  return c ? { valor: l.preco!, tamanho: c.qtd, unidade: c.unidade } : null
}

const perto = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))
const emBase = (qtd: number, u: Unidade): number => (unidadeGrande(u) ? qtd * 1000 : qtd)
const familia = (u: Unidade): string => (u === 'kg' ? 'g' : u === 'L' ? 'ml' : u)
const mesmoPeso = (a: Peso, b: Peso): boolean => familia(a.unidade) === familia(b.unidade) && perto(emBase(a.qtd, a.unidade), emBase(b.qtd, b.unidade))
const mesmoCusto = (a: PrecoLido, b: PrecoLido): boolean =>
  familia(a.unidade) === familia(b.unidade) && perto(a.valor * emBase(b.tamanho, b.unidade), b.valor * emBase(a.tamanho, a.unidade))

/** As linhas da planilha que o app lia de um jeito e hoje lê de outro. */
export function compararPlanilha(bytes: Uint8Array, tipo: string, lembrados: Record<string, Mapeamento>): Diferenca[] {
  const csv = tipo === 'text/csv'
  const hoje = csv ? lerCsv(new TextDecoder().decode(bytes)) : lerXlsx(bytes)
  const antes = csv ? hoje : lerXlsx(bytes, (bruto) => bruto)
  // Cabeçalho e colunas escolhidos como na tela de importação (src/telas/prato/Entrada.tsx), com o mesmo limite de 200 linhas.
  const inicio = Math.max(0, hoje.slice(0, 10).findIndex((l) => sugerirMapeamento(l)))
  const cab = hoje[inicio] ?? []
  const m = lembrados[assinaturaCabecalho(cab)] ?? sugerirMapeamento(cab) ?? { produto: 0, qtd: null, unidade: null, preco: null }
  const velhas = leituraAntiga(antes.slice(inicio + 1), m).slice(0, 200)
  const novas = aplicarMapeamento(hoje.slice(inicio + 1), m, cab).slice(0, 200)
  return novas.flatMap((nova, i) => {
    const velha = velhas[i]!
    const peso = { antes: pesoGravado(velha), certo: pesoGravado(nova) }
    const preco = { antes: precoGravado(velha), certo: precoGravado(nova) }
    const d: Diferenca = {
      produto: nova.produto,
      peso: peso.antes && peso.certo && !mesmoPeso(peso.antes, peso.certo) ? (peso as Troca<Peso>) : null,
      preco: preco.antes && preco.certo && !(perto(preco.antes.valor, preco.certo.valor) && mesmoCusto(preco.antes, preco.certo)) ? (preco as Troca<PrecoLido>) : null,
    }
    return d.peso || d.preco ? [d] : []
  })
}

// ---------- Procura nas fichas ----------
const IMPORTADO = 'Ficha importada'
/** Sem o arquivo, só chama atenção o que foge do comum: a leitura errada sempre deu número inteiro. */
const foraDoComum = (qtd: number, u: Unidade): boolean => unidadeGrande(u) && Number.isInteger(qtd) && qtd >= 10

type Base = { ingredientes: Ingrediente[]; nomes: Map<string, string>; precosVistos: Set<string> }

function conferirFicha(p: Prato, difs: Diferenca[], semOriginal: boolean, b: Base): Pick<FichaSuspeita, 'pesos' | 'precos'> {
  const pesos: FichaSuspeita['pesos'] = []
  const precos: FichaSuspeita['precos'] = []
  const itensVistos = new Set<string>()
  const nomeDe = (id: string): string => b.nomes.get(id) ?? 'Ingrediente excluído'
  const daFicha = new Set(p.itens.map((i) => i.ref.id))
  const melhor = <T>(xs: T[], pontos: (x: T) => number): T | undefined => xs.reduce<T | undefined>((m, x) => (m === undefined || pontos(x) > pontos(m) ? x : m), undefined)
  const anotarPreco = (ing: Ingrediente, x: PrecoCompra, produto: string | null, certo: PrecoLido | null): void => {
    b.precosVistos.add(x.id)
    const antes = { valor: x.valor, tamanho: x.tamanho, unidade: x.unidade }
    precos.push({ ingrediente: ing.nome, produto, antes, certo, emUso: precoAtual(ing)?.id === x.id, mesmoCusto: certo !== null && mesmoCusto(antes, certo) })
  }

  for (const d of difs) {
    if (d.peso) {
      const { antes, certo } = d.peso
      const i = melhor(p.itens.filter((x) => !itensVistos.has(x.id) && x.qtd !== null && x.unidade === antes.unidade && perto(x.qtd, antes.qtd)), (x) => pontuar(d.produto, nomeDe(x.ref.id)))
      if (i) {
        itensVistos.add(i.id)
        pesos.push({ ingrediente: nomeDe(i.ref.id), produto: d.produto, antes, certo })
      }
    }
    if (d.preco) {
      const { antes, certo } = d.preco
      const iguais = b.ingredientes.flatMap((ing) => ing.precos
        .filter((x) => x.fornecedor === IMPORTADO && !b.precosVistos.has(x.id) && x.unidade === antes.unidade && perto(x.valor, antes.valor) && perto(x.tamanho, antes.tamanho))
        .map((x) => ({ ing, x })))
      const a = melhor(iguais, ({ ing }) => pontuar(d.produto, ing.nome) + (daFicha.has(ing.id) ? 1 : 0))
      if (a) anotarPreco(a.ing, a.x, d.produto, certo)
    }
  }
  if (semOriginal) {
    for (const i of p.itens) {
      if (!itensVistos.has(i.id) && i.qtd !== null && foraDoComum(i.qtd, i.unidade)) pesos.push({ ingrediente: nomeDe(i.ref.id), produto: null, antes: { qtd: i.qtd, unidade: i.unidade }, certo: null })
    }
    for (const ing of b.ingredientes.filter((x) => daFicha.has(x.id))) {
      for (const x of ing.precos) {
        if (x.fornecedor === IMPORTADO && !b.precosVistos.has(x.id) && (foraDoComum(x.tamanho, x.unidade) || (Number.isInteger(x.valor) && x.valor >= 1000))) anotarPreco(ing, x, null, null)
      }
    }
  }
  return { pesos, precos }
}

/** Roda a leitura numa transação em que o próprio Postgres recusa gravar. */
export const semGravar = <T>(db: Banco, f: () => Promise<T>): Promise<T> =>
  db.transacao(async () => {
    await db.exec('SET TRANSACTION READ ONLY')
    return f()
  })

async function conferirRestaurante(db: Banco, pasta: string): Promise<Pick<Restaurante, 'importadas' | 'semOriginal' | 'fichas'>> {
  const pratos = (await lerDocs<Prato>(db, 'prato')).map((d) => d.dados)
  const importados = pratos.filter((p) => p.origens?.some((o) => o.tipo === 'planilha'))
  if (!importados.length) return { importadas: 0, semOriginal: 0, fichas: [] }
  const ingredientes = (await lerDocs<Ingrediente>(db, 'ingrediente')).map((d) => d.dados)
  const lembrados = await mapeamentos(db)
  const tipos = new Map((await db.todos<{ id: string; tipo: string }>('SELECT id, tipo FROM arquivos')).map((a) => [a.id, a.tipo]))
  const aprovadas = new Set((await db.todos<{ prato_id: string }>('SELECT DISTINCT prato_id FROM versoes')).map((v) => v.prato_id))
  const base: Base = { ingredientes, nomes: new Map([...pratos, ...ingredientes].map((x) => [x.id, x.nome])), precosVistos: new Set() }

  /** `null` quando o arquivo não foi guardado, sumiu do disco ou não abre. */
  const comparar = (id: string | null): Diferenca[] | null => {
    const tipo = id && tipos.get(id)
    const caminho = id && join(pasta, id.replace(/[^\w-]/g, ''))
    if (!tipo || !caminho || !existsSync(caminho)) return null
    try { return compararPlanilha(new Uint8Array(readFileSync(caminho)), tipo, lembrados) } catch { return null }
  }

  let semOriginal = 0
  const fichas: FichaSuspeita[] = []
  for (const p of importados) {
    const origens = p.origens!.filter((o) => o.tipo === 'planilha')
    const lidas = origens.map((o) => comparar(o.arquivoId))
    const falta = lidas.includes(null)
    if (falta) semOriginal++
    const achados = conferirFicha(p, lidas.flatMap((x) => x ?? []), falta, base)
    if (!achados.pesos.length && !achados.precos.length) continue
    fichas.push({ id: p.id, nome: p.nome, arquivada: p.arquivado, aprovada: aprovadas.has(p.id), semOriginal: falta, arquivos: origens.map(({ nome, em }) => ({ nome, em })), ...achados })
  }
  return { importadas: importados.length, semOriginal, fichas }
}

/** Todos os restaurantes, um a um. `pasta` é a dos arquivos enviados (ARQUIVOS), com uma subpasta por restaurante. */
export async function conferirPlanilhas(p: Banco, abrir: (esquema: string) => Banco, pasta: string): Promise<Restaurante[]> {
  const empresas = await semGravar(p, () => p.todos<{ id: string; nome: string; apelido: string; esquema: string }>('SELECT id, nome, apelido, esquema FROM empresas ORDER BY nome'))
  const r: Restaurante[] = []
  for (const { id, nome, apelido, esquema } of empresas) {
    const db = abrir(esquema)
    try {
      r.push({ nome, apelido, erro: null, ...(await semGravar(db, () => conferirRestaurante(db, join(pasta, id)))) })
    } catch (e) {
      r.push({ nome, apelido, importadas: 0, semOriginal: 0, fichas: [], erro: e instanceof Error ? e.message : String(e) })
    }
  }
  return r
}

// ---------- Texto ----------
const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`
const peso = (x: Peso): string => `${numero(x.qtd, 3)} ${x.unidade}`
const preco = (x: PrecoLido): string => `${x.valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 3 })} por ${numero(x.tamanho, 3)} ${x.unidade}`
const nomeAchado = (a: { ingrediente: string; produto: string | null }): string => a.ingrediente + (a.produto && a.produto !== a.ingrediente ? ` ("${a.produto}" na planilha)` : '')

function textoDaFicha(f: FichaSuspeita): string[] {
  const l = [`  ${f.nome}${f.arquivada ? ' (arquivada)' : ''}`]
  for (const a of f.arquivos) l.push(`    Veio de ${a.nome}, em ${new Date(a.em).toLocaleDateString('pt-BR')}.`)
  if (f.aprovada) l.push('    Tem tabela aprovada: depois de corrigir, o RT precisa conferir e aprovar de novo.')
  if (f.semOriginal) l.push('    Falta a planilha original: confira à mão.')
  for (const a of f.pesos) l.push(`    Peso de ${nomeAchado(a)}: está ${peso(a.antes)}${a.certo ? `, na planilha é ${peso(a.certo)}` : ''}.`)
  for (const a of f.precos) {
    const nota = a.mesmoCusto ? ' O custo sai certo mesmo assim.' : a.emUso ? ' Este preço entra hoje no custo de todas as fichas com este ingrediente.' : ' Já existe um preço mais novo no lugar dele.'
    l.push(`    Preço de ${nomeAchado(a)}: está ${preco(a.antes)}${a.certo ? `, na planilha é ${preco(a.certo)}` : ''}.${nota}`)
  }
  l.push(`    Abrir no app: /#/prato/${f.id}`)
  return l
}

export function relatorioTexto(rs: Restaurante[]): string {
  const l: string[] = []
  for (const r of rs) {
    if (r.erro) l.push(`${r.nome} (${r.apelido})`, `  Não consegui ler este restaurante: ${r.erro}`, '')
    if (!r.importadas) continue
    l.push(`${r.nome} (${r.apelido})`, `  ${plural(r.importadas, 'ficha veio', 'fichas vieram')} de planilha. ${r.fichas.length ? `${plural(r.fichas.length, 'precisa', 'precisam')} de conferência.` : 'Nenhuma ficha com valor errado.'}`)
    if (r.semOriginal) l.push(`  ${plural(r.semOriginal, 'está', 'estão')} sem a planilha original. Nelas só aparecem pesos de 10 kg ou 10 L para cima e preços de R$ 1.000 para cima; um erro menor pode ter escapado.`)
    l.push('')
    for (const f of r.fichas) l.push(...textoDaFicha(f), '')
  }
  const total = rs.reduce((n, r) => n + r.fichas.length, 0)
  const importadas = rs.reduce((n, r) => n + r.importadas, 0)
  l.push(!importadas ? 'Nenhuma ficha veio de planilha.' : total ? `Total: ${plural(total, 'ficha', 'fichas')} para conferir, de ${plural(importadas, 'importada', 'importadas')}.` : `Nenhuma ficha importada tem valor errado (${plural(importadas, 'conferida', 'conferidas')}).`)
  return l.join('\n')
}
