/**
 * Parâmetros da norma: IN 75/2020 (texto compilado) e RDC 429/2020.
 * Os valores de `PARAMETROS_PADRAO` podem ser ajustados em Ajustes, porque a norma está em revisão.
 */

export const NUTRIENTES = [
  { chave: 'energia', nome: 'Valor energético', curto: 'Valor energético', unidade: 'kcal', nivel: 0 },
  { chave: 'carboidratos', nome: 'Carboidratos', curto: 'Carboidratos', unidade: 'g', nivel: 0 },
  { chave: 'acucaresTotais', nome: 'Açúcares totais', curto: 'Açúcares totais', unidade: 'g', nivel: 1 },
  { chave: 'acucaresAdicionados', nome: 'Açúcares adicionados', curto: 'Aç adicionados', unidade: 'g', nivel: 2 },
  { chave: 'proteinas', nome: 'Proteínas', curto: 'Proteínas', unidade: 'g', nivel: 0 },
  { chave: 'gordurasTotais', nome: 'Gorduras totais', curto: 'Gorduras totais', unidade: 'g', nivel: 0 },
  { chave: 'gordurasSaturadas', nome: 'Gorduras saturadas', curto: 'Gord saturadas', unidade: 'g', nivel: 1 },
  { chave: 'gordurasTrans', nome: 'Gorduras trans', curto: 'Gord trans', unidade: 'g', nivel: 1 },
  { chave: 'fibras', nome: 'Fibras alimentares', curto: 'Fibras alimentares', unidade: 'g', nivel: 0 },
  { chave: 'sodio', nome: 'Sódio', curto: 'Sódio', unidade: 'mg', nivel: 0 },
] as const

export type Nutriente = (typeof NUTRIENTES)[number]['chave']
export const CHAVES_NUTRIENTE = NUTRIENTES.map((n) => n.chave) as Nutriente[]
export const nomeNutriente = (k: string): string =>
  k === 'lactose' ? 'Lactose' : (NUTRIENTES.find((n) => n.chave === k)?.nome ?? k)

export type Parametros = {
  /** Anexo II. Açúcares totais não têm valor de referência. */
  vdr: Record<Nutriente, number | null>
  /** Anexo IV. `null` = regra qualitativa (açúcares adicionados). */
  naoSignificativo: Record<Nutriente, number | null>
  /** Anexo XV, por 100 g ou 100 ml. */
  lupa: {
    solido: { acucaresAdicionados: number; gordurasSaturadas: number; sodio: number }
    liquido: { acucaresAdicionados: number; gordurasSaturadas: number; sodio: number }
  }
  /** g de lactose por 100 g acima da qual "CONTÉM LACTOSE" é obrigatório. */
  lactose: number
}

export const PARAMETROS_PADRAO: Parametros = {
  vdr: {
    energia: 2000, carboidratos: 300, acucaresTotais: null, acucaresAdicionados: 50, proteinas: 50,
    gordurasTotais: 65, gordurasSaturadas: 20, gordurasTrans: 2, fibras: 25, sodio: 2000,
  },
  naoSignificativo: {
    energia: 4, carboidratos: 0.5, acucaresTotais: 0.5, acucaresAdicionados: null, proteinas: 0.5,
    gordurasTotais: 0.5, gordurasSaturadas: 0.1, gordurasTrans: 0.1, fibras: 0.5, sodio: 5,
  },
  lupa: {
    solido: { acucaresAdicionados: 15, gordurasSaturadas: 6, sodio: 600 },
    liquido: { acucaresAdicionados: 7.5, gordurasSaturadas: 3, sodio: 300 },
  },
  lactose: 0.1,
}

/** Anexo XXII: kcal por grama. */
export const FATORES_ENERGIA = { carboidratos: 4, proteinas: 4, gordurasTotais: 9, fibras: 2 } as const

