# Assistente de nova ficha Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "Nova ficha" abre um assistente em formato de conversa, com perguntas fixas, que gera ficha técnica, precificação e/ou entrada no cardápio.

**Architecture:** A lógica (quais perguntas valem para as opções marcadas e como as respostas viram prato, preços e cardápio) fica num módulo puro em `shared/assistente.ts`, testado com `node:test`. A tela `src/telas/Assistente.tsx` só conduz a conversa e, em "Criar", resolve os ingredientes da TACO e grava pelos caminhos que já existem (`salvarPrato`, `salvarIngrediente`, `PUT /api/cardapios/:id`). A lista de conferência da leitura da IA sai de `Conferencia` para um componente reaproveitável.

**Tech Stack:** React 19, TypeScript nativo do Node 24, Zod 4, `node:test`. Sem mudança no servidor.

**Spec:** `docs/superpowers/specs/2026-12-15-assistente-nova-ficha-design.md`

## Global Constraints

- Nada é gravado antes de "Criar". O id do prato é gerado no início (`crypto.randomUUID()`) e usado como `pratoId` em `POST /api/ia/receita`.
- Opções: `ficha`, `preco`, `cardapio`; pelo menos uma marcada.
- Sem `ficha`: a primeira pergunta escolhe um prato existente (`tipo === 'prato'`, não arquivado).
- Ordem fixa das perguntas: nome, estado, ingredientes, pesoFinal, embalagem, porcao (ficha); um preço por ingrediente sem `precoPorGrama`, extras, cmv (preco); cardapio (cardapio).
- Preparações (`ref.tipo === 'preparo'`) nunca recebem pergunta de preço.
- Permissões: assistente para `rt`; `preco` exige `rt` ou `gestor`; `cardapio` exige `rt`, `gestor` ou `admin`.
- Textos em português, sem negrito no meio das frases e sem o separador "·".
- O cardápio só mostra o prato depois de tabela aprovada e preço validado; o resumo avisa isso quando `cardapio` estiver marcado.

## Review Focus

- Voltar uma pergunta depois de responder ingredientes não perde a lista conferida.
- Ingrediente da TACO escolhido duas vezes na mesma leitura vira um ingrediente só.
- Ficha sem ingredientes conferidos: o assistente não deixa seguir dos ingredientes (pede pelo menos um item).
- Prato existente (sem `ficha`) que já está no cardápio escolhido: não duplica na seção.
- Celular: a tela cabe em 360 px de largura, e o teclado não esconde o campo de resposta.

---

### Task 1: Lógica do assistente

**Files:**
- Create: `shared/assistente.ts`
- Test: `shared/assistente.test.ts`

**Interfaces:**
- Produces:
  - `type Opcao = 'ficha' | 'preco' | 'cardapio'`
  - `type ItemConferido = { ref: { tipo: 'ingrediente' | 'preparo'; id: string }; nome: string; qtd: number | null; unidade: Unidade; estado: 'cru' | 'pronto' | null }`
  - `type PrecoResposta = { ingredienteId: string; valor: number; tamanho: number; unidade: PrecoCompra['unidade']; fornecedor: string }`
  - `type Respostas = { pratoExistente: string | null; nome: string; estado: 'solido' | 'liquido'; itens: ItemConferido[]; pesoFinal: number | null; conteudo: number | null; porcaoRef: string; precos: Record<string, PrecoResposta | 'pular'>; extras: { nome: string; custo: number }[]; cmvAlvo: number | null; praticado: number | null; cardapio: { cardapioId: string | 'novo'; tipoNovo: TipoCardapio; secaoId: string | 'nova'; secaoNova: string } | null }`
  - `type Pergunta = { id: 'prato' | 'nome' | 'estado' | 'ingredientes' | 'pesoFinal' | 'embalagem' | 'porcao' | 'extras' | 'cmv' | 'cardapio' } | { id: 'preco'; ingredienteId: string; nome: string }`
  - `perguntas(opcoes: Opcao[], r: Respostas, ctx: Contexto): Pergunta[]`
  - `montarPrato(id: string, r: Respostas, ctx: Contexto, base: Prato | null): Prato` — com `base` (prato existente) só aplica preço; sem `base` cria com `novoPrato` e os itens.
  - `precosParaGravar(r: Respostas, data: string, novoId: () => string): { ingredienteId: string; preco: PrecoCompra }[]`
  - `colocarNoCardapio(c: Cardapio, pratoId: string, secaoId: string | 'nova', secaoNova: string, novoId: () => string): Cardapio` — não duplica o prato na seção.

