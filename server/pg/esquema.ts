// Esquema do SomaPrato no Postgres.
//
// Mesma divisão do desenho multiempresa (docs/superpowers/specs/2026-12-14-somaprato-multiempresa-design.md):
// - o schema "plataforma" guarda contas, restaurantes, vínculos, sessões e índices globais;
// - cada restaurante tem um schema próprio ("empresa_<apelido>") com as mesmas tabelas do app.db de hoje.
// Assim cada restaurante continua isolado (exportar ou apagar é um schema) e as consultas do app não mudam.
//
// Colunas JSON e datas continuam como texto, como no SQLite, para o código do servidor ler igual.
/** Qualquer coisa que rode SQL: pg.Client, pg.Pool ou um adaptador sobre Banco.exec. */
export type Executor = { query(sql: string): Promise<unknown> }

export const PLATAFORMA = 'plataforma'

const sqlPlataforma = (s: string): string => `
  CREATE SCHEMA IF NOT EXISTS ${s};
  CREATE TABLE IF NOT EXISTS ${s}.empresas (
    id text PRIMARY KEY, nome text NOT NULL, apelido text NOT NULL UNIQUE,
    situacao text NOT NULL DEFAULT 'teste' CHECK (situacao IN ('teste', 'ativa', 'suspensa')),
    plano text NOT NULL DEFAULT 'teste', teste_ate text, criada text NOT NULL,
    esquema text NOT NULL UNIQUE);
  CREATE TABLE IF NOT EXISTS ${s}.contas (
    id text PRIMARY KEY, login text NOT NULL, nome text NOT NULL, senha text NOT NULL);
  CREATE UNIQUE INDEX IF NOT EXISTS contas_login ON ${s}.contas (lower(login));
  CREATE TABLE IF NOT EXISTS ${s}.vinculos (
    conta_id text NOT NULL REFERENCES ${s}.contas(id), empresa_id text NOT NULL REFERENCES ${s}.empresas(id),
    perfis text NOT NULL, unidades text NOT NULL, ativo integer NOT NULL DEFAULT 1,
    PRIMARY KEY (conta_id, empresa_id));
  CREATE TABLE IF NOT EXISTS ${s}.sessoes (
    token text PRIMARY KEY, conta_id text NOT NULL REFERENCES ${s}.contas(id),
    empresa_id text NOT NULL REFERENCES ${s}.empresas(id), expira bigint NOT NULL);
  CREATE TABLE IF NOT EXISTS ${s}.codigos_publicos (codigo text PRIMARY KEY, empresa_id text NOT NULL REFERENCES ${s}.empresas(id));
  CREATE TABLE IF NOT EXISTS ${s}.agentes_indice (hash text PRIMARY KEY, empresa_id text NOT NULL REFERENCES ${s}.empresas(id));
  CREATE TABLE IF NOT EXISTS ${s}.uso_ia (
    empresa_id text NOT NULL REFERENCES ${s}.empresas(id), mes text NOT NULL, grupo text NOT NULL,
    chamadas integer NOT NULL DEFAULT 0, PRIMARY KEY (empresa_id, mes, grupo));
  CREATE TABLE IF NOT EXISTS ${s}.tentativas (chave text NOT NULL, em bigint NOT NULL);
  CREATE INDEX IF NOT EXISTS tentativas_chave ON ${s}.tentativas (chave);
  CREATE INDEX IF NOT EXISTS tentativas_em ON ${s}.tentativas (em);
  ALTER TABLE ${s}.empresas ALTER COLUMN plano SET DEFAULT 'teste';
  ALTER TABLE ${s}.vinculos ADD COLUMN IF NOT EXISTS ordem bigint GENERATED ALWAYS AS IDENTITY;
  ALTER TABLE ${s}.sessoes ADD COLUMN IF NOT EXISTS ordem bigint GENERATED ALWAYS AS IDENTITY;
`

