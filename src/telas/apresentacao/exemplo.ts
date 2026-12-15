import { CMV_PADRAO, precoParaCmv } from '../../../shared/preco.ts'

/** O prato de exemplo da apresentação: o mesmo bowl em todas as seções, para os números baterem. */
// Uma única porção de exemplo, com custos em centavos.
export const ingredientes = [
  ['Frango grelhado', 110, 510], ['Arroz integral', 100, 110], ['Abacate', 50, 175],
  ['Tomate-cereja', 45, 150], ['Repolho-roxo', 30, 75], ['Rúcula', 15, 100],
] as const
export const custoExemplo = ingredientes.reduce((s, item) => s + item[2], 0) / 100
export const custoInicial = custoExemplo.toFixed(2).replace('.', ',')
export const precoExemplo = precoParaCmv(custoExemplo, CMV_PADRAO)
export const metaExemplo = Math.round(CMV_PADRAO * 100)
export const porcao = ingredientes.reduce((s, item) => s + item[1], 0)
export const nutrientes = [
  ['Valor energético (kcal)', '129', '452'], ['Carboidratos (g)', '10', '36'],
  ['Proteínas (g)', '12', '41'], ['Gorduras totais (g)', '4,6', '16'],
]

