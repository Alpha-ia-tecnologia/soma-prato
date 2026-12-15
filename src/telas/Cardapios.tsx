import { useEffect, useState } from 'react'
import {
  FORMATOS, IDS_FORMATO, MODELOS_LAYOUT, novoCardapio, TIPOS_CARDAPIO,
  type Cardapio, type CardapioPronto, type Formato, type Identidade, type ItemPronto, type Layout, type Mostrar, type Mudanca, type Pendente, type TipoCardapio,
} from '../../shared/cardapio.ts'
import { api, enviarArquivo } from '../api.ts'
import { ir } from '../App.tsx'
import { Escala, VistaCardapio } from '../cardapio/Vista.tsx'
import { useApp, type Doc } from '../estado.tsx'
import { Icone } from '../icones.tsx'
import { data } from '../ui.tsx'
import { Editor } from './cardapio/Editor.tsx'
import { Identidade as TelaIdentidade } from './cardapio/Identidade.tsx'
import { PratosEFotos } from './cardapio/PratosEFotos.tsx'
import { confirmarRegistro } from './prato/aplicar.ts'
import { useGravador } from './prato/Entrada.tsx'

export type Resumo = { publicado: { numero: number; em: string; por: string } | null; mudancas: Mudanca[]; pendentes: Pendente[]; pronto: CardapioPronto }

/** Imagens no app passam pelo login. */
export const urlArquivo = (id: string): string => `/api/arquivos/${id}`

export const codigoNovo = (): string => {
  const b = crypto.getRandomValues(new Uint8Array(12))
  return [...b].map((x) => 'abcdefghijkmnpqrstuvwxyz23456789'[x % 32]).join('')
}

/** Pratos que podem entrar: tabela aprovada pelo RT e preço validado pelo gestor. */
export function usePratosProntos() {
  const { e } = useApp()
  return e.pratos.map((d) => d.dados).filter((p) => !p.arquivado && p.tipo === 'prato' && e.aprovacoes[p.id] && e.validacoes[p.id])
}

export function TelaCardapios({ aba, id }: { aba?: string; id?: string }) {
  if (aba === 'editar' && id) return <Editor id={id} />
  if (aba === 'novo') return <NovoCardapio />
  return (
    <div className="pagina">
      <div className="cabecalho">
        <div>
          <h1>Cardápios</h1>
          <p className="subtitulo">Preço, peso e calorias vêm da ficha aprovada de cada prato.</p>
        </div>
        {(aba ?? 'lista') === 'lista' && <a className="botao primario" href="#/cardapios/novo"><Icone nome="mais_sinal" /> Novo cardápio</a>}
      </div>
      <nav className="abas abas-cardapio" aria-label="Cardápios">
        <a href="#/cardapios" aria-current={!aba ? 'page' : undefined}>Cardápios</a>
        <a href="#/cardapios/pratos" aria-current={aba === 'pratos' ? 'page' : undefined}>Pratos e fotos</a>
        <a href="#/cardapios/identidade" aria-current={aba === 'identidade' ? 'page' : undefined}>Identidade visual</a>
      </nav>
      {aba === 'pratos' ? <PratosEFotos /> : aba === 'identidade' ? <TelaIdentidade /> : <Lista />}
    </div>
  )
}

