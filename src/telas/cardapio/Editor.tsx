import { useCallback, useEffect, useRef, useState } from 'react'
import {
  FORMATOS, MODELOS_LAYOUT, NOME_MOSTRAR,
  type Cardapio, type CardapioPronto, type ItemPronto, type Layout, type Mostrar,
} from '../../../shared/cardapio.ts'
import { api, enviarArquivo } from '../../api.ts'
import { exportarCardapio } from '../../cardapio/exportar.ts'
import { Escala, Qr, VistaCardapio } from '../../cardapio/Vista.tsx'
import { useApp, type Doc } from '../../estado.tsx'
import { Campo, dataHora, Segmentos } from '../../ui.tsx'
import { urlArquivo, type Resumo } from '../Cardapios.tsx'
import { confirmarRegistro } from '../prato/aplicar.ts'
import { useGravador } from '../prato/Entrada.tsx'

type Versao = { id: string; numero: number; publicado_por: string; publicado_em: string }
type Detalhe = Resumo & { doc: Doc<Cardapio>; pronto: CardapioPronto; versoes: Versao[]; elegiveis: { id: string; nome: string }[] }
type Ajuste = {
  registroId: string; transcricao: string | null; resposta: string; layout: Layout
  destacar: string[]; tirarDestaque: string[]; mostrar: Mostrar | null; ordem: { secao: string; pratoIds: string[] }[] | null
}

/** A prévia muda na hora: os pratos já conhecidos são rearrumados aqui; os novos chegam quando o servidor responde. */
function previaLocal(base: CardapioPronto, c: Cardapio): CardapioPronto {
  const itens = new Map<string, ItemPronto>(base.secoes.flatMap((s) => s.itens.map((i) => [i.pratoId, i] as const)))
  return {
    ...base, titulo: c.titulo, subtitulo: c.subtitulo, rodape: c.rodape, layout: c.layout, mostrar: c.mostrar, formato: c.formato,
    secoes: c.secoes.map((s) => ({ id: s.id, titulo: s.titulo, itens: s.itens.flatMap((x) => { const it = itens.get(x.pratoId); return it ? [{ ...it, destaque: x.destaque }] : [] }) })),
  }
}

/** Aplica o que a IA devolveu, sem perder prato: o que ela não citar volta para a última seção. */
function aplicarAjuste(c: Cardapio, r: Ajuste): Cardapio {
  let secoes = c.secoes
  if (r.ordem?.length) {
    const destaque = new Map(c.secoes.flatMap((s) => s.itens.map((i) => [i.pratoId, i.destaque] as const)))
    const usados = new Set<string>()
    secoes = r.ordem.map((o) => {
      const antiga = c.secoes.find((s) => s.titulo.trim().toLowerCase() === o.secao.trim().toLowerCase())
      const itens = o.pratoIds.filter((id) => destaque.has(id) && !usados.has(id) && usados.add(id)).map((pratoId) => ({ pratoId, destaque: destaque.get(pratoId)! }))
      return { id: antiga?.id ?? crypto.randomUUID(), titulo: o.secao.trim().slice(0, 80), itens }
    })
    const sobra = [...destaque.keys()].filter((id) => !usados.has(id)).map((pratoId) => ({ pratoId, destaque: destaque.get(pratoId)! }))
    if (sobra.length) secoes[secoes.length - 1]!.itens.push(...sobra)
    secoes = secoes.filter((s) => s.itens.length)
  }
  secoes = secoes.map((s) => ({ ...s, itens: s.itens.map((i) => ({ ...i, destaque: r.destacar.includes(i.pratoId) ? true : r.tirarDestaque.includes(i.pratoId) ? false : i.destaque })) }))
  return { ...c, layout: r.layout, mostrar: r.mostrar ?? c.mostrar, secoes }
}

const mover = <T,>(xs: T[], i: number, d: -1 | 1): T[] => {
  const j = i + d
  if (j < 0 || j >= xs.length) return xs
  const n = [...xs]
  ;[n[i], n[j]] = [n[j]!, n[i]!]
  return n
}

