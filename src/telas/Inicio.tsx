import { useState } from 'react'
import { EDITA_FICHA, type Prato } from '../../shared/tipos.ts'
import { chaveAvisoLogin, iniciais, ir, useSecoes } from '../App.tsx'
import { useApp } from '../estado.tsx'
import { Icone } from '../icones.tsx'
import { brl } from '../ui.tsx'
import { NOME_PERFIL } from './Ajustes.tsx'
import { pendencias } from './Ingredientes.tsx'
import { frase } from './Pratos.tsx'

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

type Pendencia = { chave: string; nome: string; detalhe: string; href: string }
type Grupo = { id: string; titulo: string; acao: string; itens: Pendencia[] }

/** O que espera alguém nesta conta, em grupos e na ordem do trabalho. Cada item leva direto ao lugar de resolver. */
function useOQueFalta(): Grupo[] {
  const { e, info, pode, ctx } = useApp()
  const pratos = e.pratos.map((d) => d.dados).filter((p) => !p.arquivado && p.tipo === 'prato')
  const comInfo = pratos.flatMap((p) => { const i = info(p.id); return i ? [{ p, i }] : [] })
  const grupos: Grupo[] = []
  if (pode(...EDITA_FICHA)) {
    grupos.push({
      id: 'completar', titulo: 'Fichas com perguntas', acao: 'Responder',
      itens: comInfo.filter(({ i }) => i.situacao === 'completar').map(({ p, i }) => ({ chave: p.id, nome: p.nome, detalhe: frase(i), href: `#/prato/${p.id}` })),
    })
  }
  if (pode('rt')) {
    grupos.push({
      id: 'aprovar', titulo: 'Esperando a sua aprovação', acao: 'Revisar',
      itens: comInfo.filter(({ i }) => i.situacao === 'aprovar').map(({ p, i }) => ({ chave: p.id, nome: p.nome, detalhe: frase(i), href: `#/prato/${p.id}/tabela` })),
    })
  }
  if (pode('gestor', 'admin')) {
    grupos.push({
      id: 'validar', titulo: 'Preços para validar', acao: 'Validar',
      itens: comInfo.flatMap(({ p, i }) => {
        const venda = i.analise.custo.praticado ?? i.analise.custo.sugerido
        if (venda === null) return []
        const v = e.validacoes[p.id]
        if (v && Math.abs(v.preco - venda) <= 0.004) return []
        return [{ chave: p.id, nome: p.nome, detalhe: v ? `Mudou de ${brl(v.preco)} para ${brl(venda)} depois da validação` : `${brl(venda)}, ainda sem validação. Sem ela o prato não entra no cardápio`, href: `#/prato/${p.id}/preco` }]
      }),
    })
  }
  if (pode('rt', 'gestor', 'admin')) {
    grupos.push({
      id: 'cmv', titulo: 'Acima da meta de CMV', acao: 'Rever preço',
      itens: comInfo.filter(({ i }) => i.analise.custo.acimaDaMeta).map(({ p, i }) => {
        const c = i.analise.custo
        return { chave: p.id, nome: p.nome, detalhe: `CMV de ${Math.round((c.cmvPraticado ?? 0) * 100)}%, meta de ${Math.round(c.cmvAlvo * 100)}%`, href: `#/prato/${p.id}/preco` }
      }),
    })
    const usados = new Set(pratos.flatMap((p) => p.itens.filter((x) => x.ref.tipo === 'ingrediente').map((x) => x.ref.id)))
    grupos.push({
      id: 'ingredientes', titulo: 'Ingredientes incompletos', acao: 'Completar',
      itens: [...usados].flatMap((id) => {
        const ing = ctx.ingredientes.get(id)
        const falta = ing && !ing.arquivado ? pendencias(ing) : []
        return ing && falta.length ? [{ chave: id, nome: ing.nome, detalhe: falta.join(', '), href: `#/ingrediente/${id}` }] : []
      }).sort((a, b) => a.nome.localeCompare(b.nome)),
    })
  }
  return grupos.filter((g) => g.itens.length > 0)
}

