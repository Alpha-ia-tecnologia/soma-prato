import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ABA_ANTIGA, api, definirEmpresaDaAba } from './api.ts'
import { ProvedorEstado, useApp, type Conta, type EstadoServidor, type Inicio } from './estado.tsx'
import type { SituacaoFila } from './fila.ts'
import { Campo } from './ui.tsx'
import { TelaPratos } from './telas/Pratos.tsx'
import { TelaAssistente } from './telas/Assistente.tsx'
import { TelaPrato } from './telas/Prato.tsx'
import { TelaIngredientes, TelaIngrediente } from './telas/Ingredientes.tsx'
import { TelaHistorico } from './telas/Historico.tsx'
import { TelaAjustes } from './telas/Ajustes.tsx'
import { TelaImpressao } from './telas/Impressao.tsx'
import { TelaRelatorios } from './telas/Relatorios.tsx'
import { TelaInicio, TelaMais, TelaEtiquetas } from './telas/Inicio.tsx'
import { TelaConta } from './telas/Conta.tsx'
import { TelaCardapios } from './telas/Cardapios.tsx'
import { Icone, type NomeIcone } from './icones.tsx'
import { CardapioPublico } from './cardapio/Publico.tsx'
import { Apresentacao } from './telas/Apresentacao.tsx'

