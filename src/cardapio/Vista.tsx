import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import qrcode from 'qrcode-generator'
import { numero } from '../../shared/arredondar.ts'
import { FONTES, FORMATOS, gruposAlergenicos, NOME_GRUPO, precoBR, type CardapioPronto, type ItemPronto } from '../../shared/cardapio.ts'
import css from './cardapio.css?raw'
import './cardapio.css'

/** A folha do cardápio, a mesma usada na exportação. */
export const CSS_CARDAPIO = css

type Grupo = keyof typeof NOME_GRUPO
const DESENHO: Record<Grupo, ReactNode> = {
  cereais: <><path d="M12 21V8" /><path d="M12 9c-2.5-.3-3.6-2-3.6-4 2.3.2 3.6 1.7 3.6 4zM12 9c2.5-.3 3.6-2 3.6-4-2.3.2-3.6 1.7-3.6 4zM12 14c-2.5-.3-3.6-2-3.6-4 2.3.2 3.6 1.7 3.6 4zM12 14c2.5-.3 3.6-2 3.6-4-2.3.2-3.6 1.7-3.6 4z" /></>,
  leite: <path d="M9 3h6M9.5 3v3.2L7.5 10v10.5h9V10l-2-3.8V3M7.5 13h9" />,
  ovo: <path d="M12 3.5c3.6 0 6 5.4 6 9.6a6 6 0 0 1-12 0c0-4.2 2.4-9.6 6-9.6z" />,
  peixe: <><path d="M3.5 12c2.6-4 6-5.6 9.4-5.6 3 0 5.2 2.4 6.6 5.6-1.4 3.2-3.6 5.6-6.6 5.6-3.4 0-6.8-1.6-9.4-5.6z" /><path d="M19.5 12l2-3v6z" /><circle cx="8" cy="11" r="0.6" /></>,
  crustaceos: <><path d="M17 5.5c-4.5-.5-10 2.2-10 7.5 0 3 2.2 5.5 5 5.5" /><path d="M12 18.5l-2.5 2M12 18.5l.5 2.6M17 5.5c1.4 1 2 2.6 2 4.4M9.5 9.5l-3-1.5M8.3 13H5" /></>,
  soja: <><path d="M5 15.5c0-5 4.5-10 10.5-10.5 2.5 0 3.5 1.5 3.5 3.5C18.5 14.5 13.5 19 8.5 19 6.3 19 5 17.6 5 15.5z" /><circle cx="9.5" cy="14.5" r="1.4" /><circle cx="14.3" cy="9.7" r="1.4" /></>,
  amendoim: <path d="M12 3.5c2.6 0 4.2 2 4.2 4.2 0 1.6-1 2.6-1 4.3s1.5 2.6 1.5 4.6c0 2.6-2.1 4.4-4.7 4.4s-4.7-1.8-4.7-4.4c0-2 1.5-2.9 1.5-4.6s-1-2.7-1-4.3C7.8 5.5 9.4 3.5 12 3.5z" />,
  castanhas: <><path d="M5 10.5h14c0 5.5-3.2 9.5-7 9.5s-7-4-7-9.5z" /><path d="M4.5 10.5c.3-3.2 3.6-5.5 7.5-5.5s7.2 2.3 7.5 5.5M12 5V3" /></>,
  latex: <path d="M8 21v-7.5L5.8 10c-.6-1 .9-2 1.6-1.1L9 11V4.5a1 1 0 0 1 2 0V10V3.5a1 1 0 0 1 2 0V10V4.5a1 1 0 0 1 2 0V11V6.5a1 1 0 0 1 2 0V15c0 3.3-2 6-4.5 6z" />,
}

export function IconeAlergenico({ grupo }: { grupo: Grupo }) {
  return <span className="cdp-icone" title={`Contém ${NOME_GRUPO[grupo].toLowerCase()}`}><svg viewBox="0 0 24 24" aria-hidden="true">{DESENHO[grupo]}</svg></span>
}

