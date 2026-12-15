import { test } from 'node:test'
import assert from 'node:assert/strict'
import { definirPorcao } from '../arredondar.ts'
import { NUTRIENTES } from '../norma.ts'
import { MODELOS_PADRAO, montarEtiqueta, type DadosRotulo } from './etiqueta.ts'
import { larguraTexto } from './metricas.ts'
import { paraPdf } from './pdf.ts'
import { paraZpl } from './zpl.ts'
import { quebrar } from './desenho.ts'

export const exemplo = (porcao = definirPorcao(350, 100, 'norma', null)): DadosRotulo => ({
  tabela: {
    unidade: 'g', porcao,
    linhas: NUTRIENTES.map((n, i) => ({ chave: n.chave, bruto100: 10 + i, brutoPorcao: 35 + i, por100: [148, 12, 2.1, 0, 14, 6.6, 1.4, 0, 2.3, 182][i]!, porPorcao: [148, 12, 2.1, 0, 14, 6.6, 1.4, 0, 2.3, 182][i]!, vd: n.chave === 'acucaresTotais' ? null : 7, ajustado: false })),
  },
  medidaCaseira: '2/7 da embalagem',
  advertencias: ['ALÉRGICOS: CONTÉM PEIXE E DERIVADOS DE LEITE.', 'CONTÉM LACTOSE', 'NÃO CONTÉM GLÚTEN'],
  lupas: ['acucaresAdicionados', 'gordurasSaturadas', 'sodio'],
  declaracoes: [],
})
export const campos = { nome: 'Salmão com arroz branco e legumes', pesoLiquido: '350 g', ingredientes: 'arroz, salmão, brócolis, cenoura, azeite de oliva, sal', lote: 'L123', fabricacao: '2026-12-14', validade: '2026-12-17', copias: 2 }

const dentro = (e: ReturnType<typeof montarEtiqueta>): boolean =>
  e.prims.every((p) => p.t !== 'texto' || (p.x >= -0.01 && p.x + larguraTexto(p.s, p.pt, p.negrito) * (p.ex ?? 1) <= e.w + 0.01 && p.y <= e.h + 0.01))

test('60 × 60 com advertências cabe, sem texto fora da etiqueta', () => {
  const e = montarEtiqueta(exemplo(), campos, MODELOS_PADRAO[0]!)
  assert.ok(e.cabe, `precisa ${JSON.stringify(e.precisa)}`)
  assert.ok(dentro(e))
})

test('rótulo completo com lupa de 3 nutrientes em 100 × 80', () => {
  const e = montarEtiqueta(exemplo(), campos, MODELOS_PADRAO[2]!)
  assert.ok(e.cabe, `precisa ${JSON.stringify(e.precisa)} formato ${e.formato}`)
  assert.ok(dentro(e))
})

test('etiqueta pequena demais: diz a altura necessária e não corta', () => {
  const e = montarEtiqueta(exemplo(), campos, { larguraMm: 50, alturaMm: 25, secoes: MODELOS_PADRAO[2]!.secoes })
  assert.equal(e.cabe, false)
  assert.ok(e.precisa!.h > 25)
})

test('palavra maior que a linha é partida', () => {
  const l = quebrar([{ s: 'a'.repeat(80) }], 10, 8)
  assert.ok(l.length > 1 && l.every((x) => larguraTexto(x[0]!.s, 8) <= 10.01))
})

test('PDF e ZPL bem formados', () => {
  const e = montarEtiqueta(exemplo(), campos, MODELOS_PADRAO[0]!)
  const pdf = new TextDecoder('latin1').decode(paraPdf([e], 'Teste'))
  assert.match(pdf, /^%PDF-1\.4[\s\S]*%%EOF$/)
  assert.match(pdf, /INFORMA\xC7\xC3O NUTRICIONAL/)
  const z = paraZpl({ w: 16, h: 2, pontos: Uint8Array.from([1, ...Array(14).fill(0), 1, ...Array(16).fill(1)]) }, 3)
  assert.match(z, /\^GFA,4,4,2,8001FFFF\^FS/)
  assert.match(z, /\^PQ3/)
})
