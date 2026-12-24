import { useEffect, useRef, useState } from 'react'
import type { Sugestao } from '../../../shared/busca.ts'
import { aplicarMapeamento, assinaturaCabecalho, CAMPOS_MAPA, lerCsv, lerXlsx, sugerirMapeamento, textoDoDocx, type Mapeamento } from '../../../shared/planilha.ts'
import { unidadeGrande, UNIDADES, type Item, type Prato, type Unidade } from '../../../shared/tipos.ts'
import { api, enviarArquivo, reduzirImagem, tipoDoArquivo } from '../../api.ts'
import { useApp } from '../../estado.tsx'
import { Numero, Segmentos } from '../../ui.tsx'
import { confirmarRegistro, emGramas, NOME_TIPO, novoItem, precoDe, rascunhoDe, resolver, type Leitura, type Origem, type Rascunho } from './aplicar.ts'
import { Buscador } from './Buscador.tsx'
import { Conversa } from './Conversa.tsx'
import { fmt } from './Perguntas.tsx'

type Lida = { registroId: string | null; origens: Origem[]; leitura: Leitura; transcricao: string | null }
type Planilha = { nome: string; arquivoId: string | null; linhas: string[][] }

const ACEITA = 'image/*,application/pdf,.pdf,.docx,.xlsx,.csv,.txt,audio/*,.m4a,.mp3,.ogg,.opus,.wav,.webm'
const agora = (): string => new Date().toISOString()

