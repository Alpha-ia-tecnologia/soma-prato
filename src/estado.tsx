import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { analisar, assinatura, situacao, type Analise, type Situacao } from '../shared/analise.ts'
import type { EstadoImpressora, Impressora } from '../shared/impressora.ts'
import type { Parametros } from '../shared/norma.ts'
import type { Mapeamento } from '../shared/planilha.ts'
import type { Cardapio, Identidade, Validacao, Vitrine } from '../shared/cardapio.ts'
import type { Contexto, Ingrediente, Modelo, Perfil, Prato } from '../shared/tipos.ts'
import { api, ErroApi } from './api.ts'
import { dadosNaTela, docDoCardapio, enviarEdicao, juntarCardapio, LISTA, passageiro, type DocCardapio, type DocEditado, type Edicao, type RespostaCardapio } from './edicao.ts'
import { FilaDeSalvar, manterPendentes, type SituacaoFila } from './fila.ts'

export type Usuario = { id: string; nome: string; login: string; perfis: Perfil[]; unidades: string[] }
export type Doc<T> = { dados: T; rev: number; atualizado: string; por: string }
export type Aprovacao = { versaoId: string; numero: number; assinatura: string; aprovadoPor: string; aprovadoEm: string }
export type UltimaImpressao = { assinatura: string; versao: number; em: string; campos: Record<string, unknown>; modelo: Modelo }
export type Empresa = { nome: string; cmvPadrao: number; parametros: Parametros }
export type EstadoServidor = {
  usuario: Usuario
  empresa: Empresa
  unidades: { id: string; nome: string }[]
  modelos: Modelo[]
  ingredientes: Doc<Ingrediente>[]
  pratos: Doc<Prato>[]
  aprovacoes: Record<string, Aprovacao>
  ultimasImpressoes: Record<string, UltimaImpressao>
  /** O que o .env do servidor liga: leitura por IA e transcrição de áudio. */
  recursos: { ia: boolean; transcricao: boolean; criador: boolean; ilustracao: boolean }
  impressoras: Impressora[]
  estadoImpressoras: Record<string, EstadoImpressora>
  mapeamentos: Record<string, Mapeamento>
  /** Preço de venda validado pelo gestor (RF-72). Vazio para o operador. */
  validacoes: Record<string, Validacao>
  /** Descrição e imagem de cada prato no cardápio. */
  vitrine: Record<string, Vitrine>
  identidade: Identidade
}
/** O estado do servidor mais os cardápios já abertos no editor, que vêm um a um. */
export type Estado = EstadoServidor & { cardapios: DocCardapio[] }

export type VersaoCardapio = { id: string; numero: number; publicado_por: string; publicado_em: string }
export type ApoioCardapio = { versoes: VersaoCardapio[]; elegiveis: { id: string; nome: string }[] }

export type EmpresaResumo = { id: string; nome: string }
export type EmpresaAtual = EmpresaResumo & { apelido: string; situacao: 'teste' | 'ativa' | 'suspensa'; plano: string; testeAte: string | null }
export type Inicio = { usuario: Usuario | null; empresas: EmpresaResumo[]; empresaAtual: EmpresaAtual }
export type Conta = {
  empresas: EmpresaResumo[]
  empresaAtual: EmpresaAtual
  trocar: (empresaId: string) => Promise<void>
  mudou: (i: Inicio) => Promise<void>
}

export type InfoPrato = { analise: Analise; situacao: Situacao; assinatura: string; aprovacao: Aprovacao | null; mudouDesdeAprovacao: boolean }

type Valor = {
  e: Estado
  conta: Conta & { trocando: boolean }
  ctx: Contexto
  pode: (...p: Perfil[]) => boolean
  salvamento: SituacaoFila
  /** Envia já o que falta salvar. Devolve se tudo foi salvo. */
  salvarAgora: () => Promise<boolean>
  /** Vale na hora da chamada, mesmo dentro de uma função que já estava esperando. */
  faltaSalvar: () => boolean
  aviso: { texto: string; tipo: 'ok' | 'erro' } | null
  avisar: (texto: string, tipo?: 'ok' | 'erro') => void
  info: (id: string) => InfoPrato | null
  salvarPrato: (p: Prato) => void
  salvarIngrediente: (i: Ingrediente) => void
  salvarCardapio: (c: Cardapio) => void
  /** Lê o cardápio do servidor para `e.cardapios` e devolve o resto do que o editor mostra. */
  abrirCardapio: (id: string) => Promise<ApoioCardapio>
  recarregar: () => Promise<void>
  definir: (f: (e: Estado) => Estado) => void
}

