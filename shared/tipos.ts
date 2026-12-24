import { z } from 'zod'
import { CHAVES_NUTRIENTE, IDS_ALERGENICOS, type Nutriente } from './norma.ts'

export const PERFIS = ['admin', 'rt', 'operador', 'gestor'] as const
export type Perfil = (typeof PERFIS)[number]
/** Quem monta a ficha: receita, ingredientes e respostas. Aprovar a tabela e ajustar valores à mão é só do RT. */
export const EDITA_FICHA: Perfil[] = ['rt', 'admin']
/** Quem muda preço de compra e de venda. */
export const MEXE_NO_PRECO: Perfil[] = ['rt', 'gestor', 'admin']

const texto = (max = 200) => z.string().trim().max(max)
const positivo = z.number().finite().positive()
const naoNegativo = z.number().finite().nonnegative()
const id = z.string().min(1).max(60)

/** Composição: os 10 nutrientes da tabela e a lactose (g). */
export const CHAVES_COMPOSICAO = [...CHAVES_NUTRIENTE, 'lactose'] as const
export type ChaveComposicao = Nutriente | 'lactose'

export const ValorZ = z.object({
  /** `null` = não se sabe. Nunca usar 0 para "não sei". */
  v: naoNegativo.nullable(),
  fonte: texto(200),
  estimado: z.boolean(),
})
export type Valor = z.infer<typeof ValorZ>

export const PrecoZ = z.object({
  id, data: z.iso.date(), fornecedor: texto(120),
  tamanho: positivo, unidade: z.enum(['g', 'kg', 'ml', 'L', 'un']), valor: naoNegativo,
})
export type PrecoCompra = z.infer<typeof PrecoZ>

export const IngredienteZ = z.object({
  id,
  nome: texto().min(1),
  /** Como aparece na lista de ingredientes do rótulo. */
  nomeRotulo: texto().min(1),
  categoria: texto(80),
  base: z.enum(['100g', '100ml']),
  /** A composição é do alimento cru ou já pronto? */
  estado: z.enum(['cru', 'pronto']),
  densidade: positivo.nullable(),
  pesoUnidade: positivo.nullable(),
  composicao: z.object(Object.fromEntries(CHAVES_COMPOSICAO.map((k) => [k, ValorZ])) as Record<ChaveComposicao, typeof ValorZ>),
  /** TACO: o carboidrato inclui a fibra. Rótulo brasileiro: já vem sem ela. */
  carboidratoIncluiFibra: z.boolean(),
  /** Açúcar, mel, melado, xarope e similares. */
  ehAcucar: z.boolean(),
  /** Peso comprado ÷ peso limpo (≥ 1). */
  fatorCorrecao: z.number().finite().min(1).max(20),
  /** Peso pronto ÷ peso cru, por modo de preparo. */
  preparos: z.array(z.object({ nome: texto(60).min(1), fator: positivo.max(20) })).max(20),
  precos: z.array(PrecoZ).max(500),
  alergenicos: z.array(z.object({ id: z.enum(IDS_ALERGENICOS), derivado: z.boolean() })).max(30),
  gluten: z.boolean(),
  /** Alguém conferiu alergênicos e glúten deste ingrediente. */
  conferido: z.boolean(),
  tacoId: z.number().int().nullable(),
  arquivado: z.boolean(),
})
export type Ingrediente = z.infer<typeof IngredienteZ>

export const UNIDADES = ['g', 'kg', 'ml', 'L', 'un'] as const
export type Unidade = (typeof UNIDADES)[number]
/** Quantidade em kg ou litro não chega a mil: o ponto digitado é decimal. */
export const unidadeGrande = (u: Unidade): boolean => u === 'kg' || u === 'L'

export const ItemZ = z.object({
  id,
  ref: z.object({ tipo: z.enum(['ingrediente', 'preparo']), id }),
  qtd: naoNegativo.nullable(),
  unidade: z.enum(UNIDADES),
  /** `null` = ainda não respondido. */
  estado: z.enum(['cru', 'pronto']).nullable(),
  /** Peso pronto ÷ peso cru; `null` = ainda não respondido. */
  fator: positivo.max(20).nullable(),
  preparo: texto(60),
})
export type Item = z.infer<typeof ItemZ>

export const AjusteZ = z.object({
  chave: z.enum(CHAVES_NUTRIENTE as [Nutriente, ...Nutriente[]]),
  valor100: naoNegativo,
  /** Valor calculado quando o ajuste foi feito: se mudar, o ajuste precisa ser refeito. */
  calculado100: z.number(),
  justificativa: texto(500).min(5),
  por: texto(120), em: z.string(),
})