/** RF-10 a RF-19: trazer a receita de uma foto, documento, planilha, áudio ou conversa, sempre com conferência. */
export function Entrada({ prato }: { prato: Prato }) {
  const { e, avisar } = useApp()
  const [status, setStatus] = useState<string | null>(null)
  const [lida, setLida] = useState<Lida | null>(null)
  const [planilha, setPlanilha] = useState<Planilha | null>(null)
  const [conversa, setConversa] = useState(false)
  const [arrastando, setArrastando] = useState(false)
  const gravador = useGravador()
  const { ia, transcricao } = e.recursos

  const lerReceita = async (arquivoIds: string[], texto: string, origens: Origem[]): Promise<void> => {
    setStatus('Lendo a receita. Pode levar até um minuto.')
    const r = await api<{ registroId: string; transcricao: string | null; leitura: Leitura }>('POST', '/api/ia/receita', { pratoId: prato.id, arquivoIds, texto: texto || undefined })
    setLida({ registroId: r.registroId, origens: origens.map((o) => ({ ...o, registroId: r.registroId })), leitura: r.leitura, transcricao: r.transcricao })
  }

  const abrir = async (lista: File[]): Promise<void> => {
    if (!lista.length || status) return
    try {
      const pl = lista.find((f) => /sheet|csv/.test(tipoDoArquivo(f)))
      if (pl) {
        setStatus('Abrindo a planilha.')
        const linhas = tipoDoArquivo(pl) === 'text/csv' ? lerCsv(await pl.text()) : lerXlsx(new Uint8Array(await pl.arrayBuffer()))
        if (linhas.length < 2) throw new Error('A planilha está vazia.')
        // Guarda o original para o histórico; se falhar, a importação continua.
        const arq = await enviarArquivo(pl).catch(() => null)
        setPlanilha({ nome: pl.name, arquivoId: arq?.id ?? null, linhas })
        return
      }
      if (!ia) throw new Error('Para ler fotos, PDF, Word e áudio, o administrador precisa colocar a chave da IA no arquivo .env do servidor. Planilhas funcionam sem ela.')
      setStatus('Enviando.')
      const ids: string[] = []
      const textos: string[] = []
      const origens: Origem[] = []
      for (const f of lista) {
        const tipo = tipoDoArquivo(f)
        if (tipo.includes('wordprocessingml')) {
          textos.push(textoDoDocx(new Uint8Array(await f.arrayBuffer())))
          const arq = await enviarArquivo(f).catch(() => null)
          origens.push({ arquivoId: arq?.id ?? null, registroId: null, tipo: 'documento', nome: f.name, em: agora() })
        } else if (tipo === 'text/plain') {
          textos.push(await f.text())
          origens.push({ arquivoId: null, registroId: null, tipo: 'texto', nome: f.name, em: agora() })
        } else if (tipo.startsWith('audio/') || tipo === 'video/webm') {
          if (!transcricao) throw new Error('A transcrição de áudio não está ligada: falta a chave TRANSCRICAO_API_KEY no .env do servidor.')
          const arq = await enviarArquivo(f)
          ids.push(arq.id)
          origens.push({ arquivoId: arq.id, registroId: null, tipo: 'audio', nome: f.name, em: agora() })
        } else if (tipo.startsWith('image/') || tipo === 'application/pdf') {
          const arq = await enviarArquivo(tipo === 'application/pdf' ? f : await reduzirImagem(f))
          ids.push(arq.id)
          origens.push({ arquivoId: arq.id, registroId: null, tipo: tipo === 'application/pdf' ? 'documento' : 'foto', nome: f.name, em: agora() })
        } else throw new Error(`"${f.name}" não é um tipo que o app lê. Use foto, PDF, Word, Excel, CSV ou áudio.`)
      }
      await lerReceita(ids, textos.join('\n\n'), origens)
    } catch (err) {
      avisar((err as Error).message, 'erro')
    } finally {
      setStatus(null)
    }
  }

  const ditar = async (): Promise<void> => {
    const f = await gravador.parar()
    if (!f) return
    try {
      setStatus('Enviando o áudio.')
      const arq = await enviarArquivo(f)
      await lerReceita([arq.id], '', [{ arquivoId: arq.id, registroId: null, tipo: 'audio', nome: 'Receita ditada', em: agora() }])
    } catch (err) {
      avisar((err as Error).message, 'erro')
    } finally {
      setStatus(null)
    }
  }

  if (lida) return <Conferencia prato={prato} lida={lida} fechar={() => setLida(null)} />
  if (planilha) return <MapearPlanilha prato={prato} planilha={planilha} cancelar={() => setPlanilha(null)} pronto={(l) => { setPlanilha(null); setLida(l) }} />

  return (
    <>
      <div
        className={`entrada${arrastando ? ' arrastando' : ''}`}
        onDragOver={(ev) => { ev.preventDefault(); setArrastando(true) }} onDragLeave={() => setArrastando(false)}
        onDrop={(ev) => { ev.preventDefault(); setArrastando(false); void abrir([...ev.dataTransfer.files]) }}
      >
        <p className="entrada-texto">{ia ? 'Já tem a receita no papel, num arquivo ou de cabeça? O app lê e você confere antes de entrar.' : 'Tem a receita numa planilha? O app importa e você confere antes de entrar.'}</p>
        {status ? <p className="entrada-status" role="status"><span className="girando" aria-hidden="true" />{status}</p>
          : gravador.gravando ? (
            <div className="gravando" role="status">
              <span className="ponto-gravando" aria-hidden="true" /> Gravando {Math.floor(gravador.segundos / 60)}:{String(gravador.segundos % 60).padStart(2, '0')}
              <button className="primario" onClick={() => void ditar()}>Parar e ler</button>
              <button className="discreto" onClick={gravador.cancelar}>Cancelar</button>
            </div>
          ) : (
            <div className="botoes">
              <label className="botao">
                {ia ? 'Foto, PDF ou planilha' : 'Importar planilha'}
                <input type="file" className="sr" multiple accept={ia ? ACEITA : '.xlsx,.csv'} onChange={(ev) => { void abrir([...(ev.target.files ?? [])]); ev.target.value = '' }} />
              </label>
              {ia && transcricao && <button onClick={() => void gravador.iniciar().catch((err: Error) => avisar(err.message, 'erro'))}>Ditar a receita</button>}
              {ia && <button aria-expanded={conversa} onClick={() => setConversa(!conversa)}>Conversar</button>}
            </div>
          )}
      </div>
      {conversa && !status && <Conversa prato={prato} fechar={() => setConversa(false)} />}
    </>
  )
}

