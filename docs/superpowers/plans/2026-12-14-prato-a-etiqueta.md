# Do prato à etiqueta: plano

**Goal:** app web para uma empresa que vai da ficha técnica à etiqueta aprovada, com preço.
**Architecture:** regras puras em `shared/`, usadas pelo navegador (ao vivo) e pelo servidor (autoridade). Servidor Hono com `node:sqlite`. Interface React. Um motor de layout gera desenho em mm, convertido em SVG, PDF e ZPL.
**Tech Stack:** Node 24 (TypeScript nativo), Hono, Zod, React 19, Vite, `node:test`.
**Spec:** `docs/superpowers/specs/2026-12-14-prato-a-etiqueta-design.md`
**Execução:** nesta sessão, sem commits (a pasta não é um repositório git).

## Restrições
- Valor ausente é `null`, nunca 0. IA não entra nesta entrega.
- Textos em português simples. `node_modules` abaixo de 250 MB.

## Foco de revisão
1. Vírgula decimal ("1,5") e campo vazio: aceitar a vírgula; vazio é "falta", não zero.
2. Preparo que usa a si mesmo: recusar, sem travar.
3. Ingrediente alterado depois da aprovação: bloquear a impressão dos pratos que o usam.
4. Duas pessoas editando o mesmo prato: avisar, não sobrescrever.
5. Etiqueta pequena demais: dizer o tamanho necessário, nunca cortar texto.

## Tarefas
- [ ] 1. `shared/norma.ts`, `shared/arredondar.ts`: VDR, limites, Anexo V; arredondamento, zero, %VD, porções.
- [ ] 2. `scripts/importar-taco.ts`: `server/dados/taco.json` com fibra, sódio, saturadas e trans.
- [ ] 3. `shared/calculo.ts`, `advertencias.ts`, `preco.ts`, `analise.ts`: ficha, sub-receitas, pendências, avisos, assinatura.
- [ ] 4. `shared/rotulo/`: métricas, layout, SVG, PDF, ZPL.
- [ ] 5. `server/`: banco, sessões, perfis, versões, impressões, exemplos.
- [ ] 6. `src/`: entrar, pratos, quatro passos, ingredientes, histórico, ajustes.
- [ ] 7. Verificação no navegador (celular e computador), PDF aberto e medido, README.
