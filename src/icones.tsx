/** Ícones de traço, 24 × 24, na cor do texto. Sempre ao lado de um texto, por isso escondidos do leitor de tela. */
const TRACOS = {
  inicio: 'M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z',
  ficha: 'M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM14 3v5h5M9 13h6M9 17h6',
  etiqueta: 'M3.5 12.6V4.5a1 1 0 0 1 1-1h8.1a1 1 0 0 1 .7.3l7.2 7.2a1 1 0 0 1 0 1.4l-8.1 8.1a1 1 0 0 1-1.4 0l-7.2-7.2a1 1 0 0 1-.3-.7zM8.5 8.5h.01',
  mais: 'M5 12h.01M12 12h.01M19 12h.01',
  seta: 'm9 5 7 7-7 7',
  mais_sinal: 'M12 5v14M5 12h14',
  ingrediente: 'M12 21c4.5-2 7-6 7-11a8 8 0 0 0-1-3.5C14 7 10 9 8.5 13M5 19c3-6 7-10 13-12.5M5 19c-.5-4 1-8 4-10.5',
  cardapio: 'M4 5a1 1 0 0 1 1-1h5l2 2 2-2h5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-5l-2 1-2-1H5a1 1 0 0 1-1-1zM12 6v15',
  relatorio: 'M5 20V10M10 20V4M15 20v-7M20 20V8M3 20h18',
  impressora: 'M7 9V3h10v6M7 17H5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2M7 14h10v7H7z',
  historico: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2',
  ajustes: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-1-3-2.2.2-1.3-1.5.3-2.2-3-1-1 2h-1.7l-1-2-3 1 .3 2.2L6.1 8.2 4 8l-1 3 2 1v1.7l-2 1 1 3 2.2-.2 1.3 1.5-.3 2.2 3 1 1-2h1.7l1 2 3-1-.3-2.2 1.3-1.5 2.2.2 1-3-2-1z',
  prato: 'M3 13h18a9 9 0 0 1-18 0zM8 9V6M12 9V4M16 9V7',
  sair: 'M15 4h3a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-3M10 8l-4 4 4 4M6 12h10',
  pessoa: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0',
  restaurante: 'M4 10h16v10H4zM3 10l2-6h14l2 6M10 20v-5h4v5',
  preparo: 'M5 11h14v6a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3zM3 11h18M9 7c0-1.5 1-2 1-3.5M14 7c0-1.5 1-2 1-3.5',
} as const
export type NomeIcone = keyof typeof TRACOS

export function Icone({ nome, className }: { nome: NomeIcone; className?: string }) {
  const largo = nome === 'mais'
  return (
    <svg viewBox="0 0 24 24" className={className ?? 'icone'} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={largo ? 3 : 1.8} strokeLinecap="round" strokeLinejoin="round">
      <path d={TRACOS[nome]} />
    </svg>
  )
}
