import { randomBytes, randomUUID } from 'node:crypto'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8 } from 'fflate'
import { novoIngrediente, novoPrato, type Ingrediente, type Item, type Prato, type PrecoCompra, type Unidade } from '../../shared/tipos.ts'
import { escreverXlsx } from '../../shared/xlsx.ts'
import { gravarConfig, gravarDoc, type Banco } from '../db.ts'
import { bancoDoEsquema } from '../pg/banco.ts'
import { criarEsquemaPlataforma } from '../pg/esquema.ts'
import { encerrarPool, poolDeTeste } from '../pg/teste.ts'
import { criarEmpresa } from './banco.ts'
import { compararPlanilha, conferirPlanilhas, relatorioTexto, semGravar } from './planilhas.ts'

const limpar: (() => Promise<unknown>)[] = []
after(async () => {
  for (const f of limpar) await f()
  await encerrarPool()
})

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const xlsx = (...linhas: (string | number | null)[][]): Uint8Array => escreverXlsx([{ nome: 'Receita', linhas }])
const CAB = ['Produto', 'Qtd', 'Unidade', 'Preço']

test('compara a leitura antiga com a nova e devolve só as linhas que mudam', () => {
  const d = compararPlanilha(xlsx(CAB, ['Arroz', 0.125, 'kg', 1.5], ['Carne', 1.125, 'kg', 48.9], ['Azeite', 0.1, 'L', 7], ['Farinha', 1500, 'g', 6.755], ['Sal', 2.5, 'g', 0.01]), XLSX, {})
  assert.deepEqual(d, [
    { produto: 'Arroz', peso: { antes: { qtd: 125, unidade: 'kg' }, certo: { qtd: 0.125, unidade: 'kg' } }, preco: { antes: { valor: 1.5, tamanho: 125, unidade: 'kg' }, certo: { valor: 1.5, tamanho: 0.125, unidade: 'kg' } } },
    { produto: 'Carne', peso: { antes: { qtd: 1125, unidade: 'kg' }, certo: { qtd: 1.125, unidade: 'kg' } }, preco: { antes: { valor: 48.9, tamanho: 1125, unidade: 'kg' }, certo: { valor: 48.9, tamanho: 1.125, unidade: 'kg' } } },
    { produto: 'Farinha', peso: null, preco: { antes: { valor: 6755, tamanho: 1500, unidade: 'g' }, certo: { valor: 6.755, tamanho: 1500, unidade: 'g' } } },
  ])
})

test('unidade só no título: 0,5 kg gravado como 0,5 g aparece; 0,125 kg gravado como 125 g estava certo', () => {
  const d = compararPlanilha(xlsx(['Produto', 'Peso (kg)'], ['Arroz', 0.5], ['Feijão', 0.125]), XLSX, {})
  assert.deepEqual(d, [{ produto: 'Arroz', peso: { antes: { qtd: 0.5, unidade: 'g' }, certo: { qtd: 0.5, unidade: 'kg' } }, preco: null }])
})

test('usa as colunas que a pessoa escolheu na importação, e lê csv', () => {
  const csv = strToU8('Produto;Qtd;Unidade;Peso real\r\nCarne;9;kg;1.250\r\n')
  assert.deepEqual(compararPlanilha(csv, 'text/csv', {}), [])
  const [d] = compararPlanilha(csv, 'text/csv', { 'produto|qtd|unidade|peso real': { produto: 0, qtd: 3, unidade: 2, preco: null } })
  assert.deepEqual(d!.peso, { antes: { qtd: 1250, unidade: 'kg' }, certo: { qtd: 1.25, unidade: 'kg' } })
})

