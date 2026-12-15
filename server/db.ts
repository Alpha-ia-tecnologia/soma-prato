import type { Banco } from './pg/banco.ts'

export type { Banco }

export const agora = (): string => new Date().toISOString()
export const json = <T>(s: string): T => JSON.parse(s) as T

/** Grava no histórico de alterações. */
export async function auditar(db: Banco, usuario: string, acao: string, alvo: string, detalhe: unknown = {}): Promise<void> {
  await db.rodar('INSERT INTO auditoria (em, usuario, acao, alvo, detalhe) VALUES (?, ?, ?, ?, ?)', agora(), usuario, acao, alvo, JSON.stringify(detalhe))
}

export type Doc<T> = { dados: T; rev: number; atualizado: string; por: string }
type LinhaDoc = { dados: string; rev: number; atualizado: string; por: string }

export async function lerDocs<T>(db: Banco, tipo: string): Promise<Doc<T>[]> {
  return (await db.todos<LinhaDoc>('SELECT dados, rev, atualizado, por FROM docs WHERE tipo = ? ORDER BY ordem', tipo)).map((r) => ({ ...r, dados: json<T>(r.dados) }))
}
export async function lerDoc<T>(db: Banco, tipo: string, id: string): Promise<Doc<T> | null> {
  const r = await db.um<LinhaDoc>('SELECT dados, rev, atualizado, por FROM docs WHERE tipo = ? AND id = ?', tipo, id)
  return r ? { ...r, dados: json<T>(r.dados) } : null
}

/** Grava com controle de revisão numa instrução só: devolve `null` se alguém salvou antes (rev diferente). */
export async function gravarDoc<T extends { id: string }>(db: Banco, tipo: string, dados: T, rev: number, por: string): Promise<Doc<T> | null> {
  const novo = { dados, rev: rev + 1, atualizado: agora(), por }
  const texto = JSON.stringify(dados)
  const r = rev === 0
    ? await db.rodar('INSERT INTO docs (tipo, id, dados, rev, atualizado, por) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (tipo, id) DO NOTHING', tipo, dados.id, texto, novo.rev, novo.atualizado, por)
    : await db.rodar('UPDATE docs SET dados = ?, rev = ?, atualizado = ?, por = ? WHERE tipo = ? AND id = ? AND rev = ?', texto, novo.rev, novo.atualizado, por, tipo, dados.id, rev)
  return r.changes ? novo : null
}

export async function lerConfig<T>(db: Banco, chave: string, padrao: T): Promise<T> {
  const r = await db.um<{ valor: string }>('SELECT valor FROM config WHERE chave = ?', chave)
  return r ? json<T>(r.valor) : padrao
}
export async function gravarConfig(db: Banco, chave: string, valor: unknown): Promise<void> {
  await db.rodar('INSERT INTO config (chave, valor) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor', chave, JSON.stringify(valor))
}

export const transacao = <T>(db: Banco, f: () => Promise<T>): Promise<T> => db.transacao(f)
