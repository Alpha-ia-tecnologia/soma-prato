import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { NUTRIENTES, PARAMETROS_PADRAO, type Parametros } from '../../shared/norma.ts'
import { MODELOS_PADRAO } from '../../shared/rotulo/etiqueta.ts'
import { PERFIS, type Modelo, type Perfil } from '../../shared/tipos.ts'
import { api } from '../api.ts'
import { useApp, type Empresa, type Usuario } from '../estado.tsx'
import { Campo, Numero, pct, Segmentos } from '../ui.tsx'
import { Icone } from '../icones.tsx'
import { SecaoImpressao } from './AjustesImpressao.tsx'

export const NOME_PERFIL: Record<Perfil, string> = { admin: 'Administração', rt: 'Nutricionista RT', operador: 'Operação (imprime)', gestor: 'Gestão (preços)' }

type Grupo = { id: string; nome: string; resumo: string; tela: () => ReactNode }

/** Ajustes em grupos: no computador, a lista fica ao lado; no celular, a lista abre cada grupo numa tela. */
export function TelaAjustes({ grupo }: { grupo?: string }) {
  const { e, pode } = useApp()
  const admin = pode('admin')
  const n = (x: number, um: string, varios: string): string => `${x} ${x === 1 ? um : varios}`
  const grupos: Grupo[] = [
    ...(admin ? [{ id: 'empresa', nome: 'Empresa', resumo: `${e.empresa.nome}, CMV padrão de ${pct(e.empresa.cmvPadrao)}`, tela: () => <SecaoEmpresa /> }] : []),
    ...(admin || pode('rt') ? [{ id: 'etiquetas', nome: 'Modelos de etiqueta', resumo: n(e.modelos.length, 'modelo', 'modelos'), tela: () => <SecaoModelos /> }] : []),
    ...(admin ? [
      { id: 'impressoras', nome: 'Impressoras', resumo: e.impressoras.length ? n(e.impressoras.length, 'impressora', 'impressoras') : 'Nenhuma cadastrada', tela: () => <SecaoImpressao /> },
      { id: 'equipe', nome: 'Equipe', resumo: 'Quem entra e o que cada um pode fazer', tela: () => <SecaoUsuarios /> },
      { id: 'unidades', nome: 'Unidades', resumo: e.unidades.length ? e.unidades.map((u) => u.nome).join(', ') : 'Uma só cozinha', tela: () => <SecaoUnidades /> },
      { id: 'parametros', nome: 'Parâmetros da norma', resumo: 'IN 75/2020 e RDC 429/2020', tela: () => <SecaoParametros /> },
    ] : []),
  ]
  const escolhido = grupos.find((g) => g.id === grupo)
  const atual = escolhido ?? grupos[0]
  if (!atual) return <div className="pagina"><h1>Ajustes</h1><p className="vazio">Seu perfil não tem ajustes para mudar.</p></div>
  const sozinho = grupos.length === 1
  return (
    <div className={`pagina ajustes${escolhido || sozinho ? ' com-grupo' : ''}`}>
      {escolhido && !sozinho ? <a className="voltar so-celular" href="#/ajustes">Ajustes</a> : <a className="voltar so-celular" href="#/mais">Mais</a>}
      <div className="cabecalho cabecalho-ajustes"><h1>Ajustes</h1></div>
      <div className={sozinho ? '' : 'ajustes-grade'}>
        {!sozinho && (
          <nav className="ajustes-menu" aria-label="Grupos de ajustes">
            {grupos.map((g) => (
              <a key={g.id} href={`#/ajustes/${g.id}`} aria-current={g.id === atual.id ? 'page' : undefined}>
                <span className="ajustes-texto"><span className="ajustes-nome">{g.nome}</span><span className="ajustes-resumo">{g.resumo}</span></span>
                <Icone nome="seta" className="icone seta" />
              </a>
            ))}
          </nav>
        )}
        <div className="ajustes-conteudo" key={atual.id}>{atual.tela()}</div>
      </div>
    </div>
  )
}

function useSalvar() {
  const { avisar } = useApp()
  const [ocupado, setOcupado] = useState(false)
  return {
    ocupado,
    salvar: async <T,>(f: () => Promise<T>, ok: string): Promise<T | null> => {
      setOcupado(true)
      try {
        const r = await f()
        avisar(ok)
        return r
      } catch (e) {
        avisar((e as Error).message, 'erro')
        return null
      } finally {
        setOcupado(false)
      }
    },
  }
}

