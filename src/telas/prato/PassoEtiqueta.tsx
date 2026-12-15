import { useEffect, useMemo, useState } from 'react'
import { numero } from '../../../shared/arredondar.ts'
import { dadosDoRotulo, montarEtiqueta, NOME_FORMATO } from '../../../shared/rotulo/etiqueta.ts'
import { paraPdf } from '../../../shared/rotulo/pdf.ts'
import { paraZpl } from '../../../shared/rotulo/zpl.ts'
import type { Campos, Modelo, Prato } from '../../../shared/tipos.ts'
import { api, baixar, nomeArquivo } from '../../api.ts'
import { useApp } from '../../estado.tsx'
import { Campo, data, dataHora, DesenhoSvg, Dialogo, Numero, rasterizar, Segmentos } from '../../ui.tsx'
import { hoje } from './Perguntas.tsx'
import { NOME_SITUACAO } from '../../../shared/impressora.ts'
import { aceita, NOME_TRABALHO, SeloImpressora, useFila, type Trabalho } from '../Impressao.tsx'

type Registro = { id: string; pratoId: string; campos: Campos; modelo: Modelo; unidadeId: string | null; formato: 'pdf' | 'zpl' | 'fila'; impressoraId?: string; em: string; versao: number }
const somarDias = (iso: string, dias: number): string => {
  const d = new Date(`${iso}T12:00`)
  d.setDate(d.getDate() + dias)
  return d.toLocaleDateString('sv-SE')
}
const dias = (de: string, ate: string): number => Math.round((new Date(`${ate}T12:00`).getTime() - new Date(`${de}T12:00`).getTime()) / 864e5)
const NOMES_CAMPO: Record<string, string> = { nome: 'nome', pesoLiquido: 'peso líquido', ingredientes: 'ingredientes', lote: 'lote', fabricacao: 'fabricação', validade: 'validade' }

