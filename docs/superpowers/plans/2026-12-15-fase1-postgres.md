# Fase 1 em Postgres: servidor multiempresa e hospedagem no Easypanel

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O servidor do SomaPrato passa do SQLite para o Postgres, com um schema por restaurante, login único e troca de restaurante. Ao final, roda num contêiner pronto para o Easypanel.

**Architecture:**
- Uma camada `Banco` assíncrona presa a um schema substitui o `DatabaseSync`.
- O app de um restaurante (`criarApp`) continua o mesmo, só que assíncrono.
- O roteador central (`criarPlataforma`) usa o schema `plataforma`. Ele abre um `Banco` por restaurante sobre o mesmo pool.

**Tech Stack:** Node 24 (TS nativo), Hono 5, `pg` 8, Zod 4, React 19 + Vite, `node:test`, Docker (`postgres:18.7-alpine3.23` local para os testes).

**Spec:** `docs/superpowers/specs/2026-12-14-somaprato-multiempresa-design.md` (decisões 1 a 10 e o "Adendo de 15/12/2026: Postgres no lugar do SQLite").

Este plano substitui as Tasks 4 a 6 de `2026-12-14-fase1-servidor-multiempresa.md`. As Tasks 1 a 3 daquele plano, que foram feitas em SQLite, são portadas aqui.

## Global Constraints

- Pasta com espaços: use aspas. Não é repositório git: não rode git nem faça commit.
- Nunca leia, imprima, copie ou altere `.env`. Nunca toque em `dados/`.
- Nenhuma chamada real à Anthropic ou à OpenAI.
- Nunca conecte no Postgres remoto (o servidor remoto). Os testes usam só o contêiner local.
- Node 24 com TS nativo: imports com `.ts`, só "erasable syntax". `npx tsc --noEmit` precisa passar ao fim de cada tarefa, salvo a exceção declarada na Task 2.
- Disco do projeto quase cheio (~290 MB). Não instale pacotes além dos já presentes (`pg` e `@types/pg` já estão).
- Postgres de teste:
  - `npm run pg:teste` sobe o contêiner `somaprato-pg-teste` na porta 55432, com dados em tmpfs.
  - URL padrão dos testes: `BANCO_TESTE_URL=postgres://postgres:teste@127.0.0.1:55432/postgres`.
- Cada teste cria um schema próprio com nome aleatório e o apaga no fim. Os testes não deixam pools abertos (o processo do `node --test` precisa terminar sozinho).
- Mensagens ao usuário em português, frases simples. Sem negrito no meio das frases nos textos de README.
- O SQL continua com `?`. Só a camada `Banco` converte para `$n`.
- JSON e datas são `text`. Booleanos são `integer` 0/1, como hoje.

## Review Focus

1. **Dois pedidos ao mesmo tempo no mesmo restaurante:**
   - dois salvamentos do mesmo prato com o mesmo `rev`: um ganha e o outro recebe 409;
   - dois agentes pedindo trabalho: nenhum trabalho sai duas vezes, e só um sai por impressora.
2. **Dois restaurantes no mesmo pool:** uma conexão que atendeu o restaurante A nunca lê nem grava no schema de B. Vale também depois de um erro no meio de uma transação.
3. **Login com maiúsculas e espaços** (`Ana@X.com ` contra `ana@x.com`): entra, e não cria conta duplicada.
4. **Limite de IA com dois pedidos simultâneos** no último crédito do mês: só um passa.
5. **Servidor iniciado sem `BANCO_URL`** ou com o banco fora do ar: mensagem clara e saída com erro, sem stack trace solto. `/api/saude` responde 503 quando o banco cai.

---

### Task 1: Camada `Banco` e Postgres de teste

**Files:**
- Create: `server/pg/banco.ts`, `server/pg/banco.test.ts`, `server/pg/teste.ts`, `scripts/pg-teste.sh`
- Modify: `server/pg/esquema.ts`, `package.json`

