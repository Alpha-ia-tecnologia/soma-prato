import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import type { Perfil } from '../shared/tipos.ts'
import type { Banco } from './db.ts'
import { json } from './db.ts'

export type Usuario = { id: string; nome: string; login: string; perfis: Perfil[]; unidades: string[]; ativo: boolean }

export function hashSenha(senha: string): string {
  const sal = randomBytes(16)
  return `${sal.toString('hex')}:${scryptSync(senha, sal, 64).toString('hex')}`
}
export function conferirSenha(senha: string, guardado: string): boolean {
  const [sal, hash] = guardado.split(':')
  const a = scryptSync(senha, Buffer.from(sal!, 'hex'), 64)
  const b = Buffer.from(hash!, 'hex')
  return a.length === b.length && timingSafeEqual(a, b)
}

const DIAS = 30
type Linha = { id: string; nome: string; login: string; perfis: string; unidades: string; ativo: number; senha?: string }
export const usuarioDe = (r: Linha): Usuario => ({ id: r.id, nome: r.nome, login: r.login, perfis: json(r.perfis), unidades: json(r.unidades), ativo: Boolean(r.ativo) })

export async function entrar(db: Banco, login: string, senha: string): Promise<{ token: string; usuario: Usuario } | null> {
  const r = await db.um<Linha>('SELECT * FROM usuarios WHERE lower(login) = lower(?) AND ativo = 1', login.trim())
  if (!r || !conferirSenha(senha, r.senha!)) return null
  const token = randomBytes(32).toString('base64url')
  await db.rodar('INSERT INTO sessoes (token, usuario_id, expira) VALUES (?, ?, ?)', token, r.id, Date.now() + DIAS * 864e5)
  return { token, usuario: usuarioDe(r) }
}

export async function usuarioDaSessao(db: Banco, token: string | undefined): Promise<Usuario | null> {
  if (!token) return null
  const r = await db.um<Linha>('SELECT u.* FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id WHERE s.token = ? AND s.expira > ? AND u.ativo = 1', token, Date.now())
  return r ? usuarioDe(r) : null
}

export const sair = async (db: Banco, token: string): Promise<void> => void (await db.rodar('DELETE FROM sessoes WHERE token = ?', token))

export const tem = (u: Usuario, ...p: Perfil[]): boolean => p.some((x) => u.perfis.includes(x))
