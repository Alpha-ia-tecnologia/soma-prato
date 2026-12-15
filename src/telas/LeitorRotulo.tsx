import { useState } from 'react'
import { numero } from '../../shared/arredondar.ts'
import type { ValorProposto } from '../../shared/fornecedor.ts'
import { ALERGENICOS, nomeNutriente, type AlergenicoId } from '../../shared/norma.ts'
import type { ChaveComposicao, Ingrediente } from '../../shared/tipos.ts'
import { api, enviarArquivo, reduzirImagem, tipoDoArquivo } from '../api.ts'
import { useApp } from '../estado.tsx'
import { confirmarRegistro } from './prato/aplicar.ts'

type RotuloLido = {
  produto: string | null; marca: string | null; porcaoQtd: number | null; porcaoUnidade: 'g' | 'ml' | null
  alergenicos: { id: AlergenicoId; tipo: 'contem' | 'derivado' | 'pode_conter' }[]
  gluten: 'contem' | 'nao_contem' | null; lactose: 'contem' | 'zero' | 'baixo' | null; ingredientes: string | null; confianca: number; avisos: string[]
}
type Resposta = { registroId: string; leitura: RotuloLido; valores: ValorProposto[] }

const unidade = (k: ChaveComposicao): string => (k === 'energia' ? 'kcal' : k === 'sodio' ? 'mg' : 'g')
const nomeAlerg = (id: AlergenicoId): string => ALERGENICOS.find((a) => a.id === id)?.nome ?? id