/** Alergênicos de declaração obrigatória, com o nome comum usado no rótulo. */
export const ALERGENICOS = [
  { id: 'trigo', nome: 'trigo', gluten: true },
  { id: 'centeio', nome: 'centeio', gluten: true },
  { id: 'cevada', nome: 'cevada', gluten: true },
  { id: 'aveia', nome: 'aveia', gluten: true },
  { id: 'crustaceos', nome: 'crustáceos', gluten: false },
  { id: 'ovo', nome: 'ovo', gluten: false },
  { id: 'peixe', nome: 'peixe', gluten: false },
  { id: 'amendoim', nome: 'amendoim', gluten: false },
  { id: 'soja', nome: 'soja', gluten: false },
  { id: 'leite', nome: 'leite', gluten: false },
  { id: 'amendoa', nome: 'amêndoa', gluten: false },
  { id: 'avela', nome: 'avelã', gluten: false },
  { id: 'castanha-de-caju', nome: 'castanha-de-caju', gluten: false },
  { id: 'castanha-do-para', nome: 'castanha-do-pará', gluten: false },
  { id: 'macadamia', nome: 'macadâmia', gluten: false },
  { id: 'nozes', nome: 'nozes', gluten: false },
  { id: 'peca', nome: 'pecã', gluten: false },
  { id: 'pistache', nome: 'pistache', gluten: false },
  { id: 'pinoli', nome: 'pinoli', gluten: false },
  { id: 'castanhas', nome: 'castanhas', gluten: false },
  { id: 'latex', nome: 'látex natural', gluten: false },
] as const
export type AlergenicoId = (typeof ALERGENICOS)[number]['id']
export const IDS_ALERGENICOS = ALERGENICOS.map((a) => a.id) as [AlergenicoId, ...AlergenicoId[]]
export const nomeAlergenico = (id: string): string => ALERGENICOS.find((a) => a.id === id)?.nome ?? id
export const temGluten = (id: string): boolean => ALERGENICOS.find((a) => a.id === id)?.gluten ?? false

