import { test } from 'node:test'
import assert from 'node:assert/strict'
import { strToU8, zipSync } from 'fflate'
import { pontuar, sugerir, type Candidato } from './busca.ts'
import { valoresPor100 } from './fornecedor.ts'
import { ajustarZpl, lerHS, novaImpressora, situacaoZebra, zplTeste } from './impressora.ts'
import { converterMedida } from './medidas.ts'
import { aplicarMapeamento, assinaturaCabecalho, lerCsv, lerXlsx, numeroBR, sugerirMapeamento, textoDoDocx } from './planilha.ts'

test('medidas faladas viram g ou ml pela tabela do Anexo VII', () => {
  assert.deepEqual(converterMedida(2, 'colheres de sopa'), { qtd: 20, unidade: 'ml', medida: '2 colheres de sopa', estimada: false })
  assert.deepEqual(converterMedida(1, 'xícara'), { qtd: 200, unidade: 'ml', medida: '1 xícara de chá', estimada: false })
  assert.equal(converterMedida(1, 'concha')!.estimada, true)
  assert.deepEqual(converterMedida(0.5, 'quilo'), { qtd: 0.5, unidade: 'kg', medida: null, estimada: false })
  assert.deepEqual(converterMedida(150, 'gramas'), { qtd: 150, unidade: 'g', medida: null, estimada: false })
  assert.deepEqual(converterMedida(3, 'dentes'), { qtd: 3, unidade: 'un', medida: null, estimada: false })
  assert.equal(converterMedida(1, 'punhado'), null)
})

test('a busca aproximada acha o ingrediente mesmo com erro de grafia', () => {
  const base: Candidato[] = [
    { tipo: 'taco', id: '1', nome: 'Carne, bovina, coxão mole, sem gordura, cru' },
    { tipo: 'taco', id: '2', nome: 'Carne, bovina, coxão duro, sem gordura, cru' },
    { tipo: 'taco', id: '3', nome: 'Arroz, integral, cozido' },
    { tipo: 'ingrediente', id: 'a', nome: 'Arroz, integral, cozido' },
    { tipo: 'taco', id: '4', nome: 'Melado' },
  ]
  const s = sugerir(['cochão mole'], base)
  assert.equal(s[0]!.id, '1')
  assert.ok(pontuar('cochão mole', 'Carne, bovina, coxão mole, sem gordura, cru') > pontuar('cochão mole', 'Carne, bovina, coxão duro, sem gordura, cru'))
  // O já cadastrado vem antes do mesmo alimento ainda na TACO.
  assert.equal(sugerir(['arroz integral'], base)[0]!.tipo, 'ingrediente')
  assert.deepEqual(sugerir(['parafuso'], base), [])
})

test('"sem" e "com" decidem a sugestão: s/ pele não vira com pele', () => {
  const frango: Candidato[] = [
    { tipo: 'taco', id: 'com', nome: 'Frango, peito, com pele, cru' },
    { tipo: 'taco', id: 'sem', nome: 'Frango, peito, sem pele, cru' },
  ]
  assert.equal(sugerir(['peito de frango s/ pele'], frango)[0]!.id, 'sem')
  assert.equal(sugerir(['Frango, peito, sem pele, cru'], frango)[0]!.id, 'sem')
  assert.equal(sugerir(['peito de frango c/ pele'], frango)[0]!.id, 'com')
  // Sem dizer nada sobre a pele, as duas continuam aparecendo.
  assert.equal(sugerir(['peito de frango'], frango).length, 2)
})

test('o rótulo do fornecedor vira valores por 100 g sem IA', () => {
  const v = valoresPor100({ porcaoQtd: 30, porcaoUnidade: 'g', porPorcao: { carboidratos: 6, sodio: 120, proteinas: null }, por100: { gordurasTotais: 10 } })
  assert.deepEqual(v.find((x) => x.chave === 'carboidratos'), { chave: 'carboidratos', valor100: 20, origem: 'convertido da porção de 30 g' })
  assert.equal(v.find((x) => x.chave === 'sodio')!.valor100, 400)
  assert.equal(v.find((x) => x.chave === 'gordurasTotais')!.origem, 'coluna de 100 g')
  assert.equal(v.find((x) => x.chave === 'proteinas'), undefined)
})

test('planilhas: csv com ponto e vírgula, xlsx e mapeamento lembrado pelo cabeçalho', () => {
  const csv = lerCsv('﻿Produto;Qtd;Unidade;Preço\r\n"Cochão mole";150;g;"R$ 7,38"\r\nArroz integral;100 g;;0,31\r\n')
  assert.deepEqual(csv[0], ['Produto', 'Qtd', 'Unidade', 'Preço'])
  const m = sugerirMapeamento(csv[0]!)!
  assert.deepEqual(m, { produto: 0, qtd: 1, unidade: 2, preco: 3 })
  const l = aplicarMapeamento(csv.slice(1), m)
  assert.deepEqual(l.map((x) => [x.produto, x.qtd, x.unidade, x.preco]), [['Cochão mole', 150, 'g', 7.38], ['Arroz integral', 100, 'g', 0.31]])
  assert.equal(assinaturaCabecalho(['Produto', 'Preço']), 'produto|preco')
  assert.equal(numeroBR('1.234,5'), 1234.5)
  assert.equal(numeroBR('1.500'), 1500)
  assert.equal(numeroBR('abc'), null)

  const xml = (s: string): Uint8Array => strToU8(s)
  const xlsx = zipSync({
    'xl/sharedStrings.xml': xml('<sst><si><t>Ingrediente</t></si><si><t>Peso (g)</t></si><si><t>Feijão &amp; caldo</t></si></sst>'),
    'xl/worksheets/sheet1.xml': xml('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="C2"><v>250</v></c></row></sheetData></worksheet>'),
  })
  assert.deepEqual(lerXlsx(xlsx), [['Ingrediente', '', 'Peso (g)'], ['Feijão & caldo', '', '250']])
  assert.equal(sugerirMapeamento(['Ingrediente', '', 'Peso (g)'])!.qtd, 2)

  const docx = zipSync({ 'word/document.xml': xml('<w:document><w:body><w:p><w:r><w:t>Pudim</w:t></w:r></w:p><w:p><w:r><w:t>395 g de leite condensado</w:t></w:r></w:p></w:body></w:document>') })
  assert.equal(textoDoDocx(docx), 'Pudim\n395 g de leite condensado')
})

