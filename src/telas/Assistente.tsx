import { useEffect, useMemo, useRef, useState } from 'react'
import {
  chavePergunta, colocarNoCardapio, montarPrato, NOVO, perguntas, precosParaGravar, respostasVazias,
  type ItemConferido, type Opcao, type Pergunta, type PrecoResposta, type Respostas,
} from '../../shared/assistente.ts'
import { novoCardapio, TIPOS_CARDAPIO, type Cardapio, type TipoCardapio } from '../../shared/cardapio.ts'
import { numero } from '../../shared/arredondar.ts'
import { PORCOES, PRATO_PRONTO } from '../../shared/norma.ts'
import { EDITA_FICHA, MEXE_NO_PRECO, novoPrato, unidadeGrande, UNIDADES, type Ingrediente, type Unidade } from '../../shared/tipos.ts'
import { api, enviarArquivo } from '../api.ts'
import { ir } from '../App.tsx'
import { useApp, type Doc } from '../estado.tsx'
import { Numero, Segmentos } from '../ui.tsx'
import { codigoNovo } from './Cardapios.tsx'
import { confirmarRegistro, emGramas, rascunhoDe, resolver, type Leitura, type Rascunho } from './prato/aplicar.ts'
import { Buscador } from './prato/Buscador.tsx'
import { ListaConferencia, useGravador } from './prato/Entrada.tsx'
import { hoje } from './prato/Perguntas.tsx'

const OPCOES: [Opcao, string, string][] = [
  ['ficha', 'Ficha técnica', 'Receita, rendimento e porção. A tabela nutricional sai dela.'],
  ['preco', 'Precificação', 'Preço de compra dos ingredientes, outros custos e a meta de CMV.'],
  ['cardapio', 'Cardápio', 'Em qual cardápio e em qual seção o prato entra.'],
]
const TACO = 'taco:'
const grupos = [...new Set(PORCOES.map((p) => p.grupo))]
const brl = (v: number): string => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const uuid = (): string => crypto.randomUUID()

type CardapioDoc = Doc<Cardapio>