// ---------- No banco ----------
async function restaurante(nome = 'Cantina Teste') {
  const esquema = `p_${randomBytes(4).toString('hex')}`
  const pool = poolDeTeste()
  await criarEsquemaPlataforma({ query: (s) => pool.query(s) }, esquema)
  const p = bancoDoEsquema(pool, esquema)
  const e = await criarEmpresa(p, { nome: `${nome} ${esquema}` })
  const arquivos = mkdtempSync(join(tmpdir(), 'planilhas-'))
  mkdirSync(join(arquivos, e.id))
  limpar.push(async () => { await pool.query(`DROP SCHEMA ${e.esquema} CASCADE`); await pool.query(`DROP SCHEMA ${esquema} CASCADE`); rmSync(arquivos, { recursive: true }) })
  const db = bancoDoEsquema(pool, e.esquema)
  const guardar = async (bytes: Uint8Array, noDisco = true, tipo = XLSX): Promise<string> => {
    const id = randomUUID()
    if (noDisco) writeFileSync(join(arquivos, e.id, id), bytes)
    await db.rodar('INSERT INTO arquivos (id, em, usuario, nome, tipo, tamanho) VALUES (?, ?, ?, ?, ?, ?)', id, '2026-12-10T12:00:00Z', 'Ana', 'receita.xlsx', tipo, bytes.length)
    return id
  }
  return { p, db, e, arquivos, guardar, conferir: () => conferirPlanilhas(p, (s) => bancoDoEsquema(pool, s), arquivos) }
}
const ingrediente = async (db: Banco, nome: string, ...precos: Omit<PrecoCompra, 'id'>[]): Promise<Ingrediente> => {
  const i = { ...novoIngrediente(randomUUID(), nome), precos: precos.map((x) => ({ ...x, id: randomUUID() })) }
  await gravarDoc(db, 'ingrediente', i, 0, 'Ana')
  return i
}
const item = (i: Ingrediente, qtd: number, unidade: Unidade): Item => ({ id: randomUUID(), ref: { tipo: 'ingrediente', id: i.id }, qtd, unidade, estado: 'cru', fator: null, preparo: '' })
const ficha = async (db: Banco, nome: string, itens: Item[], arquivoId: string | null, mais: Partial<Prato> = {}): Promise<Prato> => {
  const p = { ...novoPrato(randomUUID(), nome, 'pratos'), itens, origens: [{ arquivoId, registroId: null, tipo: 'planilha' as const, nome: 'receita.xlsx', em: '2026-12-10T12:00:00Z' }], ...mais }
  await gravarDoc(db, 'prato', p, 0, 'Ana')
  return p
}
const importado = { data: '2026-12-10', fornecedor: 'Ficha importada' }

test('acha na ficha o peso e o preço errados, e deixa de fora o que já foi corrigido', async () => {
  const { db, guardar, conferir, e } = await restaurante()
  const arq = await guardar(xlsx(CAB, ['Arroz integral cozido', 0.125, 'kg', 1.125], ['Carne moída', 1.125, 'kg', 48.9], ['Sal', 2.5, 'g', 0.01]))
  const arroz = await ingrediente(db, 'Arroz, integral, cozido', { ...importado, tamanho: 125, unidade: 'kg', valor: 1125 })
  const carne = await ingrediente(db, 'Carne, bovina, moída', { ...importado, tamanho: 1125, unidade: 'kg', valor: 48.9 }, { data: '2026-12-15', fornecedor: 'Açougue', tamanho: 1, unidade: 'kg', valor: 42 })
  const sal = await ingrediente(db, 'Sal')
  const errada = await ficha(db, 'Prato errado', [item(arroz, 125, 'kg'), item(carne, 1.125, 'kg'), item(sal, 2.5, 'g')], arq)
  await db.rodar('INSERT INTO versoes (id, prato_id, numero, assinatura, snapshot, aprovado_por, aprovado_em) VALUES (?, ?, 1, ?, ?, ?, ?)', randomUUID(), errada.id, 'x', '{}', 'Ana', '2026-12-11T12:00:00Z')
  await ficha(db, 'Já corrigida', [item(arroz, 0.125, 'kg')], await guardar(xlsx(CAB, ['Arroz', 0.125, 'kg', null])))
  await ficha(db, 'Feita à mão', [item(arroz, 125, 'kg')], null, { origens: [] })

  const [r] = await conferir()
  assert.deepEqual([r!.apelido, r!.importadas, r!.fichas.length], [e.apelido, 2, 1])
  const f = r!.fichas[0]!
  assert.deepEqual([f.nome, f.aprovada, f.semOriginal], ['Prato errado', true, false])
  // A carne já foi corrigida na receita; o arroz não.
  assert.deepEqual(f.pesos, [{ ingrediente: 'Arroz, integral, cozido', produto: 'Arroz integral cozido', antes: { qtd: 125, unidade: 'kg' }, certo: { qtd: 0.125, unidade: 'kg' } }])
  // O preço errado da carne ficou no histórico, mas um mais novo já vale no lugar dele.
  assert.deepEqual(f.precos.map((x) => [x.ingrediente, x.antes.valor, x.antes.tamanho, x.certo!.valor, x.certo!.tamanho, x.emUso, x.mesmoCusto]), [
    // 1125 por 125 kg e 1,125 por 0,125 kg dão os mesmos R$ 9 por quilo: o registro está errado, o custo não.
    ['Arroz, integral, cozido', 1125, 125, 1.125, 0.125, true, true], ['Carne, bovina, moída', 48.9, 1125, 48.9, 1.125, false, false]])

  const t = relatorioTexto([r!])
  assert.match(t, /Prato errado/)
  assert.match(t, /Peso de Arroz, integral, cozido \("Arroz integral cozido" na planilha\): está 125 kg, na planilha é 0,125 kg/)
  assert.match(t, /está R\$\s1\.125,00 por 125 kg, na planilha é R\$\s1,125 por 0,125 kg/)
  assert.match(t, /tabela aprovada/i)
  assert.doesNotMatch(t, /Já corrigida|Feita à mão/)
})

