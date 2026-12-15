import fraunces from '@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2?url'
import archivo from '@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2?url'
import arimo4 from '@fontsource/arimo/files/arimo-latin-400-normal.woff2?url'
import arimo7 from '@fontsource/arimo/files/arimo-latin-700-normal.woff2?url'
import caveat4 from '@fontsource/caveat/files/caveat-latin-400-normal.woff2?url'
import caveat7 from '@fontsource/caveat/files/caveat-latin-700-normal.woff2?url'
import { FORMATOS, type Formato } from '../../shared/cardapio.ts'
import { paraPdf } from '../../shared/rotulo/pdf.ts'
import { baixar, nomeArquivo } from '../api.ts'
import { CSS_CARDAPIO } from './Vista.tsx'

/*
 * Exporta o cardápio exatamente como aparece na tela: o HTML vai para dentro de um SVG (foreignObject),
 * com fontes e imagens embutidas, e é desenhado num canvas na resolução de impressão.
 */

const ARQUIVOS_FONTE: [familia: string, url: string, peso: string, largura?: string][] = [
  ['Fraunces Variable', fraunces, '100 900'],
  ['Archivo Variable', archivo, '100 900', '62% 125%'],
  ['Arimo', arimo4, '400'],
  ['Arimo', arimo7, '700'],
  ['Caveat', caveat4, '400'],
  ['Caveat', caveat7, '700'],
]

const paraDataUrl = async (url: string): Promise<string> => {
  const r = await fetch(url)
  if (!r.ok) throw new Error('Não deu para carregar uma das imagens do cardápio.')
  const b = await r.blob()
  return await new Promise((ok, falha) => {
    const f = new FileReader()
    f.onload = () => ok(f.result as string)
    f.onerror = () => falha(new Error('Não deu para ler uma das imagens do cardápio.'))
    f.readAsDataURL(b)
  })
}

let fontesCss: Promise<string> | null = null
const fontesEmbutidas = (): Promise<string> =>
  (fontesCss ??= Promise.all(ARQUIVOS_FONTE.map(async ([familia, url, peso, largura]) =>
    `@font-face{font-family:'${familia}';src:url(${await paraDataUrl(url)}) format('woff2');font-weight:${peso};${largura ? `font-stretch:${largura};` : ''}font-display:block}`,
  )).then((x) => x.join('')))

const xml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')

/** Resolução de saída: impressos a 300 ppp; telas no tamanho em pixels do formato. */
export function escalaDe(formato: Formato): number {
  const f = FORMATOS[formato]
  return f.mm ? (f.mm[0] / 25.4) * 300 / f.w : 1
}

export async function rasterizarCardapio(el: HTMLElement, escala: number): Promise<HTMLCanvasElement> {
  const w = el.offsetWidth
  const h = el.offsetHeight
  const copia = el.cloneNode(true) as HTMLElement
  const originais = [...el.querySelectorAll('img')]
  const copias = [...copia.querySelectorAll('img')]
  await Promise.all(originais.map(async (img, i) => { copias[i]!.setAttribute('src', await paraDataUrl(img.currentSrc || img.src)) }))
  const html = new XMLSerializer().serializeToString(copia)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject x="0" y="0" width="${w}" height="${h}"><div xmlns="http://www.w3.org/1999/xhtml"><style>${xml(await fontesEmbutidas() + CSS_CARDAPIO)}</style>${html}</div></foreignObject></svg>`
  const img = new Image()
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  await img.decode().catch(() => { throw new Error('O navegador não conseguiu desenhar o cardápio. Use o Chrome ou o Edge para exportar.') })
  const cv = document.createElement('canvas')
  cv.width = Math.round(w * escala)
  cv.height = Math.round(h * escala)
  const g = cv.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, cv.width, cv.height)
  g.scale(escala, escala)
  g.drawImage(img, 0, 0, w, h)
  return cv
}

const blobDe = (cv: HTMLCanvasElement, tipo: string, q?: number): Promise<Blob> =>
  new Promise((ok, falha) => {
    try {
      cv.toBlob((b) => (b ? ok(b) : falha(new Error('Não deu para gerar a imagem.'))), tipo, q)
    } catch {
      falha(new Error('Este navegador bloqueia a exportação. Use o Chrome ou o Edge.'))
    }
  })

export async function exportarCardapio(el: HTMLElement, formato: Formato, tipo: 'png' | 'pdf', nome: string): Promise<void> {
  const cv = await rasterizarCardapio(el, escalaDe(formato))
  const arquivo = nomeArquivo(nome)
  if (tipo === 'png') {
    baixar(`${arquivo}.png`, await blobDe(cv, 'image/png'), 'image/png')
    return
  }
  const jpeg = new Uint8Array(await (await blobDe(cv, 'image/jpeg', 0.92)).arrayBuffer())
  const f = FORMATOS[formato]
  // Formatos de tela viram uma página do mesmo tamanho, a 96 px por polegada.
  const [wmm, hmm] = f.mm ?? [(el.offsetWidth * 25.4) / 96, (el.offsetHeight * 25.4) / 96]
  baixar(`${arquivo}.pdf`, paraPdf([{ w: wmm, h: hmm, prims: [], imagem: { jpeg, px: cv.width, py: cv.height } }], nome) as BlobPart, 'application/pdf')
}
