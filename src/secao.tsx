import type { ReactNode } from 'react'
import { Icone } from './icones.tsx'

/** Seção que abre e fecha, com uma linha de resumo no cabeçalho. O conteúdo só monta aberto. */
export function SecaoAbreFecha({ id, nome, resumo, aberta, alternar, children }: {
  id: string; nome: string; resumo: ReactNode; aberta: boolean; alternar: () => void; children: () => ReactNode
}) {
  return (
    <section id={`secao-${id}`} className={`secao-ficha${aberta ? ' aberta' : ''}`}>
      <h2>
        <button className="secao-cabeca" aria-expanded={aberta} aria-controls={`corpo-${id}`} onClick={alternar}>
          <span className="secao-nome">{nome}</span>
          <span className="secao-resumo">{resumo}</span>
          <Icone nome="seta" className="secao-seta" />
        </button>
      </h2>
      {aberta && <div className="secao-corpo" id={`corpo-${id}`}>{children()}</div>}
    </section>
  )
}
