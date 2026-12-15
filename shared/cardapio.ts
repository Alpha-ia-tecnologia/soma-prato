import { z } from 'zod'
import type { Analise } from './analise.ts'
import { numero } from './arredondar.ts'
import { nomeAlergenico, type AlergenicoId } from './norma.ts'
import type { Prato } from './tipos.ts'

/**
 * Cardápio (RF-72 a RF-81). A IA escolhe textos, seções e um layout dentro destes esquemas;
 * nome, preço e nutrição vêm só da versão aprovada e do preço validado (RF-76, RF-78, RF-83).
 */

// ---------- Formatos, fontes e estilos ----------
export const FORMATOS = {
  a4: { nome: 'A4 impresso', w: 794, h: 1123, mm: [210, 297] as [number, number] },
  a3: { nome: 'A3 impresso', w: 1123, h: 1587, mm: [297, 420] as [number, number] },
  tv: { nome: 'Tela de TV', w: 1920, h: 1080, mm: null },
  instagram: { nome: 'Instagram', w: 1080, h: 1350, mm: null },
  delivery: { nome: 'Delivery', w: 1080, h: null, mm: null },
} as const
export type Formato = keyof typeof FORMATOS
export const IDS_FORMATO = Object.keys(FORMATOS) as [Formato, ...Formato[]]

export const TIPOS_CARDAPIO = [
  ['executivo', 'Almoço executivo'], ['fit', 'Marmitas fit'], ['semanal', 'Semanal'], ['outro', 'Outro'],
] as const
export type TipoCardapio = (typeof TIPOS_CARDAPIO)[number][0]

export const FONTES = {
  fraunces: { nome: 'Fraunces (serifa)', css: "'Fraunces Variable', Georgia, serif" },
  archivo: { nome: 'Archivo (moderna)', css: "'Archivo Variable', Arial, sans-serif" },
  arimo: { nome: 'Arimo (neutra)', css: "Arimo, Arial, sans-serif" },
  caveat: { nome: 'Caveat (manuscrita)', css: "Caveat, 'Comic Sans MS', cursive" },
} as const
export type Fonte = keyof typeof FONTES
const IDS_FONTE = Object.keys(FONTES) as [Fonte, ...Fonte[]]

export const ESTILOS = { classico: 'Clássico', moderno: 'Moderno', rustico: 'Rústico', minimalista: 'Minimalista' } as const
export type Estilo = keyof typeof ESTILOS
const IDS_ESTILO = Object.keys(ESTILOS) as [Estilo, ...Estilo[]]

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use uma cor em hexadecimal, como #4A1D48.')
export const CoresZ = z.object({ fundo: hex, texto: hex, destaque: hex, apoio: hex })
export type Cores = z.infer<typeof CoresZ>

export const IdentidadeZ = z.object({
  logoId: z.string().max(60).nullable(),
  logoTipo: z.string().max(40).nullable(),
  cores: CoresZ,
  fonteTitulo: z.enum(IDS_FONTE),
  fonteTexto: z.enum(IDS_FONTE),
  estilo: z.enum(IDS_ESTILO),
})
export type Identidade = z.infer<typeof IdentidadeZ>
export const IDENTIDADE_PADRAO: Identidade = {
  logoId: null, logoTipo: null,
  cores: { fundo: '#FBF8F1', texto: '#2A211C', destaque: '#8C3B2E', apoio: '#5B6B4E' },
  fonteTitulo: 'fraunces', fonteTexto: 'archivo', estilo: 'classico',
}

// ---------- Layout: o que a IA pode escolher ----------
export const MODELOS_LAYOUT = { lista: 'Lista com preços alinhados', colunas: 'Colunas', cartoes: 'Cartões com foto', destaque: 'Um prato em destaque' } as const
export const LayoutZ = z.object({
  id: z.string().min(1).max(60),
  nome: z.string().trim().min(1).max(60),
  modelo: z.enum(['lista', 'colunas', 'cartoes', 'destaque']),
  colunas: z.number().int().min(1).max(3),
  logo: z.enum(['pequeno', 'medio', 'grande']),
  alinhamento: z.enum(['esquerda', 'centro']),
  fundo: z.enum(['claro', 'escuro', 'cor']),
  separador: z.enum(['nenhum', 'linha', 'pontilhado']),
  densidade: z.enum(['arejado', 'normal', 'compacto']),
  imagens: z.boolean(),
})
export type Layout = z.infer<typeof LayoutZ>
export const LAYOUT_PADRAO: Layout = {
  id: 'padrao', nome: 'Lista clássica', modelo: 'lista', colunas: 1, logo: 'medio', alinhamento: 'centro', fundo: 'claro', separador: 'pontilhado', densidade: 'normal', imagens: false,
}