test('xlsx: célula numérica com três casas não vira milhar', () => {
  const n = (ref: string, v: string, resto = ''): string => `<c r="${ref}"${resto}><v>${v}</v></c>`
  const t = (ref: string, v: string): string => `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`
  const linha = (i: number, nome: string, qtd: string, un: string, preco: string): string => `<row r="${i}">${t(`A${i}`, nome)}${n(`B${i}`, qtd, ' s="2" t="n"')}${t(`C${i}`, un)}${n(`D${i}`, preco)}</row>`
  const xlsx = zipSync({
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet><sheetData><row r="1">${t('A1', 'Produto')}${t('B1', 'Qtd')}${t('C1', 'Unidade')}${t('D1', 'Preço')}</row>${
      linha(2, 'Arroz', '0.125', 'kg', '1.125')}${linha(3, 'Farinha', '1500', 'g', '6.755')}${linha(4, 'Fermento', '1.2E-2', 'kg', '3.3000000000000003')}</sheetData></worksheet>`),
  })
  const [cab, ...dados] = lerXlsx(xlsx)
  const l = aplicarMapeamento(dados, sugerirMapeamento(cab!)!)
  assert.deepEqual(l.map((x) => [x.produto, x.qtd, x.unidade, x.preco]), [['Arroz', 0.125, 'kg', 1.125], ['Farinha', 1500, 'g', 6.755], ['Fermento', 0.012, 'kg', 3.3]])
  // A conferência mostra a linha como a pessoa a vê no Excel.
  assert.equal(l[0]!.texto, 'Arroz | 0,125 | kg | 1,125')
})

test('planilha com número em texto: zero à esquerda é decimal, e "1.250" em kg ou litro é 1,25', () => {
  assert.equal(numeroBR('0.125'), 0.125)
  const m = { produto: 0, qtd: 1, unidade: 2, preco: 3 }
  const l = aplicarMapeamento([['Carne', '1.250', 'kg', '1.250'], ['Leite', '1.250 L', '', ''], ['Farinha', '1.250', 'g', '']], m)
  assert.deepEqual(l.map((x) => [x.qtd, x.unidade, x.preco]), [[1.25, 'kg', 1250], [1.25, 'L', null], [1250, 'g', null]])
})

test('sem coluna de unidade, vale a que está no título da quantidade', () => {
  const ler = (titulo: string, ...celulas: string[]) => aplicarMapeamento(celulas.map((c) => ['Arroz', c]), { produto: 0, qtd: 1, unidade: null, preco: null }, ['Produto', titulo]).map((x) => [x.qtd, x.unidade])
  assert.deepEqual(ler('Peso (kg)', '0,125', '1.250'), [[0.125, 'kg'], [1.25, 'kg']])
  // A unidade escrita na célula manda mais que a do título.
  assert.deepEqual(ler('Peso (kg)', '150 g'), [[150, 'g']])
  assert.deepEqual(ler('Quantidade em ml', '200'), [[200, 'ml']])
  // Título sem unidade, ou com mais de uma, não decide nada.
  assert.deepEqual(ler('Quantidade', '200'), [[200, '']])
  assert.deepEqual(ler('Peso (g/ml)', '200'), [[200, '']])
})

test('estado da Zebra pelo ~HS e ajuste do ZPL', () => {
  const ok = '\x02030,0,0,0640,000,0,0,0,000,0,0,0\x03\r\n\x02001,0,0,0,1,2,6,0,00000000,1,000\x03\r\n\x021234,0\x03\r\n'
  const e = lerHS(ok)!
  assert.equal(situacaoZebra(e, 'termica'), 'pronta')
  const semPapel = ok.replace('030,0,0', '030,1,0')
  assert.equal(situacaoZebra(lerHS(semPapel), 'termica'), 'sem-etiqueta')
  const tampa = ok.replace('001,0,0,0', '001,0,1,0')
  assert.equal(situacaoZebra(lerHS(tampa), 'termica'), 'tampa-aberta')
  const ribbon = ok.replace('001,0,0,0', '001,0,0,1')
  assert.equal(situacaoZebra(lerHS(ribbon), 'termica'), 'pronta')
  assert.equal(situacaoZebra(lerHS(ribbon), 'ribbon'), 'sem-ribbon')
  assert.equal(lerHS('lixo'), null)
  assert.equal(situacaoZebra(null, 'termica'), 'desconectada')

  const imp = { ...novaImpressora('z'), escuridao: 8, deslocamentoXMm: 1, deslocamentoYMm: -0.5 }
  const z = ajustarZpl('^XA\n^PW480\n^LL480\n^LH0,0\n^FO0,0^GFA,1,1,1,00^FS\n^PQ2\n^XZ\n', imp)
  assert.ok(z.startsWith('~SD08\n^XA\n^MTD\n^MNY'))
  assert.match(z, /\^LH8,-4/)
  assert.doesNotMatch(z, /\^LH0,0/)
  assert.match(zplTeste(imp), /\^GB/)
})
