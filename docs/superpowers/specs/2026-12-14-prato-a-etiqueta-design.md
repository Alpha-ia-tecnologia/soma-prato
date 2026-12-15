# Desenho: primeira entrega, do prato à etiqueta

Aprovado na conversa de 14/12/2026. Requisitos completos em `Requisitos funcionais - App de tabela nutricional e precificação.md`.

## Para quê
Parar de calcular tabela nutricional e preço à mão, prato a prato, sem arriscar um rótulo errado. Uma empresa, várias unidades, pelo navegador (celular, tablet, computador).

## Objetivos
- Tela inicial com os pratos e o próximo passo de cada um: completar, aprovar ou imprimir.
- Prato em quatro passos: Ingredientes, Tabela, Preço, Etiqueta. Tabela e custo se atualizam enquanto se digita.
- O que falta vira pergunta com botões. Dado nutricional faltando bloqueia a aprovação; preço faltando bloqueia só o preço.
- O RT aprova. Qualquer mudança que afete o rótulo exige nova aprovação. Só versão aprovada imprime.
- Etiqueta em tamanho real, em PDF e ZPL. Acesso por perfil, histórico e pratos de exemplo.
- Cálculo por regras fixas, com testes, nunca por IA.

## Fora desta entrega
Entrada por imagem, documento, áudio e chat; impressão direta, fila e estado da impressora (2ª). Cardápio, relatórios e identidade visual (3ª). Busca na TBCA: a base não é distribuída em arquivo aberto, então os valores são digitados com a fonte.

## Regras conferidas na norma
Textos lidos: IN 75/2020 compilada, RDC 429/2020 e Perguntas e Respostas da ANVISA (2ª ed.). RDC 727/2022 **não** pôde ser lida; as regras dela vêm do documento de requisitos.

| Assunto | Regra | Diferença para os requisitos |
| --- | --- | --- |
| Porção | Embalagem com até 2 porções do Anexo V é individual: porção = conteúdo. Acima disso, porção = Anexo V e "Cerca de N" | RF-27: uma marmita de 350 g (prato pronto, 100 g) não é embalagem individual. O app segue a norma e deixa trocar, com aviso ao RT |
| %VD | Sobre o valor da porção **já arredondado** (RDC 429, art. 12) | RF-28 não dizia |
| Sódio | Arredonda como os demais; só energia e %VD são sempre inteiros (art. 7º, §1º) | RF-29 pedia sódio inteiro |
| Zero | Carboidratos, açúcares totais e gorduras totais têm condições extras (Anexo IV) | RF-30 simplificava |
| Coluna 100 g | Pode sair quando a porção é 100 g (P&R 99) | Novo; economiza espaço |
| Fonte | Padrão 10/8/6 pt; reduzida 8/6/6 pt; linear só se as duas não couberem (Anexos XII e XIV) | Igual ao RF-52 |

## Decisões de cálculo
- O ingrediente guarda se a composição é do alimento cru ou pronto e se o carboidrato inclui a fibra (TACO inclui; rótulo brasileiro não).
- Valor desconhecido fica vazio, nunca zero. Só é deduzido o que é certo (sem carboidrato não há açúcar; sem gordura não há saturada).
- Lupa usa o valor declarado por 100 g, para nunca contradizer a tabela ao lado.
- Preço sugerido arredonda para cima no centavo: 22,87 ÷ 0,35 = 65,35 e 9,51 ÷ 0,35 = 27,18, como no documento.

## Abordagens
1. **Servidor Node com SQLite embutido e React (escolhida).** Um comando para subir, um arquivo de dados para copiar, sem serviço externo.
2. PostgreSQL como nos outros projetos: só compensa com várias empresas ou servidores.
3. App só no navegador, sem servidor: não atende perfis, unidades e histórico confiável.

## Deixado para quem constrói
Nomes internos, rotas e visual. Poucas dependências: o disco do projeto tem 447 MB livres.