const POR_GRUPO = 3

function OQueFalta() {
  const grupos = useOQueFalta()
  const [abertos, setAbertos] = useState<string[]>([])
  if (!grupos.length) {
    return (
      <section className="o-que-falta em-dia" aria-labelledby="titulo-falta">
        <h2 id="titulo-falta">Tudo em dia</h2>
        <p>Nenhuma ficha, preço ou ingrediente esperando por você.</p>
      </section>
    )
  }
  const total = grupos.reduce((n, g) => n + g.itens.length, 0)
  return (
    <section className="o-que-falta" aria-labelledby="titulo-falta">
      <h2 id="titulo-falta">O que falta <span className="contagem">{total}</span></h2>
      {grupos.map((g) => {
        const aberto = abertos.includes(g.id)
        const itens = aberto ? g.itens : g.itens.slice(0, POR_GRUPO)
        return (
          <div key={g.id} className="grupo-falta">
            <h3>{g.titulo} <span className="contagem-grupo">{g.itens.length}</span></h3>
            <ul>
              {itens.map((i) => (
                <li key={i.chave}>
                  <a href={i.href}>
                    <span className="falta-texto-item">
                      <span className="falta-nome">{i.nome}</span>
                      <span className="falta-detalhe">{i.detalhe}</span>
                    </span>
                    <span className="falta-acao">{g.acao}<Icone nome="seta" className="icone seta" /></span>
                  </a>
                </li>
              ))}
            </ul>
            {g.itens.length > POR_GRUPO && (
              <button className="discreto mais-itens" aria-expanded={aberto} onClick={() => setAbertos((x) => (aberto ? x.filter((y) => y !== g.id) : [...x, g.id]))}>
                {aberto ? 'Mostrar menos' : `Mostrar mais ${g.itens.length - POR_GRUPO}`}
              </button>
            )}
          </div>
        )
      })}
    </section>
  )
}

export function TelaInicio() {
  const { e, pode } = useApp()
  const pratos = e.pratos.filter((d) => !d.dados.arquivado && d.dados.tipo === 'prato')
  const recentes = [...pratos].sort((a, b) => b.atualizado.localeCompare(a.atualizado)).slice(0, 5)
  const operador = !pode('rt', 'gestor', 'admin')
  const primeiro = e.usuario.nome.trim().split(/\s+/)[0]
  const chave = chaveAvisoLogin(e.usuario.id)
  const [loginGuardado, setLoginGuardado] = useState(() => localStorage.getItem(chave))
  const fecharAviso = (): void => { localStorage.removeItem(chave); setLoginGuardado(null) }

  const criar = (): void => ir('nova')

  return (
    <div className="pagina inicio">
      <div className="inicio-cabeca">
        <div>
          <h1>Olá, {primeiro}!</h1>
          <p className="subtitulo">{e.empresa.nome}</p>
        </div>
        {pode(...EDITA_FICHA) && <button className="primario grande largo" onClick={criar}><Icone nome="mais_sinal" /> Nova ficha</button>}
      </div>

      {loginGuardado && (
        <div className="faixa-alerta" role="status">
          <p>Seu login é <strong>{loginGuardado}</strong>. Guarde para entrar de novo.</p>
          <button className="discreto" type="button" onClick={fecharAviso}>Entendi</button>
        </div>
      )}

      <div className="inicio-colunas">
        {!operador && <OQueFalta />}

        {operador ? (
          <ProntosParaImprimir />
        ) : (
          <section className="secao-inicio">
            <div className="cabecalho-secao">
              <h2>Continuar de onde parou</h2>
              <a href="#/pratos">Ver todas as fichas</a>
            </div>
            {recentes.length ? (
              <ul className="atalhos">{recentes.map((d) => <LinhaAtalho key={d.dados.id} p={d.dados} href={`#/prato/${d.dados.id}`} />)}</ul>
            ) : (
              <p className="vazio">Nenhum prato ainda. {pode(...EDITA_FICHA) ? 'Use Nova ficha para cadastrar o primeiro.' : 'O RT cadastra os pratos.'}</p>
            )}
          </section>
        )}
      </div>
    </div>
  )
}

