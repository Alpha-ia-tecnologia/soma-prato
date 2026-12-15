# SomaPrato para vários restaurantes e nas lojas de apps

Data: 14/12/2026

## Intenção

O SomaPrato vai ser vendido a outros restaurantes, por assinatura, e também vai estar na Play Store e na App Store. Hoje cada instalação atende uma empresa só e roda num computador da cozinha. O objetivo é virar um serviço online, em que cada restaurante cria a sua conta, paga a assinatura e usa o sistema pelo navegador ou pelo app.

## Objetivos

- Um servidor na internet atendendo vários restaurantes, sem que um enxergue os dados do outro.
- Login único: a mesma pessoa, por exemplo uma nutricionista RT consultora, entra em vários restaurantes com uma conta só e troca entre eles.
- Cadastro de restaurante pelo site, com período de teste e assinatura paga fora das lojas.
- O custo da IA (Anthropic e OpenAI) medido por restaurante e limitado por plano.
- App de celular (Expo) nas duas lojas, com a impressão Zebra por Bluetooth, a câmera e a voz nativas.

## Fora do escopo

- Venda ou preço dentro do app. A compra acontece só no site.
- Reescrever as telas de computador (editor de cardápio, relatórios, ajustes, memória de cálculo) como telas nativas.
- Revenda ou marca branca para terceiros.

## O que faria isso dar errado, mesmo funcionando

- Um restaurante ver qualquer dado de outro: ficha, preço, foto, cardápio, histórico ou usuário.
- A empresa atual perder qualquer dado na mudança.
- Um restaurante gastar IA sem limite e a conta da IA sair mais cara que a assinatura.
- A loja da Apple ou do Google recusar o app por cobrança fora da loja.

## Restrições

- O cálculo da tabela nutricional e do preço (`shared/`) não muda.
- A conformidade com a RDC 429/2020 e a IN 75/2020 continua como está. A RT de cada restaurante é a responsável técnica pelo rótulo, e os termos de uso dizem isso.
- LGPD: o SomaPrato passa a guardar dados de outros restaurantes. Precisa de termos de uso, política de privacidade e exclusão de conta.
- As chaves de IA continuam só no servidor, nunca no app.

## Abordagens consideradas para os dados

1. Um banco SQLite por restaurante, mais um banco central com contas, empresas e assinaturas. Escolhida.
   O código atual já recebe um banco por instância e quase não muda. Isolamento forte, backup e exclusão por cliente simples. Aguenta centenas de restaurantes num servidor.
2. Um banco só com uma coluna `empresa_id` em todas as tabelas. Descartada.
   Exige mudar todas as consultas, e um `WHERE` esquecido vaza dados entre clientes.
3. Um servidor separado por restaurante. Descartada.
   Custo e manutenção crescem com cada cliente vendido.

Abordagens para o app (decidido antes, com o usuário): app Expo híbrido, que começa com as telas web dentro dele e troca por telas nativas as de cozinha. PWA só funcionaria na Play Store; reescrever tudo nativo levaria de 3 a 4 meses.

## Decisões do usuário

- Vender para outros restaurantes, com listagem pública nas duas lojas.
- Login único com troca de restaurante.
- Caminho do app: Expo híbrido.

## Desenho

### Servidor

- Banco central (`dados/plataforma.db`):
  - empresas: id, nome, apelido para endereços, situação (teste, ativa, suspensa), plano, criada em.
  - contas: id, login, nome, senha.
  - vínculos: conta, empresa, perfis, unidades, ativo.
  - sessões: token, conta, empresa atual, expira.
  - índices globais: código público de cardápio → empresa; token de agente de impressão → empresa.
  - uso da IA: empresa, mês, tipo, quantidade de chamadas.
- Banco de cada restaurante (`dados/empresas/<id>/app.db`) com o mesmo formato de hoje e os arquivos em `dados/empresas/<id>/arquivos`.
- Um roteador central atende login, cadastro, troca de restaurante, usuários, cardápio público e agentes de impressão. As demais rotas são repassadas ao app do restaurante da sessão, que é o `criarApp` de hoje recebendo a pessoa já identificada.
- Situação suspensa: o restaurante só lê. Gravar devolve erro com explicação.

