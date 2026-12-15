import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { analisar, assinatura, situacao, type Analise, type Situacao } from '../shared/analise.ts'
import type { EstadoImpressora, Impressora } from '../shared/impressora.ts'
import type { Parametros } from '../shared/norma.ts'
import type { Mapeamento } from '../shared/planilha.ts'
import type { Identidade, Validacao, Vitrine } from '../shared/cardapio.ts'
import type { Contexto, Ingrediente, Modelo, Perfil, Prato } from '../shared/tipos.ts'
import { api, ErroApi } from './api.ts'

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
  e: EstadoServidor
  conta: Conta & { trocando: boolean }
  ctx: Contexto
  pode: (...p: Perfil[]) => boolean
  salvando: boolean
  aviso: { texto: string; tipo: 'ok' | 'erro' } | null
  avisar: (texto: string, tipo?: 'ok' | 'erro') => void
  info: (id: string) => InfoPrato | null
  salvarPrato: (p: Prato) => void
  salvarIngrediente: (i: Ingrediente) => void
  recarregar: () => Promise<void>
  definir: (f: (e: EstadoServidor) => EstadoServidor) => void
}

const Ctx = createContext<Valor | null>(null)
export const useApp = (): Valor => useContext(Ctx)!

type Fila = { tipo: 'prato' | 'ingrediente'; dados: Prato | Ingrediente; timer: ReturnType<typeof setTimeout> | null; enviando: boolean }

export function ProvedorEstado({ inicial, conta, children }: { inicial: EstadoServidor; conta: Conta; children: ReactNode }) {
  const [e, setE] = useState(inicial)
  const [aviso, setAviso] = useState<Valor['aviso']>(null)
  const [pendentes, setPendentes] = useState(0)
  const estadoRef = useRef(e)
  estadoRef.current = e
  const filas = useRef(new Map<string, Fila>())
  const falhou = useRef(false)
  const trocandoRef = useRef(false)
  const [trocando, setTrocando] = useState(false)
  const empresaId = conta.empresaAtual.id

  const avisar = useCallback((texto: string, tipo: 'ok' | 'erro' = 'ok') => {
    setAviso({ texto, tipo })
    setTimeout(() => setAviso((a) => (a?.texto === texto ? null : a)), tipo === 'erro' ? 7000 : 3500)
  }, [])

  const recarregar = useCallback(async () => setE(await api<EstadoServidor>('GET', '/api/estado', undefined, empresaId)), [empresaId])

  const enviar = useCallback(async (id: string) => {
    const f = filas.current.get(id)
    if (!f || f.enviando) return
    f.enviando = true
    f.timer = null
    const dados = f.dados
    const lista = f.tipo === 'prato' ? estadoRef.current.pratos : estadoRef.current.ingredientes
    const rev = lista.find((d) => d.dados.id === id)?.rev ?? 0
    try {
      const novo = await api<Doc<Prato | Ingrediente>>('PUT', `/api/${f.tipo === 'prato' ? 'pratos' : 'ingredientes'}/${id}`, { dados, rev }, empresaId)
      setE((s) => {
        const chave = f.tipo === 'prato' ? 'pratos' : 'ingredientes'
        const docs = s[chave] as Doc<Prato | Ingrediente>[]
        const atual = docs.find((d) => d.dados.id === id)
        // Mantém o que foi digitado enquanto este envio estava a caminho.
        const doc = { ...novo, dados: f.dados === dados ? novo.dados : (atual?.dados ?? novo.dados) }
        return { ...s, [chave]: atual ? docs.map((d) => (d.dados.id === id ? doc : d)) : [...docs, doc] }
      })
      f.enviando = false
      if (f.dados !== dados) await enviar(id)
      else filas.current.delete(id)
    } catch (err) {
      falhou.current = true
      filas.current.delete(id)
      if (err instanceof ErroApi && err.status === 409) {
        avisar('Outra pessoa salvou isto antes. Carreguei a versão mais nova; refaça sua última mudança.', 'erro')
        await recarregar()
      } else {
        avisar(`Não deu para salvar: ${(err as Error).message}`, 'erro')
        await recarregar().catch(() => {})
      }
    } finally {
      setPendentes(filas.current.size)
    }
  }, [avisar, recarregar, empresaId])

  const agendar = useCallback((tipo: Fila['tipo'], dados: Prato | Ingrediente) => {
    setE((s) => {
      const chave = tipo === 'prato' ? 'pratos' : 'ingredientes'
      const docs = s[chave] as Doc<Prato | Ingrediente>[]
      const existe = docs.some((d) => d.dados.id === dados.id)
      const novo = existe ? docs.map((d) => (d.dados.id === dados.id ? { ...d, dados } : d)) : [...docs, { dados, rev: 0, atualizado: '', por: '' }]
      return { ...s, [chave]: novo }
    })
    const f = filas.current.get(dados.id) ?? { tipo, dados, timer: null, enviando: false }
    f.dados = dados
    if (f.timer) clearTimeout(f.timer)
    f.timer = setTimeout(() => void enviar(dados.id), 600)
    filas.current.set(dados.id, f)
    setPendentes(filas.current.size)
  }, [enviar])

  /** Envia já o que está esperando o tempo de salvar e espera os envios terminarem. */
  const salvarPendentes = useCallback(async () => {
    falhou.current = false
    for (const [id, f] of filas.current) {
      if (f.timer) { clearTimeout(f.timer); void enviar(id) }
    }
    for (let i = 0; i < 200 && filas.current.size; i++) await new Promise((r) => setTimeout(r, 50))
    if (falhou.current || filas.current.size) throw new Error('Não consegui salvar suas últimas alterações. Confira a conexão e tente trocar de novo.')
  }, [enviar])

  useEffect(() => {
    const todas = filas.current
    return () => {
      for (const f of todas.values()) if (f.timer) clearTimeout(f.timer)
      todas.clear()
    }
  }, [])

  useEffect(() => {
    const antes = (ev: BeforeUnloadEvent): void => { if (filas.current.size) ev.preventDefault() }
    window.addEventListener('beforeunload', antes)
    return () => window.removeEventListener('beforeunload', antes)
  }, [])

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
        await salvarPendentes()
        await conta.trocar(id)
      } finally {
        trocandoRef.current = false
        setTrocando(false)
      }
    },
  }), [conta, salvarPendentes, trocando])
  const valor: Valor = {
    conta: contaSalvando,
    e, ctx, aviso, avisar, info, recarregar, salvando: pendentes > 0,
    pode: (...p) => p.some((x) => e.usuario.perfis.includes(x)),
    salvarPrato: (p) => agendar('prato', p),
    salvarIngrediente: (i) => agendar('ingrediente', i),
    definir: setE,
  }
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>
}
