import { useEffect, useState } from 'react'
import { lerNumero, numero } from '../../../shared/arredondar.ts'
import { precoParaCmv } from '../../../shared/preco.ts'
import type { Validacao } from '../../../shared/cardapio.ts'
import { MEXE_NO_PRECO, type Prato } from '../../../shared/tipos.ts'
import type { Relatorio } from '../../../shared/relatorio.ts'
import { api } from '../../api.ts'
import { useApp } from '../../estado.tsx'
import { BotoesRelatorio } from '../../exportar.tsx'
import { brl, Campo, data, Numero, pct } from '../../ui.tsx'

export function PassoPreco({ prato }: { prato: Prato }) {
  const { info, salvarPrato, pode, e } = useApp()
  const a = info(prato.id)!.analise
  const c = a.custo
  const editar = pode(...MEXE_NO_PRECO)
  const muda = (f: (p: Prato['preco']) => void): void => {
    const novo = structuredClone(prato)
    f(novo.preco)
    salvarPrato(novo)
  }
  const [extra, setExtra] = useState({ nome: '', custo: '' })
  const [conc, setConc] = useState({ nome: '', preco: '' })
  const maior = Math.max(...c.partes.map((p) => p.custo ?? 0), 0.0001)
  const media = prato.preco.concorrentes.length ? prato.preco.concorrentes.reduce((s, x) => s + x.preco, 0) / prato.preco.concorrentes.length : null
  const meu = c.praticado ?? c.sugerido

  const ficha = (): Relatorio => {
    const val = e.validacoes[prato.id]
    return {
      titulo: `Ficha de custo: ${prato.nome}`,
      subtitulo: `${a.conteudo ? `Embalagem de ${numero(a.conteudo, 0)} ${a.unidade}. ` : ''}Custos pelo preço de compra mais recente de cada ingrediente e pelo fator de correção.`,
      blocos: [
        { tipo: 'tabela', titulo: 'Composição do custo', colunas: [{ titulo: 'Item', peso: 3 }, { titulo: 'Custo', formato: 'moeda' }, { titulo: 'Parte', formato: 'pct', casas: 1 }],
          linhas: [...c.partes.map((p) => [p.nome, p.custo, p.parte === null ? null : p.parte * 100]), ['Total', c.total, c.total === null ? null : 100]], negrito: [c.partes.length] },
        { tipo: 'pares', titulo: 'Preço', pares: [
          ['CMV desejado', pct(c.cmvAlvo, 1)], ['Preço para o CMV desejado', brl(c.sugerido)], ['Preço praticado', brl(c.praticado)],
          ['CMV com o preço praticado', pct(c.cmvPraticado, 1)], ['Sobra por embalagem', brl(c.margem)],
          ...(c.porPorcao !== null && a.porcao && !a.porcao.individual ? [[`Custo por porção de ${numero(a.porcao.qtd, 1)} ${a.unidade}`, brl(c.porPorcao)] as [string, string]] : []),
          ['Preço validado', val ? `${brl(val.preco)}, por ${val.por} em ${data(val.em)}` : 'ainda não validado'],
          ...(c.faltam.length ? [['Sem preço', c.faltam.join(', ')] as [string, string]] : []),
        ] },
        ...(prato.preco.concorrentes.length ? [{ tipo: 'tabela' as const, titulo: 'Concorrentes', colunas: [{ titulo: 'Loja', peso: 3 }, { titulo: 'Preço', formato: 'moeda' as const }], linhas: prato.preco.concorrentes.map((x) => [x.nome, x.preco]) }] : []),
      ],
    }
  }

  return (
    <div className="passo">
      <section className="bloco">
        <div className="cabecalho-bloco">
          <h3 className="titulo-bloco">Custo de uma embalagem{a.conteudo ? ` de ${numero(a.conteudo, 0)} ${a.unidade}` : ''}</h3>
          <BotoesRelatorio relatorio={ficha} nome={`ficha-de-custo-${prato.nome}`} />
        </div>
        <table className="tabela-custo">
          <tbody>
            {c.partes.map((p) => (
              <tr key={p.id}>
                <th scope="row">{p.nome}</th>
                <td className="barra-celula" aria-hidden="true"><span className="barra-custo" style={{ width: `${((p.custo ?? 0) / maior) * 100}%` }} /></td>
                <td>{p.parte === null ? '' : pct(p.parte)}</td>
                <td className={p.custo === null ? 'falta-texto' : ''}>{p.custo === null ? 'sem preço' : brl(p.custo)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><th scope="row">Total</th><td /><td /><td>{c.total === null ? `faltam ${c.faltam.length}` : brl(c.total)}</td></tr>
            {c.porPorcao !== null && a.porcao && !a.porcao.individual && <tr><th scope="row">Por porção de {numero(a.porcao.qtd, 1)} {a.unidade}</th><td /><td /><td>{brl(c.porPorcao)}</td></tr>}
          </tfoot>
        </table>
        <p className="explica">Os ingredientes usam o preço de compra mais recente e o fator de correção (casca, osso, aparas).</p>

        <h4>Outros custos por embalagem</h4>
        {prato.preco.extras.length > 0 && (
          <ul className="lista-simples">
            {prato.preco.extras.map((x) => (
              <li key={x.id}>
                <span>{x.nome}</span>
                <Numero valor={x.custo} mudar={(v) => editar && muda((p) => { p.extras = p.extras.map((y) => (y.id === x.id ? { ...y, custo: v } : y)) })} sufixo="R$" casas={2} rotulo={`Custo de ${x.nome}`} largura="7rem" falta />
                {editar && <button className="discreto pequeno" onClick={() => muda((p) => { p.extras = p.extras.filter((y) => y.id !== x.id) })}>Retirar</button>}
              </li>
            ))}
          </ul>
        )}
        {editar && (
          <form className="em-linha" onSubmit={(ev) => {
            ev.preventDefault()
            const v = lerNumero(extra.custo)
            if (!extra.nome.trim() || v === undefined) return
            muda((p) => { p.extras.push({ id: crypto.randomUUID(), nome: extra.nome.trim(), custo: v }) })
            setExtra({ nome: '', custo: '' })
          }}>
            <input value={extra.nome} onChange={(ev) => setExtra({ ...extra, nome: ev.target.value })} placeholder="Embalagem, etiqueta, gás…" aria-label="Nome do custo" maxLength={80} />
            <span className="numero"><span className="sufixo antes">R$</span><input inputMode="decimal" value={extra.custo} onChange={(ev) => setExtra({ ...extra, custo: ev.target.value })} aria-label="Valor" placeholder="0,00" /></span>
            <button type="submit" disabled={!extra.nome.trim()}>Acrescentar</button>
          </form>
        )}
      </section>

      <section className="bloco">
        <h3 className="titulo-bloco">Preço de venda</h3>
        <div className="campos-linha">
          <Campo rotulo="CMV desejado" ajuda={`Custo da mercadoria ÷ preço. Padrão da empresa: ${pct(e.empresa.cmvPadrao)}.`}>
            {(id) => <span className="cmv-controle">
              <input type="range" min={20} max={50} step={1} disabled={!editar} aria-label="CMV desejado, de 20% a 50%" value={Math.round((prato.preco.cmvAlvo ?? e.empresa.cmvPadrao) * 100)} onChange={(ev) => muda((p) => { p.cmvAlvo = Number(ev.target.value) / 100 })} />
              <Numero id={id} valor={prato.preco.cmvAlvo === null ? null : prato.preco.cmvAlvo * 100} mudar={(v) => editar && muda((p) => { p.cmvAlvo = v && v >= 1 && v <= 100 ? v / 100 : null })} sufixo="%" casas={1} placeholder={numero(e.empresa.cmvPadrao * 100, 1)} largura="7rem" />
            </span>}
          </Campo>
          <Campo rotulo="Preço praticado" ajuda="O preço que está na vitrine hoje.">
            {(id) => <Numero id={id} valor={prato.preco.praticado} mudar={(v) => editar && muda((p) => { p.praticado = v || null })} sufixo="R$" casas={2} largura="8rem" />}
          </Campo>
        </div>

        {c.total !== null ? (
          <>
            <div className="numeros-grandes">
              <div className="destaque"><span className="rotulo">Preço sugerido para CMV de {pct(c.cmvAlvo, 1)}</span><span className="valor">{brl(c.sugerido)}</span></div>
              {c.praticado !== null && <div className={c.acimaDaMeta ? 'alerta' : ''}><span className="rotulo">CMV com o preço praticado</span><span className="valor">{pct(c.cmvPraticado, 1)}</span></div>}
              {c.margem !== null && <div><span className="rotulo">Sobra por embalagem</span><span className="valor">{brl(c.margem)}</span></div>}
            </div>
            {c.acimaDaMeta && c.sugerido !== null && <p className="alerta-texto">O preço praticado deixa o CMV acima da meta. Para voltar a {pct(c.cmvAlvo, 1)}, o preço seria {brl(c.sugerido)}.</p>}
            <table className="simulacao">
              <caption>Simulação</caption>
              <thead><tr><th scope="col">CMV</th><th scope="col">Preço</th><th scope="col">Sobra</th></tr></thead>
              <tbody>
                {[0.3, 0.35, 0.4].map((m) => {
                  const p = precoParaCmv(c.total!, m)
                  return <tr key={m} className={Math.abs(m - c.cmvAlvo) < 1e-9 ? 'atual' : ''}><td>{pct(m)}</td><td>{brl(p)}</td><td>{brl(p - c.total!)}</td></tr>
                })}
              </tbody>
            </table>
            <p className="explica">A sobra paga aluguel, equipe, impostos e o lucro. O preço sugerido é arredondado para cima no centavo.</p>
          </>
        ) : <p className="vazio-curto">O preço sugerido aparece quando todos os itens tiverem preço.</p>}
      </section>

      <ValidarPreco prato={prato} />

      <section className="bloco">
        <h3 className="titulo-bloco">Concorrentes</h3>
        {prato.preco.concorrentes.length > 0 && (
          <ul className="lista-simples">
            {prato.preco.concorrentes.map((x) => (
              <li key={x.id}>
                <span>{x.nome}</span><span>{brl(x.preco)}</span>
                {meu !== null && <span className="ajuda">{x.preco > meu ? `${brl(x.preco - meu)} mais caro` : x.preco < meu ? `${brl(meu - x.preco)} mais barato` : 'mesmo preço'}</span>}
                {editar && <button className="discreto pequeno" onClick={() => muda((p) => { p.concorrentes = p.concorrentes.filter((y) => y.id !== x.id) })}>Retirar</button>}
              </li>
            ))}
          </ul>
        )}
        {media !== null && <p>Média: {brl(media)}{meu !== null ? `. O seu: ${brl(meu)}` : ''}.</p>}
        {editar && (
          <form className="em-linha" onSubmit={(ev) => {
            ev.preventDefault()
            const v = lerNumero(conc.preco)
            if (!conc.nome.trim() || !v) return
            muda((p) => { p.concorrentes.push({ id: crypto.randomUUID(), nome: conc.nome.trim(), preco: v }) })
            setConc({ nome: '', preco: '' })
          }}>
            <input value={conc.nome} onChange={(ev) => setConc({ ...conc, nome: ev.target.value })} placeholder="Nome da loja" aria-label="Concorrente" maxLength={80} />
            <span className="numero"><span className="sufixo antes">R$</span><input inputMode="decimal" value={conc.preco} onChange={(ev) => setConc({ ...conc, preco: ev.target.value })} aria-label="Preço do concorrente" placeholder="0,00" /></span>
            <button type="submit" disabled={!conc.nome.trim() || !lerNumero(conc.preco)}>Acrescentar</button>
          </form>
        )}
      </section>
    </div>
  )
}

/** O gestor valida o preço de venda; sem isso o prato não entra no cardápio (RF-72). */
function ValidarPreco({ prato }: { prato: Prato }) {
  const { info, e, pode, definir, avisar } = useApp()
  const c = info(prato.id)!.analise.custo
  const val = e.validacoes[prato.id] ?? null
  const venda = c.praticado ?? c.sugerido
  const mudou = val !== null && venda !== null && Math.abs(val.preco - venda) > 0.004
  const [ocupado, setOcupado] = useState(false)
  const gestor = pode('gestor', 'admin')
  const validar = async (): Promise<void> => {
    if (venda === null) return
    setOcupado(true)
    try {
      const v = await api<NonNullable<typeof val>>('POST', `/api/pratos/${prato.id}/validar-preco`, { preco: venda })
      definir((s) => ({ ...s, validacoes: { ...s.validacoes, [prato.id]: v } }))
      avisar(`Preço de ${brl(venda)} validado.`)
    } catch (err) {
      avisar((err as Error).message, 'erro')
    } finally {
      setOcupado(false)
    }
  }
  const retirar = async (): Promise<void> => {
    setOcupado(true)
    try {
      await api('DELETE', `/api/pratos/${prato.id}/validar-preco`)
      definir((s) => { const { [prato.id]: _, ...resto } = s.validacoes; return { ...s, validacoes: resto } })
    } catch (err) {
      avisar((err as Error).message, 'erro')
    } finally {
      setOcupado(false)
    }
  }
  return (
    <section className="bloco">
      <h3 className="titulo-bloco">Preço para o cardápio</h3>
      {!val && <p>O preço de venda ainda não foi validado. Sem a validação, o prato não entra no cardápio.</p>}
      {val && !mudou && <p className="ok-texto">Preço de venda validado: {brl(val.preco)}, por {val.por} em {data(val.em)}{val.cmv !== null ? `, com CMV de ${pct(val.cmv, 1)}` : ''}.</p>}
      {val && mudou && <p className="alerta-texto">O preço mudou depois da validação: validado {brl(val.preco)} em {data(val.em)}, agora {brl(venda)}. Os cardápios no ar só mudam depois que o preço novo for validado e publicado.</p>}
      {val && !mudou && <PrecoNoAr prato={prato} val={val} />}
      {gestor ? (
        <div className="botoes">
          {(!val || mudou) && <button className="primario" disabled={venda === null || ocupado} onClick={() => void validar()}>{venda === null ? 'Sem preço de venda para validar' : `Validar o preço de ${brl(venda)}`}</button>}
          {val && <button className="discreto" disabled={ocupado} onClick={() => void retirar()}>Retirar validação</button>}
        </div>
      ) : !val || mudou ? <p className="explica">Quem valida é a gestão ou a administração.</p> : null}
    </section>
  )
}

type NoAr = { id: string; nome: string; preco: number }
/** Validar não muda o que o cliente vê: mostra os cardápios publicados com o preço antigo e publica o novo ali mesmo. */
function PrecoNoAr({ prato, val }: { prato: Prato; val: Validacao }) {
  const { avisar } = useApp()
  const [lista, setLista] = useState<NoAr[] | 'erro' | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const buscar = async (): Promise<void> => {
    try {
      setLista(await api<NoAr[]>('GET', `/api/pratos/${prato.id}/precos-no-ar`))
    } catch {
      setLista('erro')
    }
  }
  useEffect(() => { void buscar() }, [prato.id, val.em]) // eslint-disable-line react-hooks/exhaustive-deps

  if (lista === 'erro') return <p className="explica">Não deu para conferir se os cardápios no ar já mostram este preço. Confira em <a href="#/cardapios">Cardápios</a>.</p>
  if (!lista?.length) return null
  const um = lista.length === 1
  const publicar = async (): Promise<void> => {
    setOcupado(true)
    try {
      for (const c of lista) await api('POST', `/api/cardapios/${c.id}/publicar-preco`, { pratoId: prato.id })
      avisar(`Preço de ${brl(val.preco)} publicado. O link e o QR code já mostram o preço novo.`)
    } catch (err) {
      avisar(`Não deu para publicar: ${(err as Error).message}`, 'erro')
    }
    // Se parou no meio, a lista mostra só os que faltam.
    await buscar()
    setOcupado(false)
  }
  return (
    <div className="faixa-alerta">
      <p>{um ? 'Um cardápio no ar ainda mostra o preço antigo:' : `${lista.length} cardápios no ar ainda mostram o preço antigo:`}</p>
      <ul>{lista.map((c) => <li key={c.id}><a href={`#/cardapios/editar/${c.id}`}>{c.nome}</a>, com {brl(c.preco)}</li>)}</ul>
      <p>Publicar troca só o preço deste prato. O que estiver em rascunho no cardápio continua em rascunho.</p>
      <button className="primario" disabled={ocupado} onClick={() => void publicar()}>{ocupado ? 'Publicando…' : `Publicar ${brl(val.preco)} agora`}</button>
    </div>
  )
}
