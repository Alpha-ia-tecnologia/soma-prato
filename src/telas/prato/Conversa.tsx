import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Sugestao } from '../../../shared/busca.ts'
import type { Conversao } from '../../../shared/medidas.ts'
import type { Item, Prato, Unidade } from '../../../shared/tipos.ts'
import { api, enviarArquivo } from '../../api.ts'
import { useApp } from '../../estado.tsx'
import { confirmarRegistro, emGramas, NOME_TIPO, novoItem, resolver, type Escolhido } from './aplicar.ts'
import { useGravador } from './Entrada.tsx'
import { fmt, textoFaltaItem } from './Perguntas.tsx'

type Acao = {
  tipo: 'adicionar' | 'alterar' | 'retirar' | 'rendimento' | 'embalagem' | 'gluten' | 'estadoPrato'
  itemId: string | null; nome: string | null; nomeBusca: string | null; qtd: number | null; unidade: string | null
  estado: 'cru' | 'pronto' | null; liquido: boolean | null; semContaminacao: boolean | null
  conversao: Conversao | null; sugestoes: Sugestao[]
}
type AcaoNaTela = Acao & { chave: string; situacao: 'proposta' | 'aplicada' | 'descartada'; escolha: Escolhido | null }
type Mensagem = { id: string; de: 'usuario' | 'app'; texto: string; registroId?: string; acoes?: AcaoNaTela[] }

const RAPIDOS = [50, 100, 150, 200, 500]

