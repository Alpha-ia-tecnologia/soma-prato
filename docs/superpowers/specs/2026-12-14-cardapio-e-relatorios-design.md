# 3ª entrega: preço validado, cardápio com IA, relatórios e exportações

Requisitos: RF-46, RF-47, RF-68, RF-69, RF-72 a RF-81 (e RF-82 a RF-85 na parte de IA).
Decisões do usuário: ilustrações por IA pela OpenAI quando não houver foto; o cardápio é publicado num endereço público só de leitura, com QR code.

## Princípio

A IA propõe textos, seções e uma **especificação de layout** (modelo, colunas, cores, tamanho do logo, destaques).
Quem desenha o cardápio é o código do app. Nome, preço, porção, kcal, proteínas, alergênicos e selos vêm de dados aprovados:
- a última **versão aprovada** da tabela (`versoes.snapshot`);
- o **preço validado** pelo gestor.

A IA nunca recebe um campo em que possa escrever um preço ou um valor nutricional (RF-83, RF-85).

## Preço validado (RF-72) e alerta de CMV (RF-46)

- Tabela `precos_validados (prato_id, preco, custo, cmv, validado_por, validado_em)`.
- A validação é feita pelo perfil gestor, em Preço > "Validar preço de venda". O preço de venda é o praticado ou, se não houver, o sugerido.
- A validação **vale enquanto o preço de venda não mudar**. Se mudar, o prato mostra "Preço mudou depois da validação" e o cardápio continua usando o último preço validado, com aviso.
- O custo é recalculado ao vivo, como já era. A lista de pratos mostra uma faixa "N pratos com CMV acima da meta". O relatório traz a lista.

Um prato entra no cardápio quando tem as duas coisas: uma versão aprovada e um preço validado.

## Identidade visual (RF-73)

- Configuração `identidade`:
  - logo (arquivo PNG ou SVG);
  - 4 cores em hexadecimal: fundo, texto, destaque, apoio;
  - fonte dos títulos e fonte do texto, de um conjunto embutido: Fraunces (serifa), Archivo, Arimo, Caveat (manuscrita);
  - estilo: clássico, moderno, rústico ou minimalista.
- A IA (Claude) olha o logo e sugere paleta e estilo. Quem cadastra aceita ou muda. Um SVG é convertido em PNG no navegador só para essa leitura.
- O SVG é servido com `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'`, para que nenhum script dentro dele rode.

## Cardápio (RF-74 a RF-80)

- Documento `cardapio` (tabela `docs`, com revisão), com estes campos:
  - nome, tipo, formato (`a4`, `a3`, `tv`, `instagram`, `delivery`) e pedido;
  - título, subtítulo, rodapé;
  - o que mostrar: preço, porção, kcal, proteínas, alergênicos, selos, descrição, imagem;
  - seções com itens (`pratoId` e destaque);
  - o layout escolhido e as 2 ou 3 opções geradas;
  - um código público.
- Descrição e imagem são **do prato**, não do cardápio, para servirem a todos os cardápios. Ficam na tabela `vitrine (prato_id, descricao, descricao_ia, imagem_id, imagem_ia, ...)`.
- **Pedido** (RF-74): botões de tipo (Almoço executivo, Marmitas fit, Semanal, Outro) e de formato (A4 impresso, A3, Tela de TV, Instagram, Delivery), mais um pedido livre por texto ou voz.
  - A IA devolve título, seções com os pratos elegíveis, descrições que faltam e 2 ou 3 layouts.
  - O app só aceita `pratoId` elegíveis.
- **Descrições** (RF-75): a IA recebe ingredientes, alergênicos, lupas e a tabela, e é instruída a não fazer alegações.
  - O servidor também barra por regra os termos de saúde e de alegação nutricional: saudável, light, fit, rico em, fonte de, zero, sem açúcar, emagrece, detox, imunidade, etc.
  - A descrição barrada é descartada e vira aviso.
- **Ajuste em linguagem natural** (RF-77): "aumente o logo", "destaque os pratos fit". A IA devolve um novo layout e, se for o caso, destaques e ordem, com uma resposta curta.
- **Edição** (RF-78): textos, ordem (subir e descer), seções e itens. Preço e nutrição aparecem só como leitura, com o link "mudar na ficha".
- **Avisos** (RF-79): a última versão publicada é comparada com o cardápio montado agora (preço, porção, kcal, proteínas, alergênicos, selos). Se houver diferença, a tela mostra "N pratos mudaram desde a publicação" e oferece publicar a nova versão.
- **Publicação** (RF-80): tabela `cardapio_versoes (id, cardapio_id, numero, snapshot, publicado_por, publicado_em)`.
  - O snapshot já vem resolvido.
  - `/cardapio/<código>` mostra a última versão publicada, sem login. As imagens públicas só saem se estiverem nesse snapshot.
  - O QR code aponta para esse endereço.
- **Exportações**: um único componente React desenha o cardápio em tamanho fixo por formato:
  - A4: 794 × 1123 px CSS;
  - A3: 1123 × 1587;
  - TV: 1920 × 1080;
  - Instagram: 1080 × 1350;
  - Delivery: 1080 de largura, altura livre.
  - O PNG sai do DOM do cardápio: SVG `foreignObject` com o CSS do cardápio, as fontes e as imagens embutidas, desenhado num canvas.
  - O PDF A4 ou A3 é essa imagem em alta resolução numa página do tamanho certo, feita pelo gerador de PDF do app, que ganha suporte a JPEG.
- **Ilustrações** (RF-81):
  - Geradas na API de imagens da OpenAI (`OPENAI_API_KEY`, modelo em `ILUSTRACAO_MODELO`, padrão `gpt-image-1-mini`), em JPEG 1024 px, para ocupar pouco disco.
  - Marcadas como "ilustração" no cardápio.
  - "Trocar por foto" envia uma foto real e tira a marca.

## Relatórios (RF-68) e exportações (RF-47, RF-69)

- Tela **Relatórios** (rt, gestor, admin) com quatro abas:
  - pratos com lupa;
  - CMV acima da meta;
  - preços sem atualização há mais de 30 dias;
  - etiquetas impressas por período, com a rota `/api/relatorios/impressoes?de&ate`.
- Cada aba baixa em .xlsx e PDF.
- **Ficha de custo** (RF-47): .xlsx e PDF no passo Preço.
- **Tabela** (RF-69): ganha PNG (600 dpi). A **memória de cálculo** ganha PDF, além do CSV.
- .xlsx: um gravador próprio com `fflate`, sem dependência nova. PDF: gerador próprio de relatórios em páginas A4, com cabeçalho repetido.

## Testes

- Um leitor de IA falso e um ilustrador falso.
- O servidor é testado assim:
  - sem preço validado, o prato não entra;
  - a validação cai quando o preço muda;
  - uma descrição com alegação é barrada;
  - um `pratoId` inventado pela IA é descartado;
  - a publicação guarda o snapshot;
  - o link público não exige login e não vaza imagem fora do snapshot;
  - os avisos de mudança aparecem.
- O xlsx é relido pelo leitor do próprio app.
- O PDF é conferido pela estrutura.

## Fora do escopo

- Cardápio em várias páginas: um cardápio que não cabe num A4 é reduzido até 70% e, se ainda não couber, o app avisa e sugere A3 ou tirar pratos.
- Editor livre de arrastar e soltar.
