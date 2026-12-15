/**
 * Leitura por IA (RF-10, RF-12, RF-13, RF-82): a IA só transcreve o que vê ou ouve e devolve dados estruturados.
 * Conversões, associação com a base e cálculo ficam no código (RF-83). Nada aqui altera a ficha: quem decide é a
 * tela de conferência (RF-19).
 */
import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { z } from 'zod'
import { IDS_ALERGENICOS } from '../shared/norma.ts'

const MODELO = 'claude-opus-5-5'

export type Bloco = { tipo: 'imagem'; mime: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'; base64: string } | { tipo: 'pdf'; base64: string } | { tipo: 'texto'; texto: string }

const ValoresZ = z.object({
  energia: z.number().nullable(), carboidratos: z.number().nullable(), acucaresTotais: z.number().nullable(), acucaresAdicionados: z.number().nullable(),
  proteinas: z.number().nullable(), gordurasTotais: z.number().nullable(), gordurasSaturadas: z.number().nullable(), gordurasTrans: z.number().nullable(),
  fibras: z.number().nullable(), sodio: z.number().nullable(), lactose: z.number().nullable(),
})

export const ReceitaLidaZ = z.object({
  nome: z.string().nullable().describe('Nome do prato ou da receita, se estiver escrito.'),
  rendimento: z.object({ qtd: z.number(), unidade: z.string() }).nullable().describe('Rendimento ou peso final da receita pronta, se informado.'),
  itens: z.array(z.object({
    texto: z.string().describe('O trecho exatamente como está escrito ou foi falado.'),
    nome: z.string().describe('O ingrediente, em português, como no original.'),
    nomeBusca: z.string().describe('O mesmo ingrediente no estilo da tabela TACO, ex.: "Carne, bovina, coxão mole, sem gordura, cru".'),
    qtd: z.number().nullable().describe('Quantidade como número. "meio" = 0.5. null se não houver.'),
    unidade: z.string().nullable().describe('Unidade como escrita ou falada: g, kg, ml, L, unidade, colher de sopa, colher de chá, xícara, copo, concha.'),
    estado: z.enum(['cru', 'pronto']).nullable().describe('Só se o texto disser se o peso é cru ou pronto (cozido, assado etc.).'),
    preco: z.object({ valor: z.number(), qtd: z.number().nullable(), unidade: z.string().nullable() }).nullable().describe('Preço de compra, se a ficha trouxer: valor em reais e a quantidade a que ele se refere.'),
    confianca: z.number().describe('0 a 1: quanto você tem certeza da leitura deste item.'),
  })),
  avisos: z.array(z.string()).describe('Trechos ilegíveis ou ambíguos, em uma frase curta cada.'),
})
export type ReceitaLida = z.infer<typeof ReceitaLidaZ>

export const RotuloIAZ = z.object({
  produto: z.string().nullable(),
  marca: z.string().nullable(),
  porcaoQtd: z.number().nullable().describe('A porção declarada, só o número.'),
  porcaoUnidade: z.enum(['g', 'ml']).nullable(),
  porPorcao: ValoresZ.describe('Coluna "por porção", como impressa. Sódio em mg; energia em kcal. null onde não houver.'),
  por100: ValoresZ.describe('Coluna "100 g" ou "100 ml", como impressa. null onde não houver a coluna.'),
  alergenicos: z.array(z.object({ id: z.enum(IDS_ALERGENICOS), tipo: z.enum(['contem', 'derivado', 'pode_conter']) })).describe('Da frase "ALÉRGICOS: ...".'),
  gluten: z.enum(['contem', 'nao_contem']).nullable(),
  lactose: z.enum(['contem', 'zero', 'baixo']).nullable().describe('"CONTÉM LACTOSE", "zero lactose" ou "baixo teor de lactose", se escrito.'),
  ingredientes: z.string().nullable(),
  confianca: z.number().describe('0 a 1: legibilidade geral da tabela.'),
  avisos: z.array(z.string()),
})
export type RotuloIA = z.infer<typeof RotuloIAZ>

export const ACOES = ['adicionar', 'alterar', 'retirar', 'rendimento', 'embalagem', 'gluten', 'estadoPrato'] as const
export const ConversaZ = z.object({
  resposta: z.string().describe('Resposta curta ao usuário, em português, no máximo duas frases.'),
  acoes: z.array(z.object({
    tipo: z.enum(ACOES),
    itemId: z.string().nullable().describe('Para alterar ou retirar: o id do item da receita.'),
    nome: z.string().nullable(), nomeBusca: z.string().nullable(),
    qtd: z.number().nullable(), unidade: z.string().nullable(),
    estado: z.enum(['cru', 'pronto']).nullable(),
    liquido: z.boolean().nullable().describe('Para estadoPrato: true se o prato é líquido.'),
    semContaminacao: z.boolean().nullable().describe('Para gluten: true se a cozinha garante que não há contaminação por glúten.'),
  })),
})
export type Conversa = z.infer<typeof ConversaZ>

export interface Leitor {
  receita(blocos: Bloco[]): Promise<ReceitaLida>
  rotulo(blocos: Bloco[]): Promise<RotuloIA>
  conversa(contexto: string, mensagens: { de: 'usuario' | 'app'; texto: string }[]): Promise<Conversa>
}

export class ErroIa extends Error {}

// ---------- Cardápio (RF-74, RF-75, RF-77) e identidade visual (RF-73) ----------
const LayoutIAZ = z.object({
  nome: z.string().describe('Nome curto da opção, ex.: "Clássico em lista".'),
  modelo: z.enum(['lista', 'colunas', 'cartoes', 'destaque']).describe('lista: nomes e preços alinhados; colunas: pratos em colunas; cartoes: cartões com foto; destaque: o primeiro prato grande e os outros em lista.'),
  colunas: z.number().int().describe('1 a 3.'),
  logo: z.enum(['pequeno', 'medio', 'grande']),
  alinhamento: z.enum(['esquerda', 'centro']),
  fundo: z.enum(['claro', 'escuro', 'cor']).describe('claro: cor de fundo da marca; escuro: fundo na cor do texto; cor: fundo na cor de destaque.'),
  separador: z.enum(['nenhum', 'linha', 'pontilhado']),
  densidade: z.enum(['arejado', 'normal', 'compacto']),
  imagens: z.boolean().describe('Mostrar foto ou ilustração dos pratos.'),
})
export type LayoutIA = z.infer<typeof LayoutIAZ>
const MostrarIAZ = z.object({
  preco: z.boolean(), porcao: z.boolean(), kcal: z.boolean(), proteinas: z.boolean(),
  alergenicos: z.boolean(), selos: z.boolean(), descricao: z.boolean(), imagens: z.boolean(),
})

export const CardapioIAZ = z.object({
  titulo: z.string().describe('Título do cardápio, curto.'),
  subtitulo: z.string().describe('Uma linha sob o título, ou vazio. Não repita o nome da empresa: ele já aparece no topo.'),
  rodape: z.string().describe('Rodapé: forma de pedido, horário ou vazio. Não invente telefone nem endereço.'),
  secoes: z.array(z.object({ titulo: z.string(), pratoIds: z.array(z.string()).describe('Ids dos pratos, só da lista recebida.') })),
  destacar: z.array(z.string()).describe('Ids dos pratos que o pedido manda destacar; vazio se o pedido não falar em destaque.'),
  descricoes: z.array(z.object({ pratoId: z.string(), texto: z.string().describe('Até 120 caracteres, só sobre ingredientes e preparo.') })).describe('Só para os pratos marcados sem descrição.'),
  layouts: z.array(LayoutIAZ).describe('2 ou 3 opções bem diferentes entre si.'),
  mostrar: MostrarIAZ.describe('O que mostrar, conforme o pedido e o tipo do cardápio.'),
  resposta: z.string().describe('Uma frase sobre o que foi montado.'),
})
export type CardapioIA = z.infer<typeof CardapioIAZ>

export const AjusteIAZ = z.object({
  resposta: z.string().describe('Uma ou duas frases sobre o que mudou, ou uma pergunta se o pedido for ambíguo.'),
  layout: LayoutIAZ,
  destacar: z.array(z.string()).describe('Ids de pratos que passam a ter destaque.'),
  tirarDestaque: z.array(z.string()).describe('Ids de pratos que perdem o destaque.'),
  mostrar: MostrarIAZ.nullable().describe('O que mostrar, se o pedido mudar isso; senão null.'),
  ordem: z.array(z.object({ secao: z.string(), pratoIds: z.array(z.string()) })).nullable().describe('Nova ordem das seções e dos pratos, se o pedido mudar a ordem; senão null.'),
})
export type AjusteIA = z.infer<typeof AjusteIAZ>

export const DescricoesIAZ = z.object({ itens: z.array(z.object({ pratoId: z.string(), texto: z.string() })) })
export type DescricoesIA = z.infer<typeof DescricoesIAZ>

export const PaletaIAZ = z.object({
  cores: z.object({
    fundo: z.string().describe('Hexadecimal #RRGGBB, claro, para o fundo do cardápio.'),
    texto: z.string().describe('Hexadecimal, escuro, com bom contraste sobre o fundo.'),
    destaque: z.string().describe('Hexadecimal, a cor mais forte do logo.'),
    apoio: z.string().describe('Hexadecimal, uma segunda cor do logo ou que combine com ele.'),
  }),
  estilo: z.enum(['classico', 'moderno', 'rustico', 'minimalista']),
  fonteTitulo: z.enum(['fraunces', 'archivo', 'arimo', 'caveat']),
  fonteTexto: z.enum(['fraunces', 'archivo', 'arimo', 'caveat']),
  explicacao: z.string().describe('Uma frase sobre a escolha.'),
})
export type PaletaIA = z.infer<typeof PaletaIAZ>

/** A IA que cria: cardápio, ajustes, descrições e paleta. Nunca recebe nem devolve preço ou valor nutricional para gravar. */
export interface Criador {
  cardapio(contexto: string, pedido: string): Promise<CardapioIA>
  ajustarCardapio(contexto: string, pedido: string): Promise<AjusteIA>
  descricoes(contexto: string): Promise<DescricoesIA>
  paleta(logo: Bloco): Promise<PaletaIA>
}

const REGRAS_DESCRICAO = `Descrições: até 120 caracteres, em português do Brasil, falando só de ingredientes, preparo, textura e sabor.
Proibido: promessas de saúde (saudável, emagrece, imunidade, previne, detox, funcional), alegações nutricionais (fit, light, zero, rico em, fonte de,
proteico, baixo teor, sem açúcar, sem glúten, sem lactose, calorias) e a palavra "natural". Selos e números vêm da tabela aprovada, não do texto.`

const SISTEMA_CARDAPIO = `Você monta cardápios para uma cozinha profissional brasileira, usando só os pratos da lista recebida (pelo id).
Você escolhe título, seções, ordem, o que mostrar e 2 ou 3 opções de layout com o logo e as cores da marca.
Você não escreve preços, pesos, calorias nem nutrientes: o app preenche esses dados da ficha aprovada.
O nome da empresa já sai no topo do cardápio: não o repita no título nem no subtítulo.
${REGRAS_DESCRICAO}
Para "Marmitas fit" é permitido mostrar kcal e proteínas, mas nunca escrever "fit" nas descrições.`

const SISTEMA_AJUSTE = `Você ajusta o layout de um cardápio pronto conforme o pedido do usuário, em linguagem natural.
Mude só o que foi pedido e mantenha o resto do layout igual. Use só ids de pratos que estão no cardápio.
Você não muda preços, pesos, calorias nem nutrientes: se pedirem, diga que isso é feito na ficha do prato.
Se o pedido for ambíguo, devolva o layout igual e pergunte na resposta.`

const SISTEMA_DESCRICAO = `Você escreve a descrição curta de pratos para o cardápio de uma cozinha profissional brasileira.
${REGRAS_DESCRICAO}`

const SISTEMA_PALETA = `Você é designer. Olhe o logo e proponha a paleta do cardápio: fundo, texto, destaque e apoio, em hexadecimal #RRGGBB.
O texto precisa de contraste alto sobre o fundo (no mínimo 7:1). Escolha também o estilo e as fontes que combinam com o logo.`

const SISTEMA_RECEITA = `Você lê fichas técnicas, receitas e listas de compras de uma cozinha profissional brasileira.
Transcreva cada ingrediente com a quantidade e a unidade exatamente como aparecem. Não invente quantidades: se não houver, use null.
Não calcule valores nutricionais nem converta unidades. Não junte nem separe ingredientes.
Receitas escritas à mão podem ter grafia errada: em "nome" mantenha o original; em "nomeBusca" escreva o alimento corrigido, no estilo da tabela TACO.
Se um número estiver ilegível, use null e diga em "avisos".`

const SISTEMA_ROTULO = `Você transcreve a tabela de informação nutricional e as advertências do rótulo de um produto alimentício brasileiro.
Copie os números exatamente como impressos, coluna por coluna. Não calcule nada, não converta e não complete valores ausentes: use null.
"Tr", "traços" ou "0" = 0. Ignore a coluna %VD.`

const SISTEMA_CONVERSA = `Você ajuda a montar a ficha técnica de um prato numa cozinha profissional brasileira.
O usuário fala ou digita mudanças na receita. Transforme o pedido em ações e responda em uma ou duas frases.
Ações possíveis: adicionar (um ingrediente novo), alterar (quantidade, unidade ou estado de um item existente, pelo itemId),
retirar (um item, pelo itemId), rendimento (peso ou volume da receita pronta), embalagem (peso líquido da embalagem),
gluten (se a cozinha garante que não há contaminação), estadoPrato (líquido ou sólido).
Você não muda valores nutricionais, preços, alergênicos nem aprova nada: se pedirem, diga que isso é feito na tela do ingrediente ou pelo RT.
Se o pedido for ambíguo, não crie ação: pergunte de volta.`

/** Implementação com a API do Claude. Sem chave, as rotas de IA respondem que ela não está configurada. */
export class LeitorClaude implements Leitor, Criador {
  private cliente = new Anthropic()

  private async pedir<T>(sistema: string, conteudo: Anthropic.Beta.BetaContentBlockParam[], formato: z.ZodType<T>, effort: 'low' | 'medium' | 'high'): Promise<T> {
    let r
    try {
      r = await this.cliente.beta.messages.parse({
        model: MODELO,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: sistema,
        output_config: { effort, format: betaZodOutputFormat(formato) },
        messages: [{ role: 'user', content: conteudo }],
      })
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError) throw new ErroIa('A chave da IA (ANTHROPIC_API_KEY) não foi aceita. Confira o .env.')
      if (e instanceof Anthropic.RateLimitError) throw new ErroIa('A IA está com muitos pedidos agora. Tente de novo em um minuto.')
      if (e instanceof Anthropic.BadRequestError) throw new ErroIa(`A IA recusou o arquivo: ${e.message}`)
      if (e instanceof Anthropic.APIError) throw new ErroIa(`A IA não respondeu (erro ${e.status}). Tente de novo.`)
      throw new ErroIa('Sem conexão com a IA. Confira a internet do servidor.')
    }
    if (r.stop_reason === 'refusal') throw new ErroIa('A IA não quis ler este conteúdo. Digite os itens à mão.')
    if (r.stop_reason === 'max_tokens') throw new ErroIa('O arquivo é grande demais para ler de uma vez. Envie em partes.')
    if (!r.parsed_output) throw new ErroIa('A IA devolveu uma resposta incompleta. Tente de novo.')
    return r.parsed_output
  }

  private conteudo(blocos: Bloco[], pedido: string): Anthropic.Beta.BetaContentBlockParam[] {
    return [
      ...blocos.map((b): Anthropic.Beta.BetaContentBlockParam =>
        b.tipo === 'imagem' ? { type: 'image', source: { type: 'base64', media_type: b.mime, data: b.base64 } }
          : b.tipo === 'pdf' ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b.base64 } }
            : { type: 'text', text: `<conteudo>\n${b.texto}\n</conteudo>` }),
      { type: 'text', text: pedido },
    ]
  }

  receita(blocos: Bloco[]): Promise<ReceitaLida> {
    return this.pedir(SISTEMA_RECEITA, this.conteudo(blocos, 'Liste os ingredientes desta receita ou ficha técnica.'), ReceitaLidaZ, 'medium')
  }
  rotulo(blocos: Bloco[]): Promise<RotuloIA> {
    return this.pedir(SISTEMA_ROTULO, this.conteudo(blocos, 'Transcreva a tabela nutricional e as advertências deste rótulo.'), RotuloIAZ, 'medium')
  }
  cardapio(contexto: string, pedido: string): Promise<CardapioIA> {
    return this.pedir(SISTEMA_CARDAPIO, [{ type: 'text', text: `${contexto}\n<pedido>\n${pedido || '(sem pedido livre)'}\n</pedido>\nMonte o cardápio.` }], CardapioIAZ, 'medium')
  }

  ajustarCardapio(contexto: string, pedido: string): Promise<AjusteIA> {
    return this.pedir(SISTEMA_AJUSTE, [{ type: 'text', text: `${contexto}\n<pedido>\n${pedido}\n</pedido>` }], AjusteIAZ, 'low')
  }

  descricoes(contexto: string): Promise<DescricoesIA> {
    return this.pedir(SISTEMA_DESCRICAO, [{ type: 'text', text: `${contexto}\nEscreva uma descrição para cada prato.` }], DescricoesIAZ, 'low')
  }

  paleta(logo: Bloco): Promise<PaletaIA> {
    return this.pedir(SISTEMA_PALETA, this.conteudo([logo], 'Proponha a paleta a partir deste logo.'), PaletaIAZ, 'low')
  }

  conversa(contexto: string, mensagens: { de: 'usuario' | 'app'; texto: string }[]): Promise<Conversa> {
    const historico = mensagens.map((m) => `${m.de === 'usuario' ? 'Usuário' : 'App'}: ${m.texto}`).join('\n')
    return this.pedir(SISTEMA_CONVERSA, [{ type: 'text', text: `<ficha>\n${contexto}\n</ficha>\n<conversa>\n${historico}\n</conversa>\nResponda à última mensagem do usuário.` }], ConversaZ, 'low')
  }
}