export function useRota(): string[] {
  const ler = (): string[] => decodeURIComponent(location.hash.replace(/^#\/?/, '')).split('/').filter(Boolean)
  const [r, setR] = useState(ler)
  useEffect(() => {
    const f = (): void => { setR(ler()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  return r
}
export const ir = (...partes: string[]): void => { location.hash = `#/${partes.map(encodeURIComponent).join('/')}` }

export function App() {
  const publico = location.pathname.match(/^\/cardapio\/([a-z0-9]{8,24})\/?$/)
  if (publico) return <CardapioPublico codigo={publico[1]!} />
  return <AppInterno />
}

// As âncoras da apresentação não usam a barra das rotas internas.
function telaPublica() {
  if (location.hash === '#/cadastro') return 'cadastro'
  if (location.hash.startsWith('#/') && location.hash !== '#/') return 'entrar'
  return 'apresentacao'
}

function Visitante({ pronto }: { pronto: () => void }) {
  const [tela, setTela] = useState(telaPublica)
  useEffect(() => {
    const mudou = () => setTela(telaPublica())
    window.addEventListener('hashchange', mudou)
    return () => window.removeEventListener('hashchange', mudou)
  }, [])
  if (tela === 'cadastro') return <CriarConta pronto={pronto} />
  if (tela === 'entrar') return <Entrar pronto={pronto} />
  return <Apresentacao />
}

function AppInterno() {
  const [fase, setFase] = useState<'carregando' | 'visitante' | 'pronto' | 'offline' | 'aba-antiga'>('carregando')
  const [estado, setEstado] = useState<EstadoServidor | null>(null)
  const [inicio, setInicio] = useState<Inicio | null>(null)

  const aplicar = async (i: Inicio): Promise<void> => {
    const novo = await api<EstadoServidor>('GET', '/api/estado', undefined, i.empresaAtual.id)
    // Preserva o destino de quem abriu uma ficha pelo link antes de entrar.
    if (telaPublica() !== 'entrar' || location.hash === '#/entrar') {
      history.replaceState(null, '', '#/inicio')
    }
    definirEmpresaDaAba(i.empresaAtual.id)
    setEstado(novo)
    setInicio(i)
    setFase('pronto')
  }
  const carregar = async (): Promise<void> => {
    try {
      const i = await api<Inicio>('GET', '/api/inicio')
      if (!i.usuario) { definirEmpresaDaAba(''); return setFase('visitante') }
      await aplicar(i)
    } catch {
      setFase('offline')
    }
  }
  useEffect(() => {
    void carregar()
    const expirou = (): void => setFase('visitante')
    const antiga = (): void => setFase('aba-antiga')
    window.addEventListener('sessao-expirou', expirou)
    window.addEventListener('aba-antiga', antiga)
    return () => {
      window.removeEventListener('sessao-expirou', expirou)
      window.removeEventListener('aba-antiga', antiga)
    }
  }, [])

  if (fase === 'carregando') return <div className="tela-cheia"><p>Carregando…</p></div>
  if (fase === 'offline') return <div className="tela-cheia"><div className="cartao-entrada"><h1>Sem conexão com o servidor</h1><p>Confira se o app está rodando no computador da cozinha e tente de novo.</p><button className="primario" onClick={() => void carregar()}>Tentar de novo</button></div></div>
  if (fase === 'aba-antiga') return <div className="tela-cheia"><div className="cartao-entrada" role="alert"><h1>Restaurante trocado</h1><p>{ABA_ANTIGA}</p><button className="primario" onClick={() => location.reload()}>Recarregar</button></div></div>
  if (fase === 'visitante' || !estado || !inicio) return <Visitante pronto={() => void carregar()} />
  const conta: Conta = {
    empresas: inicio.empresas,
    empresaAtual: inicio.empresaAtual,
    trocar: async (empresaId) => {
      const i = await api<Inicio>('POST', '/api/trocar-empresa', { empresaId })
      try {
        await aplicar(i)
      } catch {
        window.dispatchEvent(new Event('aba-antiga'))
        return
      }
      location.hash = '#/inicio'
    },
    mudou: aplicar,
  }
  return (
    <ProvedorEstado key={inicio.empresaAtual.id} inicial={estado} conta={conta}>
      <Moldura sair={() => { void api('POST', '/api/sair').then(() => { definirEmpresaDaAba(''); ir('entrar'); setFase('visitante') }) }} />
    </ProvedorEstado>
  )
}

type Secao = { id: string; nome: string; icone: NomeIcone; href: string }

/**
 * O menu tem os mesmos destinos, na mesma ordem, em todo lugar. No celular e no tablet: os principais numa barra
 * e Mais com o resto. No computador: tudo à vista num menu lateral. Cada perfil vê só o que pode usar, sem mudar a ordem.
 */
export function useSecoes() {
  const { e, pode } = useApp()
  const gestao = pode('rt', 'gestor', 'admin')
  const impressao = e.impressoras.length > 0 || pode('admin')
  const s = (id: string, nome: string, icone: NomeIcone, ver: boolean, href = `#/${id}`): (Secao | null) => (ver ? { id, nome, icone, href } : null)
  const principais = [
    s('inicio', 'Início', 'inicio', true),
    s('pratos', 'Fichas', 'ficha', true),
    s('cardapios', 'Cardápios', 'cardapio', gestao),
    s('etiquetas', 'Etiquetas', 'etiqueta', true),
  ].filter((x): x is Secao => x !== null)
  const outras = [
    s('ingredientes', 'Ingredientes', 'ingrediente', gestao),
    s('preparos', 'Preparações próprias', 'preparo', gestao, '#/pratos/preparos'),
    s('relatorios', 'Relatórios', 'relatorio', gestao),
    s('historico', 'Histórico', 'historico', true),
    s('impressao', 'Fila de impressão', 'impressora', impressao),
    s('ajustes', 'Ajustes', 'ajustes', pode('admin', 'rt')),
    s('conta', 'Minha conta', 'pessoa', true),
  ].filter((x): x is Secao => x !== null)
  return { principais, outras, impressao }
}

/** Qual destino do menu fica marcado em cada tela. */
const DESTINO: Record<string, string> = { inicio: 'inicio', pratos: 'pratos', prato: 'pratos', nova: 'pratos', cardapios: 'cardapios', etiquetas: 'etiquetas' }

/** No menu lateral todas as seções aparecem, então cada tela marca a sua (a ficha de um ingrediente marca Ingredientes). */
function destinoLateral(rota: string[]): string {
  const [secao = 'inicio', sub] = rota
  if (secao === 'pratos' && sub === 'preparos') return 'preparos'
  if (secao === 'ingrediente') return 'ingredientes'
  return DESTINO[secao] ?? secao
}

export const iniciais = (nome: string): string => {
  const p = nome.trim().split(/\s+/)
  return ((p[0]?.[0] ?? '') + (p.length > 1 ? p[p.length - 1]![0] : '')).toUpperCase()
}

const NOME_SALVO: Record<SituacaoFila, string> = { salvo: 'Tudo salvo', salvando: 'Salvando…', 'nao-salvo': 'Não salvo' }
const Salvo = ({ situacao }: { situacao: SituacaoFila }) => <span className={`salvo ${situacao}`} role="status">{NOME_SALVO[situacao]}</span>

/** Fica na tela até o servidor confirmar. O app tenta de novo sozinho; o botão é para quem não quer esperar. */
function FaixaNaoSalvo() {
  const { salvarAgora } = useApp()
  const [tentando, setTentando] = useState(false)
  const tentar = async (): Promise<void> => {
    setTentando(true)
    await salvarAgora()
    setTentando(false)
  }
  return (
    <div className="faixa-nao-salvo" role="alert">
      <p>Suas últimas mudanças ainda não foram salvas. O app tenta de novo sozinho. Não feche esta página.</p>
      <button disabled={tentando} onClick={() => void tentar()}>{tentando ? 'Tentando…' : 'Tentar agora'}</button>
    </div>
  )
}

function Moldura({ sair: encerrar }: { sair: () => void }) {
  const { e, aviso, avisar, salvamento, salvarAgora, conta } = useApp()
  const rota = useRota()
  const { principais, outras } = useSecoes()
  const sair = async (): Promise<void> => {
    if (await salvarAgora()) encerrar()
    else avisar('Não saí da conta porque suas últimas mudanças ainda não foram salvas. Confira a conexão e tente de novo.', 'erro')
  }
  const [secao] = rota
  let tela
  if (secao === 'nova') tela = <TelaAssistente />
  else if (secao === 'prato' && rota[1]) tela = <TelaPrato key={rota[1]} id={rota[1]} passo={rota[2] ?? ''} extra={rota[3]} />
  else if (secao === 'pratos') tela = <TelaPratos aba={rota[1]} />
  else if (secao === 'ingredientes') tela = <TelaIngredientes />
  else if (secao === 'ingrediente' && rota[1]) tela = <TelaIngrediente id={rota[1]} />
  else if (secao === 'cardapios') tela = <TelaCardapios aba={rota[1]} id={rota[2]} />
  else if (secao === 'etiquetas') tela = <TelaEtiquetas />
  else if (secao === 'historico') tela = <TelaHistorico />
  else if (secao === 'impressao') tela = <TelaImpressao />
  else if (secao === 'relatorios') tela = <TelaRelatorios aba={rota[1]} />
  else if (secao === 'ajustes') tela = <TelaAjustes grupo={rota[1]} />
  else if (secao === 'conta') tela = <TelaConta />
  else if (secao === 'mais') tela = <TelaMais sair={() => void sair()} />
  else tela = <TelaInicio />
  const atual = secao === 'pratos' && rota[1] === 'preparos' ? 'mais' : (DESTINO[secao ?? 'inicio'] ?? 'mais')
  const menu: Secao[] = [...principais, { id: 'mais', nome: 'Mais', icone: 'mais', href: '#/mais' }]
  const links = menu.map((m) => (
    <a key={m.id} href={m.href} aria-current={atual === m.id ? 'page' : undefined}>
      <Icone nome={m.icone} />
      <span>{m.nome}</span>
    </a>
  ))
  const noLateral = destinoLateral(rota)
  const itemLateral = (m: Secao) => (
    <li key={m.id}>
      <a href={m.href} aria-current={noLateral === m.id ? 'page' : undefined}>
        <Icone nome={m.icone} />
        <span>{m.nome}</span>
      </a>
    </li>
  )
  return (
    <div className="moldura">
      <aside className="menu-lateral">
        <a className="marca" href="#/inicio"><img src="/somaprato.png" alt="SomaPrato" width="640" height="153" /></a>
        {conta.empresas.length > 1 ? <SeletorRestaurante /> : <span className="empresa-lateral">{e.empresa.nome}</span>}
        <nav aria-label="Seções">
          <ul>{principais.map(itemLateral)}</ul>
          <ul>{outras.filter((m) => m.id !== 'conta').map(itemLateral)}</ul>
        </nav>
        <div className="rodape-lateral">
          <Salvo situacao={salvamento} />
          <a className="quem-lateral" href="#/conta" aria-current={noLateral === 'conta' ? 'page' : undefined}>
            <span className="avatar">{iniciais(e.usuario.nome)}</span>
            <span className="quem-texto">
              <span className="quem-nome">{e.usuario.nome}</span>
              <span className="quem-detalhe">Minha conta</span>
            </span>
          </a>
          <button className="discreto sair-lateral" onClick={() => void sair()}><Icone nome="sair" /> Sair</button>
        </div>
      </aside>
      <header className="topo">
        <a className="marca" href="#/inicio">
          <img src="/somaprato.png" alt="SomaPrato" width="640" height="153" />
          {conta.empresas.length < 2 && <span className="empresa">{e.empresa.nome}</span>}
        </a>
        {conta.empresas.length > 1 && <SeletorRestaurante />}
        <nav className="menu-topo" aria-label="Seções">{links}</nav>
        <div className="quem">
          <Salvo situacao={salvamento} />
          <a className="avatar" href="#/conta" title={`${e.usuario.nome}: minha conta`} aria-label={`${e.usuario.nome}: minha conta`}>{iniciais(e.usuario.nome)}</a>
        </div>
      </header>
      {salvamento === 'nao-salvo' && <FaixaNaoSalvo />}
      {conta.empresaAtual.situacao === 'suspensa' && (
        <div className="faixa-suspensa" role="status">
          Restaurante só para consulta. O período de teste acabou ou a assinatura está em aberto. Você ainda pode consultar tudo.
        </div>
      )}
      <main>{tela}</main>
      <nav className="barra-baixo" aria-label="Seções">{links}</nav>
      {aviso && <div className={`aviso-flutuante ${aviso.tipo}`} role={aviso.tipo === 'erro' ? 'alert' : 'status'}>{aviso.texto}</div>}
    </div>
  )
}

function SeletorRestaurante() {
  const { conta, avisar } = useApp()
  const [aberto, setAberto] = useState(false)
  const caixa = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!aberto) return
    const fora = (ev: MouseEvent): void => { if (!caixa.current?.contains(ev.target as Node)) setAberto(false) }
    const tecla = (ev: KeyboardEvent): void => { if (ev.key === 'Escape') setAberto(false) }
    document.addEventListener('mousedown', fora)
    document.addEventListener('keydown', tecla)
    return () => { document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', tecla) }
  }, [aberto])
  const escolher = (id: string): void => {
    setAberto(false)
    if (id !== conta.empresaAtual.id) void conta.trocar(id).catch((err: Error) => avisar(err.message, 'erro'))
  }
  return (
    <div className="troca-empresa" ref={caixa}>
      <button className="discreto" aria-haspopup="listbox" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>
        <span className="nome-empresa">{conta.empresaAtual.nome}</span>
        <Icone nome="seta" className="icone baixo" />
      </button>
      {aberto && (
        <ul className="lista-troca" role="listbox" aria-label="Restaurantes">
          {conta.empresas.map((r) => (
            <li key={r.id} role="option" aria-selected={r.id === conta.empresaAtual.id}>
              <button className="discreto" disabled={conta.trocando} onClick={() => escolher(r.id)}>
                <span>{r.nome}</span>
                {r.id === conta.empresaAtual.id && <span className="atual">Atual</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function VoltarApresentacao() {
  return <a className="voltar-apresentacao" href="#topo"><Icone nome="seta" /> Voltar ao site</a>
}

function Entrar({ pronto }: { pronto: () => void }) {
  const [login, setLogin] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const enviar = async (ev: FormEvent): Promise<void> => {
    ev.preventDefault()
    try {
      await api('POST', '/api/entrar', { login, senha })
      pronto()
    } catch (e) {
      setErro((e as Error).message)
    }
  }
  return (
    <div className="tela-cheia">
      <form className="cartao-entrada" onSubmit={(ev) => void enviar(ev)}>
        <img className="logo" src="/somaprato.png" alt="SomaPrato" width="640" height="153" />
        <h1>Entrar</h1>
        <Campo rotulo="E-mail ou usuário">{(id) => <input id={id} value={login} onChange={(ev) => setLogin(ev.target.value)} autoComplete="username" autoFocus required />}</Campo>
        <Campo rotulo="Senha" erro={erro}>{(id) => <input id={id} type="password" value={senha} onChange={(ev) => setSenha(ev.target.value)} autoComplete="current-password" required />}</Campo>
        <button className="primario largo" type="submit">Entrar</button>
        <a className="botao discreto largo" href="#/cadastro">Criar conta do meu restaurante</a>
        <VoltarApresentacao />
      </form>
    </div>
  )
}

/** Onde fica guardado, por conta, o login que o servidor montou e que a pessoa ainda não viu. */
export const chaveAvisoLogin = (contaId: string): string => `somaprato:aviso-login:${contaId}`

function CriarConta({ pronto }: { pronto: () => void }) {
  const [f, setF] = useState({ empresa: '', nome: '', login: '', senha: '', rt: false, exemplos: true })
  const [erro, setErro] = useState<string | null>(null)
  const enviar = async (ev: FormEvent): Promise<void> => {
    ev.preventDefault()
    try {
      const r = await api<{ usuario: { id: string; login: string } }>('POST', '/api/cadastro', f)
      // Sem e-mail, o login vira nome@apelido: guarda para o Início lembrar a pessoa até ela fechar o aviso.
      if (r.usuario.login !== f.login.trim().toLowerCase()) localStorage.setItem(chaveAvisoLogin(r.usuario.id), r.usuario.login)
      pronto()
    } catch (e) {
      setErro((e as Error).message)
    }
  }
  const muda = (k: keyof typeof f) => (ev: { target: { value: string } }) => setF({ ...f, [k]: ev.target.value })
  return (
    <div className="tela-cheia">
      <form className="cartao-entrada" onSubmit={(ev) => void enviar(ev)}>
        <img className="logo" src="/somaprato.png" alt="SomaPrato" width="640" height="153" />
        <h1>Criar conta do meu restaurante</h1>
        <p>Crie a conta de quem vai administrar o app. Depois você cadastra a equipe em Ajustes.</p>
        <Campo rotulo="Nome da empresa">{(id) => <input id={id} value={f.empresa} onChange={muda('empresa')} required autoFocus />}</Campo>
        <Campo rotulo="Seu nome">{(id) => <input id={id} value={f.nome} onChange={muda('nome')} required />}</Campo>
        <Campo rotulo="E-mail ou usuário para entrar" ajuda="Sem e-mail, seu login vira o nome seguido de @ e o apelido do restaurante, por exemplo maria@casa-verde. Mostramos o login completo depois do cadastro.">{(id) => <input id={id} value={f.login} onChange={muda('login')} required minLength={2} maxLength={120} autoComplete="username" />}</Campo>
        <Campo rotulo="Senha" ajuda="Pelo menos 6 caracteres." erro={erro}>{(id) => <input id={id} type="password" value={f.senha} onChange={muda('senha')} required minLength={6} autoComplete="new-password" />}</Campo>
        <label className="marcar">
          <input type="checkbox" checked={f.rt} onChange={(ev) => setF({ ...f, rt: ev.target.checked })} />
          <span>Sou a nutricionista responsável técnica (RT)<span className="ajuda">Só a RT aprova a tabela que vai na etiqueta. Se for outra pessoa, deixe desmarcado: você monta fichas e preços e depois cadastra a RT em Ajustes, Equipe.</span></span>
        </label>
        <label className="marcar"><input type="checkbox" checked={f.exemplos} onChange={(ev) => setF({ ...f, exemplos: ev.target.checked })} /> Começar com os 3 pratos de exemplo</label>
        <button className="primario largo" type="submit">Começar</button>
        <a className="botao discreto largo" href="#/entrar">Já tenho conta</a>
        <VoltarApresentacao />
      </form>
    </div>
  )
}
