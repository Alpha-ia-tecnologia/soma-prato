import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { numero } from '../shared/arredondar.ts'
import type { Desenho, Prim } from '../shared/rotulo/desenho.ts'
import { PT } from '../shared/rotulo/metricas.ts'

/** Lê "1,5", "1.5" ou "1.234,5". Vazio = null. Texto inválido = undefined. */
export function lerNumero(s: string): number | null | undefined {
  const t = s.trim()
  if (!t) return null
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t)
  return Number.isFinite(n) && n >= 0 ? n : undefined
}
const mostrar = (v: number | null, casas: number): string => (v === null ? '' : numero(v, casas).replace(/\./g, ''))

/** Campo numérico que aceita vírgula. Só avisa quem usa quando o número é válido. */
export function Numero({ valor, mudar, sufixo, casas = 3, placeholder, rotulo, id, autoFocus, falta, largura }: {
  valor: number | null; mudar: (v: number | null) => void; sufixo?: string; casas?: number; placeholder?: string; rotulo?: string; id?: string; autoFocus?: boolean; falta?: boolean; largura?: string
}) {
  const [texto, setTexto] = useState(mostrar(valor, casas))
  const [invalido, setInvalido] = useState(false)
  const foco = useRef(false)
  useEffect(() => {
    if (!foco.current) setTexto(mostrar(valor, casas))
  }, [valor, casas])
  return (
    <span className={`numero${falta && valor === null ? ' falta' : ''}${invalido ? ' invalido' : ''}`} style={largura ? { width: largura } : undefined}>
      <input
        id={id} inputMode="decimal" value={texto} placeholder={placeholder} aria-label={rotulo} autoFocus={autoFocus} aria-invalid={invalido}
        onFocus={() => (foco.current = true)}
        onBlur={() => { foco.current = false; setInvalido(false); setTexto(mostrar(valor, casas)) }}
        onChange={(ev) => {
          setTexto(ev.target.value)
          const n = lerNumero(ev.target.value)
          setInvalido(n === undefined)
          if (n !== undefined) mudar(n)
        }}
      />
      {sufixo && <span className="sufixo">{sufixo}</span>}
    </span>
  )
}

export function Campo({ rotulo, ajuda, children, erro }: { rotulo: ReactNode; ajuda?: ReactNode; children: (id: string) => ReactNode; erro?: string | null }) {
  const id = useId()
  return (
    <div className="campo">
      <label htmlFor={id}>{rotulo}</label>
      {children(id)}
      {erro ? <p className="erro-campo">{erro}</p> : ajuda && <p className="ajuda">{ajuda}</p>}
    </div>
  )
}

export function Segmentos<T extends string>({ valor, opcoes, mudar, rotulo, falta }: { valor: T | null; opcoes: [T, string][]; mudar: (v: T) => void; rotulo: string; falta?: boolean }) {
  return (
    <span className={`segmentos${falta && valor === null ? ' falta' : ''}`} role="radiogroup" aria-label={rotulo}>
      {opcoes.map(([v, t]) => (
        <button key={v} type="button" role="radio" aria-checked={valor === v} className={valor === v ? 'ativo' : ''} onClick={() => mudar(v)}>{t}</button>
      ))}
    </span>
  )
}

export function Dialogo({ titulo, fechar, children, acoes }: { titulo: string; fechar: () => void; children: ReactNode; acoes: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog ref={ref} className="dialogo" onClose={fechar} onCancel={fechar}>
      <h2>{titulo}</h2>
      <div className="dialogo-corpo">{children}</div>
      <div className="acoes">{acoes}</div>
    </dialog>
  )
}

export const brl = (v: number | null | undefined): string => (v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }))
export const pct = (v: number | null | undefined, casas = 0): string => (v == null ? '—' : `${numero(v * 100, casas)}%`)
export const dataHora = (iso: string): string => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
export const data = (iso: string): string => new Date(iso.length === 10 ? `${iso}T12:00` : iso).toLocaleDateString('pt-BR')