export const PratoZ = z.object({
  id,
  nome: texto().min(1),
  tipo: z.enum(['prato', 'preparo']),
  estado: z.enum(['solido', 'liquido']),
  itens: z.array(ItemZ).max(100),
  /** Peso do prato pronto na balança (g, ou ml para líquidos). Vale mais que a estimativa. */
  pesoFinal: positivo.nullable(),
  /** Peso líquido da embalagem (g ou ml). `null` = a receita inteira. */
  conteudo: positivo.nullable(),
  porcaoRef: id,
  porcaoModo: z.enum(['norma', 'embalagem', 'outra']),
  porcaoOutra: positivo.nullable(),
  medidaCaseira: texto(80),
  /** O RT confirmou que não há contaminação cruzada por glúten. */
  semContaminacaoGluten: z.boolean().nullable(),
  declaracoes: z.array(z.object({ texto: texto(120).min(1), por: texto(120), em: z.string() })).max(10),
  ajustes: z.array(AjusteZ).max(10),
  preco: z.object({
    cmvAlvo: z.number().min(0.01).max(1).nullable(),
    extras: z.array(z.object({ id, nome: texto(80).min(1), custo: naoNegativo.nullable() })).max(20),
    praticado: positivo.nullable(),
    concorrentes: z.array(z.object({ id, nome: texto(80).min(1), preco: positivo })).max(20),
  }),
  arquivado: z.boolean(),
  /** De onde vieram os dados da receita: foto, documento, áudio ou conversa com a IA (RF-20). */
  origens: z.array(z.object({
    arquivoId: z.string().max(60).nullable(), registroId: z.string().max(60).nullable(),
    tipo: z.enum(['foto', 'documento', 'planilha', 'audio', 'conversa', 'texto']), nome: texto(200), em: z.string().max(40),
  })).max(100).optional(),
})
export type Prato = z.infer<typeof PratoZ>

export const ModeloZ = z.object({
  id,
  nome: texto(80).min(1),
  larguraMm: z.number().min(25).max(210),
  alturaMm: z.number().min(15).max(300),
  dpi: z.union([z.literal(203), z.literal(300)]),
  secoes: z.object({
    nome: z.boolean(), tabela: z.boolean(), advertencias: z.boolean(), ingredientes: z.boolean(), lupa: z.boolean(), validade: z.boolean(),
  }),
})
export type Modelo = z.infer<typeof ModeloZ>

/** Campos que se editam na hora de imprimir. */
export const CamposZ = z.object({
  nome: texto(120).min(1),
  pesoLiquido: texto(40),
  ingredientes: texto(3000),
  lote: texto(40),
  fabricacao: z.union([z.iso.date(), z.literal('')]),
  validade: z.union([z.iso.date(), z.literal('')]),
  copias: z.number().int().min(1).max(999),
})
export type Campos = z.infer<typeof CamposZ>

export type Contexto = {
  ingredientes: Map<string, Ingrediente>
  pratos: Map<string, Prato>
}

const vazio = (): Valor => ({ v: null, fonte: '', estimado: false })
export const composicaoVazia = (): Ingrediente['composicao'] =>
  Object.fromEntries(CHAVES_COMPOSICAO.map((k) => [k, vazio()])) as Ingrediente['composicao']

export const novoIngrediente = (id: string, nome: string): Ingrediente => ({
  id, nome, nomeRotulo: nome.toLowerCase(), categoria: 'Outros', base: '100g', estado: 'cru', densidade: null, pesoUnidade: null,
  composicao: composicaoVazia(), carboidratoIncluiFibra: false, ehAcucar: false, fatorCorrecao: 1, preparos: [], precos: [],
  alergenicos: [], gluten: false, conferido: false, tacoId: null, arquivado: false,
})

export const novoPrato = (id: string, nome: string, porcaoRef: string, tipo: Prato['tipo'] = 'prato'): Prato => ({
  id, nome, tipo, estado: 'solido', itens: [], pesoFinal: null, conteudo: null, porcaoRef, porcaoModo: 'norma', porcaoOutra: null,
  medidaCaseira: '', semContaminacaoGluten: null, declaracoes: [], ajustes: [],
  preco: { cmvAlvo: null, extras: [], praticado: null, concorrentes: [] }, arquivado: false,
})
