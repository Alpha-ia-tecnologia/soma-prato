import { useEffect, useRef, useState, type RefObject } from 'react'
import { brl } from '../../ui.tsx'
import { Icone, type NomeIcone } from '../../icones.tsx'
import prato from './prato.webp'
import { custoExemplo, ingredientes, metaExemplo, nutrientes, porcao, precoExemplo } from './exemplo.ts'
import './telas.css'

/** Quem pede menos movimento no sistema vê cada tela já no estado final, sem animação nem troca automática. */
function useMenosMovimento(): boolean {
  const [menos, setMenos] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const m = window.matchMedia('(prefers-reduced-motion: reduce)')
    const mudou = (): void => setMenos(m.matches)
    m.addEventListener('change', mudou)
    return () => m.removeEventListener('change', mudou)
  }, [])
  return menos
}

/** Diz se o elemento está na tela. Com `umaVez`, fica verdadeiro depois da primeira aparição. */
export function useVisivel<T extends Element>(umaVez = false): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null)
  const [visivel, setVisivel] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const obs = new IntersectionObserver(([e]) => {
      if (e!.isIntersecting) { setVisivel(true); if (umaVez) obs.disconnect() }
      else if (!umaVez) setVisivel(false)
    }, { threshold: 0.3 })
    obs.observe(el)
    return () => obs.disconnect()
  }, [umaVez])
  return [ref, visivel]
}

/** O número desliza até o valor novo em vez de pular. O valor final é o que vale para leitores de tela. */
export function useNumeroAnimado(valor: number | null): number | null {
  const menos = useMenosMovimento()
  const [mostrado, setMostrado] = useState(valor)
  const atual = useRef(valor)
  useEffect(() => {
    const de = atual.current
    if (menos || valor === null || de === null) { atual.current = valor; setMostrado(valor); return }
    let quadro = 0
    const inicio = performance.now()
    const passo = (agora: number): void => {
      const k = Math.min(1, (agora - inicio) / 420)
      const x = de + (valor - de) * (1 - Math.pow(1 - k, 3))
      atual.current = x
      setMostrado(x)
      if (k < 1) quadro = requestAnimationFrame(passo)
    }
    quadro = requestAnimationFrame(passo)
    return () => cancelAnimationFrame(quadro)
  }, [valor, menos])
  return mostrado
}

const kg = (g: number): string => `${g.toLocaleString('pt-BR')} g`

type Cena = { id: string; aba: string; menu: NomeIcone; titulo: string; passos: number }
const CENAS: Cena[] = [
  { id: 'receita', aba: 'A IA lê a receita', menu: 'ficha', titulo: 'Nova ficha', passos: 8 },
  { id: 'perguntas', aba: 'O app pergunta', menu: 'ficha', titulo: 'Bowl de frango grelhado', passos: 6 },
  { id: 'tabela', aba: 'A RT aprova', menu: 'ficha', titulo: 'Tabela e aprovação', passos: 7 },
  { id: 'preco', aba: 'O preço sai', menu: 'ficha', titulo: 'Preço', passos: 8 },
  { id: 'cardapio', aba: 'O cardápio monta', menu: 'cardapio', titulo: 'Cardápio do almoço', passos: 6 },
]
const MENU: [NomeIcone, string][] = [['inicio', 'Início'], ['ficha', 'Fichas'], ['cardapio', 'Cardápios'], ['etiqueta', 'Etiquetas']]
const RITMO = 700
const PAUSA = 3