function PrimSvg({ p }: { p: Prim }) {
  switch (p.t) {
    case 'texto':
      return (
        <text x={p.ex ? undefined : p.x} y={p.ex ? undefined : p.y} transform={p.ex ? `translate(${p.x} ${p.y}) scale(${p.ex} 1)` : undefined} fontSize={p.pt * PT} fontWeight={p.negrito ? 700 : 400} fill={p.branco ? '#fff' : '#000'} xmlSpace="preserve">
          {p.s}
        </text>
      )
    case 'ret':
      return <rect x={p.x} y={p.y} width={p.w} height={p.h} rx={p.raio} fill={p.cheio ? '#000' : 'none'} stroke={p.cheio ? undefined : '#000'} strokeWidth={p.cheio ? undefined : (p.esp ?? 0.2)} />
    case 'linha':
      return <line x1={p.x1} y1={p.y1} x2={p.x2} y2={p.y2} stroke="#000" strokeWidth={p.esp} strokeLinecap={p.redonda ? 'round' : 'butt'} />
    case 'circulo':
      return <circle cx={p.x} cy={p.y} r={p.r} fill="none" stroke="#000" strokeWidth={p.esp} />
  }
}

/** Desenho em milímetros reais: 1 mm na tela = 1 mm na régua (a 96 ppp de referência do CSS). */
export function DesenhoSvg({ d, escala = 1, titulo }: { d: Desenho; escala?: number; titulo: string }) {
  return (
    <svg role="img" aria-label={titulo} viewBox={`0 0 ${d.w} ${d.h}`} width={`${d.w * escala}mm`} height={`${d.h * escala}mm`} fontFamily="Arimo, Arial, Helvetica, sans-serif" className="desenho">
      <rect width={d.w} height={d.h} fill="#fff" />
      {d.prims.map((p, i) => <PrimSvg key={i} p={p} />)}
    </svg>
  )
}

/** Rasteriza o desenho na resolução da impressora, em preto e branco (para o ZPL e a prévia fiel). */
export async function rasterizar(d: Desenho, dpi: number): Promise<{ w: number; h: number; pontos: Uint8Array; png: string }> {
  await Promise.all([document.fonts.load('10px Arimo'), document.fonts.load('bold 10px Arimo')])
  const k = dpi / 25.4
  const w = Math.round(d.w * k)
  const h = Math.round(d.h * k)
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  const g = cv.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, w, h)
  // Desenha direto em pixels: com g.scale(), o texto seria composto em ~2 px e os espaços entre letras sairiam errados.
  for (const p of d.prims) {
    g.fillStyle = '#000'
    g.strokeStyle = '#000'
    if (p.t === 'texto') {
      g.save()
      g.font = `${p.negrito ? 'bold ' : ''}${p.pt * PT * k}px Arimo`
      g.fillStyle = p.branco ? '#fff' : '#000'
      g.translate(p.x * k, p.y * k)
      g.scale(p.ex ?? 1, 1)
      g.fillText(p.s, 0, 0)
      g.restore()
    } else if (p.t === 'ret') {
      g.beginPath()
      g.roundRect(p.x * k, p.y * k, p.w * k, p.h * k, (p.raio ?? 0) * k)
      if (p.cheio) g.fill()
      else { g.lineWidth = Math.max(1, (p.esp ?? 0.2) * k); g.stroke() }
    } else if (p.t === 'linha') {
      g.beginPath()
      g.lineWidth = Math.max(1, p.esp * k)
      g.lineCap = p.redonda ? 'round' : 'butt'
      g.moveTo(p.x1 * k, p.y1 * k)
      g.lineTo(p.x2 * k, p.y2 * k)
      g.stroke()
    } else {
      g.beginPath()
      g.lineWidth = Math.max(1, p.esp * k)
      g.arc(p.x * k, p.y * k, p.r * k, 0, Math.PI * 2)
      g.stroke()
    }
  }
  const img = g.getImageData(0, 0, w, h)
  const pontos = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) {
    const v = (img.data[i * 4]! + img.data[i * 4 + 1]! + img.data[i * 4 + 2]!) / 3
    const preto = v < 140
    pontos[i] = preto ? 1 : 0
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = preto ? 0 : 255
  }
  g.putImageData(img, 0, 0)
  return { w, h, pontos, png: cv.toDataURL('image/png') }
}