### Login

- Cada conta tem um login único no SomaPrato inteiro.
- Quem tem e-mail usa o e-mail.
- Quem não tem e-mail, como um operador de cozinha, recebe do administrador um login no formato `nome@apelido-do-restaurante`.
- O administrador de um restaurante adiciona uma pessoa que já tem conta informando o login dela. A pessoa passa a ver esse restaurante na troca de restaurante.
- Nome e senha de uma conta ligada a mais de um restaurante só a própria pessoa muda.

### Venda e lojas

- Assinatura pelo site, com Pix, boleto e cartão, num gateway como Asaas ou Stripe. A confirmação do gateway muda a situação da empresa.
- O app não vende, não mostra preço e não tem link de compra. Pela regra 3.1.3(c) da Apple, um app vendido a empresas para uso da equipe não precisa da cobrança da loja; no Google vale o mesmo cuidado.
- Contas de desenvolvedor como empresa (CNPJ e D-U-N-S) nas duas lojas. A conta pessoal nova no Google exige 12 testadores por 14 dias antes de publicar.
- Exclusão de conta pelo app, exigida pela Apple.

### App

- Fase de entrada: telas web dentro do app, login por token guardado no armazenamento seguro do aparelho.
- Telas nativas: impressão Zebra por Bluetooth (no iPhone a impressora precisa de Bluetooth LE), câmera e voz para ficha e rótulo, Início, aprovação pela RT com aviso no celular.

## Decisões de construção (propostas, a conferir)

Tomadas depois da revisão do documento, para a fase 1:

1. **Mudança da empresa atual**
   - Feita numa parada curta, por um script.
   - O script copia o banco e os arquivos atuais para a pasta da primeira empresa, sem apagar os originais.
   - As contas mantêm o mesmo id, nome, login e senha. Os logins antigos (como "ana") continuam valendo; só os novos seguem a regra do e-mail ou `nome@apelido`.
   - Todos entram de novo uma vez.
2. **Histórico**
   - Auditoria, aprovações, impressões e registros de IA guardam nomes, não ids de conta, e não são reescritos.
   - A tabela de usuários dentro do banco de cada restaurante deixa de ser usada.
3. **Usuários**
   - O cadastro de usuários sai do app do restaurante e vai para o roteador central, com as mesmas rotas e o mesmo formato. A tela de Ajustes quase não muda.
   - O app do restaurante recebe a pessoa (perfis e unidades do vínculo) pronta do roteador.
4. **Aba antiga após trocar de restaurante**
   - Toda chamada leva o restaurante que a tela está mostrando. Se a pessoa trocou de restaurante em outra aba, o servidor recusa a gravação e pede para recarregar.
   - Isso evita gravar uma ficha do restaurante A dentro do B.
5. **Limite de IA**
   - Bloqueio, não aviso. A conta é feita na hora da chamada, por grupo: leitura e escrita com Claude, transcrição de voz e ilustração.
   - Sem chamada no limite, aparece a mensagem com o limite do plano.
   - A empresa atual fica num plano interno sem limite.
   - Os valores padrão do plano de teste ficam numa tabela no código até os preços existirem.
6. **Códigos públicos e agentes de impressão**
   - Os já existentes continuam valendo.
   - Os agentes Zebra só precisam do endereço novo quando o servidor for para a internet (fase 3).
7. **Desempenho**
   - Um processo Node. Os bancos dos restaurantes são abertos na primeira vez e ficam abertos.
8. **Situação da empresa**
   - Teste: 14 dias. Depois disso, a conta passa a suspensa sem ninguém precisar agir.
   - Suspensa: só leitura. Continua funcionando a leitura, o link público do cardápio e o agente terminando o que já estava na fila. Não funciona gravar, imprimir de novo nem usar a IA.
9. **Criação de restaurante**
   - Na fase 1 já existe o cadastro pelo app ("Criar conta"), sem pagamento, entrando em teste.
   - Mudar plano e situação, por enquanto, é por um script no servidor. O painel de administração da plataforma fica para a fase 2.