/** Chave da OpenAI: TRANSCRICAO_API_KEY, ou OPENAI_API_KEY quando a primeira está vazia. */
export const chaveOpenAI = (): string | undefined => process.env.TRANSCRICAO_API_KEY || process.env.OPENAI_API_KEY || undefined

/** Transcrição de áudio pela API da OpenAI. Devolve o texto em português. */
export type Transcritor = (audio: Uint8Array, nome: string, tipo: string) => Promise<string>

/** Mensagem clara para os erros da API da OpenAI (chave recusada, conta sem créditos, limite). */
async function erroOpenAI(r: Response, servico: string): Promise<ErroIa> {
  const erro = ((await r.json().catch(() => ({}))) as { error?: { code?: string; type?: string; message?: string } }).error
  if (r.status === 401) return new ErroIa(`A chave da OpenAI usada ${servico} não foi aceita. Confira OPENAI_API_KEY no .env.`)
  if (erro?.type === 'insufficient_quota' || erro?.code === 'credit_balance_exhausted' || erro?.code === 'insufficient_quota')
    return new ErroIa(`A conta da OpenAI está sem créditos. Adicione créditos em platform.openai.com (Billing) para usar ${servico === 'na transcrição' ? 'a voz' : 'as ilustrações'}.`)
  if (r.status === 429) return new ErroIa(`O serviço da OpenAI está com muitos pedidos agora. Tente de novo em um minuto.`)
  if (r.status === 400 && erro?.code === 'moderation_blocked') return new ErroIa('A OpenAI recusou gerar esta imagem. Mude o nome do prato ou envie uma foto.')
  return new ErroIa(`O serviço da OpenAI falhou ${servico} (erro ${r.status}).`)
}