/** RF-13 a RF-15, RF-18: pedir mudanças na receita em texto ou voz. A IA propõe; a pessoa aplica uma por uma. */
export function Conversa({ prato, fechar }: { prato: Prato; fechar: () => void }) {
  const { info, ctx, e, definir, salvarPrato, avisar } = useApp()
  const a = info(prato.id)!.analise
  const atual = useRef(prato)
  atual.current = prato
  const [msgs, setMsgs] = useState<Mensagem[]>([])
  const [texto, setTexto] = useState('')
  const [ocupado, setOcupado] = useState<string | null>(null)
  const gravador = useGravador(90)
  const fim = useRef<HTMLDivElement>(null)
  // Chaves no corpo: no Chrome novo, scrollIntoView devolve uma Promise, e o React a chamaria como limpeza do efeito.
  useEffect(() => { void fim.current?.scrollIntoView({ block: 'nearest' }) }, [msgs])

  const nomeItem = (id: string | null): string => {
    const i = prato.itens.find((x) => x.id === id)
    if (!i) return 'item'
    return (i.ref.tipo === 'ingrediente' ? ctx.ingredientes.get(i.ref.id)?.nome : ctx.pratos.get(i.ref.id)?.nome) ?? 'item'
  }
  // Pendências que se resolvem conversando: as da receita e do prato. Nutrientes de ingrediente ficam na tela do ingrediente.
  const pendItens = a.faltas.filter((f): f is Extract<typeof f, { itemId: string }> => 'itemId' in f)
  const pendentes = [...pendItens.map((f) => `${nomeItem(f.itemId)}: ${textoFaltaItem(f)}`), ...a.faltasPrato.map((f) => f.texto)]
  const proxima = pendItens[0] ?? null
  const proximaPrato = proxima ? null : (a.faltasPrato[0] ?? null)

  const mudaItem = (id: string, m: Partial<Item>): void => {
    const p = structuredClone(atual.current)
    p.itens = p.itens.map((i) => (i.id === id ? { ...i, ...m } : i))
    salvarPrato(p)
  }

  const enviar = async (t: string): Promise<void> => {
    const limpo = t.trim()
    if (!limpo || ocupado) return
    const novas: Mensagem[] = [...msgs, { id: crypto.randomUUID(), de: 'usuario', texto: limpo }]
    setMsgs(novas)
    setTexto('')
    setOcupado('Pensando.')
    try {
      const r = await api<{ registroId: string; resposta: string; acoes: Acao[] }>('POST', '/api/ia/conversa', {
        pratoId: prato.id, pendentes, mensagens: novas.slice(-20).map((m) => ({ de: m.de, texto: m.texto })),
      })
      const acoes = r.acoes.map((x, n): AcaoNaTela => {
        const top = x.sugestoes[0]
        return { ...x, chave: `${r.registroId}-${n}`, situacao: 'proposta', escolha: top && top.pontos >= 0.75 ? { tipo: top.tipo, id: top.id, nome: top.nome } : null }
      })
      setMsgs((m) => [...m, { id: r.registroId, de: 'app', texto: r.resposta, registroId: r.registroId, acoes }])
      if (!acoes.length) void confirmarRegistro(r.registroId, 'descartado', null)
    } catch (err) {
      avisar((err as Error).message, 'erro')
    } finally {
      setOcupado(null)
    }
  }

  const ouvir = async (): Promise<void> => {
    const f = await gravador.parar()
    if (!f) return
    setOcupado('Ouvindo.')
    try {
      const arq = await enviarArquivo(f)
      const r = await api<{ texto: string }>('POST', '/api/ia/transcrever', { arquivoId: arq.id })
      setTexto((t) => (t ? `${t} ${r.texto}` : r.texto))
    } catch (err) {
      avisar((err as Error).message, 'erro')
    } finally {
      setOcupado(null)
    }
  }

  /** Quando todas as ações de uma resposta foram decididas, o registro da IA fica confirmado ou descartado (RF-84). */
  const decidir = (msgId: string, chave: string, situacao: 'aplicada' | 'descartada'): void => {
    setMsgs((ms) => ms.map((m) => {
      if (m.id !== msgId || !m.acoes) return m
      const acoes = m.acoes.map((x) => (x.chave === chave ? { ...x, situacao } : x))
      if (acoes.every((x) => x.situacao !== 'proposta')) {
        const aplicadas = acoes.filter((x) => x.situacao === 'aplicada')
        void confirmarRegistro(m.registroId ?? null, aplicadas.length ? 'confirmado' : 'descartado', aplicadas.map((x) => ({ tipo: x.tipo, itemId: x.itemId, nome: x.escolha?.nome ?? x.nome, qtd: x.qtd, unidade: x.unidade })))
      }
      return { ...m, acoes }
    }))
  }

  const aplicar = async (msgId: string, x: AcaoNaTela): Promise<void> => {
    try {
      const p = structuredClone(atual.current)
      const q = x.conversao
      const unidade = (q?.unidade ?? 'g') as Unidade
      const qtd = q ? q.qtd : x.qtd
      switch (x.tipo) {
        case 'adicionar': {
          if (!x.escolha) throw new Error('Escolha qual ingrediente é.')
          const ref = await resolver(x.escolha, ctx, definir)
          if (atual.current.itens.some((i) => i.ref.id === ref.id)) throw new Error(`${x.escolha.nome} já está na receita. Peça para alterar a quantidade.`)
          p.itens.push(novoItem({ tipo: ref.tipo, id: ref.id }, ctx, ref.ing, qtd, unidade, x.estado))
          break
        }
        case 'alterar':
          p.itens = p.itens.map((i) => (i.id === x.itemId ? { ...i, ...(qtd !== null ? { qtd, unidade: q ? unidade : i.unidade } : {}), ...(x.estado ? { estado: x.estado } : {}) } : i))
          break
        case 'retirar':
          p.itens = p.itens.filter((i) => i.id !== x.itemId)
          break
        case 'rendimento':
        case 'embalagem': {
          const g = x.qtd !== null && x.unidade ? emGramas(x.qtd, x.unidade) : null
          if (!g) throw new Error('Diga o peso em g ou kg, ou o volume em ml ou L.')
          if (x.tipo === 'rendimento') p.pesoFinal = g
          else p.conteudo = g
          break
        }
        case 'gluten':
          p.semContaminacaoGluten = x.semContaminacao
          break
        case 'estadoPrato':
          p.estado = x.liquido ? 'liquido' : 'solido'
          break
      }
      if (!(p.origens ?? []).some((o) => o.registroId === msgId)) {
        p.origens = [...(p.origens ?? []), { arquivoId: null, registroId: msgId, tipo: 'conversa', nome: 'Conversa com a IA', em: new Date().toISOString() }]
      }
      salvarPrato(p)
      decidir(msgId, x.chave, 'aplicada')
    } catch (err) {
      avisar((err as Error).message, 'erro')
    }
  }

  const descreve = (x: AcaoNaTela): string => {
    const quanto = x.qtd !== null ? `${fmt(x.qtd, 3)} ${x.unidade ?? ''}`.trim() : ''
    const conv = x.conversao?.medida ? ` (${fmt(x.conversao.qtd, 1)} ${x.conversao.unidade})` : ''
    switch (x.tipo) {
      case 'adicionar': return `Colocar ${quanto ? `${quanto}${conv} de ` : ''}${x.nome ?? 'ingrediente'}${x.estado ? `, pesado ${x.estado}` : ''}`
      case 'alterar': return `${nomeItem(x.itemId)}: ${[quanto && `${quanto}${conv}`, x.estado && `pesado ${x.estado}`].filter(Boolean).join(', ') || 'sem mudança'}`
      case 'retirar': return `Retirar ${nomeItem(x.itemId)}`
      case 'rendimento': return `Rendimento da receita pronta: ${quanto}`
      case 'embalagem': return `Peso líquido da embalagem: ${quanto}`
      case 'gluten': return x.semContaminacao ? 'A cozinha garante que não há contaminação por glúten' : 'Pode haver contaminação por glúten: o rótulo vai dizer CONTÉM GLÚTEN'
      case 'estadoPrato': return x.liquido ? 'O prato é líquido (medido em ml)' : 'O prato é sólido ou pastoso (medido em g)'
    }
  }

  const itemProximo = proxima ? prato.itens.find((i) => i.id === proxima.itemId) : undefined

  return (
    <section className="conversa" aria-label="Conversa sobre a receita">
      <div className="cabecalho-bloco">
        <h3>Conversar sobre a receita</h3>
        <button className="discreto" onClick={fechar}>Fechar</button>
      </div>

      {(proxima || proximaPrato) && (
        <div className="proxima">
          <p><span className="etiqueta-tipo">Próxima pergunta</span> {proxima ? `${nomeItem(proxima.itemId)}: ${textoFaltaItem(proxima)}` : proximaPrato!.texto}</p>
          {proxima?.tipo === 'qtd' && itemProximo && (
            <div className="botoes">
              {RAPIDOS.map((v) => <button key={v} className="pequeno" onClick={() => mudaItem(itemProximo.id, { qtd: v })}>{v} {itemProximo.unidade}</button>)}
            </div>
          )}
          {proxima?.tipo === 'estado' && itemProximo && (
            <div className="botoes">
              <button className="pequeno" onClick={() => mudaItem(itemProximo.id, { estado: 'cru' })}>Pesado cru</button>
              <button className="pequeno" onClick={() => mudaItem(itemProximo.id, { estado: 'pronto' })}>Pesado pronto</button>
            </div>
          )}
          {proximaPrato?.tipo === 'gluten' && (
            <div className="botoes">
              <button className="pequeno" onClick={() => salvarPrato({ ...structuredClone(atual.current), semContaminacaoGluten: true })}>Garante, sem contaminação</button>
              <button className="pequeno" onClick={() => salvarPrato({ ...structuredClone(atual.current), semContaminacaoGluten: false })}>Não garante</button>
            </div>
          )}
        </div>
      )}

      {msgs.length > 0 && (
        <ol className="mensagens">
          {msgs.map((m) => (
            <li key={m.id} className={`mensagem ${m.de}`}>
              <p>{m.texto}</p>
              {m.acoes?.map((x) => (
                <div key={x.chave} className={`acao ${x.situacao}`}>
                  <p className="acao-texto">{descreve(x)}</p>
                  {x.tipo === 'adicionar' && x.situacao === 'proposta' && (
                    <div className="sugestoes" role="group" aria-label={`Qual é ${x.nome ?? 'o ingrediente'}`}>
                      {x.sugestoes.map((s) => (
                        <button key={`${s.tipo}${s.id}`} className="sugestao" aria-pressed={x.escolha?.id === s.id && x.escolha.tipo === s.tipo}
                          onClick={() => setMsgs((ms) => ms.map((mm) => (mm.id === m.id ? { ...mm, acoes: mm.acoes!.map((y) => (y.chave === x.chave ? { ...y, escolha: { tipo: s.tipo, id: s.id, nome: s.nome } } : y)) } : mm)))}>
                          {s.nome}<span>{NOME_TIPO[s.tipo]}</span>
                        </button>
                      ))}
                      {!x.sugestoes.length && <span className="falta-texto">Nada parecido na base. Use a busca da receita.</span>}
                    </div>
                  )}
                  {x.situacao === 'proposta' ? (
                    <div className="botoes">
                      <button className="primario pequeno" disabled={x.tipo === 'adicionar' && !x.escolha} onClick={() => void aplicar(m.id, x)}>Aplicar</button>
                      <button className="discreto pequeno" onClick={() => decidir(m.id, x.chave, 'descartada')}>Descartar</button>
                    </div>
                  ) : <span className="acao-situacao">{x.situacao === 'aplicada' ? 'Aplicada' : 'Descartada'}</span>}
                </div>
              ))}
            </li>
          ))}
          {ocupado && <li className="mensagem app" role="status"><p className="entrada-status"><span className="girando" aria-hidden="true" />{ocupado}</p></li>}
        </ol>
      )}
      <div ref={fim} />

      <form className="conversa-form" onSubmit={(ev: FormEvent) => { ev.preventDefault(); void enviar(texto) }}>
        <input value={texto} onChange={(ev) => setTexto(ev.target.value)} placeholder="Ex.: troca o leite por 300 ml de leite desnatado" aria-label="Mensagem" disabled={Boolean(ocupado) || gravador.gravando} maxLength={2000} />
        {e.recursos.transcricao && (gravador.gravando
          ? <button type="button" className="gravando-botao" onClick={() => void ouvir()}><span className="ponto-gravando" aria-hidden="true" />Parar ({gravador.segundos}s)</button>
          : <button type="button" disabled={Boolean(ocupado)} onClick={() => void gravador.iniciar().catch((err: Error) => avisar(err.message, 'erro'))}>Falar</button>)}
        <button type="submit" className="primario" disabled={!texto.trim() || Boolean(ocupado)}>Enviar</button>
      </form>
      <p className="ajuda">A IA só mexe na receita: quantidades, itens, rendimento e embalagem. Valores nutricionais, preços e alergênicos se mudam nas telas próprias.</p>
    </section>
  )
}
