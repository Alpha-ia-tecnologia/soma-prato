import { useState } from 'react'
import { lerNumero, numero } from '../../../shared/arredondar.ts'
import type { FaltaPrato } from '../../../shared/analise.ts'
import type { Falta } from '../../../shared/calculo.ts'
import { nomeAlergenico, nomeNutriente } from '../../../shared/norma.ts'
import { MEXE_NO_PRECO, unidadeGrande, UNIDADES, type ChaveComposicao, type Ingrediente, type Prato, type Unidade } from '../../../shared/tipos.ts'
import { useApp } from '../../estado.tsx'
import { Numero } from '../../ui.tsx'

export const hoje = (): string => new Date().toLocaleDateString('sv-SE')

/** Agrupa as faltas por ingrediente: uma pergunta por ingrediente, com todos os valores que faltam. */
export function agruparFaltas(faltas: Falta[]): Map<string, Falta[]> {
  const m = new Map<string, Falta[]>()
  for (const f of faltas) if ('ingredienteId' in f) m.set(f.ingredienteId, [...(m.get(f.ingredienteId) ?? []), f])
  return m
}

export function PerguntaPrato({ prato, f, editar }: { prato: Prato; f: FaltaPrato; editar: boolean }) {
  const { salvarPrato, info } = useApp()
  const a = info(prato.id)!.analise
  const muda = (m: Partial<Prato>): void => salvarPrato({ ...structuredClone(prato), ...m })
  const [medida, setMedida] = useState('')
  let resposta = null
  if (editar) {
    if (f.tipo === 'pesoFinal') resposta = <Numero valor={prato.pesoFinal} mudar={(v) => muda({ pesoFinal: v || null })} sufixo="ml" rotulo={f.texto} falta />
    else if (f.tipo === 'porcaoOutra') resposta = <Numero valor={prato.porcaoOutra} mudar={(v) => muda({ porcaoOutra: v || null })} sufixo={a.unidade} rotulo={f.texto} falta />
    else if (f.tipo === 'gluten')
      resposta = (
        <span className="botoes">
          <button onClick={() => muda({ semContaminacaoGluten: true })}>Garante. Não contém glúten</button>
          <button onClick={() => muda({ semContaminacaoGluten: false })}>Não garante. Contém glúten</button>
        </span>
      )
    else if (f.tipo === 'medidaCaseira')
      resposta = (
        <form className="em-linha" onSubmit={(ev) => { ev.preventDefault(); if (medida.trim()) muda({ medidaCaseira: medida.trim() }) }}>
          <input value={medida} onChange={(ev) => setMedida(ev.target.value)} placeholder="Ex.: 1 concha, 1/2 prato" aria-label="Medida caseira" maxLength={80} />
          <button type="submit">Usar</button>
        </form>
      )
    else if (f.tipo === 'declaracao') resposta = <button onClick={() => muda({ declaracoes: prato.declaracoes.filter((d) => d.texto !== f.chave) })}>Retirar a declaração</button>
    else if (f.tipo === 'ajusteVelho')
      resposta = (
        <span className="botoes">
          <button onClick={() => muda({ ajustes: prato.ajustes.filter((x) => x.chave !== f.chave) })}>Retirar o ajuste</button>
          <a className="botao" href={`#/prato/${prato.id}/tabela`}>Refazer na tabela</a>
        </span>
      )
  }
  return (
    <div className="pergunta">
      <p>{f.texto}</p>
      {f.tipo === 'gluten' && <p className="ajuda">A RDC 26/2015 e a Lei 10.674 exigem "CONTÉM GLÚTEN" ou "NÃO CONTÉM GLÚTEN" em todo alimento embalado.</p>}
      {resposta ?? <p className="ajuda">O RT responde esta.</p>}
    </div>
  )
}

const UNIDADES_PRECO: Unidade[] = [...UNIDADES]

