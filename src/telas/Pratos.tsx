import { useState } from 'react'
import { numero } from '../../shared/arredondar.ts'
import { PRATO_PRONTO } from '../../shared/norma.ts'
import { novoPrato, type Prato } from '../../shared/tipos.ts'
import { ir } from '../App.tsx'
import { useApp, type InfoPrato } from '../estado.tsx'
import { brl, data } from '../ui.tsx'
import { Icone } from '../icones.tsx'
import { FotoPrato } from './Inicio.tsx'

const semAcento = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export function contarPerguntas(i: InfoPrato): number {
  // Uma pergunta por ingrediente e por linha da receita, como aparecem na tela.
  const alvos = new Set(i.analise.faltas.map((f) => ('ingredienteId' in f ? `i${f.ingredienteId}` : `l${f.itemId}`)))
  return alvos.size + i.analise.faltasPrato.length
}

export function frase(i: InfoPrato): string {
  if (i.situacao === 'completar') {
    const n = contarPerguntas(i)
    return n ? `${n} ${n === 1 ? 'pergunta' : 'perguntas'} para fechar a tabela` : 'Coloque os ingredientes'
  }
  if (i.situacao === 'aprovar') return i.mudouDesdeAprovacao ? `Mudou depois da versão ${i.aprovacao!.numero}. Precisa de nova aprovação` : 'Tabela pronta. Falta a aprovação do RT'
  return `Versão ${i.aprovacao!.numero}, aprovada por ${i.aprovacao!.aprovadoPor} em ${data(i.aprovacao!.aprovadoEm)}`
}

const GRUPOS = [
  { id: 'imprimir', titulo: 'Prontos para imprimir', botao: 'Imprimir', passo: 'etiqueta' },
  { id: 'aprovar', titulo: 'Esperando aprovação', botao: 'Revisar e aprovar', passo: 'tabela' },
  { id: 'completar', titulo: 'Para completar', botao: 'Completar', passo: '' },
] as const

export function TelaPratos({ aba }: { aba?: string }) {
  const { e, info, pode, salvarPrato } = useApp()
  const [busca, setBusca] = useState('')
  const preparos = aba === 'preparos'
  const operador = !pode('rt', 'gestor', 'admin')
  const lista = e.pratos.map((d) => d.dados).filter((p) => !p.arquivado && (p.tipo === 'preparo') === preparos && semAcento(p.nome).includes(semAcento(busca)))

  const criar = (): void => {
    if (!preparos) return ir('nova')
    const p = novoPrato(crypto.randomUUID(), preparos ? 'Nova preparação' : 'Novo prato', PRATO_PRONTO, preparos ? 'preparo' : 'prato')
    salvarPrato(p)
    ir('prato', p.id)
  }

  return (
    <div className="pagina">
      <div className="cabecalho">
        <h1>{preparos ? 'Preparações próprias' : 'Fichas técnicas'}</h1>
        {pode('rt') && <button className="primario" onClick={criar}><Icone nome="mais_sinal" /> {preparos ? 'Nova preparação' : 'Nova ficha'}</button>}
      </div>
      <div className="barra">
        {!operador && (
          <nav className="abas" aria-label="Tipo">
            <a href="#/pratos" aria-current={!preparos ? 'page' : undefined}>Pratos</a>
            <a href="#/pratos/preparos" aria-current={preparos ? 'page' : undefined}>Preparações próprias</a>
          </nav>
        )}
        <input className="busca" type="search" placeholder="Buscar pelo nome" value={busca} onChange={(ev) => setBusca(ev.target.value)} aria-label="Buscar pelo nome" />
      </div>
      {preparos && <p className="explica">Receitas da casa usadas como ingrediente de outros pratos, como uma maionese artesanal. A composição, o custo e os alergênicos vêm dos ingredientes delas.</p>}

      {!preparos && !operador && <AlertasPreco />}

      {!lista.length && (
        <div className="vazio">
          <p>{busca ? 'Nada com esse nome.' : preparos ? 'Nenhuma preparação ainda.' : 'Nenhum prato ainda.'}</p>
          {pode('rt') && !busca && <button className="primario" onClick={criar}>{preparos ? 'Cadastrar a primeira preparação' : 'Cadastrar o primeiro prato'}</button>}
        </div>
      )}

      {preparos ? (
        <ul className="lista-pratos">{lista.map((p) => <LinhaPrato key={p.id} p={p} acao="Abrir" passo="" />)}</ul>
      ) : (
        GRUPOS.map((g) => {
          const ps = lista.filter((p) => info(p.id)?.situacao === g.id)
          if (!ps.length) return null
          return (
            <section key={g.id} className={`grupo grupo-${g.id}`}>
              <h2>{g.titulo} <span className="conta">{ps.length}</span></h2>
              <ul className="lista-pratos">
                {ps.map((p) => <LinhaPrato key={p.id} p={p} acao={operador && g.id !== 'imprimir' ? 'Ver' : g.botao} passo={operador && g.id !== 'imprimir' ? 'tabela' : g.passo} />)}
              </ul>
            </section>
          )
        })
      )}
    </div>
  )
}

