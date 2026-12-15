# Fase 1: servidor multiempresa com login único — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Um único servidor SomaPrato atendendo vários restaurantes, cada um com o próprio banco, e pessoas com um login só que trocam de restaurante.

**Architecture:** Um banco central (`plataforma.db`) guarda empresas, contas, vínculos, sessões, índices globais e uso de IA. Cada restaurante continua com o banco de hoje, em `dados/empresas/<id>/`. Um roteador central (Hono) atende login, cadastro, troca, usuários, cardápio público e agentes. Ele repassa o resto ao `criarApp` do restaurante, que recebe a pessoa já identificada em `c.env.usuario` e avisa o roteador por ganchos.

**Tech Stack:** Node 24 (TS nativo), Hono, `node:sqlite`, Zod 4, `node:test`, React 19 no cliente.

**Spec:** `docs/superpowers/specs/2026-12-14-somaprato-multiempresa-design.md`, em especial a seção "Decisões de construção".

## Global Constraints

- `shared/` não muda. Os 48 testes atuais continuam passando sem alteração: `criarApp(db, opcoes)` sem ganchos se comporta exatamente como hoje.
- Senhas com o `hashSenha`/`conferirSenha` atuais (scrypt). Tokens de sessão: `randomBytes(32).toString('base64url')`, validade de 30 dias.
- Login guardado com `trim().toLowerCase()`, único em `contas`. Login novo sem e-mail segue o formato `nome@apelido-da-empresa`. Logins migrados ficam como estão.
- Apelido da empresa: `[a-z0-9-]{3,40}`, único, gerado do nome sem acento.
- Mensagens ao usuário em português, sem negrito, no tom das mensagens atuais (por exemplo "Entre de novo para continuar.").
- `.env` não é lido nem alterado. Nenhuma chamada paga à IA nos testes: usar os falsos de `opcoes`.
- Pasta de dados: variável `DADOS` (padrão `dados/`). Central em `${DADOS}/plataforma.db`; restaurante em `${DADOS}/empresas/<id>/app.db` e `${DADOS}/empresas/<id>/arquivos`.
- Status novos em `Erro`: 402 (empresa suspensa), 429 (limite de IA ou de tentativas de login).

## Review Focus

1. Aba antiga depois de trocar de restaurante: uma gravação com cabeçalho `x-empresa` diferente da empresa da sessão é recusada com 409 "Você trocou de restaurante em outra aba. Recarregue a página." e nada é gravado.
2. Imagem pública de outro restaurante: `/publico/cardapio/<código de A>/imagem/<arquivo de B>` responde 404.
3. Pessoa desligada de uma empresa, com sessão aberta nela: a próxima chamada responde 401, e a troca para essa empresa responde 403.
4. Login com espaços e maiúsculas (" Ana@Bistro.com ") entra na mesma conta. Depois de 10 senhas erradas em 15 minutos para o mesmo login, responde 429, mesmo com a senha certa.
5. Teste vencido: depois de `teste_ate`, GET funciona, PUT responde 402, o link público continua no ar, e a chamada de IA responde 402 sem chamar a IA.

---

### Task 1: Banco central e contas

**Files:**
- Create: `server/plataforma/banco.ts`
- Create: `server/plataforma/banco.test.ts`
- Modify: `server/http.ts` (status 402 e 429 em `Erro['status']`)

**Interfaces:**
- Produces:
  - `abrirPlataforma(caminho: string): Banco`, que cria as tabelas:
    - `empresas(id, nome, apelido UNIQUE, situacao 'teste'|'ativa'|'suspensa', plano, teste_ate, criada)`
    - `contas(id, login UNIQUE NOCASE, nome, senha)`
    - `vinculos(conta_id, empresa_id, perfis, unidades, ativo, PK(conta_id, empresa_id))`
    - `sessoes(token, conta_id, empresa_id, expira)`
    - `codigos_publicos(codigo PK, empresa_id)`
    - `agentes_indice(hash PK, empresa_id)`
    - `uso_ia(empresa_id, mes, grupo, chamadas, PK(empresa_id, mes, grupo))`
    - `tentativas(chave, em)`
  - `criarEmpresa(p, {nome, plano?, situacao?, id?}): Empresa` (apelido gerado e desempatado com sufixo -2, -3; `teste_ate` = agora + 14 dias quando a situação é teste)
  - `criarConta(p, {login, nome, senha, id?, senhaHash?}): Conta`
  - `vincular(p, contaId, empresaId, {perfis, unidades, ativo})`
  - `entrarConta(p, login, senha, ip): {token, contaId, empresaId} | null`. Usa a empresa da última sessão, senão o primeiro vínculo ativo. Lança `Erro(429)` passado o limite de tentativas.
  - `sessao(p, token): {conta: Conta, empresa: EmpresaLinha, usuario: Usuario} | null`, com o `Usuario` montado do vínculo e `usuario.id` igual ao id da conta. Null se o vínculo estiver inativo.
  - `empresasDaConta(p, contaId): {id, nome}[]`
  - `trocarEmpresa(p, token, empresaId)`, que lança `Erro(403)` sem vínculo ativo.
  - `situacaoEfetiva(e): 'teste'|'ativa'|'suspensa'` (teste vencido vira suspensa)

