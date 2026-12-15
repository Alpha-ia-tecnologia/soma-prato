import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { numero } from '../../shared/arredondar.ts'
import { MODELOS_PADRAO, montarEtiqueta, dadosDoRotulo } from '../../shared/rotulo/etiqueta.ts'
import type { Prato } from '../../shared/tipos.ts'
import { useApp } from '../estado.tsx'
import { brl, DesenhoSvg, pct } from '../ui.tsx'
import { Icone } from '../icones.tsx'
import { GuiaFicha, type Secao } from './prato/Guia.tsx'
import { agruparFaltas } from './prato/Perguntas.tsx'
import { contarPerguntas } from './Pratos.tsx'
import { PassoIngredientes } from './prato/PassoIngredientes.tsx'
import { PassoTabela } from './prato/PassoTabela.tsx'
import { PassoPreco } from './prato/PassoPreco.tsx'
import { PassoEtiqueta } from './prato/PassoEtiqueta.tsx'

export function usePrato(id: string): { prato: Prato | null; muda: (f: (p: Prato) => Prato) => void; podeEditar: boolean } {
  const { ctx, salvarPrato, pode } = useApp()
  const prato = ctx.pratos.get(id) ?? null
  return { prato, podeEditar: pode('rt'), muda: (f) => prato && salvarPrato(f(structuredClone(prato))) }
}

const DO_PASSO: Record<string, Secao> = { tabela: 'tabela', preco: 'preco', etiqueta: 'etiqueta' }

