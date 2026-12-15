import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type pg from 'pg'
import { json } from '../db.ts'
import { bancoDoEsquema, type Banco } from '../pg/banco.ts'
import { PLATAFORMA } from '../pg/esquema.ts'
import { criarConta, criarEmpresa, normalizarLogin, vincular } from './banco.ts'

type Linha = Record<string, unknown>
type Opcoes = { sqlite: string; arquivos: string; pool: pg.Pool; esquemaPlataforma?: string; destinoArquivos: string }

// Tabelas copiadas como estão; "docs" vai na ordem do rowid e "auditoria" sem o id (o Postgres gera outro, na mesma ordem).
const TABELAS: { nome: string; ordem?: string; sem?: string }[] = [
  { nome: 'usuarios' }, { nome: 'docs', ordem: 'rowid' }, { nome: 'config' }, { nome: 'versoes' }, { nome: 'impressoes' },
  { nome: 'auditoria', ordem: 'id', sem: 'id' }, { nome: 'arquivos' }, { nome: 'ia_registros' }, { nome: 'agentes' },
  { nome: 'trabalhos' }, { nome: 'precos_validados' }, { nome: 'vitrine' }, { nome: 'cardapio_versoes' },
]

type Usuario = { id: string; nome: string; login: string; senha: string; perfis: string; unidades: string; ativo: number }

/** Traz um restaurante do app.db antigo (SQLite) e da pasta de arquivos para o Postgres, numa transação só. */
export async function migrar(o: Opcoes): Promise<{ empresaId: string; apelido: string; contas: number }> {
  const lite = new DatabaseSync(o.sqlite, { readOnly: true })
  const p = bancoDoEsquema(o.pool, o.esquemaPlataforma ?? PLATAFORMA)
  let destino: string | null = null
  try {
    const ler = (sql: string): Linha[] => lite.prepare(sql).all() as Linha[]
    const existe = (t: string): boolean => ler(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = '${t}'`).length > 0
    const nome = nomeDaEmpresa(lite)
    const ids = existe('arquivos') ? (ler('SELECT id FROM arquivos') as { id: string }[]).map((a) => a.id) : []
    if (ids.length && !existsSync(o.arquivos)) throw new Error(`Nada foi migrado. A pasta de arquivos ${o.arquivos} não existe, mas a tabela arquivos tem ${ids.length} linha(s). Confira o caminho.`)
    const usuarios = existe('usuarios') ? (ler('SELECT * FROM usuarios') as Usuario[]) : []
    return await p.transacao(async () => {
      const e = await criarEmpresa(p, { nome, situacao: 'ativa', plano: 'interno' })
      const logins = usuarios.map((u) => ({ u, login: loginNovo(u.login, e.apelido) }))
      await exigirLoginsLivres(p, logins)
      const q = (t: string): string => `"${e.esquema}"."${t}"`
      for (const t of TABELAS) {
        if (!existe(t.nome)) continue
        for (const r of ler(`SELECT * FROM ${t.nome}${t.ordem ? ` ORDER BY ${t.ordem}` : ''}`)) {
          const cols = Object.keys(r).filter((c) => c !== t.sem)
          // As senhas vivem só em plataforma.contas.
          await p.rodar(`INSERT INTO ${q(t.nome)} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, ...cols.map((c) => (t.nome === 'usuarios' && c === 'senha' ? '' : r[c])))
        }
      }
      for (const { u, login } of logins) {
        await criarConta(p, { id: u.id, login, nome: u.nome, senha: '', senhaHash: u.senha })
        await vincular(p, u.id, e.id, { perfis: json(u.perfis), unidades: json(u.unidades), ativo: Boolean(u.ativo) })
      }
      await indexar(p, e.id, e.esquema)
      destino = join(o.destinoArquivos, e.id)
      mkdirSync(destino, { recursive: true })
      // O layout antigo é plano (arquivos/<id>). Copia só arquivos, um a um: a pasta de destino pode estar dentro da de origem.
      if (existsSync(o.arquivos)) for (const f of readdirSync(o.arquivos, { withFileTypes: true })) if (f.isFile()) copyFileSync(join(o.arquivos, f.name), join(destino, f.name))
      const faltam = ids.filter((id) => !existsSync(join(destino!, id)))
      if (faltam.length) throw new Error(`Nada foi migrado. Estes arquivos estão na tabela mas não na pasta ${o.arquivos}: ${faltam.join(', ')}.`)
      return { empresaId: e.id, apelido: e.apelido, contas: usuarios.length }
    })
  } catch (erro) {
    if (destino) rmSync(destino, { recursive: true, force: true })
    throw erro
  } finally {
    lite.close()
  }
}

function nomeDaEmpresa(lite: DatabaseSync): string {
  const r = lite.prepare("SELECT valor FROM config WHERE chave = 'empresa'").get() as { valor: string } | undefined
  const nome = r ? json<{ nome?: string }>(r.valor).nome?.trim() : ''
  return nome || 'Minha cozinha'
}

const loginNovo = (login: string, apelido: string): string => {
  const l = normalizarLogin(login)
  return l.includes('@') ? l : `${l}@${apelido}`
}

async function exigirLoginsLivres(p: Banco, logins: { u: Usuario; login: string }[]): Promise<void> {
  const repetidos: string[] = []
  for (const { u, login } of logins) {
    if (await p.um('SELECT 1 FROM contas WHERE lower(login) = ? OR id = ?', login, u.id)) repetidos.push(login)
  }
  if (repetidos.length) throw new Error(`Nada foi migrado. Estes logins já existem em outra conta: ${repetidos.join(', ')}.`)
}

/** Códigos públicos dos cardápios e hashes dos agentes entram nos índices da plataforma. */
async function indexar(p: Banco, empresaId: string, esquema: string): Promise<void> {
  const cardapios = await p.todos<{ codigo: string | null }>(`SELECT dados::jsonb ->> 'codigo' AS codigo FROM "${esquema}"."docs" WHERE tipo = 'cardapio'`)
  for (const { codigo } of cardapios) {
    if (!codigo) continue
    const { changes } = await p.rodar('INSERT INTO codigos_publicos (codigo, empresa_id) VALUES (?, ?) ON CONFLICT (codigo) DO NOTHING', codigo, empresaId)
    if (!changes) throw new Error(`Nada foi migrado. O código público ${codigo} já pertence a outro restaurante.`)
  }
  await p.rodar(`INSERT INTO agentes_indice (hash, empresa_id) SELECT token, ? FROM "${esquema}"."agentes"`, empresaId)
}