**Interfaces:**
- Produces, em `server/pg/banco.ts`:
  ```ts
  export type Linha = Record<string, unknown>
  export type Banco = {
    readonly esquema: string
    um<T = Linha>(sql: string, ...args: unknown[]): Promise<T | undefined>
    todos<T = Linha>(sql: string, ...args: unknown[]): Promise<T[]>
    rodar(sql: string, ...args: unknown[]): Promise<{ changes: number }>
    exec(sql: string): Promise<void>            // vários comandos, sem parâmetros
    transacao<T>(f: () => Promise<T>): Promise<T>
  }
  export function abrirPool(url: string, max?: number): pg.Pool   // max padrão 10
  export function bancoDoEsquema(pool: pg.Pool, esquema: string): Banco
  export function paraPg(sql: string): string   // ? -> $1..$n, ignorando ? dentro de '...' e "..."
  ```
  - O tipo `int8` (OID 20) é convertido para `number` (`pg.types.setTypeParser`).
  - `search_path`: cada `pg.PoolClient` lembra numa `WeakMap` o último schema usado. Antes de uma consulta, roda `SET search_path TO "<esquema>"` só quando o schema for outro. Se uma consulta falhar fora de transação, a conexão é devolvida normalmente. Se a transação falhar, roda `ROLLBACK` e a conexão volta ao pool.
  - `transacao`:
    - pega uma conexão, roda `BEGIN` e executa `f` dentro de um `AsyncLocalStorage`;
    - toda chamada `um`, `todos`, `rodar` ou `exec` de um `Banco` do mesmo schema, feita dentro de `f`, usa essa conexão;
    - um `transacao` aninhado só executa `f`, sem novo `BEGIN`;
    - um `Banco` de outro schema chamado dentro de `f` usa outra conexão do pool.
  - `nomeValido(esquema)`: aceita só `^[a-z_][a-z0-9_]{0,62}$`. `bancoDoEsquema` lança erro com nome inválido.
- Produces, em `server/pg/teste.ts`:
  ```ts
  export const URL_TESTE: string  // process.env.BANCO_TESTE_URL ?? 'postgres://postgres:teste@127.0.0.1:55432/postgres'
  export function poolDeTeste(): pg.Pool  // um pool por processo de teste, max 5
  export async function bancoDeTeste(): Promise<{ db: Banco; fechar(): Promise<void> }>
  //   cria o schema "t_<8 hex>" com criarEsquemaEmpresa; fechar() faz DROP SCHEMA ... CASCADE
  export async function encerrarPool(): Promise<void>
  ```
