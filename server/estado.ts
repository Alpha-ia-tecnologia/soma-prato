import { readFileSync } from 'node:fs'
import { analisar, assinatura, type Analise } from '../shared/analise.ts'
import { PARAMETROS_PADRAO, type Parametros } from '../shared/norma.ts'
import { MODELOS_PADRAO } from '../shared/rotulo/etiqueta.ts'
import { CMV_PADRAO } from '../shared/preco.ts'
import type { LinhaTaco, Acucares } from '../shared/taco.ts'
import type { Contexto, Ingrediente, Modelo, Prato } from '../shared/tipos.ts'
import { json, lerConfig, lerDocs, type Banco } from './db.ts'

export const TACO = json<LinhaTaco[]>(readFileSync(new URL('dados/taco.json', import.meta.url), 'utf8'))
export const ACUCARES = json<Acucares>(readFileSync(new URL('dados/acucares-usda.json', import.meta.url), 'utf8'))

export type Empresa = { nome: string; cmvPadrao: number; parametros: Parametros }
export const empresa = (db: Banco): Promise<Empresa> => lerConfig(db, 'empresa', { nome: 'Minha cozinha', cmvPadrao: CMV_PADRAO, parametros: PARAMETROS_PADRAO })
export type Unidade = { id: string; nome: string }
export const unidades = (db: Banco): Promise<Unidade[]> => lerConfig(db, 'unidades', [{ id: 'central', nome: 'Cozinha central' }])
export const modelos = (db: Banco): Promise<Modelo[]> => lerConfig(db, 'modelos', MODELOS_PADRAO)

export async function contexto(db: Banco): Promise<Contexto> {
  const [ingredientes, pratos] = [await lerDocs<Ingrediente>(db, 'ingrediente'), await lerDocs<Prato>(db, 'prato')]
  return {
    ingredientes: new Map(ingredientes.map((d) => [d.dados.id, d.dados])),
    pratos: new Map(pratos.map((d) => [d.dados.id, d.dados])),
  }
}

export async function analiseServidor(db: Banco, pratoId: string): Promise<{ prato: Prato; analise: Analise; assinatura: string; ctx: Contexto } | null> {
  const ctx = await contexto(db)
  const prato = ctx.pratos.get(pratoId)
  if (!prato) return null
  const e = await empresa(db)
  const analise = analisar(prato, ctx, e.parametros, e.cmvPadrao)
  return { prato, analise, assinatura: assinatura(prato, analise), ctx }
}

export type Aprovacao = { versaoId: string; numero: number; assinatura: string; aprovadoPor: string; aprovadoEm: string }
export async function aprovacoes(db: Banco): Promise<Record<string, Aprovacao>> {
  const rs = await db.todos<{ id: string; prato_id: string; numero: number; assinatura: string; aprovado_por: string; aprovado_em: string }>(`SELECT id, prato_id, numero, assinatura, aprovado_por, aprovado_em FROM versoes v
    WHERE numero = (SELECT MAX(numero) FROM versoes w WHERE w.prato_id = v.prato_id)`)
  return Object.fromEntries(rs.map((r) => [r.prato_id, { versaoId: r.id, numero: r.numero, assinatura: r.assinatura, aprovadoPor: r.aprovado_por, aprovadoEm: r.aprovado_em }]))
}
