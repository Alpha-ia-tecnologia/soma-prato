import type { Context } from 'hono'
import type { z } from 'zod'
import type { Perfil } from '../shared/tipos.ts'
import { tem, type Usuario } from './auth.ts'

export type Vars = { Variables: { u: Usuario }; Bindings: { usuario?: Usuario } }

/** Erro com status HTTP e mensagem para quem usa o app. */
export class Erro extends Error {
  status: 400 | 402 | 403 | 404 | 409 | 413 | 429 | 503
  extra: unknown
  constructor(status: Erro['status'], msg: string, extra?: unknown) {
    super(msg)
    this.status = status
    this.extra = extra
  }
}

export const exigir = (u: Usuario, ...p: Perfil[]): void => {
  if (!tem(u, ...p)) throw new Erro(403, 'Seu perfil não pode fazer isso.')
}

export async function corpo<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  const r = schema.safeParse(await c.req.json().catch(() => null))
  if (!r.success) throw new Erro(400, `Dados inválidos: ${r.error.issues.slice(0, 3).map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`)
  return r.data
}