/** Gravação pelo microfone do navegador. Exige https, ou o próprio computador do servidor (localhost). */
export function useGravador(maxSegundos = 300) {
  const [gravando, setGravando] = useState(false)
  const [segundos, setSegundos] = useState(0)
  const rec = useRef<MediaRecorder | null>(null)
  const fim = useRef<((f: File | null) => void) | null>(null)

  useEffect(() => {
    if (!gravando) return
    const t = setInterval(() => setSegundos((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [gravando])
  useEffect(() => { if (gravando && segundos >= maxSegundos) rec.current?.stop() }, [gravando, segundos, maxSegundos])
  useEffect(() => () => { fim.current = null; rec.current?.stop() }, [])

  const iniciar = async (): Promise<void> => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      throw new Error('Este navegador não grava aqui. No tablet, o app precisa abrir em https. Grave no celular e envie o arquivo de áudio.')
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true }).catch((e: unknown) => { throw new Error(`O microfone não foi liberado. Permita o microfone para este site e tente de novo. (${e instanceof Error ? e.name : 'erro'})`) })
    const tipo = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported(t))
    const r = new MediaRecorder(stream, tipo ? { mimeType: tipo } : undefined)
    const partes: Blob[] = []
    r.ondataavailable = (ev) => { if (ev.data.size) partes.push(ev.data) }
    r.onstop = () => {
      stream.getTracks().forEach((t) => t.stop())
      setGravando(false)
      const mime = r.mimeType.split(';')[0] || 'audio/webm'
      const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm'
      const b = new Blob(partes, { type: mime })
      fim.current?.(b.size > 1000 ? new File([b], `gravacao.${ext}`, { type: mime }) : null)
      fim.current = null
    }
    r.start(1000)
    rec.current = r
    setSegundos(0)
    setGravando(true)
  }
  const parar = (): Promise<File | null> => new Promise((ok) => {
    if (!rec.current || rec.current.state === 'inactive') return ok(null)
    fim.current = ok
    rec.current.stop()
  })
  const cancelar = (): void => { fim.current = null; rec.current?.stop() }
  return { gravando, segundos, iniciar, parar, cancelar }
}

