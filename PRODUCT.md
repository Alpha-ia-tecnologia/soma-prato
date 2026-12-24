# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

O app é um site React (Vite) servido pelo próprio servidor. O APK Android (`app-celular/`, Expo) é só uma moldura WebView que abre o mesmo site; não tem telas nativas. A mesma interface precisa funcionar no celular e no computador.

## Users

Usuário principal: o dono do restaurante. Faz quase tudo sozinho: monta a ficha técnica, define o preço e coloca o prato no cardápio. Tem pouco tempo, não é técnico e não tem paciência para formulário longo. Usa o celular e o computador na mesma medida, alternando ao longo do dia.

Outros perfis que o app atende (do requisito funcional):
- Nutricionista responsável técnica (RT): confere e aprova a tabela nutricional; autoriza ajustes nos valores.
- Gestor ou financeiro: consulta custos, valida o preço de venda e as margens.
- Operador de cozinha: escolhe o prato, preenche lote e datas e imprime a etiqueta.
- Administrador (em geral, o dono): monta fichas e preços e cadastra empresa, unidades, usuários, impressoras e parâmetros. Só não aprova a tabela nem ajusta valores à mão: isso é da RT.

Uma conta pode ter vários restaurantes e troca entre eles com o mesmo login.

## Product Purpose

A partir da ficha técnica de cada prato, o SomaPrato gera a tabela nutricional no padrão da ANVISA, o preço sugerido pelo CMV, a etiqueta para impressora térmica e o cardápio com a identidade do restaurante. Nada é impresso sem conferência humana, aprovação da RT e validação do preço.

Sucesso: o dono do restaurante sai do zero a uma ficha com etiqueta dentro da norma e preço calculado sem precisar saber onde clicar, e volta a usar o app no dia seguinte.

## Positioning

Quatro motivos, todos confirmados pelo usuário:
- Etiqueta dentro da norma: tabela nutricional, lupa frontal, advertências e alergênicos pela RDC 429/2020, IN 75/2020, RDC 727/2022 e Lei 10.674/2003, com aprovação da RT.
- Tudo num lugar: ficha, preço, etiqueta e cardápio saem do mesmo cadastro.
- IA que lê a receita: foto, documento, planilha, áudio ou texto viram ficha, sempre com conferência item a item.
- Simples de usar: feito para quem não é técnico; o app pergunta o que falta em vez de mostrar formulário.

## Operating Context

- Cozinha e escritório de restaurante; o celular é usado com pressa, muitas vezes com uma mão.
- Impressoras térmicas de etiquetas (transferência térmica com ribbon e térmica direta), com fila de impressão e estado da impressora.
- Fluxo da ficha: entrada (imagem, documento, áudio, chat ou assistente de perguntas) → conferência → ficha técnica → cálculo (tabela, advertências, lupa, custo, preço) → aprovação da RT → editor e prévia da etiqueta → impressão → histórico.
- Cardápios em quatro formatos: A4/A3 impresso, TV, Instagram e delivery, com link público e QR code. Um prato só entra no cardápio com a tabela aprovada e o preço validado.
- Base TACO para composição de alimentos.

## Capabilities and Constraints

- Telas hoje: Início, Fichas (pratos e preparações próprias), Ingredientes, Cardápios, Etiquetas, Relatórios, Histórico, Ajustes, Fila de impressão, Minha conta, e o assistente de nova ficha (perguntas fixas: ficha técnica, precificação e cardápio).
- No computador o menu de cima mostra oito seções; abaixo de 760 px de largura vira uma barra de baixo com quatro (Início, Fichas, Etiquetas, Mais). O usuário notou que a experiência web e a do APK parecem diferentes, inclusive o menu, e quer reestruturar o frontend.
- Recursos de IA dependem das chaves no servidor (leitura com Claude, transcrição de áudio, ilustrações) e contam no limite mensal do plano.
- O WebView do Android usa a versão do Chrome do aparelho; o código precisa aguentar versões antigas e recentes.
- Fora do escopo: estoque e validades, emissão fiscal, análise laboratorial.
- Terminologia: ficha técnica, preparação própria, RT, CMV, porção, medida caseira, lupa, rendimento, etiqueta, cardápio, seção.

## Brand Commitments

- Nome: SomaPrato.
- Identidade registrada no README: verde-escuro nos títulos e botões, verde-água nos gráficos, laranja só no que pede atenção e creme nos fundos de papel; Manrope nos títulos e Inter no texto.
- Voz: português do Brasil, frases curtas e diretas, verbos no lugar de jargão. Sem negrito no meio das frases e sem o separador "·" (o usuário rejeita essas marcas de texto de IA).

## Evidence on Hand

- Restaurante de demonstração "Bistrô Sabor da Terra" (`scripts/demo.ts`), com pratos, fotos geradas (`scripts/demo-fotos/`), cardápios, aprovações e histórico de impressão. Logins `ana@demo`, `carlos@demo`, `joana@demo`, `rafael@demo`.
- Requisitos funcionais completos em `Requisitos funcionais - App de tabela nutricional e precificação.md`.
- Não há clientes reais, depoimentos, números de uso nem preços de planos publicados. Não inventar.

## Product Principles

1. O app pergunta, a pessoa responde: o que falta aparece como pergunta clara, não como campo vazio num formulário.
2. A norma é inegociável: nada chega à etiqueta ou ao cardápio sem conferência, aprovação da RT e preço validado.
3. Uma experiência só: o que se aprende no computador vale no celular; mesmos nomes, mesma ordem, mesmo menu.
4. Um cadastro alimenta tudo: a ficha é a fonte de tabela, preço, etiqueta e cardápio; nunca se digita a mesma coisa duas vezes.
5. IA ajuda, a pessoa decide: toda leitura da IA passa por conferência antes de virar dado.
