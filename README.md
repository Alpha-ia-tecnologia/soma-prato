# SomaPrato: tabela nutricional e precificação

App web para uma empresa de alimentação montar a tabela nutricional dos pratos pela norma da ANVISA, aprovar com a nutricionista responsável técnica (RT), calcular o preço pelo CMV e imprimir a etiqueta.

Entregas prontas:
- 1ª entrega: do prato à etiqueta.
- 2ª entrega: entrada por foto, documento, planilha, áudio e conversa com IA, e impressão direta com fila e estado da impressora.
- 3ª entrega: cardápios (impresso, TV, Instagram e delivery, com link público e QR code) e relatórios em planilha e PDF.

A interface segue a identidade SomaPrato: verde-escuro nos títulos e botões, verde-água nos gráficos, laranja só no que pede atenção e creme nos fundos de papel; Manrope nos títulos e Inter no texto.

## Como rodar

Precisa do Node 24 ou mais novo e de um Postgres. Para desenvolver, `npm run pg:teste` sobe um Postgres local num contêiner Docker (porta 55432, dados em memória). Depois ponha no `.env` a linha `BANCO_URL=postgres://postgres:teste@127.0.0.1:55432/postgres`.

```bash
npm install
npm run build     # gera a interface em dist/
npm start         # abre em http://localhost:3000
```

Para desenvolver, use `npm run dev`: o servidor reinicia sozinho e a interface abre em http://localhost:5173.

No primeiro acesso, use "Ver demonstração" (`/#recursos`) para testar o rendimento de uma receita, simular o preço e conferir uma prévia do cardápio sem cadastro. Os dados são ilustrativos e as mudanças ficam só na página.

Use "Criar conta" (`/#/cadastro`) para cadastrar o restaurante e a conta de administração. Marque "Começar com os 3 pratos de exemplo" para ver o fluxo completo. Quem já tem conta pode usar "Entrar" (`/#/entrar`). Com a sessão aberta, o app vai direto ao painel.

Cada restaurante tem um schema próprio no Postgres, e os arquivos enviados ficam na pasta `ARQUIVOS`. Sem `BANCO_URL`, ou com o banco fora do ar, o app avisa e não sobe. O endereço `/api/saude` responde `{"ok":true}`, ou 503 se o banco cair.

Outros comandos:
- `npm test` roda os testes (norma, cálculo, etiqueta, leitura de medidas e planilhas, rotas da IA com um leitor falso, fila de impressão e o banco). Precisa do Postgres de `npm run pg:teste`.
- `npm run typecheck` confere os tipos.
- `npm run taco:importar` refaz `server/dados/taco.json` a partir de `dados-origem/taco.xlsx`.
- `npm run pg:teste` sobe o Postgres local de teste.
- `npm run pg:criar` cria o banco indicado em `BANCO_URL`.
- `npm run migrar -- <app.db> <pasta-arquivos>` traz um restaurante do `app.db` antigo (SQLite) para o Postgres.
- `npm run plataforma -- lista` lista os restaurantes. Também aceita `situacao <apelido> <teste|ativa|suspensa>` e `plano <apelido> <plano>`.
- `npm run planilhas:conferir` lista as fichas importadas de planilha antes da correção dos decimais que ainda têm peso ou preço errado (0,125 kg lido como 125 kg). Só lê: não altera nada. Rode no servidor, com a mesma `BANCO_URL` e a mesma pasta `ARQUIVOS`, porque ele compara com as planilhas originais. Sem elas, aponta só o que foge do comum.

Os planos limitam as chamadas de IA por mês. O plano `teste` permite 60 de leitura e conversa (Claude), 60 de transcrição de áudio e 10 ilustrações. O plano `interno` não tem limite. Os valores ficam em `server/plataforma/planos.ts`.

### Chaves de API (`.env`)

O `.env` é carregado quando o app inicia e está no `.gitignore`. O modelo é o `.env.example`.