test('sem o arquivo original, aponta só o que foge do comum e diz que é para conferir à mão', async () => {
  const { db, guardar, conferir } = await restaurante()
  const arroz = await ingrediente(db, 'Arroz', { ...importado, tamanho: 125, unidade: 'kg', valor: 1125 })
  const sal = await ingrediente(db, 'Sal')
  await ficha(db, 'Sumiu do disco', [item(arroz, 125, 'kg'), item(sal, 1.5, 'kg'), item(sal, 800, 'g')], await guardar(xlsx(CAB), false))
  await ficha(db, 'Nunca foi guardado', [item(sal, 0.2, 'kg')], null)
  await ficha(db, 'Arquivo estragado', [item(sal, 12, 'L')], await guardar(strToU8('isto não é um xlsx')))
  const [r] = await conferir()
  assert.deepEqual(r!.fichas.map((f) => [f.nome, f.semOriginal, f.pesos.map((x) => [x.antes.qtd, x.certo]), f.precos.length]), [['Sumiu do disco', true, [[125, null]], 1], ['Arquivo estragado', true, [[12, null]], 0]])
  assert.equal(r!.semOriginal, 3)
  assert.match(relatorioTexto([r!]), /confira à mão/i)
})

test('com a coluna lembrada pelo restaurante, compara pela mesma coluna da importação', async () => {
  const { db, guardar, conferir } = await restaurante()
  await gravarConfig(db, 'mapeamentos', { 'produto|qtd|unidade|peso real': { produto: 0, qtd: 3, unidade: 2, preco: null } })
  const carne = await ingrediente(db, 'Carne')
  await ficha(db, 'Bife', [item(carne, 1250, 'kg')], await guardar(xlsx(['Produto', 'Qtd', 'Unidade', 'Peso real'], ['Carne', 9, 'kg', 1.25], ['Osso', 9, 'kg', 1.125]), true))
  const [r] = await conferir()
  // 1,25 sempre foi lido certo: 1250 kg veio de outro lugar. O erro do arquivo é 1,125, que não está na ficha.
  assert.deepEqual(r!.fichas, [])
  assert.match(relatorioTexto([r!]), /Nenhuma ficha/)
})

test('a leitura do banco recusa qualquer gravação', async () => {
  const { db } = await restaurante()
  await assert.rejects(semGravar(db, () => db.rodar("INSERT INTO config (chave, valor) VALUES ('x', '1')")), /read-only/)
  assert.equal(await semGravar(db, async () => (await db.um<{ n: number }>('SELECT COUNT(*) AS n FROM config'))!.n), 0)
})
