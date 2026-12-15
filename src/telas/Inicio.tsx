import { useState } from 'react'
import { PRATO_PRONTO } from '../../shared/norma.ts'
import { novoPrato, type Prato } from '../../shared/tipos.ts'
import { chaveAvisoLogin, iniciais, ir, useSecoes } from '../App.tsx'
import { useApp } from '../estado.tsx'
import { Icone, type NomeIcone } from '../icones.tsx'
import { brl } from '../ui.tsx'
import { NOME_PERFIL } from './Ajustes.tsx'
import { AlertasPreco } from './Pratos.tsx'

const NOME_SITUACAO = { imprimir: 'Aprovado', aprovar: 'Esperando o RT', completar: 'Para completar' } as const

/** Foto do prato na vitrine do cardápio, ou o desenho da tigela quando ainda não há foto. */
export function FotoPrato({ pratoId }: { pratoId: string }) {
  const { e } = useApp()
  const id = e.vitrine[pratoId]?.imagemId
  if (id) return <img className="foto" src={`/api/arquivos/${id}`} alt="" loading="lazy" />
  return <span className="foto sem"><Icone nome="prato" /></span>
}

function LinhaAtalho({ p, href }: { p: Prato; href: string }) {
  const { info, pode } = useApp()
  const i = info(p.id)
  if (!i) return null
  const preco = i.analise.custo.praticado ?? i.analise.custo.sugerido
  return (
    <li>
      <a className="atalho-prato" href={href}>
        <FotoPrato pratoId={p.id} />
        <span className="atalho-texto">
          <span className="atalho-nome">{p.nome}</span>
          <span className={`atalho-situacao ${i.situacao}`}>{NOME_SITUACAO[i.situacao]}</span>
        </span>
        {pode('rt', 'gestor', 'admin') && preco !== null && <span className="preco-chip">{brl(preco)}</span>}
        <Icone nome="seta" className="icone seta" />
      </a>
    </li>
  )
}

function Barras({ valores }: { valores: number[] }) {
  const maior = Math.max(1, ...valores)
  return (
    <span className="barras" aria-hidden="true">
      {valores.map((v, k) => <span key={k} className={`barra-${k}`} style={{ height: `${18 + (v / maior) * 82}%` }} />)}
    </span>
  )
}

export function TelaInicio() {
  const { e, info, pode, salvarPrato } = useApp()
  const pratos = e.pratos.filter((d) => !d.dados.arquivado && d.dados.tipo === 'prato')
  const conta = (s: string): number => pratos.filter((d) => info(d.dados.id)?.situacao === s).length
  const aprovados = conta('imprimir')
  const esperando = conta('aprovar')
  const completar = conta('completar')
  const recentes = [...pratos].sort((a, b) => b.atualizado.localeCompare(a.atualizado)).slice(0, 5)
  const operador = !pode('rt', 'gestor', 'admin')
  const primeiro = e.usuario.nome.trim().split(/\s+/)[0]
  const chave = chaveAvisoLogin(e.usuario.id)
  const [loginGuardado, setLoginGuardado] = useState(() => localStorage.getItem(chave))
  const fecharAviso = (): void => { localStorage.removeItem(chave); setLoginGuardado(null) }

  const criar = (): void => {
    const p = novoPrato(crypto.randomUUID(), 'Novo prato', PRATO_PRONTO, 'prato')
    salvarPrato(p)
    ir('prato', p.id)
  }
  const partes = [`${aprovados} ${aprovados === 1 ? 'aprovada' : 'aprovadas'}`, `${esperando} esperando o RT`, `${completar} para completar`]

  return (
    <div className="pagina inicio">
      <h1>Olá, {primeiro}!</h1>
      <p className="subtitulo">{e.empresa.nome}</p>

      {loginGuardado && (
        <div className="faixa-alerta" role="status">
          <p>Seu login é <strong>{loginGuardado}</strong>. Guarde para entrar de novo.</p>
          <button className="discreto" type="button" onClick={fecharAviso}>Entendi</button>
        </div>
      )}

      <a className="painel-fichas" href="#/pratos">
        <span>
          <span className="rotulo">Fichas técnicas</span>
          <span className="total">{pratos.length}</span>
          <span className="detalhe">{partes.join(', ')}</span>
        </span>
        <Barras valores={[aprovados, esperando, completar]} />
      </a>

      {pode('rt') && <button className="primario grande largo" onClick={criar}><Icone nome="mais_sinal" /> Nova ficha</button>}

      {!operador && <AlertasPreco />}

      {operador ? (
        <ProntosParaImprimir />
      ) : (
        <section className="secao-inicio">
          <div className="cabecalho-secao">
            <h2>Pratos recentes</h2>
            <a href="#/pratos">Ver todas</a>
          </div>
          {recentes.length ? (
            <ul className="atalhos">{recentes.map((d) => <LinhaAtalho key={d.dados.id} p={d.dados} href={`#/prato/${d.dados.id}`} />)}</ul>
          ) : (
            <p className="vazio">Nenhum prato ainda. {pode('rt') ? 'Use Nova ficha para cadastrar o primeiro.' : 'O RT cadastra os pratos.'}</p>
          )}
        </section>
      )}
    </div>
  )
}