| Campo | Para quê | Sem ele |
|---|---|---|
| `ANTHROPIC_API_KEY` | ler foto, PDF, Word e rótulo; conversar sobre a receita | esses botões somem; planilhas continuam funcionando |
| `OPENAI_API_KEY` | ditar a receita e falar na conversa (transcrição) e gerar ilustrações de pratos para o cardápio. `TRANSCRICAO_API_KEY`, se preenchida, vale no lugar dela só na transcrição | os botões de voz e de ilustração somem |
| `ILUSTRACAO_MODELO` | modelo de imagem da OpenAI (padrão `gpt-image-1-mini`) | vale o padrão |
| `BANCO_URL` | endereço do Postgres | o app não sobe |
| `PORTA`, `HOST`, `ARQUIVOS` | porta, endereço e pasta dos arquivos enviados | valem os padrões |

Depois de mudar o `.env`, reinicie o app.

### Agente de impressão

As etiquetas saem pela impressora através de um agente, um programa pequeno que roda no computador ligado às impressoras:

1. Em Ajustes > Impressoras, clique em Criar agente. O app mostra o endereço e o código do agente. O código aparece uma vez só.
2. No computador das impressoras, copie a pasta do app, rode `npm install` e crie um `.env` com `AGENTE_SERVIDOR` e `AGENTE_TOKEN`.
3. Rode `npm run agente` e deixe a janela aberta. Se o servidor e as impressoras estiverem no mesmo computador, rode o agente nele mesmo.
4. Volte aos Ajustes e clique em Procurar impressoras. O agente procura Zebras na rede (porta 9100) e as filas de impressão do computador. Cadastre a impressora, confira o tamanho do rolo e mande a etiqueta de teste.

O agente busca o servidor, e não o contrário, então não é preciso abrir portas no roteador.

## Hospedar no Easypanel

O app roda num contêiner feito pelo `Dockerfile` da raiz. O Postgres fica fora dele.

1. No Easypanel, crie um serviço do tipo App a partir do repositório e escolha o build por Dockerfile.
2. Em Ambiente, preencha as variáveis no painel, nunca no código:
   - `BANCO_URL`, o endereço do Postgres. Use exatamente este nome, sem hífen. Alguns painéis e shells recusam nomes com hífen, como o `URL-DB` que pode existir num `.env` antigo. O `npm run pg:criar` ainda aceita o nome antigo, mas o servidor só lê `BANCO_URL`.
   - `ARQUIVOS`, se quiser outra pasta. O padrão do contêiner é `/app/dados/arquivos`. Se mudar, a pasta precisa ficar dentro de `/app/dados` (o volume), senão as fotos somem a cada nova implantação.
   - `ANTHROPIC_API_KEY` e `OPENAI_API_KEY`, para os recursos de IA, de voz e de ilustração. Sem elas, esses botões somem.
3. Em Montagens, crie um volume em `/app/dados`. Sem ele, as fotos, PDFs e áudios somem a cada novo deploy. O app roda como o usuário `node` (uid 1000). Se o log de inicialização mostrar "Não consigo gravar em /app/dados/arquivos", corrija o dono da pasta pelo terminal do serviço, como root, com `chown -R 1000:1000 /app/dados`, ou pelo recurso equivalente do painel.
4. Em Domínios, aponte o domínio para a porta 3000 do serviço e deixe o https ligado.
5. Faça o deploy e confira `https://<domínio>/api/saude`. A resposta deve ser `{"ok":true}`.

Cuidados com a rede e a sessão:
- Não publique a porta do app direto no host. Use só o domínio do Easypanel. O limite de tentativas de login usa o último valor de `x-forwarded-for`, que só é confiável quando o proxy do Easypanel é o único caminho até o app.
- O cookie de sessão fica `Secure` sozinho quando o acesso é por https (o proxy manda `x-forwarded-proto`). Não há nada a configurar.
- Se o Postgres estiver no mesmo Easypanel, use o endereço interno dele em `BANCO_URL` e deixe a porta pública do banco fechada.
- O contêiner roda com o usuário `node`, não como root. O `HEALTHCHECK` consulta `/api/saude`.

Para testar a imagem em casa, com o Postgres de teste ligado:

```bash
docker build -t somaprato:teste .
docker run --rm -d --name somaprato-app-teste --network host -e BANCO_URL=postgres://postgres:teste@127.0.0.1:55432/postgres -e PORTA=3124 somaprato:teste
curl localhost:3124/api/saude
docker stop somaprato-app-teste
```

### Demonstração no servidor

Para semear a demonstração no banco do Easypanel, abra o terminal do serviço e rode:

```bash
node scripts/demo.ts --confirmo-remoto
```

Rode `node scripts/demo.ts` diretamente: o `npm run demo` repassa as opções ao servidor, e não ao script. A opção `--confirmo-remoto` é necessária porque o script recusa, por segurança, qualquer banco que não seja local. O script apaga e recria só o restaurante de apelido `demo`; nenhum outro restaurante é tocado. Os logins estão na seção Apresentação.

### Backup e restauração

Há dois pedaços de dados, e os dois entram no backup:
- O banco, com `pg_dump`: `pg_dump --format=custom --file=somaprato.dump "$BANCO_URL"`. Ele guarda todos os restaurantes, porque cada um é um schema do mesmo banco.
- O volume `/app/dados`, que guarda os arquivos enviados. Copie-o pelo recurso de backup do Easypanel ou com `tar`.

Faça os dois no mesmo horário, para o banco e os arquivos combinarem. Teste a restauração de tempos em tempos, num banco vazio e separado: `createdb teste_restauracao`, depois `pg_restore --dbname=teste_restauracao somaprato.dump`. Aponte um app de teste para ele com a pasta de arquivos restaurada e confira se um restaurante abre com as fotos. Nunca teste a restauração em cima do banco de produção.

## Apresentação

Para mostrar o app já cheio de dados, use o Postgres local (`npm run pg:teste`, com `BANCO_URL` no `.env` apontando para ele) e rode:

```bash
npm run demo      # gera a interface, refaz a base de demonstração e abre em http://localhost:3000
```

O comando apaga e recria o restaurante de apelido `demo` a cada vez, então cada apresentação começa igual. Os outros restaurantes do banco e os dados reais em `dados/` não são tocados. Os arquivos da demonstração ficam em `dados-demo/arquivos`. Para só refazer a base, sem abrir o app, use `npm run demo:dados`. O `.env` continua valendo: com a chave da Anthropic, a leitura por foto e o cardápio com IA funcionam ao vivo.

A base é do Bistrô Sabor da Terra, um restaurante fictício com três unidades (Cozinha central, Loja Centro e Loja Shopping), 13 pratos, cardápios publicados e seis semanas de etiquetas impressas. Todos os nomes, preços e fornecedores são inventados. As fotos dos pratos, em `scripts/demo-fotos/`, foram geradas por IA só para a demonstração; o cardápio Doces da casa usa o modelo de cartões com foto.

| Login | Senha | Quem é |
|---|---|---|
| `ana@demo` | `somaprato` | Ana Ribeiro, nutricionista RT e administração |
| `carlos@demo` | `somaprato` | Carlos Mendes, gestão (preços) |
| `joana@demo` | `somaprato` | Joana Silva, operação na Loja Centro |
| `rafael@demo` | `somaprato` | Rafael Costa, operação na Cozinha central e na Loja Shopping |

Roteiro sugerido de 10 minutos:

1. Início, como `ana@demo` (1 min). 13 fichas: 12 aprovadas e a lasanha esperando o RT. O aviso mostra que o escondidinho de carne seca passou da meta de CMV, porque a carne seca subiu na última nota.
2. Fichas, Brownie de chocolate meio amargo (2 min). Passe pelos quatro passos: ingredientes da TACO com fator de correção e de cocção, tabela da ANVISA com a lupa de açúcar adicionado e gordura saturada, preço com CMV e a etiqueta em tamanho real.
3. Lasanha à bolonhesa (1 min). No passo Tabela, revise os avisos e aprove. A ficha passa para "Aprovado" na hora.
4. Preço, como `carlos@demo` (1 min). No escondidinho, o custo subiu com a nova nota da carne seca e o CMV passou de 35%. Ajuste o preço praticado, valide, e o aviso some do Início e do relatório de CMV.
5. Etiqueta, como `joana@demo` (1 min). Ela só vê os pratos aprovados, não vê custos e só muda lote, datas e quantidade. Imprima um PDF do strogonoff.
6. Cardápios, de volta como `ana@demo` (2 min). Abra o Almoço executivo (A4, com o frango em destaque) e o Doces da casa (TV). Abra o link público `/cardapio/almocoexecutivo` no celular pelo QR code: nome, preço, porção, kcal e alergênicos vêm da versão aprovada.
7. Relatórios e Histórico (2 min). Etiquetas impressas por período, por unidade e por pessoa, pratos com lupa e preços desatualizados, com download em planilha e PDF. No Histórico, o strogonoff mostra a versão 1 e a versão 2 da tabela, e as etiquetas antigas aparecem como desatualizadas.