/** Uma janela do app que passa sozinha pelas telas, do jeito que elas são. Dá para escolher a tela e pausar. */
export function TelasDoApp() {
  const menos = useMenosMovimento()
  const [ref, visivel] = useVisivel<HTMLElement>()
  const [pausado, setPausado] = useState(false)
  const [{ cena, passo }, setT] = useState({ cena: 0, passo: 0 })
  const rodando = visivel && !pausado && !menos
  useEffect(() => {
    if (!rodando) return
    const id = setInterval(() => {
      setT(({ cena: c, passo: p }) => (p >= CENAS[c]!.passos + PAUSA ? { cena: (c + 1) % CENAS.length, passo: 0 } : { cena: c, passo: p + 1 }))
    }, RITMO)
    return () => clearInterval(id)
  }, [rodando])
  const atual = CENAS[cena]!
  const t = menos ? atual.passos : passo
  const progresso = Math.min(1, passo / (atual.passos + PAUSA))
  const abas = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const lista = abas.current
    const aba = lista?.children[cena]
    if (!lista || !aba || lista.scrollWidth <= lista.clientWidth) return
    const esquerda = aba.getBoundingClientRect().left - lista.getBoundingClientRect().left + lista.scrollLeft - 16
    lista.scrollTo({ left: esquerda, behavior: menos ? 'auto' : 'smooth' })
  }, [cena, menos])
  return (
    <section id="telas" className="ap-telas" ref={ref} aria-labelledby="titulo-telas">
      <div className="ap-limite">
        <div className="ap-telas-texto">
          <h2 id="titulo-telas">Um prato, do caderno à vitrine</h2>
          <p>Estas são as telas do SomaPrato com um prato de exemplo. Escolha uma etapa ou deixe passar sozinho.</p>
        </div>
        <div className="ap-abas-telas" ref={abas} role="tablist" aria-label="Etapas">
          {CENAS.map((c, i) => (
            <button key={c.id} type="button" role="tab" id={`aba-${c.id}`} aria-selected={i === cena} aria-controls="janela-app" onClick={() => setT({ cena: i, passo: 0 })}>
              <span className="ap-aba-numero">{i + 1}</span>
              {c.aba}
              <span className="ap-aba-barra" aria-hidden="true"><span style={{ transform: `scaleX(${i === cena ? (menos ? 1 : progresso) : i < cena ? 1 : 0})` }} /></span>
            </button>
          ))}
          {!menos && (
            <button type="button" className="ap-pausar" onClick={() => setPausado(!pausado)} aria-label={pausado ? 'Continuar a demonstração' : 'Pausar a demonstração'}>
              <svg viewBox="0 0 24 24" aria-hidden="true">{pausado ? <path d="M8 5v14l11-7z" fill="currentColor" /> : <path d="M8 5v14M16 5v14" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />}</svg>
            </button>
          )}
        </div>
        <div className="ap-janela" id="janela-app" role="tabpanel" aria-labelledby={`aba-${atual.id}`}>
          <aside className="ap-janela-menu" aria-hidden="true">
            <img src="/somaprato.png" alt="" width="640" height="153" />
            {MENU.map(([icone, nome]) => (
              <span key={nome} className={icone === atual.menu ? 'ap-ativo' : ''}><Icone nome={icone} />{nome}</span>
            ))}
          </aside>
          <div className="ap-janela-corpo" key={atual.id}>
            <p className="ap-janela-titulo">{atual.titulo}</p>
            {atual.id === 'receita' && <CenaReceita t={t} />}
            {atual.id === 'perguntas' && <CenaPerguntas t={t} />}
            {atual.id === 'tabela' && <CenaTabela t={t} />}
            {atual.id === 'preco' && <CenaPreco t={t} />}
            {atual.id === 'cardapio' && <CenaCardapio t={t} />}
          </div>
        </div>
        <p className="ap-legenda-telas">Telas reproduzidas com dados ilustrativos.</p>
      </div>
    </section>
  )
}

