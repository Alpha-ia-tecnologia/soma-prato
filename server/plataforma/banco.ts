import { randomBytes, randomUUID } from 'node:crypto'
import type { Perfil } from '../../shared/tipos.ts'
import { conferirSenha, hashSenha, type Usuario } from '../auth.ts'
import { agora, json, type Banco } from '../db.ts'
import { Erro } from '../http.ts'
import { criarEsquemaEmpresa, esquemaDaEmpresa } from '../pg/esquema.ts'

export type Situacao = 'teste' | 'ativa' | 'suspensa'
export type EmpresaLinha = { id: string; nome: string; apelido: string; situacao: Situacao; plano: string; teste_ate: string | null; criada: string; esquema: string }
export type Empresa = EmpresaLinha
export type Conta = { id: string; login: string; nome: string; senha: string }
export type Vinculo = { perfis: Perfil[]; unidades: string[]; ativo: boolean }

const DIAS_SESSAO = 30
const DIAS_TESTE = 14
const MAX_TENTATIVAS = 10
const JANELA_TENTATIVAS = 15 * 60e3
const MAX_TENTATIVAS_LOGIN = 30
const MAX_TENTATIVAS_IP = 50
const MAX_CADASTROS = 5
const JANELA_CADASTROS = 60 * 60e3

const APELIDO_RESERVADO = 'demo'

export const normalizarLogin = (login: string): string => login.trim().toLowerCase()

function apelidoBase(nome: string): string {
  const base = nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36).replace(/-+$/, '')
  return base.length >= 3 ? base : 'empresa'
}

const repetido = (e: unknown): boolean => e instanceof Error && (e as { code?: unknown }).code === '23505'

/** Cria a empresa e o schema dela. Dentro de uma transação, tudo some junto se algo falhar. */
export function criarEmpresa(p: Banco, d: { nome: string; plano?: string; situacao?: Situacao; id?: string; apelido?: string }): Promise<Empresa> {
  return p.transacao(async () => {
    const base = d.apelido ?? apelidoBase(d.nome)
    const situacao = d.situacao ?? 'teste'
    const e: Empresa = {
      id: d.id ?? randomUUID(), nome: d.nome.trim(), apelido: base, situacao, plano: d.plano ?? 'teste', esquema: '',
      teste_ate: situacao === 'teste' ? new Date(Date.now() + DIAS_TESTE * 864e5).toISOString() : null, criada: agora(),
    }
    if (await p.um('SELECT 1 FROM empresas WHERE id = ?', e.id)) throw new Error(`Já existe uma empresa com o id ${e.id}.`)
    // Apelido ou schema já usado (aqui ou por outro lado no banco) passa para o próximo número.
    // ON CONFLICT não aborta a transação: dois cadastros do mesmo nome ao mesmo tempo ficam com apelidos diferentes.
    // O apelido "demo" é só da demonstração: um nome "Demo" ganha o próximo número.
    let n = 2
    if (e.apelido === APELIDO_RESERVADO && d.apelido !== APELIDO_RESERVADO) { e.apelido = `${base}-${n}`; n++ }
    for (; ; n++) {
      e.esquema = esquemaDaEmpresa(e.apelido)
      const existe = (await p.um('SELECT 1 FROM pg_namespace WHERE nspname = ?', e.esquema)) || (await p.um('SELECT 1 FROM contas WHERE login LIKE ?', `%@${e.apelido}`))
      const { changes } = existe ? { changes: 0 } : await p.rodar('INSERT INTO empresas (id, nome, apelido, situacao, plano, teste_ate, criada, esquema) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
        e.id, e.nome, e.apelido, e.situacao, e.plano, e.teste_ate, e.criada, e.esquema)
      if (changes) break
      e.apelido = `${base}-${n}`
    }
    await criarEsquemaEmpresa({ query: (s) => p.exec(s) }, e.esquema, { nova: true })
    return e
  })
}