/** A ficha numa página só: o que falta no topo, depois as seções que abrem e fecham. */
export function TelaPrato({ id, passo, extra }: { id: string; passo: string; extra?: string }) {
  const { info, pode } = useApp()
  const { prato, muda, podeEditar } = usePrato(id)
  // Com perguntas no topo, a receita começa fechada: as mesmas linhas já estão na pergunta.
  const [abertas, setAbertas] = useState<Set<Secao>>(() => {
    const i = info(id)
    const perguntas = i && pode('rt') ? contarPerguntas(i) : 0
    return new Set(DO_PASSO[passo] ? [DO_PASSO[passo]] : perguntas && prato?.itens.length ? [] : ['receita'])
  })
  const abrir = useCallback((s: Secao) => {
    setAbertas((a) => (a.has(s) ? a : new Set(a).add(s)))
    requestAnimationFrame(() => { document.getElementById(`secao-${s}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) })
  }, [])
  // Os links de sempre (#/prato/id/tabela, /preco, /etiqueta) abrem a seção certa.
  useEffect(() => {
    const ver = (): void => {
      const [sec, pid, p] = decodeURIComponent(location.hash.replace(/^#\/?/, '')).split('/')
      if (sec === 'prato' && pid === id && p && DO_PASSO[p]) abrir(DO_PASSO[p])
    }
    ver()
    window.addEventListener('hashchange', ver)
    return () => window.removeEventListener('hashchange', ver)
  }, [id, abrir])

  const i = prato ? info(id) : null
  if (!prato || !i) return <div className="pagina"><p>Prato não encontrado. <a href="#/pratos">Voltar aos pratos</a></p></div>

  const preparo = prato.tipo === 'preparo'
  const a = i.analise
  const c = a.custo
  const semPreco = agruparFaltas(a.faltasPreco).size
  const alternar = (s: Secao): void => setAbertas((x) => { const n = new Set(x); if (n.has(s)) n.delete(s); else n.add(s); return n })
  const unidade = prato.estado === 'liquido' ? 'ml' : 'g'
  const n = prato.itens.length
  const secoes: { id: Secao; nome: string; resumo: string; visivel: boolean; conteudo: () => ReactNode }[] = [
    {
      id: 'receita', nome: 'Receita', visivel: true, conteudo: () => <PassoIngredientes prato={prato} />,
      resumo: n ? `${n} ${n === 1 ? 'ingrediente' : 'ingredientes'}, ${a.receita.pesoFinal ? `rende ${numero(a.receita.pesoFinal, 0)} ${unidade}` : 'falta o rendimento'}` : 'Sem ingredientes',
    },
    {
      id: 'tabela', nome: 'Tabela e aprovação', visivel: !preparo, conteudo: () => <PassoTabela prato={prato} />,
      resumo: i.situacao === 'completar' ? 'Falta responder o que está acima'
        : i.situacao === 'aprovar' ? (i.mudouDesdeAprovacao ? `Mudou depois da versão ${i.aprovacao!.numero}` : 'Pronta para a aprovação do RT')
          : `Versão ${i.aprovacao!.numero} aprovada`,
    },
    {
      id: 'preco', nome: 'Preço', visivel: !preparo && pode('rt', 'gestor', 'admin'), conteudo: () => <PassoPreco prato={prato} />,
      resumo: semPreco ? `${semPreco} ${semPreco === 1 ? 'ingrediente' : 'ingredientes'} sem preço`
        : c.total === null ? 'O custo sai com a receita completa'
        : `Custo ${brl(c.total)}, ${c.praticado !== null ? `vende a ${brl(c.praticado)}, CMV ${pct(c.cmvPraticado)}${c.acimaDaMeta ? ', acima da meta' : ''}` : `sugerido ${brl(c.sugerido)}`}`,
    },
    {
      id: 'etiqueta', nome: 'Etiqueta e impressão', visivel: !preparo, conteudo: () => <PassoEtiqueta prato={prato} reimprimir={extra} />,
      resumo: i.situacao === 'imprimir' ? 'Pronta para imprimir' : 'Sai depois da aprovação',
    },
  ]
  const comLateral = !preparo && !abertas.has('etiqueta')

  return (
    <div className="pagina pagina-prato">
      <a className="voltar" href={preparo ? '#/pratos/preparos' : '#/pratos'}>{preparo ? 'Preparações próprias' : 'Fichas técnicas'}</a>
      <div className="titulo-prato">
        {podeEditar ? (
          <input className="nome-prato" value={prato.nome} aria-label="Nome do prato" onChange={(ev) => muda((p) => ({ ...p, nome: ev.target.value }))} onBlur={(ev) => !ev.target.value.trim() && muda((p) => ({ ...p, nome: 'Sem nome' }))} />
        ) : <h1 className="nome-prato">{prato.nome}</h1>}
        {!preparo && <span className={`chip ${i.situacao}`}>{{ completar: 'Incompleta', aprovar: 'Esperando aprovação', imprimir: `Versão ${i.aprovacao?.numero} aprovada` }[i.situacao]}</span>}
      </div>

      <div className={`ficha${comLateral ? '' : ' sem-lateral'}`}>
        <GuiaFicha key={prato.id} prato={prato} abrir={abrir} />
        {comLateral && <Lateral prato={prato} />}
        <div className="secoes-ficha">
          {secoes.filter((s) => s.visivel).map((s) => {
            const aberta = abertas.has(s.id)
            return (
              <section key={s.id} id={`secao-${s.id}`} className={`secao-ficha${aberta ? ' aberta' : ''}`}>
                <h2>
                  <button className="secao-cabeca" aria-expanded={aberta} aria-controls={`corpo-${s.id}`} onClick={() => alternar(s.id)}>
                    <span className="secao-nome">{s.nome}</span>
                    <span className="secao-resumo">{s.resumo}</span>
                    <Icone nome="seta" className="secao-seta" />
                  </button>
                </h2>
                {aberta && <div className="secao-corpo" id={`corpo-${s.id}`}>{s.conteudo()}</div>}
              </section>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/** Prévia ao vivo: a etiqueta muda enquanto a ficha é editada. */
function Lateral({ prato }: { prato: Prato }) {
  const { info, e, pode } = useApp()
  const i = info(prato.id)!
  const modelo = e.modelos[0] ?? MODELOS_PADRAO[0]!
  const d = useMemo(() => {
    const dados = dadosDoRotulo(i.analise, prato.declaracoes.map((x) => x.texto))
    return dados && montarEtiqueta(dados, { nome: prato.nome, pesoLiquido: '', ingredientes: i.analise.ingredientes, lote: '', fabricacao: '', validade: '', copias: 1 }, modelo)
  }, [i, prato, modelo])
  const c = i.analise.custo
  return (
    <aside className={`lateral${d ? '' : ' vazia'}`} aria-label="Prévia">
      <h2>Etiqueta, ao vivo</h2>
      <div className="rolo">
        {d ? <div className="etiqueta-no-rolo"><DesenhoSvg d={d} titulo={`Prévia da etiqueta de ${prato.nome}`} /></div>
          : <div className="etiqueta-vazia" style={{ width: `${modelo.larguraMm}mm`, height: `${modelo.alturaMm}mm` }}><p>A tabela aparece aqui quando as perguntas forem respondidas.</p></div>}
      </div>
      <p className="legenda">{modelo.nome}, em tamanho real{d && !d.cabe ? '. Não cabe nesta etiqueta' : ''}</p>
      {pode('rt', 'gestor', 'admin') && (
        <dl className="resumo-custo">
          <div><dt>Custo da embalagem</dt><dd>{brl(c.total)}</dd></div>
          <div><dt>Preço com CMV de {Math.round(c.cmvAlvo * 100)}%</dt><dd>{brl(c.sugerido)}</dd></div>
        </dl>
      )}
    </aside>
  )
}
