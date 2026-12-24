import { useState, type ReactNode } from 'react'
import { avisosIngrediente } from '../../shared/analise.ts'
import { numero } from '../../shared/arredondar.ts'
import { composicaoEfetiva, precoAtual, precoPorGrama } from '../../shared/calculo.ts'
import type { Falta } from '../../shared/calculo.ts'
import { ALERGENICOS, nomeAlergenico, nomeNutriente, type AlergenicoId } from '../../shared/norma.ts'
import { CHAVES_COMPOSICAO, EDITA_FICHA, MEXE_NO_PRECO, novoIngrediente, type ChaveComposicao, type Ingrediente } from '../../shared/tipos.ts'
import { ir } from '../App.tsx'
import { useApp } from '../estado.tsx'
import { brl, Campo, data, Numero, Segmentos } from '../ui.tsx'
import { Buscador } from './prato/Buscador.tsx'
import { PerguntaIngrediente, PerguntaPreco } from './prato/Perguntas.tsx'
import { Icone } from '../icones.tsx'
import { SecaoAbreFecha } from '../secao.tsx'
import { LeitorRotulo } from './LeitorRotulo.tsx'

const semAcento = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export function pendencias(ing: Ingrediente): string[] {
  const c = composicaoEfetiva(ing)
  const faltam = CHAVES_COMPOSICAO.filter((k) => k !== 'energia' && c[k].v === null).length
  return [...(!ing.conferido ? ['conferir alergênicos'] : []), ...(faltam ? [`${faltam} ${faltam === 1 ? 'valor' : 'valores'} sem informar`] : []), ...(!ing.precos.length ? ['sem preço'] : [])]
}

type Filtro = 'todos' | 'preco' | 'composicao' | 'conferir'
const semValores = (i: Ingrediente): number => { const c = composicaoEfetiva(i); return CHAVES_COMPOSICAO.filter((k) => k !== 'energia' && c[k].v === null).length }
const PASSA: Record<Filtro, (i: Ingrediente) => boolean> = {
  todos: () => true,
  preco: (i) => !i.precos.length,
  composicao: (i) => semValores(i) > 0,
  conferir: (i) => !i.conferido,
}