- `esquema.ts`:
  - `plataforma.vinculos` e `plataforma.sessoes` ganham `ordem bigint GENERATED ALWAYS AS IDENTITY`, por `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, porque o schema já existe no banco remoto.
  - Exporta `criarEsquemaPlataforma(c, esquema = PLATAFORMA)` com o nome do schema como parâmetro, para os testes criarem plataformas próprias.
  - As duas funções passam a receber `{ query(sql: string): Promise<unknown> }`, que tanto `pg.Client` quanto `Banco.exec` atendem por um adaptador.
- `package.json`:
  - `"pg:teste": "bash scripts/pg-teste.sh"` sobe o contêiner. Se já estiver de pé, não faz nada. Espera `pg_isready`.
  - `"test"` continua com o mesmo comando. Quem roda precisa do contêiner.
- `scripts/pg-teste.sh`: `docker run -d --rm --name somaprato-pg-teste -p 127.0.0.1:55432:5432 -e POSTGRES_PASSWORD=teste --tmpfs /var/lib/postgresql postgres:18.7-alpine3.23`.

- [ ] **Step 1: Write the failing tests** em `server/pg/banco.test.ts`:
  - `paraPg` troca `?` em ordem e ignora `'a?b'` e `"x?"`;
  - `um`, `todos` e `rodar` com `changes` correto em UPDATE e DELETE;
  - `bigint` volta como `number`;
  - `transacao` confirma no sucesso e desfaz quando `f` lança;
  - dentro da `transacao`, um INSERT ainda não confirmado aparece em `db.um` e não aparece num segundo `Banco` do mesmo schema fora da transação;
  - dois schemas no mesmo pool com `max: 1` não se misturam, alternando chamadas, inclusive depois de uma consulta com erro de sintaxe;
  - `bancoDoEsquema(pool, 'x; drop')` lança.
- [ ] **Step 2:** `npm run pg:teste && node --test server/pg/banco.test.ts`. Expected: FAIL (módulo não existe).
- [ ] **Step 3:** Implement `banco.ts`, `teste.ts`, the script and the changes to `esquema.ts`.
- [ ] **Step 4:** `node --test server/pg/banco.test.ts`, `npx tsc --noEmit`. Expected: PASS.

### Task 2: App do restaurante em Postgres

**Files:**
- Modify: `server/db.ts`, `server/auth.ts`, `server/estado.ts`, `server/app.ts`, `server/entrada.ts`, `server/cardapio.ts`, `server/impressao.ts`, `server/exemplos.ts`, `server/http.ts` (se precisar)
- Modify tests: `server/app.test.ts`, `server/app-ganchos.test.ts`, `server/entrada.test.ts`, `server/cardapio.test.ts`

**Interfaces:**
- Consumes: Task 1 (`Banco`, `bancoDeTeste`, `encerrarPool`).
- Produces:
  - `server/db.ts` exporta `type Banco` (reexporta o de `pg/banco.ts`). O `abrirBanco` e o `node:sqlite` saem do arquivo.
  - Os helpers continuam com os mesmos nomes e passam a devolver `Promise`: `auditar`, `lerDocs`, `lerDoc`, `gravarDoc`, `lerConfig`, `gravarConfig`, `transacao(db, f)`. `transacao(db, f)` chama `db.transacao(f)`.
  - `criarApp(db: Banco, opcoes)` com a mesma assinatura. Os `Ganchos` passam a devolver `Promise`:
    ```ts
    reservarCodigo(codigo: string): Promise<boolean>
    registrarAgente(hash: string): Promise<void>
    removerAgente(hash: string): Promise<void>
    empresaRenomeada(nome: string): Promise<void>
    antesDaIa(grupo: 'claude' | 'transcricao' | 'ilustracao'): Promise<void>
    ```
  - Todas as funções exportadas que tocam o banco ficam `async`, com os mesmos nomes: `entrar`, `usuarioDaSessao`, `sair`, `empresa`, `unidades`, `modelos`, `contexto`, `analiseServidor`, `aprovacoes`, `mapeamentos`, `validacoes`, `vitrines`, `identidade`, `impressoras`, `estadoImpressoras`, `enfileirar`, `carregarExemplos` etc.
- Regras do porte:
  - `ORDER BY rowid` em `docs` vira `ORDER BY ordem`.
  - `json_extract(dados, '$.codigo')` vira `(dados::jsonb ->> 'codigo')`.
  - Logins comparam com `lower(login) = lower(?)`.
  - `.changes` vem de `rodar`.
  - `gravarDoc` é uma instrução só:
    - `rev = 0`: `INSERT ... ON CONFLICT (tipo, id) DO NOTHING`;
    - `rev > 0`: `UPDATE ... WHERE tipo = ? AND id = ? AND rev = ?`;
    - devolve `null` quando nada foi gravado.
  - `pegar` (fila de impressão):
    - roda em `transacao`, começando por `SELECT pg_advisory_xact_lock(hashtext(current_schema() || ':fila'))`;
    - assim, dois agentes nunca pegam o mesmo trabalho, nem dois trabalhos da mesma impressora.
  - A espera longa do agente (`/api/agente/trabalhos`) não segura conexão entre as voltas do laço.
  - Nenhuma consulta fica dentro de um laço por linha quando uma consulta só resolve (exemplo: `/api/estado`). Onde o código de hoje já faz laço, manter é aceitável.
- Testes:
  - os quatro arquivos usam `bancoDeTeste()` no lugar de `abrirBanco(':memory:')`;
  - `after(encerrarPool)` em cada arquivo;
  - as asserções atuais continuam iguais;
  - entram estes testes novos:
    - `dois salvamentos com o mesmo rev: um 200 e um 409`, em `app.test.ts`, com `Promise.all`;
    - `dois agentes não pegam o mesmo trabalho`, em `app-ganchos.test.ts` ou `cardapio.test.ts`, onde houver helper de agente; se não houver, criar em `server/impressao.test.ts`;
    - `login sem diferenciar maiúsculas`, em `app.test.ts`.
- Exceção permitida: ao fim desta tarefa, `npx tsc --noEmit` só pode acusar erro em `server/plataforma/*`, `server/main.ts` e `scripts/demo.ts`, que as Tasks 3 e 4 portam. O implementador lista esses erros no relatório. `npm test` roda sem os testes de `server/plataforma` (rode os quatro arquivos e `shared/**` por caminho).

- [ ] **Step 1:** Converter os quatro arquivos de teste e escrever os três testes novos. Run them. Expected: FAIL.
- [ ] **Step 2:** Portar os arquivos do servidor.
- [ ] **Step 3:** `node --test server/app.test.ts server/app-ganchos.test.ts server/entrada.test.ts server/cardapio.test.ts server/pg/banco.test.ts "shared/**/*.test.ts"`. Expected: PASS. Também `npx tsc --noEmit`, com erros só nos arquivos da exceção.

