import { randomUUID } from 'node:crypto'
import { PORCOES } from '../shared/norma.ts'
import { ingredienteDaTaco } from '../shared/taco.ts'
import { novoPrato, type Ingrediente, type Item, type PrecoCompra, type Prato } from '../shared/tipos.ts'
import { gravarDoc, type Banco } from './db.ts'
import { ACUCARES, TACO } from './estado.ts'

const hoje = (): string => new Date().toLocaleDateString('sv-SE')
const EXEMPLO = 'Exemplo: confira no rótulo do fornecedor'

/** Os três pratos do documento de requisitos. Preços e valores digitados são exemplos. */
export async function carregarExemplos(db: Banco, por: string): Promise<void> {
  const todos: Ingrediente[] = []
  const ing = (tacoId: number, preco: [number, PrecoCompra['unidade'], number], ajuste: (i: Ingrediente) => void = () => {}): Ingrediente => {
    const i = ingredienteDaTaco(TACO.find((l) => l[0] === tacoId)!, ACUCARES, randomUUID())
    i.precos = [{ id: randomUUID(), data: hoje(), fornecedor: 'Exemplo', tamanho: preco[0], unidade: preco[1], valor: preco[2] }]
    ajuste(i)
    todos.push(i)
    return i
  }
  // Só os ingredientes do salmão já vêm conferidos; os outros mostram como o app pergunta.
  const conferido = (i: Ingrediente): void => { i.conferido = true }
  const salmao = ing(316, [1, 'kg', 109.9], (i) => { conferido(i); i.fatorCorrecao = 1.08 })
  const arroz = ing(3, [5, 'kg', 32.5], (i) => { conferido(i); i.preparos = [{ nome: 'cozido', fator: 2.5 }] })
  const brocolis = ing(100, [1, 'kg', 14.9], (i) => { conferido(i); i.fatorCorrecao = 1.6 })
  const cenoura = ing(109, [1, 'kg', 5.9], (i) => { conferido(i); i.fatorCorrecao = 1.15 })
  const azeite = ing(260, [500, 'ml', 39.9], conferido)
  const sal = ing(517, [1, 'kg', 3.2], (i) => { conferido(i); i.nome = 'Sal'; i.nomeRotulo = 'sal' })
  const coxao = ing(352, [1, 'kg', 46.9], (i) => { i.fatorCorrecao = 1.05; i.preparos = [{ nome: 'grelhado', fator: 0.65 }] })
  const integral = ing(1, [1, 'kg', 8.9], (i) => { i.preparos = [{ nome: 'cozido', fator: 2.9 }] })
  const melado = ing(508, [500, 'ml', 18], (i) => { i.composicao.acucaresTotais = { v: 74, fonte: EXEMPLO, estimado: true } })
  const condensado = ing(453, [395, 'g', 7.49], (i) => {
    i.composicao.acucaresTotais = { v: 54, fonte: EXEMPLO, estimado: true }
    i.composicao.acucaresAdicionados = { v: 43, fonte: EXEMPLO, estimado: true }
    i.composicao.lactose = { v: 11, fonte: EXEMPLO, estimado: true }
  })
  const ovo = ing(489, [12, 'un', 13.9], (i) => { i.pesoUnidade = 50 })
  const creme = ing(447, [200, 'g', 4.59], (i) => { i.composicao.lactose = { v: 2.9, fonte: EXEMPLO, estimado: true } })
  const acucar = ing(494, [1, 'kg', 4.79], (i) => { i.nome = 'Açúcar refinado'; i.nomeRotulo = 'açúcar' })
  for (const i of todos) await gravarDoc(db, 'ingrediente', i, 0, por)

  const it = (i: Ingrediente, qtd: number, unidade: Item['unidade'], estado: Item['estado'], fator: number | null, preparo = ''): Item =>
    ({ id: randomUUID(), ref: { tipo: 'ingrediente', id: i.id }, qtd, unidade, estado, fator, preparo })
  const extra = (nome: string, custo: number) => ({ id: randomUUID(), nome, custo })
  const pratoPronto = PORCOES[0]!.id
  const pratos: Prato[] = [
    {
      ...novoPrato(randomUUID(), 'Salmão com arroz branco e legumes', pratoPronto),
      itens: [it(salmao, 180, 'g', 'cru', 0.74, 'assado'), it(arroz, 150, 'g', 'pronto', 2.5, 'cozido'), it(brocolis, 60, 'g', 'pronto', 1), it(cenoura, 50, 'g', 'pronto', 1), it(azeite, 10, 'ml', 'cru', 1), it(sal, 1.5, 'g', 'cru', 1)],
      semContaminacaoGluten: true,
      conteudo: 400,
      preco: { cmvAlvo: null, extras: [extra('Embalagem com tampa', 1.35), extra('Etiqueta e ribbon', 0.12)], praticado: null, concorrentes: [] },
    },
    {
      ...novoPrato(randomUUID(), 'Cochão mole com arroz integral', pratoPronto),
      conteudo: 225,
      itens: [it(coxao, 150, 'g', 'cru', 0.65, 'grelhado'), it(integral, 100, 'g', 'pronto', 2.9, 'cozido'), it(melado, 20, 'ml', 'cru', 1)],
      preco: { cmvAlvo: null, extras: [extra('Embalagem com tampa', 1.35)], praticado: null, concorrentes: [] },
    },
    {
      ...novoPrato(randomUUID(), 'Pudim de leite condensado', PORCOES.find((p) => p.nome === 'Sobremesas lácteas')!.id),
      itens: [it(condensado, 395, 'g', 'cru', 1), it(creme, 200, 'g', 'cru', 1), it(ovo, 3, 'un', 'cru', 1), it(acucar, 100, 'g', 'cru', 1)],
      pesoFinal: 760,
      conteudo: 120,
      preco: { cmvAlvo: null, extras: [extra('Pote de 120 g', 0.65)], praticado: 12, concorrentes: [] },
    },
  ]
  for (const p of pratos) await gravarDoc(db, 'prato', p, 0, por)
}
