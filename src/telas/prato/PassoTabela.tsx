import { useEffect, useMemo, useState } from 'react'
import type { Analise } from '../../../shared/analise.ts'
import { numero } from '../../../shared/arredondar.ts'
import { NOME_LUPA } from '../../../shared/advertencias.ts'
import { NUTRIENTES, nomeNutriente, PORCOES, type Nutriente } from '../../../shared/norma.ts'
import { mover, type Desenho } from '../../../shared/rotulo/desenho.ts'
import { lupaQueCabe } from '../../../shared/rotulo/lupa.ts'
import { paraPdf } from '../../../shared/rotulo/pdf.ts'
import { paraSvg } from '../../../shared/rotulo/svg.ts'
import { tabelaVertical } from '../../../shared/rotulo/tabela.ts'
import { CHAVES_COMPOSICAO, EDITA_FICHA, type Prato } from '../../../shared/tipos.ts'
import { api, baixar, nomeArquivo } from '../../api.ts'
import { useApp } from '../../estado.tsx'
import { baixarRelatorio } from '../../exportar.tsx'
import { Campo, data, DesenhoSvg, Dialogo, Numero, rasterizar, Segmentos } from '../../ui.tsx'
import { fmt } from './Perguntas.tsx'

const grupos = [...new Set(PORCOES.map((p) => p.grupo))]

export function PassoTabela({ prato }: { prato: Prato }) {
  const { info, salvarPrato, pode } = useApp()
  const i = info(prato.id)!
  const a = i.analise
  const editar = pode(...EDITA_FICHA)
  const muda = (f: (p: Prato) => void): void => {
    const novo = structuredClone(prato)
    f(novo)
    salvarPrato(novo)
  }
  const ref = PORCOES.find((p) => p.id === prato.porcaoRef)

  return (
    <div className="passo">
      <section className="bloco">
        <h3 className="titulo-bloco">Porção</h3>
        <div className="campos-linha">
          <Campo rotulo="Tipo de alimento (Anexo V da IN 75)" ajuda={ref ? `Porção de referência: ${numero(ref.qtd)} ${ref.un} (${ref.medida}).` : undefined}>
            {(id) => (
              <select id={id} value={prato.porcaoRef} disabled={!editar} onChange={(ev) => muda((p) => { p.porcaoRef = ev.target.value })}>
                {grupos.map((g) => <optgroup key={g} label={g}>{PORCOES.filter((p) => p.grupo === g).map((p) => <option key={p.id} value={p.id}>{p.nome} ({numero(p.qtd)} {p.un})</option>)}</optgroup>)}
              </select>
            )}
          </Campo>
          <Campo rotulo="Porção declarada">
            {() => (
              <span className="em-linha">
                <Segmentos rotulo="Porção declarada" valor={prato.porcaoModo} opcoes={[['norma', 'Pela norma'], ['embalagem', 'A embalagem toda'], ['outra', 'Outra']]} mudar={(v) => editar && muda((p) => { p.porcaoModo = v })} />
                {prato.porcaoModo === 'outra' && <Numero valor={prato.porcaoOutra} mudar={(v) => editar && muda((p) => { p.porcaoOutra = v || null })} sufixo={a.unidade} rotulo="Tamanho da porção" falta largura="6rem" />}
              </span>
            )}
          </Campo>
          {a.porcao && !a.porcao.individual && (
            <Campo rotulo="Medida caseira" ajuda={!prato.medidaCaseira && a.medidaCaseira ? `Vazio = "${a.medidaCaseira}".` : 'Como a pessoa mede a porção em casa.'}>
              {(id) => <input id={id} value={prato.medidaCaseira} disabled={!editar} placeholder={a.medidaCaseira || 'Ex.: 1 concha'} maxLength={80} onChange={(ev) => muda((p) => { p.medidaCaseira = ev.target.value })} />}
            </Campo>
          )}
        </div>
        {a.porcao && (
          <p className="explica">
            {a.porcao.individual
              ? `A embalagem de ${fmt(a.porcao.conteudo)} ${a.unidade} é a porção. Não se declara "porções por embalagem".`
              : `Embalagem de ${fmt(a.porcao.conteudo)} ${a.unidade}: ${a.porcao.porcoes} ${a.porcao.porcoes === '1' ? 'porção' : 'porções'} de ${fmt(a.porcao.qtd, 1)} ${a.unidade}.`}
          </p>
        )}
      </section>

      {a.tabela ? <SecaoTabela prato={prato} a={a} ajustar={pode('rt')} /> : (
        <section className="bloco">
          <h3 className="titulo-bloco">Tabela nutricional</h3>
          <p className="vazio-curto">A tabela aparece quando a receita estiver completa. <a href={`#/prato/${prato.id}`}>Responder o que falta</a></p>
        </section>
      )}

      <SecaoRotulo prato={prato} a={a} editar={editar} />
      <Memoria prato={prato} a={a} />
      <Aprovacao prato={prato} />
    </div>
  )
}

