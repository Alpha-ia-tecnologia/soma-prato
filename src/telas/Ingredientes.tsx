import { useState } from 'react'
import { avisosIngrediente } from '../../shared/analise.ts'
import { numero } from '../../shared/arredondar.ts'
import { composicaoEfetiva, precoAtual, precoPorGrama } from '../../shared/calculo.ts'
import { ALERGENICOS, nomeNutriente, type AlergenicoId } from '../../shared/norma.ts'
import { CHAVES_COMPOSICAO, novoIngrediente, type ChaveComposicao, type Ingrediente } from '../../shared/tipos.ts'
import { ir } from '../App.tsx'
import { useApp } from '../estado.tsx'
import { brl, Campo, data, Numero, Segmentos } from '../ui.tsx'
import { Buscador } from './prato/Buscador.tsx'
import { PerguntaPreco } from './prato/Perguntas.tsx'
import { LeitorRotulo } from './LeitorRotulo.tsx'

const semAcento = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export function pendencias(ing: Ingrediente): string[] {
  const c = composicaoEfetiva(ing)
  const faltam = CHAVES_COMPOSICAO.filter((k) => k !== 'energia' && c[k].v === null).length
  return [...(!ing.conferido ? ['conferir alergênicos'] : []), ...(faltam ? [`${faltam} ${faltam === 1 ? 'valor' : 'valores'} sem informar`] : []), ...(!ing.precos.length ? ['sem preço'] : [])]
}

