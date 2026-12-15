import { useState, type CSSProperties } from 'react'
import { ESTILOS, FONTES, IDENTIDADE_PADRAO, type Cores, type Estilo, type Fonte, type Identidade as TipoIdentidade } from '../../../shared/cardapio.ts'
import { api, enviarArquivo } from '../../api.ts'
import { useApp } from '../../estado.tsx'
import { Campo, Segmentos } from '../../ui.tsx'
import { urlArquivo } from '../Cardapios.tsx'
import { confirmarRegistro } from '../prato/aplicar.ts'

const NOME_COR: Record<keyof Cores, string> = { fundo: 'Fundo', texto: 'Texto', destaque: 'Destaque (títulos e preços)', apoio: 'Apoio (detalhes)' }

/** Logo, cores, fontes e estilo usados em todos os cardápios (RF-73). */
export function Identidade() {
  const { e, pode, definir, avisar } = useApp()
  const [f, setF] = useState<TipoIdentidade>(e.identidade)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [explicacao, setExplicacao] = useState<{ texto: string; registroId: string } | null>(null)
  const edita = pode('admin', 'gestor')
  const mudou = JSON.stringify(f) !== JSON.stringify(e.identidade)

  const salvar = async (): Promise<void> => {
    setOcupado('Salvando…')
    try {
      const n = await api<TipoIdentidade>('PUT', '/api/identidade', f)
      definir((s) => ({ ...s, identidade: n }))
      setF(n)
      if (explicacao) void confirmarRegistro(explicacao.registroId, 'confirmado', n.cores)
      setExplicacao(null)
      avisar('Identidade visual salva. Os cardápios já usam as novas cores; publique de novo para o link mostrar.')
    } catch (err) {
      avisar((err as Error).message, 'erro')
    } finally {
      setOcupado(null)
    }
  }
  const enviarLogo = async (arq: File): Promise<void> => {
    setOcupado('Enviando o logo…')
    try {
      const a = await enviarArquivo(arq)
      setF({ ...f, logoId: a.id, logoTipo: a.tipo })
    } catch (err) {
      avisar((err as Error).message, 'erro')
    } finally {
      setOcupado(null)
    }
  }
  const sugerirCores = async (): Promise<void> => {
    if (!f.logoId) return
    setOcupado('Lendo as cores do logo…')
    try {
      const r = await api<{ registroId: string; cores: Cores; estilo: Estilo; fonteTitulo: Fonte; fonteTexto: Fonte; explicacao: string }>('POST', '/api/ia/paleta', { arquivoId: f.logoId })
      setF({ ...f, cores: r.cores, estilo: r.estilo, fonteTitulo: r.fonteTitulo, fonteTexto: r.fonteTexto })
      setExplicacao({ texto: r.explicacao, registroId: r.registroId })
    } catch (err) {
      avisar((err as Error).message, 'erro')
    } finally {
      setOcupado(null)
    }
  }

  const amostra = {
    '--c-fundo': f.cores.fundo, '--c-texto': f.cores.texto, '--c-destaque': f.cores.destaque, '--c-apoio': f.cores.apoio,
    '--f-tit': FONTES[f.fonteTitulo].css, '--f-txt': FONTES[f.fonteTexto].css,
  } as CSSProperties

  return (
    <div className="identidade">
      <fieldset className="sem-borda identidade-campos" disabled={!edita || Boolean(ocupado)}>
        {!edita && <p className="explica">Só gestão e administração mudam a identidade visual.</p>}
        <section className="bloco">
          <h2>Logo</h2>
          <div className="logo-linha">
            {f.logoId ? <img className="logo-previa" src={urlArquivo(f.logoId)} alt="Logo atual" /> : <span className="logo-vazio">Sem logo: o cardápio mostra o nome da empresa</span>}
            <div className="botoes">
              <label className="botao pequeno">
                {f.logoId ? 'Trocar logo' : 'Enviar logo'}
                <input type="file" className="sr" accept="image/png,image/svg+xml,image/jpeg,image/webp" onChange={(ev) => { const a = ev.target.files?.[0]; ev.target.value = ''; if (a) void enviarLogo(a) }} />
              </label>
              {f.logoId && <button className="pequeno discreto" onClick={() => setF({ ...f, logoId: null, logoTipo: null })}>Tirar logo</button>}
              {f.logoId && e.recursos.criador && <button className="pequeno suave" onClick={() => void sugerirCores()}>Sugerir cores pelo logo</button>}
            </div>
          </div>
          {explicacao && <p className="resposta-ia">{explicacao.texto}</p>}
        </section>

        <section className="bloco">
          <h2>Cores</h2>
          <div className="cores">
            {(Object.keys(NOME_COR) as (keyof Cores)[]).map((k) => (
              <label key={k} className="cor">
                <input type="color" value={f.cores[k]} onChange={(ev) => setF({ ...f, cores: { ...f.cores, [k]: ev.target.value.toUpperCase() } })} />
                <span>{NOME_COR[k]}<span className="detalhe">{f.cores[k]}</span></span>
              </label>
            ))}
          </div>
          <button className="pequeno discreto" onClick={() => setF({ ...f, cores: IDENTIDADE_PADRAO.cores })}>Voltar às cores padrão</button>
        </section>

        <section className="bloco">
          <h2>Letras e estilo</h2>
          <div className="campos-linha">
            <Campo rotulo="Fonte dos títulos">{(i) => <select id={i} value={f.fonteTitulo} onChange={(ev) => setF({ ...f, fonteTitulo: ev.target.value as Fonte })}>{Object.entries(FONTES).map(([k, v]) => <option key={k} value={k}>{v.nome}</option>)}</select>}</Campo>
            <Campo rotulo="Fonte do texto">{(i) => <select id={i} value={f.fonteTexto} onChange={(ev) => setF({ ...f, fonteTexto: ev.target.value as Fonte })}>{Object.entries(FONTES).map(([k, v]) => <option key={k} value={k}>{v.nome}</option>)}</select>}</Campo>
          </div>
          <div className="campo">
            <span className="rotulo-campo">Estilo</span>
            <Segmentos rotulo="Estilo" valor={f.estilo} opcoes={Object.entries(ESTILOS) as [Estilo, string][]} mudar={(v) => setF({ ...f, estilo: v })} />
          </div>
        </section>
      </fieldset>

      <aside className="amostra-identidade" style={amostra} aria-label="Amostra">
        <span className="amostra-titulo">Almoço do dia</span>
        <span className="amostra-linha"><span>Frango com legumes</span><span className="amostra-preco">R$ 24,00</span></span>
        <span className="amostra-desc">Peito de frango grelhado, arroz integral e legumes da estação.</span>
        <span className="amostra-linha"><span>Tilápia grelhada</span><span className="amostra-preco">R$ 32,00</span></span>
      </aside>

      {edita && (
        <div className="botoes acoes-fim">
          <button className="primario" disabled={!mudou || Boolean(ocupado)} onClick={() => void salvar()}>Salvar identidade visual</button>
          {mudou && <button className="discreto" disabled={Boolean(ocupado)} onClick={() => { setF(e.identidade); setExplicacao(null) }}>Desfazer mudanças</button>}
          {ocupado && <span className="entrada-status"><span className="girando" aria-hidden="true" />{ocupado}</span>}
        </div>
      )}
    </div>
  )
}