function SecaoEmpresa() {
  const { e, definir } = useApp()
  const [nome, setNome] = useState(e.empresa.nome)
  const [cmv, setCmv] = useState<number | null>(e.empresa.cmvPadrao * 100)
  const { ocupado, salvar } = useSalvar()
  const enviar = async (ev: FormEvent): Promise<void> => {
    ev.preventDefault()
    if (!cmv) return
    const r = await salvar(() => api<Empresa>('PUT', '/api/empresa', { ...e.empresa, nome, cmvPadrao: cmv / 100 }), 'Empresa salva.')
    if (r) definir((s) => ({ ...s, empresa: r }))
  }
  return (
    <form className="bloco" onSubmit={(ev) => void enviar(ev)}>
      <h2>Empresa</h2>
      <div className="campos-linha">
        <Campo rotulo="Nome">{(id) => <input id={id} value={nome} onChange={(ev) => setNome(ev.target.value)} required maxLength={120} />}</Campo>
        <Campo rotulo="CMV padrão" ajuda="Usado quando o prato não tem meta própria.">{(id) => <Numero id={id} valor={cmv} mudar={setCmv} sufixo="%" casas={1} largura="7rem" />}</Campo>
      </div>
      <button type="submit" className="primario" disabled={ocupado || !cmv || cmv < 5 || cmv > 95}>Salvar</button>
    </form>
  )
}

