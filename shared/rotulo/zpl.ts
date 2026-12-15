/** Imagem monocromática: 1 = ponto preto, linha a linha. */
export type Bitmap = { w: number; h: number; pontos: Uint8Array }

export const pontosPorMm = (dpi: number): number => (dpi === 203 ? 8 : 11.8)

/**
 * ZPL com a etiqueta como imagem (^GFA): sai igual à pré-visualização em qualquer impressora que fale ZPL,
 * sem depender das fontes gravadas nela.
 */
export function paraZpl(b: Bitmap, copias: number): string {
  const porLinha = Math.ceil(b.w / 8)
  let hex = ''
  for (let y = 0; y < b.h; y++)
    for (let i = 0; i < porLinha; i++) {
      let byte = 0
      for (let k = 0; k < 8; k++) if (i * 8 + k < b.w && b.pontos[y * b.w + i * 8 + k]) byte |= 128 >> k
      hex += byte.toString(16).padStart(2, '0').toUpperCase()
    }
  const total = porLinha * b.h
  return `^XA\n^PW${b.w}\n^LL${b.h}\n^LH0,0\n^FO0,0^GFA,${total},${total},${porLinha},${hex}^FS\n^PQ${copias}\n^XZ\n`
}