export function TelaIngredientes() {
  const { e, ctx, pode, salvarIngrediente } = useApp()
  const [busca, setBusca] = useState('')
  const [filtro, setFiltro] = useState<'todos' | 'pendentes'>('todos')
  const usados = new Set([...ctx.pratos.values()].filter((p) => !p.arquivado).flatMap((p) => p.itens.map((i) => i.ref.id)))
  const lista = e.ingredientes.map((d) => d.dados)
    .filter((i) => !i.arquivado && semAcento(i.nome).includes(semAcento(busca)) && (filtro === 'todos' || pendencias(i).length > 0))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
  const criar = (): void => {
    const i = novoIngrediente(crypto.randomUUID(), busca.trim() || 'Novo ingrediente')
    salvarIngrediente(i)
    ir('ingrediente', i.id)
  }
  return (
    <div className="pagina">
      <div className="cabecalho">
        <h1>Ingredientes</h1>
        {pode('rt') && <button className="primario" onClick={criar}>Cadastrar do zero</button>}
      </div>
      {pode('rt') && (
        <div className="bloco">
          <h2>Trazer da TACO</h2>
          <p className="explica">A Tabela Brasileira de Composição de Alimentos tem 592 alimentos. O app completa o que ela não traz com estimativas marcadas, para você conferir.</p>
          <Buscador escolher={(x) => ir('ingrediente', x.id)} preparos={false} placeholder="Buscar na TACO: frango, arroz, tomate…" />
        </div>
      )}
      <div className="barra">
        <input className="busca" type="search" placeholder="Filtrar pelo nome" value={busca} onChange={(ev) => setBusca(ev.target.value)} aria-label="Filtrar pelo nome" />
        <Segmentos rotulo="Mostrar" valor={filtro} opcoes={[['todos', 'Todos'], ['pendentes', 'Com pendências']]} mudar={setFiltro} />
      </div>
      {!lista.length ? <p className="vazio">{busca || filtro === 'pendentes' ? 'Nenhum ingrediente com esse filtro.' : 'Nenhum ingrediente ainda. Busque na TACO acima ou cadastre do zero.'}</p> : (
        <ul className="lista-ingredientes">
          {lista.map((i) => {
            const p = pendencias(i)
            const preco = precoAtual(i)
            return (
              <li key={i.id}>
                <a href={`#/ingrediente/${i.id}`} className="nome">{i.nome}</a>
                <span className="detalhe">{i.tacoId ? 'TACO' : 'Cadastro próprio'}{usados.has(i.id) ? '' : ', não usado em pratos'}</span>
                <span className={p.length ? 'pendencias' : 'ok-texto'}>{p.length ? p.join(', ') : 'Completo'}</span>
                {pode('rt', 'gestor', 'admin') && <span className="preco">{preco ? `${brl(preco.valor)} / ${numero(preco.tamanho)} ${preco.unidade}` : ''}</span>}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

export function TelaIngrediente({ id }: { id: string }) {
  const { ctx, salvarIngrediente, pode, e } = useApp()
  const ing = ctx.ingredientes.get(id)
  if (!ing) return <div className="pagina"><p>Ingrediente não encontrado. <a href="#/ingredientes">Voltar</a></p></div>
  const rt = pode('rt')
  const muda = (f: (x: Ingrediente) => void): void => {
    const novo = structuredClone(ing)
    f(novo)
    salvarIngrediente(novo)
  }
  const c = composicaoEfetiva(ing)
  const avisos = avisosIngrediente(ing)
  const pratos = [...ctx.pratos.values()].filter((p) => !p.arquivado && p.itens.some((i) => i.ref.id === id))
  const base = ing.base === '100ml' ? '100 ml' : '100 g'
  const alerg = (aid: AlergenicoId): 'nao' | 'contem' | 'derivado' => {
    const x = ing.alergenicos.find((a) => a.id === aid)
    return !x ? 'nao' : x.derivado ? 'derivado' : 'contem'
  }
  const pg = precoPorGrama(ing)

  return (
    <div className="pagina pagina-ingrediente">
      <a className="voltar" href="#/ingredientes">Ingredientes</a>
      <div className="titulo-prato">
        {rt ? <input className="nome-prato" value={ing.nome} aria-label="Nome do ingrediente" onChange={(ev) => muda((x) => { x.nome = ev.target.value })} onBlur={(ev) => !ev.target.value.trim() && muda((x) => { x.nome = 'Sem nome' })} /> : <h1 className="nome-prato">{ing.nome}</h1>}
        {ing.tacoId && <span className="chip">TACO {ing.tacoId}</span>}
      </div>
      {pratos.length > 0 && <p className="explica">Usado em: {pratos.map((p, n) => <span key={p.id}>{n ? ', ' : ''}<a href={`#/prato/${p.id}`}>{p.nome}</a></span>)}. Mudar este ingrediente muda a tabela desses pratos, e os aprovados voltam para aprovação.</p>}

      {rt && <LeitorRotulo ing={ing} mudar={muda} />}

      <fieldset disabled={!rt} className="sem-borda">
        <section className="bloco">
          <h2>Identificação</h2>
          <div className="campos-linha">
            <Campo rotulo="Nome na lista de ingredientes do rótulo">{(i) => <input id={i} value={ing.nomeRotulo} onChange={(ev) => muda((x) => { x.nomeRotulo = ev.target.value })} maxLength={200} />}</Campo>
            <Campo rotulo="Categoria">{(i) => <input id={i} value={ing.categoria} onChange={(ev) => muda((x) => { x.categoria = ev.target.value })} maxLength={80} />}</Campo>
          </div>
          <div className="campos-linha">
            <Campo rotulo="A composição é por">{() => <Segmentos rotulo="Base" valor={ing.base} opcoes={[['100g', '100 g'], ['100ml', '100 ml']]} mudar={(v) => muda((x) => { x.base = v })} />}</Campo>
            <Campo rotulo="do alimento">{() => <Segmentos rotulo="Estado da composição" valor={ing.estado} opcoes={[['cru', 'cru'], ['pronto', 'pronto']]} mudar={(v) => muda((x) => { x.estado = v })} />}</Campo>
            <Campo rotulo="Peso de 1 ml" ajuda="Para usar em ml ou L.">{(i) => <Numero id={i} valor={ing.densidade} mudar={(v) => muda((x) => { x.densidade = v || null })} sufixo="g" largura="7rem" />}</Campo>
            <Campo rotulo="Peso de 1 unidade" ajuda="Para usar em unidades.">{(i) => <Numero id={i} valor={ing.pesoUnidade} mudar={(v) => muda((x) => { x.pesoUnidade = v || null })} sufixo="g" largura="7rem" />}</Campo>
          </div>
        </section>

        <section className="bloco">
          <h2>Composição em {base}</h2>
          <p className="explica">Deixe vazio o que você não sabe: o app pergunta antes de aprovar. Zero é zero de verdade.</p>
          {avisos.length > 0 && <ul className="avisos">{avisos.map((a) => <li key={a}>{a}</li>)}</ul>}
          <table className="tabela-composicao">
            <thead><tr><th scope="col">Nutriente</th><th scope="col">Valor</th><th scope="col">De onde veio</th><th scope="col">Estimado</th></tr></thead>
            <tbody>
              {CHAVES_COMPOSICAO.map((k) => {
                const v = ing.composicao[k]
                const deduzido = v.v === null && c[k].v !== null
                return (
                  <tr key={k}>
                    <th scope="row">{nomeNutriente(k)}</th>
                    <td><Numero valor={v.v} mudar={(n) => muda((x) => { x.composicao[k as ChaveComposicao] = { ...x.composicao[k as ChaveComposicao], v: n, estimado: n === null ? false : x.composicao[k as ChaveComposicao].estimado, fonte: x.composicao[k as ChaveComposicao].fonte || `Informado por ${e.usuario.nome}` } })} sufixo={k === 'energia' ? 'kcal' : k === 'sodio' ? 'mg' : 'g'} placeholder={deduzido ? `${numero(c[k].v!)} (${c[k].fonte.toLowerCase()})` : k === 'energia' ? 'calculada' : ''} falta={k !== 'energia' && !deduzido} rotulo={nomeNutriente(k)} largura="11rem" /></td>
                    <td><input value={v.fonte} onChange={(ev) => muda((x) => { x.composicao[k as ChaveComposicao].fonte = ev.target.value })} aria-label={`Fonte de ${nomeNutriente(k)}`} maxLength={200} /></td>
                    <td><input type="checkbox" checked={v.estimado} onChange={(ev) => muda((x) => { x.composicao[k as ChaveComposicao].estimado = ev.target.checked })} aria-label={`${nomeNutriente(k)} é estimado`} /></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <label className="marcar"><input type="checkbox" checked={ing.carboidratoIncluiFibra} onChange={(ev) => muda((x) => { x.carboidratoIncluiFibra = ev.target.checked })} /> O carboidrato informado inclui as fibras (como na TACO). No rótulo brasileiro elas já vêm separadas.</label>
          <label className="marcar"><input type="checkbox" checked={ing.ehAcucar} onChange={(ev) => muda((x) => { x.ehAcucar = ev.target.checked })} /> É açúcar, mel, melado, xarope ou similar: todo o açúcar conta como adicionado.</label>
        </section>

        <section className="bloco">
          <h2>Alergênicos e glúten</h2>
          <p className="explica">RDC 26/2015. "Derivados" é quando entra algo feito do alimento, como manteiga (leite) ou maionese (ovo).</p>
          <div className="grade-alergenicos">
            {ALERGENICOS.map((x) => (
              <div key={x.id} className="alergenico">
                <span>{x.nome}</span>
                <Segmentos rotulo={x.nome} valor={alerg(x.id)} opcoes={[['nao', 'Não'], ['contem', 'Contém'], ['derivado', 'Derivado']]} mudar={(v) => muda((y) => {
                  y.alergenicos = y.alergenicos.filter((a) => a.id !== x.id)
                  if (v !== 'nao') y.alergenicos.push({ id: x.id, derivado: v === 'derivado' })
                  if (x.gluten && v !== 'nao') y.gluten = true
                  y.conferido = false
                })} />
              </div>
            ))}
          </div>
          <label className="marcar"><input type="checkbox" checked={ing.gluten} onChange={(ev) => muda((x) => { x.gluten = ev.target.checked; x.conferido = false })} /> Contém glúten</label>
          <div className={`conferencia${ing.conferido ? ' ok' : ''}`}>
            {ing.conferido ? <p>Conferido.</p> : <p>Ainda não conferido. Os pratos com este ingrediente não podem ser aprovados.</p>}
            {!ing.conferido && <button className="primario" onClick={() => muda((x) => { x.conferido = true })}>Conferi: está certo</button>}
          </div>
        </section>

        <section className="bloco">
          <h2>Rendimento</h2>
          <div className="campos-linha">
            <Campo rotulo="Fator de correção" ajuda="Peso comprado ÷ peso limpo. Ex.: cebola 1,1; abacaxi 1,9. Entra só no custo.">{(i) => <Numero id={i} valor={ing.fatorCorrecao} mudar={(v) => v !== null && v >= 1 && muda((x) => { x.fatorCorrecao = v })} sufixo="×" largura="7rem" />}</Campo>
          </div>
          <h3>Como fica depois de pronto</h3>
          <p className="explica">Peso pronto ÷ peso cru. Arroz cozido: cerca de 2,5. Carne grelhada: cerca de 0,7.</p>
          <ul className="lista-simples">
            {ing.preparos.map((p, n) => (
              <li key={n}>
                <input value={p.nome} onChange={(ev) => muda((x) => { x.preparos[n]!.nome = ev.target.value })} aria-label="Modo de preparo" maxLength={60} />
                <Numero valor={p.fator} mudar={(v) => v && muda((x) => { x.preparos[n]!.fator = v })} sufixo="×" rotulo="Fator" largura="6rem" />
                <button className="discreto pequeno" onClick={() => muda((x) => { x.preparos.splice(n, 1) })}>Retirar</button>
              </li>
            ))}
          </ul>
          <button onClick={() => muda((x) => { x.preparos.push({ nome: ing.preparos.length ? 'Outro preparo' : 'Cozido', fator: 1 }) })}>Acrescentar modo de preparo</button>
        </section>
      </fieldset>

      {pode('rt', 'gestor') && (
        <section className="bloco">
          <h2>Preços de compra</h2>
          {pg !== null && <p>Preço mais recente: {brl(pg * 1000)} por kg comprado.</p>}
          {ing.precos.length > 0 && (
            <table className="tabela-precos">
              <thead><tr><th scope="col">Data</th><th scope="col">Fornecedor</th><th scope="col">Embalagem</th><th scope="col">Valor</th><th /></tr></thead>
              <tbody>
                {[...ing.precos].sort((a, b) => b.data.localeCompare(a.data)).map((p) => (
                  <tr key={p.id}><td>{data(p.data)}</td><td>{p.fornecedor || '—'}</td><td>{numero(p.tamanho)} {p.unidade}</td><td>{brl(p.valor)}</td>
                    <td><button className="discreto pequeno" onClick={() => muda((x) => { x.precos = x.precos.filter((y) => y.id !== p.id) })}>Apagar</button></td></tr>
                ))}
              </tbody>
            </table>
          )}
          <PerguntaPreco ing={ing} />
        </section>
      )}

      {rt && (
        <p className="arquivar">
          <button className="discreto" onClick={() => { muda((x) => { x.arquivado = true }); ir('ingredientes') }} disabled={pratos.length > 0}>Arquivar ingrediente</button>
          {pratos.length > 0 && <span className="ajuda"> Tire dos pratos antes de arquivar.</span>}
        </p>
      )}
    </div>
  )
}
