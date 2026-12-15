import { useEffect, useState } from 'react'
import { api } from '../api.ts'
import { useApp } from '../estado.tsx'
import { brl, dataHora, Dialogo, Segmentos } from '../ui.tsx'

type Impressao = {
  id: string; pratoId: string; prato: string; versao: number; assinatura: string; em: string; usuario: string; situacao: 'gerada' | 'impressa' | 'falhou' | 'cancelada'
  campos: { lote: string; copias: number; validade: string }; modelo: { nome: string }; formato: 'pdf' | 'zpl' | 'fila'; editados: string[]; unidadeId: string | null
  custo: number | null; preco: number | null
}
type Versao = { id: string; prato_id: string; numero: number; aprovado_por: string; aprovado_em: string }
type Alteracao = { id: number; em: string; usuario: string; acao: string; alvo: string; detalhe: string }
type RegistroIa = { id: string; em: string; usuario: string; tipo: 'receita' | 'rotulo' | 'conversa'; alvo: string; situacao: 'proposto' | 'confirmado' | 'descartado' | 'erro'; confirmado_por: string | null; confirmado_em: string | null }
type Historico = { impressoes: Impressao[]; versoes: Versao[]; alteracoes: Alteracao[]; ia: RegistroIa[] }
const TIPO_IA = { receita: 'Receita lida', rotulo: 'Rótulo lido', conversa: 'Conversa' }
const SITUACAO_IA = { proposto: 'Sem decisão', confirmado: 'Confirmada', descartado: 'Descartada', erro: 'Deu erro' }
const FORMATO = { pdf: 'PDF', zpl: 'ZPL', fila: 'Impressora' }

const SITUACAO = { gerada: 'Sem confirmação', impressa: 'Impressa', falhou: 'Falhou', cancelada: 'Cancelada' }
const CAMPOS: Record<string, string> = { nome: 'nome', pesoLiquido: 'peso', ingredientes: 'ingredientes', lote: 'lote', fabricacao: 'fabricação', validade: 'validade' }