Com a chave da Anthropic no `.env`, troque o passo 3 por uma ficha nova lida de uma foto, ou peça um cardápio por texto em Cardápios.

### App no celular (Android)

O arquivo `SomaPrato.apk` abre o sistema dentro de um app, com ícone na tela do celular. É o mesmo sistema do navegador.

A versão 1.1 do app já vem apontada para o servidor na internet (o domínio do Easypanel). Não depende de nenhum computador ligado:
1. Instale o APK. O Android pede para permitir a instalação de fora da loja: aceite para este arquivo.
2. Abra o SomaPrato e toque em "Entrar" na página inicial.
3. Entre com o mesmo login e senha da web.

Quem tinha a versão antiga com um endereço de rede local guardado passa a usar o servidor na internet ao instalar a nova. Como o endereço é https, o microfone funciona e dá para ditar a receita pelo app. Para apontar para outro servidor, use o botão de trocar endereço do app.

Para testar na rede local, troque o endereço no app, rode `npm run demo` no computador, ligue o celular no mesmo Wi-Fi e informe o endereço que o computador mostra ("No celular, no mesmo Wi-Fi: http://...:3000"). Por ser http, gravar áudio não funciona nesse caso. Fotos, fichas, etiquetas e cardápios funcionam. Se não conectar, verifique se o firewall do computador libera a porta 3000.

O código do app está em `app-celular/` (Expo). Para gerar um APK novo: `cd app-celular && npm install && npx eas-cli build -p android --profile preview`.

## Como funciona

- Início. Mostra quantas fichas estão aprovadas, esperando o RT e para completar, e os pratos mexidos por último. No celular, a barra de baixo leva a Início, Fichas, Etiquetas e Mais.
- Fichas. Os pratos ficam em três grupos: prontos para imprimir, esperando aprovação e para completar. Cada prato mostra o próximo passo.
- Quatro passos por prato: Ingredientes, Tabela, Preço e Etiqueta. A etiqueta ao lado se atualiza enquanto você edita.
- O que falta vira pergunta. Por exemplo: valor nutricional sem informar, alergênicos a conferir, rendimento, glúten ou medida caseira. Nada de "não sei" vira zero, e dado faltando bloqueia a aprovação.
- Aprovação do RT. Qualquer mudança que altere o rótulo (no prato ou num ingrediente) exige nova aprovação, e o app mostra o que mudou. Preço não conta.
- Etiqueta. Só a versão aprovada imprime. Ela aparece em tamanho real e também como sai numa impressora de 203 ou 300 dpi, e sai em PDF ou ZPL (Zebra). O app tenta a letra padrão, depois a reduzida e por fim o modelo linear. Se nada couber, avisa a medida mínima em vez de cortar o texto.
- Perfis:

  | Perfil | O que faz |
  |---|---|
  | Administração | tudo, menos aprovar a tabela e ajustar valores à mão: fichas, preços, etiquetas, cardápios, equipe e parâmetros |
  | RT | ficha técnica, ajuste de valores e aprovação |
  | Gestão | só preços |
  | Operação | só imprime; muda lote, datas e quantidade, e não vê custos |

