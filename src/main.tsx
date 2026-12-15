import './compat.ts'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// A interface: Manrope nos títulos e botões, Inter no texto, nos campos e nas tabelas.
import '@fontsource-variable/manrope/wght.css'
import '@fontsource-variable/inter/wght.css'
// A etiqueta usa Arimo (métrica de Arial); o cardápio oferece Fraunces, Archivo, Arimo e Caveat.
import '@fontsource/arimo/latin-400.css'
import '@fontsource/arimo/latin-700.css'
import '@fontsource-variable/archivo/wdth.css'
import '@fontsource-variable/fraunces/wght.css'
import '@fontsource/caveat/latin-400.css'
import '@fontsource/caveat/latin-700.css'
import './estilo.css'
import { App } from './App.tsx'
import { ProtecaoDeErro } from './ProtecaoDeErro.tsx'

createRoot(document.getElementById('raiz')!).render(
  <StrictMode>
    <ProtecaoDeErro>
      <App />
    </ProtecaoDeErro>
  </StrictMode>,
)
