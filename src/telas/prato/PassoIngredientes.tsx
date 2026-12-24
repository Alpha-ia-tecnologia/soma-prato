import type { Falta } from '../../../shared/calculo.ts'
import { EDITA_FICHA, unidadeGrande, type Item, type Prato, type Unidade } from '../../../shared/tipos.ts'
import { useApp } from '../../estado.tsx'
import { Campo, Numero, Segmentos } from '../../ui.tsx'
import { Buscador, type Escolha } from './Buscador.tsx'
import { Entrada } from './Entrada.tsx'
import { fmt, textoFaltaItem } from './Perguntas.tsx'

export function PassoIngredientes({ prato }: { prato: Prato }) {
  const { info, ctx, salvarPrato, pode } = useApp()
  const a = info(prato.id)!.analise
  const editar = pode(...EDITA_FICHA)
  const muda = (f: (p: Prato) => void): void => {
    const novo = structuredClone(prato)
    f(novo)
    salvarPrato(novo)
  }
  const mudaItem = (id: string, m: Partial<Item>): void => muda((p) => { p.itens = p.itens.map((i) => (i.id === id ? { ...i, ...m } : i)) })

  const adicionar = (e: Escolha): void => {
    if (prato.itens.some((i) => i.ref.id === e.id)) return
    const sub = e.tipo === 'preparo' ? ctx.pratos.get(e.id) : undefined
    const ing = e.tipo === 'ingrediente' ? ctx.ingredientes.get(e.id) : undefined
    const item: Item = {
      id: crypto.randomUUID(), ref: e, qtd: null,
      unidade: sub?.estado === 'liquido' || ing?.base === '100ml' ? 'ml' : 'g',
      estado: sub ? 'pronto' : (ing?.estado ?? null), fator: sub ? 1 : null, preparo: '',
    }
    muda((p) => { p.itens.push(item) })
  }

  const faltasItem = (id: string): Falta[] => a.faltas.filter((f) => 'itemId' in f && f.itemId === id)
  const precisaFator = a.faltas.some((f) => f.tipo === 'fator')
  const solido = prato.estado === 'solido'

  return (
    <div className="passo">
      <section className="bloco">
        <h3 className="titulo-bloco">Ingredientes</h3>
        <p className="explica">Coloque tudo o que vai na receita inteira, com o peso de cada coisa. O sal e o óleo também contam.</p>
        {editar && <Entrada prato={prato} />}
        {editar && <Buscador escolher={adicionar} excluirPrato={prato.id} />}
        {prato.itens.length > 0 && (
          <ul className="itens">
            {prato.itens.map((item) => <LinhaItem key={item.id} prato={prato} item={item} faltas={faltasItem(item.id)} mudar={(m) => mudaItem(item.id, m)} retirar={() => muda((p) => { p.itens = p.itens.filter((i) => i.id !== item.id) })} editar={editar} />)}
          </ul>
        )}
        {!prato.itens.length && <p className="vazio-curto">Nenhum ingrediente ainda. Comece pela busca acima.</p>}
        {Boolean(prato.origens?.length) && (
          <p className="legenda origens">
            Veio de:{' '}
            {[...new Map(prato.origens!.map((o) => [o.arquivoId ?? o.registroId ?? o.nome, o])).values()].map((o, n) => (
              <span key={n}>{n > 0 && ', '}{o.arquivoId ? <a href={`/api/arquivos/${o.arquivoId}`} target="_blank" rel="noreferrer">{o.nome}</a> : o.nome}</span>
            ))}
          </p>
        )}
      </section>

      <section className="bloco">
        <h3 className="titulo-bloco">Rendimento</h3>
        <div className="campos-linha">
          <Campo rotulo="O prato é">{() => <Segmentos rotulo="Estado do prato" valor={prato.estado} opcoes={[['solido', 'Sólido ou pastoso'], ['liquido', 'Líquido']]} mudar={(v) => editar && muda((p) => { p.estado = v })} />}</Campo>
          <Campo
            rotulo={solido ? 'Peso da receita pronta' : 'Volume da receita pronta'}
            ajuda={a.receita.pesoEstimado && solido ? `Pela soma dos ingredientes: ${fmt(a.receita.pesoEstimado)} g. Pesar na balança é mais preciso.` : solido ? 'Pese a panela pronta, sem a panela.' : 'Meça o volume pronto.'}
          >
            {(id) => <Numero id={id} valor={prato.pesoFinal} mudar={(v) => editar && muda((p) => { p.pesoFinal = v || null })} sufixo={solido ? 'g' : 'ml'} placeholder={a.receita.pesoEstimado && solido ? fmt(a.receita.pesoEstimado) : ''} falta={precisaFator || (!solido && prato.itens.length > 0)} />}
          </Campo>
          {prato.tipo === 'prato' && (
            <Campo rotulo="Peso líquido da embalagem" ajuda={prato.conteudo ? (() => { const n = a.receita.pesoFinal ? a.receita.pesoFinal / prato.conteudo : null; return n === null ? 'Falta o rendimento.' : `A receita enche ${fmt(n, 1)} ${Math.abs(n - 1) < 0.05 ? 'embalagem' : 'embalagens'}.` })() : 'Vazio = a receita inteira vai numa embalagem.'}>
              {(id) => <Numero id={id} valor={prato.conteudo} mudar={(v) => editar && muda((p) => { p.conteudo = v || null })} sufixo={a.unidade} />}
            </Campo>
          )}
        </div>
        {precisaFator && <p className="dica">Pesar a receita pronta responde de uma vez quanto cada ingrediente rende.</p>}
      </section>

    </div>
  )
}

