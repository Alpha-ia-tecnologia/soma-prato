import { useCallback, useEffect, useState } from 'react'
import { NOME_SITUACAO, type EstadoImpressora, type Impressora } from '../../shared/impressora.ts'
import { api } from '../api.ts'
import { useApp } from '../estado.tsx'
import { dataHora } from '../ui.tsx'

export type SituacaoTrabalho = 'na_fila' | 'pausado' | 'enviando' | 'enviado' | 'impresso' | 'falhou' | 'cancelado'
export type Trabalho = {
  id: string; criado: string; usuario: string; impressoraId: string; impressaoId: string | null; tipo: 'etiqueta' | 'teste' | 'calibrar'
  descricao: string; copias: number; situacao: SituacaoTrabalho; erro: string | null; atualizado: string
}
export const NOME_TRABALHO: Record<SituacaoTrabalho, string> = {
  na_fila: 'Na fila', pausado: 'Pausado', enviando: 'Enviando', enviado: 'Enviado', impresso: 'Impresso', falhou: 'Falhou', cancelado: 'Cancelado',
}

/** Fila e estado ao vivo das impressoras, relidos a cada `ms` (RF-60). */
export function useFila(ms: number, ativo = true) {
  const { e, definir } = useApp()
  const [trabalhos, setTrabalhos] = useState<Trabalho[]>([])
  const [carregou, setCarregou] = useState(false)
  const ler = useCallback(async () => {
    const r = await api<{ trabalhos: Trabalho[]; estado: Record<string, EstadoImpressora> }>('GET', '/api/trabalhos').catch(() => null)
    if (!r) return
    setTrabalhos(r.trabalhos)
    setCarregou(true)
    definir((s) => ({ ...s, estadoImpressoras: r.estado }))
  }, [definir])
  useEffect(() => {
    if (!ativo || !e.impressoras.length) return
    void ler()
    const t = setInterval(() => { if (document.visibilityState === 'visible') void ler() }, ms)
    return () => clearInterval(t)
  }, [ativo, ms, ler, e.impressoras.length])
  return { trabalhos, carregou, ler }
}

/** Situação em que dá para mandar etiqueta: pronta (rede) ou recebendo pela fila do sistema. */
export const aceita = (s: EstadoImpressora | undefined): boolean => s?.situacao === 'pronta' || s?.situacao === 'enviado'

export function SeloImpressora({ estado }: { estado: EstadoImpressora | undefined }) {
  const s = estado?.situacao ?? 'desconectada'
  return <span className={`selo-impressora ${aceita(estado) ? 'ok' : s === 'desconectada' ? 'fora' : 'problema'}`}>{NOME_SITUACAO[s]}</span>
}