10. **Segurança do login**
    - Limite de tentativas por login e por endereço de rede, porque o servidor passa a estar na internet.

## Fases

| Fase | Conteúdo | Prazo aproximado |
|---|---|---|
| 0 | CNPJ, D-U-N-S, contas nas lojas, marca no INPI, termos, privacidade, preços | em paralelo |
| 1 | Servidor multiempresa, login único, medidor de IA, migração da empresa atual | 2 a 3 semanas |
| 2 | Site, cadastro com teste, assinatura pelo gateway, exclusão e exportação de conta | 1 a 2 semanas |
| 3 | Hospedagem no Brasil, domínio, https, backup com teste de restauração, alertas | cerca de 1 semana, em paralelo |
| 4 | App Expo com as telas web, versões de teste nas duas lojas | 1 a 2 semanas |
| 5 | Telas nativas de cozinha | 3 a 5 semanas |
| 6 | Publicação: ficha da loja, privacidade, conta de demonstração, revisão | 1 semana |

## Decisões deixadas a quem construir

- Nomes de tabelas, rotas e arquivos novos.
- O gateway de pagamento, desde que tenha Pix e cobrança recorrente.
- Os limites de cada plano, que só valem quando os preços forem definidos. Até lá ficam numa tabela de configuração.

## Adendo de 15/12/2026: Postgres no lugar do SQLite

O usuário vai hospedar no Easypanel e criou um Postgres 18 para o SomaPrato (banco `soma-prato`). Pediu para adaptar o servidor a ele.

### Abordagens consideradas
- **Um schema por restaurante (escolhida).** `plataforma` guarda contas, restaurantes, vínculos, sessões e índices; cada restaurante tem `empresa_<apelido>` com as mesmas tabelas do app.db. Mantém o isolamento do desenho original (exportar ou apagar é um schema) e as consultas do app quase iguais.
- **Uma coluna empresa_id em todas as tabelas.** É o padrão comum, mas exige filtro em cada consulta. Um filtro esquecido mostra dados de um restaurante a outro.
- **Um banco Postgres por restaurante.** Isola mais, mas multiplica as conexões e a administração no Easypanel.

### Decisões
1. **Acesso ao banco.** Uma camada `Banco` assíncrona (`um`, `todos`, `rodar`, `transacao`) presa a um schema. O SQL continua com `?`, convertido para `$1..$n`. Dentro de `transacao`, as chamadas ao mesmo `Banco` usam a conexão da transação, sem precisar passar outro objeto.
2. **Conexões.** Um pool só para tudo. Cada conexão lembra o `search_path` que usou por último, e o servidor só o troca quando o schema muda.
3. **Mesmo banco para tudo.** A plataforma e os restaurantes ficam no mesmo banco. O cadastro de um restaurante é uma transação só: linha em `empresas`, schema novo, conta, vínculo e config.
4. **Tipos.** JSON e datas continuam como texto, como no SQLite. `bigint` volta como número. Os logins comparam sem diferenciar maiúsculas, por `lower(login)`.
5. **Arquivos.** Fotos, PDFs e áudios continuam em disco, em `ARQUIVOS/<empresaId>`, num volume do Easypanel. O banco guarda só os metadados.
6. **Concorrência que o SQLite escondia.**
   - `gravarDoc` grava com uma condição de revisão numa instrução só.
   - A fila de impressão pega trabalho com trava de transação (`pg_advisory_xact_lock`).
   - O limite de IA incrementa e confere numa instrução só.
7. **Testes.** Rodam contra um Postgres local em Docker (`npm run pg:teste` sobe o contêiner). Cada teste cria o seu schema e o apaga no fim.
8. **Dados antigos.** `npm run migrar` copia um app.db do formato antigo (por exemplo a demonstração) para um restaurante novo no Postgres. O SQLite deixa de ser usado pelo servidor.
9. **Hospedagem.** Dockerfile com Node 24, rota `/api/saude`, variáveis `BANCO_URL` e `ARQUIVOS`. O https vem do Easypanel.
