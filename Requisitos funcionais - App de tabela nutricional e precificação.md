# Requisitos funcionais — App de tabela nutricional e precificação com impressão em impressora térmica de etiquetas

## Visão geral

O app gera, a partir da ficha técnica de cada prato, a tabela nutricional no padrão da ANVISA e o preço sugerido. Antes de imprimir, o rótulo pode ser editado e é validado de novo. A impressão sai numa impressora térmica de etiquetas, no tamanho de etiqueta definido pela empresa. Com os preços validados, o app gera também um cardápio com o logo e as cores da empresa. As criações e gerações são feitas com IA, sempre com conferência humana.

As impressoras térmicas de etiquetas imprimem em rolos de etiquetas autoadesivas. O app atende os dois tipos: transferência térmica, com ribbon, cuja etiqueta resiste à água e à refrigeração, e térmica direta, sem ribbon, mais barata e menos durável.

| Perfil | O que faz no app |
| --- | --- |
| Administrador | Cadastra empresa, unidades, usuários, impressoras e parâmetros (CMV alvo, valores de referência) |
| Nutricionista responsável técnico (RT) | Cadastra ingredientes e fichas técnicas, valida e aprova a tabela, autoriza ajustes nos valores |
| Operador de cozinha | Escolhe o prato, edita os campos liberados (lote, datas, quantidade) e imprime |
| Gestor ou financeiro | Consulta custos, preços sugeridos e margens |

**Dentro do escopo:** cadastro de ingredientes, fichas técnicas, cálculo nutricional, advertências, rotulagem frontal, precificação, editor de rótulo, impressão, histórico, entrada por imagem, documento, áudio ou chat e cardápio personalizado.

**Fora do escopo:** controle de estoque e de validades, emissão fiscal e análise laboratorial.

**Base normativa:** RDC 429/2020 e IN 75/2020 (rotulagem nutricional), RDC 727/2022 (rotulagem geral, alergênicos e lactose) e Lei 10.674/2003 (glúten).

**Fluxo do app: nada é impresso sem conferência, aprovação e validação**

```mermaid
flowchart LR
    A["Entrada<br/>imagem, documento,<br/>áudio ou chat"] --> B["Conferência<br/>usuário confirma<br/>cada item extraído"]
    B --> C["Ficha técnica<br/>ingredientes, pesos,<br/>fatores e preços"]
    C --> D["Cálculo<br/>tabela, advertências,<br/>lupa, custo e preço"]
    D --> E["Aprovação do RT<br/>libera a versão<br/>para impressão"]
    E --> F["Editor e prévia<br/>campos liberados,<br/>etiqueta em escala real"]
    F --> G{"Regras ok?"}
    G -- "não: corrigir" --> F
    G -- "sim" --> H["Impressão térmica<br/>comando ou imagem<br/>fila e status"]
    H --> I["Histórico<br/>versão, lote, usuário"]
```

Qualquer entrada passa pela conferência do usuário; só versões aprovadas pelo RT chegam ao editor, e a etiqueta só vai para a impressora depois que as regras são validadas de novo.

## Cadastro de ingredientes

Cada ingrediente guarda sua composição por 100 g (ou 100 mL), seu preço de compra e os fatores que convertem o peso comprado no peso servido.

