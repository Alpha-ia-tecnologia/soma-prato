import type { Cardapio, CardapioPronto, Mudanca, Pendente } from '../shared/cardapio.ts'
import type { Ingrediente, Prato } from '../shared/tipos.ts'
import { ErroApi } from './api.ts'
import type { Doc } from './estado.tsx'
import { mesmoConteudo } from './fila.ts'

/** O que o servidor calcula de cada cardápio: a prévia, o que está no ar e o que mudou desde então. */
export type ResumoCardapio = { publicado: { numero: number; em: string; por: string } | null; mudancas: Mudanca[]; pendentes: Pendente[]; pronto: CardapioPronto }
export type DocCardapio = Doc<Cardapio> & ResumoCardapio

export type Edicao = { tipo: 'prato'; dados: Prato } | { tipo: 'ingrediente'; dados: Ingrediente } | { tipo: 'cardapio'; dados: Cardapio }
export type DocEditado = Doc<Prato | Ingrediente | Cardapio>
export const LISTA = { prato: 'pratos', ingrediente: 'ingredientes', cardapio: 'cardapios' } as const

type Pedir = <T>(metodo: string, url: string, corpo?: unknown) => Promise<T>

/** Rede caída, servidor reiniciando ou ocupado: passa sozinho, então a edição espera na fila. */
export const passageiro = (err: unknown): boolean => err instanceof ErroApi && (err.status === 0 || err.status === 429 || err.status >= 500)

export type RespostaCardapio = ResumoCardapio & { doc: Doc<Cardapio> }
export const docDoCardapio = ({ doc, publicado, mudancas, pendentes, pronto }: RespostaCardapio): DocCardapio => ({ ...doc, publicado, mudancas, pendentes, pronto })

/** Envia a edição e devolve o documento como ficou no servidor. */
export async function enviarEdicao({ tipo, dados }: Edicao, rev: number, pedir: Pedir): Promise<DocEditado> {
  const url = `/api/${LISTA[tipo]}/${dados.id}`
  try {
    const r = await pedir<DocEditado | RespostaCardapio>('PUT', url, { dados, rev })
    return 'doc' in r ? docDoCardapio(r) : r
  } catch (err) {
    // A resposta de um envio anterior se perdeu, mas ele chegou: o "conflito" é com esta mesma edição.
    const atual = err instanceof ErroApi && err.status === 409 ? (err.extra as DocEditado | null | undefined) : null
    if (!atual?.dados || !mesmoConteudo(atual.dados, dados)) throw err
    // O conflito traz só o documento; a prévia do cardápio vem de uma leitura nova. A revisão é a desta edição, mesmo que alguém já tenha mudado depois.
    return tipo === 'cardapio' ? { ...docDoCardapio(await pedir<RespostaCardapio>('GET', url)), ...(atual as Doc<Cardapio>) } : atual
  }
}

/** Põe na lista o cardápio lido do servidor, sem perder o que falta salvar nem voltar para uma resposta atrasada. */
export function juntarCardapio(docs: DocCardapio[], novo: DocCardapio, pendente: boolean): DocCardapio[] {
  const atual = docs.find((d) => d.dados.id === novo.dados.id)
  if (!atual) return [...docs, novo]
  if (!pendente && novo.rev < atual.rev) return docs
  // A revisão antiga fica com a edição daqui: se outra pessoa mudou o cardápio, o servidor recusa em vez de aceitar por cima.
  const doc = pendente ? { ...novo, dados: atual.dados, rev: atual.rev } : novo
  return docs.map((d) => (d === atual ? doc : d))
}

/** O servidor apara os espaços das pontas. Trocar o texto da tela pelo dele comeria o espaço de quem parou no meio de uma frase. */
export const dadosNaTela = <T>(tela: T | undefined, servidor: T, digitouDepois: boolean): T =>
  tela !== undefined && (digitouDepois || mesmoConteudo(tela, servidor)) ? tela : servidor