- Entrada pronta (2ª entrega). No passo Ingredientes, a receita pode vir de:
  - Foto ou PDF de ficha técnica, receita escrita à mão ou lista de compras.
  - Word: o texto é extraído no navegador.
  - Planilha Excel ou CSV, sem IA. O app pergunta qual coluna é qual e lembra a resposta para planilhas com o mesmo cabeçalho.
  - Áudio: a receita ditada ou um arquivo gravado no celular.

  A IA só transcreve. Converter medidas caseiras (Anexo VII: colher de sopa 10 ml, xícara 200 ml; a concha entra como estimativa), associar cada item à base e fazer qualquer conta fica com código testado.

  Antes de entrar na receita, cada item aparece para conferência, com:
  - o texto original;
  - as 3 sugestões mais parecidas (ingredientes da casa, preparações e TACO);
  - a leitura incerta destacada.
- Conversa. Pedidos como "troca o leite por 300 ml de desnatado" viram ações, cada uma com Aplicar e Descartar. A IA não mexe em valores nutricionais, preços nem alergênicos. A próxima pergunta pendente aparece no topo, com respostas rápidas.
- Rótulo do fornecedor. Na tela do ingrediente, a foto da tabela nutricional é transcrita, e o app converte os valores da porção para 100 g. O RT vê os números atuais e os do rótulo lado a lado e marca o que usar. Os alergênicos entram como "não conferido".
- Impressão direta.
  - No passo Etiqueta, escolha a impressora. Vem marcada a padrão daquele modelo de etiqueta.
  - O app aplica a escuridão, o método (térmica ou ribbon) e o deslocamento cadastrados.
  - Numa Zebra na rede, o agente lê o estado antes e depois de imprimir. Ele avisa sem etiqueta, tampa aberta, sem ribbon ou pausa, e marca "impresso" só quando a impressora termina.
  - Pela fila do sistema (USB ou outras marcas), o trabalho fica "enviado" e o operador confirma se saiu.
  - Com a impressora desligada ou com problema, o app oferece o PDF.
  - A tela Fila de impressão (em Etiquetas) mostra as impressoras ao vivo e a fila, com pausar, retomar, cancelar e reimprimir. Uma etiqueta de versão antiga não é reimpressa.
- Cardápios (3ª entrega).
  - Entram só pratos com a tabela aprovada pelo RT e o preço de venda validado pelo gestor, no passo Preço. Nome, preço, porção, kcal, alergênicos e selos vêm sempre dessa versão; a IA não escreve nenhum deles.
  - Novo cardápio: escolha o tipo e o formato (A4, A3, TV, Instagram ou delivery) e, se quiser, peça por texto ou voz. A IA propõe seções, textos e 2 ou 3 layouts, mostrados lado a lado como vão sair. Sem a chave, o cardápio é montado com todos os pratos prontos.
  - No editor, a prévia muda na hora. Dá para pedir ajustes em linguagem natural (com Desfazer), mudar textos, seções, ordem, destaques e o que aparece, e baixar PNG ou PDF em 300 ppp.
  - Publicar gera uma versão. O link `/cardapio/<código>` e o QR code abrem sempre a última versão publicada, sem login. Se um preço ou uma tabela mudar depois, o editor lista o que mudou até a próxima publicação.
  - Em Pratos e fotos ficam a descrição e a imagem de cada prato, comuns a todos os cardápios. Promessas de saúde e alegações nutricionais são barradas. Ilustrações geradas por IA saem marcadas como ilustração.
  - Em Identidade visual ficam logo, cores, fontes e estilo. A IA pode sugerir as cores a partir do logo.
- Relatórios (3ª entrega). CMV por prato, pratos com lupa, histórico de preços e etiquetas impressas por período. Cada um baixa em planilha (.xlsx) ou PDF. A ficha de custo e a memória de cálculo também.
- Histórico. Guarda impressões (com reimpressão e o aviso "desatualizada"), aprovações, alterações e leituras da IA: o que foi enviado, o que ela respondeu, quem confirmou e o que foi aplicado (RF-84). Os arquivos originais ficam na pasta `ARQUIVOS` (`dados/arquivos/` por padrão) e o prato mostra de onde veio.
- Cálculo. Usa regras fixas e testadas, em `shared/`, e nunca IA. A mesma conta roda no navegador e no servidor, e o servidor refaz tudo antes de aprovar ou imprimir.