| ID | Requisito |
| --- | --- |
| RF-01 | Cadastrar ingrediente com nome, categoria, unidade de compra (kg, L ou un.) e densidade em g/mL para líquidos (ex.: melado 1,38; azeite 0,916). |
| RF-02 | Registrar a composição por 100 g ou 100 mL: valor energético, carboidratos totais, açúcares totais, açúcares adicionados, proteínas, gorduras totais, saturadas e trans, fibras e sódio. |
| RF-03 | Buscar a composição na TACO e na TBCA pelo nome e permitir digitar os dados do rótulo do fornecedor, guardando a fonte de cada valor. |
| RF-04 | Marcar valores estimados (ex.: gordura saturada calculada por proporção) e mostrar o aviso na memória de cálculo. |
| RF-05 | Classificar como açúcar adicionado o açúcar, mel, melado, xarope ou similar usado como ingrediente. |
| RF-06 | Registrar fator de correção (perda na limpeza) e fator de cocção (cru para pronto) por ingrediente e preparo (ex.: salmão assado 0,74; arroz integral cozido 2,9). |
| RF-07 | Registrar preço e tamanho da embalagem de compra, calcular o preço por kg, L ou unidade e manter histórico de preços com data e fornecedor. |
| RF-08 | Marcar alergênicos da lista da ANVISA (ex.: leite, ovo, peixe, soja, trigo, amêndoa), presença de glúten e de lactose. |
| RF-09 | Cadastrar preparações próprias (ex.: salada detox, maionese artesanal) como sub-receitas, cuja composição, custo e alergênicos vêm dos seus ingredientes. |

## Formas de entrada das informações

A ficha técnica pode nascer de quatro entradas — imagem, documento, áudio ou chat guiado — e todas terminam na mesma tela de conferência antes de virar dado do prato.

| ID | Requisito |
| --- | --- |
| RF-10 | **Imagem:** aceitar foto ou print de ficha técnica (ex.: tabela de produto, quantidade, unidade e preço bruto), de receita escrita à mão e do rótulo nutricional de um fornecedor; extrair os campos por reconhecimento de texto. |
| RF-11 | **Documento:** importar PDF, Word, Excel e CSV; em planilhas, sugerir o mapeamento das colunas (Produto, Quantidade, Unidade, Preço) e lembrar o mapeamento para os próximos arquivos. |
| RF-12 | **Áudio:** gravar ou enviar áudio em português (ex.: "150 gramas de cochão mole, 100 de arroz integral, 20 ml de melado") e converter em itens com quantidade e unidade, inclusive medidas faladas como "meio quilo" ou "duas colheres de sopa". |
| RF-13 | **Chat guiado:** conduzir o cadastro com uma pergunta por vez; a maioria das respostas é um botão clicável e sempre há a opção de digitar ou falar outra resposta. |
| RF-14 | No chat, oferecer botões para as perguntas de escolha: pesos crus ou prontos \[Cru\] \[Pronto\]; porção \[Embalagem inteira\] \[Porção de referência ANVISA\] \[Outra\]; preparação própria \[Cadastrar receita\] \[Usar composição padrão\]; açúcar do ingrediente \[Adicionado\] \[Natural\]. |
| RF-15 | No chat, oferecer valores rápidos para quantidades (ex.: 50 g, 100 g, 150 g, 200 g) e medidas caseiras (colher, xícara, concha) com conversão para gramas. |
| RF-16 | Associar cada nome extraído a um ingrediente da base (TACO, TBCA ou cadastro próprio) e mostrar as 3 sugestões mais próximas como botões, ex.: "Coxão mole sem gordura, cru (TACO)" \[Este\] \[Ver outros\]. |
| RF-17 | Normalizar unidades (KG, LT, UN, g, mL) e converter litros em gramas pela densidade do ingrediente. |
| RF-18 | Detectar o que falta para fechar a tabela e o custo (peso final, porção, embalagem, alergênicos de preparações próprias, preço) e perguntar só por isso no chat, mesmo quando a entrada foi imagem, documento ou áudio. |
| RF-19 | Mostrar tela de conferência com cada item extraído, o grau de confiança e destaque nos campos duvidosos; nada entra na ficha sem a confirmação do usuário. |
| RF-20 | Permitir combinar entradas no mesmo prato (ex.: começar pela foto da ficha e completar pelo chat) e guardar o arquivo, imagem ou áudio de origem junto à versão da ficha. |

## Fichas técnicas e cálculo nutricional

A tabela sai da soma dos nutrientes de todos os ingredientes da ficha, dividida pelo peso final do prato pronto, com os fatores de energia e os arredondamentos da IN 75/2020.