/** Assistente de nova ficha: perguntas fixas, uma por vez, e no fim um resumo para conferir antes de criar. */
export function TelaAssistente() {
  const { ctx, pode, salvarPrato, salvarIngrediente, definir, avisar } = useApp()
  const id = useRef(uuid()).current
  const [opcoes, setOpcoes] = useState<Opcao[]>([])
  const [comecou, setComecou] = useState(false)
  const [r, setR] = useState<Respostas>(() => respostasVazias())
  const [indice, setIndice] = useState(0)
  const [rs, setRs] = useState<Rascunho[]>([])
  const [registroId, setRegistroId] = useState<string | null>(null)
  const [cardapios, setCardapios] = useState<CardapioDoc[] | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const fim = useRef<HTMLDivElement>(null)

  const permitido: Record<Opcao, string | null> = {
    ficha: pode(...EDITA_FICHA) ? null : 'Seu perfil não cria ficha técnica.',
    preco: pode(...MEXE_NO_PRECO) ? null : 'Seu perfil não mexe no preço.',
    cardapio: pode('rt', 'gestor', 'admin') ? null : 'Seu perfil não edita cardápios.',
  }
  const lista = useMemo(() => perguntas(opcoes, r, ctx), [opcoes, r, ctx])
  const atual: Pergunta | null = lista[indice] ?? null
  const mudar = (m: Partial<Respostas>): void => setR((x) => ({ ...x, ...m }))
  const seguir = (m: Partial<Respostas> = {}): void => { mudar(m); setIndice((i) => i + 1) }

  // Chaves no corpo: no Chrome novo, scrollIntoView devolve uma Promise, e o React a chamaria como limpeza do efeito.
  useEffect(() => { void fim.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [indice, comecou])
  useEffect(() => {
    if (!opcoes.includes('cardapio') || cardapios) return
    api<CardapioDoc[]>('GET', '/api/cardapios').then(setCardapios).catch(() => setCardapios([]))
  }, [opcoes, cardapios])

  const manual = (): void => {
    const p = novoPrato(uuid(), 'Novo prato', PRATO_PRONTO, 'prato')
    salvarPrato(p)
    ir('prato', p.id)
  }

  if (!comecou) {
    return (
      <div className="pagina pagina-estreita assistente">
        <h1>Nova ficha</h1>
        <p className="explica">O app faz as perguntas, uma por vez. No fim você confere tudo antes de criar.</p>
        <fieldset className="bloco escolhas">
          <legend>O que você quer gerar?</legend>
          {OPCOES.map(([o, nome, ajuda]) => (
            <label key={o} className={`marcar escolha${permitido[o] ? ' desligada' : ''}`}>
              <input type="checkbox" disabled={Boolean(permitido[o])} checked={opcoes.includes(o)}
                onChange={(ev) => setOpcoes((x) => (ev.target.checked ? [...x, o] : x.filter((y) => y !== o)))} />
              <span><span className="escolha-nome">{nome}</span><span className="ajuda">{permitido[o] ?? ajuda}</span></span>
            </label>
          ))}
        </fieldset>
        <div className="botoes">
          <button className="primario" disabled={!opcoes.length} onClick={() => setComecou(true)}>Começar</button>
          {pode(...EDITA_FICHA) && <button className="discreto" onClick={manual}>Preencher manualmente</button>}
        </div>
      </div>
    )
  }

  const criar = async (): Promise<void> => {
    setOcupado('Criando…')
    try {
      // Alimentos da TACO escolhidos viram ingredientes da casa, um por alimento.
      const ids = new Map<string, string>()
      const novos = new Map<string, Ingrediente>()
      for (const i of r.itens) {
        if (!i.ref.id.startsWith(TACO) || ids.has(i.ref.id)) continue
        const ref = await resolver({ tipo: 'taco', id: i.ref.id.slice(TACO.length), nome: i.nome }, ctx, definir)
        ids.set(i.ref.id, ref.id)
        if (ref.ing) novos.set(ref.id, ref.ing)
      }
      const real = (x: string): string => ids.get(x) ?? x
      const rr: Respostas = {
        ...r,
        itens: r.itens.map((i) => ({ ...i, ref: { ...i.ref, id: real(i.ref.id) } })),
        precos: Object.fromEntries(Object.entries(r.precos).map(([k, p]) => [real(k), p === 'pular' ? p : { ...p, ingredienteId: real(p.ingredienteId) }])),
      }
      for (const { ingredienteId, preco } of precosParaGravar(rr, hoje(), uuid)) {
        const ing = novos.get(ingredienteId) ?? ctx.ingredientes.get(ingredienteId)
        if (!ing) continue
        const atualizado = { ...ing, precos: [...ing.precos, preco] }
        novos.set(ingredienteId, atualizado)
        salvarIngrediente(atualizado)
      }
      const base = rr.pratoExistente ? ctx.pratos.get(rr.pratoExistente) ?? null : null
      const pratoId = base?.id ?? id
      if (opcoes.includes('ficha') || opcoes.includes('preco')) {
        const p = montarPrato(id, opcoes, rr, base, uuid)
        if (!base && registroId) p.origens = [{ arquivoId: null, registroId, tipo: 'texto', nome: 'Assistente de nova ficha', em: new Date().toISOString() }]
        salvarPrato(p)
      }
      let cardapioId: string | null = null
      if (opcoes.includes('cardapio') && rr.cardapio) {
        const doc = cardapios?.find((c) => c.dados.id === rr.cardapio!.cardapioId)
        const c = doc ? doc.dados : novoCardapio(uuid(), codigoNovo(), rr.cardapio.tipoNovo, 'a4')
        const n = colocarNoCardapio(c, pratoId, rr.cardapio.secaoId, rr.cardapio.secaoNova, uuid)
        await api('PUT', `/api/cardapios/${n.id}`, { dados: n, rev: doc?.rev ?? 0 })
        cardapioId = n.id
      }
      await confirmarRegistro(registroId, 'confirmado', { assistente: opcoes })
      avisar(opcoes.includes('ficha') ? 'Ficha criada. Confira as perguntas que faltarem.' : 'Pronto, salvo.')
      if (opcoes.includes('ficha') || opcoes.includes('preco')) ir('prato', pratoId, opcoes.includes('preco') && !opcoes.includes('ficha') ? 'preco' : '')
      else ir('cardapios', 'editar', cardapioId!)
    } catch (err) {
      avisar((err as Error).message, 'erro')
    } finally {
      setOcupado(null)
    }
  }

  const ctxPergunta = { r, mudar, seguir, rs, setRs, registroId, setRegistroId, id, cardapios }

  return (
    <div className="pagina pagina-estreita assistente">
      <div className="cabecalho-bloco">
        <h1>Nova ficha</h1>
        <button className="discreto" onClick={() => { setComecou(false); setIndice(0) }}>Mudar o que gerar</button>
      </div>
      {atual && <ol className="conversa-assistente">
        {lista.slice(0, Math.min(indice, lista.length)).map((p, n) => (
          <li key={chavePergunta(p)} className="par">
            <p className="balao app">{textoPergunta(p)}</p>
            <button className="balao pessoa" onClick={() => setIndice(n)} aria-label={`Mudar a resposta: ${textoPergunta(p)}`}>
              {resumo(p, r, ctx, cardapios)}
            </button>
          </li>
        ))}
      </ol>}
      {atual ? (
        <div className="pergunta-atual" key={chavePergunta(atual)}>
          <p className="balao app">{textoPergunta(atual)}</p>
          <Resposta p={atual} {...ctxPergunta} />
          {indice > 0 && <button className="discreto voltar" onClick={() => setIndice((i) => i - 1)}>Voltar</button>}
        </div>
      ) : (
        <section className="bloco confira" aria-label="Confira">
          <h2>Confira</h2>
          <dl>
            {lista.map((p, n) => (
              <div key={chavePergunta(p)} className="linha-confira">
                <dt>{textoPergunta(p)}</dt>
                <dd><button className="link" onClick={() => setIndice(n)}>{resumo(p, r, ctx, cardapios)}</button></dd>
              </div>
            ))}
          </dl>
          {opcoes.includes('cardapio') && <p className="ajuda">O prato aparece no cardápio depois que o RT aprovar a tabela e o gestor validar o preço.</p>}
          <div className="botoes">
            <button className="primario" disabled={Boolean(ocupado)} onClick={() => void criar()}>{ocupado ?? 'Criar'}</button>
            <button className="discreto" disabled={Boolean(ocupado)} onClick={() => setIndice(Math.max(0, lista.length - 1))}>Voltar e corrigir</button>
          </div>
        </section>
      )}
      <div ref={fim} />
    </div>
  )
}

function textoPergunta(p: Pergunta): string {
  switch (p.id) {
    case 'prato': return 'Para qual prato?'
    case 'nome': return 'Qual é o nome do prato?'
    case 'estado': return 'O prato é sólido ou líquido?'
    case 'ingredientes': return 'Quais são os ingredientes e as quantidades da receita inteira?'
    case 'pesoFinal': return 'Quanto pesa a receita pronta?'
    case 'embalagem': return 'Como o prato é vendido?'
    case 'porcao': return 'Que tipo de alimento é, para a porção da tabela?'
    case 'preco': return `Quanto você paga por ${p.nome}?`
    case 'extras': return 'Tem outros custos por embalagem? Embalagem, etiqueta, talheres...'
    case 'cmv': return 'Qual a meta de CMV e o preço que você já pratica?'
    case 'cardapio': return 'Em qual cardápio o prato entra?'
  }
}

function resumo(p: Pergunta, r: Respostas, ctx: ReturnType<typeof useApp>['ctx'], cardapios: CardapioDoc[] | null): string {
  const un = r.estado === 'liquido' ? 'ml' : 'g'
  switch (p.id) {
    case 'prato': return (r.pratoExistente && ctx.pratos.get(r.pratoExistente)?.nome) || 'Nenhum'
    case 'nome': return r.nome || 'Sem nome'
    case 'estado': return r.estado === 'liquido' ? 'Líquido' : 'Sólido ou pastoso'
    case 'ingredientes': return r.itens.length ? r.itens.map((i) => `${i.nome} ${i.qtd === null ? '' : `${numero(i.qtd, 3)} ${i.unidade}`}`.trim()).join(', ') : 'Nenhum'
    case 'pesoFinal': return r.pesoFinal ? `${numero(r.pesoFinal, 0)} ${un}` : 'Não pesei'
    case 'embalagem': return r.conteudo ? `Embalagens de ${numero(r.conteudo, 0)} ${un}` : 'A receita inteira numa embalagem'
    case 'porcao': { const x = PORCOES.find((y) => y.id === r.porcaoRef); return x ? `${x.nome} (${numero(x.qtd)} ${x.un})` : 'Pratos preparados' }
    case 'preco': {
      const x = r.precos[p.ingredienteId]
      return !x || x === 'pular' ? 'Pulei' : `${brl(x.valor)} por ${numero(x.tamanho, 3)} ${x.unidade}${x.fornecedor ? `, ${x.fornecedor}` : ''}`
    }
    case 'extras': return r.extras.length ? r.extras.map((x) => `${x.nome} ${brl(x.custo)}`).join(', ') : 'Nenhum'
    case 'cmv': return `${r.cmvAlvo === null ? 'CMV padrão da empresa' : `CMV ${numero(r.cmvAlvo * 100, 1)}%`}${r.praticado ? `, pratica ${brl(r.praticado)}` : ''}`
    case 'cardapio': {
      const c = r.cardapio
      if (!c) return 'Nenhum'
      const doc = cardapios?.find((x) => x.dados.id === c.cardapioId)
      const nome = doc ? doc.dados.nome : `Novo: ${TIPOS_CARDAPIO.find((t) => t[0] === c.tipoNovo)![1]}`
      const secao = c.secaoId === NOVO ? c.secaoNova || 'Pratos' : doc?.dados.secoes.find((s) => s.id === c.secaoId)?.titulo ?? 'Pratos'
      return `${nome}, seção ${secao}`
    }
  }
}

type PropsResposta = {
  p: Pergunta; r: Respostas; mudar: (m: Partial<Respostas>) => void; seguir: (m?: Partial<Respostas>) => void
  rs: Rascunho[]; setRs: React.Dispatch<React.SetStateAction<Rascunho[]>>
  registroId: string | null; setRegistroId: (id: string) => void; id: string; cardapios: CardapioDoc[] | null
}

function Resposta(props: PropsResposta) {
  const { p, r, mudar, seguir } = props
  const { ctx, e } = useApp()
  const un = r.estado === 'liquido' ? 'ml' : 'g'
  switch (p.id) {
    case 'prato': {
      const pratos = [...ctx.pratos.values()].filter((x) => x.tipo === 'prato' && !x.arquivado).sort((a, b) => a.nome.localeCompare(b.nome))
      if (!pratos.length) return <p className="vazio-curto">Ainda não há fichas. Volte e marque Ficha técnica.</p>
      return (
        <div className="resposta">
          <select aria-label="Prato" value={r.pratoExistente ?? ''} onChange={(ev) => mudar({ pratoExistente: ev.target.value || null })}>
            <option value="">Escolha o prato</option>
            {pratos.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
          </select>
          <button className="primario" disabled={!r.pratoExistente} onClick={() => seguir()}>Próxima</button>
        </div>
      )
    }
    case 'nome': return <RespostaTexto inicial={r.nome} rotulo="Nome do prato" exemplo="Ex.: Frango xadrez" ok={(t) => seguir({ nome: t })} />
    case 'estado':
      return (
        <div className="resposta botoes">
          <button className={r.estado === 'solido' ? 'primario' : ''} onClick={() => seguir({ estado: 'solido' })}>Sólido ou pastoso</button>
          <button className={r.estado === 'liquido' ? 'primario' : ''} onClick={() => seguir({ estado: 'liquido' })}>Líquido</button>
        </div>
      )
    case 'ingredientes': return <RespostaIngredientes {...props} />
    case 'pesoFinal': return <RespostaNumero inicial={r.pesoFinal} sufixo={un} rotulo="Peso da receita pronta" ajuda="Pese a comida pronta, sem a panela." pular="Não pesei" ok={(v) => seguir({ pesoFinal: v })} />
    case 'embalagem': return <RespostaEmbalagem r={r} un={un} ok={(v) => seguir({ conteudo: v })} />
    case 'porcao':
      return (
        <div className="resposta">
          <select aria-label="Tipo de alimento" value={r.porcaoRef} onChange={(ev) => mudar({ porcaoRef: ev.target.value })}>
            {grupos.map((g) => <optgroup key={g} label={g}>{PORCOES.filter((x) => x.grupo === g).map((x) => <option key={x.id} value={x.id}>{x.nome} ({numero(x.qtd)} {x.un})</option>)}</optgroup>)}
          </select>
          <button className="primario" onClick={() => seguir()}>Próxima</button>
        </div>
      )
    case 'preco': return <RespostaPreco ingredienteId={p.ingredienteId} r={r} ok={(v) => seguir({ precos: { ...r.precos, [p.ingredienteId]: v } })} />
    case 'extras': return <RespostaExtras inicial={r.extras} ok={(v) => seguir({ extras: v })} />
    case 'cmv': return <RespostaCmv r={r} padrao={e.empresa.cmvPadrao} ok={(cmvAlvo, praticado) => seguir({ cmvAlvo, praticado })} />
    case 'cardapio': return <RespostaCardapio r={r} cardapios={props.cardapios} ok={(c) => seguir({ cardapio: c })} />
  }
}

/** Campo de texto com ditado por voz quando a transcrição está ligada. */
function useDitado(juntar: (t: string) => void) {
  const { e, avisar } = useApp()
  const gravador = useGravador(120)
  const [ouvindo, setOuvindo] = useState(false)
  const parar = async (): Promise<void> => {
    const f = await gravador.parar()
    if (!f) return
    setOuvindo(true)
    try {
      const arq = await enviarArquivo(f)
      const { texto } = await api<{ texto: string }>('POST', '/api/ia/transcrever', { arquivoId: arq.id })
      juntar(texto)
    } catch (err) {
      avisar((err as Error).message, 'erro')
    } finally {
      setOuvindo(false)
    }
  }
  const botao = !e.recursos.transcricao ? null
    : ouvindo ? <span className="entrada-status"><span className="girando" aria-hidden="true" />Transcrevendo</span>
    : gravador.gravando ? <button type="button" className="primario" onClick={() => void parar()}>Parar ({gravador.segundos}s)</button>
    : <button type="button" onClick={() => void gravador.iniciar().catch((err: Error) => avisar(err.message, 'erro'))}>Falar</button>
  return botao
}

function RespostaTexto({ inicial, rotulo, exemplo, ok }: { inicial: string; rotulo: string; exemplo: string; ok: (t: string) => void }) {
  const [t, setT] = useState(inicial)
  const falar = useDitado((x) => setT((y) => (y ? `${y} ${x}` : x).slice(0, 200)))
  return (
    <form className="resposta" onSubmit={(ev) => { ev.preventDefault(); if (t.trim()) ok(t.trim()) }}>
      <input aria-label={rotulo} value={t} maxLength={200} placeholder={exemplo} autoFocus onChange={(ev) => setT(ev.target.value)} />
      <span className="botoes">{falar}<button className="primario" disabled={!t.trim()}>Próxima</button></span>
    </form>
  )
}

function RespostaNumero({ inicial, sufixo, rotulo, ajuda, pular, ok }: { inicial: number | null; sufixo: string; rotulo: string; ajuda: string; pular: string; ok: (v: number | null) => void }) {
  const [v, setV] = useState(inicial)
  return (
    <div className="resposta">
      <Numero valor={v} mudar={setV} sufixo={sufixo} rotulo={rotulo} largura="9rem" autoFocus />
      <p className="ajuda">{ajuda}</p>
      <span className="botoes">
        <button className="primario" disabled={!v} onClick={() => ok(v)}>Próxima</button>
        <button className="discreto" onClick={() => ok(null)}>{pular}</button>
      </span>
    </div>
  )
}

function RespostaEmbalagem({ r, un, ok }: { r: Respostas; un: string; ok: (v: number | null) => void }) {
  const [modo, setModo] = useState<'inteira' | 'porcoes'>(r.conteudo ? 'porcoes' : 'inteira')
  const [v, setV] = useState(r.conteudo)
  return (
    <div className="resposta">
      <Segmentos rotulo="Como é vendido" valor={modo} opcoes={[['inteira', 'A receita inteira numa embalagem'], ['porcoes', 'Em embalagens menores']]} mudar={setModo} />
      {modo === 'porcoes' && <Numero valor={v} mudar={setV} sufixo={un} rotulo="Peso líquido de cada embalagem" largura="9rem" />}
      <button className="primario" disabled={modo === 'porcoes' && !v} onClick={() => ok(modo === 'porcoes' ? v : null)}>Próxima</button>
    </div>
  )
}

function RespostaIngredientes({ r, seguir, mudar, rs, setRs, setRegistroId, id }: PropsResposta) {
  const { e, avisar, ctx } = useApp()
  const [texto, setTexto] = useState('')
  const [lendo, setLendo] = useState(false)
  const falar = useDitado((x) => setTexto((y) => (y ? `${y}\n${x}` : x)))
  const muda = (chave: string, m: Partial<Rascunho>): void => setRs((x) => x.map((i) => (i.chave === chave ? { ...i, ...m } : i)))
  const prontos = rs.filter((i) => i.incluir && i.escolha && i.qtd !== null)

  const ler = async (): Promise<void> => {
    setLendo(true)
    try {
      const res = await api<{ registroId: string; leitura: Leitura }>('POST', '/api/ia/receita', { pratoId: id, arquivoIds: [], texto })
      setRegistroId(res.registroId)
      setRs((x) => [...x, ...res.leitura.itens.map((i, n) => rascunhoDe(i, x.length + n))])
      const rend = res.leitura.rendimento
      const g = rend ? emGramas(rend.qtd, rend.unidade) : null
      if (g && !r.pesoFinal) mudar({ pesoFinal: g })
      if (res.leitura.nome && !r.nome) mudar({ nome: res.leitura.nome })
      setTexto('')
    } catch (err) {
      avisar((err as Error).message, 'erro')
    } finally {
      setLendo(false)
    }
  }

  const adicionar = (tipo: 'ingrediente' | 'preparo', ref: string, achado?: string): void => {
    const nome = achado ?? (tipo === 'ingrediente' ? ctx.ingredientes.get(ref)?.nome : ctx.pratos.get(ref)?.nome) ?? 'item'
    setRs((x) => [...x, {
      chave: `${x.length}-${uuid()}`, texto: nome, nome, confianca: 1, sugestoes: [], escolha: { tipo, id: ref, nome },
      qtd: null, unidade: 'g', estado: null, medida: null, estimada: false, unidadeDesconhecida: null, preco: null, usarPreco: false, incluir: true,
    }])
  }

  const confirmar = (): void => {
    const precos = { ...r.precos }
    const itens: ItemConferido[] = prontos.map((i) => {
      const esc = i.escolha!
      const ref = { tipo: esc.tipo === 'preparo' ? 'preparo' as const : 'ingrediente' as const, id: esc.tipo === 'taco' ? `${TACO}${esc.id}` : esc.id }
      if (i.usarPreco && i.preco && ref.tipo === 'ingrediente' && !precos[ref.id]) {
        precos[ref.id] = { ingredienteId: ref.id, valor: i.preco.valor, tamanho: i.preco.qtd, unidade: i.preco.unidade, fornecedor: '' }
      }
      return { ref, nome: esc.nome, qtd: i.qtd, unidade: i.unidade, estado: i.estado }
    })
    seguir({ itens, precos })
  }

  return (
    <div className="resposta">
      {e.recursos.ia && (
        <>
          <textarea aria-label="Ingredientes e quantidades" rows={4} value={texto} onChange={(ev) => setTexto(ev.target.value)}
            placeholder={'Ex.: 2 kg de peito de frango, 500 g de cebola, 3 colheres de sopa de óleo, sal a gosto'} />
          <span className="botoes">
            {falar}
            <button className={rs.length ? '' : 'primario'} disabled={!texto.trim() || lendo} onClick={() => void ler()}>{lendo ? 'Lendo…' : 'Ler os ingredientes'}</button>
          </span>
        </>
      )}
      {rs.length > 0 && <ListaConferencia rs={rs} muda={muda} excluirPrato={id} />}
      <Buscador excluirPrato={id} placeholder={e.recursos.ia ? 'Ou procure um ingrediente para adicionar' : 'Procure cada ingrediente: arroz, frango, azeite…'} escolher={(x) => adicionar(x.tipo, x.id, x.nome)} />
      {rs.some((i) => i.incluir && i.escolha && i.qtd === null) && <p className="falta-texto">Informe a quantidade dos itens marcados.</p>}
      <button className="primario" disabled={!prontos.length} onClick={confirmar}>
        {prontos.length ? `Usar ${prontos.length} ${prontos.length === 1 ? 'item' : 'itens'}` : 'Adicione pelo menos um ingrediente'}
      </button>
    </div>
  )
}

function RespostaPreco({ ingredienteId, r, ok }: { ingredienteId: string; r: Respostas; ok: (v: PrecoResposta | 'pular') => void }) {
  const antes = r.precos[ingredienteId]
  const [valor, setValor] = useState<number | null>(antes && antes !== 'pular' ? antes.valor : null)
  const [tamanho, setTamanho] = useState<number | null>(antes && antes !== 'pular' ? antes.tamanho : 1)
  const [unidade, setUnidade] = useState<Unidade>(antes && antes !== 'pular' ? antes.unidade : 'kg')
  const [fornecedor, setFornecedor] = useState(antes && antes !== 'pular' ? antes.fornecedor : '')
  return (
    <div className="resposta">
      <span className="em-linha">
        <Numero valor={valor} mudar={setValor} sufixo="R$" casas={2} rotulo="Valor pago" largura="8rem" autoFocus />
        <span>por</span>
        <Numero valor={tamanho} mudar={setTamanho} rotulo="Tamanho" largura="5rem" semMilhar={unidadeGrande(unidade)} />
        <select aria-label="Unidade" value={unidade} onChange={(ev) => setUnidade(ev.target.value as Unidade)}>{UNIDADES.map((u) => <option key={u}>{u}</option>)}</select>
      </span>
      <input aria-label="Fornecedor" placeholder="Fornecedor (opcional)" maxLength={120} value={fornecedor} onChange={(ev) => setFornecedor(ev.target.value)} />
      <span className="botoes">
        <button className="primario" disabled={!valor || !tamanho} onClick={() => ok({ ingredienteId, valor: valor!, tamanho: tamanho!, unidade, fornecedor })}>Próxima</button>
        <button className="discreto" onClick={() => ok('pular')}>Pular</button>
      </span>
    </div>
  )
}

function RespostaExtras({ inicial, ok }: { inicial: Respostas['extras']; ok: (v: Respostas['extras']) => void }) {
  const [l, setL] = useState<{ nome: string; custo: number | null }[]>(inicial.length ? inicial : [{ nome: '', custo: null }])
  const validos = l.filter((x) => x.nome.trim() && x.custo !== null) as Respostas['extras']
  return (
    <div className="resposta">
      {l.map((x, n) => (
        <span key={n} className="em-linha">
          <input aria-label="Nome do custo" placeholder="Ex.: Embalagem" maxLength={80} value={x.nome} onChange={(ev) => setL((y) => y.map((z, k) => (k === n ? { ...z, nome: ev.target.value } : z)))} />
          <Numero valor={x.custo} mudar={(v) => setL((y) => y.map((z, k) => (k === n ? { ...z, custo: v } : z)))} sufixo="R$" casas={2} rotulo="Custo" largura="7rem" />
        </span>
      ))}
      <span className="botoes">
        <button className="discreto" onClick={() => setL((y) => [...y, { nome: '', custo: null }])}>Mais um custo</button>
      </span>
      <span className="botoes">
        <button className="primario" disabled={!validos.length} onClick={() => ok(validos)}>Próxima</button>
        <button className="discreto" onClick={() => ok([])}>Nenhum</button>
      </span>
    </div>
  )
}

function RespostaCmv({ r, padrao, ok }: { r: Respostas; padrao: number; ok: (cmv: number | null, praticado: number | null) => void }) {
  const [cmv, setCmv] = useState<number | null>(r.cmvAlvo === null ? padrao * 100 : r.cmvAlvo * 100)
  const [praticado, setPraticado] = useState(r.praticado)
  const valido = cmv !== null && cmv >= 1 && cmv <= 100
  return (
    <div className="resposta">
      <span className="em-linha"><Numero valor={cmv} mudar={setCmv} sufixo="%" casas={1} rotulo="Meta de CMV" largura="6rem" /> <span className="ajuda">Padrão da empresa: {numero(padrao * 100, 1)}%</span></span>
      <span className="em-linha"><Numero valor={praticado} mudar={setPraticado} sufixo="R$" casas={2} rotulo="Preço que já pratica (opcional)" largura="8rem" /></span>
      <button className="primario" disabled={!valido} onClick={() => ok(Math.abs(cmv! / 100 - padrao) < 1e-9 ? null : cmv! / 100, praticado)}>Próxima</button>
    </div>
  )
}

function RespostaCardapio({ r, cardapios, ok }: { r: Respostas; cardapios: CardapioDoc[] | null; ok: (c: NonNullable<Respostas['cardapio']>) => void }) {
  const [cardapioId, setCardapioId] = useState(r.cardapio?.cardapioId ?? '')
  const [tipoNovo, setTipoNovo] = useState<TipoCardapio>(r.cardapio?.tipoNovo ?? 'executivo')
  const [secaoId, setSecaoId] = useState(r.cardapio?.secaoId ?? NOVO)
  const [secaoNova, setSecaoNova] = useState(r.cardapio?.secaoNova ?? 'Pratos')
  const escolherCardapio = (cid: string): void => {
    setCardapioId(cid)
    setSecaoId(cardapios?.find((c) => c.dados.id === cid)?.dados.secoes[0]?.id ?? NOVO)
  }
  useEffect(() => { if (!cardapioId && cardapios) escolherCardapio(cardapios[0]?.dados.id ?? NOVO) }, [cardapios, cardapioId])
  if (!cardapios) return <p className="entrada-status"><span className="girando" aria-hidden="true" />Carregando os cardápios</p>
  const doc = cardapios.find((c) => c.dados.id === cardapioId)
  const secoes = doc?.dados.secoes ?? []
  return (
    <div className="resposta">
      <select aria-label="Cardápio" value={cardapioId} onChange={(ev) => escolherCardapio(ev.target.value)}>
        {cardapios.map((c) => <option key={c.dados.id} value={c.dados.id}>{c.dados.nome}</option>)}
        <option value={NOVO}>Criar um cardápio novo</option>
      </select>
      {cardapioId === NOVO && (
        <select aria-label="Tipo do cardápio novo" value={tipoNovo} onChange={(ev) => setTipoNovo(ev.target.value as TipoCardapio)}>
          {TIPOS_CARDAPIO.map(([t, nome]) => <option key={t} value={t}>{nome}</option>)}
        </select>
      )}
      <select aria-label="Seção" value={secaoId} onChange={(ev) => setSecaoId(ev.target.value)}>
        {secoes.map((s) => <option key={s.id} value={s.id}>Seção {s.titulo || 'sem título'}</option>)}
        <option value={NOVO}>Uma seção nova</option>
      </select>
      {secaoId === NOVO && <input aria-label="Título da seção nova" maxLength={80} value={secaoNova} onChange={(ev) => setSecaoNova(ev.target.value)} />}
      <button className="primario" disabled={!cardapioId} onClick={() => ok({ cardapioId, tipoNovo, secaoId, secaoNova })}>Próxima</button>
    </div>
  )
}