### Task 3: Plataforma em Postgres

**Files:**
- Modify: `server/plataforma/banco.ts`, `server/plataforma/roteador.ts`, `server/plataforma/planos.ts` (se precisar)
- Modify tests: `server/plataforma/banco.test.ts`, `server/plataforma/roteador.test.ts`

**Interfaces:**
- Consumes: Tasks 1 e 2.
- Produces:
  - `server/plataforma/banco.ts`: as mesmas funções, agora `async` e recebendo `p: Banco` (o `Banco` do schema da plataforma). São elas: `normalizarLogin` (continua síncrona), `criarEmpresa`, `criarConta`, `vincular`, `entrarConta`, `sair`, `sessao`, `empresasDaConta`, `trocarEmpresa`, `situacaoEfetiva` (síncrona). `abrirPlataforma` sai.
  - `criarEmpresa` grava também `esquema` (de `esquemaDaEmpresa(apelido)`) e cria o schema com `criarEsquemaEmpresa`, na mesma transação.
  - A ordem de "última sessão" e "primeiro vínculo" usa a coluna `ordem` no lugar do `rowid`.
  - `server/plataforma/roteador.ts`:
    ```ts
    export function criarPlataforma(o: {
      pool: pg.Pool
      esquema?: string        // padrão 'plataforma'
      arquivos: string        // pasta raiz; cada restaurante usa join(arquivos, empresaId)
      ia: Ia
    }): Hono<Env>
    ```
    - A plataforma não cria o próprio schema. Quem chama roda `criarEsquemaPlataforma` antes: `main.ts` na subida, e os testes com um schema aleatório.
    - `restaurante(id)` lê `empresas.esquema` e guarda o `{ db: bancoDoEsquema(pool, esquema), app }` num `Map`.
    - O `/api/cadastro` faz numa transação da plataforma: a empresa e o schema, a conta, o vínculo, a config `empresa` e os exemplos. Os exemplos gravam no `Banco` do restaurante, com outra conexão, dentro do mesmo pedido. Se algo falhar depois do schema criado, o pedido apaga a empresa e faz `DROP SCHEMA ... CASCADE`, e o erro sobe.
    - `antesDaIa` numa instrução só: `INSERT ... ON CONFLICT (empresa_id, mes, grupo) DO UPDATE SET chamadas = uso_ia.chamadas + 1 WHERE uso_ia.chamadas < ? RETURNING chamadas`. Sem linha devolvida, responde 429. Quando o limite é 0, responde 429 antes de gravar.
    - `reservarCodigo`: `INSERT ... ON CONFLICT (codigo) DO NOTHING` e depois confere o dono.