| ID | Requisito |
| --- | --- |
| RF-21 | Criar ficha técnica com ingredientes e sub-receitas, quantidade, unidade e a indicação de peso cru ou pronto em cada item. |
| RF-22 | Estimar o peso final pelos fatores de cocção e permitir informar o peso real pesado; o peso real prevalece no cálculo. |
| RF-23 | Alertar quando a soma dos ingredientes divergir do peso declarado da porção em mais de 10% (ex.: 376 g de ingredientes para uma porção de 536 g). |
| RF-24 | Calcular carboidratos declarados = carboidratos totais − fibras alimentares. |
| RF-25 | Calcular valor energético = 4 × carboidratos + 4 × proteínas + 9 × gorduras totais + 2 × fibras, em kcal. |
| RF-26 | Calcular os valores por 100 g (total ÷ peso final × 100) e por porção. |
| RF-27 | Definir a porção: em embalagem individual, o conteúdo da embalagem; nos demais casos, sugerir a porção de referência do Anexo V da IN 75 (ex.: sobremesas lácteas, 120 g) e calcular as porções por embalagem ("cerca de 4"). |
| RF-28 | Calcular o %VD pela porção com os valores diários de referência da IN 75; açúcares totais ficam sem %VD. |
| RF-29 | Arredondar: valores ≥ 10 em inteiros; de 1 a 10 com uma casa decimal, sem a casa quando ela for zero; abaixo de 1 com uma casa; energia, sódio e %VD em inteiros. |
| RF-30 | Declarar zero quando o valor for não significativo por 100 g e por porção ao mesmo tempo. |
| RF-31 | Gerar a memória de cálculo com a contribuição de cada ingrediente, as fontes e as premissas, exportável em PDF. |
| RF-32 | Recalcular tabela, advertências e custo a cada mudança de ingrediente, quantidade, composição ou preço, e marcar como desatualizadas as etiquetas já impressas da versão anterior. |

## Advertências e rotulagem frontal

As advertências obrigatórias e a lupa saem dos ingredientes e dos valores por 100 g, sem digitação manual; o usuário só confirma.

| ID | Requisito |
| --- | --- |
| RF-33 | Gerar "ALÉRGICOS: CONTÉM …" com os nomes comuns dos alergênicos e "… DERIVADOS DE …" quando vierem de derivados (ex.: "CONTÉM OVO E DERIVADOS DE LEITE"). |
| RF-34 | Gerar "CONTÉM GLÚTEN" ou "NÃO CONTÉM GLÚTEN" pelos ingredientes e exigir que o RT confirme a ausência de contaminação cruzada antes de usar "NÃO CONTÉM". |
| RF-35 | Gerar "CONTÉM LACTOSE" quando a lactose passar de 100 mg por 100 g, e liberar declarações de ausência de lactose só abaixo desse limite. |
| RF-36 | Avaliar a lupa "ALTO EM" por 100 g: açúcar adicionado ≥ 15 g (sólidos) ou ≥ 7,5 g (líquidos); gordura saturada ≥ 6 g ou ≥ 3 g; sódio ≥ 600 mg ou ≥ 300 mg. |
| RF-37 | Desenhar a lupa no modelo da IN 75 com 1, 2 ou 3 nutrientes e oferecê-la na etiqueta ou em arquivo separado para a embalagem. |
| RF-38 | Bloquear alegações sobre um nutriente que tenha lupa (ex.: "sem açúcar" num prato ALTO EM AÇÚCAR ADICIONADO). |
| RF-39 | Aceitar declarações voluntárias (ex.: "NÃO CONTÉM AMÊNDOAS") registrando quem as incluiu, com aviso para conferência do RT. |

Nos pratos já calculados, só o pudim de leite condensado leva lupa (ALTO EM AÇÚCAR ADICIONADO, 34 g por 100 g); o salmão e o cochão mole ficam abaixo dos três limites.

## Precificação

O custo da porção é a soma de quantidade × preço de cada ingrediente mais a embalagem, e o preço sugerido é esse custo dividido pelo CMV alvo.

