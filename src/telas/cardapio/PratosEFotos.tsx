import { useState } from 'react'
import { barrarAlegacao, type Vitrine } from '../../../shared/cardapio.ts'
import type { Prato } from '../../../shared/tipos.ts'
import { api, enviarArquivo, reduzirImagem, type ArquivoEnviado } from '../../api.ts'
import { useApp } from '../../estado.tsx'
import { brl } from '../../ui.tsx'
import { FotoPrato } from '../Inicio.tsx'
import { confirmarRegistro } from '../prato/aplicar.ts'

/** Descrição e imagem de cada prato, comuns a todos os cardápios (RF-75, RF-81). */
export function PratosEFotos() {
  const { e, avisar } = useApp()
  const pratos = e.pratos.map((d) => d.dados).filter((p) => !p.arquivado && p.tipo === 'prato').sort((a, b) => a.nome.localeCompare(b.nome))
  const [sugestoes, setSugestoes] = useState<Record<string, string>>({})
  const [registro, setRegistro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const semDescricao = pratos.filter((p) => e.aprovacoes[p.id] && !e.vitrine[p.id]?.descricao)

  const sugerir = async (): Promise<void> => {
    setOcupado(true)
    try {
      const r = await api<{ registroId: string; itens: { pratoId: string; texto: string; barrada: string | null }[] }>('POST', '/api/ia/descricoes', { pratoIds: semDescricao.map((p) => p.id).slice(0, 40) })
      setSugestoes(Object.fromEntries(r.itens.filter((i) => !i.barrada).map((i) => [i.pratoId, i.texto])))
      setRegistro(r.registroId)
      const barradas = r.itens.filter((i) => i.barrada).length
      avisar(r.itens.length - barradas ? 'Descrições sugeridas. Confira cada uma e salve as que quiser usar.' : 'A IA não trouxe nenhuma descrição que possa ir para o cardápio.', r.itens.length - barradas ? 'ok' : 'erro')
    } catch (err) {
      avisar((err as Error).message, 'erro')
    } finally {
      setOcupado(false)
    }
  }

  return (
    <>
      <p className="explica">A descrição e a imagem de cada prato valem para todos os cardápios. A descrição fala de ingredientes e preparo; promessas de saúde e alegações nutricionais são barradas.</p>
      {e.recursos.criador && semDescricao.length > 0 && (
        <div className="botoes barra">
          <button className="suave" disabled={ocupado} onClick={() => void sugerir()}>Sugerir descrições com a IA ({semDescricao.length} sem descrição)</button>
          {ocupado && <span className="entrada-status"><span className="girando" aria-hidden="true" />Escrevendo…</span>}
        </div>
      )}
      {!pratos.length ? <p className="vazio">Nenhum prato cadastrado.</p> : (
        <ul className="lista-vitrine">
          {pratos.map((p) => <LinhaVitrine key={p.id} p={p} sugestao={sugestoes[p.id]} registroId={registro} />)}
        </ul>
      )}
    </>
  )
}

function LinhaVitrine({ p, sugestao, registroId }: { p: Prato; sugestao?: string; registroId: string | null }) {
  const { e, definir, avisar } = useApp()
  const v = e.vitrine[p.id]
  const [texto, setTexto] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const atual = texto ?? sugestao ?? v?.descricao ?? ''
  const daIa = texto === null && sugestao !== undefined ? true : texto === null ? (v?.descricaoIa ?? false) : false
  const barrada = atual ? barrarAlegacao(atual) : null
  const mudou = atual !== (v?.descricao ?? '')
  const aprovado = Boolean(e.aprovacoes[p.id])
  const validado = Boolean(e.validacoes[p.id])

  const gravar = async (descricao: string, descricaoIa: boolean, imagemId: string | null): Promise<void> => {
    const n = await api<Vitrine>('PUT', `/api/vitrine/${p.id}`, { descricao, descricaoIa, imagemId })
    definir((s) => ({ ...s, vitrine: { ...s.vitrine, [p.id]: n } }))
  }
  const salvarTexto = async (): Promise<void> => {
    setOcupado('Salvando…')
    try {
      await gravar(atual, daIa, v?.imagemId ?? null)
      if (daIa && registroId) void confirmarRegistro(registroId, 'confirmado', { pratoId: p.id })
      setTexto(null)
      avisar('Descrição salva.')
    } catch (err) {
      avisar((err as Error).message, 'erro')
    } finally {
      setOcupado(null)
    }
  }
  const trocarImagem = async (f: () => Promise<string | null>, ocupadoTexto: string): Promise<void> => {
    setOcupado(ocupadoTexto)
    try {
      const id = await f()
      await gravar(v?.descricao ?? '', v?.descricaoIa ?? false, id)
    } catch (err) {
      avisar((err as Error).message, 'erro')
    } finally {
      setOcupado(null)
    }
  }
  const enviarFoto = (arq: File): void => void trocarImagem(async () => (await enviarArquivo(await reduzirImagem(arq))).id, 'Enviando a foto…')
  const ilustrar = (): void => void trocarImagem(async () => (await api<{ arquivo: ArquivoEnviado }>('POST', '/api/ia/ilustracao', { pratoId: p.id })).arquivo.id, 'Gerando a ilustração. Leva até um minuto.')

  return (
    <li className="linha-vitrine">
      <FotoPrato pratoId={p.id} />
      <div className="vitrine-corpo">
        <div className="vitrine-topo">
          <span className="atalho-nome">{p.nome}</span>
          <span className={`atalho-situacao ${aprovado && validado ? 'imprimir' : 'completar'}`}>
            {aprovado && validado ? `Pode entrar no cardápio por ${brl(e.validacoes[p.id]!.preco)}` : !aprovado ? 'Falta a aprovação do RT' : 'Falta validar o preço de venda'}
          </span>
        </div>
        <label className="sr" htmlFor={`desc-${p.id}`}>Descrição de {p.nome}</label>
        <textarea id={`desc-${p.id}`} rows={2} maxLength={200} value={atual} placeholder="Ingredientes e preparo, em uma frase." onChange={(ev) => setTexto(ev.target.value)} />
        {barrada && <p className="alerta-texto">{barrada}</p>}
        {daIa && atual && (mudou ? <p className="ajuda">Texto sugerido pela IA. Confira antes de salvar.</p> : <p className="ajuda">Descrição escrita com a IA e salva por {v?.por}.</p>)}
        <div className="botoes">
          {mudou && <button className="primario pequeno" disabled={Boolean(barrada) || Boolean(ocupado)} onClick={() => void salvarTexto()}>Salvar descrição</button>}
          <label className={`botao pequeno${ocupado ? ' desligado' : ''}`}>
            {v?.imagemId ? 'Trocar foto' : 'Enviar foto'}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr" disabled={Boolean(ocupado)} onChange={(ev) => { const f = ev.target.files?.[0]; ev.target.value = ''; if (f) enviarFoto(f) }} />
          </label>
          {e.recursos.ilustracao && aprovado && <button className="pequeno discreto" disabled={Boolean(ocupado)} onClick={ilustrar}>Gerar ilustração com IA</button>}
          {v?.imagemId && <button className="pequeno discreto" disabled={Boolean(ocupado)} onClick={() => void trocarImagem(async () => null, 'Tirando a imagem…')}>Tirar imagem</button>}
          {ocupado && <span className="entrada-status"><span className="girando" aria-hidden="true" />{ocupado}</span>}
        </div>
        {v?.imagemIa && <p className="ajuda">A imagem é uma ilustração gerada por IA. No cardápio ela aparece marcada como ilustração.</p>}
      </div>
    </li>
  )
}