const UNIDADES_ING: Unidade[] = ['g', 'kg', 'ml', 'L', 'un']

function LinhaItem({ prato, item, faltas, mudar, retirar, editar }: { prato: Prato; item: Item; faltas: Falta[]; mudar: (m: Partial<Item>) => void; retirar: () => void; editar: boolean }) {
  const { ctx, info } = useApp()
  const a = info(prato.id)!.analise
  const linha = a.receita.linhas.find((l) => l.itemId === item.id)
  const tem = (t: Falta['tipo']): boolean => faltas.some((f) => f.tipo === t)
  const textos = [...new Set(faltas.map(textoFaltaItem).filter(Boolean))]

  if (item.ref.tipo === 'preparo') {
    const sub = ctx.pratos.get(item.ref.id)
    const liquido = sub?.estado === 'liquido'
    return (
      <li className={`item${faltas.length ? ' com-falta' : ''}`}>
        <div className="item-nome">
          {sub ? <a href={`#/prato/${sub.id}`}>{sub.nome}</a> : <span>Preparação apagada</span>}
          <span className="etiqueta-tipo">preparação própria</span>
        </div>
        <div className="item-campos">
          <Numero valor={item.qtd} semMilhar={unidadeGrande(item.unidade)} mudar={(v) => editar && mudar({ qtd: v })} rotulo="Quantidade" falta={tem('qtd')} largura="6.5rem" />
          <select value={item.unidade} disabled={!editar} onChange={(ev) => mudar({ unidade: ev.target.value as Unidade })} aria-label="Unidade">
            {(liquido ? ['ml', 'L'] : ['g', 'kg']).map((u) => <option key={u}>{u}</option>)}
            {!['ml', 'L', 'g', 'kg'].includes(item.unidade) && <option>{item.unidade}</option>}
          </select>
        </div>
        {editar && <button className="retirar" onClick={retirar} aria-label={`Retirar ${sub?.nome ?? 'item'}`}>Retirar</button>}
        {textos.length > 0 && <p className="falta-item">{textos.join(' ')}</p>}
      </li>
    )
  }

  const ing = ctx.ingredientes.get(item.ref.id)
  if (!ing) return (
    <li className="item com-falta">
      <div className="item-nome"><span>Ingrediente apagado</span></div>
      {editar && <button className="retirar" onClick={retirar}>Retirar</button>}
    </li>
  )
  const preparoAtual = ing.preparos.find((p) => p.nome === item.preparo)
  const semMudar = !preparoAtual && (item.preparo === 'Não muda o peso' || (item.fator === 1 && !item.preparo))
  const outro = item.fator !== null && !preparoAtual && !semMudar
  return (
    <li className={`item${faltas.length ? ' com-falta' : ''}`}>
      <div className="item-nome">
        <a href={`#/ingrediente/${ing.id}`}>{ing.nome}</a>
        {linha && <span className="etiqueta-tipo">{fmt(linha.nutrientes.energia)} kcal{linha.estimado ? ', com valores estimados' : ''}</span>}
      </div>
      <div className="item-campos">
        <Numero valor={item.qtd} semMilhar={unidadeGrande(item.unidade)} mudar={(v) => editar && mudar({ qtd: v })} rotulo={`Quantidade de ${ing.nome}`} falta={tem('qtd')} largura="6.5rem" />
        <select value={item.unidade} disabled={!editar} onChange={(ev) => mudar({ unidade: ev.target.value as Unidade })} aria-label="Unidade">
          {UNIDADES_ING.map((u) => <option key={u}>{u}</option>)}
        </select>
        <Segmentos rotulo={`${ing.nome} foi pesado`} valor={item.estado} opcoes={[['cru', 'cru'], ['pronto', 'pronto']]} mudar={(v) => editar && mudar({ estado: v })} falta={tem('estado')} />
        <select
          className={tem('fator') ? 'falta' : ''} disabled={!editar} aria-label="Como fica pronto"
          value={preparoAtual ? preparoAtual.nome : semMudar ? '__cru' : outro ? '__outro' : ''}
          onChange={(ev) => {
            const v = ev.target.value
            if (v === '') mudar({ preparo: '', fator: null })
            else if (v === '__cru') mudar({ preparo: 'Não muda o peso', fator: 1 })
            else if (v === '__outro') mudar({ preparo: '', fator: item.fator ?? 1 })
            else mudar({ preparo: v, fator: ing.preparos.find((p) => p.nome === v)!.fator })
          }}
        >
          <option value="">{tem('fator') ? 'Quanto rende?' : 'Rendimento'}</option>
          {ing.preparos.map((p) => <option key={p.nome} value={p.nome}>{p.nome} (× {fmt(p.fator, 2)})</option>)}
          <option value="__cru">Não muda o peso (× 1)</option>
          <option value="__outro">Outro fator…</option>
        </select>
        {outro && <Numero semMilhar valor={item.fator} mudar={(v) => editar && mudar({ fator: v || null })} rotulo="Fator: peso pronto ÷ peso cru" sufixo="×" casas={3} largura="5.5rem" />}
      </div>
      {editar && <button className="retirar" onClick={retirar} aria-label={`Retirar ${ing.nome}`}>Retirar</button>}
      {textos.length > 0 && <p className="falta-item">{textos.join(' ')}</p>}
    </li>
  )
}

/** Uma linha da receita sozinha, para responder o que falta nela fora da lista. */
export function ItemDaReceita({ prato, itemId }: { prato: Prato; itemId: string }) {
  const { info, salvarPrato, pode } = useApp()
  const a = info(prato.id)!.analise
  const item = prato.itens.find((i) => i.id === itemId)
  if (!item) return <p className="vazio-curto">Esta linha saiu da receita.</p>
  const muda = (f: (p: Prato) => void): void => {
    const novo = structuredClone(prato)
    f(novo)
    salvarPrato(novo)
  }
  return (
    <ul className="itens">
      <LinhaItem
        prato={prato} item={item} editar={pode(...EDITA_FICHA)}
        faltas={a.faltas.filter((f) => 'itemId' in f && f.itemId === itemId)}
        mudar={(m) => muda((p) => { p.itens = p.itens.map((i) => (i.id === itemId ? { ...i, ...m } : i)) })}
        retirar={() => muda((p) => { p.itens = p.itens.filter((i) => i.id !== itemId) })}
      />
    </ul>
  )
}