export const transcreverOpenAI: Transcritor = async (audio, nome, tipo) => {
  const chave = chaveOpenAI()
  if (!chave) throw new ErroIa('A transcrição de áudio não está configurada: preencha OPENAI_API_KEY (ou TRANSCRICAO_API_KEY) no .env.')
  const form = new FormData()
  form.append('file', new Blob([audio as BlobPart], { type: tipo }), nome)
  form.append('model', process.env.TRANSCRICAO_MODELO || 'whisper-1')
  form.append('language', 'pt')
  form.append('prompt', 'Receita de cozinha: ingredientes com gramas, quilos, mililitros, colheres de sopa, xícaras, conchas.')
  let r: Response
  try {
    r = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { authorization: `Bearer ${chave}` }, body: form })
  } catch {
    throw new ErroIa('Sem conexão com o serviço de transcrição.')
  }
  if (!r.ok) throw await erroOpenAI(r, 'na transcrição')
  const d = (await r.json()) as { text?: string }
  return (d.text ?? '').trim()
}

/** Ilustração de um prato (RF-81): JPEG quadrado. */
export type Ilustrador = (prompt: string) => Promise<Uint8Array>

export const ilustrarOpenAI: Ilustrador = async (prompt) => {
  const chave = process.env.OPENAI_API_KEY
  if (!chave) throw new ErroIa('As ilustrações não estão configuradas: preencha OPENAI_API_KEY no .env.')
  let r: Response
  try {
    r = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { authorization: `Bearer ${chave}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: process.env.ILUSTRACAO_MODELO || 'gpt-image-1-mini', prompt, n: 1, size: '1024x1024', quality: 'medium', output_format: 'jpeg', output_compression: 82 }),
    })
  } catch {
    throw new ErroIa('Sem conexão com o serviço de imagens.')
  }
  if (!r.ok) throw await erroOpenAI(r, 'nas ilustrações')
  const d = (await r.json()) as { data?: { b64_json?: string }[] }
  const b64 = d.data?.[0]?.b64_json
  if (!b64) throw new ErroIa('O serviço de imagens não devolveu a ilustração. Tente de novo.')
  return new Uint8Array(Buffer.from(b64, 'base64'))
}

export const iaConfigurada = (): boolean => Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN)
export const transcricaoConfigurada = (): boolean => Boolean(chaveOpenAI())
export const ilustracaoConfigurada = (): boolean => Boolean(process.env.OPENAI_API_KEY)