function ProntosParaImprimir() {
  return (
    <section className="secao-inicio">
      <div className="cabecalho-secao"><h2>Prontos para imprimir</h2><a href="#/etiquetas">Ver todos</a></div>
      <ListaEtiquetas limite={6} />
    </section>
  )
}

/** "hoje às 08:18", "ontem às 17:02" ou "em 07/12". */
function quando(iso: string): string {
  const d = new Date(iso)
  const dia = (x: Date): string => x.toLocaleDateString('sv-SE')
  const ontem = new Date()
  ontem.setDate(ontem.getDate() - 1)
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  if (dia(d) === dia(new Date())) return `hoje às ${hora}`
  if (dia(d) === dia(ontem)) return `ontem às ${hora}`
  return `em ${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`
}

/** Pratos aprovados, os impressos por último primeiro: quem imprime todo dia acha o de ontem no topo. */
function ListaEtiquetas({ busca = '', limite }: { busca?: string; limite?: number }) {
  const { e, info } = useApp()
  const semAcento = (t: string): string => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const pratos = e.pratos.map((d) => d.dados).filter((p) => !p.arquivado && p.tipo === 'prato')
  const prontos = pratos.filter((p) => info(p.id)?.situacao === 'imprimir')
  const achados = prontos
    .filter((p) => semAcento(p.nome).includes(semAcento(busca)))
    .sort((x, y) => (e.ultimasImpressoes[y.id]?.em ?? '').localeCompare(e.ultimasImpressoes[x.id]?.em ?? '') || x.nome.localeCompare(y.nome, 'pt-BR'))
  const fora = pratos.length - prontos.length
  if (!prontos.length) return <p className="vazio">Nenhum prato aprovado ainda. Os pratos aparecem aqui depois que o RT aprova a tabela.</p>
  const mostrados = limite ? achados.slice(0, limite) : achados
  return (
    <>
      {!achados.length && <p className="vazio-curto">Nada com "{busca}".</p>}
      <ul className="atalhos lista-etiquetas">
        {mostrados.map((p) => {
          const i = info(p.id)!
          const u = e.ultimasImpressoes[p.id]
          const nova = u && u.versao !== i.aprovacao?.numero
          return (
            <li key={p.id}>
              <a className="atalho-prato" href={`#/prato/${p.id}/etiqueta`}>
                <FotoPrato pratoId={p.id} />
                <span className="atalho-texto">
                  <span className="atalho-nome">{p.nome}</span>
                  <span className={`atalho-situacao${nova ? ' completar' : ''}`}>{nova ? 'Tabela nova desde a última impressão' : u ? `Impressa ${quando(u.em)}` : 'Ainda não impressa'}</span>
                </span>
                <span className="falta-acao">Imprimir<Icone nome="seta" className="icone" /></span>
              </a>
            </li>
          )
        })}
      </ul>
      {!limite && fora > 0 && <p className="legenda">{fora === 1 ? 'Mais 1 ficha ainda não pode sair' : `Mais ${fora} fichas ainda não podem sair`}: falta responder perguntas ou a aprovação do RT.</p>}
    </>
  )
}

export function TelaEtiquetas() {
  const { impressao } = useSecoes()
  const [busca, setBusca] = useState('')
  return (
    <div className="pagina">
      <div className="cabecalho">
        <div>
          <h1>Etiquetas</h1>
          <p className="subtitulo">Escolha o prato, confira o lote e a validade e imprima.</p>
        </div>
        {impressao && <a className="botao" href="#/impressao"><Icone nome="impressora" /> Fila de impressão</a>}
      </div>
      <input className="busca busca-larga" type="search" placeholder="Buscar prato" value={busca} onChange={(ev) => setBusca(ev.target.value)} aria-label="Buscar prato" />
      <ListaEtiquetas busca={busca} />
    </div>
  )
}

export function TelaMais({ sair }: { sair: () => void }) {
  const { e, conta, avisar } = useApp()
  const { outras: itens } = useSecoes()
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