/** RF-11: o usuário diz qual coluna é qual; o mesmo modelo de planilha é lembrado na próxima vez. */
function MapearPlanilha({ prato, planilha, cancelar, pronto }: { prato: Prato; planilha: Planilha; cancelar: () => void; pronto: (l: Lida) => void }) {
  const { e, definir, avisar } = useApp()
  // O cabeçalho é a primeira linha onde se acha a coluna do produto; títulos acima dela são ignorados.
  const inicio = Math.max(0, planilha.linhas.slice(0, 10).findIndex((l) => sugerirMapeamento(l)))
  const cab = planilha.linhas[inicio]!
  const dados = planilha.linhas.slice(inicio + 1)
  const ass = assinaturaCabecalho(cab)
  const lembrado = e.mapeamentos[ass]
  const [m, setM] = useState<Mapeamento>(lembrado ?? sugerirMapeamento(cab) ?? { produto: 0, qtd: null, unidade: null, preco: null })
  const [ocupado, setOcupado] = useState(false)
  const linhas = aplicarMapeamento(dados, m, cab).slice(0, 200)
  const nomeColuna = (i: number): string => cab[i]?.trim() || `Coluna ${i + 1}`

  const ler = async (): Promise<void> => {
    setOcupado(true)
    try {
      const nomes = [...new Set(linhas.map((l) => l.produto))]
      const sug = await api<Record<string, Sugestao[]>>('POST', '/api/sugestoes', { nomes, pratoId: prato.id })
      await api('PUT', '/api/mapeamentos', { assinatura: ass, mapa: m })
      definir((s) => ({ ...s, mapeamentos: { ...s.mapeamentos, [ass]: m } }))
      pronto({
        registroId: null, transcricao: null,
        origens: [{ arquivoId: planilha.arquivoId, registroId: null, tipo: 'planilha', nome: planilha.nome, em: agora() }],
        leitura: {
          nome: null, rendimento: null, avisos: aplicarMapeamento(dados, m, cab).length > 200 ? ['Só as 200 primeiras linhas foram lidas.'] : [],
          itens: linhas.map((l) => ({
            texto: l.texto, nome: l.produto, nomeBusca: l.produto, qtd: l.qtd, unidade: l.unidade || null, estado: null, confianca: 1, conversao: null,
            preco: l.preco !== null ? { valor: l.preco, qtd: l.qtd, unidade: l.unidade || null } : null, sugestoes: sug[l.produto] ?? [],
          })),
        },
      })
    } catch (err) {
      avisar((err as Error).message, 'erro')
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div className="leitura">
      <div className="cabecalho-bloco">
        <h3>Planilha "{planilha.nome}"</h3>
        <button className="discreto" onClick={cancelar}>Cancelar</button>
      </div>
      <p className="explica">{lembrado ? 'Esta planilha tem o mesmo cabeçalho de uma que você já importou. As colunas abaixo são as da última vez.' : 'Diga em qual coluna está cada informação. Da próxima vez que vier uma planilha igual, o app já sabe.'}</p>
      <div className="mapa-colunas">
        {CAMPOS_MAPA.map(([k, nome]) => (
          <label key={k} className="campo">
            <span>{k === 'preco' ? 'Preço pago pela quantidade' : nome}</span>
            <select value={m[k] ?? ''} onChange={(ev) => setM({ ...m, [k]: ev.target.value === '' ? null : Number(ev.target.value) })}>
              {k !== 'produto' && <option value="">Não tem</option>}
              {cab.map((_, i) => <option key={i} value={i}>{nomeColuna(i)}</option>)}
            </select>
          </label>
        ))}
      </div>
      <div className="rolagem">
        <table className="tabela-previa">
          <caption className="sr">Como as primeiras linhas vão ser lidas</caption>
          <thead><tr><th>Produto</th><th>Quantidade</th><th>Unidade</th><th>Preço</th></tr></thead>
          <tbody>
            {linhas.slice(0, 4).map((l, i) => <tr key={i}><td>{l.produto}</td><td>{l.qtd === null ? '—' : fmt(l.qtd, 3)}</td><td>{l.unidade || '—'}</td><td>{l.preco === null ? '—' : l.preco.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</td></tr>)}
          </tbody>
        </table>
      </div>
      <div className="botoes rodape-leitura">
        <button className="primario" disabled={!linhas.length || ocupado} onClick={() => void ler()}>{ocupado ? 'Procurando os ingredientes…' : `Ler ${linhas.length} ${linhas.length === 1 ? 'linha' : 'linhas'}`}</button>
      </div>
    </div>
  )
}

/** RF-19: nada entra na receita sem conferência. Itens com leitura incerta ficam destacados. */
function Conferencia({ prato, lida, fechar }: { prato: Prato; lida: Lida; fechar: () => void }) {
  const { ctx, definir, salvarPrato, salvarIngrediente, avisar } = useApp()
  const atual = useRef(prato)
  atual.current = prato
  const [rs, setRs] = useState<Rascunho[]>(() => lida.leitura.itens.map(rascunhoDe))
  const [ocupado, setOcupado] = useState(false)
  const rend = lida.leitura.rendimento
  const rendG = rend ? emGramas(rend.qtd, rend.unidade) : null
  const [usarRend, setUsarRend] = useState(Boolean(rendG && !prato.pesoFinal))
  const nomeLido = lida.leitura.nome?.trim() || null
  const [usarNome, setUsarNome] = useState(Boolean(nomeLido && !prato.itens.length && /^novo|sem nome/i.test(prato.nome)))
  const muda = (chave: string, m: Partial<Rascunho>): void => setRs((x) => x.map((r) => (r.chave === chave ? { ...r, ...m } : r)))
  const prontos = rs.filter((r) => r.incluir && r.escolha)
  const semEscolha = rs.filter((r) => r.incluir && !r.escolha).length

  const aplicar = async (): Promise<void> => {
    setOcupado(true)
    try {
      const itens: Item[] = []
      let repetidos = 0
      for (const r of prontos) {
        const ref = await resolver(r.escolha!, ctx, definir)
        if (atual.current.itens.some((i) => i.ref.id === ref.id) || itens.some((i) => i.ref.id === ref.id)) { repetidos++; continue }
        itens.push(novoItem({ tipo: ref.tipo, id: ref.id }, ctx, ref.ing, r.qtd, r.unidade, r.estado))
        const preco = precoDe(r)
        if (preco && ref.ing) salvarIngrediente({ ...ref.ing, precos: [...ref.ing.precos, preco] })
      }
      const p = structuredClone(atual.current)
      p.itens.push(...itens)
      if (usarRend && rendG) p.pesoFinal = rendG
      if (usarNome && nomeLido) p.nome = nomeLido
      p.origens = [...(p.origens ?? []), ...lida.origens]
      salvarPrato(p)
      await confirmarRegistro(lida.registroId, 'confirmado', { itens: itens.length, rendimento: usarRend ? rendG : null, nome: usarNome ? nomeLido : null })
      avisar(`${itens.length} ${itens.length === 1 ? 'item entrou' : 'itens entraram'} na receita.${repetidos ? ` ${repetidos} já ${repetidos === 1 ? 'estava' : 'estavam'} nela e ficaram como estavam.` : ''}`)
      fechar()
    } catch (err) {
      avisar((err as Error).message, 'erro')
    } finally {
      setOcupado(false)
    }
  }
  const descartar = (): void => { void confirmarRegistro(lida.registroId, 'descartado', null); fechar() }

  return (
    <div className="leitura" aria-label="Conferir a leitura">
      <div className="cabecalho-bloco">
        <h3>Confira antes de colocar na receita</h3>
        <span className="legenda">{lida.origens.map((o) => o.nome).join(', ')}</span>
      </div>
      {lida.transcricao && <p className="ouvido"><span className="etiqueta-tipo">O app ouviu:</span> “{lida.transcricao}”</p>}
      {lida.leitura.avisos.length > 0 && <ul className="avisos">{lida.leitura.avisos.map((a) => <li key={a}>{a}</li>)}</ul>}
      {!rs.length && <p className="vazio-curto">Nenhum ingrediente foi encontrado. Tente uma foto mais nítida ou digite os itens na busca.</p>}
      <ListaConferencia rs={rs} muda={muda} excluirPrato={prato.id} />
      {(rendG || nomeLido) && (
        <div className="lido-prato">
          {rendG && rend && <label className="marcar"><input type="checkbox" checked={usarRend} onChange={(ev) => setUsarRend(ev.target.checked)} /> Usar o rendimento lido, {fmt(rend.qtd, 3)} {rend.unidade}, como {prato.estado === 'liquido' ? 'volume' : 'peso'} da receita pronta{prato.pesoFinal ? ` (hoje: ${fmt(prato.pesoFinal)} ${prato.estado === 'liquido' ? 'ml' : 'g'})` : ''}</label>}
          {nomeLido && nomeLido !== prato.nome && <label className="marcar"><input type="checkbox" checked={usarNome} onChange={(ev) => setUsarNome(ev.target.checked)} /> Chamar o prato de "{nomeLido}"</label>}
        </div>
      )}
      <div className="botoes rodape-leitura">
        <button className="primario" disabled={!prontos.length || ocupado} onClick={() => void aplicar()}>
          {ocupado ? 'Colocando…' : `Colocar ${prontos.length} ${prontos.length === 1 ? 'item' : 'itens'} na receita`}
        </button>
        <button className="discreto" onClick={descartar} disabled={ocupado}>Descartar a leitura</button>
        {semEscolha > 0 && <span className="falta-texto">{semEscolha} sem ingrediente escolhido {semEscolha === 1 ? 'fica' : 'ficam'} de fora.</span>}
      </div>
    </div>
  )
}

/** A lista de itens lidos para conferir: o que é cada um, quantidade, unidade, cru ou pronto e o preço lido. */
export function ListaConferencia({ rs, muda, excluirPrato }: { rs: Rascunho[]; muda: (chave: string, m: Partial<Rascunho>) => void; excluirPrato: string }) {
  const { ctx } = useApp()
  const [buscando, setBuscando] = useState<string | null>(null)
  return (
    <ul className="lidos">
      {rs.map((r) => (
        <li key={r.chave} className={`lido${r.incluir ? '' : ' fora'}${r.incluir && r.confianca < 0.7 ? ' incerto' : ''}`}>
          <div className="lido-topo">
            <label className="marcar">
              <input type="checkbox" checked={r.incluir} onChange={(ev) => muda(r.chave, { incluir: ev.target.checked })} />
              <span><span className="lido-nome">{r.nome || 'Sem nome'}</span> <span className="lido-original">“{r.texto}”</span></span>
            </label>
            {r.incluir && r.confianca < 0.7 && <span className="selo-estimado">leitura incerta</span>}
          </div>
          {r.incluir && (
            <>
              <div className="sugestoes" role="group" aria-label={`O que é ${r.nome}`}>
                {r.sugestoes.map((s) => (
                  <button key={`${s.tipo}${s.id}`} className="sugestao" aria-pressed={r.escolha?.id === s.id && r.escolha.tipo === s.tipo} onClick={() => muda(r.chave, { escolha: { tipo: s.tipo, id: s.id, nome: s.nome } })}>
                    {s.nome}<span>{NOME_TIPO[s.tipo]}</span>
                  </button>
                ))}
                {r.escolha && !r.sugestoes.some((s) => s.id === r.escolha!.id) && <button className="sugestao" aria-pressed="true">{r.escolha.nome}<span>escolhido</span></button>}
                <button className="discreto pequeno" aria-expanded={buscando === r.chave} onClick={() => setBuscando(buscando === r.chave ? null : r.chave)}>{r.sugestoes.length ? 'Outro' : 'Procurar'}</button>
              </div>
              {!r.escolha && <p className="falta-texto lido-falta">{r.sugestoes.length ? 'Escolha qual é.' : 'Nada parecido na base. Procure com outro nome.'}</p>}
              {buscando === r.chave && (
                <Buscador excluirPrato={excluirPrato} placeholder={`Procurar "${r.nome}"`} escolher={(esc) => {
                  const nome = (esc.tipo === 'ingrediente' ? ctx.ingredientes.get(esc.id)?.nome : ctx.pratos.get(esc.id)?.nome) ?? r.nome
                  muda(r.chave, { escolha: { ...esc, nome } })
                  setBuscando(null)
                }} />
              )}
              <div className="item-campos">
                <Numero semMilhar={unidadeGrande(r.unidade)} valor={r.qtd} mudar={(v) => muda(r.chave, { qtd: v, medida: null })} rotulo={`Quantidade de ${r.nome}`} falta={r.qtd === null} largura="6.5rem" />
                <select value={r.unidade} aria-label="Unidade" onChange={(ev) => muda(r.chave, { unidade: ev.target.value as Unidade, unidadeDesconhecida: null })} className={r.unidadeDesconhecida ? 'falta' : ''}>
                  {UNIDADES.map((u) => <option key={u}>{u}</option>)}
                </select>
                <Segmentos rotulo={`${r.nome} foi pesado`} valor={r.estado} opcoes={[['cru', 'cru'], ['pronto', 'pronto']]} mudar={(v) => muda(r.chave, { estado: v })} />
              </div>
              {r.medida && <p className="ajuda">{r.medida} = {fmt(r.qtd, 1)} ml{r.estimada ? '. Medida estimada: confira o volume da sua.' : ', pela tabela de medidas da ANVISA.'}</p>}
              {r.unidadeDesconhecida && <p className="falta-texto lido-falta">"{r.unidadeDesconhecida}" não é uma medida que o app conhece. Escolha a unidade e a quantidade.</p>}
              {r.preco && (
                <label className="marcar">
                  <input type="checkbox" checked={r.usarPreco} onChange={(ev) => muda(r.chave, { usarPreco: ev.target.checked })} />
                  Registrar o preço: {r.preco.valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} por {fmt(r.preco.qtd, 3)} {r.preco.unidade}
                </label>
              )}
            </>
          )}
        </li>
      ))}
    </ul>
  )
}