- [ ] **Step 1: Testes** em `shared/assistente.test.ts`:
  - `perguntas(['ficha'], ...)` → ids `['nome','estado','ingredientes','pesoFinal','embalagem','porcao']`.
  - `perguntas(['preco'], r com pratoExistente cujo item é ingrediente sem preço e outro item preparo)` → `['prato', {id:'preco', ingredienteId}, 'extras', 'cmv']`, sem pergunta para o preparo.
  - `perguntas(['ficha','preco','cardapio'], r com itens)` termina em `cardapio`, e a pergunta de preço aparece só para ingrediente sem `precoPorGrama`.
  - `montarPrato` sem base: nome, estado, `pesoFinal`, `conteudo`, `porcaoRef`, itens com `qtd`/`unidade`/`estado`, `preco.cmvAlvo`, `preco.praticado`, `preco.extras` (com ids).
  - `montarPrato` com base: mantém os itens da base e só troca `preco`.
  - `precosParaGravar` ignora `'pular'`.
  - `colocarNoCardapio` com seção nova cria a seção; repetido não duplica.
- [ ] **Step 2:** `node --test shared/assistente.test.ts` falha (módulo não existe).
- [ ] **Step 3:** Implementar. Os itens usam `novoItem` de `src/telas/prato/aplicar.ts`? Não: `shared` não importa de `src`. Montar o `Item` direto (`id`, `ref`, `qtd`, `unidade`, `estado`, `fator: null`, `preparo: ''`).
- [ ] **Step 4:** `npm test` passa.

### Task 2: Lista de conferência reaproveitável

**Files:**
- Modify: `src/telas/prato/Entrada.tsx` (extrair de `Conferencia` a lista de rascunhos para `ListaConferencia`, exportada)

**Interfaces:**
- Produces: `ListaConferencia({ rs, muda, excluirPrato }: { rs: Rascunho[]; muda: (chave: string, m: Partial<Rascunho>) => void; excluirPrato: string })` — o `<ul className="lidos">` de hoje, com sugestões, busca, quantidade, unidade, cru/pronto e preço lido.

- [ ] **Step 1:** Mover o JSX e o estado `buscando` para `ListaConferencia`; `Conferencia` passa a usá-lo. Comportamento igual.
- [ ] **Step 2:** `npx tsc --noEmit` e `npm run build` passam; no navegador, ler uma receita por texto continua igual.

### Task 3: Tela do assistente

**Files:**
- Create: `src/telas/Assistente.tsx`
- Modify: `src/App.tsx` (rota `#/nova` → `TelaAssistente`), `src/telas/Inicio.tsx` e `src/telas/Pratos.tsx` ("Nova ficha" vai para `ir('nova')`; "Nova preparação" fica como está), `src/estilo.css` (balões).

**Interfaces:**
- Consumes: Task 1 inteira; `ListaConferencia`, `useGravador` e `rascunhoDe`/`resolver` de `src/telas/prato/*`; `Buscador`; `PORCOES`/`PRATO_PRONTO` de `shared/norma.ts`; `codigoNovo` de `src/telas/Cardapios.tsx`; `novoCardapio`, `TIPOS_CARDAPIO` de `shared/cardapio.ts`; `GET /api/cardapios`.

- [ ] **Step 1:** Tela inicial "O que você quer gerar?" com três opções (desabilitadas com motivo quando falta permissão) e o link "Preencher manualmente" (o `criar` de hoje).
- [ ] **Step 2:** Conversa: lista de balões das perguntas já respondidas (pergunta + resposta resumida, tocar volta para ela), a pergunta atual embaixo com o controle certo: texto, número, botões, lista, ou para ingredientes um campo de texto com ditado e o botão "Ler" (IA) que mostra `ListaConferencia`; sem IA, `Buscador` adicionando itens. "Voltar" volta uma pergunta sem apagar respostas.
- [ ] **Step 3:** Resumo "Confira" com tudo, o aviso do cardápio, "Criar" e "Voltar e corrigir".
- [ ] **Step 4:** "Criar": `resolver` para cada item TACO (um só por `tacoId`), `precosParaGravar` → `salvarIngrediente` com o preço somado, `montarPrato` → `salvarPrato`, cardápio com `colocarNoCardapio` → `PUT /api/cardapios/:id` (rev atual, ou 0 para novo), `confirmarRegistro` da leitura, e `ir('prato', id)`. Erro mostra aviso e não sai da tela.
- [ ] **Step 5:** `npx tsc --noEmit`, `npm test`, `npm run build`.

### Task 4: Conferir rodando e publicar

- [ ] **Step 1:** Servidor local no Postgres de teste com a demo; no navegador em 390×800, percorrer: só ficha (sem IA: busca), ficha+preço+cardápio, só preço de prato existente. Conferir no banco/tela que o prato, os preços e o cardápio ficaram certos.
- [ ] **Step 2:** Commit e push.