export function Editor({ id }: { id: string }) {
  const { e, avisar } = useApp()
  const [det, setDet] = useState<Detalhe | null>(null)
  const [c, setC] = useState<Cardapio | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [medida, setMedida] = useState<{ k: number; cabe: boolean } | null>(null)
  // No celular, editar e ver a prévia se alternam; no computador ficam lado a lado.
  const [modo, setModo] = useState<'editar' | 'previa'>('previa')
  const rev = useRef(0)
  const fila = useRef<Cardapio | null>(null)
  const emVoo = useRef<Promise<void> | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const vista = useRef<HTMLDivElement>(null)

  const carregar = useCallback(async () => {
    const d = await api<Detalhe>('GET', `/api/cardapios/${id}`)
    rev.current = d.doc.rev
    setDet(d)
    setC(d.doc.dados)
  }, [id])
  useEffect(() => { carregar().catch((err: Error) => avisar(err.message, 'erro')) }, [carregar, avisar])

  const enviar = useCallback((): Promise<void> => {
    if (emVoo.current) return emVoo.current
    const p = (async () => {
      setSalvando(true)
      try {
        while (fila.current) {
          const dados = fila.current
          fila.current = null
          const r = await api<Resumo & { doc: Doc<Cardapio>; pronto: CardapioPronto }>('PUT', `/api/cardapios/${dados.id}`, { dados, rev: rev.current })
          rev.current = r.doc.rev
          setDet((x) => (x ? { ...x, ...r } : x))
        }
      } catch (err) {
        avisar(`Não deu para salvar o cardápio: ${(err as Error).message}`, 'erro')
        await carregar().catch(() => {})
      } finally {
        emVoo.current = null
        setSalvando(false)
      }
    })()
    emVoo.current = p
    return p
  }, [avisar, carregar])

  const salvarAgora = useCallback(async (): Promise<void> => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    if (fila.current) await enviar()
    else if (emVoo.current) await emVoo.current
  }, [enviar])
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); void enviar() } }, [enviar])

  const mudar = (n: Cardapio): void => {
    setC(n)
    fila.current = n
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => { timer.current = null; void enviar() }, 600)
  }

  if (!det || !c) return <div className="pagina"><p className="vazio-curto">Carregando…</p></div>
  const pronto = previaLocal(det.pronto, c)
  const fmt = FORMATOS[c.formato]
  const link = `${location.origin}/cardapio/${c.codigo}`
  const noCardapio = new Set(c.secoes.flatMap((s) => s.itens.map((i) => i.pratoId)))
  const fora = det.elegiveis.filter((p) => !noCardapio.has(p.id))
  const nomeDe = (pratoId: string): string => det.elegiveis.find((p) => p.id === pratoId)?.nome ?? e.pratos.find((d) => d.dados.id === pratoId)?.dados.nome ?? 'Prato excluído'
  const L = c.layout
  const mudarLayout = (p: Partial<Layout>): void => mudar({ ...c, layout: { ...L, ...p } })
  const mudarSecao = (i: number, s: Cardapio['secoes'][number]): void => mudar({ ...c, secoes: c.secoes.map((x, k) => (k === i ? s : x)) })

  const publicar = async (): Promise<void> => {
    try {
      await salvarAgora()
      const r = await api<{ numero: number }>('POST', `/api/cardapios/${c.id}/publicar`)
      avisar(`Versão ${r.numero} publicada. O link e o QR code já mostram esta versão.`)
      await carregar()
    } catch (err) {
      avisar((err as Error).message, 'erro')
    }
  }
  const exportar = async (tipo: 'png' | 'pdf'): Promise<void> => {
    const el = vista.current?.querySelector<HTMLElement>('.cdp')
    if (!el) return
    try {
      await exportarCardapio(el, c.formato, tipo, c.nome)
    } catch (err) {
      avisar((err as Error).message, 'erro')
    }
  }
  const arquivar = async (): Promise<void> => {
    if (!confirm('Arquivar este cardápio? O link público deixa de funcionar.')) return
    await salvarAgora()
    mudar({ ...c, arquivado: true })
    await salvarAgora()
    location.hash = '#/cardapios'
  }

  return (
    <div className="pagina pagina-larga">
      <a className="voltar" href="#/cardapios">Cardápios</a>
      <div className="titulo-prato">
        <input className="nome-prato" aria-label="Nome do cardápio" value={c.nome} maxLength={120} onChange={(ev) => mudar({ ...c, nome: ev.target.value })} />
        <span className="chip">{fmt.nome}</span>
        <span className="salvo-cardapio" role="status">{salvando ? 'Salvando…' : 'Salvo'}</span>
      </div>

      {det.publicado && det.mudancas.length > 0 && (
        <div className="faixa-alerta">
          <p>Mudou depois da versão {det.publicado.numero} publicada. O link e o QR code ainda mostram a versão antiga:</p>
          <ul>{det.mudancas.map((m) => <li key={m.pratoId}>{m.nome}: {m.campos.join(', ')}</li>)}</ul>
        </div>
      )}
      {det.pendentes.length > 0 && (
        <div className="faixa-alerta">
          <p>Ficaram fora do cardápio até serem resolvidos:</p>
          <ul>{det.pendentes.map((p) => <li key={p.pratoId}>{p.nome}: {p.motivo}</li>)}</ul>
        </div>
      )}

      <div className="alternar-vista">
        <Segmentos rotulo="Mostrar" valor={modo} opcoes={[['previa', 'Prévia'], ['editar', 'Editar']]} mudar={setModo} />
      </div>
      <div className={`editor-cardapio modo-${modo}`}>
        <div className="editor-controles">
          {e.recursos.criador && <AjusteIa c={c} mudar={mudar} />}

          <details className="bloco" open>
            <summary>Layout</summary>
            {c.opcoes.length > 1 && (
              <div className="campo">
                <span className="rotulo-campo">Opções da IA</span>
                <Segmentos rotulo="Opções da IA" valor={c.opcoes.find((o) => o.id === L.id)?.id ?? null} opcoes={c.opcoes.map((o) => [o.id, o.nome])} mudar={(v) => mudar({ ...c, layout: c.opcoes.find((o) => o.id === v)! })} />
              </div>
            )}
            <div className="campos-linha">
              <Campo rotulo="Modelo">{(i) => <select id={i} value={L.modelo} onChange={(ev) => mudarLayout({ modelo: ev.target.value as Layout['modelo'] })}>{Object.entries(MODELOS_LAYOUT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Campo>
              <Campo rotulo="Colunas">{(i) => <select id={i} value={L.colunas} onChange={(ev) => mudarLayout({ colunas: Number(ev.target.value) })}>{[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}</select>}</Campo>
            </div>
            <div className="grade-escolhas">
              <span>Fundo</span><Segmentos rotulo="Fundo" valor={L.fundo} opcoes={[['claro', 'Claro'], ['escuro', 'Escuro'], ['cor', 'Na cor']]} mudar={(v) => mudarLayout({ fundo: v })} />
              <span>Espaço</span><Segmentos rotulo="Espaço" valor={L.densidade} opcoes={[['arejado', 'Arejado'], ['normal', 'Normal'], ['compacto', 'Compacto']]} mudar={(v) => mudarLayout({ densidade: v })} />
              <span>Alinhamento</span><Segmentos rotulo="Alinhamento" valor={L.alinhamento} opcoes={[['esquerda', 'À esquerda'], ['centro', 'Centralizado']]} mudar={(v) => mudarLayout({ alinhamento: v })} />
              <span>Entre nome e preço</span><Segmentos rotulo="Entre nome e preço" valor={L.separador} opcoes={[['nenhum', 'Nada'], ['linha', 'Linha'], ['pontilhado', 'Pontos']]} mudar={(v) => mudarLayout({ separador: v })} />
              <span>Logo</span><Segmentos rotulo="Tamanho do logo" valor={L.logo} opcoes={[['pequeno', 'Pequeno'], ['medio', 'Médio'], ['grande', 'Grande']]} mudar={(v) => mudarLayout({ logo: v })} />
            </div>
            <label className="marcar"><input type="checkbox" checked={L.imagens} onChange={(ev) => mudarLayout({ imagens: ev.target.checked })} /> Este layout usa fotos</label>
          </details>

          <details className="bloco" open>
            <summary>Textos</summary>
            <Campo rotulo="Título">{(i) => <input id={i} value={c.titulo} maxLength={120} onChange={(ev) => mudar({ ...c, titulo: ev.target.value })} />}</Campo>
            <Campo rotulo="Subtítulo">{(i) => <input id={i} value={c.subtitulo} maxLength={200} onChange={(ev) => mudar({ ...c, subtitulo: ev.target.value })} />}</Campo>
            <Campo rotulo="Rodapé" ajuda="Horário, forma de pedido ou telefone.">{(i) => <input id={i} value={c.rodape} maxLength={300} onChange={(ev) => mudar({ ...c, rodape: ev.target.value })} />}</Campo>
          </details>

          <details className="bloco" open>
            <summary>Seções e pratos</summary>
            {c.secoes.map((s, i) => (
              <div key={s.id} className="secao-editor">
                <div className="secao-topo">
                  <input aria-label={`Título da seção ${i + 1}`} value={s.titulo} maxLength={80} onChange={(ev) => mudarSecao(i, { ...s, titulo: ev.target.value })} />
                  <button className="pequeno discreto" disabled={i === 0} onClick={() => mudar({ ...c, secoes: mover(c.secoes, i, -1) })} aria-label={`Subir a seção ${s.titulo}`}>Subir</button>
                  <button className="pequeno discreto" disabled={i === c.secoes.length - 1} onClick={() => mudar({ ...c, secoes: mover(c.secoes, i, 1) })} aria-label={`Descer a seção ${s.titulo}`}>Descer</button>
                  <button className="pequeno discreto" onClick={() => mudar({ ...c, secoes: c.secoes.filter((_, k) => k !== i) })} aria-label={`Tirar a seção ${s.titulo}`}>Tirar</button>
                </div>
                <ul className="itens-secao">
                  {s.itens.map((it, k) => (
                    <li key={it.pratoId}>
                      <span className="nome-item">{nomeDe(it.pratoId)}</span>
                      <label className="marcar"><input type="checkbox" checked={it.destaque} onChange={(ev) => mudarSecao(i, { ...s, itens: s.itens.map((x, j) => (j === k ? { ...x, destaque: ev.target.checked } : x)) })} /> Destaque</label>
                      <button className="pequeno discreto" disabled={k === 0} onClick={() => mudarSecao(i, { ...s, itens: mover(s.itens, k, -1) })} aria-label={`Subir ${nomeDe(it.pratoId)}`}>Subir</button>
                      <button className="pequeno discreto" disabled={k === s.itens.length - 1} onClick={() => mudarSecao(i, { ...s, itens: mover(s.itens, k, 1) })} aria-label={`Descer ${nomeDe(it.pratoId)}`}>Descer</button>
                      <button className="pequeno discreto" onClick={() => mudarSecao(i, { ...s, itens: s.itens.filter((_, j) => j !== k) })} aria-label={`Tirar ${nomeDe(it.pratoId)}`}>Tirar</button>
                    </li>
                  ))}
                </ul>
                {fora.length > 0 && (
                  <select aria-label={`Pôr um prato em ${s.titulo || 'esta seção'}`} value="" onChange={(ev) => ev.target.value && mudarSecao(i, { ...s, itens: [...s.itens, { pratoId: ev.target.value, destaque: false }] })}>
                    <option value="">Pôr um prato nesta seção…</option>
                    {fora.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
                  </select>
                )}
              </div>
            ))}
            <button className="suave" onClick={() => mudar({ ...c, secoes: [...c.secoes, { id: crypto.randomUUID(), titulo: 'Nova seção', itens: [] }] })}>Nova seção</button>
          </details>

          <details className="bloco" open>
            <summary>O que aparece</summary>
            <div className="marcas">
              {(Object.keys(NOME_MOSTRAR) as (keyof Mostrar)[]).map((k) => (
                <label key={k} className="marcar"><input type="checkbox" checked={c.mostrar[k]} onChange={(ev) => mudar({ ...c, mostrar: { ...c.mostrar, [k]: ev.target.checked } })} /> {NOME_MOSTRAR[k]}</label>
              ))}
            </div>
          </details>

          <section className="bloco">
            <h2>Publicar e compartilhar</h2>
            <p className="explica">{det.publicado ? `No ar: versão ${det.publicado.numero}, publicada por ${det.publicado.por} em ${dataHora(det.publicado.em)}.` : 'Ainda não publicado: o link abre só depois da primeira publicação.'}</p>
            <div className="botoes">
              <button className="primario" onClick={() => void publicar()}>{det.publicado ? `Publicar versão ${det.publicado.numero + 1}` : 'Publicar'}</button>
              <button onClick={() => void exportar('pdf')}>Baixar PDF</button>
              <button onClick={() => void exportar('png')}>Baixar imagem (PNG)</button>
            </div>
            {det.publicado && (
              <div className="link-publico">
                <span className="qr-pequeno"><Qr texto={link} rotulo="QR code do cardápio on-line" /></span>
                <span>
                  <a href={link} target="_blank" rel="noreferrer">{link}</a>
                  <button className="pequeno discreto" onClick={() => void navigator.clipboard?.writeText(link).then(() => avisar('Link copiado.'))}>Copiar link</button>
                </span>
              </div>
            )}
            {det.versoes.length > 0 && (
              <details className="versoes">
                <summary>Versões publicadas ({det.versoes.length})</summary>
                <ul>{det.versoes.map((v) => <li key={v.id}>Versão {v.numero}, por {v.publicado_por} em {dataHora(v.publicado_em)}</li>)}</ul>
              </details>
            )}
            <button className="discreto arquivar" onClick={() => void arquivar()}>Arquivar cardápio</button>
          </section>
        </div>

        <div className="editor-previa" ref={vista}>
          <Escala largura={fmt.w} altura={fmt.h}>
            <VistaCardapio c={pronto} urlImagem={urlArquivo} link={det.publicado ? link : null} medido={setMedida} />
          </Escala>
          {medida && !medida.cabe && <p className="alerta-texto">Não coube no formato mesmo com a letra no mínimo. Tire pratos, use mais colunas ou o espaço compacto.</p>}
          {medida && medida.cabe && medida.k < 0.999 && <p className="legenda">A letra foi reduzida para {Math.round(medida.k * 100)}% para caber no formato.</p>}
        </div>
      </div>
    </div>
  )
}

function AjusteIa({ c, mudar }: { c: Cardapio; mudar: (c: Cardapio) => void }) {
  const { e, avisar } = useApp()
  const [pedido, setPedido] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [ultimo, setUltimo] = useState<{ resposta: string; anterior: Cardapio; registroId: string } | null>(null)
  const g = useGravador(60)

  const pedir = async (audioId?: string): Promise<void> => {
    setOcupado(true)
    try {
      const r = await api<Ajuste>('POST', '/api/ia/cardapio/ajustar', { cardapio: c, pedido: pedido.trim() || 'Ajuste conforme o áudio.', audioId })
      mudar(aplicarAjuste(c, r))
      setUltimo({ resposta: r.resposta, anterior: c, registroId: r.registroId })
      setPedido('')
      void confirmarRegistro(r.registroId, 'confirmado', { layout: r.layout.modelo, destacar: r.destacar, ordem: Boolean(r.ordem) })
    } catch (err) {
      avisar((err as Error).message, 'erro')
    } finally {
      setOcupado(false)
    }
  }
  const voz = async (): Promise<void> => {
    if (!g.gravando) return void g.iniciar().catch((err: Error) => avisar(err.message, 'erro'))
    const f = await g.parar()
    if (!f) return avisar('A gravação ficou muito curta. Tente de novo.', 'erro')
    try {
      const a = await enviarArquivo(f)
      await pedir(a.id)
    } catch (err) {
      avisar((err as Error).message, 'erro')
    }
  }
  const desfazer = (): void => {
    if (!ultimo) return
    mudar(ultimo.anterior)
    void confirmarRegistro(ultimo.registroId, 'descartado', null)
    setUltimo(null)
  }

  return (
    <section className="bloco ajuste-ia">
      <h2>Pedir um ajuste</h2>
      <form className="conversa-form" onSubmit={(ev) => { ev.preventDefault(); if (pedido.trim().length >= 2) void pedir() }}>
        <input value={pedido} maxLength={1000} disabled={ocupado} onChange={(ev) => setPedido(ev.target.value)} placeholder="Ex.: mais espaço entre os pratos e o frango em destaque" aria-label="Pedido de ajuste" />
        <button className="primario" type="submit" disabled={ocupado || pedido.trim().length < 2}>Ajustar</button>
        {e.recursos.transcricao && <button type="button" className={g.gravando ? 'gravando-botao' : ''} disabled={ocupado} onClick={() => void voz()}>{g.gravando ? `Parar (${g.segundos} s)` : 'Falar'}</button>}
      </form>
      {ocupado && <p className="entrada-status" role="status"><span className="girando" aria-hidden="true" />Ajustando…</p>}
      {ultimo && (
        <div className="resposta-ia">
          <p>{ultimo.resposta}</p>
          <button className="pequeno" onClick={desfazer}>Desfazer</button>
        </div>
      )}
    </section>
  )
}