function Lista() {
  const { avisar } = useApp()
  const prontos = usePratosProntos()
  const [lista, setLista] = useState<(Doc<Cardapio> & Resumo)[] | null>(null)
  useEffect(() => {
    api<(Doc<Cardapio> & Resumo)[]>('GET', '/api/cardapios').then(setLista).catch((err: Error) => avisar(err.message, 'erro'))
  }, [avisar])
  if (!lista) return <p className="vazio-curto">Carregando…</p>
  return (
    <>
      {!prontos.length && (
        <div className="faixa-alerta">
          <p>Nenhum prato pode entrar num cardápio ainda. Cada prato precisa da tabela aprovada pelo RT e do preço de venda validado pelo gestor, no passo Preço.</p>
        </div>
      )}
      {!lista.length ? (
        <div className="vazio">
          <p>Nenhum cardápio ainda.</p>
          <a className="botao primario" href="#/cardapios/novo">Criar o primeiro cardápio</a>
        </div>
      ) : (
        <ul className="lista-cardapios">
          {lista.map((d) => {
            const f = FORMATOS[d.dados.formato]
            const avisos = [
              ...(d.mudancas.length ? [d.mudancas.length === 1 ? '1 prato mudou desde a publicação' : `${d.mudancas.length} pratos mudaram desde a publicação`] : []),
              ...(d.pendentes.length ? [d.pendentes.length === 1 ? '1 prato ficou de fora' : `${d.pendentes.length} pratos ficaram de fora`] : []),
            ]
            return (
              <li key={d.dados.id}>
                <a href={`#/cardapios/editar/${d.dados.id}`}>
                  <span className="lc-miniatura" aria-hidden="true">
                    <span className={`lc-papel${f.h && f.w / f.h > 1.2 ? ' largo' : ''}`} style={{ aspectRatio: `${f.w} / ${f.h ?? Math.round(f.w * 1.6)}` }}>
                      <Escala largura={f.w} altura={f.h}>
                        <VistaCardapio c={d.pronto} urlImagem={urlArquivo} link={null} />
                      </Escala>
                    </span>
                  </span>
                  <span className="lc-texto">
                    <span className="lc-nome">{d.dados.nome}</span>
                    <span className="lc-detalhe">{f.nome}. {d.publicado ? `Versão ${d.publicado.numero} no ar desde ${data(d.publicado.em)}` : 'Ainda não publicado'}</span>
                    {avisos.map((x) => <span key={x} className="lc-aviso">{x}</span>)}
                  </span>
                </a>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}

type Proposta = {
  titulo: string; subtitulo: string; rodape: string
  secoes: Cardapio['secoes']
  descricoes: { pratoId: string; nome: string; texto: string; barrada: string | null }[]
  layouts: Layout[]; mostrar: Mostrar; resposta: string
}
type RespostaIa = { registroId: string; transcricao: string | null; itens: ItemPronto[]; identidade: Identidade; empresa: string; proposta: Proposta }

/** Junta a proposta da IA com os pratos prontos, para mostrar cada opção como vai sair. */
function previa(r: RespostaIa, formato: Formato, layout: Layout, aceitas: Set<string>): CardapioPronto {
  const itens = new Map(r.itens.map((i) => [i.pratoId, i]))
  const sugeridas = new Map(r.proposta.descricoes.filter((d) => aceitas.has(d.pratoId)).map((d) => [d.pratoId, d.texto]))
  const p = r.proposta
  return {
    empresa: r.empresa, titulo: p.titulo, subtitulo: p.subtitulo, rodape: p.rodape, formato, layout, identidade: r.identidade, mostrar: p.mostrar, pendentes: [],
    secoes: p.secoes.map((s) => ({
      id: s.id, titulo: s.titulo,
      itens: s.itens.flatMap((x) => {
        const it = itens.get(x.pratoId)
        if (!it) return []
        const nova = !it.descricao ? sugeridas.get(x.pratoId) : undefined
        return [{ ...it, descricao: nova ?? it.descricao, descricaoIa: nova ? true : it.descricaoIa }]
      }),
    })),
  }
}

function NovoCardapio() {
  const { e, avisar, definir } = useApp()
  const prontos = usePratosProntos()
  const [tipo, setTipo] = useState<TipoCardapio>('executivo')
  const [formato, setFormato] = useState<Formato>('a4')
  const [pedido, setPedido] = useState('')
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [r, setR] = useState<RespostaIa | null>(null)
  const [escolhido, setEscolhido] = useState(0)
  const [aceitas, setAceitas] = useState<Set<string>>(new Set())
  const g = useGravador(120)

  const criar = async (c: Cardapio, descricoes: { pratoId: string; texto: string }[]): Promise<void> => {
    await api('PUT', `/api/cardapios/${c.id}`, { dados: c, rev: 0 })
    for (const d of descricoes) {
      const atual = e.vitrine[d.pratoId]
      const v = await api<typeof atual>('PUT', `/api/vitrine/${d.pratoId}`, { descricao: d.texto, descricaoIa: true, imagemId: atual?.imagemId ?? null })
      definir((s) => ({ ...s, vitrine: { ...s.vitrine, [d.pratoId]: v! } }))
    }
    ir('cardapios', 'editar', c.id)
  }

  const montarSemIa = async (): Promise<void> => {
    const c = novoCardapio(crypto.randomUUID(), codigoNovo(), tipo, formato)
    c.pedido = pedido
    c.secoes = [{ id: crypto.randomUUID(), titulo: 'Pratos', itens: prontos.map((p) => ({ pratoId: p.id, destaque: false })) }]
    setOcupado('Criando o cardápio…')
    try { await criar(c, []) } catch (err) { avisar((err as Error).message, 'erro') } finally { setOcupado(null) }
  }

  const montarComIa = async (audioId?: string): Promise<void> => {
    setOcupado('A IA está montando 2 ou 3 opções. Leva uns 20 segundos.')
    try {
      const res = await api<RespostaIa>('POST', '/api/ia/cardapio', { tipo, formato, pedido, audioId })
      setR(res)
      setEscolhido(0)
      setAceitas(new Set(res.proposta.descricoes.filter((d) => !d.barrada).map((d) => d.pratoId)))
      if (res.transcricao) setPedido((p) => [p, res.transcricao].filter(Boolean).join('\n'))
    } catch (err) {
      avisar((err as Error).message, 'erro')
    } finally {
      setOcupado(null)
    }
  }

  const gravar = async (): Promise<void> => {
    if (!g.gravando) {
      await g.iniciar().catch((err: Error) => avisar(err.message, 'erro'))
      return
    }
    const f = await g.parar()
    if (!f) return avisar('A gravação ficou muito curta. Tente de novo.', 'erro')
    setOcupado('Enviando o áudio…')
    try {
      const a = await enviarArquivo(f)
      await montarComIa(a.id)
    } catch (err) {
      avisar((err as Error).message, 'erro')
      setOcupado(null)
    }
  }

  const aplicar = async (): Promise<void> => {
    if (!r) return
    const layout = r.proposta.layouts[escolhido]!
    const c: Cardapio = {
      ...novoCardapio(crypto.randomUUID(), codigoNovo(), tipo, formato),
      pedido, titulo: r.proposta.titulo, subtitulo: r.proposta.subtitulo, rodape: r.proposta.rodape,
      mostrar: r.proposta.mostrar, secoes: r.proposta.secoes, layout, opcoes: r.proposta.layouts,
    }
    const descricoes = r.proposta.descricoes.filter((d) => aceitas.has(d.pratoId) && !d.barrada)
    setOcupado('Criando o cardápio…')
    try {
      await criar(c, descricoes)
      void confirmarRegistro(r.registroId, 'confirmado', { layout: layout.nome, descricoes: descricoes.map((d) => d.pratoId) })
    } catch (err) {
      avisar((err as Error).message, 'erro')
    } finally {
      setOcupado(null)
    }
  }

  const descartar = (): void => {
    if (r) void confirmarRegistro(r.registroId, 'descartado', null)
    setR(null)
  }

  if (r) {
    const fmt = FORMATOS[formato]
    return (
      <div className="pagina">
        <button className="discreto voltar-botao" onClick={descartar}>‹ Mudar o pedido</button>
        <h1>Escolha uma opção</h1>
        {r.proposta.resposta && <p className="explica">{r.proposta.resposta}</p>}
        <div className="opcoes-layout" role="radiogroup" aria-label="Opções de layout">
          {r.proposta.layouts.map((l, i) => (
            <button key={l.id} type="button" role="radio" aria-checked={escolhido === i} className={`opcao-layout${escolhido === i ? ' escolhida' : ''}`} onClick={() => setEscolhido(i)}>
              <span className="opcao-previa">
                <Escala largura={fmt.w} altura={fmt.h ? fmt.h : null}>
                  <VistaCardapio c={previa(r, formato, l, aceitas)} urlImagem={urlArquivo} />
                </Escala>
              </span>
              <span className="opcao-nome">{l.nome}</span>
              <span className="opcao-detalhe">{MODELOS_LAYOUT[l.modelo]}{escolhido === i ? '. Escolhida' : ''}</span>
            </button>
          ))}
        </div>

        {r.proposta.descricoes.length > 0 && (
          <section className="bloco">
            <h2>Descrições sugeridas</h2>
            <p className="explica">Só para pratos que ainda não tinham descrição. As marcadas ficam salvas no prato e valem para todos os cardápios.</p>
            <ul className="lista-descricoes">
              {r.proposta.descricoes.map((d) => (
                <li key={d.pratoId}>
                  <label className="marcar">
                    <input type="checkbox" disabled={Boolean(d.barrada)} checked={aceitas.has(d.pratoId) && !d.barrada} onChange={(ev) => {
                      const n = new Set(aceitas)
                      if (ev.target.checked) n.add(d.pratoId)
                      else n.delete(d.pratoId)
                      setAceitas(n)
                    }} />
                    <span><span className="nome-descricao">{d.nome}</span>{d.texto}</span>
                  </label>
                  {d.barrada && <p className="alerta-texto">Não pode ir para o cardápio: {d.barrada}</p>}
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="botoes acoes-fim">
          <button className="primario grande" disabled={Boolean(ocupado)} onClick={() => void aplicar()}>Criar cardápio com esta opção</button>
          <button className="discreto" disabled={Boolean(ocupado)} onClick={descartar}>Descartar</button>
          {ocupado && <span className="entrada-status"><span className="girando" aria-hidden="true" />{ocupado}</span>}
        </div>
      </div>
    )
  }

  return (
    <div className="pagina pagina-media">
      <a className="voltar" href="#/cardapios">Cardápios</a>
      <h1>Novo cardápio</h1>
      <p className="subtitulo">{prontos.length === 1 ? '1 prato pronto' : `${prontos.length} pratos prontos`} para entrar: tabela aprovada e preço validado.</p>

      <fieldset className="escolhas">
        <legend>Tipo</legend>
        <div className="cartoes-escolha">
          {TIPOS_CARDAPIO.map(([id, nome]) => (
            <label key={id} className={`cartao-escolha${tipo === id ? ' escolhido' : ''}`}>
              <input type="radio" name="tipo" value={id} checked={tipo === id} onChange={() => setTipo(id)} />
              <span>{nome}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="escolhas">
        <legend>Formato</legend>
        <div className="cartoes-escolha">
          {IDS_FORMATO.map((id) => {
            const f = FORMATOS[id]
            return (
              <label key={id} className={`cartao-escolha${formato === id ? ' escolhido' : ''}`}>
                <input type="radio" name="formato" value={id} checked={formato === id} onChange={() => setFormato(id)} />
                <span>{f.nome}</span>
                <span className="detalhe">{f.mm ? `${f.mm[0]} × ${f.mm[1]} mm` : f.h ? `${f.w} × ${f.h} px` : `${f.w} px de largura`}</span>
              </label>
            )
          })}
        </div>
      </fieldset>

      {e.recursos.criador ? (
        <>
          <div className="campo">
            <label htmlFor="pedido-cardapio">Como você quer o cardápio</label>
            <textarea id="pedido-cardapio" rows={3} maxLength={2000} value={pedido} onChange={(ev) => setPedido(ev.target.value)}
              placeholder="Por exemplo: separe carnes e opções sem carne, destaque o prato do dia e use um visual rústico." />
            <p className="ajuda">Opcional. A IA escolhe as seções, os textos e 2 ou 3 layouts; preço e nutrição vêm sempre das fichas.</p>
          </div>
          <div className="botoes">
            <button className="primario grande" disabled={Boolean(ocupado) || !prontos.length || g.gravando} onClick={() => void montarComIa()}>Montar com a IA</button>
            {e.recursos.transcricao && (
              <button className={`grande${g.gravando ? ' gravando-botao' : ''}`} disabled={Boolean(ocupado) || !prontos.length} onClick={() => void gravar()}>
                {g.gravando ? `Parar e enviar (${g.segundos} s)` : 'Pedir por voz'}
              </button>
            )}
            <button className="discreto" disabled={Boolean(ocupado) || !prontos.length} onClick={() => void montarSemIa()}>Montar sem a IA</button>
          </div>
        </>
      ) : (
        <div className="botoes">
          <button className="primario grande" disabled={Boolean(ocupado) || !prontos.length} onClick={() => void montarSemIa()}>Criar cardápio</button>
          <p className="ajuda">Com a chave da IA no .env, o app também sugere seções, textos e layouts.</p>
        </div>
      )}
      {ocupado && <p className="entrada-status" role="status"><span className="girando" aria-hidden="true" />{ocupado}</p>}
      {!prontos.length && <p className="alerta-texto">Nenhum prato pronto ainda. Aprove a tabela e valide o preço de venda de pelo menos um prato.</p>}
    </div>
  )
}
