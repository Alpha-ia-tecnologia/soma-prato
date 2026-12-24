import { useState } from 'react'
import { numero } from '../../shared/arredondar.ts'
import { PRATO_PRONTO } from '../../shared/norma.ts'
import { EDITA_FICHA, novoPrato, type Prato } from '../../shared/tipos.ts'
import { ir } from '../App.tsx'
import type { Situacao } from '../../shared/analise.ts'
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
  return `Versão ${i.aprovacao!.numero} aprovada em ${data(i.aprovacao!.aprovadoEm)}`
}

type Filtro = 'todas' | Situacao
const GRUPOS: { id: Situacao; titulo: string; filtro: string }[] = [
  { id: 'imprimir', titulo: 'Prontas para imprimir', filtro: 'Prontas' },
  { id: 'aprovar', titulo: 'Esperando aprovação', filtro: 'Esperando aprovação' },
  { id: 'completar', titulo: 'Para completar', filtro: 'Para completar' },
]

/** O que a pessoa faz em seguida nesta ficha, pelo perfil dela. */
function proximaAcao(i: InfoPrato, edita: boolean, rt: boolean): { nome: string; passo: string } {
  if (i.situacao === 'imprimir') return { nome: 'Imprimir', passo: 'etiqueta' }
  if (i.situacao === 'aprovar' && rt) return { nome: 'Revisar', passo: 'tabela' }
  return { nome: i.situacao === 'completar' && edita ? 'Responder' : 'Abrir', passo: '' }
}

export function TelaPratos({ aba }: { aba?: string }) {
  const { e, info, pode, salvarPrato } = useApp()
  const [busca, setBusca] = useState('')
  const [filtro, setFiltro] = useState<Filtro>('todas')
  const preparos = aba === 'preparos'
  const operador = !pode('rt', 'gestor', 'admin')
  const edita = pode(...EDITA_FICHA)
  const doTipo = e.pratos.map((d) => d.dados).filter((p) => !p.arquivado && (p.tipo === 'preparo') === preparos)
  const lista = doTipo.filter((p) => semAcento(p.nome).includes(semAcento(busca))).sort((x, y) => x.nome.localeCompare(y.nome, 'pt-BR'))
  const conta = (s: Situacao): number => lista.filter((p) => info(p.id)?.situacao === s).length

  const criar = (): void => {
    if (!preparos) return ir('nova')
    const p = novoPrato(crypto.randomUUID(), 'Nova preparação', PRATO_PRONTO, 'preparo')
    salvarPrato(p)
    ir('prato', p.id)
  }

  return (
    <div className="pagina">
      <div className="cabecalho">
        <h1>{preparos ? 'Preparações próprias' : 'Fichas técnicas'}</h1>
        {edita && <button className="primario" onClick={criar}><Icone nome="mais_sinal" /> {preparos ? 'Nova preparação' : 'Nova ficha'}</button>}
      </div>
      {!operador && (
        <nav className="abas abas-tipo" aria-label="Tipo de ficha">
          <a href="#/pratos" aria-current={!preparos ? 'page' : undefined}>Pratos</a>
          <a href="#/pratos/preparos" aria-current={preparos ? 'page' : undefined}>Preparações</a>
        </nav>
      )}
      {preparos && <p className="explica">Receitas da casa usadas como ingrediente de outros pratos, como uma maionese artesanal. A composição, o custo e os alergênicos vêm dos ingredientes delas.</p>}
      {doTipo.length > 0 && (
        <input className="busca busca-larga" type="search" placeholder={preparos ? 'Buscar preparação' : 'Buscar ficha pelo nome'} value={busca} onChange={(ev) => setBusca(ev.target.value)} aria-label="Buscar pelo nome" />
      )}
      {!preparos && doTipo.length > 0 && (
        <div className="filtros" role="group" aria-label="Mostrar">
          <button aria-pressed={filtro === 'todas'} onClick={() => setFiltro('todas')}>Todas <span className="conta">{lista.length}</span></button>
          {GRUPOS.map((g) => (
            <button key={g.id} aria-pressed={filtro === g.id} onClick={(ev) => { setFiltro(g.id); ev.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }}>{g.filtro} <span className="conta">{conta(g.id)}</span></button>
          ))}
        </div>
      )}

      {!lista.length && (
        <div className="vazio">
          <p>{busca ? `Nada com "${busca}".` : preparos ? 'Nenhuma preparação ainda.' : 'Nenhuma ficha ainda.'}</p>
          {edita && !busca && <button className="primario" onClick={criar}>{preparos ? 'Cadastrar a primeira preparação' : 'Criar a primeira ficha'}</button>}
        </div>
      )}

      {preparos ? (
        lista.length > 0 && <ul className="lista-pratos">{lista.map((p) => <LinhaPrato key={p.id} p={p} />)}</ul>
      ) : (
        GRUPOS.filter((g) => filtro === 'todas' || filtro === g.id).map((g) => {
          const ps = lista.filter((p) => info(p.id)?.situacao === g.id)
          if (!ps.length) return filtro === g.id && lista.length ? <p key={g.id} className="vazio-curto">Nenhuma ficha {g.titulo.toLowerCase()}{busca ? ` com "${busca}"` : ''}.</p> : null
          return (
            <section key={g.id} className={`grupo grupo-${g.id}`}>
              <h2>{g.titulo} <span className="conta">{ps.length}</span></h2>
              <ul className="lista-pratos">{ps.map((p) => <LinhaPrato key={p.id} p={p} />)}</ul>
            </section>
          )
        })
      )}
    </div>
  )
}

function LinhaPrato({ p }: { p: Prato }) {
  const { info, pode } = useApp()
  const i = info(p.id)!
  const energia = i.analise.tabela?.linhas[0]
  const preco = i.analise.custo.praticado ?? i.analise.custo.sugerido
  const preparo = p.tipo === 'preparo'
  const n = contarPerguntas(i)
  const acao = preparo ? { nome: pode(...EDITA_FICHA) && n ? 'Responder' : 'Abrir', passo: '' } : proximaAcao(i, pode(...EDITA_FICHA), pode('rt'))
  const texto = preparo ? (n ? `${n} ${n === 1 ? 'pergunta' : 'perguntas'} para fechar` : i.analise.receita.pesoFinal ? `Rende ${numero(i.analise.receita.pesoFinal)} ${p.estado === 'liquido' ? 'ml' : 'g'}` : 'Coloque os ingredientes') : frase(i)
  return (
    <li className={`linha-prato ${preparo && !n ? 'imprimir' : i.situacao}`}>
      <FotoPrato pratoId={p.id} />
      <a href={`#/prato/${p.id}`} className="nome">{p.nome}</a>
      <span className="situacao">{texto}</span>
      <span className="numeros">
        {energia && !preparo && <span>{numero(energia.porPorcao)} kcal por {numero(i.analise.porcao!.qtd)} {i.analise.unidade}</span>}
        {i.analise.lupas.length > 0 && !preparo && <span className="selo-lupa">Lupa</span>}
        {pode('rt', 'gestor', 'admin') && !preparo && preco !== null && <span className="preco-chip">{brl(preco)}</span>}
      </span>
      <a className="botao" href={`#/prato/${p.id}${acao.passo ? `/${acao.passo}` : ''}`} aria-label={`${acao.nome}: ${p.nome}`}>{acao.nome}</a>
    </li>
  )
}