export function PerguntaIngrediente({ ing, faltas, editar, naPropriaPagina }: { ing: Ingrediente; faltas: Falta[]; editar: boolean; naPropriaPagina?: { corrigir: () => void } }) {
  const { salvarIngrediente, e } = useApp()
  const muda = (f: (x: Ingrediente) => void): void => {
    const novo = structuredClone(ing)
    f(novo)
    salvarIngrediente(novo)
  }
  const tipos = new Set(faltas.map((f) => f.tipo))
  // Conferir os alergênicos de um ingrediente sem leite já zera a lactose: não pergunta duas vezes.
  const semLeite = tipos.has('conferir') && !ing.alergenicos.some((a) => a.id === 'leite')
  const nutrientes = faltas.flatMap((f) => (f.tipo === 'nutriente' && !(semLeite && f.chave === 'lactose') ? [f.chave] : []))
  const fonte = `Informado por ${e.usuario.nome}`
  return (
    <div className="pergunta">
      {!naPropriaPagina && <p className="titulo-pergunta"><a href={`#/ingrediente/${ing.id}`}>{ing.nome}</a></p>}
      {nutrientes.length > 0 && (
        <div className="sub">
          <p>Quanto tem em 100 {ing.base === '100ml' ? 'ml' : 'g'}{ing.estado === 'pronto' ? ' (pronto)' : ''}? Veja no rótulo do fornecedor. Se não tiver, escreva 0.</p>
          <div className="grade-nutrientes">
            {nutrientes.map((k) => (
              <label key={k}>
                <span>{nomeNutriente(k)}</span>
                {editar ? <Numero semMilhar={k !== 'sodio'} valor={ing.composicao[k as ChaveComposicao]?.v ?? null} mudar={(v) => v !== null && muda((x) => { x.composicao[k as ChaveComposicao] = { v, fonte, estimado: false } })} sufixo={k === 'sodio' ? 'mg' : 'g'} falta rotulo={nomeNutriente(k)} /> : <span className="falta-texto">não informado</span>}
              </label>
            ))}
          </div>
          {nutrientes.includes('lactose') && <p className="ajuda">A lactose decide o "CONTÉM LACTOSE". Sem leite na composição, confira os alergênicos e a lactose vira 0.</p>}
        </div>
      )}
      {tipos.has('densidade') && (
        <div className="sub em-linha">
          <span>Quanto pesa 1 ml?</span>
          {editar && <Numero semMilhar valor={ing.densidade} mudar={(v) => muda((x) => { x.densidade = v || null })} sufixo="g" rotulo="Gramas por ml" falta />}
          <span className="ajuda">Água e leite: 1,0. Óleo: 0,92. Mel: 1,4.</span>
        </div>
      )}
      {tipos.has('pesoUnidade') && (
        <div className="sub em-linha">
          <span>Quanto pesa 1 unidade?</span>
          {editar && <Numero valor={ing.pesoUnidade} mudar={(v) => muda((x) => { x.pesoUnidade = v || null })} sufixo="g" rotulo="Gramas por unidade" falta />}
        </div>
      )}
      {tipos.has('conferir') && (
        <div className="sub">
          <p>
            Alergênicos: {ing.alergenicos.length ? ing.alergenicos.map((a) => (a.derivado ? `derivados de ${nomeAlergenico(a.id)}` : nomeAlergenico(a.id))).join(', ') : 'nenhum'}.
            {' '}{ing.gluten ? 'Contém glúten.' : 'Sem glúten.'} Está certo?{semLeite && faltas.some((f) => f.tipo === 'nutriente' && f.chave === 'lactose') ? ' Sem leite, a lactose fica zero.' : ''}
          </p>
          {editar && (
            <span className="botoes">
              <button className="primario" onClick={() => muda((x) => { x.conferido = true })}>Está certo</button>
              {naPropriaPagina ? <button onClick={naPropriaPagina.corrigir}>Corrigir</button> : <a className="botao" href={`#/ingrediente/${ing.id}`}>Corrigir</a>}
            </span>
          )}
        </div>
      )}
      {tipos.has('preco') && <PerguntaPreco ing={ing} />}
    </div>
  )
}

/** Preço de compra: valor pago por um tamanho de embalagem. */
export function PerguntaPreco({ ing }: { ing: Ingrediente }) {
  const { salvarIngrediente, pode } = useApp()
  const [f, setF] = useState({ valor: '', tamanho: '1', unidade: 'kg' as Unidade, fornecedor: '' })
  if (!pode(...MEXE_NO_PRECO)) return null
  const valor = lerNumero(f.valor)
  const tamanho = lerNumero(f.tamanho, unidadeGrande(f.unidade))
  const ok = typeof valor === 'number' && typeof tamanho === 'number' && tamanho > 0
  return (
    <form className="sub em-linha preco-rapido" onSubmit={(ev) => {
      ev.preventDefault()
      if (!ok) return
      const novo = structuredClone(ing)
      novo.precos.push({ id: crypto.randomUUID(), data: hoje(), fornecedor: f.fornecedor.trim(), tamanho, unidade: f.unidade, valor })
      salvarIngrediente(novo)
    }}>
      <span>Quanto você paga?</span>
      <span className="numero"><span className="sufixo antes">R$</span><input inputMode="decimal" value={f.valor} onChange={(ev) => setF({ ...f, valor: ev.target.value })} aria-label="Valor pago" placeholder="0,00" /></span>
      <span>por</span>
      <span className="numero"><input inputMode="decimal" value={f.tamanho} onChange={(ev) => setF({ ...f, tamanho: ev.target.value })} aria-label="Tamanho da embalagem" /></span>
      <select value={f.unidade} onChange={(ev) => setF({ ...f, unidade: ev.target.value as Unidade })} aria-label="Unidade">
        {UNIDADES_PRECO.map((u) => <option key={u}>{u}</option>)}
      </select>
      <input value={f.fornecedor} onChange={(ev) => setF({ ...f, fornecedor: ev.target.value })} placeholder="Fornecedor (opcional)" aria-label="Fornecedor" maxLength={120} />
      <button type="submit" disabled={!ok}>Salvar preço</button>
    </form>
  )
}

export const textoFaltaItem = (f: Falta): string => {
  switch (f.tipo) {
    case 'qtd': return 'Quanto vai?'
    case 'estado': return 'Pesado cru ou pronto?'
    case 'fator': return 'Quanto rende depois de pronto? Ou pese o prato pronto.'
    case 'preparoPeso': return `Falta o rendimento de "${f.nome}".`
    case 'ciclo': return `"${f.nome}" usa este prato. Retire um dos dois.`
    case 'unidadePreparo': return `Troque a unidade: "${f.nome}" se mede em g quando é sólida e em ml quando é líquida.`
    case 'sumiu': return `${f.nome} apagado. Retire esta linha.`
    default: return ''
  }
}
export const fmt = (v: number | null, casas = 0): string => (v === null ? '—' : numero(v, casas))
