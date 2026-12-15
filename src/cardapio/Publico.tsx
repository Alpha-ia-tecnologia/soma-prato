import { useEffect, useState } from 'react'
import { FORMATOS, type CardapioPronto } from '../../shared/cardapio.ts'
import { Escala, VistaCardapio } from './Vista.tsx'

/** Endereço aberto pelo QR code: só a última versão publicada, sem login (RF-80). */
export function CardapioPublico({ codigo }: { codigo: string }) {
  const [c, setC] = useState<CardapioPronto | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  useEffect(() => {
    fetch(`/publico/cardapio/${encodeURIComponent(codigo)}`)
      .then(async (r) => {
        const d = (await r.json().catch(() => ({}))) as { pronto?: CardapioPronto; erro?: string }
        if (!r.ok || !d.pronto) throw new Error(d.erro ?? 'Este cardápio não está publicado.')
        setC(d.pronto)
        document.title = [d.pronto.titulo, d.pronto.empresa].filter(Boolean).join(', ')
      })
      .catch((e: Error) => setErro(e.message === 'Failed to fetch' ? 'Sem conexão. Tente de novo em instantes.' : e.message))
  }, [codigo])

  if (erro) return <div className="tela-cheia"><div className="cartao-entrada"><h1>Cardápio indisponível</h1><p>{erro}</p></div></div>
  if (!c) return <div className="tela-cheia"><p>Carregando o cardápio…</p></div>
  const f = FORMATOS[c.formato]
  const cores = c.identidade.cores
  const fundo = c.layout.fundo === 'escuro' ? cores.texto : c.layout.fundo === 'cor' ? cores.destaque : cores.fundo
  return (
    <main className="cardapio-publico" style={{ background: fundo }}>
      <div className="cardapio-publico-folha" style={{ maxWidth: f.w }}>
        <Escala largura={f.w} altura={f.h}>
          <VistaCardapio c={c} urlImagem={(id) => `/publico/cardapio/${encodeURIComponent(codigo)}/imagem/${encodeURIComponent(id)}`} />
        </Escala>
      </div>
    </main>
  )
}