- Rulings desta tarefa, sobre os pontos que o implementador da Task 3 antiga deixou em aberto:
  - O IP para o limite de tentativas é o último valor de `x-forwarded-for`, o que o proxy do Easypanel acrescenta, e não o primeiro, que o cliente pode inventar. Sem o cabeçalho, vale o endereço do socket.
  - `/api/cadastro` também tem limite: 5 cadastros por IP por hora, na tabela `tentativas`, com a chave `cadastro|<ip>`. Acima disso, 429 com "Muitos cadastros a partir deste endereço. Tente de novo mais tarde."
  - O plano padrão de empresa nova é `'teste'`, que existe em `PLANOS`. Um plano desconhecido continua caindo nos limites do teste.
- Testes:
  - Cada arquivo cria uma plataforma num schema `p_<8 hex>` e apaga no fim essa plataforma e os schemas das empresas que criou. Para isso, ache-os pela tabela `empresas` antes do `DROP`.
  - As asserções atuais continuam.
  - Testes novos:
    - `dois pedidos no último crédito de IA: só um passa`;
    - `x-forwarded-for: vale o último endereço`;
    - `sexto cadastro do mesmo IP na hora: 429`;
    - `cadastro que falha no meio não deixa schema para trás`. Force a falha com uma `ia` que lança ao carregar os exemplos, ou com login repetido depois da empresa criada, o que for possível sem mexer no código só para o teste.

- [ ] **Step 1:** Converter os testes e escrever os novos. Run them. Expected: FAIL.
- [ ] **Step 2:** Portar `banco.ts` e `roteador.ts`.
- [ ] **Step 3:** `node --test "server/plataforma/*.test.ts"` e a suíte da Task 2. Expected: PASS. `npx tsc --noEmit` com erros só em `server/main.ts` e `scripts/demo.ts`.

### Task 4: `main.ts`, migração, comandos da plataforma e demonstração

**Files:**
- Create: `server/plataforma/migrar.ts`, `server/plataforma/migrar.test.ts`, `scripts/migrar.ts`, `scripts/plataforma.ts`
- Modify: `server/main.ts`, `scripts/demo.ts`, `scripts/pg-criar.ts`, `package.json`

**Interfaces:**
- Consumes: Tasks 1 a 3.
- Produces:
  - `migrar(o: { sqlite: string; arquivos: string; pool: pg.Pool; esquemaPlataforma?: string; destinoArquivos: string }): Promise<{ empresaId: string; apelido: string; contas: number }>`. Ela:
    - lê o `app.db` antigo com `node:sqlite` (somente leitura);
    - cria a empresa com o nome da config `empresa`, situação `ativa` e plano `interno`;
    - copia todas as tabelas do restaurante para o schema novo, mantendo os ids. `docs` vai na ordem do `rowid`. `auditoria` vai sem o id, e o Postgres gera um novo na mesma ordem. `sessoes` não é copiada;
    - cria uma conta por usuário, com o mesmo id, nome, hash e login. Login sem `@` ganha `@<apelido>`. Se um login já existir em outra conta, a função para antes de gravar nada e lista os logins em conflito;
    - indexa os códigos dos cardápios e os hashes dos agentes;
    - copia a pasta de arquivos para `destinoArquivos/<empresaId>`;
    - faz tudo numa transação da plataforma. Se falhar, apaga o schema criado.
  - `scripts/migrar.ts`: `npm run migrar -- <app.db> <pasta-arquivos>`. Usa `BANCO_URL` e `ARQUIVOS` e imprime o apelido e os logins novos.
  - `scripts/plataforma.ts`: `npm run plataforma -- situacao <apelido> <teste|ativa|suspensa>`, `npm run plataforma -- plano <apelido> <plano>` e `npm run plataforma -- lista`.
  - `server/main.ts`:
    - sem `BANCO_URL`, para com "Preencha BANCO_URL com o endereço do Postgres." e código 1;
    - abre o pool e roda `criarEsquemaPlataforma`;
    - monta `criarPlataforma({ pool, arquivos: process.env.ARQUIVOS ?? 'dados/arquivos', ia: {} })`;
    - `GET /api/saude` responde `{ ok: true }` com `SELECT 1`, ou 503 com `{ ok: false }`;
    - com o banco inacessível na subida, mostra "Não consegui conectar no Postgres: <mensagem do erro sem a URL>." e sai com código 1;
    - mantém o modo `--dev`, os estáticos de `dist` e as linhas de endereço na rede local.
  - `scripts/demo.ts`:
    - semeia o mesmo restaurante fictício (Bistrô Sabor da Terra) no Postgres de `BANCO_URL`, pela API do `criarPlataforma`, com cadastro e equipe por `/api/usuarios`;
    - apelido fixo `demo`; os logins ficam `ana@demo`, `carlos@demo`, `joana@demo` e `rafael@demo`, todos com senha `somaprato`;
    - antes, apaga só o restaurante de apelido `demo`: o schema, a linha, os vínculos, as contas que só tinham esse vínculo, os códigos e os agentes. Não mexe em nenhum outro restaurante;
    - o retrocesso das datas usa SQL no schema do demo. `ORDER BY rowid` vira `ORDER BY ordem` em `docs`, `id` em `auditoria`, e `em, id` nas tabelas sem ordem própria. `json_set` vira `jsonb_set(registro::jsonb, '{em}', to_jsonb(?::text))::text`;
    - as fotos de `scripts/demo-fotos` continuam sendo enviadas;
    - o `package.json` passa a ter `"demo": "npm run build && node --env-file-if-exists=.env scripts/demo.ts && node --env-file-if-exists=.env server/main.ts"`, com `ARQUIVOS` padrão `dados-demo/arquivos` só quando não definido.
  - `scripts/pg-criar.ts` passa a ler só `BANCO_URL` e cai em `URL-DB` só se `BANCO_URL` faltar, como hoje.