export async function criarConta(p: Banco, d: { login: string; nome: string; senha: string; id?: string; senhaHash?: string }): Promise<Conta> {
  const c: Conta = { id: d.id ?? randomUUID(), login: normalizarLogin(d.login), nome: d.nome.trim(), senha: d.senhaHash ?? hashSenha(d.senha) }
  try {
    await p.rodar('INSERT INTO contas (id, login, nome, senha) VALUES (?, ?, ?, ?)', c.id, c.login, c.nome, c.senha)
  } catch (e) {
    if (repetido(e)) throw new Erro(409, 'Já existe uma conta com esse login.')
    throw e
  }
  return c
}

export async function vincular(p: Banco, contaId: string, empresaId: string, v: Vinculo): Promise<void> {
  await p.rodar('INSERT INTO vinculos (conta_id, empresa_id, perfis, unidades, ativo) VALUES (?, ?, ?, ?, ?) ON CONFLICT (conta_id, empresa_id) DO UPDATE SET perfis = excluded.perfis, unidades = excluded.unidades, ativo = excluded.ativo',
    contaId, empresaId, JSON.stringify(v.perfis), JSON.stringify(v.unidades), v.ativo ? 1 : 0)
}

const vinculoAtivo = async (p: Banco, contaId: string, empresaId: string): Promise<boolean> =>
  Boolean(await p.um('SELECT 1 FROM vinculos WHERE conta_id = ? AND empresa_id = ? AND ativo = 1', contaId, empresaId))

async function empresaInicial(p: Banco, contaId: string): Promise<string | null> {
  const ultima = await p.um<{ id: string }>('SELECT s.empresa_id AS id FROM sessoes s JOIN vinculos v ON v.conta_id = s.conta_id AND v.empresa_id = s.empresa_id WHERE s.conta_id = ? AND v.ativo = 1 ORDER BY s.ordem DESC LIMIT 1', contaId)
  if (ultima) return ultima.id
  const primeiro = await p.um<{ id: string }>('SELECT empresa_id AS id FROM vinculos WHERE conta_id = ? AND ativo = 1 ORDER BY ordem LIMIT 1', contaId)
  return primeiro?.id ?? null
}

/** Registra uma tentativa na janela e barra quando passa do máximo. A trava faz pedidos simultâneos contarem um a um. Devolve o instante gravado. */
export async function limitarTentativas(p: Banco, chave: string, max: number, janela: number, mensagem: string): Promise<number> {
  return p.transacao(async () => {
    const agoraMs = Date.now()
    await p.um('SELECT pg_advisory_xact_lock(hashtext(?))', chave)
    await p.rodar('DELETE FROM tentativas WHERE em < ?', agoraMs - Math.max(JANELA_TENTATIVAS, JANELA_CADASTROS))
    const { n } = (await p.um<{ n: number }>('SELECT COUNT(*) AS n FROM tentativas WHERE chave = ? AND em >= ?', chave, agoraMs - janela))!
    if (n >= max) throw new Erro(429, mensagem)
    await p.rodar('INSERT INTO tentativas (chave, em) VALUES (?, ?)', chave, agoraMs)
    return agoraMs
  })
}

export const limitarCadastros = (p: Banco, ip: string): Promise<number> =>
  limitarTentativas(p, `cadastro|${ip}`, MAX_CADASTROS, JANELA_CADASTROS, 'Muitos cadastros a partir deste endereço. Tente de novo mais tarde.')