export const MostrarZ = z.object({
  preco: z.boolean(), porcao: z.boolean(), kcal: z.boolean(), proteinas: z.boolean(),
  alergenicos: z.boolean(), selos: z.boolean(), descricao: z.boolean(), imagens: z.boolean(),
})
export type Mostrar = z.infer<typeof MostrarZ>
export const MOSTRAR_PADRAO: Mostrar = { preco: true, porcao: true, kcal: true, proteinas: false, alergenicos: true, selos: true, descricao: true, imagens: false }
export const NOME_MOSTRAR: Record<keyof Mostrar, string> = {
  preco: 'Preço', porcao: 'Peso da porção', kcal: 'Kcal por porção', proteinas: 'Proteínas por porção',
  alergenicos: 'Ícones de alergênicos', selos: 'Selos sem glúten e sem lactose', descricao: 'Descrição', imagens: 'Fotos e ilustrações',
}

const texto = (max: number) => z.string().trim().max(max)
export const CardapioZ = z.object({
  id: z.string().min(1).max(60),
  nome: texto(120).min(1),
  tipo: z.enum(['executivo', 'fit', 'semanal', 'outro']),
  formato: z.enum(IDS_FORMATO),
  pedido: texto(2000),
  titulo: texto(120),
  subtitulo: texto(200),
  rodape: texto(300),
  mostrar: MostrarZ,
  secoes: z.array(z.object({
    id: z.string().min(1).max(60),
    titulo: texto(80),
    itens: z.array(z.object({ pratoId: z.string().min(1).max(60), destaque: z.boolean() })).max(80),
  })).max(20),
  layout: LayoutZ,
  opcoes: z.array(LayoutZ).max(3),
  /** Parte do endereço público (/cardapio/<codigo>). */
  codigo: z.string().regex(/^[a-z0-9]{8,24}$/),
  arquivado: z.boolean(),
})
export type Cardapio = z.infer<typeof CardapioZ>

export const novoCardapio = (id: string, codigo: string, tipo: TipoCardapio, formato: Formato): Cardapio => ({
  id, nome: `${TIPOS_CARDAPIO.find((t) => t[0] === tipo)![1]} (${FORMATOS[formato].nome})`, tipo, formato, pedido: '',
  titulo: TIPOS_CARDAPIO.find((t) => t[0] === tipo)![1], subtitulo: '', rodape: '',
  mostrar: { ...MOSTRAR_PADRAO, imagens: formato === 'instagram' || formato === 'delivery' || formato === 'tv' },
  secoes: [], layout: LAYOUT_PADRAO, opcoes: [], codigo, arquivado: false,
})

// ---------- Vitrine: descrição e imagem de cada prato, comuns a todos os cardápios ----------
export type Vitrine = { pratoId: string; descricao: string; descricaoIa: boolean; imagemId: string | null; imagemIa: boolean; atualizado: string; por: string }
export type Validacao = { preco: number; custo: number | null; cmv: number | null; por: string; em: string }

/** Versão aprovada como o servidor guarda (o custo não entra no snapshot). */
export type VersaoAprovada = { numero: number; snapshot: { prato: Prato; analise: Omit<Analise, 'custo'> } }

export type Fontes = {
  pratos: Map<string, Prato>
  versao: (pratoId: string) => VersaoAprovada | null
  validacao: (pratoId: string) => Validacao | null
  vitrine: (pratoId: string) => Vitrine | null
  /** Preço de venda atual (praticado ou sugerido), para saber se a validação ainda vale. */
  precoAtual: (pratoId: string) => number | null
}

export type ItemPronto = {
  pratoId: string; nome: string; descricao: string; descricaoIa: boolean
  preco: number; porcao: string; kcal: number | null; proteinas: number | null
  alergenicos: AlergenicoId[]; semGluten: boolean; semLactose: boolean
  imagem: { id: string; ia: boolean } | null; destaque: boolean
  /** Versão da tabela usada. */
  versao: number
}
export type Pendente = { pratoId: string; nome: string; motivo: string }
export type CardapioPronto = {
  empresa: string; titulo: string; subtitulo: string; rodape: string
  formato: Formato; layout: Layout; identidade: Identidade; mostrar: Mostrar
  secoes: { id: string; titulo: string; itens: ItemPronto[] }[]
  pendentes: Pendente[]
}

