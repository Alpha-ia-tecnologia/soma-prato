import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { Hono, type Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import type pg from 'pg'
import { z } from 'zod'
import { PERFIS } from '../../shared/tipos.ts'
import { criarApp, type Ganchos, type Opcoes } from '../app.ts'
import { conferirSenha, hashSenha, usuarioDe } from '../auth.ts'
import { auditar, gravarConfig, type Banco } from '../db.ts'
import { empresa as configEmpresa } from '../estado.ts'
import { carregarExemplos } from '../exemplos.ts'
import { corpo, Erro, exigir } from '../http.ts'
import { hashToken } from '../impressao.ts'
import { bancoDoEsquema } from '../pg/banco.ts'
import { criarConta, criarEmpresa, empresasDaConta, entrarConta, limitarCadastros, normalizarLogin, sair, sessao, situacaoEfetiva, trocarEmpresa, vincular, type Conta, type EmpresaLinha } from './banco.ts'
import { PLATAFORMA } from '../pg/esquema.ts'
import { limites } from './planos.ts'

const COOKIE = 'sessao'
const cookie = { httpOnly: true, sameSite: 'Strict', path: '/', maxAge: 30 * 86400 } as const
/** Atrás do proxy do Easypanel o pedido chega em http; o proxy avisa o protocolo original. */
const opcoesCookie = (c: Context<Env>) => (c.req.header('x-forwarded-proto')?.split(',')[0]?.trim() === 'https' ? { ...cookie, secure: true } : cookie)
const SEM_SESSAO = { erro: 'Entre de novo para continuar.' }
const SUSPENSA = 'O período de teste acabou ou a assinatura está em aberto. Você ainda pode consultar tudo.'
const ABA_ANTIGA = 'Você trocou de restaurante em outra aba. Recarregue a página.'
const LIMITE_IA = 'O limite de uso da IA do seu plano neste mês acabou.'
const LOGIN_EXISTE = 'Esse login já tem conta no SomaPrato. Entre com ele e peça ao administrador para incluir você.'
const SO_A_PESSOA = 'Só a própria pessoa muda o nome e a senha dessa conta.'
const JA_EXISTE = 'Já existe alguém com esse usuário.'
const APELIDO_DE_OUTRO = 'Esse login usa o apelido de outro restaurante. Use um e-mail ou só o nome.'

type Env = { Bindings: { incoming?: { socket?: { remoteAddress?: string } } } }
const INT_MAX = 2147483647
type Restaurante = { app: ReturnType<typeof criarApp>; db: Banco }
type Sessao = NonNullable<Awaited<ReturnType<typeof sessao>>>
type Ia = Omit<Opcoes, 'pastaArquivos' | 'ganchos'>

const Login = z.string().trim().min(2).max(120)
const leitura = (metodo: string): boolean => metodo === 'GET' || metodo === 'HEAD'

/** Login novo sem e-mail segue o formato nome@apelido-da-empresa. */
function loginNovo(login: string, apelido: string): string {
  const l = normalizarLogin(login)
  return l.includes('@') ? l : `${l}@${apelido}`
}

/** O último valor de x-forwarded-for é o que o proxy acrescentou; os anteriores o cliente pode inventar. */
function ip(c: Context<Env>): string {
  const ultimo = c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim()
  return ultimo || c.env?.incoming?.socket?.remoteAddress || 'desconhecido'
}

export function criarPlataforma(o: { pool: pg.Pool; esquema?: string; apelido?: string; arquivos: string; ia: Ia }): Hono<Env> {
  const p = bancoDoEsquema(o.pool, o.esquema ?? PLATAFORMA)
  const restaurantes = new Map<string, Promise<Restaurante>>()
  const linhaEmpresa = async (id: string): Promise<EmpresaLinha> => (await p.um<EmpresaLinha>('SELECT * FROM empresas WHERE id = ?', id))!
  /** O texto depois do @ é o apelido do restaurante dono do login: só esse restaurante pode usá-lo. */
  const recusarApelidoDeOutro = async (login: string, apelidoProprio?: string): Promise<void> => {
    const dominio = login.slice(login.lastIndexOf('@') + 1)
    if (!login.includes('@') || dominio === apelidoProprio) return
    if (await p.um('SELECT 1 FROM empresas WHERE apelido = ?', dominio)) throw new Erro(409, APELIDO_DE_OUTRO)
  }
  const contaPorLogin = (login: string): Promise<Conta | undefined> => p.um<Conta>('SELECT * FROM contas WHERE login = ?', login)

  /** Os ganchos de cada restaurante só gravam no central em nome dele. */
  const ganchos = (empresaId: string): Ganchos => ({
    reservarCodigo: async (codigo) => {
      await p.rodar('INSERT INTO codigos_publicos (codigo, empresa_id) VALUES (?, ?) ON CONFLICT (codigo) DO NOTHING', codigo, empresaId)
      return (await p.um<{ empresa_id: string }>('SELECT empresa_id FROM codigos_publicos WHERE codigo = ?', codigo))!.empresa_id === empresaId
    },
    registrarAgente: async (hash) => void (await p.rodar('INSERT INTO agentes_indice (hash, empresa_id) VALUES (?, ?)', hash, empresaId)),
    removerAgente: async (hash) => void (await p.rodar('DELETE FROM agentes_indice WHERE hash = ? AND empresa_id = ?', hash, empresaId)),
    empresaRenomeada: async (nome) => void (await p.rodar('UPDATE empresas SET nome = ? WHERE id = ?', nome, empresaId)),
    antesDaIa: async (grupo) => {
      const e = await linhaEmpresa(empresaId)
      if (situacaoEfetiva(e) === 'suspensa') throw new Erro(402, SUSPENSA)
      const limite = limites(e.plano)[grupo]
      const negar = () => new Erro(429, LIMITE_IA, { grupo, limite })
      if (limite <= 0) throw negar()
      const mes = new Date().toISOString().slice(0, 7)
      // Uma instrução só: dois pedidos no último crédito não passam os dois.
      const r = await p.um('INSERT INTO uso_ia (empresa_id, mes, grupo, chamadas) VALUES (?, ?, ?, 1) ON CONFLICT (empresa_id, mes, grupo) DO UPDATE SET chamadas = uso_ia.chamadas + 1 WHERE uso_ia.chamadas < ? RETURNING chamadas',
        empresaId, mes, grupo, Math.min(limite, INT_MAX))
      if (!r) throw negar()
    },
  })

  /** O app de cada restaurante é aberto na primeira chamada e fica aberto. */
  const restaurante = (id: string): Promise<Restaurante> => {
    const aberto = restaurantes.get(id)
    if (aberto) return aberto
    if (!/^[\w-]+$/.test(id)) throw new Error(`Id de empresa inválido: ${id}`)
    const novo = (async (): Promise<Restaurante> => {
      const e = await p.um<{ esquema: string }>('SELECT esquema FROM empresas WHERE id = ?', id)
      if (!e) throw new Error(`Empresa desconhecida: ${id}`)
      const db = bancoDoEsquema(o.pool, e.esquema)
      return { db, app: criarApp(db, { ...o.ia, ganchos: ganchos(id), pastaArquivos: join(o.arquivos, id) }) }
    })()
    restaurantes.set(id, novo)
    novo.catch(() => restaurantes.delete(id))
    return novo
  }

  const inicio = async (s: Sessao) => ({
    usuario: s.usuario,
    empresas: await empresasDaConta(p, s.conta.id),
    empresaAtual: { id: s.empresa.id, nome: s.empresa.nome, apelido: s.empresa.apelido, situacao: situacaoEfetiva(s.empresa), plano: s.empresa.plano, testeAte: s.empresa.teste_ate },
  })

  const entrar = async (c: Context<Env>, login: string, senha: string) => {
    const r = await entrarConta(p, login, senha, ip(c))
    if (!r) throw new Erro(400, 'Usuário ou senha não conferem.')
    setCookie(c, COOKIE, r.token, opcoesCookie(c))
    return inicio((await sessao(p, r.token))!)
  }

  /** Sessão de quem chama, conferida contra a aba e a situação da empresa. Sem sessão, null. */
  const conferida = async (c: Context<Env>): Promise<Sessao | null> => {
    const s = await sessao(p, getCookie(c, COOKIE))
    if (!s) return null
    const aba = c.req.header('x-empresa')
    if (aba && aba !== s.empresa.id) throw new Erro(409, ABA_ANTIGA)
    if (!leitura(c.req.method) && situacaoEfetiva(s.empresa) === 'suspensa') throw new Erro(402, SUSPENSA)
    return s
  }

  /** Desfaz um cadastro que já tinha sido gravado: linhas do central e schema do restaurante. */
  const desfazerCadastro = async (empresaId: string, esquema: string, contaId: string): Promise<void> => {
    restaurantes.delete(empresaId)
    await p.transacao(async () => {
      await p.rodar('DELETE FROM sessoes WHERE conta_id = ?', contaId)
      await p.rodar('DELETE FROM vinculos WHERE conta_id = ?', contaId)
      await p.rodar('DELETE FROM contas WHERE id = ?', contaId)
      await p.rodar('DELETE FROM empresas WHERE id = ?', empresaId)
    })
    await p.exec(`DROP SCHEMA IF EXISTS "${esquema}" CASCADE`)
  }

  const app = new Hono<Env>()
  app.onError((e, c) => {
    if (e instanceof Erro) return c.json({ erro: e.message, extra: e.extra }, e.status)
    console.error(e)
    return c.json({ erro: 'Erro inesperado no servidor. Tente de novo.' }, 500)
  })

  // ---------- Conta e sessão ----------
  app.get('/api/inicio', async (c) => {
    const s = await sessao(p, getCookie(c, COOKIE))
    return c.json(s ? await inicio(s) : { usuario: null })
  })

  app.post('/api/entrar', async (c) => {
    const d = await corpo(c, z.object({ login: z.string().max(120), senha: z.string().max(200) }))
    return c.json(await entrar(c, d.login, d.senha))
  })

  app.post('/api/sair', async (c) => {
    const t = getCookie(c, COOKIE)
    if (t) await sair(p, t)
    deleteCookie(c, COOKIE, { path: '/' })
    return c.json({ ok: true })
  })

  app.post('/api/cadastro', async (c) => {
    const d = await corpo(c, z.object({ empresa: z.string().trim().min(1).max(120), nome: z.string().trim().min(1).max(120), login: Login, senha: z.string().min(6).max(200), rt: z.boolean(), exemplos: z.boolean() }))
    await limitarCadastros(p, ip(c))
    if (await contaPorLogin(normalizarLogin(d.login))) throw new Erro(409, LOGIN_EXISTE)
    await recusarApelidoDeOutro(normalizarLogin(d.login))
    // Primeiro o central, numa transação só: empresa e schema, conta e vínculo.
    const { e, login, conta } = await p.transacao(async () => {
      const e = await criarEmpresa(p, { nome: d.empresa, plano: 'teste', apelido: o.apelido })
      const login = loginNovo(d.login, e.apelido)
      const conta = await criarConta(p, { login, nome: d.nome, senha: d.senha }).catch((erro) => {
        throw erro instanceof Erro && erro.status === 409 ? new Erro(409, LOGIN_EXISTE) : erro
      })
      await vincular(p, conta.id, e.id, { perfis: d.rt ? ['admin', 'rt', 'gestor'] : ['admin'], unidades: [], ativo: true })
      return { e, login, conta }
    })
    // Depois o restaurante, em outra conexão. Se falhar, o que foi gravado no central é desfeito.
    try {
      const { db } = await restaurante(e.id)
      await db.transacao(async () => {
        await gravarConfig(db, 'empresa', { ...(await configEmpresa(db)), nome: e.nome })
        if (d.exemplos) await carregarExemplos(db, d.nome)
      })
      return c.json(await entrar(c, login, d.senha))
    } catch (erro) {
      await desfazerCadastro(e.id, e.esquema, conta.id).catch((x) => console.error('Não foi possível desfazer o cadastro', x))
      throw erro
    }
  })

  app.post('/api/trocar-empresa', async (c) => {
    const { empresaId } = await corpo(c, z.object({ empresaId: z.string().max(60) }))
    const t = getCookie(c, COOKIE) ?? ''
    await trocarEmpresa(p, t, empresaId)
    const s = await sessao(p, t)
    return s ? c.json(await inicio(s)) : c.json(SEM_SESSAO, 401)
  })

  app.put('/api/minha-conta', async (c) => {
    const t = getCookie(c, COOKIE)
    const s = await sessao(p, t)
    if (!s) return c.json(SEM_SESSAO, 401)
    const d = await corpo(c, z.object({ nome: z.string().trim().min(1).max(120), senhaAtual: z.string().max(200), senhaNova: z.string().min(6).max(200).optional() }))
    if (!conferirSenha(d.senhaAtual, s.conta.senha)) throw new Erro(400, 'A senha atual não confere.')
    await p.transacao(async () => {
      await p.rodar('UPDATE contas SET nome = ? WHERE id = ?', d.nome, s.conta.id)
      if (!d.senhaNova) return
      await p.rodar('UPDATE contas SET senha = ? WHERE id = ?', hashSenha(d.senhaNova), s.conta.id)
      // As outras sessões da pessoa caem; esta continua.
      await p.rodar('UPDATE sessoes SET expira = 0 WHERE conta_id = ? AND token != ?', s.conta.id, t!)
    })
    return c.json(await inicio((await sessao(p, t))!))
  })

  // ---------- Pessoas do restaurante atual ----------
  app.get('/api/usuarios', async (c) => {
    const s = await conferida(c)
    if (!s) return c.json(SEM_SESSAO, 401)
    exigir(s.usuario, 'admin')
    const r = await p.todos('SELECT c.id, c.nome, c.login, v.perfis, v.unidades, v.ativo FROM vinculos v JOIN contas c ON c.id = v.conta_id WHERE v.empresa_id = ? ORDER BY c.nome', s.empresa.id)
    return c.json((r as Parameters<typeof usuarioDe>[0][]).map(usuarioDe))
  })

  app.put('/api/usuarios/:id', async (c) => {
    const s = await conferida(c)
    if (!s) return c.json(SEM_SESSAO, 401)
    const eu = s.usuario
    exigir(eu, 'admin')
    const d = await corpo(c, z.object({ nome: z.string().trim().min(1).max(120), login: Login, senha: z.string().min(6).max(200).optional(), perfis: z.array(z.enum(PERFIS)).min(1), unidades: z.array(z.string()), ativo: z.boolean() }))
    const id = c.req.param('id')
    const e = s.empresa
    const { db } = await restaurante(e.id)
    const vinculo = { perfis: d.perfis, unidades: d.unidades, ativo: d.ativo }
    const temVinculo = async (contaId: string): Promise<boolean> => Boolean(await p.um('SELECT 1 FROM vinculos WHERE conta_id = ? AND empresa_id = ?', contaId, e.id))

    if (await temVinculo(id)) {
      if (id === eu.id && (!d.ativo || !d.perfis.includes('admin'))) throw new Erro(400, 'Você não pode tirar o seu próprio acesso de administrador.')
      const conta = (await p.um<Conta>('SELECT * FROM contas WHERE id = ?', id))!
      const login = normalizarLogin(d.login) === conta.login ? conta.login : loginNovo(d.login, e.apelido)
      if (login !== conta.login) await recusarApelidoDeOutro(login, e.apelido)
      if (await p.um('SELECT 1 FROM contas WHERE login = ? AND id != ?', login, id)) throw new Erro(409, JA_EXISTE)
      const { n } = (await p.um<{ n: number }>('SELECT COUNT(*) AS n FROM vinculos WHERE conta_id = ?', id))!
      const mudaConta = d.nome !== conta.nome || login !== conta.login || Boolean(d.senha)
      if (mudaConta && id !== eu.id && n > 1) throw new Erro(403, SO_A_PESSOA)
      await p.transacao(async () => {
        await p.rodar('UPDATE contas SET nome = ?, login = ? WHERE id = ?', d.nome, login, id)
        if (d.senha) await p.rodar('UPDATE contas SET senha = ? WHERE id = ?', hashSenha(d.senha), id)
        await vincular(p, id, e.id, vinculo)
        if (id === eu.id) return
        if (d.senha) await p.rodar('UPDATE sessoes SET expira = 0 WHERE conta_id = ?', id)
        else if (!d.ativo) await p.rodar('UPDATE sessoes SET expira = 0 WHERE conta_id = ? AND empresa_id = ?', id, e.id)
      })
      await auditar(db, eu.nome, 'alterou usuário', id, { nome: d.nome, perfis: d.perfis })
      return c.json({ ok: true })
    }

    // Login de uma conta que já existe: só ganha o vínculo, sem mudar nome nem senha.
    // Só um e-mail de verdade vincula conta existente; um nome sem @ nunca toma a conta de outro restaurante.
    const digitado = normalizarLogin(d.login)
    await recusarApelidoDeOutro(digitado, e.apelido)
    if (!digitado.includes('@') && (await contaPorLogin(loginNovo(d.login, e.apelido)))) throw new Erro(409, JA_EXISTE)
    const dono = await contaPorLogin(digitado)
    if (dono) {
      if (await temVinculo(dono.id)) throw new Erro(409, JA_EXISTE)
      await vincular(p, dono.id, e.id, vinculo)
      await auditar(db, eu.nome, 'incluiu usuário', dono.id, { nome: dono.nome, perfis: d.perfis })
      return c.json({ ok: true, contaExistente: true })
    }
    if (!d.senha) throw new Erro(400, 'Defina uma senha.')
    // O id pedido pode ser de uma conta de outro restaurante: nesse caso a conta nova ganha outro id.
    const novoId = (await p.um('SELECT 1 FROM contas WHERE id = ?', id)) ? randomUUID() : id
    await p.transacao(async () => {
      await criarConta(p, { id: novoId, login: loginNovo(d.login, e.apelido), nome: d.nome, senha: d.senha! })
      await vincular(p, novoId, e.id, vinculo)
    })
    await auditar(db, eu.nome, 'criou usuário', novoId, { nome: d.nome, perfis: d.perfis })
    return c.json({ ok: true })
  })

  // ---------- Cardápio público e agente: o restaurante sai do índice central ----------
  const publico = async (c: Context<Env>) => {
    const r = await p.um<{ empresa_id: string }>('SELECT empresa_id FROM codigos_publicos WHERE codigo = ?', c.req.param('codigo') ?? '')
    if (!r) throw new Erro(404, 'Este cardápio não está publicado.')
    return (await restaurante(r.empresa_id)).app.fetch(c.req.raw, {})
  }
  app.all('/publico/cardapio/:codigo', publico)
  app.all('/publico/cardapio/:codigo/*', publico)

  app.all('/api/agente/*', async (c) => {
    const token = c.req.header('authorization')?.match(/^Bearer\s+(\S+)$/)?.[1]
    const r = token ? await p.um<{ empresa_id: string }>('SELECT empresa_id FROM agentes_indice WHERE hash = ?', hashToken(token)) : undefined
    if (!r) throw new Erro(403, 'Token do agente não reconhecido. Crie um novo em Ajustes, Impressoras.')
    return (await restaurante(r.empresa_id)).app.fetch(c.req.raw, {})
  })

  // ---------- O resto vai para o restaurante da sessão ----------
  app.all('/api/*', async (c) => {
    const s = await conferida(c)
    if (!s) return c.json(SEM_SESSAO, 401)
    return (await restaurante(s.empresa.id)).app.fetch(c.req.raw, { usuario: s.usuario })
  })

  return app
}
