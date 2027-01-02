# Research: Open Finance pelo servidor pessoal

Fontes lidas em 2026-12-26. "Não confirmado" = a documentação não responde; a sonda (R10) responde.

## R1 — O que o servidor faz

- **Decision**: Cloudflare Worker **sem armazenamento**, só leitura. Troca a credencial pela chave
  temporária da Pluggy, busca, reduz aos campos usados e devolve. Toda regra fica no app.
- **Rationale**: a doc diz que `POST /auth` "belongs on your server and nowhere else". Sem banco no
  servidor, não há histórico fora do celular (Princípio I) nem o que vazar dele em repouso.
- **Alternatives considered**: servidor que sincroniza e guarda (viola o Princípio I; permitiria
  webhooks, mas eles exigem o Dashboard); conexão direta do app (segredo no celular).

## R2 — Limites do plano gratuito

- 100 mil chamadas por dia, 50 subchamadas e **10 ms de CPU** por chamada. Esperar a rede não conta.
- **Decision**: uma página da Pluggy (até 500 transações) por chamada; o app pede a próxima. Evita
  processar um ano inteiro numa chamada só. Medir o tempo com uma página cheia.
- Fonte: [limites](https://developers.cloudflare.com/workers/platform/limits/)

## R3 — Chave entre o app e o servidor

- **Decision**: o app gera 32 bytes aleatórios e a pessoa cola esse texto como segredo `APP_TOKEN` na
  Cloudflare. O app envia em `Authorization: Bearer`. O servidor compara os SHA-256 em tempo constante.
- **Rationale**: 256 bits dispensam bloqueio por tentativas. Se o celular for perdido, trocar o
  segredo no painel corta o acesso. Gerar no app evita senha fraca.
- **No celular**: `expo-secure-store` (dependência nova; incluída no Expo Go, cifrada pelo Keystore,
  fora do Auto Backup, apagada ao desinstalar). [Doc](https://docs.expo.dev/versions/latest/sdk/securestore/)
- **Alternatives considered**: QR code (exige câmera e uma tela no servidor); login (não há contas).

## R4 — Credencial da Pluggy vence

- O segredo dura **180 dias**. Os criados antes de 24/11/2026 vencem em 24/11/2027.
- **Decision**: o servidor devolve um erro próprio (`PLUGGY_CREDENCIAL`) e o app mostra os passos para
  renovar e trocar no painel da Cloudflare. Nada muda no app nem nas compras.
- A chave temporária (2 h) fica só na memória do Worker. Se ele reiniciar, pede outra; o limite é de
  360 por minuto. [Doc](https://docs.pluggy.ai/en/docs/reference/authentication.md)

## R5 — Descobrir os bancos

- A listagem (`GET /v2/items`) **não pode ser ativada** em contas pessoais. O `itemId` é copiado do
  Pluggy Passport e pode mudar ao autorizar de novo.
- **Decision**: a pessoa cola o `itemId` **no app**. Trocar de banco não exige mexer no servidor. O id
  não é credencial: não serve para nada sem a chave.
- Pelo Meu Pluggy todo item tem o conector `MeuPluggy`, então o nome não identifica o banco. É o mesmo
  banco quando há um cartão com nome e final iguais, ou o mesmo nome, se não for o genérico.
- Ao colar um id novo para um banco já conectado, o app oferece **substituir** a conexão, mantendo as
  associações de cartão após confirmação.
- Fontes: [uso pessoal](https://docs.pluggy.ai/en/docs/guides/meu-pluggy-personal-use.md),
  [itens](https://docs.pluggy.ai/en/docs/connections/item.md)

## R6 — O que buscar em cada sincronização

- A documentação supõe webhooks e diz não haver, de propósito, um filtro "mudou desde". Também avisa
  que ler só os últimos 7 dias perde mudanças de pendente para confirmado.
- **Decision**: reler sempre da data inicial (limitada a 180 dias atrás) em diante, sem data final,
  porque parcelas futuras podem vir juntas. Comparar o conjunto inteiro com o que já foi recebido.
- **Custo**: poucas páginas por dia. As cotas mensais do Open Finance são gastas quando a Pluggy
  consulta o banco, não quando lemos a Pluggy (inferência da doc; conferir na sonda).
- Usar `GET /v2/transactions`. O antigo `/transactions` tem fim anunciado para 31/12/2026.
- O banco é consultado cerca de uma vez por dia; o app não força atualização.

## R7 — Reconhecer o mesmo lançamento quando o id muda

- A Pluggy mantém o id na maioria das mudanças, mas cria outro quando os dados diferem muito, quando o
  banco omite e devolve, e sempre que se reconecta.
- **Decision**, nesta ordem:
  1. Mesmo id → mesmo lançamento.
  2. Id novo, com conteúdo igual (dia, valor, parcela, nome e posição entre iguais) ao de um
     lançamento conhecido que **sumiu** da resposta → mesmo lançamento, atualiza o id.
  3. Id novo, parecido com um que sumiu, mas não igual → revisão.
  4. Resto → conciliador da 004.
- Exigir que o antigo tenha sumido preserva dois gastos iguais de verdade.

## R8 — Parcelas

- Não há identificador de grupo nem valor total no Open Finance. Alguns bancos mandam as N parcelas de
  uma vez (a 1ª com a data da compra, as outras com a da fatura); outros, uma por mês.
- **Decision**: antes de conciliar, `groupInstallments` junta parcelas de mesmo cartão, total e nome,
  com números diferentes e valor igual a menos de centavos. O grupo vira uma compra só, e as demais
  parcelas são ligadas a ela. A data e a primeira parcela **sempre andam juntas**:

  | Situação | `dataCompra` | `parcelaAtual` |
  |---|---|---|
  | A parcela 1 veio | A dela, que é a da compra original | 1 |
  | Só vieram as seguintes (comprada antes da data inicial) | A da menor recebida | O número dela |

  `purchaseDate` serve para saber quais parcelas são da mesma compra, não para datar a compra.

  *(Atualização 2027-01-02)* No segundo caso a compra aparecia no dia da cobrança, que pode ser
  futuro. Agora `dataCompra` é o `purchaseDate` e a cobrança fica em `dataAncora`, que continua
  definindo a fatura. Sem `purchaseDate`, vale a tabela. As compras que já tinham entrado se corrigem
  na sincronização seguinte, exceto as que o usuário datou à mão.

  Usar a data original com a parcela 4 poria a 4ª na fatura da 1ª. Criar as parcelas 1 a 3 mudaria
  faturas antigas (FR-025).
- Dois grupos possíveis para a mesma parcela → revisão.
- Nos dois casos a âncora é `parcelaAtual`, como no CSV: `anchorInstallment`, em
  `src/domain/installments/`, substitui as checagens de `origem === 'CSV_IMPORT'`.
- [Doc](https://docs.pluggy.ai/en/docs/products/credit-card-installments.md)

## R9 — Data, sinal e tipo

- **Data**: vem em UTC. `00:00:00.000Z` é tratado como dia puro; com outro horário, converte para
  UTC-3. Vale para `date` e `purchaseDate`. Uma função só, testada. Conferido na sonda (R10).
- **Sinal**: no cartão, positivo é gasto e negativo é crédito, igual ao app. O sinal do estorno não
  é declarado; veio negativo na sonda, e `ESTORNO` positivo vai para revisão.
- **Outros créditos**: entram como vieram, com valor negativo, e a cobrança de mesmo valor também
  entra. Os dois se anulam no total, qualquer que seja o motivo. Descartar só um dos lados, ou adivinhar
  o par, poderia errar o total da fatura.
- **Pagamento de fatura**: `operationType = PAGAMENTO_FATURA`, ou crédito com o nome "Pagamento
  recebido", é descartado. A Pluggy pode criar esse lançamento sozinha.
- **Moeda estrangeira**: sem valor em reais, vai para revisão.

## R10 — Sonda antes de implementar a sincronização

- **Decision**: `npm run probe`, em `server/`, roda no computador do usuário com a credencial dele e
  imprime **só a forma** dos dados: contagens, quais campos vêm preenchidos, formato da data e sinais
  por tipo. Nunca imprime valor, nome, data real ou id.
- **Responde**: horário da data; parcelas juntas ou por mês; presença de `purchaseDate`; sinal de
  estorno e pagamento; cartão adicional na mesma conta; preenchimento de `providerId`.
- **Rationale**: R7 a R9 dependem disso, e descobrir depois significaria corrigir compras já gravadas.

### Respostas da sonda (1 banco; só conclusões, sem números)

| Pergunta | Resposta | Efeito |
|---|---|---|
| Parcelas juntas ou por mês | Uma por mês; a data da 2ª em diante é a da cobrança | Confirma R8 |
| `purchaseDate` | Vem em **todas** as parcelas | A compra entra na data original (exceto se anterior à data inicial, R8), e `groupInstallments` usa esse dia em vez de adivinhar |
| Nome da parcela | Sempre traz "3/10" | Retirar antes de comparar nomes |
| Pagamento de fatura | Sempre `PAGAMENTO_FATURA`, negativo | Descarte seguro. `PAGAMENTO` sozinho é compra comum |
| Estorno | Negativo | Confirma R9 |
| `providerId` | **Nunca** vem | Sai do contrato e do banco de dados |
| Data | Quase sempre com hora UTC; parte em meia-noite UTC ou do Brasil | Conversão obrigatória, conforme R9 |
| Cartões virtuais | Vários números na mesma conta | Uma conta = um cartão no app, como planejado |
| Moeda estrangeira | Com valor em reais | Confirma R9 |
| Fatura | `billForecastDate` em todos os lançamentos | Ver segunda rodada |

**Segunda rodada**

| Pergunta | Resposta | Certeza |
|---|---|---|
| Meia-noite UTC é dia puro? | Sim: aparece vezes demais para ser hora real, e `transactionDateTime` traz a mesma meia-noite, sem hora melhor | Dedução forte |
| O que são os créditos que não são estorno? | Quase todos têm uma cobrança de mesmo valor no mesmo dia, ou seja, se anulam. O motivo não é informado (`otherCreditsType` = `OTHER`) | O par é provável; o motivo é desconhecido |
| `billForecastDate` identifica a fatura? | Provavelmente: há uma data por `billId`, mais uma, que seria a da fatura aberta | Só as quantidades foram comparadas |

- `transactionDateTime` nunca difere de `date` em dias, exceto na parcela 2 em diante, em que
  `purchaseDate` já resolve. Não entra no contrato.
- `billForecastDate` também não entra: o app já calcula a fatura pelo dia de fechamento do cartão, e o
  servidor só envia o que é usado. Reavaliar se T024 mostrar compra na fatura errada.
- *(2027-01-02)* Segundo banco testado: manda também as parcelas **futuras**, como `PENDING`. Todos os
  lançamentos com data futura são parcela 2 em diante e trazem `purchaseDate` no passado.
- Até 2026-12 um banco só tinha sido testado. As regras alternativas de R8 continuam para quando `purchaseDate` faltar.

## R11 — Desfazer uma sincronização

- Apagar os lançamentos, como no CSV, faria tudo voltar em 12 horas.
- **Decision**: desfazer remove as compras criadas e marca os lançamentos como `IGNORADO`. "Trazer de
  novo" apaga essas marcas, e a próxima sincronização recomeça.

## R12 — Publicar o servidor

- **Decision**: pasta `server/` neste repositório, com `package.json` próprio e nenhuma dependência em
  produção. O botão "Deploy to Cloudflare" copia essa subpasta para o GitHub da pessoa e publica. Ele
  exige repositório público e pasta isolada; os dois casos se cumprem.
- **Logs**: `observability` desligado na configuração; por padrão, Workers novos registram endereço e
  cabeçalhos de cada chamada.
- **Testes**: o Worker é uma função `Request → Response`; roda no Jest já existente.
- Fontes: [botão](https://developers.cloudflare.com/workers/platform/deploy-buttons/),
  [logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)
