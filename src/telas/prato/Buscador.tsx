import { useEffect, useRef, useState } from 'react'
import { EDITA_FICHA, type Ingrediente } from '../../../shared/tipos.ts'
import { api } from '../../api.ts'
import { useApp, type Doc } from '../../estado.tsx'

const semAcento = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const casa = (nome: string, q: string): boolean => semAcento(q).split(/[\s,]+/).filter(Boolean).every((p) => semAcento(nome).includes(p))

export type Escolha = { tipo: 'ingrediente' | 'preparo'; id: string; nome?: string }
type Opcao = { chave: string; nome: string; detalhe: string; escolher: () => Promise<Escolha | null> }

/**
 * Uma busca só para os ingredientes da casa, as preparações próprias e a TACO.
 * Escolher um alimento da TACO já o cadastra como ingrediente.
 */
export function Buscador({ escolher, excluirPrato, placeholder = 'Buscar ingrediente: arroz, frango, azeite…', preparos = true }: {
  escolher: (e: Escolha) => void; excluirPrato?: string; placeholder?: string; preparos?: boolean
}) {
  const { ctx, definir, avisar, pode } = useApp()
  const [q, setQ] = useState('')
  const [taco, setTaco] = useState<{ tacoId: number; nome: string; categoria: string }[]>([])
  const [ativo, setAtivo] = useState(0)
  const [ocupado, setOcupado] = useState(false)
  const pedido = useRef(0)

  useEffect(() => {
    if (q.trim().length < 2) return setTaco([])
    const n = ++pedido.current
    const t = setTimeout(() => {
      void api<typeof taco>('GET', `/api/taco?q=${encodeURIComponent(q)}`).then((r) => n === pedido.current && setTaco(r)).catch(() => {})
    }, 200)
    return () => clearTimeout(t)
  }, [q])

  const proprios = q.trim() ? [...ctx.ingredientes.values()].filter((i) => !i.arquivado && casa(i.nome, q)).slice(0, 8) : []
  const deCasa = new Set(proprios.map((i) => i.tacoId))
  const preps = q.trim() && preparos ? [...ctx.pratos.values()].filter((p) => p.tipo === 'preparo' && !p.arquivado && p.id !== excluirPrato && casa(p.nome, q)).slice(0, 5) : []
  const opcoes: Opcao[] = [
    ...proprios.map((i) => ({ chave: `i${i.id}`, nome: i.nome, detalhe: i.tacoId ? 'Cadastrado, da TACO' : 'Cadastrado', escolher: async () => ({ tipo: 'ingrediente' as const, id: i.id }) })),
    ...preps.map((p) => ({ chave: `p${p.id}`, nome: p.nome, detalhe: 'Preparação própria', escolher: async () => ({ tipo: 'preparo' as const, id: p.id }) })),
    ...(pode(...EDITA_FICHA) ? taco.filter((t) => !deCasa.has(t.tacoId)) : []).map((t) => ({
      chave: `t${t.tacoId}`, nome: t.nome, detalhe: `Tabela TACO, ${t.categoria.toLowerCase()}`,
      escolher: async () => {
        const d = await api<Doc<Ingrediente>>('POST', '/api/ingredientes/taco', { tacoId: t.tacoId })
        definir((s) => ({ ...s, ingredientes: s.ingredientes.some((x) => x.dados.id === d.dados.id) ? s.ingredientes : [...s.ingredientes, d] }))
        return { tipo: 'ingrediente' as const, id: d.dados.id }
      },
    })),
  ]

  const usar = async (o: Opcao | undefined): Promise<void> => {
    if (!o || ocupado) return
    setOcupado(true)
    try {
      const r = await o.escolher()
      if (r) { escolher({ ...r, nome: o.nome }); setQ(''); setAtivo(0) }
    } catch (e) {
      avisar((e as Error).message, 'erro')
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div className="buscador">
      <input
        type="search" value={q} placeholder={placeholder} aria-label={placeholder} role="combobox" aria-expanded={opcoes.length > 0} aria-controls="opcoes-busca"
        aria-activedescendant={opcoes[ativo] ? `op-${opcoes[ativo].chave}` : undefined}
        onChange={(ev) => { setQ(ev.target.value); setAtivo(0) }}
        onKeyDown={(ev) => {
          if (ev.key === 'ArrowDown') { ev.preventDefault(); setAtivo((a) => Math.min(a + 1, opcoes.length - 1)) }
          else if (ev.key === 'ArrowUp') { ev.preventDefault(); setAtivo((a) => Math.max(a - 1, 0)) }
          else if (ev.key === 'Enter') { ev.preventDefault(); void usar(opcoes[ativo]) }
          else if (ev.key === 'Escape') setQ('')
        }}
      />
      {q.trim() && (
        <ul id="opcoes-busca" role="listbox" className="opcoes">
          {opcoes.map((o, n) => (
            <li key={o.chave} id={`op-${o.chave}`} role="option" aria-selected={n === ativo} className={n === ativo ? 'ativa' : ''} onMouseDown={(ev) => ev.preventDefault()} onClick={() => void usar(o)} onMouseEnter={() => setAtivo(n)}>
              <span className="nome">{o.nome}</span>
              <span className="detalhe">{o.detalhe}</span>
            </li>
          ))}
          {!opcoes.length && <li className="nada">{q.trim().length < 2 ? 'Continue digitando…' : 'Nada encontrado. Cadastre um ingrediente novo em Ingredientes.'}</li>}
        </ul>
      )}
    </div>
  )
}