function SecaoParametros() {
  const { e, definir } = useApp()
  const [p, setP] = useState<Parametros>(structuredClone(e.empresa.parametros))
  const { ocupado, salvar } = useSalvar()
  const enviar = async (): Promise<void> => {
    const r = await salvar(() => api<Empresa>('PUT', '/api/empresa', { ...e.empresa, parametros: p }), 'Parâmetros salvos. Os pratos foram recalculados.')
    if (r) definir((s) => ({ ...s, empresa: r }))
  }
  return (
    <details className="bloco" open>
      <summary>Parâmetros da norma</summary>
      <p className="explica">Valores da IN 75/2020 e da RDC 429/2020. Só mude se a ANVISA publicar uma revisão. Mudar recalcula todos os pratos, e os aprovados voltam para aprovação.</p>
      <div className="rolagem">
        <table className="tabela-parametros">
          <thead><tr><th scope="col">Nutriente</th><th scope="col">Valor diário (Anexo II)</th><th scope="col">Não significativo (Anexo IV)</th></tr></thead>
          <tbody>
            {NUTRIENTES.map((n) => (
              <tr key={n.chave}>
                <th scope="row">{n.nome} ({n.unidade})</th>
                <td>{p.vdr[n.chave] === null && PARAMETROS_PADRAO.vdr[n.chave] === null ? '—' : <Numero valor={p.vdr[n.chave]} mudar={(v) => setP({ ...p, vdr: { ...p.vdr, [n.chave]: v } })} rotulo={`VD de ${n.nome}`} largura="7rem" />}</td>
                <td>{PARAMETROS_PADRAO.naoSignificativo[n.chave] === null ? 'regra qualitativa' : <Numero valor={p.naoSignificativo[n.chave]} mudar={(v) => setP({ ...p, naoSignificativo: { ...p.naoSignificativo, [n.chave]: v } })} rotulo={`Não significativo de ${n.nome}`} largura="7rem" />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>Limites da lupa (Anexo XV), por 100 g ou 100 ml</h3>
      <div className="rolagem">
        <table className="tabela-parametros">
          <thead><tr><th scope="col" /><th scope="col">Açúcares adicionados (g)</th><th scope="col">Gorduras saturadas (g)</th><th scope="col">Sódio (mg)</th></tr></thead>
          <tbody>
            {(['solido', 'liquido'] as const).map((t) => (
              <tr key={t}>
                <th scope="row">{t === 'solido' ? 'Sólidos' : 'Líquidos'}</th>
                {(['acucaresAdicionados', 'gordurasSaturadas', 'sodio'] as const).map((k) => (
                  <td key={k}><Numero valor={p.lupa[t][k]} mudar={(v) => v && setP({ ...p, lupa: { ...p.lupa, [t]: { ...p.lupa[t], [k]: v } } })} rotulo={`${k} ${t}`} largura="7rem" /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Campo rotulo="Lactose acima da qual se declara &quot;CONTÉM LACTOSE&quot;" ajuda="RDC 136/2017: 100 mg por 100 g ou ml.">{(id) => <Numero id={id} valor={p.lactose} mudar={(v) => v && setP({ ...p, lactose: v })} sufixo="g" largura="7rem" />}</Campo>
      <span className="botoes">
        <button className="primario" disabled={ocupado} onClick={() => void enviar()}>Salvar parâmetros</button>
        <button className="discreto" onClick={() => setP(structuredClone(PARAMETROS_PADRAO))}>Voltar aos valores da norma</button>
      </span>
    </details>
  )
}

function SecaoUnidades() {
  const { e, definir } = useApp()
  const [lista, setLista] = useState(e.unidades)
  const { ocupado, salvar } = useSalvar()
  const enviar = async (): Promise<void> => {
    const r = await salvar(() => api<{ id: string; nome: string }[]>('PUT', '/api/unidades', lista.filter((u) => u.nome.trim())), 'Unidades salvas.')
    if (r) definir((s) => ({ ...s, unidades: r }))
  }
  return (
    <section className="bloco">
      <h2>Unidades</h2>
      <p className="explica">Cozinhas ou lojas que imprimem etiquetas. Cada impressão registra a unidade.</p>
      <ul className="lista-simples">
        {lista.map((u, n) => (
          <li key={u.id}>
            <input value={u.nome} onChange={(ev) => setLista(lista.map((x, m) => (m === n ? { ...x, nome: ev.target.value } : x)))} aria-label="Nome da unidade" maxLength={80} />
            {lista.length > 1 && <button className="discreto pequeno" onClick={() => setLista(lista.filter((_, m) => m !== n))}>Retirar</button>}
          </li>
        ))}
      </ul>
      <span className="botoes">
        <button onClick={() => setLista([...lista, { id: crypto.randomUUID(), nome: 'Nova unidade' }])}>Acrescentar unidade</button>
        <button className="primario" disabled={ocupado} onClick={() => void enviar()}>Salvar unidades</button>
      </span>
    </section>
  )
}

type UsuarioAdmin = Usuario & { ativo: boolean }
function SecaoUsuarios() {
  const { e, avisar, conta } = useApp()
  const [lista, setLista] = useState<UsuarioAdmin[] | null>(null)
  const [editando, setEditando] = useState<(UsuarioAdmin & { senha: string; novo: boolean }) | null>(null)
  const { ocupado, salvar } = useSalvar()
  const carregar = (): void => void api<UsuarioAdmin[]>('GET', '/api/usuarios').then(setLista).catch(() => setLista([]))
  useEffect(carregar, [])
  const enviar = async (ev: FormEvent): Promise<void> => {
    ev.preventDefault()
    if (!editando) return
    const { id, nome, login, perfis, unidades, ativo, senha } = editando
    const r = await salvar(() => api<{ ok: true; contaExistente?: boolean }>('PUT', `/api/usuarios/${id}`, { nome, login, perfis, unidades, ativo, ...(senha ? { senha } : {}) }), 'Pessoa salva.')
    if (r?.contaExistente) avisar('Essa pessoa já tem conta no SomaPrato e passa a ver este restaurante.')
    if (r) { setEditando(null); carregar() }
  }
  return (
    <section className="bloco">
      <h2>Equipe</h2>
      {!lista ? <p>Carregando…</p> : (
        <ul className="lista-usuarios">
          {lista.map((u) => (
            <li key={u.id} className={u.ativo ? '' : 'inativo'}>
              <span className="nome">{u.nome}</span>
              <span className="detalhe">{u.login}</span>
              <span>{u.perfis.map((p) => NOME_PERFIL[p]).join(', ')}{u.ativo ? '' : '. Sem acesso'}</span>
              <button className="discreto pequeno" onClick={() => setEditando({ ...u, senha: '', novo: false })}>Editar</button>
            </li>
          ))}
        </ul>
      )}
      {!editando && <button onClick={() => setEditando({ id: crypto.randomUUID(), nome: '', login: '', perfis: ['operador'], unidades: [], ativo: true, senha: '', novo: true })}>Cadastrar pessoa</button>}
      {editando && (
        <form className="form-usuario" onSubmit={(ev) => void enviar(ev)}>
          <h3>{editando.novo ? 'Nova pessoa' : editando.nome}</h3>
          <div className="campos-linha">
            <Campo rotulo="Nome">{(id) => <input id={id} value={editando.nome} onChange={(ev) => setEditando({ ...editando, nome: ev.target.value })} required maxLength={120} />}</Campo>
            <Campo rotulo="E-mail ou usuário para entrar" ajuda={`E-mail, ou nome@${conta.empresaAtual.apelido} para quem não tem e-mail`}>{(id) => <input id={id} value={editando.login} onChange={(ev) => setEditando({ ...editando, login: ev.target.value })} required minLength={2} maxLength={120} autoComplete="off" />}</Campo>
            <Campo rotulo={editando.novo ? 'Senha' : 'Nova senha'} ajuda={editando.novo ? 'Pelo menos 6 caracteres. Se a pessoa já tem conta no SomaPrato, deixe vazio.' : 'Vazio = mantém a atual.'}>{(id) => <input id={id} type="password" value={editando.senha} onChange={(ev) => setEditando({ ...editando, senha: ev.target.value })} minLength={6} autoComplete="new-password" />}</Campo>
          </div>
          <fieldset className="marcas">
            <legend>Pode</legend>
            <p className="ajuda">Administração faz tudo, menos aprovar a tabela e ajustar valores à mão. Isso é só da RT.</p>
            {PERFIS.map((p) => (
              <label key={p} className="marcar"><input type="checkbox" checked={editando.perfis.includes(p)} onChange={(ev) => setEditando({ ...editando, perfis: ev.target.checked ? [...editando.perfis, p] : editando.perfis.filter((x) => x !== p) })} /> {NOME_PERFIL[p]}</label>
            ))}
          </fieldset>
          {e.unidades.length > 1 && (
            <fieldset className="marcas">
              <legend>Imprime pelas unidades (nenhuma marcada = todas)</legend>
              {e.unidades.map((u) => (
                <label key={u.id} className="marcar"><input type="checkbox" checked={editando.unidades.includes(u.id)} onChange={(ev) => setEditando({ ...editando, unidades: ev.target.checked ? [...editando.unidades, u.id] : editando.unidades.filter((x) => x !== u.id) })} /> {u.nome}</label>
              ))}
            </fieldset>
          )}
          {!editando.novo && <label className="marcar"><input type="checkbox" checked={editando.ativo} onChange={(ev) => setEditando({ ...editando, ativo: ev.target.checked })} /> Pode entrar no app</label>}
          <span className="botoes">
            <button type="button" onClick={() => setEditando(null)}>Cancelar</button>
            <button type="submit" className="primario" disabled={ocupado || !editando.perfis.length}>Salvar</button>
          </span>
        </form>
      )}
    </section>
  )
}

const SECOES: [keyof Modelo['secoes'], string][] = [['nome', 'Nome e peso'], ['lupa', 'Lupa'], ['tabela', 'Tabela'], ['ingredientes', 'Ingredientes'], ['advertencias', 'Advertências'], ['validade', 'Lote e datas']]
function SecaoModelos() {
  const { e, definir } = useApp()
  const [lista, setLista] = useState<Modelo[]>(structuredClone(e.modelos))
  const { ocupado, salvar } = useSalvar()
  const muda = (n: number, m: Partial<Modelo>): void => setLista(lista.map((x, k) => (k === n ? { ...x, ...m } : x)))
  const enviar = async (): Promise<void> => {
    const r = await salvar(() => api<Modelo[]>('PUT', '/api/modelos', lista), 'Modelos salvos.')
    if (r) definir((s) => ({ ...s, modelos: r }))
  }
  return (
    <section className="bloco">
      <h2>Modelos de etiqueta</h2>
      <p className="explica">Tamanho do rolo e o que sai em cada etiqueta. O app escolhe a letra: padrão de 8 pontos se couber, senão a reduzida de 6, senão o modelo linear. Se nada couber, ele avisa em vez de cortar.</p>
      <ul className="lista-modelos">
        {lista.map((m, n) => (
          <li key={m.id}>
            <div className="campos-linha">
              <Campo rotulo="Nome">{(id) => <input id={id} value={m.nome} onChange={(ev) => muda(n, { nome: ev.target.value })} maxLength={80} />}</Campo>
              <Campo rotulo="Largura">{(id) => <Numero id={id} valor={m.larguraMm} mudar={(v) => v && muda(n, { larguraMm: Math.min(210, Math.max(25, v)) })} sufixo="mm" largura="6.5rem" />}</Campo>
              <Campo rotulo="Altura">{(id) => <Numero id={id} valor={m.alturaMm} mudar={(v) => v && muda(n, { alturaMm: Math.min(300, Math.max(15, v)) })} sufixo="mm" largura="6.5rem" />}</Campo>
              <Campo rotulo="Impressora">{() => <Segmentos rotulo="Resolução" valor={String(m.dpi) as '203' | '300'} opcoes={[['203', '203 dpi'], ['300', '300 dpi']]} mudar={(v) => muda(n, { dpi: Number(v) as 203 | 300 })} />}</Campo>
            </div>
            <div className="marcas">
              {SECOES.map(([k, t]) => <label key={k} className="marcar"><input type="checkbox" checked={m.secoes[k]} onChange={(ev) => muda(n, { secoes: { ...m.secoes, [k]: ev.target.checked } })} /> {t}</label>)}
              {lista.length > 1 && <button className="discreto pequeno" onClick={() => setLista(lista.filter((_, k) => k !== n))}>Retirar modelo</button>}
            </div>
          </li>
        ))}
      </ul>
      <span className="botoes">
        <button onClick={() => setLista([...lista, { ...structuredClone(MODELOS_PADRAO[2]!), id: crypto.randomUUID(), nome: 'Novo modelo' }])}>Acrescentar modelo</button>
        <button className="primario" disabled={ocupado} onClick={() => void enviar()}>Salvar modelos</button>
      </span>
    </section>
  )
}
