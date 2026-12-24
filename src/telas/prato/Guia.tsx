import { useEffect, useState } from 'react'
import type { FaltaPrato } from '../../../shared/analise.ts'
import type { Falta } from '../../../shared/calculo.ts'
import { EDITA_FICHA, MEXE_NO_PRECO, type Prato } from '../../../shared/tipos.ts'
import { useApp } from '../../estado.tsx'
import { contarPerguntas } from '../Pratos.tsx'
import { ItemDaReceita } from './PassoIngredientes.tsx'
import { agruparFaltas, PerguntaIngrediente, PerguntaPrato } from './Perguntas.tsx'

export type Secao = 'receita' | 'tabela' | 'preco' | 'etiqueta'

type Questao =
  | { chave: string; tipo: 'item'; id: string }
  | { chave: string; tipo: 'ingrediente'; id: string; faltas: Falta[] }
  | { chave: string; tipo: 'prato'; f: FaltaPrato }

const doItem = (f: Falta): f is Falta & { itemId: string } => 'itemId' in f && !('ingredienteId' in f)
const igual = (x: Falta, y: Falta): boolean => x.tipo === y.tipo && ('chave' in x ? x.chave : '') === ('chave' in y ? y.chave : '')

/** O que falta, na ordem da ficha: linhas da receita, perguntas do prato e, por último, os ingredientes. */
function useQuestoes(prato: Prato): Questao[] {
  const { info, pode } = useApp()
  const a = info(prato.id)!.analise
  const edita = pode(...EDITA_FICHA)
  const lista: Questao[] = []
  if (edita) {
    const itens = new Set(a.faltas.filter(doItem).map((f) => f.itemId))
    for (const it of prato.itens) if (itens.has(it.id)) lista.push({ chave: `item:${it.id}`, tipo: 'item', id: it.id })
    for (const f of a.faltasPrato) if (f.tipo !== 'semItens') lista.push({ chave: `prato:${f.tipo}:${f.chave ?? ''}`, tipo: 'prato', f })
  }
  const precos = pode(...MEXE_NO_PRECO) && prato.tipo === 'prato' ? a.faltasPreco : []
  for (const [id, faltas] of agruparFaltas([...(edita ? a.faltas : []), ...precos])) lista.push({ chave: `ing:${id}`, tipo: 'ingrediente', id, faltas })
  return lista
}

/**
 * Uma pergunta por vez. A pergunta à vista fica parada enquanto a pessoa responde
 * (senão ela some no primeiro número digitado) e só troca quando a pessoa pede.
 */