export function TelaIngredientes() {
  const { e, ctx, pode, salvarIngrediente } = useApp()
  const [busca, setBusca] = useState('')
  const [filtro, setFiltro] = useState<Filtro>('todos')
  const todos = e.ingredientes.map((d) => d.dados).filter((i) => !i.arquivado)
  const [novo, setNovo] = useState(false)
  const usos = new Map<string, number>()
  for (const p of ctx.pratos.values()) if (!p.arquivado) for (const id of new Set(p.itens.map((i) => i.ref.id))) usos.set(id, (usos.get(id) ?? 0) + 1)
  const achados = todos.filter((i) => semAcento(i.nome).includes(semAcento(busca)))
  const lista = achados.filter(PASSA[filtro]).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
  const verPreco = pode('rt', 'gestor', 'admin')
  const filtros: [Filtro, string][] = [['todos', 'Todos'], ...(verPreco ? [['preco', 'Sem preço'] as [Filtro, string]] : []), ['composicao', 'Sem composição'], ['conferir', 'Alergênicos a conferir']]
  const criar = (): void => {
    const i = novoIngrediente(crypto.randomUUID(), busca.trim() || 'Novo ingrediente')
    salvarIngrediente(i)
    ir('ingrediente', i.id)
  }
  return (
    <div className="pagina">
      <a className="voltar so-celular" href="#/mais">Mais</a>
      <div className="cabecalho">
        <h1>Ingredientes</h1>
        {pode(...EDITA_FICHA) && <button className={novo ? '' : 'primario'} aria-expanded={novo || !todos.length} onClick={() => setNovo(!novo)}><Icone nome="mais_sinal" /> Novo ingrediente</button>}
      </div>
      {pode(...EDITA_FICHA) && (novo || !todos.length) && (
        <div className="bloco novo-ingrediente">
          <h2>Trazer da TACO</h2>
          <p className="explica">A Tabela Brasileira de Composição de Alimentos tem 592 alimentos. O app completa o que ela não traz com estimativas marcadas, para você conferir.</p>
          <Buscador escolher={(x) => ir('ingrediente', x.id)} preparos={false} placeholder="Buscar na TACO: frango, arroz, tomate…" />
          <p className="legenda">Não achou? <button className="link" onClick={criar}>Cadastrar do zero{busca.trim() ? ` como "${busca.trim()}"` : ''}</button></p>
        </div>
      )}
      {todos.length > 0 && (
        <>
          <input className="busca busca-larga" type="search" placeholder="Buscar ingrediente" value={busca} onChange={(ev) => setBusca(ev.target.value)} aria-label="Buscar ingrediente" />
          <div className="filtros" role="group" aria-label="Mostrar">
            {filtros.map(([f, nome]) => (
              <button key={f} aria-pressed={filtro === f} onClick={(ev) => { setFiltro(f); ev.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }}>{nome} <span className="conta">{achados.filter(PASSA[f]).length}</span></button>
            ))}
          </div>
        </>
      )}
      {!lista.length ? <p className="vazio">{!todos.length ? 'Nenhum ingrediente ainda. Busque na TACO acima ou cadastre do zero.' : filtro !== 'todos' && !busca ? 'Nenhum ingrediente aqui. Tudo em dia.' : 'Nenhum ingrediente com esse filtro.'}</p> : (
        <ul className={`lista-ingredientes${verPreco ? '' : ' sem-preco'}`}>
          {lista.map((i) => {
            const p = pendencias(i).filter((x) => verPreco || x !== 'sem preço')
            const preco = precoAtual(i)
            const n = usos.get(i.id) ?? 0
            return (
              <li key={i.id}>
                <a href={`#/ingrediente/${i.id}`}>
                  <span className="ing-nome">
                    <span className="nome">{i.nome}</span>
                    <span className="detalhe">{i.tacoId ? 'TACO' : 'Cadastro próprio'}, {n ? `em ${n} ${n === 1 ? 'ficha' : 'fichas'}` : 'fora das fichas'}</span>
                  </span>
                  <span className={p.length ? 'pendencias' : 'ok-texto'}>{p.length ? p.join(', ') : 'Completo'}</span>
                  {verPreco && <span className="preco">{preco ? `${brl(preco.valor)} / ${numero(preco.tamanho)} ${preco.unidade}` : ''}</span>}
                  <Icone nome="seta" className="icone seta" />
                </a>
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
  const [abertas, setAbertas] = useState<Set<string>>(new Set())
  const ing = ctx.ingredientes.get(id)
  if (!ing) return <div className="pagina"><p>Ingrediente não encontrado. <a href="#/ingredientes">Voltar</a></p></div>
  const edita = pode(...EDITA_FICHA)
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
  const alternar = (s: string): void => setAbertas((x) => { const n = new Set(x); if (n.has(s)) n.delete(s); else n.add(s); return n })
  const abrir = (s: string): void => {
    setAbertas((x) => new Set(x).add(s))
    requestAnimationFrame(() => { document.getElementById(`secao-${s}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) })
  }

  const faltam = semValores(ing)
  const estimados = CHAVES_COMPOSICAO.filter((k) => ing.composicao[k].v !== null && ing.composicao[k].estimado).length
  const nomesAlerg = ing.alergenicos.map((a) => (a.derivado ? `derivados de ${nomeAlergenico(a.id)}` : nomeAlergenico(a.id)))
  const ultimo = [...ing.precos].sort((a, b) => b.data.localeCompare(a.data))[0]
  const secoes: { id: string; nome: string; resumo: string; visivel: boolean; conteudo: () => ReactNode }[] = [
    {
      id: 'composicao', nome: `Composição em ${base}`, visivel: true,
      resumo: faltam ? `${faltam} ${faltam === 1 ? 'valor' : 'valores'} sem informar` : estimados ? `Completa, ${estimados} ${estimados === 1 ? 'estimado' : 'estimados'}` : 'Completa',
      conteudo: () => <>{edita && <LeitorRotulo ing={ing} mudar={muda} />}<fieldset disabled={!edita} className="sem-borda"><div className="bloco">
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
          <td><Numero valor={v.v} mudar={(n) => muda((x) => { x.composicao[k as ChaveComposicao] = { ...x.composicao[k as ChaveComposicao], v: n, estimado: n === null ? false : x.composicao[k as ChaveComposicao].estimado, fonte: x.composicao[k as ChaveComposicao].fonte || `Informado por ${e.usuario.nome}` } })} semMilhar={k !== 'sodio'} sufixo={k === 'energia' ? 'kcal' : k === 'sodio' ? 'mg' : 'g'} placeholder={deduzido ? `${numero(c[k].v!)} (${c[k].fonte.toLowerCase()})` : k === 'energia' ? 'calculada' : ''} falta={k !== 'energia' && !deduzido} rotulo={nomeNutriente(k)} largura="11rem" /></td>
          <td><input value={v.fonte} onChange={(ev) => muda((x) => { x.composicao[k as ChaveComposicao].fonte = ev.target.value })} aria-label={`Fonte de ${nomeNutriente(k)}`} maxLength={200} /></td>
          <td><input type="checkbox" checked={v.estimado} onChange={(ev) => muda((x) => { x.composicao[k as ChaveComposicao].estimado = ev.target.checked })} aria-label={`${nomeNutriente(k)} é estimado`} /></td>
        </tr>
      )
    })}
          </tbody>
        </table>
        <label className="marcar"><input type="checkbox" checked={ing.carboidratoIncluiFibra} onChange={(ev) => muda((x) => { x.carboidratoIncluiFibra = ev.target.checked })} /> O carboidrato informado inclui as fibras (como na TACO). No rótulo brasileiro elas já vêm separadas.</label>
        <label className="marcar"><input type="checkbox" checked={ing.ehAcucar} onChange={(ev) => muda((x) => { x.ehAcucar = ev.target.checked })} /> É açúcar, mel, melado, xarope ou similar: todo o açúcar conta como adicionado.</label>
        </div></fieldset></>,
    },
    {
      id: 'alergenicos', nome: 'Alergênicos e glúten', visivel: true,
      resumo: `${nomesAlerg.length ? `Contém ${nomesAlerg.join(', ')}` : 'Nenhum alergênico'}. ${ing.gluten ? 'Com glúten' : 'Sem glúten'}${ing.conferido ? '' : '. A conferir'}`,
      conteudo: () => <fieldset disabled={!edita} className="sem-borda"><div className="bloco">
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
        </div></fieldset>,
    },
    {
      id: 'precos', nome: 'Preços de compra', visivel: pode('rt', 'gestor', 'admin'),
      resumo: pg !== null && ultimo ? `${brl(pg * 1000)} por kg, em ${data(ultimo.data)}` : ing.precos.length ? 'Falta o peso da unidade' : 'Sem preço',
      conteudo: () => <div className="bloco">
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
        </div>,
    },
    {
      id: 'rendimento', nome: 'Rendimento', visivel: true,
      resumo: `Fator de correção ${numero(ing.fatorCorrecao, 2)}${ing.preparos.length ? `, ${ing.preparos.length} ${ing.preparos.length === 1 ? 'modo de preparo' : 'modos de preparo'}` : ''}`,
      conteudo: () => <fieldset disabled={!edita} className="sem-borda"><div className="bloco">
        <div className="campos-linha">
          <Campo rotulo="Fator de correção" ajuda="Peso comprado ÷ peso limpo. Ex.: cebola 1,1; abacaxi 1,9. Entra só no custo.">{(i) => <Numero id={i} semMilhar valor={ing.fatorCorrecao} mudar={(v) => v !== null && v >= 1 && muda((x) => { x.fatorCorrecao = v })} sufixo="×" largura="7rem" />}</Campo>
        </div>
        <h3>Como fica depois de pronto</h3>
        <p className="explica">Peso pronto ÷ peso cru. Arroz cozido: cerca de 2,5. Carne grelhada: cerca de 0,7.</p>
        <ul className="lista-simples">
          {ing.preparos.map((p, n) => (
    <li key={n}>
      <input value={p.nome} onChange={(ev) => muda((x) => { x.preparos[n]!.nome = ev.target.value })} aria-label="Modo de preparo" maxLength={60} />
      <Numero semMilhar valor={p.fator} mudar={(v) => v && muda((x) => { x.preparos[n]!.fator = v })} sufixo="×" rotulo="Fator" largura="6rem" />
      <button className="discreto pequeno" onClick={() => muda((x) => { x.preparos.splice(n, 1) })}>Retirar</button>
    </li>
          ))}
        </ul>
        <button onClick={() => muda((x) => { x.preparos.push({ nome: ing.preparos.length ? 'Outro preparo' : 'Cozido', fator: 1 }) })}>Acrescentar modo de preparo</button>
        </div></fieldset>,
    },
    {
      id: 'identificacao', nome: 'Identificação', visivel: true,
      resumo: `${ing.categoria || 'Sem categoria'}, composição de ${base} ${ing.estado === 'pronto' ? 'pronto' : 'cru'}`,
      conteudo: () => <fieldset disabled={!edita} className="sem-borda"><div className="bloco">
        <div className="campos-linha">
          <Campo rotulo="Nome na lista de ingredientes do rótulo">{(i) => <input id={i} value={ing.nomeRotulo} onChange={(ev) => muda((x) => { x.nomeRotulo = ev.target.value })} maxLength={200} />}</Campo>
          <Campo rotulo="Categoria">{(i) => <input id={i} value={ing.categoria} onChange={(ev) => muda((x) => { x.categoria = ev.target.value })} maxLength={80} />}</Campo>
        </div>
        <div className="campos-linha">
          <Campo rotulo="A composição é por">{() => <Segmentos rotulo="Base" valor={ing.base} opcoes={[['100g', '100 g'], ['100ml', '100 ml']]} mudar={(v) => muda((x) => { x.base = v })} />}</Campo>
          <Campo rotulo="do alimento">{() => <Segmentos rotulo="Estado da composição" valor={ing.estado} opcoes={[['cru', 'cru'], ['pronto', 'pronto']]} mudar={(v) => muda((x) => { x.estado = v })} />}</Campo>
          <Campo rotulo="Peso de 1 ml" ajuda="Para usar em ml ou L.">{(i) => <Numero id={i} semMilhar valor={ing.densidade} mudar={(v) => muda((x) => { x.densidade = v || null })} sufixo="g" largura="7rem" />}</Campo>
          <Campo rotulo="Peso de 1 unidade" ajuda="Para usar em unidades.">{(i) => <Numero id={i} valor={ing.pesoUnidade} mudar={(v) => muda((x) => { x.pesoUnidade = v || null })} sufixo="g" largura="7rem" />}</Campo>
        </div>
        </div></fieldset>,
    },
  ]

  return (
    <div className="pagina pagina-ingrediente">
      <a className="voltar" href="#/ingredientes">Ingredientes</a>
      <div className="titulo-prato">
        {edita ? <input className="nome-prato" value={ing.nome} aria-label="Nome do ingrediente" onChange={(ev) => muda((x) => { x.nome = ev.target.value })} onBlur={(ev) => !ev.target.value.trim() && muda((x) => { x.nome = 'Sem nome' })} /> : <h1 className="nome-prato">{ing.nome}</h1>}
        {ing.tacoId && <span className="chip">TACO {ing.tacoId}</span>}
      </div>
      {pratos.length > 0 && <p className="explica">Usado em: {pratos.map((p, n) => <span key={p.id}>{n ? ', ' : ''}<a href={`#/prato/${p.id}`}>{p.nome}</a></span>)}. Mudar este ingrediente muda a tabela desses pratos, e os aprovados voltam para aprovação.</p>}

      <div className="pilha-ingrediente">
        <GuiaIngrediente key={ing.id} ing={ing} corrigir={() => abrir('alergenicos')} />
        <div className="secoes-ficha">
          {secoes.filter((s) => s.visivel).map((s) => (
            <SecaoAbreFecha key={s.id} id={s.id} nome={s.nome} resumo={s.resumo} aberta={abertas.has(s.id)} alternar={() => alternar(s.id)}>{s.conteudo}</SecaoAbreFecha>
          ))}
        </div>
      </div>

      {edita && (
        <p className="arquivar">
          <button className="discreto" onClick={() => { muda((x) => { x.arquivado = true }); ir('ingredientes') }} disabled={pratos.length > 0}>Arquivar ingrediente</button>
          {pratos.length > 0 && <span className="ajuda"> Tire dos pratos antes de arquivar.</span>}
        </p>
      )}
    </div>
  )
}

const igual = (x: Falta, y: Falta): boolean => x.tipo === y.tipo && ('chave' in x ? x.chave : '') === ('chave' in y ? y.chave : '')

/** O que falta neste ingrediente, do jeito das perguntas da ficha. A pergunta fica na tela até a pessoa dizer que terminou. */
function GuiaIngrediente({ ing, corrigir }: { ing: Ingrediente; corrigir: () => void }) {
  const { pode } = useApp()
  const edita = pode(...EDITA_FICHA)
  const c = composicaoEfetiva(ing)
  const vivas: Falta[] = [
    ...(edita && !ing.conferido ? [{ tipo: 'conferir', ingredienteId: ing.id } as Falta] : []),
    ...(edita ? CHAVES_COMPOSICAO.filter((k) => k !== 'energia' && c[k].v === null).map((k) => ({ tipo: 'nutriente', ingredienteId: ing.id, chave: k }) as Falta) : []),
    ...(pode(...MEXE_NO_PRECO) && !ing.precos.length ? [{ tipo: 'preco', ingredienteId: ing.id } as Falta] : []),
  ]
  const [fixas, setFixas] = useState<Falta[]>(vivas)
  const todas = [...fixas, ...vivas.filter((f) => !fixas.some((g) => igual(f, g)))]
  if (!todas.length) {
    const doRt = edita ? [] : pendencias(ing).filter((p) => p !== 'sem preço')
    return (
      <section className={`guia concluida${doRt.length ? '' : ' pronta'}`} aria-label="O que falta">
        <p>{doRt.length ? `Faltam respostas do RT: ${doRt.join(', ')}.` : 'Tudo informado. As fichas com este ingrediente usam estes valores.'}</p>
      </section>
    )
  }
  // Sem leite, conferir os alergênicos já zera a lactose: conta como uma resposta só.
  const lactoseJunto = vivas.some((f) => f.tipo === 'conferir') && !ing.alergenicos.some((a) => a.id === 'leite')
  const n = vivas.filter((f) => !(lactoseJunto && f.tipo === 'nutriente' && f.chave === 'lactose')).length
  return (
    <section className="guia" aria-labelledby="guia-ing">
      <div className="guia-cabeca">
        <h2 id="guia-ing">O que falta</h2>
        <span className={`guia-conta${n ? '' : ' ok'}`} aria-live="polite">{n ? `${n} ${n === 1 ? 'resposta' : 'respostas'}` : 'Tudo respondido'}</span>
      </div>
      <div className={`guia-corpo${n ? '' : ' respondida'}`}>
        <PerguntaIngrediente ing={ing} faltas={todas} editar={edita} naPropriaPagina={{ corrigir }} />
      </div>
      {!n && (
        <div className="guia-botoes">
          <p className="guia-ok" role="status">Respondido.</p>
          <button className="primario" onClick={() => setFixas([])}>Concluir</button>
        </div>
      )}
    </section>
  )
}