export function TelaImpressao() {
  const { e, pode, avisar } = useApp()
  const { trabalhos, carregou, ler } = useFila(3000)
  const admin = pode('admin', 'rt')
  const minhas = e.impressoras.filter((i) => i.ativa && (!i.unidadeId || !e.usuario.unidades.length || e.usuario.unidades.includes(i.unidadeId) || pode('admin')))

  const agir = async (t: Trabalho, acao: 'pausar' | 'retomar' | 'cancelar' | 'reimprimir'): Promise<void> => {
    try {
      await api('PATCH', `/api/trabalhos/${t.id}`, { acao })
      if (acao === 'reimprimir') avisar('Voltou para a fila.')
      await ler()
    } catch (err) {
      avisar((err as Error).message, 'erro')
    }
  }
  const comando = async (imp: Impressora, qual: 'teste' | 'calibrar'): Promise<void> => {
    try {
      await api('POST', `/api/impressoras/${imp.id}/${qual}`)
      avisar(qual === 'teste' ? 'Etiqueta de teste na fila.' : 'Calibração enviada. A impressora vai puxar algumas etiquetas em branco.')
      await ler()
    } catch (err) {
      avisar((err as Error).message, 'erro')
    }
  }

  if (!e.impressoras.length) return (
    <div className="pagina">
      <a className="voltar so-celular" href="#/mais">Mais</a>
      <h1>Fila de impressão</h1>
      <div className="vazio">
        <p>Nenhuma impressora cadastrada. Enquanto isso, as etiquetas saem em PDF ou ZPL pela seção Etiqueta e impressão de cada ficha.</p>
        {pode('admin') && <a className="botao primario" href="#/ajustes/impressoras">Cadastrar impressora</a>}
      </div>
    </div>
  )

  return (
    <div className="pagina">
      <a className="voltar so-celular" href="#/mais">Mais</a>
      <div className="cabecalho"><h1>Fila de impressão</h1></div>
      <ul className="lista-impressoras">
        {minhas.map((imp) => {
          const est = e.estadoImpressoras[imp.id]
          const fila = trabalhos.filter((t) => t.impressoraId === imp.id && ['na_fila', 'pausado', 'enviando'].includes(t.situacao))
          return (
            <li key={imp.id} className="impressora">
              <div className="impressora-topo">
                <div>
                  <h2>{imp.nome}</h2>
                  <p className="legenda">{[imp.marca, imp.modelo].filter(Boolean).join(' ')}{imp.unidadeId ? `, ${e.unidades.find((u) => u.id === imp.unidadeId)?.nome ?? ''}` : ''}. Rolo de {imp.larguraMm} × {imp.alturaMm} mm, {imp.dpi} dpi.</p>
                </div>
                <SeloImpressora estado={est} />
              </div>
              {est?.detalhe && <p className={aceita(est) ? 'ajuda' : 'alerta-texto'}>{est.detalhe}</p>}
              {est?.estado && est.situacao === 'pronta' && est.estado.restantes > 0 && <p className="ajuda">Imprimindo: faltam {est.estado.restantes} etiquetas do lote atual.</p>}
              <p className="ajuda">{fila.length ? `${fila.length} ${fila.length === 1 ? 'trabalho' : 'trabalhos'} na fila.` : 'Fila vazia.'}{est?.em ? ` Estado de ${dataHora(est.em)}.` : ''}</p>
              {admin && (
                <div className="botoes">
                  <button className="pequeno" onClick={() => void comando(imp, 'teste')}>Etiqueta de teste</button>
                  {imp.conexao === 'rede' && <button className="pequeno" onClick={() => void comando(imp, 'calibrar')}>Calibrar o sensor</button>}
                  {pode('admin') && <a className="botao pequeno discreto" href="#/ajustes/impressoras">Ajustar</a>}
                </div>
              )}
            </li>
          )
        })}
      </ul>

      <h2 className="titulo-secao">Trabalhos</h2>
      {!carregou ? <p>Carregando…</p> : !trabalhos.length ? <p className="vazio-curto">Nenhuma etiqueta foi para a fila ainda.</p> : (
        <div className="tabela-historico rolagem">
          <table className="tabela-trabalhos">
            <thead><tr><th scope="col">Quando</th><th scope="col">O quê</th><th scope="col">Impressora</th><th scope="col">Quem</th><th scope="col">Situação</th><th /></tr></thead>
            <tbody>
              {trabalhos.map((t) => (
                <tr key={t.id}>
                  <td>{dataHora(t.criado)}</td>
                  <td>{t.descricao}</td>
                  <td>{e.impressoras.find((i) => i.id === t.impressoraId)?.nome ?? 'Removida'}</td>
                  <td>{t.usuario}</td>
                  <td><span className={`situacao-trabalho ${t.situacao}`}>{NOME_TRABALHO[t.situacao]}</span>{t.erro && <span className="ajuda erro-trabalho">{t.erro}</span>}</td>
                  <td className="acoes-trabalho">
                    {t.situacao === 'na_fila' && <button className="pequeno" onClick={() => void agir(t, 'pausar')}>Pausar</button>}
                    {t.situacao === 'pausado' && <button className="pequeno" onClick={() => void agir(t, 'retomar')}>Retomar</button>}
                    {['na_fila', 'pausado'].includes(t.situacao) && <button className="pequeno discreto" onClick={() => void agir(t, 'cancelar')}>Cancelar</button>}
                    {['falhou', 'cancelado', 'impresso', 'enviado'].includes(t.situacao) && t.tipo !== 'calibrar' && <button className="pequeno" onClick={() => void agir(t, 'reimprimir')}>Reimprimir</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