/** QR code em SVG, módulos em um único path. */
export function Qr({ texto, rotulo }: { texto: string; rotulo: string }) {
  const q = qrcode(0, 'M')
  q.addData(texto)
  q.make()
  const n = q.getModuleCount()
  let d = ''
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`
  return <svg viewBox={`0 0 ${n} ${n}`} role="img" aria-label={rotulo} shapeRendering="crispEdges"><path d={d} fill="#000" /></svg>
}

const K_MIN = 0.62
const K_MAX = 1.5

type Props = {
  c: CardapioPronto
  /** Endereço de cada imagem (logo e pratos): no app passa pelo login; no link público, pelo código. */
  urlImagem: (id: string) => string
  /** Endereço público, para o QR code. */
  link?: string | null
  /** Avisa se o cardápio coube na página, e com que redução. */
  medido?: (m: { k: number; cabe: boolean }) => void
}

/** Desenho do cardápio no tamanho real do formato (px CSS). */
export function VistaCardapio({ c, urlImagem, link, medido }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const f = FORMATOS[c.formato]
  const [k, setK] = useState(1)
  const L = c.layout
  const mostrar = c.mostrar
  const imagens = mostrar.imagens && L.imagens
  const grupos = mostrar.alergenicos ? [...new Set(c.secoes.flatMap((s) => s.itens.flatMap((i) => gruposAlergenicos(i.alergenicos))))] : []
  const temIlustracao = imagens && c.secoes.some((s) => s.itens.some((i) => i.imagem?.ia))

  // Ajusta a letra à altura do formato: reduz até 62% para caber; com sobra (poucos pratos), aumenta até 150%.
  const ultimo = useRef('')
  const medir = (): void => {
    const el = ref.current
    if (!el) return
    let final = 1
    let coube = true
    if (f.h !== null) {
      const cabe = (x: number): boolean => { el.style.setProperty('--k', String(x)); return el.scrollHeight <= f.h! + 1 }
      el.style.height = 'auto'
      const buscar = (lo: number, hi: number): number => {
        for (let n = 0; n < 7; n++) { const m = (lo + hi) / 2; if (cabe(m)) lo = m; else hi = m }
        return Math.floor(lo * 1000) / 1000
      }
      if (cabe(1)) final = cabe(K_MAX) ? K_MAX : buscar(1, K_MAX)
      else if (!cabe(K_MIN)) { final = K_MIN; coube = false }
      else final = buscar(K_MIN, 1)
      el.style.height = ''
      el.style.setProperty('--k', String(final))
    }
    if (Math.abs(final - k) > 0.0005) setK(final)
    const chave = `${final}|${coube}`
    if (chave !== ultimo.current) { ultimo.current = chave; medido?.({ k: final, cabe: coube }) }
  }
  useLayoutEffect(medir)
  useEffect(() => {
    void document.fonts.ready.then(medir)
    const imgs = [...(ref.current?.querySelectorAll('img') ?? [])]
    imgs.forEach((i) => i.addEventListener('load', medir))
    return () => imgs.forEach((i) => i.removeEventListener('load', medir))
  })

  const estilo = {
    '--w': `${f.w}px`, ...(f.h ? { '--h': `${f.h}px` } : {}), '--k': k,
    '--c-fundo': c.identidade.cores.fundo, '--c-texto': c.identidade.cores.texto, '--c-destaque': c.identidade.cores.destaque, '--c-apoio': c.identidade.cores.apoio,
    '--f-tit': FONTES[c.identidade.fonteTitulo].css, '--f-txt': FONTES[c.identidade.fonteTexto].css,
  } as CSSProperties
  const classes = ['cdp', `cdp-${c.formato}`, `cdp-${L.modelo}`, `cdp-fundo-${L.fundo}`, `cdp-estilo-${c.identidade.estilo}`, `cdp-dens-${L.densidade}`, `cdp-al-${L.alinhamento}`, `cdp-sep-${L.separador}`]

  // No modelo "destaque", o prato principal é o primeiro marcado como destaque, ou o primeiro de todos.
  const todos = c.secoes.flatMap((s) => s.itens)
  const principalId = L.modelo === 'destaque' ? (todos.find((i) => i.destaque) ?? todos[0])?.pratoId : undefined
  const item = (i: ItemPronto): ReactNode => {
    const principal = i.pratoId === principalId
    const meta = [
      mostrar.porcao && i.porcao ? i.porcao : null,
      mostrar.kcal && i.kcal !== null ? `${numero(i.kcal, 0)} kcal` : null,
      mostrar.proteinas && i.proteinas !== null ? `${numero(i.proteinas, 1)} g de proteínas` : null,
    ].filter(Boolean)
    const gs = mostrar.alergenicos ? gruposAlergenicos(i.alergenicos) : []
    const selos = mostrar.selos ? [i.semGluten && 'Sem glúten', i.semLactose && 'Sem lactose'].filter(Boolean) : []
    return (
      <article key={i.pratoId} className={`cdp-item${i.destaque ? ' destaque' : ''}${principal ? ' principal' : ''}`}>
        {imagens && i.imagem && (
          <figure className="cdp-foto">
            <img src={urlImagem(i.imagem.id)} alt="" />
            {i.imagem.ia && <figcaption className="cdp-ilus">Ilustração</figcaption>}
          </figure>
        )}
        <div className="cdp-info">
          <div className="cdp-linha">
            <h3 className="cdp-nome">{i.nome}</h3>
            {mostrar.preco && <><span className="cdp-pontos" aria-hidden="true" /><span className="cdp-preco">{precoBR(i.preco)}</span></>}
          </div>
          {mostrar.descricao && i.descricao && <p className="cdp-desc">{i.descricao}</p>}
          {(meta.length > 0 || gs.length > 0 || selos.length > 0) && (
            <div className="cdp-meta">
              {meta.map((m) => <span key={m}>{m}</span>)}
              {(gs.length > 0 || selos.length > 0) && (
                <span className="cdp-selos">
                  {gs.map((g) => <IconeAlergenico key={g} grupo={g} />)}
                  {selos.map((s) => <span key={s as string} className="cdp-selo">{s}</span>)}
                </span>
              )}
            </div>
          )}
        </div>
      </article>
    )
  }

  return (
    <div ref={ref} className={classes.join(' ')} style={estilo} lang="pt-BR">
      <header className="cdp-topo">
        {c.identidade.logoId ? <img className={`cdp-logo cdp-logo-${L.logo}`} src={urlImagem(c.identidade.logoId)} alt={c.empresa} /> : <div className="cdp-marca">{c.empresa}</div>}
        {c.titulo && <h1 className="cdp-titulo">{c.titulo}</h1>}
        {c.subtitulo && <p className="cdp-sub">{c.subtitulo}</p>}
      </header>
      <div className="cdp-corpo">
        {c.secoes.filter((s) => s.itens.length).map((s) => (
          <section key={s.id} className="cdp-secao">
            {s.titulo && <h2>{s.titulo}</h2>}
            <div className="cdp-itens" style={{ '--col': L.modelo === 'lista' && c.formato !== 'tv' ? 1 : L.colunas } as CSSProperties}>{s.itens.map(item)}</div>
          </section>
        ))}
      </div>
      <footer className="cdp-rodape">
        <div className="cdp-rodape-texto">
          {c.rodape && <p className="cdp-rodape-frase">{c.rodape}</p>}
          {grupos.length > 0 && <p className="cdp-legenda">{grupos.map((g) => <span key={g}><IconeAlergenico grupo={g} />{NOME_GRUPO[g]}</span>)}</p>}
          <p className="cdp-nota">
            {mostrar.kcal || mostrar.proteinas ? 'Valores por porção, da tabela nutricional aprovada. ' : ''}
            {temIlustracao ? 'Imagens marcadas como ilustração foram geradas por IA e não são fotos do prato.' : ''}
          </p>
        </div>
        {link && c.formato !== 'delivery' && (
          <div className="cdp-qr">
            <Qr texto={link} rotulo="QR code do cardápio on-line" />
            <span>Cardápio on-line</span>
          </div>
        )}
      </footer>
    </div>
  )
}

/** Mostra o cardápio reduzido para caber na largura disponível, sem mudar o tamanho real. */
export function Escala({ largura, altura, children, max = 1 }: { largura: number; altura: number | null; children: ReactNode; max?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  const [h, setH] = useState(altura ?? 0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      setW(el.clientWidth)
      const filho = el.firstElementChild?.firstElementChild as HTMLElement | null
      if (filho) setH(filho.offsetHeight)
    })
    ro.observe(el)
    const filho = el.firstElementChild?.firstElementChild as HTMLElement | null
    if (filho) ro.observe(filho)
    return () => ro.disconnect()
  }, [])
  const s = w ? Math.min(max, w / largura) : 0
  return (
    <div ref={ref} className="escala" style={{ height: (altura ?? h) * s || undefined }}>
      <div style={{ width: largura, transform: `scale(${s})`, transformOrigin: '0 0', visibility: s ? 'visible' : 'hidden' }}>{children}</div>
    </div>
  )
}