## Norma aplicada

IN 75/2020 (texto compilado) e RDC 429/2020, conferidas nos textos, com as Perguntas e Respostas da ANVISA (2ª ed.):

- Valores diários: Anexo II.
- Arredondamento: Anexo III.
- Valores não significativos: Anexo IV, por 100 g e por porção.
- Porções de referência: Anexo V.
- Lupa: Anexos XV, XVI e XVIII.
- Fatores de energia: Anexo XXII.
- %VD calculado sobre a porção já arredondada (art. 12).
- Embalagem individual de até 2 porções: a porção é a embalagem inteira.

Os parâmetros podem ser ajustados em Ajustes, caso a norma seja revisada.

### Onde o app difere dos requisitos, e por quê

- RF-29 (sódio inteiro). O Anexo III arredonda o sódio como os outros nutrientes: inteiro a partir de 10 mg, com casas decimais abaixo disso. O app segue a norma.
- RF-27 (porção). A porção vem do Anexo V. Uma embalagem de até duas porções de referência declara a embalagem inteira como porção.
- Pontos em aberto do documento:
  - Etiqueta 60 × 60 mm. A tabela completa só cabe na formatação reduzida (letra de 6 pontos), permitida para embalagens pequenas. Com ingredientes e lupa juntos, use 100 × 80 ou 60 × 100.
  - Tabela obrigatória? Pelo Anexo I, item 3, ela é voluntária para alimentos preparados e embalados no próprio estabelecimento. Quando a empresa declara a tabela, ela precisa seguir a norma; é o que o app faz.

## Ressalvas

- A RDC 727/2022 (rotulagem geral) não pôde ser lida na íntegra. As advertências de alergênicos seguem a RDC 26/2015, as de lactose a RDC 136/2017 e as de glúten a Lei 10.674/2003.
- A TACO não traz açúcares nem lactose. Os açúcares totais de 154 alimentos vêm do USDA SR Legacy, por correspondência feita à mão. Esses valores e outras deduções (gordura saturada de vegetais, trans zero sem gordura hidrogenada) aparecem como estimados, e o RT confirma antes de aprovar.
- Os 3 pratos de exemplo têm valores e preços de exemplo. Confira com o rótulo do fornecedor e com suas notas antes de usar.
- A norma pede Arial; a etiqueta usa Arimo, que tem as mesmas larguras de letra. A lupa usa Arimo negrito condensada a 82%, na largura da Arial Narrow.
- Leitura por IA. Usa o Claude Opus 5.5 com saída estruturada e com o *fallback* do servidor ligado: se o modelo recusar um pedido, a API tenta outro modelo automaticamente. A leitura só foi testada com um leitor falso. Confira as primeiras leituras reais com atenção.
- Gravar pelo microfone exige que o app esteja aberto em `https` ou no próprio computador do servidor (`localhost`), por regra dos navegadores. No tablet pela rede local (`http://192.168...`), grave no celular e envie o arquivo de áudio.
- Impressora. O app foi feito para Zebra com ZPL e testado contra uma Zebra simulada, que responde ao `~HS`. Antes de usar a impressora real, mande a etiqueta de teste e ajuste a escuridão e o deslocamento. EPL, PPLA e Bluetooth não são suportados.
- Link público do cardápio. Funciona para quem está fora da cozinha só se o app estiver num servidor acessível pela internet, de preferência em `https`. Na rede local, o QR code só abre dentro dela.
- Exportar o cardápio (PNG e PDF) foi conferido no Chrome. O Safari bloqueia esse tipo de desenho; use Chrome ou Edge.
- Ilustrações e transcrição usam a conta da OpenAI. No último teste, a conta estava sem créditos (erro 429), e o app mostrou o aviso correspondente.
- Espaço em disco. As fotos são reduzidas para no máximo 1600 px antes de enviar. Mesmo assim, de tempos em tempos, confira o tamanho da pasta `ARQUIVOS` (no Easypanel, o volume `/app/dados`).