| ID | Requisito |
| --- | --- |
| RF-40 | Calcular o custo de cada ingrediente na porção = quantidade a comprar (já com fatores de correção e cocção) × preço por kg, L ou unidade. |
| RF-41 | Incluir itens não alimentícios por porção: embalagem, etiqueta e ribbon, cada um opcional. |
| RF-42 | Mostrar a participação de cada item no custo, em %, do maior para o menor. |
| RF-43 | Calcular o preço sugerido = custo ÷ CMV alvo; o CMV alvo padrão é 35%, editável por empresa e por prato, com a faixa de referência de 30% a 40% visível. |
| RF-44 | Mostrar a margem bruta (preço − custo) e simular o preço com CMV de 30%, 35% e 40%, além do CMV resultante de um preço digitado. |
| RF-45 | Registrar o preço praticado e preços de concorrentes para comparação. |
| RF-46 | Recalcular os custos quando um preço de ingrediente mudar e alertar os pratos cujo CMV passar da meta. |
| RF-47 | Exportar a ficha de custo em planilha (.xlsx) e PDF. |

| Prato | Custo por porção | Preço com CMV 35% |
| --- | --- | --- |
| Salmão com arroz branco e legumes | R$ 22,87 | R$ 65,35 |
| Cochão mole com arroz integral | R$ 9,51 | R$ 27,18 |

## Editor de rótulo e pré-visualização

Nenhuma etiqueta vai para a impressora sem passar por uma pré-visualização em tamanho real, onde os campos liberados podem ser editados e as regras são validadas de novo.

| ID | Requisito |
| --- | --- |
| RF-48 | Mostrar a pré-visualização na escala da etiqueta (ex.: 60 × 60 mm a 203 dpi = 480 × 480 pontos), igual ao que será impresso. |
| RF-49 | Permitir editar antes de imprimir: nome do produto, porção e medida caseira, peso líquido, lista de ingredientes, declarações voluntárias, lote, datas de fabricação e validade e número de cópias. |
| RF-50 | Permitir alterar um valor nutricional só ao perfil RT, com justificativa obrigatória; o valor alterado fica marcado na pré-visualização e no histórico. |
| RF-51 | Revalidar a cada edição: arredondamentos, %VD, presença das advertências obrigatórias e coerência entre energia e macronutrientes (diferença acima de 10% gera alerta). |
| RF-52 | Validar a formatação da ANVISA: Arial ou Helvetica, letras pretas em fundo branco, fonte mínima de 8 pontos (2,8 mm) no formato padrão e 6 pontos (2,2 mm) no reduzido; se a tabela não couber, propor o modelo linear ou uma etiqueta maior. |
| RF-53 | Oferecer modelos de etiqueta (só tabela; tabela e advertências; tabela, lupa e ingredientes) e permitir salvar modelos da empresa. |
| RF-54 | Mostrar o que mudou em relação à última versão impressa antes da confirmação. |
| RF-55 | Exigir a confirmação final "Imprimir N etiquetas" com o resumo de impressora, modelo e quantidade. |