export function TelaHistorico() {
  const { e, ctx, info, pode } = useApp()
  const [h, setH] = useState<Historico | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [aba, setAba] = useState<'impressoes' | 'aprovacoes' | 'alteracoes' | 'ia'>('impressoes')
  const [vendo, setVendo] = useState<string | null>(null)
  const [prato, setPrato] = useState('')
  // A lista cresce todo dia: mostra 50 por vez.
  const [limite, setLimite] = useState(50)
  useEffect(() => {
    setH(null)
    api<Historico>('GET', `/api/historico${prato ? `?prato=${prato}` : ''}`).then(setH, (x: Error) => setErro(x.message))
  }, [prato])
  useEffect(() => { setLimite(50) }, [prato, aba])
  const gestao = pode('admin', 'rt', 'gestor')
  const nomePrato = (id: string): string => ctx.pratos.get(id)?.nome ?? 'Prato apagado'
  const unidade = (id: string | null): string => e.unidades.find((u) => u.id === id)?.nome ?? ''
  const pratos = [...ctx.pratos.values()].filter((p) => p.tipo === 'prato').sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))

  return (
    <div className="pagina">
      <a className="voltar so-celular" href="#/mais">Mais</a>
      <div className="cabecalho"><h1>Histórico</h1></div>
      <div className="barra">
        {gestao && <Segmentos rotulo="O que ver" valor={aba} opcoes={[['impressoes', 'Impressões'], ['aprovacoes', 'Aprovações'], ['alteracoes', 'Alterações'], ['ia', 'Leituras da IA']]} mudar={setAba} />}
        <select value={prato} onChange={(ev) => setPrato(ev.target.value)} aria-label="Filtrar por prato">
          <option value="">Todos os pratos</option>
          {pratos.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
        </select>
      </div>
      {erro && <p className="alerta-texto">{erro}</p>}
      {!h && !erro && <p>Carregando…</p>}
      {h && aba === 'impressoes' && (!h.impressoes.length ? <p className="vazio">Nenhuma impressão ainda.</p> : (
        <div className="rolagem">
          <table className="tabela-historico pilha-celular">
            <thead><tr><th scope="col">Quando</th><th scope="col">Prato</th><th scope="col">Etiqueta</th><th scope="col">Qtd.</th><th scope="col">Lote</th><th scope="col">Quem</th><th scope="col">Situação</th>{gestao && <th scope="col">Custo e preço</th>}<th /></tr></thead>
            <tbody>
              {h.impressoes.slice(0, limite).map((r) => {
                const atual = info(r.pratoId)
                const velha = atual && atual.assinatura !== r.assinatura
                return (
                  <tr key={r.id} className={r.situacao === 'falhou' ? 'falhou' : ''}>
                    <td data-rotulo="Quando">{dataHora(r.em)}</td>
                    <td className="principal">
                      {r.prato} <span className="ajuda">versão {r.versao}</span>
                      {velha && <span className="selo-velha">desatualizada</span>}
                      {r.editados.length > 0 && <span className="ajuda"> editou {r.editados.map((k) => CAMPOS[k] ?? k).join(', ')}</span>}
                    </td>
                    <td data-rotulo="Etiqueta">{r.modelo.nome} <span className="ajuda">{FORMATO[r.formato]}</span></td>
                    <td data-rotulo="Quantidade">{r.campos.copias}</td>
                    <td data-rotulo="Lote">{r.campos.lote || '—'}</td>
                    <td data-rotulo="Quem">{r.usuario}{r.unidadeId && e.unidades.length > 1 ? <span className="ajuda"> {unidade(r.unidadeId)}</span> : null}</td>
                    <td data-rotulo="Situação">{SITUACAO[r.situacao]}</td>
                    {gestao && <td data-rotulo="Custo e preço">{brl(r.custo)} / {brl(r.preco)}</td>}
                    <td className="acao">{atual && <a className="botao pequeno" href={`#/prato/${r.pratoId}/etiqueta/${r.id}`}>Reimprimir</a>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ))}
      {h && aba === 'aprovacoes' && (!h.versoes.length ? <p className="vazio">Nenhuma aprovação ainda.</p> : (
        <table className="tabela-historico pilha-celular">
          <thead><tr><th scope="col">Quando</th><th scope="col">Prato</th><th scope="col">Versão</th><th scope="col">Aprovada por</th></tr></thead>
          <tbody>{h.versoes.slice(0, limite).map((v) => <tr key={v.id}><td data-rotulo="Quando">{dataHora(v.aprovado_em)}</td><td className="principal"><a href={`#/prato/${v.prato_id}/tabela`}>{nomePrato(v.prato_id)}</a></td><td data-rotulo="Versão">{v.numero}</td><td data-rotulo="Aprovada por">{v.aprovado_por}</td></tr>)}</tbody>
        </table>
      ))}
      {h && aba === 'alteracoes' && (!h.alteracoes.length ? <p className="vazio">Nenhuma alteração registrada.</p> : (
        <table className="tabela-historico pilha-celular">
          <thead><tr><th scope="col">Quando</th><th scope="col">Quem</th><th scope="col">O quê</th></tr></thead>
          <tbody>{h.alteracoes.slice(0, limite).map((x) => <tr key={x.id}><td data-rotulo="Quando">{dataHora(x.em)}</td><td data-rotulo="Quem">{x.usuario}</td><td className="principal">{x.acao}{descrever(x.detalhe)}</td></tr>)}</tbody>
        </table>
      ))}
      {h && aba === 'ia' && (!h.ia.length ? <p className="vazio">Nenhuma leitura por IA ainda.</p> : (
        <div className="rolagem">
          <table className="tabela-historico pilha-celular">
            <thead><tr><th scope="col">Quando</th><th scope="col">O quê</th><th scope="col">Sobre</th><th scope="col">Pedido por</th><th scope="col">Situação</th><th /></tr></thead>
            <tbody>{h.ia.slice(0, limite).map((x) => (
              <tr key={x.id}>
                <td data-rotulo="Quando">{dataHora(x.em)}</td>
                <td data-rotulo="O quê">{TIPO_IA[x.tipo]}</td>
                <td className="principal">{x.tipo === 'rotulo' ? <a href={`#/ingrediente/${x.alvo}`}>{ctx.ingredientes.get(x.alvo)?.nome ?? 'Ingrediente apagado'}</a> : <a href={`#/prato/${x.alvo}`}>{nomePrato(x.alvo)}</a>}</td>
                <td data-rotulo="Pedido por">{x.usuario}</td>
                <td data-rotulo="Situação">{SITUACAO_IA[x.situacao]}{x.confirmado_por && <span className="ajuda"> por {x.confirmado_por}</span>}</td>
                <td className="acao"><button className="pequeno" onClick={() => setVendo(x.id)}>Ver</button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ))}
      {h && (() => {
        const total = { impressoes: h.impressoes.length, aprovacoes: h.versoes.length, alteracoes: h.alteracoes.length, ia: h.ia.length }[aba]
        return total > limite && (
          <p className="mais-linhas">Mostrando {limite} de {total}. <button onClick={() => setLimite(limite + 50)}>Mostrar mais {Math.min(50, total - limite)}</button></p>
        )
      })()}
      {vendo && <VerRegistro id={vendo} fechar={() => setVendo(null)} />}
    </div>
  )
}

const NOMES_CAMPOS_DOC: Record<string, string> = {
  itens: 'ingredientes', pesoFinal: 'rendimento', conteudo: 'embalagem', porcaoRef: 'porção', porcaoModo: 'porção', porcaoOutra: 'porção', medidaCaseira: 'medida caseira',
  semContaminacaoGluten: 'glúten', declaracoes: 'declarações', ajustes: 'ajustes', preco: 'preço', composicao: 'composição', precos: 'preços', alergenicos: 'alergênicos',
  conferido: 'conferência', origens: 'origem', nome: 'nome', estado: 'estado', preparos: 'rendimento', fatorCorrecao: 'fator de correção', arquivado: 'arquivamento',
}
function descrever(detalhe: string): string {
  try {
    const d = JSON.parse(detalhe) as { nome?: string; campos?: string[] }
    const campos = d.campos ? [...new Set(d.campos.map((c) => NOMES_CAMPOS_DOC[c] ?? c))] : []
    return `${d.nome ? `: ${d.nome}` : ''}${campos.length && campos.length < 8 ? ` (${campos.join(', ')})` : ''}`
  } catch {
    return ''
  }
}

type RegistroCompleto = RegistroIa & { arquivos: string[]; pedido: unknown; resposta: unknown; aplicado: unknown }

/** RF-84: o que foi enviado à IA, o que ela devolveu e o que a pessoa aplicou. */
function VerRegistro({ id, fechar }: { id: string; fechar: () => void }) {
  const [r, setR] = useState<RegistroCompleto | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  useEffect(() => { api<RegistroCompleto>('GET', `/api/ia/registros/${id}`).then(setR, (x: Error) => setErro(x.message)) }, [id])
  return (
    <Dialogo titulo={r ? `${TIPO_IA[r.tipo]} em ${dataHora(r.em)}` : 'Leitura da IA'} fechar={fechar} acoes={<button onClick={fechar}>Fechar</button>}>
      {erro && <p className="alerta-texto">{erro}</p>}
      {!r && !erro && <p>Carregando…</p>}
      {r && (
        <div className="registro-ia">
          <p>{SITUACAO_IA[r.situacao]}{r.confirmado_por ? ` por ${r.confirmado_por} em ${dataHora(r.confirmado_em!)}` : ''}. Pedido por {r.usuario}.</p>
          {r.arquivos.length > 0 && <p>Arquivos: {r.arquivos.map((a, n) => <span key={a}>{n > 0 && ', '}<a href={`/api/arquivos/${a}`} target="_blank" rel="noreferrer">arquivo {n + 1}</a></span>)}</p>}
          <details><summary>O que foi enviado</summary><pre>{JSON.stringify(r.pedido, null, 2)}</pre></details>
          <details open><summary>O que a IA respondeu</summary><pre>{JSON.stringify(r.resposta, null, 2)}</pre></details>
          {r.aplicado !== null && <details><summary>O que foi aplicado</summary><pre>{JSON.stringify(r.aplicado, null, 2)}</pre></details>}
        </div>
      )}
    </Dialogo>
  )
}