- Tests, em `migrar.test.ts`, num banco antigo montado com o SQLite pelo código de antes. Use um `app.db` pequeno criado no próprio teste com `node:sqlite` e as tabelas mínimas, ou uma cópia de `dados-demo/app.db` se existir. Prefira o primeiro, para não depender de arquivo local.
  - `migra sem perder nada`: entra pelo roteador com o login novo e a mesma senha; `/api/estado` tem os mesmos pratos, revisões e aprovações; o link público do cardápio responde; o arquivo abre.
  - `login repetido: para sem gravar`.

- [ ] **Step 1:** Escrever `migrar.test.ts`. Run. Expected: FAIL.
- [ ] **Step 2:** Implementar `migrar.ts`, os scripts, `main.ts` e `demo.ts`.
- [ ] **Step 3:** `npm test` (inteiro) e `npx tsc --noEmit` sem nenhum erro. Expected: PASS.
- [ ] **Step 4:** Com o contêiner de teste, `BANCO_URL=<url de teste> node scripts/demo.ts` duas vezes. Expected: as duas terminam com o resumo; na segunda, o restaurante anterior some e volta igual. Depois, `BANCO_URL=<url de teste> PORTA=3123 node server/main.ts` responde `/api/saude` e aceita `ana@demo`.

### Task 5: Telas do cliente

**Files:**
- Modify: `src/api.ts`, `src/App.tsx`, `src/telas/Inicio.tsx` (TelaMais), `src/telas/Ajustes.tsx`, `src/estilo.css`, e onde mais as telas de entrada e configuração estiverem.

**Interfaces:**
- Consumes: rotas da Task 3 (`/api/inicio` → `{usuario, empresas, empresaAtual}`, `/api/entrar`, `/api/cadastro`, `/api/trocar-empresa`, `/api/minha-conta`, 402, 409 com o texto da aba antiga).
- Comportamento:
  - `api()` manda `x-empresa` com a empresa atual, guardada num valor de módulo definido ao carregar. Um 409 com o texto da aba antiga mostra o aviso com o botão "Recarregar".
  - `App` lê `{usuario, empresas, empresaAtual}` e não tem mais a fase `configurar`.
  - `Entrar`:
    - campo "E-mail ou usuário";
    - link "Criar conta do meu restaurante", que abre `CriarConta` (os campos do antigo `Configurar`, e mais nada) e chama `/api/cadastro`.
  - Com mais de uma empresa:
    - o cabeçalho mostra o nome do restaurante como botão de troca;
    - a tela Mais lista os restaurantes, com o atual marcado;
    - trocar chama `/api/trocar-empresa` e recarrega o estado.
  - Mais ganha "Minha conta", com nome e senha, pedindo a senha atual.
  - Ajustes, Usuários:
    - o campo de login aceita até 120 caracteres e explica "E-mail, ou nome@{apelido} para quem não tem e-mail";
    - ao incluir uma conta que já existe, mostra "Essa pessoa já tem conta no SomaPrato e passa a ver este restaurante.".
  - Com a empresa suspensa, uma faixa avisa que o restaurante está só para consulta, com o texto do 402.
  - Visual: siga o padrão do projeto (`.impeccable`, `src/estilo.css`). Sem borda lateral grossa, sem negrito no meio de frases e sem "·" como separador.