function SecaoTabela({ prato, a, ajustar }: { prato: Prato; a: Analise; ajustar: boolean }) {
  const [ajustando, setAjustando] = useState<Nutriente | null>(null)
  const t = a.tabela!
  const sem100 = Math.abs(t.porcao.qtd - 100) < 1e-9
  const exportar = async (tipo: 'svg' | 'pdf' | 'png'): Promise<void> => {
    const d = desenhoTabela(a)
    if (!d) return
    const nome = `tabela-${nomeArquivo(prato.nome)}`
    if (tipo === 'svg') baixar(`${nome}.svg`, paraSvg(d), 'image/svg+xml')
    else if (tipo === 'pdf') baixar(`${nome}.pdf`, paraPdf([d], `Tabela nutricional - ${prato.nome}`) as BlobPart, 'application/pdf')
    else {
      // 600 dpi: nítido para a arte da embalagem.
      const { png } = await rasterizar(d, 600)
      const a = document.createElement('a')
      a.href = png
      a.download = `${nome}.png`
      a.click()
    }
  }
  return (
    <section className="bloco">
      <div className="cabecalho-bloco">
        <h3 className="titulo-bloco">Tabela nutricional</h3>
        <span className="botoes">
          <button className="discreto" onClick={() => void exportar('svg')}>Baixar SVG</button>
          <button className="discreto" onClick={() => void exportar('png')}>Baixar PNG</button>
          <button className="discreto" onClick={() => void exportar('pdf')}>Baixar PDF</button>
        </span>
      </div>
      <table className="tabela-nutricional">
        <caption>Porção: {numero(t.porcao.qtd, 1)} {t.unidade} ({a.medidaCaseira || '?'}){t.porcao.porcoes ? `. Porções por embalagem: ${t.porcao.porcoes}` : ''}</caption>
        <thead>
          <tr><th scope="col">Nutriente</th>{!sem100 && <th scope="col">100 {t.unidade}</th>}<th scope="col">{numero(t.porcao.qtd, 1)} {t.unidade}</th><th scope="col">%VD*</th>{ajustar && <th scope="col"><span className="sr">Ajuste</span></th>}</tr>
        </thead>
        <tbody>
          {t.linhas.map((l) => {
            const n = NUTRIENTES.find((x) => x.chave === l.chave)!
            return (
              <tr key={l.chave} className={`nivel-${n.nivel}${l.ajustado ? ' ajustado' : ''}`}>
                <th scope="row">{n.nome} ({n.unidade})</th>
                {!sem100 && <td>{numero(l.por100)}</td>}
                <td>{numero(l.porPorcao)}</td>
                <td>{l.vd === null ? '' : numero(l.vd)}</td>
                {ajustar && <td><button className="discreto pequeno" onClick={() => setAjustando(l.chave)}>{l.ajustado ? 'Ajustado' : 'Ajustar'}</button></td>}
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="rodape-tabela">*Percentual de valores diários fornecidos pela porção.{sem100 ? ' Com porção de 100 g, a coluna de 100 g sai (P&R 99 da ANVISA).' : ''}</p>
      {ajustando && <DialogoAjuste prato={prato} a={a} chave={ajustando} fechar={() => setAjustando(null)} />}
    </section>
  )
}

/** A tabela sozinha, na formatação padrão se couber em 60 mm. */
export function desenhoTabela(a: Analise): Desenho | null {
  if (!a.tabela) return null
  const dt = { tabela: a.tabela, medidaCaseira: a.medidaCaseira }
  const b = tabelaVertical(dt, 57, false) ?? tabelaVertical(dt, 57, true) ?? tabelaVertical(dt, 80, false)
  return b && { w: b.w + 3, h: b.h + 3, prims: mover(b.prims, 1.5, 1.5) }
}

function DialogoAjuste({ prato, a, chave, fechar }: { prato: Prato; a: Analise; chave: Nutriente; fechar: () => void }) {
  const { salvarPrato } = useApp()
  const atual = prato.ajustes.find((x) => x.chave === chave)
  const total = a.receita.totais[chave]
  const calculado = total !== null && a.receita.pesoFinal ? (total / a.receita.pesoFinal) * 100 : null
  const [valor, setValor] = useState<number | null>(atual?.valor100 ?? null)
  const [just, setJust] = useState(atual?.justificativa ?? '')
  const unidade = chave === 'energia' ? 'kcal' : chave === 'sodio' ? 'mg' : 'g'
  const ok = valor !== null && just.trim().length >= 5 && calculado !== null
  const salvar = (ajustes: Prato['ajustes']): void => {
    salvarPrato({ ...structuredClone(prato), ajustes })
    fechar()
  }
  return (
    <Dialogo titulo={`Ajustar ${nomeNutriente(chave).toLowerCase()}`} fechar={fechar} acoes={<>
      {atual && <button onClick={() => salvar(prato.ajustes.filter((x) => x.chave !== chave))}>Voltar ao calculado</button>}
      <button onClick={fechar}>Cancelar</button>
      <button className="primario" disabled={!ok} onClick={() => salvar([...prato.ajustes.filter((x) => x.chave !== chave), { chave, valor100: valor!, calculado100: calculado!, justificativa: just.trim(), por: '', em: '' }])}>Salvar ajuste</button>
    </>}>
      <p>Calculado pela receita: {calculado === null ? '—' : numero(calculado, 2)} {unidade} em 100 {a.unidade}. O ajuste vale para o rótulo e fica no histórico com seu nome. Se a receita mudar, o app pede para refazer.</p>
      <Campo rotulo={`Valor em 100 ${a.unidade}`}>{(id) => <Numero id={id} semMilhar={unidade !== 'mg'} valor={valor} mudar={setValor} sufixo={unidade} autoFocus />}</Campo>
      <Campo rotulo="Por quê?" ajuda="Ex.: análise de laboratório de 10/12/2026, laudo 4521.">{(id) => <textarea id={id} value={just} onChange={(ev) => setJust(ev.target.value)} rows={3} maxLength={500} />}</Campo>
    </Dialogo>
  )
}

function SecaoRotulo({ prato, a, editar }: { prato: Prato; a: Analise; editar: boolean }) {
  const { salvarPrato } = useApp()
  const [decl, setDecl] = useState('')
  const lupa = useMemo(() => {
    const b = a.lupas.length ? lupaQueCabe(a.lupas, 60) : null
    return b && { w: b.w, h: b.h, prims: b.prims }
  }, [a.lupas])
  const adv = [a.advertencias.alergicos, a.advertencias.lactose, a.advertencias.gluten].filter(Boolean)
  return (
    <section className="bloco">
      <h3 className="titulo-bloco">O que vai no rótulo</h3>
      <dl className="rotulo-lista">
        <div>
          <dt>Lista de ingredientes</dt>
          <dd>{a.ingredientes ? `Ingredientes: ${a.ingredientes}.` : '—'}</dd>
        </div>
        <div>
          <dt>Advertências</dt>
          <dd>{adv.length ? adv.map((x) => <span key={x} className="advertencia">{x}</span>) : 'Responda as perguntas para saber.'}</dd>
        </div>
        <div>
          <dt>Rotulagem frontal</dt>
          <dd>
            {a.lupas.length ? <>
              <p>ALTO EM {a.lupas.map((k) => NOME_LUPA[k]).join(', ')}. Vai na metade de cima do painel principal.</p>
              {lupa && <div className="lupa-previa"><DesenhoSvg d={lupa} titulo="Lupa de rotulagem frontal" /></div>}
            </> : a.tabela ? 'Não leva lupa.' : '—'}
          </dd>
        </div>
        <div>
          <dt>Declarações voluntárias</dt>
          <dd>
            {prato.declaracoes.length ? (
              <ul className="declaracoes">
                {prato.declaracoes.map((d) => (
                  <li key={d.texto}>{d.texto}{editar && <button className="discreto pequeno" onClick={() => salvarPrato({ ...structuredClone(prato), declaracoes: prato.declaracoes.filter((x) => x.texto !== d.texto) })}>Retirar</button>}</li>
                ))}
              </ul>
            ) : <p>Nenhuma.</p>}
            {editar && prato.declaracoes.length < 10 && (
              <form className="em-linha" onSubmit={(ev) => {
                ev.preventDefault()
                const t = decl.trim()
                if (!t || prato.declaracoes.some((d) => d.texto === t)) return
                salvarPrato({ ...structuredClone(prato), declaracoes: [...prato.declaracoes, { texto: t, por: '', em: '' }] })
                setDecl('')
              }}>
                <input value={decl} onChange={(ev) => setDecl(ev.target.value)} placeholder="Ex.: Fonte de proteínas" aria-label="Nova declaração" maxLength={120} />
                <button type="submit" disabled={!decl.trim()}>Acrescentar</button>
              </form>
            )}
            <p className="ajuda">O app recusa "sem açúcar", "zero lactose", "sem glúten" e "light" quando a receita não permite.</p>
          </dd>
        </div>
      </dl>
    </section>
  )
}

function Memoria({ prato, a }: { prato: Prato; a: Analise }) {
  const { ctx } = useApp()
  if (!a.receita.linhas.length) return null
  const csv = (): void => {
    const cab = ['Ingrediente', 'Informado (g)', 'Cru (g)', 'Pronto (g)', ...CHAVES_COMPOSICAO.map(nomeNutriente), 'Fontes', 'Estimado']
    const n = (v: number | null): string => (v === null ? '' : numero(v, 4).replace(/\./g, ''))
    const linhas = a.receita.linhas.map((l) => [l.nome, n(l.informado), n(l.cru), n(l.pronto), ...CHAVES_COMPOSICAO.map((k) => n(l.nutrientes[k])), l.fontes.join(' | '), l.estimado ? 'sim' : 'não'])
    linhas.push(['Total', '', '', n(a.receita.pesoEstimado), ...CHAVES_COMPOSICAO.map((k) => n(a.receita.totais[k])), `Peso final: ${n(a.receita.pesoFinal)}`, ''])
    const txt = [cab, ...linhas].map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(';')).join('\r\n')
    baixar(`memoria-${nomeArquivo(prato.nome)}.csv`, `﻿${txt}`, 'text/csv')
  }
  return (
    <details className="bloco memoria">
      <summary>Memória de cálculo</summary>
      <p className="explica">De onde vem cada número. Composição por 100 g de cada ingrediente no estado em que foi cadastrado; carboidrato já sem as fibras.</p>
      <div className="rolagem">
        <table>
          <thead><tr><th>Ingrediente</th><th>Cru</th><th>Pronto</th><th>kcal</th><th>Carb.</th><th>Prot.</th><th>Gord.</th><th>Sódio</th><th>Fonte</th></tr></thead>
          <tbody>
            {a.receita.linhas.map((l) => {
              const item = prato.itens.find((x) => x.id === l.itemId)
              const ing = item?.ref.tipo === 'ingrediente' ? ctx.ingredientes.get(item.ref.id) : undefined
              return (
                <tr key={l.itemId}>
                  <th scope="row">{l.nome}{ing?.fatorCorrecao && ing.fatorCorrecao > 1 ? <span className="ajuda"> compra {fmt(l.compra)} g</span> : null}</th>
                  <td>{fmt(l.cru)} g</td><td>{fmt(l.pronto)} g</td>
                  <td>{fmt(l.nutrientes.energia)}</td><td>{fmt(l.nutrientes.carboidratos, 1)}</td><td>{fmt(l.nutrientes.proteinas, 1)}</td><td>{fmt(l.nutrientes.gordurasTotais, 1)}</td><td>{fmt(l.nutrientes.sodio)}</td>
                  <td>{l.fontes.join('; ') || '—'}{l.estimado && <span className="selo-estimado">estimado</span>}</td>
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr><th scope="row">Receita</th><td /><td>{fmt(a.receita.pesoFinal)} g</td><td>{fmt(a.receita.totais.energia)}</td><td>{fmt(a.receita.totais.carboidratos, 1)}</td><td>{fmt(a.receita.totais.proteinas, 1)}</td><td>{fmt(a.receita.totais.gordurasTotais, 1)}</td><td>{fmt(a.receita.totais.sodio)}</td><td /></tr>
          </tfoot>
        </table>
      </div>
      <p className="explica">Energia = 4 × carboidratos + 4 × proteínas + 9 × gorduras + 2 × fibras (Anexo XXII). Arredondamento do Anexo III; valores não significativos do Anexo IV; %VD sobre a porção já arredondada.</p>
      <span className="botoes">
        <button className="discreto" onClick={csv}>Baixar planilha (CSV)</button>
        <button className="discreto" onClick={() => baixarRelatorio({
          titulo: `Memória de cálculo: ${prato.nome}`, deitado: true,
          subtitulo: 'Pesos em g (ou ml). Nutrientes da quantidade usada de cada ingrediente; carboidrato já sem as fibras. Energia = 4 × carboidratos + 4 × proteínas + 9 × gorduras + 2 × fibras (Anexo XXII).',
          blocos: [{
            tipo: 'tabela',
            colunas: [{ titulo: 'Ingrediente', peso: 2.6 }, { titulo: 'Cru', formato: 'num', casas: 1 }, { titulo: 'Pronto', formato: 'num', casas: 1 }, { titulo: 'kcal', formato: 'num', casas: 0 },
              { titulo: 'Carb.', formato: 'num', casas: 1 }, { titulo: 'Açúc. ad.', formato: 'num', casas: 1 }, { titulo: 'Prot.', formato: 'num', casas: 1 }, { titulo: 'Gord.', formato: 'num', casas: 1 },
              { titulo: 'Sat.', formato: 'num', casas: 1 }, { titulo: 'Fibras', formato: 'num', casas: 1 }, { titulo: 'Sódio (mg)', formato: 'num', casas: 0 }, { titulo: 'Fonte', peso: 2.4 }],
            linhas: [
              ...a.receita.linhas.map((l) => [l.nome, l.cru, l.pronto, l.nutrientes.energia, l.nutrientes.carboidratos, l.nutrientes.acucaresAdicionados, l.nutrientes.proteinas, l.nutrientes.gordurasTotais, l.nutrientes.gordurasSaturadas, l.nutrientes.fibras, l.nutrientes.sodio, `${l.fontes.join('; ')}${l.estimado ? ' (estimado)' : ''}`]),
              ['Receita', null, a.receita.pesoFinal, a.receita.totais.energia, a.receita.totais.carboidratos, a.receita.totais.acucaresAdicionados, a.receita.totais.proteinas, a.receita.totais.gordurasTotais, a.receita.totais.gordurasSaturadas, a.receita.totais.fibras, a.receita.totais.sodio, ''],
            ],
            negrito: [a.receita.linhas.length],
          }],
        }, 'pdf', `memoria-${prato.nome}`)}>Baixar PDF</button>
      </span>
    </details>
  )
}

type Versao = { numero: number; snapshot: { analise: Analise } }

/** O que mudou no rótulo desde a última versão aprovada. */
function diferencas(antes: Analise, agora: Analise): string[] {
  const r: string[] = []
  for (const l of agora.tabela?.linhas ?? []) {
    const v = antes.tabela?.linhas.find((x) => x.chave === l.chave)
    if (v && v.porPorcao !== l.porPorcao) r.push(`${nomeNutriente(l.chave)} por porção: ${numero(v.porPorcao)} → ${numero(l.porPorcao)}`)
  }
  if (antes.porcao?.qtd !== agora.porcao?.qtd) r.push(`Porção: ${fmt(antes.porcao?.qtd ?? null, 1)} → ${fmt(agora.porcao?.qtd ?? null, 1)} ${agora.unidade}`)
  if (antes.medidaCaseira !== agora.medidaCaseira) r.push(`Medida caseira: "${antes.medidaCaseira}" → "${agora.medidaCaseira}"`)
  if (antes.ingredientes !== agora.ingredientes) r.push('Lista de ingredientes mudou')
  const adv = (x: Analise): string => [x.advertencias.alergicos, x.advertencias.lactose, x.advertencias.gluten].filter(Boolean).join(' ')
  if (adv(antes) !== adv(agora)) r.push(`Advertências: ${adv(agora) || 'nenhuma'}`)
  if (antes.lupas.join() !== agora.lupas.join()) r.push(`Lupa: ${agora.lupas.length ? agora.lupas.map((k) => NOME_LUPA[k]).join(', ') : 'nenhuma'}`)
  return r.length ? r : ['Mudaram dados internos da receita (pesos, fontes ou valores estimados), sem mudar os números do rótulo.']
}

function Aprovacao({ prato }: { prato: Prato }) {
  const { info, pode, salvamento, recarregar, avisar } = useApp()
  const i = info(prato.id)!
  const a = i.analise
  const [revisei, setRevisei] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [antes, setAntes] = useState<Versao | null>(null)
  useEffect(() => {
    if (i.mudouDesdeAprovacao && i.aprovacao) void api<Versao>('GET', `/api/versoes/${i.aprovacao.versaoId}`).then(setAntes).catch(() => {})
  }, [i.mudouDesdeAprovacao, i.aprovacao])

  if (prato.tipo !== 'prato') return null
  if (i.situacao === 'imprimir') return (
    <section className="bloco aprovado">
      <h3 className="titulo-bloco">Aprovado</h3>
      <p>Versão {i.aprovacao!.numero}, aprovada por {i.aprovacao!.aprovadoPor} em {data(i.aprovacao!.aprovadoEm)}. Qualquer mudança que altere o rótulo pede nova aprovação.</p>
      <a className="botao primario" href={`#/prato/${prato.id}/etiqueta`}>Ir para a etiqueta</a>
    </section>
  )
  const aprovar = async (): Promise<void> => {
    setEnviando(true)
    try {
      const r = await api<{ numero: number }>('POST', `/api/pratos/${prato.id}/aprovar`, { assinatura: i.assinatura, avisosRevisados: revisei })
      await recarregar()
      avisar(`Versão ${r.numero} aprovada. Já dá para imprimir.`)
    } catch (e) {
      avisar((e as Error).message, 'erro')
    } finally {
      setEnviando(false)
    }
  }
  return (
    <section className="bloco aprovacao">
      <h3 className="titulo-bloco">Aprovação do RT</h3>
      {i.mudouDesdeAprovacao && antes && (
        <div className="mudancas">
          <p>Mudou desde a versão {antes.numero}:</p>
          <ul>{diferencas(antes.snapshot.analise, a).map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
      )}
      {!a.completo ? <p>A aprovação fica liberada quando todas as perguntas forem respondidas.</p> : !pode('rt') ? <p>Esperando a nutricionista responsável técnica (RT) revisar e aprovar.{pode('admin') && <> Se ela ainda não entra no app, <a href="#/ajustes/equipe">cadastre a RT na equipe</a>.</>}</p> : <>
        {a.avisos.length > 0 && <>
          <p>Antes de aprovar, confira:</p>
          <ul className="avisos">{a.avisos.map((t) => <li key={t}>{t}</li>)}</ul>
          <label className="marcar"><input type="checkbox" checked={revisei} onChange={(ev) => setRevisei(ev.target.checked)} /> Revisei estes pontos</label>
        </>}
        <button className="primario" disabled={enviando || salvamento !== 'salvo' || (a.avisos.length > 0 && !revisei)} onClick={() => void aprovar()}>
          {salvamento === 'salvando' ? 'Salvando as últimas mudanças…' : salvamento === 'nao-salvo' ? 'Espere salvar as últimas mudanças' : `Aprovar a versão ${(i.aprovacao?.numero ?? 0) + 1}`}
        </button>
      </>}
    </section>
  )
}
