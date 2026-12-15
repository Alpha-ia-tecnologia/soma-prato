# Assistente de nova ficha (perguntas fixas)

Data: 2026-12-15. Desenho aprovado na conversa: o usuário escolheu "perguntas fixas" e aceitou o fluxo proposto.

## Por que

Hoje "Nova ficha" abre um prato vazio com quatro passos (Ingredientes, Tabela, Preço, Etiqueta) e a pessoa precisa saber onde clicar. A ideia é o app conduzir, como numa conversa: faz as perguntas necessárias, uma por vez, e no fim junta tudo e gera o que foi pedido. Quem usa é o RT ou o dono do restaurante, muitas vezes no celular.

## O que a pessoa vê

1. **"O que você quer gerar?"** Três opções marcáveis, pelo menos uma: Ficha técnica, Precificação, Cardápio.
2. **Perguntas, uma por vez, em formato de conversa** (balão do app, resposta da pessoa embaixo). Cada pergunta tem a resposta por texto e, quando a transcrição está ligada, por voz. Respostas de escolha (sólido ou líquido, sim ou não, lista) usam botões. Dá para voltar uma pergunta.
3. **"Confira"**: um resumo de tudo o que foi respondido, com "Criar" e "Voltar e corrigir". Nada é gravado antes de "Criar".
4. Depois de criar, o app abre a ficha criada e avisa o que ainda falta (por exemplo, perguntas de glúten ou nutrientes de ingrediente), que continuam nos passos de hoje.

"Nova ficha" (Início e Fichas técnicas) passa a abrir o assistente. O assistente tem o link "Preencher manualmente", que faz o que o botão faz hoje.

## Perguntas por opção

As perguntas vêm só das opções marcadas. A ordem é fixa.

**Sem "Ficha técnica" marcada:** a primeira pergunta é "Qual prato?", com a lista das fichas existentes (só pratos, não preparações). Precificação e cardápio trabalham sobre ela.

**Ficha técnica:**
1. Nome do prato (texto).
2. Sólido/pastoso ou líquido (botões).
3. Ingredientes e quantidades (texto livre ou voz, tudo de uma vez: "2 kg de frango, 500 g de cebola..."). Com a IA ligada, o app lê com a leitura de receita que já existe e mostra a lista para conferir, com as mesmas sugestões de ingrediente (cadastrado, preparação própria, TACO) da tela "Confira antes de colocar na receita". Sem IA, a pessoa adiciona cada item pela busca de ingredientes de hoje.
4. Peso da receita pronta, em g ou ml (número, ou "Não pesei").
5. Embalagem: "A receita inteira vai numa embalagem" ou o peso líquido de cada embalagem.
6. Tipo de alimento para a porção (lista do Anexo V da IN 75; padrão "Pratos preparados").

**Precificação:**
7. Para cada ingrediente da ficha sem preço de compra: "Quanto você paga por <ingrediente>?" (valor, tamanho, unidade e fornecedor opcional). Cada um pode ser pulado.
8. Outros custos por embalagem (embalagem, etiqueta, gás...), com nome e valor; pode ser nenhum.
9. Meta de CMV (padrão: o CMV da empresa) e o preço que já pratica (opcional).

**Cardápio:**
10. Em qual cardápio entra (lista dos cardápios existentes) e em qual seção (uma existente ou uma nova, pelo título).

## Regras

- Nada é gravado antes de "Criar". O id do prato novo é gerado no início, para a leitura da IA poder registrar o alvo, mas o prato só é salvo em "Criar".
- Em "Criar", na ordem: ingredientes da TACO escolhidos viram ingredientes da casa; os preços respondidos entram no histórico de preços de cada ingrediente; o prato é salvo; o cardápio é salvo com o prato na seção escolhida.
- O cardápio continua mostrando o prato só depois da tabela aprovada pelo RT e do preço validado pelo gestor. O resumo avisa isso quando "Cardápio" foi marcado.
- Permissões: o assistente aparece para quem já pode criar ficha (RT). Precificação e cardápio seguem as permissões de hoje (rt/gestor; rt/gestor/admin); se a pessoa não tem, a opção aparece desabilitada com o motivo.
- A IA só é usada para ler a resposta de ingredientes (e transcrever a voz). As outras respostas são lidas pelo próprio app. Um uso de IA conta no limite do plano como hoje.
- Sem cardápio cadastrado, a opção "Cardápio" oferece criar um novo pelo tipo (Almoço executivo, Marmitas fit, Semanal, Outro) em formato A4.
- Funciona no celular (WebView do app) e no computador.

## Abordagens consideradas

- **Perguntas fixas, IA só para ler ingredientes (escolhida):** previsível, poucas chamadas de IA, não pula item obrigatório.
- Conversa livre com a IA: mais natural, mas uma chamada por mensagem e risco de pular pontos obrigatórios. Recusada pelo usuário.

## Fora do escopo

- Gerar o layout do cardápio com IA (continua na tela de cardápios).
- Aprovar a tabela ou validar o preço pelo assistente (continuam com RT e gestor).
- Perguntas de nutrientes de ingredientes sem composição e de glúten: continuam nos passos de hoje, e o app aponta para elas depois de criar.

## O que fica com quem constrói

O visual dos balões, a lógica de "voltar", e reaproveitar ou extrair componentes de `Entrada.tsx` (leitura e conferência) e `Buscador.tsx`.