export function GuiaFicha({ prato, abrir }: { prato: Prato; abrir: (s: Secao) => void }) {
  const { info, ctx, pode } = useApp()
  const i = info(prato.id)!
  const lista = useQuestoes(prato)
  const [atual, setAtual] = useState<{ q: Questao; pos: number } | null>(null)
  const primeira = lista[0]?.chave
  useEffect(() => {
    if (!atual && lista[0]) setAtual({ q: lista[0], pos: 0 })
  }, [atual, primeira])

  const mostrada = atual?.q ?? lista[0] ?? null
  if (!mostrada) return <Concluida prato={prato} abrir={abrir} />

  const viva = lista.find((q) => q.chave === mostrada.chave)
  const idx = viva ? lista.indexOf(viva) : -1
  const pos = atual?.pos ?? 0
  const respondida = !viva
  const ir = (n: number): void => setAtual(lista[n] ? { q: lista[n]!, pos: n } : null)
  // Respondida, a próxima já ocupa o lugar dela na lista.
  const proxima = respondida ? Math.min(pos, lista.length - 1) : lista.length > 1 ? (idx + 1) % lista.length : -1
  const anterior = (respondida ? pos : idx) - 1

  let corpo = null
  if (mostrada.tipo === 'item') corpo = <><p className="guia-pergunta">Complete esta linha da receita.</p><ItemDaReceita prato={prato} itemId={mostrada.id} /></>
  else if (mostrada.tipo === 'prato') corpo = <PerguntaPrato prato={prato} f={mostrada.f} editar={mostrada.f.tipo === 'ajusteVelho' ? pode('rt') : pode(...EDITA_FICHA)} />
  else {
    const ing = ctx.ingredientes.get(mostrada.id)
    // Junta as faltas de quando a pergunta apareceu com as de agora: o campo respondido continua na tela.
    const vivas = viva?.tipo === 'ingrediente' ? viva.faltas : []
    const faltas = [...mostrada.faltas, ...vivas.filter((f) => !mostrada.faltas.some((g) => igual(f, g)))]
    corpo = ing ? <PerguntaIngrediente ing={ing} faltas={faltas} editar={pode(...EDITA_FICHA)} /> : <p className="vazio-curto">Este ingrediente foi apagado.</p>
  }

  const restam = lista.length
  return (
    <section className="guia" aria-labelledby="guia-titulo">
      <div className="guia-cabeca">
        <h2 id="guia-titulo">O que falta</h2>
        <span className={`guia-conta${restam === 0 ? ' ok' : ''}`} aria-live="polite">{restam === 0 ? 'Tudo respondido' : `${restam} ${restam === 1 ? 'pergunta' : 'perguntas'}`}</span>
      </div>
      <div className={`guia-corpo${respondida ? ' respondida' : ''}`} key={mostrada.chave}>
        {corpo}
        {respondida && <p className="guia-ok" role="status">Respondida.</p>}
      </div>
      <div className="guia-botoes">
        <button className="discreto" disabled={anterior < 0 || !lista[anterior]} onClick={() => ir(anterior)}>Anterior</button>
        {respondida
          ? <button className="primario" onClick={() => ir(proxima)}>{lista.length ? 'Próxima' : 'Concluir'}</button>
          : <button disabled={proxima < 0} onClick={() => ir(proxima)}>Pular</button>}
      </div>
      {i.situacao === 'completar' && !pode(...EDITA_FICHA) && contarPerguntas(i) > 0 && <p className="legenda">As outras perguntas desta ficha são do RT.</p>}
    </section>
  )
}

/** Sem perguntas: diz o próximo passo da ficha. */
function Concluida({ prato, abrir }: { prato: Prato; abrir: (s: Secao) => void }) {
  const { info, pode } = useApp()
  const i = info(prato.id)!
  const rt = pode('rt')
  const n = contarPerguntas(i)
  let texto: string
  let acao: { nome: string; secao: Secao } | null = null
  if (!prato.itens.length) {
    texto = 'Comece pela receita: coloque os ingredientes, com o peso de cada um.'
    if (pode(...EDITA_FICHA)) acao = { nome: 'Abrir a receita', secao: 'receita' }
  } else if (i.situacao === 'completar' || prato.tipo === 'preparo') {
    texto = n ? `Faltam ${n} ${n === 1 ? 'resposta' : 'respostas'} do RT para fechar a tabela.` : 'Tudo respondido. O rendimento entra nas fichas que usam esta preparação.'
  } else if (i.situacao === 'aprovar') {
    const mudou = i.mudouDesdeAprovacao ? `O prato mudou depois da versão ${i.aprovacao!.numero}. ` : 'Tudo respondido. '
    texto = mudou + (rt ? 'Falta a sua aprovação para a etiqueta sair.' : 'Falta a aprovação do RT para a etiqueta sair.')
    acao = { nome: rt ? 'Revisar e aprovar' : 'Ver a tabela', secao: 'tabela' }
  } else {
    texto = `Versão ${i.aprovacao!.numero} aprovada. A etiqueta pode sair.`
    acao = { nome: 'Imprimir etiqueta', secao: 'etiqueta' }
  }
  return (
    <section className={`guia concluida${i.situacao === 'imprimir' ? ' pronta' : ''}`} aria-labelledby="guia-titulo">
      <h2 id="guia-titulo" className="visualmente-oculto">O que falta</h2>
      <p>{texto}</p>
      {acao && <button className="primario" onClick={() => abrir(acao.secao)}>{acao.nome}</button>}
    </section>
  )
}