- [ ] **Step 1: Write the failing tests** in `banco.test.ts`:
  - `entra com login em qualquer caixa e espaços`: conta "ana@bistro.com"; `entrarConta(p, ' Ana@Bistro.com ', ...)` devolve token.
  - `escolhe a empresa da última sessão`: conta com vínculos em A e B; troca para B, sai, entra de novo; a empresa é B.
  - `vínculo inativo derruba a sessão`: `sessao()` devolve null depois de desativar o vínculo.
  - `trocar para empresa sem vínculo dá 403`.
  - `limite de tentativas`: 10 senhas erradas, e a 11ª com a senha certa lança `Erro` com status 429.
  - `teste vencido vira suspensa`: `situacaoEfetiva({situacao:'teste', teste_ate: ontem})` é 'suspensa'.
  - `apelidos não colidem`: duas empresas "Bistrô Sabor" recebem `bistro-sabor` e `bistro-sabor-2`.
- [ ] **Step 2:** Run `node --test server/plataforma/banco.test.ts`. Expected: FAIL (módulo não existe).
- [ ] **Step 3: Implement** `banco.ts` with the signatures above. Tentativas: guardar `login|ip` e apagar as mais velhas que 15 minutos a cada tentativa.
- [ ] **Step 4:** Run the same command. Expected: PASS. Run `npm test`. Expected: os 48 atuais continuam passando.

### Task 2: `criarApp` com pessoa identificada de fora e ganchos

**Files:**
- Modify: `server/app.ts`, `server/http.ts`, `server/impressao.ts`, `server/cardapio.ts`, `server/entrada.ts`
- Create: `server/app-ganchos.test.ts`

**Interfaces:**
- Produces, em `server/app.ts`:
  ```ts
  export type Ganchos = {
    reservarCodigo(codigo: string): boolean   // false se outro restaurante já usa
    registrarAgente(hash: string): void
    removerAgente(hash: string): void
    empresaRenomeada(nome: string): void
    antesDaIa(grupo: 'claude' | 'transcricao' | 'ilustracao'): void  // lança Erro(429) ou Erro(402)
  }
  Opcoes.ganchos?: Ganchos
  ```
- `Vars` ganha `Bindings: { usuario?: Usuario }`.
- Com `ganchos`:
  - O app não registra `/api/inicio`, `/api/configurar`, `/api/entrar`, `/api/sair` nem `/api/usuarios*`.
  - O middleware de sessão usa `c.env.usuario` e responde 401 se faltar.
- Sem `ganchos`, nada muda.
- Pontos de chamada:
  - `POST /api/agentes` chama `registrarAgente(hash)`.
  - `DELETE /api/agentes/:id` chama `removerAgente(hash do agente apagado)`.
  - `PUT /api/empresa` chama `empresaRenomeada`.
  - Cardápio novo: troca o código enquanto `reservarCodigo` devolver false.
  - `registrar()` em `entrada.ts` chama `antesDaIa`:
    - `'claude'` para os tipos receita, rotulo, conversa, cardapio, cardapio-ajuste, descricao e paleta;
    - `'ilustracao'` para ilustracao;
    - a transcrição chama `antesDaIa('transcricao')` antes de `transcrever`.

- [ ] **Step 1: Write failing tests** in `app-ganchos.test.ts`, chamando `app.request(url, init, { usuario })` com ganchos falsos que registram chamadas:
  - `sem usuário no env responde 401`.
  - `/api/entrar não existe com ganchos` (404).
  - `criar e apagar agente avisa o roteador`: ganchos recebem o mesmo hash nas duas chamadas.
  - `código em uso por outro restaurante é trocado`: `reservarCodigo` recusa a primeira vez; o cardápio salvo tem outro código.
  - `limite de IA bloqueia antes de chamar`: `antesDaIa` lança `Erro(429)`; o leitor falso não foi chamado; a resposta é 429.