// Tabelas de um restaurante: as mesmas de server/db.ts.
// "docs" ganha a coluna "ordem" no lugar do rowid do SQLite, que o app usa para listar na ordem de criação.
const sqlEmpresa = (s: string, nova: boolean): string => `
  CREATE SCHEMA ${nova ? '' : 'IF NOT EXISTS '}${s};
  CREATE TABLE IF NOT EXISTS ${s}.usuarios (
    id text PRIMARY KEY, nome text NOT NULL, login text NOT NULL, senha text NOT NULL,
    perfis text NOT NULL, unidades text NOT NULL, ativo integer NOT NULL DEFAULT 1);
  CREATE UNIQUE INDEX IF NOT EXISTS usuarios_login ON ${s}.usuarios (lower(login));
  CREATE TABLE IF NOT EXISTS ${s}.sessoes (token text PRIMARY KEY, usuario_id text NOT NULL REFERENCES ${s}.usuarios(id), expira bigint NOT NULL);
  CREATE TABLE IF NOT EXISTS ${s}.docs (
    tipo text NOT NULL, id text NOT NULL, dados text NOT NULL, rev integer NOT NULL, atualizado text NOT NULL, por text NOT NULL,
    ordem bigint GENERATED ALWAYS AS IDENTITY, PRIMARY KEY (tipo, id));
  CREATE TABLE IF NOT EXISTS ${s}.config (chave text PRIMARY KEY, valor text NOT NULL);
  CREATE TABLE IF NOT EXISTS ${s}.versoes (
    id text PRIMARY KEY, prato_id text NOT NULL, numero integer NOT NULL, assinatura text NOT NULL, snapshot text NOT NULL,
    aprovado_por text NOT NULL, aprovado_em text NOT NULL, UNIQUE (prato_id, numero));
  CREATE TABLE IF NOT EXISTS ${s}.impressoes (
    id text PRIMARY KEY, em text NOT NULL, usuario text NOT NULL, unidade_id text, prato_id text NOT NULL, versao_id text NOT NULL,
    registro text NOT NULL, copias integer NOT NULL, situacao text NOT NULL);
  CREATE INDEX IF NOT EXISTS impressoes_em ON ${s}.impressoes (em);
  CREATE TABLE IF NOT EXISTS ${s}.auditoria (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, em text NOT NULL, usuario text NOT NULL, acao text NOT NULL, alvo text NOT NULL, detalhe text NOT NULL);
  CREATE TABLE IF NOT EXISTS ${s}.arquivos (id text PRIMARY KEY, em text NOT NULL, usuario text NOT NULL, nome text NOT NULL, tipo text NOT NULL, tamanho integer NOT NULL);
  CREATE TABLE IF NOT EXISTS ${s}.ia_registros (
    id text PRIMARY KEY, em text NOT NULL, usuario text NOT NULL, tipo text NOT NULL, alvo text NOT NULL, arquivos text NOT NULL,
    pedido text NOT NULL, resposta text NOT NULL, situacao text NOT NULL, confirmado_por text, confirmado_em text, aplicado text);
  CREATE TABLE IF NOT EXISTS ${s}.agentes (id text PRIMARY KEY, nome text NOT NULL, token text NOT NULL UNIQUE, criado text NOT NULL, visto_em text, info text NOT NULL DEFAULT '{}');
  CREATE TABLE IF NOT EXISTS ${s}.trabalhos (
    id text PRIMARY KEY, criado text NOT NULL, usuario text NOT NULL, impressora_id text NOT NULL, impressao_id text, tipo text NOT NULL,
    descricao text NOT NULL, zpl text NOT NULL, copias integer NOT NULL, situacao text NOT NULL, erro text, atualizado text NOT NULL);
  CREATE INDEX IF NOT EXISTS trabalhos_situacao ON ${s}.trabalhos (situacao, impressora_id);
  CREATE TABLE IF NOT EXISTS ${s}.precos_validados (
    prato_id text PRIMARY KEY, preco double precision NOT NULL, custo double precision, cmv double precision,
    validado_por text NOT NULL, validado_em text NOT NULL);
  CREATE TABLE IF NOT EXISTS ${s}.vitrine (
    prato_id text PRIMARY KEY, descricao text NOT NULL, descricao_ia integer NOT NULL, imagem_id text, imagem_ia integer NOT NULL,
    atualizado text NOT NULL, por text NOT NULL);
  CREATE TABLE IF NOT EXISTS ${s}.cardapio_versoes (
    id text PRIMARY KEY, cardapio_id text NOT NULL, numero integer NOT NULL, snapshot text NOT NULL,
    publicado_por text NOT NULL, publicado_em text NOT NULL, UNIQUE (cardapio_id, numero));
`

/** Nome do schema de um restaurante a partir do apelido (só letras minúsculas, números e _). */
export function esquemaDaEmpresa(apelido: string): string {
  const limpo = apelido.normalize('NFD').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase()
  if (!limpo) throw new Error(`Apelido sem letras: ${apelido}`)
  return `empresa_${limpo}`.slice(0, 63)
}

const valido = (s: string): string => {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(s)) throw new Error(`Nome de schema inválido: ${s}`)
  return s
}

export async function criarEsquemaPlataforma(c: Executor, esquema: string = PLATAFORMA): Promise<void> {
  await c.query(sqlPlataforma(valido(esquema)))
}

/** Com `nova`, o schema não pode existir (erro 42P06): nunca adota o de outro restaurante. Sem ela, é idempotente. */
export async function criarEsquemaEmpresa(c: Executor, esquema: string, o: { nova?: boolean } = {}): Promise<void> {
  await c.query(sqlEmpresa(valido(esquema), o.nova ?? false))
}