/** Porções de referência do Anexo V com quantidade fixa (os pós para preparo ficaram de fora). */
export type PorcaoReferencia = { id: string; nome: string; qtd: number; un: 'g' | 'ml'; medida: string; grupo: string }
const G = {
  1: 'Pães, cereais, leguminosas e tubérculos', 2: 'Verduras, hortaliças e conservas', 3: 'Frutas e sucos',
  4: 'Leites e derivados', 5: 'Carnes e ovos', 6: 'Óleos, gorduras e oleaginosas', 7: 'Doces, bebidas e snacks',
  8: 'Pratos prontos, molhos e temperos',
} as const
const linhas: [keyof typeof G, string, number, 'g' | 'ml', string][] = [
  [8, 'Pratos preparados, prontos ou semiprontos', 100, 'g', 'unidade ou fração'],
  [8, 'Catchup e mostarda', 12, 'g', 'colher de sopa'],
  [8, 'Missô', 20, 'g', 'colher de sopa'],
  [8, 'Extrato de soja', 30, 'g', 'colher de sopa'],
  [8, 'Temperos completos', 5, 'g', 'colher de chá'],
  [4, 'Sobremesas lácteas', 120, 'g', 'unidade ou xícara'],
  [4, 'Bebida láctea', 200, 'ml', 'copo'],
  [4, 'Leites fermentados e iogurtes', 200, 'g', 'copo'],
  [4, 'Leite fluido', 200, 'ml', 'copo'],
  [4, 'Queijo ralado', 10, 'g', 'colher de sopa'],
  [4, 'Queijo cottage, minas, ricota e requeijão desnatados', 50, 'g', 'colher de sopa'],
  [4, 'Outros queijos', 30, 'g', 'colher de sopa ou fatia'],
  [5, 'Almôndegas à base de carnes', 80, 'g', 'unidade'],
  [5, 'Anchovas em conserva', 15, 'g', 'colher de sopa'],
  [5, 'Apresuntado e corned beef', 30, 'g', 'fatia'],
  [5, 'Peixes e mariscos em conserva', 60, 'g', 'unidade ou colher de sopa'],
  [5, 'Charque', 30, 'g', 'fração ou prato'],
  [5, 'Hambúrguer à base de carnes', 80, 'g', 'unidade'],
  [5, 'Linguiça e salsicha', 50, 'g', 'unidade ou fração'],
  [5, 'Kani-kama', 20, 'g', 'unidade'],
  [5, 'Preparações de carnes temperadas ou defumadas', 100, 'g', 'unidade'],
  [5, 'Preparações de carnes com farinhas ou empanadas', 130, 'g', 'unidade'],
  [5, 'Embutidos, fiambre e presunto', 40, 'g', 'unidade ou fatia'],
  [5, 'Peito de peru e blanquet', 60, 'g', 'unidade ou fatia'],
  [5, 'Patês', 10, 'g', 'colher de chá'],
  [1, 'Amidos e féculas', 20, 'g', 'colher de sopa'],
  [1, 'Arroz cru', 50, 'g', 'xícara'],
  [1, 'Aveia em flocos', 30, 'g', 'colher de sopa'],
  [1, 'Barra de cereais com até 10% de gordura', 30, 'g', 'unidade'],
  [1, 'Batata, mandioca e tubérculos cozidos a vácuo', 150, 'g', 'unidade ou xícara'],
  [1, 'Batata e mandioca pré-fritas congeladas', 85, 'g', 'unidade ou xícara'],
  [1, 'Salgados de tubérculos e cereais pré-fritos ou congelados', 85, 'g', 'unidade'],
  [1, 'Biscoitos salgados, integrais e grissines', 30, 'g', 'unidade'],
  [1, 'Bolos sem recheio', 60, 'g', 'fatia ou fração'],
  [1, 'Canjica (grão cru)', 50, 'g', 'xícara'],
  [1, 'Cereal matinal até 45 g por xícara', 30, 'g', 'xícara'],
  [1, 'Cereal matinal acima de 45 g por xícara', 40, 'g', 'xícara'],
  [1, 'Cereais integrais crus', 45, 'g', 'xícara'],
  [1, 'Farinhas de cereais e tubérculos', 50, 'g', 'xícara'],
  [1, 'Farelo de cereais e germe de trigo', 10, 'g', 'colher de sopa'],
  [1, 'Farinha láctea', 30, 'g', 'colher de sopa'],
  [1, 'Farofa pronta', 35, 'g', 'colher de sopa'],
  [1, 'Massa alimentícia seca', 80, 'g', 'prato ou xícara'],
  [1, 'Massa desidratada com recheio', 70, 'g', 'prato ou xícara'],
  [1, 'Massas frescas com e sem recheio', 100, 'g', 'prato ou xícara'],
  [1, 'Pães embalados, com ou sem recheio', 50, 'g', 'unidade ou fatia'],
  [1, 'Pão doce sem frutas', 40, 'g', 'unidade'],
  [1, 'Croissant e panificados sem recheio', 40, 'g', 'unidade'],
  [1, 'Pão de queijo e similares com recheio (resfriados ou congelados)', 40, 'g', 'unidade ou fatia'],
  [1, 'Pão de queijo e similares sem recheio (resfriados ou congelados)', 50, 'g', 'unidade ou fatia'],
  [1, 'Pipoca', 25, 'g', 'xícara'],
  [1, 'Torradas', 30, 'g', 'unidade'],
  [1, 'Tofu', 40, 'g', 'fatia'],
  [1, 'Trigo para quibe e proteína texturizada de soja', 50, 'g', 'xícara'],
  [1, 'Leguminosas secas', 60, 'g', 'xícara'],
  [1, 'Sagu', 30, 'g', 'colher de sopa'],
  [1, 'Massas para pastéis e panquecas', 30, 'g', 'unidade'],
  [1, 'Massa para tortas salgadas', 30, 'g', 'fração'],
  [1, 'Massa para pizza', 40, 'g', 'fatia'],
  [1, 'Farinha de rosca', 30, 'g', 'colher de sopa'],
  [1, 'Milanesas, almôndegas e hambúrgueres de soja', 80, 'g', 'unidade'],
  [2, 'Extrato concentrado de vegetais (triplo)', 30, 'g', 'colher de sopa'],
  [2, 'Concentrado de vegetais', 15, 'g', 'colher de sopa'],
  [2, 'Purê ou polpa de vegetais', 60, 'g', 'colher de sopa'],
  [2, 'Molho de tomate ou de outros vegetais', 60, 'g', 'colher de sopa'],
  [2, 'Picles e alcaparras', 15, 'g', 'colher de sopa'],
  [2, 'Sucos de vegetais, frutas e soja', 200, 'ml', 'copo'],
  [2, 'Vegetais desidratados (tomate seco, para sopa)', 40, 'g', 'colher de sopa'],
  [2, 'Vegetais em conserva (salmoura, vinagre, azeite)', 50, 'g', 'unidade ou xícara'],
  [2, 'Jardineira, milho, ervilha e outras conservas', 130, 'g', 'xícara'],
  [2, 'Vegetais empanados', 80, 'g', 'unidade'],
  [3, 'Polpa de frutas para sobremesas', 50, 'g', 'colher de sopa'],
  [3, 'Suco, néctar e bebidas de frutas', 200, 'ml', 'copo'],
  [3, 'Frutas desidratadas', 50, 'g', 'unidade'],
  [3, 'Uva passa', 30, 'g', 'colher de sopa'],
  [3, 'Fruta em conserva e salada de frutas', 140, 'g', 'unidade'],
  [6, 'Óleos vegetais', 13, 'ml', 'colher de sopa'],
  [6, 'Azeitona', 20, 'g', 'unidade'],
  [6, 'Bacon em pedaços', 10, 'g', 'fatia'],
  [6, 'Banha, gordura animal ou vegetal', 10, 'g', 'colher de sopa'],
  [6, 'Maionese e molhos à base de maionese', 12, 'g', 'colher de sopa'],
  [6, 'Manteiga e margarina', 10, 'g', 'colher de sopa'],
  [6, 'Molhos para salada à base de óleo', 13, 'ml', 'colher de sopa'],
  [6, 'Chantilly', 20, 'g', 'colher de sopa'],
  [6, 'Creme de leite', 15, 'g', 'colher de sopa'],
  [6, 'Leite de coco', 15, 'g', 'colher de sopa'],
  [6, 'Coco ralado', 12, 'g', 'colher de chá'],
  [6, 'Sementes oleaginosas', 15, 'g', 'colher de sopa'],
  [7, 'Açúcar', 5, 'g', 'colher de chá'],
  [7, 'Achocolatado e cacau em pó', 20, 'g', 'colher de sopa'],
  [7, 'Doces em corte', 40, 'g', 'fatia'],
  [7, 'Doces em pasta', 20, 'g', 'colher de sopa'],
  [7, 'Geleias', 20, 'g', 'colher de sopa'],
  [7, 'Mel, melado, leite condensado e xaropes', 20, 'g', 'colher de sopa'],
  [7, 'Sobremesa de gelatina pronta', 120, 'g', 'unidade'],
  [7, 'Balas, pirulitos e pastilhas', 20, 'g', 'unidade'],
  [7, 'Chocolates, bombons e confeitos', 25, 'g', 'unidade ou fração'],
  [7, 'Sorvetes', 60, 'g', 'bola ou unidade'],
  [7, 'Barra de cereais com mais de 10% de gordura, torrone e paçoca', 20, 'g', 'unidade'],
  [7, 'Bebidas não alcoólicas (chás, refrigerantes, soja)', 200, 'ml', 'copo'],
  [7, 'Biscoito doce', 30, 'g', 'unidade'],
  [7, 'Brownies e alfajores', 40, 'g', 'unidade'],
  [7, 'Frutas cristalizadas', 30, 'g', 'unidade'],
  [7, 'Panetone', 80, 'g', 'unidade ou fatia'],
  [7, 'Bolos com frutas, recheio ou cobertura', 60, 'g', 'unidade ou fatia'],
  [7, 'Croissant e panificados com recheio ou cobertura', 40, 'g', 'unidade'],
  [7, 'Snacks de cereais e farinhas', 25, 'g', 'xícara'],
  [7, 'Docinhos e coberturas para bolos', 20, 'g', 'colher de sopa'],
]
const slug = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
export const PORCOES: PorcaoReferencia[] = linhas.map(([g, nome, qtd, un, medida]) => ({
  id: slug(nome), nome, qtd, un, medida, grupo: G[g],
}))
export const PRATO_PRONTO = PORCOES[0]!.id
