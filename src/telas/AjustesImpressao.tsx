import { useCallback, useEffect, useRef, useState } from 'react'
import { novaImpressora, type Impressora } from '../../shared/impressora.ts'
import { api } from '../api.ts'
import { useApp } from '../estado.tsx'
import { Campo, dataHora, Numero, Segmentos } from '../ui.tsx'
import { SeloImpressora } from './Impressao.tsx'

type Descoberta = { conexao: 'rede' | 'sistema'; endereco: string; nome: string; modelo: string | null }
type Agente = { id: string; nome: string; criado: string; vistoEm: string | null; online: boolean; versao: string | null; sistema: string | null; descobertas: Descoberta[]; buscando: boolean }

/** RF-56 a RF-59, RF-62: agentes de impressão e cadastro das impressoras. */
export function SecaoImpressao() {
  const { e, definir, avisar } = useApp()
  const [lista, setLista] = useState<Impressora[]>(structuredClone(e.impressoras))
  const [agentes, setAgentes] = useState<Agente[] | null>(null)
  const [novoToken, setNovoToken] = useState<{ nome: string; token: string } | null>(null)
  const [nomeAgente, setNomeAgente] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const ref = useRef<HTMLElement>(null)
  const alterada = JSON.stringify(lista) !== JSON.stringify(e.impressoras)

  useEffect(() => { if (location.hash.includes('impressoras')) ref.current?.scrollIntoView() }, [])
  const lerAgentes = useCallback(() => api<Agente[]>('GET', '/api/agentes').then(setAgentes).catch(() => {}), [])
  useEffect(() => { void lerAgentes() }, [lerAgentes])
  // Enquanto um agente procura impressoras, a lista se atualiza sozinha.
  useEffect(() => {
    if (!agentes?.some((a) => a.buscando)) return
    const t = setInterval(() => void lerAgentes(), 2000)
    return () => clearInterval(t)
  }, [agentes, lerAgentes])

  const muda = (n: number, m: Partial<Impressora>): void => setLista(lista.map((x, k) => (k === n ? { ...x, ...m } : x)))
  const tentar = async (f: () => Promise<unknown>, ok?: string): Promise<boolean> => {
    setOcupado(true)
    try {
      await f()
      if (ok) avisar(ok)
      return true
    } catch (err) {
      avisar((err as Error).message, 'erro')
      return false
    } finally {
      setOcupado(false)
    }
  }
  const salvar = (): Promise<boolean> => tentar(async () => {
    const r = await api<Impressora[]>('PUT', '/api/impressoras', lista)
    definir((s) => ({ ...s, impressoras: r }))
    setLista(structuredClone(r))
  }, 'Impressoras salvas.')
  const criarAgente = (): Promise<boolean> => tentar(async () => {
    const r = await api<{ id: string; nome: string; token: string }>('POST', '/api/agentes', { nome: nomeAgente.trim() || 'Computador da cozinha' })
    setNovoToken({ nome: r.nome, token: r.token })
    setNomeAgente('')
    await lerAgentes()
  })
  const cadastrar = (a: Agente, d: Descoberta): void => {
    const imp = novaImpressora(crypto.randomUUID())
    setLista([...lista, {
      ...imp, nome: d.nome.slice(0, 80), conexao: d.conexao, endereco: d.endereco, agenteId: a.id,
      marca: d.conexao === 'rede' ? 'Zebra' : '', modelo: d.modelo ?? '', unidadeId: e.unidades.length === 1 ? e.unidades[0]!.id : null,
    }])
    avisar('Impressora acrescentada abaixo. Confira o tamanho do rolo e salve.')
  }

  return (
    <section className="bloco" id="impressoras" ref={ref}>
      <h2>Impressoras</h2>
      <p className="explica">As etiquetas saem pelo agente de impressão, um programa que roda no computador ligado às impressoras e busca as etiquetas neste app. Zebra na rede mostra o estado (sem etiqueta, tampa aberta, sem ribbon); impressoras pela fila do sistema recebem, mas não informam se imprimiram.</p>

      <h3>Agentes de impressão</h3>
      {agentes === null ? <p>Carregando…</p> : !agentes.length ? <p className="vazio-curto">Nenhum agente ainda. Crie um para o computador da cozinha.</p> : (
        <ul className="lista-agentes">
          {agentes.map((a) => {
            const cadastradas = new Set(lista.filter((i) => i.agenteId === a.id).map((i) => i.endereco))
            const novas = a.descobertas.filter((d) => !cadastradas.has(d.endereco))
            return (
              <li key={a.id}>
                <div className="impressora-topo">
                  <div>
                    <h3 className="nome-agente">{a.nome}</h3>
                    <p className="legenda">{a.online ? `Conectado${a.sistema ? `, ${a.sistema}` : ''}` : a.vistoEm ? `Sem contato desde ${dataHora(a.vistoEm)}` : 'Ainda não conectou. Rode o agente nesse computador.'}</p>
                  </div>
                  <span className={`selo-impressora ${a.online ? 'ok' : 'fora'}`}>{a.online ? 'Online' : 'Offline'}</span>
                </div>
                <div className="botoes">
                  <button className="pequeno" disabled={!a.online || a.buscando} onClick={() => void tentar(async () => { await api('POST', `/api/agentes/${a.id}/descobrir`); await lerAgentes() })}>{a.buscando ? 'Procurando…' : 'Procurar impressoras'}</button>
                  <button className="pequeno discreto" onClick={() => { if (confirm(`Remover "${a.nome}"? O token dele deixa de funcionar e as impressoras dele ficam sem agente.`)) void tentar(async () => { await api('DELETE', `/api/agentes/${a.id}`); setLista(lista.map((i) => (i.agenteId === a.id ? { ...i, agenteId: null } : i))); definir((s) => ({ ...s, impressoras: s.impressoras.map((i) => (i.agenteId === a.id ? { ...i, agenteId: null } : i)) })); await lerAgentes() }, 'Agente removido.') }}>Remover</button>
                </div>
                {novas.length > 0 && (
                  <ul className="descobertas">
                    {novas.map((d) => (
                      <li key={d.endereco}>
                        <span>{d.nome} <span className="legenda">{d.conexao === 'rede' ? `na rede, ${d.endereco}` : 'fila do sistema'}</span></span>
                        <button className="pequeno" onClick={() => cadastrar(a, d)}>Cadastrar</button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {novoToken ? (
        <div className="token-agente">
          <h3 className="titulo-token">Agente "{novoToken.nome}" criado</h3>
          <p>Este código aparece só agora. No computador das impressoras, dentro da pasta do app, crie um arquivo <code>.env</code> com:</p>
          <pre>{`AGENTE_SERVIDOR=${location.origin}\nAGENTE_TOKEN=${novoToken.token}`}</pre>
          <p>e rode <code>npm run agente</code>. Deixe a janela aberta enquanto a cozinha imprime.</p>
          <div className="botoes">
            <button className="pequeno" onClick={() => void navigator.clipboard?.writeText(`AGENTE_SERVIDOR=${location.origin}\nAGENTE_TOKEN=${novoToken.token}\n`).then(() => avisar('Copiado.'))}>Copiar</button>
            <button className="pequeno discreto" onClick={() => setNovoToken(null)}>Já copiei</button>
          </div>
        </div>
      ) : (
        <div className="em-linha">
          <input value={nomeAgente} onChange={(ev) => setNomeAgente(ev.target.value)} placeholder="Computador da cozinha" aria-label="Nome do computador" maxLength={80} />
          <button disabled={ocupado} onClick={() => void criarAgente()}>Criar agente</button>
        </div>
      )}

      <h3>Impressoras cadastradas</h3>
      {!lista.length && <p className="vazio-curto">Nenhuma ainda. Use "Procurar impressoras" num agente conectado, ou acrescente à mão.</p>}
      <ul className="lista-modelos">
        {lista.map((imp, n) => {
          const salva = e.impressoras.find((x) => x.id === imp.id)
          return (
            <li key={imp.id}>
              <div className="impressora-topo">
                <Campo rotulo="Nome">{(id) => <input id={id} value={imp.nome} onChange={(ev) => muda(n, { nome: ev.target.value })} maxLength={80} />}</Campo>
                {salva && <SeloImpressora estado={e.estadoImpressoras[imp.id]} />}
              </div>
              <div className="campos-linha">
                <Campo rotulo="Marca">{(id) => <input id={id} value={imp.marca} onChange={(ev) => muda(n, { marca: ev.target.value })} maxLength={60} />}</Campo>
                <Campo rotulo="Modelo">{(id) => <input id={id} value={imp.modelo} onChange={(ev) => muda(n, { modelo: ev.target.value })} maxLength={60} placeholder="ZD220" />}</Campo>
                {e.unidades.length > 1 && (
                  <Campo rotulo="Unidade">{(id) => (
                    <select id={id} value={imp.unidadeId ?? ''} onChange={(ev) => muda(n, { unidadeId: ev.target.value || null })}>
                      <option value="">Todas</option>
                      {e.unidades.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
                    </select>
                  )}</Campo>
                )}
              </div>
              <div className="campos-linha">
                <Campo rotulo="Ligada">{() => <Segmentos rotulo="Conexão" valor={imp.conexao} opcoes={[['rede', 'Na rede (Zebra)'], ['sistema', 'Fila do sistema']]} mudar={(v) => muda(n, { conexao: v })} />}</Campo>
                <Campo rotulo={imp.conexao === 'rede' ? 'Endereço IP' : 'Nome da fila'} ajuda={imp.conexao === 'rede' ? 'Porta 9100 se não disser outra.' : 'Como aparece nas impressoras do computador.'}>
                  {(id) => <input id={id} value={imp.endereco} onChange={(ev) => muda(n, { endereco: ev.target.value })} maxLength={120} placeholder={imp.conexao === 'rede' ? '192.168.0.50' : 'Zebra_ZD220'} />}
                </Campo>
                <Campo rotulo="Agente">{(id) => (
                  <select id={id} value={imp.agenteId ?? ''} onChange={(ev) => muda(n, { agenteId: ev.target.value || null })} className={imp.agenteId ? '' : 'falta'}>
                    <option value="">Escolha</option>
                    {(agentes ?? []).map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
                  </select>
                )}</Campo>
              </div>
              <div className="campos-linha">
                <Campo rotulo="Rolo, largura">{(id) => <Numero id={id} valor={imp.larguraMm} mudar={(v) => v && muda(n, { larguraMm: Math.min(220, Math.max(20, v)) })} sufixo="mm" largura="6.5rem" />}</Campo>
                <Campo rotulo="Altura">{(id) => <Numero id={id} valor={imp.alturaMm} mudar={(v) => v && muda(n, { alturaMm: Math.min(400, Math.max(10, v)) })} sufixo="mm" largura="6.5rem" />}</Campo>
                <Campo rotulo="Espaço entre etiquetas">{(id) => <Numero id={id} valor={imp.espacoMm} mudar={(v) => muda(n, { espacoMm: Math.min(20, Math.max(0, v ?? 0)) })} sufixo="mm" largura="6rem" />}</Campo>
                <Campo rotulo="Resolução">{() => <Segmentos rotulo="Resolução" valor={String(imp.dpi) as '203' | '300'} opcoes={[['203', '203 dpi'], ['300', '300 dpi']]} mudar={(v) => muda(n, { dpi: Number(v) as 203 | 300 })} />}</Campo>
                <Campo rotulo="Imprime com">{() => <Segmentos rotulo="Método" valor={imp.metodo} opcoes={[['termica', 'Térmica direta'], ['ribbon', 'Ribbon']]} mudar={(v) => muda(n, { metodo: v })} />}</Campo>
              </div>
              <details className="ajuste-fino">
                <summary>Ajuste fino: escuridão e posição</summary>
                <div className="campos-linha">
                  <Campo rotulo="Escuridão" ajuda="0 a 30. Suba se a letra sair clara.">{(id) => <Numero id={id} valor={imp.escuridao} mudar={(v) => muda(n, { escuridao: Math.min(30, Math.max(0, Math.round(v ?? 15))) })} casas={0} largura="5.5rem" />}</Campo>
                  <Campo rotulo="Mover para a direita" ajuda="Negativo vai para a esquerda.">{(id) => <Numero id={id} valor={imp.deslocamentoXMm} mudar={(v) => muda(n, { deslocamentoXMm: Math.min(20, Math.max(-20, v ?? 0)) })} sufixo="mm" largura="6.5rem" />}</Campo>
                  <Campo rotulo="Mover para baixo" ajuda="Negativo sobe.">{(id) => <Numero id={id} valor={imp.deslocamentoYMm} mudar={(v) => muda(n, { deslocamentoYMm: Math.min(20, Math.max(-20, v ?? 0)) })} sufixo="mm" largura="6.5rem" />}</Campo>
                </div>
              </details>
              <fieldset className="marcas">
                <legend className="ajuda">Impressora padrão para:</legend>
                {e.modelos.map((m) => <label key={m.id} className="marcar"><input type="checkbox" checked={imp.modelosPadrao.includes(m.id)} onChange={(ev) => muda(n, { modelosPadrao: ev.target.checked ? [...imp.modelosPadrao, m.id] : imp.modelosPadrao.filter((x) => x !== m.id) })} /> {m.nome}</label>)}
              </fieldset>
              <div className="botoes">
                <label className="marcar"><input type="checkbox" checked={imp.ativa} onChange={(ev) => muda(n, { ativa: ev.target.checked })} /> Em uso</label>
                {salva && !alterada && <button className="pequeno" disabled={ocupado} onClick={() => void tentar(() => api('POST', `/api/impressoras/${imp.id}/teste`), 'Etiqueta de teste na fila. Veja se a moldura saiu inteira e a cruz no centro.')}>Etiqueta de teste</button>}
                {salva && !alterada && imp.conexao === 'rede' && <button className="pequeno" disabled={ocupado} onClick={() => void tentar(() => api('POST', `/api/impressoras/${imp.id}/calibrar`), 'Calibração enviada.')}>Calibrar o sensor</button>}
                <button className="discreto pequeno" onClick={() => setLista(lista.filter((_, k) => k !== n))}>Retirar</button>
              </div>
            </li>
          )
        })}
      </ul>
      <span className="botoes">
        <button onClick={() => setLista([...lista, { ...novaImpressora(crypto.randomUUID()), agenteId: agentes?.length === 1 ? agentes[0]!.id : null }])}>Acrescentar à mão</button>
        <button className="primario" disabled={ocupado || !alterada} onClick={() => void salvar()}>Salvar impressoras</button>
        {alterada && lista.length > 0 && <span className="ajuda">Salve antes de mandar a etiqueta de teste.</span>}
      </span>
    </section>
  )
}