export async function entrarConta(p: Banco, login: string, senha: string, ip: string): Promise<{ token: string; contaId: string; empresaId: string } | null> {
  const nome = normalizarLogin(login)
  const muitas = 'Muitas tentativas. Espere 15 minutos e tente de novo.'
  const tentativas: [string, number][] = []
  for (const [chave, max] of [[`ip|${ip}`, MAX_TENTATIVAS_IP], [`login|${nome}`, MAX_TENTATIVAS_LOGIN], [`${nome}|${ip}`, MAX_TENTATIVAS]] as const) {
    tentativas.push([chave, await limitarTentativas(p, chave, max, JANELA_TENTATIVAS, muitas)])
  }
  const agoraMs = tentativas[0]![1]
  const c = await p.um<Conta>('SELECT * FROM contas WHERE login = ?', nome)
  if (!c || !conferirSenha(senha, c.senha)) return null
  // Quem acerta não gasta tentativa, em nenhuma das três chaves.
  for (const [chave, em] of tentativas) await p.rodar('DELETE FROM tentativas WHERE ctid = (SELECT ctid FROM tentativas WHERE chave = ? AND em = ? LIMIT 1)', chave, em)
  const empresaId = await empresaInicial(p, c.id)
  if (!empresaId) return null
  const token = randomBytes(32).toString('base64url')
  await p.transacao(async () => {
    await p.rodar('DELETE FROM sessoes WHERE conta_id = ? AND expira <= ?', c.id, agoraMs)
    await p.rodar('INSERT INTO sessoes (token, conta_id, empresa_id, expira) VALUES (?, ?, ?, ?)', token, c.id, empresaId, agoraMs + DIAS_SESSAO * 864e5)
  })
  return { token, contaId: c.id, empresaId }
}

/** Encerra a sessão mas guarda a empresa, para o próximo login voltar nela. */
export const sair = async (p: Banco, token: string): Promise<void> => void (await p.rodar('UPDATE sessoes SET expira = 0 WHERE token = ?', token))

type SessaoLinha = { token: string; empresa_id: string; perfis: string; unidades: string }

export async function sessao(p: Banco, token: string | undefined): Promise<{ conta: Conta; empresa: EmpresaLinha; usuario: Usuario } | null> {
  if (!token) return null
  const s = await p.um<SessaoLinha>('SELECT s.token, s.empresa_id, v.perfis, v.unidades FROM sessoes s JOIN vinculos v ON v.conta_id = s.conta_id AND v.empresa_id = s.empresa_id WHERE s.token = ? AND s.expira > ? AND v.ativo = 1', token, Date.now())
  if (!s) return null
  const conta = (await p.um<Conta>('SELECT c.* FROM sessoes s JOIN contas c ON c.id = s.conta_id WHERE s.token = ?', token))!
  const empresa = (await p.um<EmpresaLinha>('SELECT * FROM empresas WHERE id = ?', s.empresa_id))!
  return { conta, empresa, usuario: { id: conta.id, nome: conta.nome, login: conta.login, perfis: json(s.perfis), unidades: json(s.unidades), ativo: true } }
}

export const empresasDaConta = (p: Banco, contaId: string): Promise<{ id: string; nome: string }[]> =>
  p.todos<{ id: string; nome: string }>('SELECT e.id, e.nome FROM vinculos v JOIN empresas e ON e.id = v.empresa_id WHERE v.conta_id = ? AND v.ativo = 1 ORDER BY e.nome', contaId)

export async function trocarEmpresa(p: Banco, token: string, empresaId: string): Promise<void> {
  const s = await p.um<{ conta_id: string }>('SELECT conta_id FROM sessoes WHERE token = ? AND expira > ?', token, Date.now())
  if (!s) throw new Erro(403, 'Entre de novo para continuar.')
  if (!(await vinculoAtivo(p, s.conta_id, empresaId))) throw new Erro(403, 'Você não tem acesso a esse restaurante.')
  await p.rodar('UPDATE sessoes SET empresa_id = ? WHERE token = ?', empresaId, token)
}

export function situacaoEfetiva(e: { situacao: Situacao; teste_ate: string | null }): Situacao {
  if (e.situacao === 'teste' && e.teste_ate && new Date(e.teste_ate).getTime() < Date.now()) return 'suspensa'
  return e.situacao
}