function CenaReceita({ t }: { t: number }) {
  return (
    <div className="ap-cena ap-cena-receita">
      <div className={`ap-foto-receita${t >= 1 ? ' ap-lendo' : ''}`}>
        <span className="ap-papel-receita">
          <b>Bowl de frango</b>
          {ingredientes.map(([nome, g]) => <span key={nome}>{g} g {nome.toLowerCase()}</span>)}
        </span>
        <span className="ap-varredura" />
      </div>
      <div className="ap-lidos">
        <p className="ap-lidos-titulo">{t >= 7 ? 'Tudo conferido' : 'Lido pela IA. Confira cada item'}</p>
        <ul>
          {ingredientes.map(([nome, g], i) => (
            <li key={nome} className={t >= i + 1 ? 'ap-dentro' : ''}>
              <span className={`ap-marca-item${t >= i + 2 ? ' ap-ok' : ''}`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg></span>
              <span>{nome}</span>
              <span className="ap-num">{kg(g)}</span>
            </li>
          ))}
        </ul>
        <span className={`ap-botao-app${t >= 8 ? ' ap-pronto' : ''}`}>Criar ficha</span>
      </div>
    </div>
  )
}

function CenaPerguntas({ t }: { t: number }) {
  const restam = t < 2 ? 2 : t < 5 ? 1 : 0
  const segunda = t >= 3
  return (
    <div className="ap-cena ap-cena-perguntas">
      <div className="ap-guia">
        <div className="ap-guia-cabeca">
          <b>O que falta</b>
          <span className={`ap-pilula${restam === 0 ? ' ap-verde' : ''}`}>{restam === 0 ? 'Tudo respondido' : `${restam} ${restam === 1 ? 'pergunta' : 'perguntas'}`}</span>
        </div>
        {restam > 0 ? (
          <div className="ap-pergunta" key={segunda ? 2 : 1}>
            {!segunda ? (
              <>
                <p>O frango entra na receita cru ou já grelhado?</p>
                <span className="ap-segmentos"><span>Cru</span><span className={t >= 1 ? 'ap-escolhido' : ''}>Grelhado</span></span>
                {t >= 2 && <p className="ap-respondida">Respondida.</p>}
              </>
            ) : (
              <>
                <p>Quanto pesa uma porção servida?</p>
                <span className="ap-campo-app"><span className="ap-digitado">{t >= 4 ? porcao : ''}</span><span className="ap-cursor" /> g</span>
              </>
            )}
          </div>
        ) : (
          <div className="ap-pergunta ap-concluida">
            <p>Tabela pronta. Falta a aprovação da nutricionista.</p>
            <span className="ap-botao-app ap-pronto">Revisar e aprovar</span>
          </div>
        )}
        <div className="ap-guia-botoes"><span>Anterior</span><span>Pular</span><span className="ap-forte">Próxima</span></div>
      </div>
      <div className="ap-secoes-app">
        {['Receita', 'Tabela e aprovação', 'Preço', 'Etiqueta e impressão'].map((s) => <span key={s}>{s}<Icone nome="seta" /></span>)}
      </div>
    </div>
  )
}

function CenaTabela({ t }: { t: number }) {
  return (
    <div className="ap-cena ap-cena-tabela">
      <table className="ap-anvisa">
        <thead>
          <tr><th colSpan={3}>INFORMAÇÃO NUTRICIONAL</th></tr>
          <tr><td colSpan={3}>Porção: {porcao} g (1 bowl)</td></tr>
          <tr className="ap-cabeca-colunas"><td /><td>100 g</td><td>{porcao} g</td></tr>
        </thead>
        <tbody>
          {nutrientes.map(([nome, cem, total], i) => (
            <tr key={nome} className={t >= i + 1 ? 'ap-dentro' : ''}><td>{nome}</td><td>{cem}</td><td>{total}</td></tr>
          ))}
        </tbody>
      </table>
      <div className="ap-aprovacao">
        <p>Conferida item a item pela nutricionista responsável técnica antes de ir para a etiqueta.</p>
        <span className={`ap-botao-app${t >= 5 ? ' ap-apertado' : ''}`}>Aprovar tabela</span>
        <span className={`ap-carimbo${t >= 6 ? ' ap-dentro' : ''}`}>Aprovada<small>versão 1</small></span>
      </div>
    </div>
  )
}

function CenaPreco({ t }: { t: number }) {
  const maior = Math.max(...ingredientes.map((i) => i[2]))
  const preco = useNumeroAnimado(t >= 7 ? precoExemplo : 0)
  return (
    <div className="ap-cena ap-cena-preco">
      <ul className="ap-barras">
        {ingredientes.map(([nome, , centavos], i) => (
          <li key={nome}>
            <span>{nome}</span>
            <span className="ap-trilho"><span style={{ transform: `scaleX(${t >= i + 1 ? centavos / maior : 0})` }} /></span>
            <span className="ap-num">{brl(centavos / 100)}</span>
          </li>
        ))}
      </ul>
      <div className="ap-conta-preco">
        <span>Custo da porção <b>{brl(custoExemplo)}</b></span>
        <span>Meta de CMV <b>{metaExemplo}%</b></span>
        <span className="ap-preco-grande">Preço sugerido <b>{brl(preco)}</b></span>
        <span className={`ap-pilula ap-verde${t >= 8 ? ' ap-dentro' : ' ap-fora'}`}>Preço validado</span>
      </div>
    </div>
  )
}

function CenaCardapio({ t }: { t: number }) {
  const formato = t < 2 ? 'a4' : t < 4 ? 'tv' : 'insta'
  const nomes = { a4: 'A4 impresso', tv: 'TV', insta: 'Instagram' } as const
  return (
    <div className="ap-cena ap-cena-cardapio">
      <div className="ap-formatos">{(Object.keys(nomes) as (keyof typeof nomes)[]).map((f) => <span key={f} className={f === formato ? 'ap-escolhido' : ''}>{nomes[f]}</span>)}</div>
      <div className={`ap-folha-cardapio ap-${formato}`}>
        <b className="ap-cardapio-nome">Almoço</b>
        <img src={prato} alt="" width="1774" height="887" loading="lazy" />
        <span className="ap-cardapio-linha"><b>Bowl de frango grelhado</b><i /><b>{brl(precoExemplo)}</b></span>
        <span className="ap-cardapio-detalhe">{porcao} g, {nutrientes[0]![2]} kcal</span>
        <span className="ap-cardapio-linha ap-apagada"><b>Salada da casa</b><i /><b>—</b></span>
      </div>
      <span className={`ap-aviso-app${t >= 5 ? ' ap-dentro' : ''}`}>Link do cardápio copiado</span>
    </div>
  )
}

/** Na cozinha: o celular escolhe o prato e manda imprimir; a etiqueta sai da impressora térmica. Repete enquanto está na tela. */
export function Cozinha() {
  const menos = useMenosMovimento()
  const [ref, visivel] = useVisivel<HTMLElement>()
  const [t, setT] = useState(0)
  const FIM = 9
  useEffect(() => {
    if (!visivel || menos) return
    const id = setInterval(() => setT((x) => (x >= FIM + 2 ? 0 : x + 1)), 800)
    return () => clearInterval(id)
  }, [visivel, menos])
  const p = menos ? FIM : t
  const hoje = new Date()
  const validade = new Date(hoje.getTime() + 3 * 864e5)
  const lote = `L${hoje.toLocaleDateString('sv-SE').slice(2).replace(/-/g, '')}`
  const dia = (d: Date): string => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
  const tela = p < 2 ? 'lista' : p < 5 ? 'conferir' : 'imprimindo'
  return (
    <section className="ap-cozinha" ref={ref} aria-labelledby="titulo-cozinha">
      <div className="ap-limite">
        <div className="ap-cozinha-texto">
          <h2 id="titulo-cozinha">Na cozinha, a etiqueta sai pelo celular</h2>
          <p>Quem imprime escolhe o prato, confere lote e validade e manda para a impressora térmica. A etiqueta só aparece para pratos com a tabela aprovada.</p>
        </div>
        <div className="ap-bancada-cozinha" aria-hidden="true">
          <div className="ap-celular">
            <div className="ap-celular-tela">
              <b className="ap-celular-titulo">{tela === 'lista' ? 'Etiquetas' : 'Bowl de frango grelhado'}</b>
              {tela === 'lista' && (
                <ul className="ap-celular-lista">
                  {['Bowl de frango grelhado', 'Lasanha à bolonhesa', 'Mousse de maracujá'].map((n, i) => (
                    <li key={n} className={i === 0 && p >= 1 ? 'ap-tocado' : ''}><span className="ap-bolinha" />{n}<span>Imprimir</span></li>
                  ))}
                </ul>
              )}
              {tela === 'conferir' && (
                <div className="ap-celular-form">
                  <span>Lote<b>{lote}</b></span>
                  <span>Validade<b>{dia(validade)}</b></span>
                  <span>Quantidade<b>{p >= 3 ? 10 : 1}</b></span>
                  <span className={`ap-botao-app ap-pronto${p >= 4 ? ' ap-apertado' : ''}`}>Imprimir 10 etiquetas</span>
                </div>
              )}
              {tela === 'imprimindo' && (
                <div className="ap-celular-status">
                  <span className="ap-girando" />
                  <b>{p >= 8 ? '10 etiquetas impressas' : 'Imprimindo…'}</b>
                  <small>Impressora da cozinha</small>
                </div>
              )}
            </div>
          </div>
          <div className="ap-impressora">
            <span className="ap-boca" />
            <div className="ap-saida">
            <div className={`ap-etiqueta-saindo${p >= 5 ? ' ap-saindo' : ''}${p >= FIM + 1 ? ' ap-cortada' : ''}`}>
              <b>Bowl de frango grelhado</b>
              <span className="ap-etq-tabela">
                <span>INFORMAÇÃO NUTRICIONAL</span>
                {nutrientes.map(([nome, , total]) => <span key={nome}><i>{nome}</i><i>{total}</i></span>)}
              </span>
              <span className="ap-etq-rodape"><i>Lote {lote}</i><i>Val. {dia(validade)}</i></span>
            </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