- [ ] **Step 1:** `npx tsc --noEmit` e `npm run build`. Expected: sem erros.
- [ ] **Step 2: Conferir no navegador** com `node server/main.ts` apontando para o Postgres de teste, IA desligada, a 1366 px e 390 px:
  - criar conta;
  - incluir uma pessoa de outra empresa;
  - trocar de restaurante pelo cabeçalho e pela tela Mais;
  - aba antiga recusada;
  - empresa suspensa (`npm run plataforma -- situacao <apelido> suspensa`) mostrando a faixa.

  Salvar uma captura de cada em `.superpowers/sdd/fase1-pg/capturas/`.

### Task 6: Contêiner e documentação para o Easypanel

**Files:**
- Create: `Dockerfile`, `.dockerignore`
- Modify: `README.md`, `.env.example`

**Interfaces:**
- `Dockerfile`:
  - multi-stage em `node:24-alpine`;
  - estágio de build: `npm ci` e `npm run build`;
  - estágio final: `npm ci --omit=dev`, copia `dist`, `server`, `shared`, `scripts` e `package.json`;
  - `ENV PORTA=3000 HOST=0.0.0.0 ARQUIVOS=/app/dados/arquivos`, `EXPOSE 3000`, `VOLUME /app/dados`;
  - `HEALTHCHECK` chamando `/api/saude` com `wget -qO-`;
  - `CMD ["node", "server/main.ts"]`;
  - usuário `node`, não root.
- `.dockerignore`: `node_modules`, `dist`, `dados`, `dados-demo`, `dados-origem`, `.env`, `.env.*` (menos `.env.example`), `app-celular`, `.superpowers`, `docs`, `agente`, `*.apk`.
- `.env.example`:
  - `BANCO_URL` com explicação, sem valor;
  - `ARQUIVOS`;
  - tirar `BANCO`, que era o caminho do SQLite.
- `README.md`, numa seção "Hospedar no Easypanel":
  - criar o serviço a partir do Dockerfile;
  - as variáveis `BANCO_URL`, `ARQUIVOS` e as chaves de IA, preenchidas no painel e nunca no código;
  - um volume montado em `/app/dados`, a porta 3000 e o domínio com https;
  - usar o endereço interno do Postgres quando app e banco estiverem no mesmo Easypanel, e fechar a porta pública do banco;
  - backup com `pg_dump`, mais o volume dos arquivos, e como testar a restauração.

  Atualizar também:
  - a seção da apresentação, com os logins `ana@demo` etc. e o Postgres local para a demonstração;
  - os comandos `npm run migrar`, `npm run plataforma` e `npm run pg:teste`;
  - os limites do plano de teste;
  - o app do celular, que passa a apontar para o domínio com https e por isso volta a ter voz.

  Sem negrito no meio das frases.

- [ ] **Step 1:** `docker build -t somaprato:teste .`. Expected: build termina. O tamanho da imagem vai no relatório.
- [ ] **Step 2:** `docker run --rm -d --name somaprato-app-teste --network host -e BANCO_URL=<url de teste> -e PORTA=3124 somaprato:teste`, esperar e `curl localhost:3124/api/saude`. Expected: `{"ok":true}`. Depois parar o contêiner.
- [ ] **Step 3:** `npm test`, `npx tsc --noEmit` e `npm run build`. Expected: tudo PASS.