const Ctx = createContext<Valor | null>(null)
export const useApp = (): Valor => useContext(Ctx)!

const docsDe = (s: Estado, tipo: Edicao['tipo']): DocEditado[] => s[LISTA[tipo]]

export function ProvedorEstado({ inicial, conta, children }: { inicial: EstadoServidor; conta: Conta; children: ReactNode }) {
  const [e, setE] = useState<Estado>(() => ({ ...inicial, cardapios: [] }))
  const [aviso, setAviso] = useState<Valor['aviso']>(null)
  const [salvamento, setSalvamento] = useState<SituacaoFila>('salvo')
  // O estado mais novo, antes mesmo de a tela redesenhar: dois envios seguidos precisam da revisão certa.
  const estadoRef = useRef(e)
  const filaRef = useRef<FilaDeSalvar<Edicao> | null>(null)
  const trocandoRef = useRef(false)
  const [trocando, setTrocando] = useState(false)
  const empresaId = conta.empresaAtual.id

  const definir = useCallback((f: (s: Estado) => Estado) => {
    estadoRef.current = f(estadoRef.current)
    setE(estadoRef.current)
  }, [])

  const avisar = useCallback((texto: string, tipo: 'ok' | 'erro' = 'ok') => {
    setAviso({ texto, tipo })
    setTimeout(() => setAviso((a) => (a?.texto === texto ? null : a)), tipo === 'erro' ? 7000 : 3500)
  }, [])

  const recarregar = useCallback(async () => {
    const novo = await api<EstadoServidor>('GET', '/api/estado', undefined, empresaId)
    const pendente = (id: string): boolean => filaRef.current!.pendente(id) !== undefined
    definir((s) => ({ ...novo, cardapios: s.cardapios, pratos: manterPendentes(novo.pratos, s.pratos, pendente), ingredientes: manterPendentes(novo.ingredientes, s.ingredientes, pendente) }))
  }, [empresaId, definir])

  const enviar = useCallback(async (id: string, edicao: Edicao) => {
    const { tipo } = edicao
    const rev = docsDe(estadoRef.current, tipo).find((d) => d.dados.id === id)?.rev ?? 0
    const novo = await enviarEdicao(edicao, rev, (metodo, url, corpo) => api(metodo, url, corpo, empresaId))
    definir((s) => {
      const docs = docsDe(s, tipo)
      const atual = docs.find((d) => d.dados.id === id)
      // Mantém o que foi digitado enquanto este envio estava a caminho.
      const doc = { ...atual, ...novo, dados: dadosNaTela(atual?.dados, novo.dados, filaRef.current!.pendente(id) !== edicao) }
      return { ...s, [LISTA[tipo]]: atual ? docs.map((d) => (d.dados.id === id ? doc : d)) : [...docs, doc] }
    })
  }, [definir, empresaId])

  const abrirCardapio = useCallback(async (id: string): Promise<ApoioCardapio> => {
    const r = await api<RespostaCardapio & ApoioCardapio>('GET', `/api/cardapios/${id}`, undefined, empresaId)
    definir((s) => ({ ...s, cardapios: juntarCardapio(s.cardapios, docDoCardapio(r), filaRef.current!.pendente(id) !== undefined) }))
    return { versoes: r.versoes, elegiveis: r.elegiveis }
  }, [definir, empresaId])

  const desistiu = useCallback((id: string, err: unknown) => {
    if (err instanceof ErroApi && err.status === 409) avisar('Outra pessoa salvou isto antes. Carreguei a versão mais nova; refaça sua última mudança.', 'erro')
    else avisar(`Não deu para salvar: ${(err as Error).message}`, 'erro')
    const cardapio = estadoRef.current.cardapios.some((d) => d.dados.id === id)
    void (cardapio ? abrirCardapio(id) : recarregar()).catch(() => {})
  }, [avisar, recarregar, abrirCardapio])

  // As funções acima não mudam enquanto o restaurante é o mesmo, e outro restaurante monta outro provedor.
  filaRef.current ??= new FilaDeSalvar<Edicao>({ espera: 600, tentativas: [3_000, 8_000, 20_000, 30_000], enviar, repetir: passageiro, desistiu, mudou: setSalvamento })
  const fila = filaRef.current

  const agendar = useCallback((edicao: Edicao) => {
    const { tipo, dados } = edicao
    definir((s) => {
      const docs = docsDe(s, tipo)
      const existe = docs.some((d) => d.dados.id === dados.id)
      return { ...s, [LISTA[tipo]]: existe ? docs.map((d) => (d.dados.id === dados.id ? { ...d, dados } : d)) : [...docs, { dados, rev: 0, atualizado: '', por: '' }] }
    })
    fila.agendar(dados.id, edicao)
  }, [definir, fila])

  const salvarAgora = useCallback(() => fila.tentarAgora(), [fila])
  const faltaSalvar = useCallback(() => fila.tamanho > 0, [fila])

  useEffect(() => () => fila.parar(), [fila])

  useEffect(() => {
    const antes = (ev: BeforeUnloadEvent): void => { if (fila.tamanho) ev.preventDefault() }
    const voltou = (): void => void fila.tentarAgora()
    window.addEventListener('beforeunload', antes)
    window.addEventListener('online', voltou)
    return () => { window.removeEventListener('beforeunload', antes); window.removeEventListener('online', voltou) }
  }, [fila])

  const ctx = useMemo<Contexto>(() => ({
    ingredientes: new Map(e.ingredientes.map((d) => [d.dados.id, d.dados])),
    pratos: new Map(e.pratos.map((d) => [d.dados.id, d.dados])),
  }), [e.ingredientes, e.pratos])

  const cache = useMemo(() => new Map<string, InfoPrato>(), [ctx, e.aprovacoes, e.empresa])
  const info = useCallback((id: string): InfoPrato | null => {
    const prato = ctx.pratos.get(id)
    if (!prato) return null
    let r = cache.get(id)
    if (!r) {
      const analise = analisar(prato, ctx, e.empresa.parametros, e.empresa.cmvPadrao)
      const ass = assinatura(prato, analise)
      const ap = e.aprovacoes[id] ?? null
      r = { analise, assinatura: ass, aprovacao: ap, situacao: situacao(prato, analise, ap?.assinatura ?? null), mudouDesdeAprovacao: Boolean(ap && ap.assinatura !== ass) }
      cache.set(id, r)
    }
    return r
  }, [ctx, cache, e.aprovacoes, e.empresa])

  const contaSalvando = useMemo(() => ({
    ...conta,
    trocando,
    trocar: async (id: string): Promise<void> => {
      if (trocandoRef.current) return
      trocandoRef.current = true
      setTrocando(true)
      try {
        if (!(await salvarAgora())) throw new Error('Não consegui salvar suas últimas alterações. Confira a conexão e tente trocar de novo.')
        await conta.trocar(id)
      } finally {
        trocandoRef.current = false
        setTrocando(false)
      }
    },
  }), [conta, salvarAgora, trocando])
  const valor: Valor = {
    conta: contaSalvando,
    e, ctx, aviso, avisar, info, recarregar, salvamento, salvarAgora, faltaSalvar, abrirCardapio,
    pode: (...p) => p.some((x) => e.usuario.perfis.includes(x)),
    salvarPrato: (p) => agendar({ tipo: 'prato', dados: p }),
    salvarIngrediente: (i) => agendar({ tipo: 'ingrediente', dados: i }),
    salvarCardapio: (c) => agendar({ tipo: 'cardapio', dados: c }),
    definir,
  }
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>
}