/** RF-12: lê a tabela do rótulo de um fornecedor. A conta para 100 g é feita pelo app, não pela IA (RF-83). */
export function LeitorRotulo({ ing, mudar }: { ing: Ingrediente; mudar: (f: (x: Ingrediente) => void) => void }) {
  const { e, avisar } = useApp()
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [r, setR] = useState<Resposta | null>(null)
  const [marcados, setMarcados] = useState<Set<ChaveComposicao>>(new Set())
  const [usarAlerg, setUsarAlerg] = useState(true)

  const ler = async (lista: File[]): Promise<void> => {
    if (!lista.length) return
    try {
      setOcupado('Enviando.')
      const ids: string[] = []
      for (const f of lista.slice(0, 4)) {
        const t = tipoDoArquivo(f)
        if (!t.startsWith('image/') && t !== 'application/pdf') throw new Error(`"${f.name}" não é foto nem PDF.`)
        ids.push((await enviarArquivo(t === 'application/pdf' ? f : await reduzirImagem(f))).id)
      }
      setOcupado('Lendo o rótulo. Pode levar até um minuto.')
      const res = await api<Resposta>('POST', '/api/ia/rotulo', { ingredienteId: ing.id, arquivoIds: ids })
      setR(res)
      setMarcados(new Set(res.valores.filter((v) => ing.composicao[v.chave].v !== v.valor100).map((v) => v.chave)))
      setUsarAlerg(res.leitura.alergenicos.length > 0 || res.leitura.gluten !== null)
    } catch (err) {
      avisar((err as Error).message, 'erro')
    } finally {
      setOcupado(null)
    }
  }

  const aplicar = (): void => {
    if (!r) return
    const l = r.leitura
    const fonte = (v: ValorProposto): string => `Rótulo${l.marca ? ` ${l.marca}` : ''}, ${v.origem}`
    const usados = r.valores.filter((v) => marcados.has(v.chave))
    mudar((x) => {
      for (const v of usados) x.composicao[v.chave] = { v: v.valor100, fonte: fonte(v), estimado: false }
      if (usados.length) {
        // Rótulo brasileiro já traz o carboidrato sem a fibra.
        x.carboidratoIncluiFibra = false
        if (l.porcaoUnidade) x.base = l.porcaoUnidade === 'ml' ? '100ml' : '100g'
      }
      if (usarAlerg) {
        x.alergenicos = l.alergenicos.filter((a) => a.tipo !== 'pode_conter').map((a) => ({ id: a.id, derivado: a.tipo === 'derivado' }))
        x.gluten = l.gluten === 'contem' || l.alergenicos.some((a) => a.tipo !== 'pode_conter' && ALERGENICOS.find((y) => y.id === a.id)?.gluten)
        // A RT ainda confere: a leitura entra como proposta, não como conferência.
        x.conferido = false
      }
    })
    void confirmarRegistro(r.registroId, 'confirmado', { valores: usados.map((v) => ({ chave: v.chave, valor100: v.valor100 })), alergenicos: usarAlerg })
    avisar(`${usados.length} ${usados.length === 1 ? 'valor trocado' : 'valores trocados'}${usarAlerg ? ', alergênicos atualizados. Confira e marque "Conferi".' : '.'}`)
    setR(null)
  }

  if (!e.recursos.ia) return null

  if (!r) return (
    <section className="bloco">
      <h2>Rótulo do fornecedor</h2>
      <p className="explica">Fotografe a tabela nutricional e a frase de alérgicos da embalagem. O app transcreve, passa para {ing.base === '100ml' ? '100 ml' : '100 g'} e mostra lado a lado antes de trocar qualquer valor.</p>
      {ocupado ? <p className="entrada-status" role="status"><span className="girando" aria-hidden="true" />{ocupado}</p> : (
        <label className="botao">
          Fotografar ou enviar o rótulo
          <input type="file" className="sr" multiple accept="image/*,application/pdf" onChange={(ev) => { void ler([...(ev.target.files ?? [])]); ev.target.value = '' }} />
        </label>
      )}
    </section>
  )

  const l = r.leitura
  const podeConter = l.alergenicos.filter((a) => a.tipo === 'pode_conter')
  return (
    <section className="bloco leitura-rotulo">
      <div className="cabecalho-bloco">
        <h2>Confira o rótulo lido</h2>
        <span className="legenda">{[l.produto, l.marca].filter(Boolean).join(', ')}{l.porcaoQtd ? `. Porção de ${numero(l.porcaoQtd)} ${l.porcaoUnidade ?? 'g'}` : ''}</span>
      </div>
      {l.confianca < 0.7 && <p className="dica">A foto estava difícil de ler. Confira cada número com a embalagem.</p>}
      {l.avisos.length > 0 && <ul className="avisos">{l.avisos.map((a) => <li key={a}>{a}</li>)}</ul>}
      {!r.valores.length ? <p className="vazio-curto">Nenhum valor da tabela foi lido. Tente uma foto mais de perto, sem reflexo.</p> : (
        <table className="tabela-composicao">
          <thead><tr><th scope="col">Usar</th><th scope="col">Nutriente</th><th scope="col">Agora</th><th scope="col">Do rótulo, em {l.porcaoUnidade === 'ml' ? '100 ml' : '100 g'}</th></tr></thead>
          <tbody>
            {r.valores.map((v) => {
              const agora = ing.composicao[v.chave].v
              return (
                <tr key={v.chave} className={agora !== null && agora !== v.valor100 ? 'diferente' : ''}>
                  <td><input type="checkbox" checked={marcados.has(v.chave)} aria-label={`Usar ${nomeNutriente(v.chave)} do rótulo`} onChange={(ev) => setMarcados((s) => { const n = new Set(s); if (ev.target.checked) n.add(v.chave); else n.delete(v.chave); return n })} /></td>
                  <th scope="row">{nomeNutriente(v.chave)}</th>
                  <td>{agora === null ? '—' : `${numero(agora, 2)} ${unidade(v.chave)}`}</td>
                  <td><span className="valor-lido">{numero(v.valor100, 2)} {unidade(v.chave)}</span> <span className="ajuda">{v.origem}</span></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {(l.alergenicos.length > 0 || l.gluten) && (
        <div className="lido-prato">
          <p>
            {l.alergenicos.filter((a) => a.tipo !== 'pode_conter').length > 0 && <>Contém: {l.alergenicos.filter((a) => a.tipo !== 'pode_conter').map((a) => `${nomeAlerg(a.id)}${a.tipo === 'derivado' ? ' (derivado)' : ''}`).join(', ')}. </>}
            {l.gluten && <>{l.gluten === 'contem' ? 'Contém glúten.' : 'Não contém glúten.'} </>}
            {l.lactose && <>{l.lactose === 'contem' ? 'Contém lactose.' : l.lactose === 'zero' ? 'Zero lactose.' : 'Baixo teor de lactose.'}</>}
          </p>
          {podeConter.length > 0 && <p className="ajuda">O rótulo diz "pode conter" {podeConter.map((a) => nomeAlerg(a.id)).join(', ')}. Isso é contaminação cruzada do fornecedor: decida no prato se a advertência vai para a etiqueta.</p>}
          <label className="marcar"><input type="checkbox" checked={usarAlerg} onChange={(ev) => setUsarAlerg(ev.target.checked)} /> Trocar os alergênicos e o glúten deste ingrediente pelos do rótulo</label>
        </div>
      )}
      {l.ingredientes && <details><summary>Ingredientes do rótulo</summary><p>{l.ingredientes}</p></details>}
      <div className="botoes rodape-leitura">
        <button className="primario" disabled={!marcados.size && !usarAlerg} onClick={aplicar}>Usar estes valores</button>
        <button className="discreto" onClick={() => { void confirmarRegistro(r.registroId, 'descartado', null); setR(null) }}>Descartar a leitura</button>
      </div>
    </section>
  )
}