export function PassoEtiqueta({ prato, reimprimir }: { prato: Prato; reimprimir?: string }) {
  const { info, e, pode, avisar, definir } = useApp()
  const i = info(prato.id)!
  const a = i.analise
  const rt = pode('rt')
  const ultima = e.ultimasImpressoes[prato.id] ?? null

  const padrao = useMemo((): Omit<Campos, 'copias'> => {
    const ult = ultima?.campos as Partial<Campos> | undefined
    const validade = ult?.fabricacao && ult.validade ? somarDias(hoje(), dias(ult.fabricacao, ult.validade)) : ''
    return {
      nome: prato.nome, pesoLiquido: a.conteudo ? `${numero(a.conteudo, 0)} ${a.unidade}` : '', ingredientes: a.ingredientes,
      lote: `L${hoje().slice(2).replace(/-/g, '')}`, fabricacao: hoje(), validade,
    }
  }, [prato.nome, a.conteudo, a.unidade, a.ingredientes, ultima])

  const unidades = e.unidades.filter((u) => !e.usuario.unidades.length || e.usuario.unidades.includes(u.id))
  const [modeloId, setModeloId] = useState(ultima?.modelo.id ?? e.modelos[0]?.id ?? '')
  const [campos, setCampos] = useState<Campos>({ ...padrao, copias: 1 })
  const [unidadeId, setUnidadeId] = useState(unidades[0]?.id ?? null)
  const [modeloId0] = useState(modeloId)
  const minhas = e.impressoras.filter((p) => p.ativa && (!p.unidadeId || !unidadeId || p.unidadeId === unidadeId))
  const padraoImp = minhas.find((p) => p.modelosPadrao.includes(modeloId0)) ?? minhas[0] ?? null
  const [formato, setFormato] = useState<'pdf' | 'zpl' | 'fila'>(padraoImp ? 'fila' : 'pdf')
  const [impressoraId, setImpressoraId] = useState<string | null>(padraoImp?.id ?? null)
  const [trabalho, setTrabalho] = useState<Trabalho | null>(null)
  useFila(10_000, formato === 'fila')
  const [vista, setVista] = useState<'real' | 'impressora'>('real')
  const [passo, setPasso] = useState<'editar' | 'confirmar' | 'gerando' | 'conferir' | 'fila'>('editar')
  const [impressaoId, setImpressaoId] = useState<string | null>(null)
  const [origem, setOrigem] = useState<Registro | null>(null)

  useEffect(() => { setCampos((c) => ({ ...padrao, lote: c.lote, fabricacao: c.fabricacao, validade: c.validade || padrao.validade, copias: c.copias })) }, [padrao])

  // Reimpressão: abre com os mesmos campos da impressão escolhida no histórico.
  useEffect(() => {
    if (!reimprimir) return
    void api<{ impressoes: Registro[] }>('GET', `/api/historico?prato=${prato.id}`).then((h) => {
      const r = h.impressoes.find((x) => x.id === reimprimir)
      if (!r) return
      setOrigem(r)
      setCampos({ ...r.campos, ...(rt ? {} : { nome: padrao.nome, pesoLiquido: padrao.pesoLiquido, ingredientes: padrao.ingredientes }) })
      if (e.modelos.some((m) => m.id === r.modelo.id)) setModeloId(r.modelo.id)
      if (r.unidadeId) setUnidadeId(r.unidadeId)
      if (r.formato === 'fila' && r.impressoraId && e.impressoras.some((p) => p.id === r.impressoraId && p.ativa)) { setFormato('fila'); setImpressoraId(r.impressoraId) }
      else setFormato(r.formato === 'fila' ? 'pdf' : r.formato)
    }).catch(() => {})
  }, [reimprimir]) // eslint-disable-line react-hooks/exhaustive-deps

  // Acompanha o trabalho até a impressora terminar ou falhar (RF-61).
  useEffect(() => {
    // Na rede, "enviado" ainda não é o fim: o agente acompanha a impressora até esvaziar.
    const rede = e.impressoras.find((p) => p.id === trabalho?.impressoraId)?.conexao === 'rede'
    if (!trabalho || !['na_fila', 'enviando', 'pausado', ...(rede ? ['enviado'] : [])].includes(trabalho.situacao)) return
    const t = setTimeout(() => { void api<Trabalho>('GET', `/api/trabalhos/${trabalho.id}`).then(setTrabalho).catch(() => {}) }, 1500)
    return () => clearTimeout(t)
  }, [trabalho, e.impressoras])

  const modelo = e.modelos.find((m) => m.id === modeloId) ?? e.modelos[0]!
  const imp = formato === 'fila' ? (minhas.find((p) => p.id === impressoraId) ?? null) : null
  const estImp = imp ? e.estadoImpressoras[imp.id] : undefined
  const dpi = imp?.dpi ?? modelo.dpi
  const d = useMemo(() => {
    const dados = dadosDoRotulo(a, prato.declaracoes.map((x) => x.texto))
    return dados && montarEtiqueta(dados, campos, modelo)
  }, [a, prato.declaracoes, campos, modelo])

  const [png, setPng] = useState<string | null>(null)
  useEffect(() => {
    setPng(null)
    if (vista !== 'impressora' || !d?.cabe) return
    let vivo = true
    void rasterizar(d, dpi).then((r) => vivo && setPng(r.png))
    return () => { vivo = false }
  }, [vista, d, dpi])

  if (i.situacao !== 'imprimir') return (
    <section className="bloco bloqueado">
      <h3 className="titulo-bloco">A etiqueta ainda não pode sair</h3>
      {i.situacao === 'completar'
        ? <><p>Faltam respostas para fechar a tabela.</p><a className="botao primario" href={`#/prato/${prato.id}`}>Responder as perguntas</a></>
        : <><p>{i.mudouDesdeAprovacao ? `O prato mudou depois da versão ${i.aprovacao!.numero}. ` : ''}A nutricionista responsável técnica precisa aprovar a tabela antes da primeira impressão.</p><a className="botao primario" href={`#/prato/${prato.id}/tabela`}>{rt ? 'Revisar e aprovar' : 'Ver a tabela'}</a></>}
    </section>
  )

  const muda = (m: Partial<Campos>): void => setCampos((c) => ({ ...c, ...m }))
  const faltaValidade = modelo.secoes.validade && (!campos.validade || !campos.fabricacao)
  const validadeAntes = campos.validade && campos.fabricacao && campos.validade < campos.fabricacao
  const mudouTabela = ultima && ultima.assinatura !== i.assinatura
  const camposMudados = ultima ? Object.keys(NOMES_CAMPO).filter((k) => !['lote', 'fabricacao', 'validade'].includes(k) && (ultima.campos as Record<string, unknown>)[k] !== undefined && (ultima.campos as Record<string, unknown>)[k] !== campos[k as keyof Campos]) : []
  const rolo = imp && (imp.larguraMm + 0.5 < modelo.larguraMm) ? `A etiqueta tem ${modelo.larguraMm} mm de largura e o rolo desta impressora, ${imp.larguraMm} mm.` : null
  const pode_ = Boolean(d?.cabe) && !faltaValidade && !validadeAntes && Boolean(campos.nome.trim()) && (formato !== 'fila' || (Boolean(imp) && !rolo))

  const imprimir = async (): Promise<void> => {
    if (!d) return
    setPasso('gerando')
    try {
      const { copias: _, ...semCopias } = campos
      void _
      const zpl = formato === 'fila' ? paraZpl(await rasterizar(d, dpi), campos.copias) : undefined
      const r = await api<{ id: string; trabalho: Trabalho | null }>('POST', '/api/impressoes', { pratoId: prato.id, versaoId: i.aprovacao!.versaoId, unidadeId, modelo, campos, padrao, formato, ...(formato === 'fila' ? { impressoraId: imp!.id, zpl } : {}) })
      const nome = `${nomeArquivo(prato.nome)}-${campos.lote || hoje()}`
      if (formato === 'fila') setTrabalho(r.trabalho)
      else if (formato === 'pdf') baixar(`${nome}.pdf`, paraPdf(Array.from({ length: campos.copias }, () => d), prato.nome) as BlobPart, 'application/pdf')
      else {
        const b = await rasterizar(d, modelo.dpi)
        baixar(`${nome}.zpl`, paraZpl(b, campos.copias), 'text/plain')
      }
      definir((s) => ({ ...s, ultimasImpressoes: { ...s.ultimasImpressoes, [prato.id]: { assinatura: i.assinatura, versao: i.aprovacao!.numero, em: new Date().toISOString(), campos: semCopias, modelo } } }))
      setImpressaoId(r.id)
      setPasso(formato === 'fila' ? 'fila' : 'conferir')
    } catch (err) {
      avisar((err as Error).message, 'erro')
      setPasso('editar')
    }
  }
  const responder = async (situacao: 'impressa' | 'falhou'): Promise<void> => {
    if (impressaoId) await api('PATCH', `/api/impressoes/${impressaoId}`, { situacao }).catch(() => {})
    setPasso('editar')
    avisar(situacao === 'impressa' ? 'Impressão registrada no histórico.' : 'Registrei que falhou. Confira a impressora e tente de novo.', situacao === 'impressa' ? 'ok' : 'erro')
  }

  return (
    <div className="etiqueta-passo">
      <div className="etiqueta-controles">
        {origem && <p className="nota-reimpressao">Reimpressão da etiqueta de {dataHora(origem.em)}{origem.versao !== i.aprovacao!.numero ? `, que era da versão ${origem.versao}. Sai com a tabela da versão ${i.aprovacao!.numero}, a atual.` : '.'}</p>}
        {(mudouTabela || camposMudados.length > 0) && (
          <div className="mudancas">
            <p>Diferente da última impressão ({data(ultima!.em)}):</p>
            <ul>
              {mudouTabela && <li>A tabela agora é da versão {i.aprovacao!.numero}; a última saiu com a versão {ultima!.versao}. Troque as etiquetas antigas.</li>}
              {camposMudados.map((k) => <li key={k}>Mudou o {NOMES_CAMPO[k]}.</li>)}
            </ul>
          </div>
        )}

        <Campo rotulo="Etiqueta">
          {(id) => (
            <select id={id} value={modelo.id} onChange={(ev) => setModeloId(ev.target.value)}>
              {e.modelos.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
            </select>
          )}
        </Campo>
        {modelo.secoes.nome && <Campo rotulo="Nome do produto">{(id) => <input id={id} value={campos.nome} disabled={!rt} onChange={(ev) => muda({ nome: ev.target.value })} maxLength={120} />}</Campo>}
        {modelo.secoes.nome && <Campo rotulo="Peso líquido">{(id) => <input id={id} value={campos.pesoLiquido} disabled={!rt} onChange={(ev) => muda({ pesoLiquido: ev.target.value })} maxLength={40} />}</Campo>}
        {modelo.secoes.ingredientes && <Campo rotulo="Ingredientes">{(id) => <textarea id={id} value={campos.ingredientes} disabled={!rt} rows={3} onChange={(ev) => muda({ ingredientes: ev.target.value })} maxLength={3000} />}</Campo>}
        {modelo.secoes.validade && (
          <div className="campos-linha">
            <Campo rotulo="Lote">{(id) => <input id={id} value={campos.lote} onChange={(ev) => muda({ lote: ev.target.value })} maxLength={40} />}</Campo>
            <Campo rotulo="Fabricação">{(id) => <input id={id} type="date" value={campos.fabricacao} onChange={(ev) => muda({ fabricacao: ev.target.value })} />}</Campo>
            <Campo rotulo="Validade" erro={validadeAntes ? 'A validade está antes da fabricação.' : faltaValidade ? 'Informe até quando vale.' : null}>
              {(id) => <input id={id} type="date" value={campos.validade} min={campos.fabricacao || undefined} onChange={(ev) => muda({ validade: ev.target.value })} />}
            </Campo>
          </div>
        )}
        <div className="campos-linha">
          <Campo rotulo="Quantas etiquetas">{(id) => <Numero id={id} valor={campos.copias} mudar={(v) => muda({ copias: Math.max(1, Math.min(999, Math.round(v ?? 1))) })} casas={0} largura="6rem" />}</Campo>
          {unidades.length > 1 && (
            <Campo rotulo="Unidade">
              {(id) => <select id={id} value={unidadeId ?? ''} onChange={(ev) => setUnidadeId(ev.target.value)}>{unidades.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}</select>}
            </Campo>
          )}
        </div>
        <Campo rotulo="Sai por">{() => <Segmentos rotulo="Como imprimir" valor={formato} opcoes={[...(minhas.length ? [['fila', 'Impressora'] as ['fila', string]] : []), ['pdf', 'PDF'], ['zpl', 'Arquivo ZPL']]} mudar={setFormato} />}</Campo>
        {formato === 'fila' && (
          <div className="escolha-impressora">
            {minhas.length > 1 ? (
              <Campo rotulo="Impressora">
                {(id) => <select id={id} value={impressoraId ?? ''} onChange={(ev) => setImpressoraId(ev.target.value)}>{minhas.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}</select>}
              </Campo>
            ) : imp && <p className="impressora-unica">{imp.nome}</p>}
            {imp && <SeloImpressora estado={estImp} />}
            {imp && !aceita(estImp) && (
              <p className="alerta-texto">
                {estImp?.detalhe ?? `A impressora está: ${NOME_SITUACAO[estImp?.situacao ?? 'desconectada'].toLowerCase()}.`} {estImp?.situacao === 'desconectada' || !estImp ? 'A etiqueta espera na fila até ela voltar.' : 'Resolva na impressora antes de mandar.'}{' '}
                <button className="discreto pequeno" onClick={() => setFormato('pdf')}>Imprimir em PDF agora</button>
              </p>
            )}
            {rolo && <p className="alerta-texto">{rolo} Escolha outro modelo de etiqueta ou outra impressora.</p>}
          </div>
        )}
        <button className="primario grande" disabled={!pode_} onClick={() => setPasso('confirmar')}>
          Imprimir {campos.copias} {campos.copias === 1 ? 'etiqueta' : 'etiquetas'}
        </button>
      </div>

      <div className="etiqueta-previa">
        <Segmentos rotulo="Prévia" valor={vista} opcoes={[['real', 'Tamanho real'], ['impressora', 'Como sai na impressora']]} mudar={setVista} />
        <div className="rolo grande">
          {d && (vista === 'real' || !d.cabe
            ? <div className="etiqueta-no-rolo"><DesenhoSvg d={d} titulo={`Etiqueta de ${prato.nome}`} /></div>
            : png ? <div className="etiqueta-no-rolo"><img src={png} alt={`Etiqueta de ${prato.nome} como sai a ${modelo.dpi} pontos por polegada`} style={{ width: `${d.w}mm`, height: `${d.h}mm` }} className="pontilhada" /></div> : <p>Preparando…</p>)}
        </div>
        {d && (d.cabe
          ? <p className="legenda">{modelo.larguraMm} × {modelo.alturaMm} mm, tabela no formato {NOME_FORMATO[d.formato!].toLowerCase()}.</p>
          : <p className="alerta-texto">Não cabe em {modelo.larguraMm} × {modelo.alturaMm} mm sem diminuir a letra abaixo do mínimo da ANVISA. Precisa de {d.precisa!.w} × {d.precisa!.h} mm: escolha uma etiqueta maior ou uma com menos seções.</p>)}
      </div>

      {passo === 'confirmar' && (
        <Dialogo titulo={`Imprimir ${campos.copias} ${campos.copias === 1 ? 'etiqueta' : 'etiquetas'}?`} fechar={() => setPasso('editar')} acoes={<>
          <button onClick={() => setPasso('editar')}>Voltar</button>
          <button className="primario" onClick={() => void imprimir()}>Imprimir</button>
        </>}>
          <dl className="resumo">
            <div><dt>Prato</dt><dd>{campos.nome}, versão {i.aprovacao!.numero}</dd></div>
            <div><dt>Etiqueta</dt><dd>{modelo.nome}</dd></div>
            {modelo.secoes.validade && <div><dt>Lote e datas</dt><dd>{campos.lote || 'sem lote'}, fabricado em {data(campos.fabricacao)}, vale até {data(campos.validade)}</dd></div>}
            <div><dt>{formato === 'fila' ? 'Impressora' : 'Arquivo'}</dt><dd>{formato === 'fila' ? `${imp?.nome}, ${dpi} dpi` : formato === 'pdf' ? 'PDF, uma etiqueta por página' : `ZPL para impressora Zebra de ${modelo.dpi} dpi`}</dd></div>
          </dl>
        </Dialogo>
      )}
      {passo === 'gerando' && <Dialogo titulo={formato === 'fila' ? 'Mandando para a fila…' : 'Gerando o arquivo…'} fechar={() => {}} acoes={null}><p>Um instante.</p></Dialogo>}
      {passo === 'fila' && trabalho && (
        <AcompanharTrabalho t={trabalho} rede={e.impressoras.find((p) => p.id === trabalho.impressoraId)?.conexao === 'rede'} fechar={() => { setPasso('editar'); setTrabalho(null) }} pdf={() => { setPasso('editar'); setTrabalho(null); setFormato('pdf') }}
          reimprimir={() => void api<Trabalho>('PATCH', `/api/trabalhos/${trabalho.id}`, { acao: 'reimprimir' }).then(setTrabalho).catch((err: Error) => avisar(err.message, 'erro'))}
          cancelar={() => void api<Trabalho>('PATCH', `/api/trabalhos/${trabalho.id}`, { acao: 'cancelar' }).then(setTrabalho).catch((err: Error) => avisar(err.message, 'erro'))}
          conferir={() => setPasso('conferir')} />
      )}
      {passo === 'conferir' && (
        <Dialogo titulo="Saiu certo?" fechar={() => setPasso('editar')} acoes={<>
          <button onClick={() => void responder('falhou')}>Não saiu</button>
          <button className="primario" onClick={() => void responder('impressa')}>Saiu certo</button>
        </>}>
          <p>{formato === 'fila' ? 'A etiqueta foi entregue à fila do computador da impressora.' : formato === 'pdf' ? 'Abra o PDF baixado e imprima em tamanho real (100%, sem "ajustar à página").' : 'Envie o arquivo ZPL para a impressora Zebra.'}</p>
          <p>Confira se a letra está legível, se nada saiu cortado e se a tabela tem a borda inteira.</p>
        </Dialogo>
      )}
    </div>
  )
}

function AcompanharTrabalho({ t, rede, fechar, pdf, reimprimir, cancelar, conferir }: { t: Trabalho; rede: boolean; fechar: () => void; pdf: () => void; reimprimir: () => void; cancelar: () => void; conferir: () => void }) {
  const andando = ['na_fila', 'enviando', 'pausado'].includes(t.situacao) || (rede && t.situacao === 'enviado')
  const titulo = t.situacao === 'impresso' ? 'Impresso' : t.situacao === 'falhou' ? 'Não imprimiu' : t.situacao === 'enviado' && !rede ? 'Enviado' : t.situacao === 'cancelado' ? 'Cancelado' : 'Imprimindo…'
  return (
    <Dialogo titulo={titulo} fechar={fechar} acoes={
      t.situacao === 'falhou' ? <><button onClick={pdf}>Imprimir em PDF</button><button className="primario" onClick={reimprimir}>Tentar de novo</button></>
        : t.situacao === 'enviado' && !rede ? <button className="primario" onClick={conferir}>Conferir se saiu</button>
          : andando ? <>{t.situacao === 'na_fila' && <button onClick={cancelar}>Cancelar</button>}<button onClick={fechar}>Continuar em segundo plano</button></>
            : <button className="primario" onClick={fechar}>Fechar</button>
    }>
      <p role="status" className={`situacao-trabalho ${t.situacao}`}>{andando && <span className="girando" aria-hidden="true" />}{rede && t.situacao === 'enviado' ? 'Imprimindo' : NOME_TRABALHO[t.situacao]}: {t.descricao}</p>
      {t.erro && <p className="alerta-texto">{t.erro}</p>}
      {t.situacao === 'na_fila' && <p className="ajuda">Esperando o computador da impressora buscar. Se demorar, veja se ele está ligado e com o agente de impressão aberto.</p>}
      {t.situacao === 'impresso' && <p>A impressora terminou. O histórico registra a impressão.</p>}
    </Dialogo>
  )
}
