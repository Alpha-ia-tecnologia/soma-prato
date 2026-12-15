import { useMemo } from 'react'
import { MODELOS_PADRAO, montarEtiqueta, dadosDoRotulo } from '../../shared/rotulo/etiqueta.ts'
import type { Prato } from '../../shared/tipos.ts'
import { useApp } from '../estado.tsx'
import { brl, DesenhoSvg } from '../ui.tsx'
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

export function TelaPrato({ id, passo, extra }: { id: string; passo: string; extra?: string }) {
  const { info, pode } = useApp()
  const { prato, muda, podeEditar } = usePrato(id)
  const i = prato ? info(id) : null
  if (!prato || !i) return <div className="pagina"><p>Prato não encontrado. <a href="#/pratos">Voltar aos pratos</a></p></div>

  const perguntas = contarPerguntas(i)
  const preparo = prato.tipo === 'preparo'
  const passos: { id: string; nome: string; nota?: string; ok?: boolean; visivel: boolean }[] = [
    { id: '', nome: 'Ingredientes', nota: perguntas ? `${perguntas} ${perguntas === 1 ? 'pergunta' : 'perguntas'}` : undefined, visivel: true },
    { id: 'tabela', nome: 'Tabela', nota: i.situacao === 'aprovar' && !perguntas ? 'aprovar' : undefined, visivel: !preparo },
    { id: 'preco', nome: 'Preço', nota: i.analise.custo.acimaDaMeta ? 'acima da meta' : undefined, visivel: !preparo && pode('rt', 'gestor', 'admin') },
    { id: 'etiqueta', nome: 'Etiqueta', nota: i.situacao === 'imprimir' ? 'pronta' : undefined, ok: true, visivel: !preparo },
  ]
  const visiveis = passos.filter((p) => p.visivel)
  const atual = visiveis.find((p) => p.id === passo) ?? visiveis[0]!
  const situacaoTexto = { completar: 'Incompleto', aprovar: 'Esperando aprovação', imprimir: `Versão ${i.aprovacao?.numero} aprovada` }[i.situacao]

  return (
    <div className="pagina pagina-prato">
      <a className="voltar" href={preparo ? '#/pratos/preparos' : '#/pratos'}>{preparo ? 'Preparações próprias' : 'Fichas técnicas'}</a>
      <div className="titulo-prato">
        {podeEditar ? (
          <input className="nome-prato" value={prato.nome} aria-label="Nome do prato" onChange={(ev) => muda((p) => ({ ...p, nome: ev.target.value }))} onBlur={(ev) => !ev.target.value.trim() && muda((p) => ({ ...p, nome: 'Sem nome' }))} />
        ) : <h1 className="nome-prato">{prato.nome}</h1>}
        {!preparo && <span className={`chip ${i.situacao}`}>{situacaoTexto}</span>}
      </div>

      {visiveis.length > 1 && (
        <nav className="passos" aria-label="Passos">
          {visiveis.map((p, n) => (
            <a key={p.id} href={`#/prato/${id}${p.id ? `/${p.id}` : ''}`} aria-current={p.id === atual.id ? 'step' : undefined}>
              <span className="num">{n + 1}</span>
              <span>{p.nome}</span>
              {p.nota && <span className={`nota${p.ok ? ' ok' : ''}`}>{p.nota}</span>}
            </a>
          ))}
        </nav>
      )}

      <div className="duas-colunas">
        <div className="principal">
          {atual.id === '' && <PassoIngredientes prato={prato} />}
          {atual.id === 'tabela' && <PassoTabela prato={prato} />}
          {atual.id === 'preco' && <PassoPreco prato={prato} />}
          {atual.id === 'etiqueta' && <PassoEtiqueta prato={prato} reimprimir={extra} />}
        </div>
        {atual.id !== 'etiqueta' && !preparo && <Lateral prato={prato} />}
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
    <aside className="lateral" aria-label="Prévia">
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
