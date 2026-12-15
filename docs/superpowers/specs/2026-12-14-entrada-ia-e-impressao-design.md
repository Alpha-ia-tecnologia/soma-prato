# 2ª entrega: entrada por IA e impressão direta

Continua [o desenho da 1ª entrega](2026-12-14-prato-a-etiqueta-design.md). Cobre os RF-10 a RF-20 e RF-56 a RF-64, com os RF-82 a RF-85 como regra geral.

## Decisões do usuário
- **Impressora:** ainda não foi comprada. O app foi feito para Zebra na rede (ZPL na porta 9100, com estado lido pelo `~HS`). Como segunda opção, aceita a fila do sistema operacional: `lp -o raw` no Linux e no macOS, compartilhamento `copy /b` no Windows. Essa opção serve para USB e para outras marcas que entendem ZPL, mas aí o estado fica só em "enviado".
- **Áudio:** serviço de transcrição com chave (`TRANSCRICAO_API_KEY`, API de transcrição da OpenAI). Aceita gravação e arquivo enviado.

## Abordagens consideradas
- **Impressão pelo navegador (WebUSB ou impressão do sistema):** não lê o estado e não funciona no tablet. Descartada.
- **Agente local que busca trabalhos no servidor (escolhida):** funciona com o servidor na nuvem ou na cozinha, não exige abrir portas, e o servidor guarda a fila.
- **IA para tudo, inclusive conversões e associação de ingredientes:** viola os RF-83 e RF-85. Descartada.
- **IA só para ler (escolhida):** a IA transcreve o que vê ou ouve. Conversões, associação de ingredientes e cálculo ficam em código testado.

## Como funciona

### Entrada
- **Foto, imagem e PDF:** vão para o Claude Opus 5.5 com saída estruturada (Zod).
- **Word:** o navegador extrai o texto.
- **Excel e CSV:** são lidos no navegador, sem IA. O mapeamento de colunas é sugerido pelos nomes do cabeçalho e lembrado pela assinatura do cabeçalho (config `mapeamentos`).
- **Áudio:** é transcrito no servidor e o texto segue o caminho da receita.
- **O que a IA devolve para uma receita:** itens como estão escritos (nome, quantidade, unidade falada ou escrita, cru ou pronto quando dito, preço quando houver), um `nomeBusca` no estilo da TACO e a confiança de cada item.
- **O que o código faz depois:**
  - Converte medidas caseiras em ml pela tabela do Anexo VII. A concha não está no anexo: entra como estimativa, a ser conferida.
  - Associa cada item à base com busca aproximada sobre os ingredientes próprios, as preparações e a TACO, e mostra as 3 melhores sugestões (RF-16).
- **Rótulo de fornecedor:** a IA transcreve a tabela como está impressa (porção e valores por porção ou por 100 g), os alergênicos e o glúten. O código converte os valores para 100 g.
- **Conferência (RF-19):** antes de entrar na ficha, cada item mostra o texto de origem, a confiança (abaixo de 0,7 fica destacado), as sugestões como botões e os campos editáveis. Nada entra sem "Colocar na receita" ou "Usar estes valores".
- **Conversa (RF-13 a RF-15, RF-18):**
  - O painel mostra a próxima pergunta pendente da análise (a mesma das 1ª entrega), com botões e valores rápidos, por exemplo 50, 100, 150 e 200 g.
  - O texto livre ou a voz vão para a IA, que devolve ações: adicionar itens, alterar a quantidade, unidade ou estado de um item, retirar um item, definir rendimento ou embalagem, responder o glúten.
  - Cada ação aparece com [Aplicar] e [Descartar]. A IA nunca mexe em valores nutricionais nem em preços (RF-85).
- **Registro (RF-20, RF-84):**
  - Os arquivos ficam em `dados/arquivos/`. As imagens são reduzidas no navegador para no máximo 1600 px, porque o disco é limitado.
  - A tabela `ia_registros` guarda o tipo, o pedido (sem o arquivo), a resposta, quem pediu e quem confirmou.
  - O prato guarda `origens` (arquivo e registro), e a versão aprovada leva essa lista.

### Impressão
- **Agente:** `npm run agente` roda no computador da cozinha com um token criado em Ajustes. Faz long-poll em `/api/agente/trabalhos` e manda o estado das impressoras a cada 15 s.
- **Busca de impressoras (RF-56):** o agente varre a porta 9100 na rede local e lista as filas do sistema.
- **Cadastro da impressora (RF-57, RF-62):**
  - Nome, unidade, marca e modelo.
  - Conexão: rede (IP:porta) ou fila do sistema (nome).
  - dpi, método (térmica direta ou ribbon), tamanho da etiqueta, espaço entre etiquetas.
  - Escuridão (0 a 30) e deslocamento X/Y em mm.
  - Modelos de etiqueta para os quais ela é a padrão.
- **Trabalho:**
  - O navegador gera o ZPL (`^GFA`), como na 1ª entrega.
  - O servidor acrescenta `~SD` (escuridão), `^MT` (método) e `^LH` (deslocamento), e grava na tabela `trabalhos`.
  - Estados: na fila, pausado, enviando, enviado, impresso, falhou e cancelado.
- **Na rede, antes de enviar:** o agente lê o `~HS` e, havendo sem etiqueta, tampa aberta, sem ribbon (só no modo ribbon) ou pausa, devolve "falhou" com o motivo.
- **Na rede, depois de enviar:** consulta o `~HS` até a fila da impressora esvaziar e marca como impresso. Se aparecer erro, marca falhou (RF-61).
- **Na fila do sistema:** fica "enviado" e o operador confirma se saiu certo.
- **Tela Impressão (RF-60):** impressoras com o estado ao vivo e a fila, com pausar, retomar, cancelar e reimprimir.
- **Teste e ajuste (RF-59):** etiqueta de teste em ZPL com moldura e marcas e, na Zebra, calibração do sensor (`~JC`).
- **Passo Etiqueta:** permite escolher a impressora (a padrão do modelo ou da unidade) ou baixar PDF/ZPL. Com a impressora desconectada (agente sem contato há mais de 60 s) ou com erro, o app sugere o PDF (RF-64).

## Fora desta entrega
- Bluetooth.
- EPL, PPLA e PPLB nativos: impressoras dessas linguagens usam a fila do sistema com driver.
- QR code para a memória de cálculo: exige um link público, que o app ainda não tem.
- Base TBCA.