const LIMITE_LACTOSE = 0.1

/** Avisos de algo que mudou depois da validação ou da aprovação, mas não impede o prato de sair. */
export function situacaoPrato(pratoId: string, f: Fontes): { ok: true; avisos: string[] } | { ok: false; motivo: string } {
  const p = f.pratos.get(pratoId)
  if (!p || p.arquivado) return { ok: false, motivo: 'O prato foi arquivado ou excluído.' }
  if (p.tipo !== 'prato') return { ok: false, motivo: 'Preparações próprias não entram no cardápio.' }
  const v = f.versao(pratoId)
  if (!v) return { ok: false, motivo: 'A tabela ainda não foi aprovada pelo RT.' }
  const val = f.validacao(pratoId)
  if (!val) return { ok: false, motivo: 'O preço de venda ainda não foi validado pelo gestor.' }
  const avisos: string[] = []
  const atual = f.precoAtual(pratoId)
  if (atual !== null && Math.abs(atual - val.preco) > 0.004) avisos.push('O preço mudou depois da validação: o cardápio usa o último preço validado.')
  return { ok: true, avisos }
}

export function itemPronto(pratoId: string, destaque: boolean, f: Fontes): ItemPronto | null {
  if (!situacaoPrato(pratoId, f).ok) return null
  const v = f.versao(pratoId)!
  const a = v.snapshot.analise
  const linha = (k: string): number | null => a.tabela?.linhas.find((l) => l.chave === k)?.porPorcao ?? null
  const vit = f.vitrine(pratoId)
  return {
    pratoId,
    nome: v.snapshot.prato.nome,
    descricao: vit?.descricao ?? '',
    descricaoIa: vit?.descricaoIa ?? false,
    preco: f.validacao(pratoId)!.preco,
    porcao: a.porcao ? `${numero(a.porcao.qtd, 0)} ${a.unidade}` : '',
    kcal: linha('energia'),
    proteinas: linha('proteinas'),
    alergenicos: [...a.alergenicos.contem, ...a.alergenicos.derivados],
    semGluten: a.advertencias.gluten === 'NÃO CONTÉM GLÚTEN',
    // "Sem lactose" pela RDC 136/2017: até 100 mg por 100 g, com a lactose conhecida de todos os ingredientes.
    semLactose: a.lactose100 !== null && a.lactose100 <= LIMITE_LACTOSE,
    imagem: vit?.imagemId ? { id: vit.imagemId, ia: vit.imagemIa } : null,
    destaque,
    versao: v.numero,
  }
}

export function montarCardapio(c: Cardapio, f: Fontes, identidade: Identidade, empresa: string): CardapioPronto {
  const pendentes: Pendente[] = []
  const secoes = c.secoes.map((s) => ({
    id: s.id, titulo: s.titulo,
    itens: s.itens.flatMap((i) => {
      const it = itemPronto(i.pratoId, i.destaque, f)
      if (!it) {
        const st = situacaoPrato(i.pratoId, f)
        pendentes.push({ pratoId: i.pratoId, nome: f.pratos.get(i.pratoId)?.nome ?? 'Prato excluído', motivo: st.ok ? '' : st.motivo })
        return []
      }
      return [it]
    }),
  }))
  return { empresa, titulo: c.titulo, subtitulo: c.subtitulo, rodape: c.rodape, formato: c.formato, layout: c.layout, identidade, mostrar: c.mostrar, secoes, pendentes }
}

/** Pratos que podem entrar num cardápio (aprovados e com preço validado). */
export const pratosElegiveis = (f: Fontes): Prato[] => [...f.pratos.values()].filter((p) => situacaoPrato(p.id, f).ok)