Regras de formatação conforme o guia da [ABRE sobre a rotulagem nutricional](https://www.abre.org.br/wp-content/uploads/2021/11/rotulagem-nutricional-alimentos-embalados.pdf).

## Integração com a impressora térmica de etiquetas

O app imprime direto na impressora térmica de etiquetas da cozinha, enviando a etiqueta na linguagem de comando da impressora ou, quando ela não for suportada, como imagem pelo driver do sistema operacional. Um modelo comum dessa categoria, a [Zebra ZD220](https://www.zebra.com/content/dam/zebra_dam/pt_br/spec-sheets/zd220-spec-sheet-pt-br.pdf), só tem conexão USB, usa as linguagens ZPL e EPL, imprime a 203 dpi até 104 mm de largura e trabalha com transferência térmica ou térmica direta.

| ID | Requisito |
| --- | --- |
| RF-56 | Encontrar as impressoras térmicas ligadas ao computador ou tablet da cozinha por USB, rede ou Bluetooth, conforme o modelo; nas que só têm USB, usar um agente local de impressão instalado no aparelho. |
| RF-57 | Cadastrar a impressora com marca, modelo, conexão, resolução (203 ou 300 dpi), método (ribbon ou térmica direta), tamanho da etiqueta, espaço entre etiquetas e local (ex.: cozinha central). |
| RF-58 | Converter o rótulo aprovado na linguagem da impressora (ex.: ZPL ou EPL) ou em imagem monocromática na resolução dela, com QR code opcional com link para a memória de cálculo. |
| RF-59 | Imprimir etiqueta de teste e ajustar sensor de mídia, posição e escuridão pelo app. |
| RF-60 | Gerenciar a fila: enviar, pausar, cancelar, reimprimir e imprimir lotes de N cópias. |
| RF-61 | Ler o estado da impressora (pronta, sem etiqueta, sem ribbon, tampa aberta, desconectada), avisar o operador e não registrar como impressa a etiqueta que falhou. |
| RF-62 | Cadastrar várias impressoras e definir a padrão por unidade e por modelo de etiqueta. |
| RF-63 | Compartilhar a impressora com outros programas da cozinha pela fila do sistema operacional, sem bloquear a conexão. |
| RF-64 | Gerar o PDF da etiqueta quando a impressora estiver indisponível. |

## Histórico, relatórios e usuários

Cada etiqueta impressa pode ser rastreada até a versão da ficha, os preços usados e quem aprovou.

| ID | Requisito |
| --- | --- |
| RF-65 | Versionar fichas técnicas e tabelas, e liberar a impressão só de versões aprovadas pelo RT. |
| RF-66 | Registrar cada impressão com data e hora, usuário, impressora, prato, versão, lote, validade, quantidade e campos editados. |
| RF-67 | Reimprimir uma etiqueta anterior exatamente como saiu, a partir do histórico. |
| RF-68 | Relatórios: pratos com lupa, pratos acima da meta de CMV, ingredientes com preço sem atualização há mais de 30 dias e etiquetas impressas por período. |
| RF-69 | Exportar a tabela em PNG, PDF e SVG para a arte da embalagem, a memória de cálculo em PDF e os custos em .xlsx. |
| RF-70 | Controlar o acesso por perfil (administrador, RT, operador, financeiro) e por unidade. |
| RF-71 | Funcionar pelo navegador no celular, tablet e computador; a impressão exige o agente local no aparelho ligado à impressora. |

## Cardápio personalizado com IA

Depois que o preço de cada prato é validado, o app gera com IA um cardápio com a identidade da empresa, usando só os pratos, preços e dados nutricionais aprovados.

| ID | Requisito |
| --- | --- |
| RF-72 | Liberar o prato para o cardápio só depois que o gestor validar o preço de venda (situação "preço validado"). |
| RF-73 | Cadastrar a identidade visual da empresa: logo (PNG ou SVG), cores em hexadecimal, fontes e estilo; a IA sugere a paleta a partir do logo enviado. |
| RF-74 | Pedir o cardápio em texto, áudio ou chat com opções clicáveis, ex.: tipo \[Almoço executivo\] \[Marmitas fit\] \[Semanal\] e formato \[A4 impresso\] \[Tela de TV\] \[Instagram\] \[Delivery\]. |
| RF-75 | Escrever com IA uma descrição curta de cada prato a partir dos ingredientes da ficha, sem promessas de saúde e sem alegações nutricionais que o prato não atende. |
| RF-76 | Mostrar, conforme a escolha do usuário, preço, peso da porção, kcal e proteínas por porção, ícones de alergênicos e selos "sem glúten" e "sem lactose", sempre vindos da tabela aprovada. |
| RF-77 | Gerar de 2 a 3 opções de layout com o logo e as cores e permitir ajustes por pedido em linguagem natural (ex.: "aumente o logo", "destaque os pratos fit"). |
| RF-78 | Permitir editar textos, ordem e categorias antes de publicar; preço e dados nutricionais só mudam na ficha, nunca no cardápio. |
| RF-79 | Avisar quando um preço ou uma tabela mudar e oferecer a nova versão do cardápio para exportar. |
| RF-80 | Exportar em PDF para impressão (A4 e A3), PNG para redes sociais e telas e link para o cliente, guardando as versões publicadas. |
| RF-81 | Identificar imagens de pratos geradas por IA como ilustração e permitir trocá-las por fotos reais. |

## Uso de IA no app

A IA cria e sugere; os cálculos nutricionais e de custo seguem regras fixas e nenhum resultado da IA é salvo sem confirmação.

| ID | Requisito |
| --- | --- |
| RF-82 | Usar IA para ler imagens, documentos e áudios, conduzir o chat guiado, sugerir a correspondência de ingredientes, propor layouts de etiqueta e gerar cardápios e descrições. |
| RF-83 | Calcular tabela nutricional, advertências, lupa, custo e preço pelas regras deste documento, nunca por estimativa da IA. |
| RF-84 | Marcar o que foi extraído ou gerado por IA e guardar no histórico o pedido, a resposta e quem aprovou. |
| RF-85 | Impedir que a IA altere valores nutricionais, advertências obrigatórias ou preços validados; ela só sugere, e a mudança passa pelo perfil responsável. |

## Regras de referência

Estes parâmetros vêm da IN 75/2020 e devem ficar numa tabela configurável pelo administrador, porque a norma está em revisão na ANVISA.

| Nutriente | Valor diário de referência | Declarado como zero quando | Lupa, sólidos (por 100 g) | Lupa, líquidos (por 100 mL) |
| --- | --- | --- | --- | --- |
| Valor energético | 2.000 kcal | ≤ 4 kcal | — | — |
| Carboidratos | 300 g | ≤ 0,5 g | — | — |
| Açúcares totais | sem valor | ≤ 0,5 g | — | — |
| Açúcares adicionados | 50 g | sem açúcar adicionado | ≥ 15 g | ≥ 7,5 g |
| Proteínas | 50 g | ≤ 0,5 g | — | — |
| Gorduras totais | 65 g | ≤ 0,5 g | — | — |
| Gorduras saturadas | 20 g | ≤ 0,1 g | ≥ 6 g | ≥ 3 g |
| Gorduras trans | 2 g | ≤ 0,1 g | — | — |
| Fibras alimentares | 25 g | ≤ 0,5 g | — | — |
| Sódio | 2.000 mg | ≤ 5 mg | ≥ 600 mg | ≥ 300 mg |

O zero vale quando o valor é não significativo por 100 g e por porção ao mesmo tempo ([IN 75/2020, Anexos II, IV e XV](https://antigo.anvisa.gov.br/documents/10181/3882585/%283%29IN_75_2020_COMP.pdf/e5a331f2-86db-4bc8-9f39-afb6c1d7e19f)).

## Pontos em aberto

- [ ] Definir o modelo da impressora térmica e a conexão (USB, rede ou Bluetooth) de cada unidade.
- [ ] Testar se a tabela completa cabe no tamanho de etiqueta escolhido com fonte de 6 pontos ou se será preciso o modelo linear ou uma etiqueta maior.
- [ ] Definir se a etiqueta nutricional sai junto com a etiqueta de validade ou separada.
- [ ] Confirmar com o RT a obrigatoriedade da tabela para cada canal de venda, já que alimentos preparados e vendidos no próprio estabelecimento podem ter regra diferente.
- [ ] Definir as bases de composição oficiais (TACO, TBCA, rótulos) e a frequência de atualização.

## Fontes

- [Zebra ZD220 — ficha de especificações](https://www.zebra.com/content/dam/zebra_dam/pt_br/spec-sheets/zd220-spec-sheet-pt-br.pdf)
- [ANVISA — IN 75/2020, texto compilado](https://antigo.anvisa.gov.br/documents/10181/3882585/%283%29IN_75_2020_COMP.pdf/e5a331f2-86db-4bc8-9f39-afb6c1d7e19f)
- [ABRE — rotulagem nutricional de alimentos embalados](https://www.abre.org.br/wp-content/uploads/2021/11/rotulagem-nutricional-alimentos-embalados.pdf)