- [ ] **Step 2:** Run `node --test server/app-ganchos.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the changes above.
- [ ] **Step 4:** Run the new test and `npm test`. Expected: tudo PASS, os testes antigos sem alteração.

### Task 3: Roteador central

**Files:**
- Create: `server/plataforma/roteador.ts`, `server/plataforma/planos.ts`
- Create: `server/plataforma/roteador.test.ts`

**Interfaces:**
- Consumes: Task 1 (todas), Task 2 (`criarApp`, `Ganchos`, `Opcoes`).
- Produces:
  - `criarPlataforma(o: { pasta: string; ia: Omit<Opcoes, 'pastaArquivos' | 'ganchos'> }): Hono`
  - `PLANOS: Record<string, { claude: number; transcricao: number; ilustracao: number }>`:
    - `teste: {claude: 60, transcricao: 60, ilustracao: 10}` por mês;
    - `interno: {Infinity, Infinity, Infinity}`.
- Rotas do roteador:
  - `GET /api/inicio` → `{ usuario, empresas, empresaAtual }`, sem sessão `{ usuario: null }`.
  - `POST /api/entrar {login, senha}`: o IP vem de `x-forwarded-for`, senão do socket.
  - `POST /api/sair`.
  - `POST /api/cadastro {empresa, nome, login, senha, rt, exemplos}`:
    - cria a empresa em teste, a conta e o vínculo (admin, mais rt e gestor se `rt`);
    - carrega os exemplos no banco novo;
    - abre a sessão.
    - Login já existente: 409 "Esse login já tem conta no SomaPrato. Entre com ele e peça ao administrador para incluir você."
  - `POST /api/trocar-empresa {empresaId}`.
  - `GET /api/usuarios`, `PUT /api/usuarios/:id`, com o mesmo formato de hoje:
    - Login que já é de outra conta e ainda não tem vínculo aqui: só cria o vínculo, sem mudar nome nem senha.
    - Nome ou senha de conta com mais de um vínculo: 403 "Só a própria pessoa muda o nome e a senha dessa conta."
    - As demais regras atuais de `app.ts` continuam iguais.
  - `PUT /api/minha-conta {nome, senhaAtual, senhaNova?}`.
  - `/publico/cardapio/:codigo/*`: `codigos_publicos` decide o restaurante e o pedido é repassado; código desconhecido dá 404.
  - `/api/agente/*`: o restaurante sai do hash do token, por `agentes_indice`, e o pedido é repassado; token desconhecido dá 403.
  - Demais `/api/*`:
    - sem sessão, 401;
    - `x-empresa` presente e diferente da empresa da sessão, 409;
    - empresa suspensa e método diferente de GET, 402 "O período de teste acabou ou a assinatura está em aberto. Você ainda pode consultar tudo.";
    - caso contrário, repassa com `app.fetch(c.req.raw, { usuario })`.
- Apps dos restaurantes guardados num `Map<empresaId, Hono>`, criados na primeira chamada.
- Ganchos:
  - `reservarCodigo`, `registrarAgente`, `removerAgente` e `empresaRenomeada` gravam no central.
  - `antesDaIa` lança 402 se a empresa estiver suspensa e 429 "O limite de uso da IA do seu plano neste mês acabou." se passou do limite. Senão, soma 1 em `uso_ia` do mês (`AAAA-MM`).

- [ ] **Step 1: Write failing tests** in `roteador.test.ts`, com pasta temporária e IA falsa:
  - Isolamento, com A e B cadastrados:
    - A não lê o prato de B por `/api/versoes/:id`, nem um arquivo de B por `/api/arquivos/:id` (404).
    - `/api/estado` de A não contém nenhum id de B.
  - `aba antiga`: com `x-empresa` de A e sessão já trocada para B, `PUT /api/pratos/x` dá 409 e B continua sem o prato.
  - `imagem pública de outro restaurante dá 404` (Review Focus 2).
  - `RT consultora`:
    - o admin de B inclui o login da conta de A;
    - a pessoa vê as duas empresas em `/api/inicio`, troca e lê o estado de B;
    - o admin de B tentando mudar a senha dela recebe 403.
  - `desligar derruba` (Review Focus 3).
  - `teste vencido` (Review Focus 5): ajusta `teste_ate` direto no banco.
  - `agente`: token criado em A busca trabalhos de A pelo roteador; um token inventado dá 403.
  - `limite de IA`: com o plano de teste em 1 chamada de claude, a segunda dá 429.
- [ ] **Step 2:** Run `node --test server/plataforma/roteador.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `roteador.ts` and `planos.ts`.
- [ ] **Step 4:** Run the new test and `npm test`. Expected: PASS.

### Task 4: Migração da empresa atual e `main.ts`

**Files:**
- Create: `scripts/migrar-multiempresa.ts`, `server/plataforma/migrar.ts`, `server/plataforma/migrar.test.ts`
- Create: `scripts/plataforma.ts` (comandos `situacao <apelido> <teste|ativa|suspensa>` e `plano <apelido> <plano>`)
- Modify: `server/main.ts`, `package.json` (scripts `migrar` e `plataforma`)

**Interfaces:**
- Consumes: Task 1 (`abrirPlataforma`, `criarEmpresa`, `criarConta` com `senhaHash` e `id`, `vincular`), Task 3 (`criarPlataforma`).
- Produces: `migrar(origem: {banco: string; arquivos: string}, destino: string): {empresaId: string; contas: number}`.
  - Lança erro se `${destino}/plataforma.db` já existir.
  - Copia, não move: banco para `empresas/<id>/app.db` e arquivos para `empresas/<id>/arquivos`.
  - Cria a empresa com o nome da config `empresa`, situação ativa e plano interno.
  - Cria cada linha de `usuarios` como conta com o mesmo id, login, nome e hash, mais o vínculo com perfis, unidades e ativo.
  - Indexa os códigos dos cardápios e os hashes de `agentes`.
  - Apaga `sessoes` na cópia.

- [ ] **Step 1: Write the failing test** `migra sem perder nada`, montando um banco antigo pelo `criarApp` atual:
  - configurar com exemplos, publicar um cardápio, criar um agente, subir um arquivo;
  - roda `migrar`;
  - pelo roteador: entra com o mesmo login e senha; `/api/estado` tem os mesmos pratos e revisões; o link público responde; o token do agente busca trabalhos; o arquivo abre;
  - o banco de origem continua intacto.
- [ ] **Step 2:** Run `node --test server/plataforma/migrar.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `migrar.ts`, the two scripts and `main.ts`.
  - `main.ts` usa `criarPlataforma({ pasta: DADOS, ia: {} })`.
  - Se existir `${DADOS}/app.db` e não existir `${DADOS}/plataforma.db`, para com a mensagem "Rode npm run migrar antes de iniciar: este servidor ainda está no formato de uma empresa só."
- [ ] **Step 4:** Run the test and `npm test`. Expected: PASS.

### Task 5: Telas do cliente

**Files:**
- Modify: `src/api.ts`, `src/App.tsx`, `src/telas/Inicio.tsx` (TelaMais), `src/telas/Ajustes.tsx`, `src/estilo.css`

**Interfaces:**
- Consumes: rotas da Task 3.
- Comportamento:
  - `api()` manda `x-empresa` com a empresa atual, guardada num valor de módulo definido em `carregar()`. Um 409 com o texto da aba antiga mostra o aviso com o botão "Recarregar".
  - `App` lê `{usuario, empresas, empresaAtual}` e não tem mais a fase `configurar`.
  - `Entrar`:
    - campo "E-mail ou usuário";
    - link "Criar conta do meu restaurante", que abre `CriarConta` (os campos do antigo `Configurar` e mais nada) e chama `/api/cadastro`.
  - Com mais de uma empresa:
    - o cabeçalho mostra o nome do restaurante como botão de troca;
    - a tela Mais lista os restaurantes, com o atual marcado;
    - trocar chama `/api/trocar-empresa` e recarrega o estado.
  - Mais ganha "Minha conta" (nome e senha, pedindo a senha atual).
  - Ajustes, Usuários:
    - o campo de login explica "E-mail, ou nome@{apelido} para quem não tem e-mail";
    - ao incluir uma conta que já existe, mostra "Essa pessoa já tem conta no SomaPrato e passa a ver este restaurante."
  - Com a empresa suspensa, uma faixa avisa que o restaurante está só para consulta, com o texto do 402.

- [ ] **Step 1:** `npx tsc --noEmit` e `npm run build`. Expected: sem erros.
- [ ] **Step 2: Conferir no navegador** com o servidor de teste visual (IA falsa), a 1366 px e 390 px:
  - criar conta;
  - incluir uma RT de outra empresa;
  - trocar de restaurante pelo cabeçalho e pela tela Mais;
  - aba antiga recusada;
  - empresa suspensa mostrando a faixa;
  - salvar uma captura de cada.

### Task 6: Documentação

**Files:**
- Modify: `README.md`, `.env.example` (variável `DADOS`)

- [ ] **Step 1:** Escrever no README:
  - como migrar (`npm run migrar`, com uma parada curta e todos entrando de novo);
  - como criar restaurante;
  - como mudar plano e situação (`npm run plataforma`);
  - os limites do plano de teste.
  - Sem negrito no meio das frases.
- [ ] **Step 2:** `npm test`, `npx tsc --noEmit` e `npm run build`. Expected: tudo PASS.