/** Os custos mudam sozinhos quando um preço de compra muda; aqui aparece o que passou da meta (RF-46). */
export function AlertasPreco() {
  const { e, info } = useApp()
  const pratos = e.pratos.map((d) => d.dados).filter((p) => !p.arquivado && p.tipo === 'prato')
  const acima = pratos.filter((p) => info(p.id)?.analise.custo.acimaDaMeta)
  const mudou = pratos.filter((p) => {
    const v = e.validacoes[p.id]
    const c = info(p.id)?.analise.custo
    const venda = c ? (c.praticado ?? c.sugerido) : null
    return v && venda !== null && Math.abs(v.preco - venda) > 0.004
  })
  if (!acima.length && !mudou.length) return null
  const nomes = (ps: Prato[]): string => (ps.length > 3 ? `${ps.slice(0, 3).map((p) => p.nome).join(', ')} e mais ${ps.length - 3}` : ps.map((p) => p.nome).join(', '))
  return (
    <div className="faixa-alerta" role="status">
      {acima.length > 0 && <p>{acima.length === 1 ? '1 prato está' : `${acima.length} pratos estão`} com CMV acima da meta: {nomes(acima)}. <a href="#/relatorios/cmv">Ver relatório de CMV</a></p>}
      {mudou.length > 0 && <p>{mudou.length === 1 ? '1 prato mudou' : `${mudou.length} pratos mudaram`} de preço depois da validação: {nomes(mudou)}. Os cardápios seguem com o preço validado até o gestor validar de novo.</p>}
    </div>
  )
}

function LinhaPrato({ p, acao, passo }: { p: Prato; acao: string; passo: string }) {
  const { info, pode } = useApp()
  const i = info(p.id)!
  const energia = i.analise.tabela?.linhas[0]
  const preco = i.analise.custo.praticado ?? i.analise.custo.sugerido
  return (
    <li className={`linha-prato ${i.situacao}`}>
      <FotoPrato pratoId={p.id} />
      <a href={`#/prato/${p.id}`} className="nome">{p.nome}</a>
      <span className="situacao">{frase(i)}</span>
      <span className="numeros">
        {energia && <span>{numero(energia.porPorcao)} kcal por {numero(i.analise.porcao!.qtd)} {i.analise.unidade}</span>}
        {i.analise.lupas.length > 0 && <span className="selo-lupa">Lupa</span>}
        {pode('rt', 'gestor', 'admin') && preco !== null && <span className="preco-chip">{brl(preco)}</span>}
      </span>
      <a className={i.situacao === 'imprimir' ? 'botao primario' : 'botao'} href={`#/prato/${p.id}${passo ? `/${passo}` : ''}`}>{acao}</a>
    </li>
  )
}
