import { test } from 'node:test'
import assert from 'node:assert/strict'
import { strFromU8, unzipSync } from 'fflate'
import { barrarAlegacao } from './cardapio.ts'
import { lerXlsx } from './planilha.ts'
import { paginasRelatorio, relatorioPdf } from './relatorio.ts'
import { paraPdf } from './rotulo/pdf.ts'
import { escreverXlsx } from './xlsx.ts'

test('xlsx gravado pelo app é lido de volta, com números e texto especial', () => {
  const bytes = escreverXlsx([
    { nome: 'Custo: salmão/arroz', linhas: [['Item', 'Custo (R$)'], ['Salmão <fresco> & "limpo"', 12.5], ['Total', 14.25]], negrito: [2] },
    { nome: 'Custo: salmão/arroz', linhas: [['outra aba']] },
  ])
  assert.deepEqual(lerXlsx(bytes), [['Item', 'Custo (R$)'], ['Salmão <fresco> & "limpo"', '12.5'], ['Total', '14.25']])
  const wb = strFromU8(unzipSync(bytes)['xl/workbook.xml']!)
  assert.match(wb, /name="Custo  salmão arroz"/)
  assert.match(wb, /name="Custo  salmão arroz \(2\)"/)
})

test('relatório em PDF: a tabela longa quebra de página e repete o cabeçalho', () => {
  const linhas = Array.from({ length: 120 }, (_, i) => [`Prato ${i + 1} com um nome bem comprido para quebrar a linha da célula`, `R$ ${i},00`])
  const paginas = paginasRelatorio({ titulo: 'Pratos acima da meta', subtitulo: 'Gerado para teste', blocos: [{ tipo: 'pares', titulo: 'Resumo', pares: [['Pratos', '120']] }, { tipo: 'tabela', colunas: [{ titulo: 'Prato', peso: 3 }, { titulo: 'Preço', direita: true }], linhas }] }, '14/12/2026')
  assert.ok(paginas.length >= 3, `${paginas.length} páginas`)
  for (const p of paginas.slice(1)) assert.ok(p.prims.some((x) => x.t === 'texto' && x.s === 'Preço' && x.negrito), 'cabeçalho repetido')
  assert.ok(paginas.at(-1)!.prims.some((x) => x.t === 'texto' && x.s.includes(`página ${paginas.length} de ${paginas.length}`)))
  for (const p of paginas) for (const x of p.prims) if (x.t === 'texto') assert.ok(x.y <= 297 - 10, 'nada passa do rodapé')
  const pdf = new TextDecoder('latin1').decode(relatorioPdf({ titulo: 'T', blocos: [{ tipo: 'texto', texto: 'oi' }] }, 'hoje'))
  assert.match(pdf, /^%PDF-1\.4/)
  assert.match(pdf, /\/Count 1/)
})

test('PDF com imagem JPEG na página inteira', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0xff, 0xd9])
  const bytes = paraPdf([{ w: 210, h: 297, prims: [], imagem: { jpeg, px: 1, py: 1 } }, { w: 297, h: 420, prims: [], imagem: { jpeg, px: 1, py: 1 } }], 'Cardápio')
  const s = new TextDecoder('latin1').decode(bytes)
  assert.equal((s.match(/\/Subtype \/Image/g) ?? []).length, 2)
  assert.match(s, /\/MediaBox \[0 0 841\.89 1190\.551\]/)
  // A tabela de referências aponta para o início de cada objeto.
  const xref = Number(s.match(/startxref\n(\d+)/)![1])
  const offs = [...s.slice(xref).matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1]))
  offs.forEach((o, i) => assert.ok(s.startsWith(`${i + 1} 0 obj`, o), `objeto ${i + 1}`))
})

test('descrição com promessa de saúde ou alegação nutricional é barrada', () => {
  for (const t of ['Prato leve e saudável', 'Rico em proteínas', 'Marmita fit de frango', 'Sem glúten e sem lactose', 'Ajuda a emagrecer', 'Só 300 calorias'])
    assert.ok(barrarAlegacao(t), t)
  for (const t of ['Salmão assado com arroz branco, brócolis e cenoura.', 'Cubos de coxão mole grelhados com arroz integral e melado.'])
    assert.equal(barrarAlegacao(t), null, t)
})