// ---------- O que mudou desde a publicação (RF-79) ----------
export type Mudanca = { pratoId: string; nome: string; campos: string[] }
export function mudancas(publicado: CardapioPronto, atual: CardapioPronto): Mudanca[] {
  const itens = (c: CardapioPronto): Map<string, ItemPronto> => new Map(c.secoes.flatMap((s) => s.itens.map((i) => [i.pratoId, i] as const)))
  const antes = itens(publicado)
  const agora = itens(atual)
  const r: Mudanca[] = []
  for (const [id, a] of antes) {
    const b = agora.get(id)
    if (!b) { r.push({ pratoId: id, nome: a.nome, campos: ['saiu do cardápio'] }); continue }
    const campos: string[] = []
    if (Math.abs(a.preco - b.preco) > 0.004) campos.push('preço')
    if (a.nome !== b.nome) campos.push('nome')
    if (a.porcao !== b.porcao) campos.push('porção')
    if (a.kcal !== b.kcal) campos.push('kcal')
    if (a.proteinas !== b.proteinas) campos.push('proteínas')
    if (a.alergenicos.join() !== b.alergenicos.join()) campos.push('alergênicos')
    if (a.semGluten !== b.semGluten || a.semLactose !== b.semLactose) campos.push('selos')
    if (a.versao !== b.versao && !campos.length) campos.push(`tabela (versão ${b.versao})`)
    if (campos.length) r.push({ pratoId: id, nome: b.nome, campos })
  }
  for (const [id, b] of agora) if (!antes.has(id)) r.push({ pratoId: id, nome: b.nome, campos: ['entrou no cardápio'] })
  return r
}

// ---------- Descrições: sem alegações (RF-75) ----------
const PROIBIDOS: [RegExp, string][] = [
  [/saud[aá]ve(l|is)|saude|saúde/i, 'promessa de saúde'],
  [/\bfit\b|\blight\b|\bdiet\b|\bzero\b|\bdetox\b|funcional|nutritiv/i, 'alegação nutricional'],
  [/emagre|perder peso|queima|metabolismo|imunidade|imunológic|previne|prevenir|cura|combate|anti.?inflamat|antioxidant|colesterol|glicemi|diabet|press[aã]o/i, 'promessa de saúde'],
  [/rico em|rica em|fonte de|alto teor|baixo teor|reduzido em|sem a[cç][uú]car|sem gordura|sem s[oó]dio|sem sal|sem lactose|sem gl[uú]ten|integral e leve|leve e|proteic|muita prote[ií]na|pouca caloria|baixa caloria|poucas calorias|calorias/i, 'alegação nutricional'],
  [/natural|org[aâ]nic|artesanal sem/i, 'alegação que exige comprovação'],
]
/** Motivo pelo qual a descrição não pode ir para o cardápio, ou `null` se pode. */
export function barrarAlegacao(texto: string): string | null {
  for (const [re, motivo] of PROIBIDOS) {
    const m = texto.match(re)
    if (m) return `"${m[0]}" é ${motivo}. Os selos e a tabela já mostram o que o prato atende.`
  }
  return null
}

// ---------- Alergênicos por ícone ----------
export const GRUPO_ALERGENICO: Record<AlergenicoId, 'cereais' | 'leite' | 'ovo' | 'peixe' | 'crustaceos' | 'soja' | 'amendoim' | 'castanhas' | 'latex'> = {
  trigo: 'cereais', centeio: 'cereais', cevada: 'cereais', aveia: 'cereais', crustaceos: 'crustaceos', ovo: 'ovo', peixe: 'peixe',
  amendoim: 'amendoim', soja: 'soja', leite: 'leite', amendoa: 'castanhas', avela: 'castanhas', 'castanha-de-caju': 'castanhas',
  'castanha-do-para': 'castanhas', macadamia: 'castanhas', nozes: 'castanhas', peca: 'castanhas', pistache: 'castanhas', pinoli: 'castanhas',
  castanhas: 'castanhas', latex: 'latex',
}
export const NOME_GRUPO: Record<(typeof GRUPO_ALERGENICO)[AlergenicoId], string> = {
  cereais: 'Glúten (cereais)', leite: 'Leite', ovo: 'Ovo', peixe: 'Peixe', crustaceos: 'Crustáceos', soja: 'Soja', amendoim: 'Amendoim', castanhas: 'Castanhas', latex: 'Látex',
}
export const gruposAlergenicos = (ids: AlergenicoId[]): (keyof typeof NOME_GRUPO)[] => [...new Set(ids.map((i) => GRUPO_ALERGENICO[i]))]
export const nomesAlergenicos = (ids: AlergenicoId[]): string => ids.map(nomeAlergenico).join(', ')

export const precoBR = (v: number): string => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