function ProntosParaImprimir() {
  const { e, info } = useApp()
  const prontos = e.pratos.map((d) => d.dados).filter((p) => !p.arquivado && p.tipo === 'prato' && info(p.id)?.situacao === 'imprimir')
  return (
    <section className="secao-inicio">
      <div className="cabecalho-secao"><h2>Prontos para imprimir</h2></div>
      {prontos.length ? (
        <ul className="atalhos">{prontos.map((p) => <LinhaAtalho key={p.id} p={p} href={`#/prato/${p.id}/etiqueta`} />)}</ul>
      ) : (
        <p className="vazio">Nenhum prato aprovado ainda. Os pratos aparecem aqui depois que o RT aprova a tabela.</p>
      )}
    </section>
  )
}

export function TelaEtiquetas() {
  const { impressao } = useSecoes()
  return (
    <div className="pagina">
      <div className="cabecalho">
        <div>
          <h1>Etiquetas</h1>
          <p className="subtitulo">Escolha o prato, informe o lote e a validade e imprima.</p>
        </div>
      </div>
      {impressao && (
        <ul className="menu-mais">
          <li><a href="#/impressao"><Icone nome="impressora" /><span>Fila de impressão</span><Icone nome="seta" className="icone seta" /></a></li>
        </ul>
      )}
      <ProntosParaImprimir />
    </div>
  )
}

export function TelaMais({ sair }: { sair: () => void }) {
  const { e, pode, conta, avisar } = useApp()
  const { secoes, impressao } = useSecoes()
  const itens: { href: string; nome: string; icone: NomeIcone }[] = secoes
    .filter((s) => !['inicio', 'pratos', 'etiquetas'].includes(s.id))
    .map((s) => ({ href: `#/${s.id}`, nome: s.nome, icone: s.icone }))
  if (pode('rt', 'gestor', 'admin')) itens.splice(1, 0, { href: '#/pratos/preparos', nome: 'Preparações próprias', icone: 'preparo' })
  if (impressao) itens.push({ href: '#/impressao', nome: 'Fila de impressão', icone: 'impressora' })
  itens.push({ href: '#/conta', nome: 'Minha conta', icone: 'pessoa' })
  const perfis = e.usuario.perfis.map((p) => NOME_PERFIL[p]).join(', ')
  return (
    <div className="pagina pagina-estreita">
      <h1>Mais</h1>
      <div className="cartao-usuario">
        <span className="avatar">{iniciais(e.usuario.nome)}</span>
        <span>
          <span className="nome">{e.usuario.nome}</span>
          <span className="perfis">{perfis}. {e.empresa.nome}</span>
        </span>
      </div>
      {conta.empresas.length > 1 && (
        <section className="restaurantes-mais" aria-labelledby="titulo-restaurantes">
          <h2 id="titulo-restaurantes">Seus restaurantes</h2>
          <ul className="menu-mais">
            {conta.empresas.map((r) => {
              const atual = r.id === conta.empresaAtual.id
              return (
                <li key={r.id}>
                  <button className="item-menu" disabled={conta.trocando} aria-current={atual ? 'true' : undefined} onClick={() => { if (!atual) void conta.trocar(r.id).catch((err: Error) => avisar(err.message, 'erro')) }}>
                    <Icone nome="restaurante" /><span>{r.nome}</span>{atual && <span className="atual">Atual</span>}
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      )}
      <ul className="menu-mais">
        {itens.map((i) => (
          <li key={i.href}><a href={i.href}><Icone nome={i.icone} /><span>{i.nome}</span><Icone nome="seta" className="icone seta" /></a></li>
        ))}
      </ul>
      <button className="discreto sair-mais" onClick={sair}><Icone nome="sair" /> Sair</button>
    </div>
  )
}
