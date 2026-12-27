# Research: Conciliação de lançamentos

## R1 — Onde guardar as decisões

- **Decision**: tabela `lancamentos_externos`, uma linha por lançamento recebido, com o dado original
  e a decisão.
- **Rationale**: itens em dúvida precisam existir sem entrar nos totais; como saldo, fatura e
  estatística leem `parcelas`, ficar fora dela já garante isso. Também guarda o que foi ignorado ou
  excluído.
- **Alternatives considered**: colunas em `compras` (não representa dúvida, ignorado nem parcelas de
  importações diferentes); compra com situação "pendente" (toda consulta existente teria de
  filtrá-la).

## R2 — Ligar pela parcela, sem usar o id dela

- **Decision**: a ligação é `(compraId, numeroParcela)`.
- **Rationale**: `rebuildInstallments` apaga e recria as parcelas a cada edição, com ids novos.

## R3 — Reconhecer a mesma linha em outra importação

- **Decision**: chave = cartão, data, valor, parcela, título original normalizado e posição entre
  linhas idênticas do arquivo. Índice único por fonte e chave.
- **Rationale**: a fatura aberta pode ser exportada várias vezes. A posição preserva dois cafés
  iguais no mesmo dia: se antes havia um e agora há dois, só o segundo é novo.
- **Consequência**: se o banco mudar o título, a chave muda e a linha volta a ser comparada por
  conteúdo. A parcela já ligada a uma linha **ausente** do arquivo atual conta como candidata fraca,
  o que leva à revisão em vez de duplicar.
- **Alternatives considered**: hash do arquivo inteiro (falha na segunda exportação do mesmo mês).

## R4 — Data de compra parcelada

- **Decision**: para parcelas, aceitar como próxima a data até 3 dias da compra **ou** a mesma fatura.
- **Rationale**: não está confirmado se o Nubank informa, da parcela 2 em diante, a data da compra ou
  a da cobrança. O CSV real disponível localmente (26 linhas) só tem parcelas 1/N. Aceitar as duas
  evita depender da resposta.
- **Não muda**: em qual fatura o CSV coloca a parcela (`anchorNumero`). Se o Nubank informar a data
  da compra, essa alocação já está errada hoje; confirmar no cenário 4 do quickstart.

## R5 — Quando ligar sem perguntar

- **Decision**: exigir correspondência única **e** um segundo sinal: mesmo dia ou nome compatível.
- **Rationale**: valor e data próxima não bastam. Ligar errado esconde um gasto e é difícil de notar;
  perguntar custa um toque.
- **Nome compatível**: mesmo estabelecimento, um nome contido no outro (mínimo 4 letras) ou uma
  palavra em comum de 4 letras ou mais, fora termos genéricos (mercado, loja, posto, farmácia,
  restaurante, padaria, pagamento, compra).
- **Alternatives considered**: nota de 0 a 100 com limite (difícil de explicar e ajustar); distância
  de edição entre textos (o nome da maquininha raramente se parece com o digitado).

- **Ordem**: primeiro resolve os pares exatos (mesmo dia **e** nome), depois os demais. Sem isso,
  duas assinaturas de mesmo preço no mesmo dia, ou o mesmo café em dias próximos, virariam dúvida.
- **Assinatura exige nome**: o nome dela é conhecido, então mesmo dia e valor sem nome compatível vão
  para revisão. Uma cobrança já ligada a outra assinatura nunca é candidata.

## R6 — Assinaturas

- **Decision**: a cobrança do mês é um lançamento da fonte `ASSINATURA`, com chave
  `assinaturaId:AAAA-MM`, e passa pelo mesmo conciliador.
- **Rationale**: resolve a #12 na ordem inversa (CSV antes da assinatura), impede que uma cobrança
  excluída volte e, com o índice único, evita gerar duas vezes.
- **Vínculo**: reconhecer uma compra existente preenche `compras.assinaturaId` e mantém `origem`.
  Estatísticas passam a olhar `assinaturaId`.
- **Cobranças antigas**: sem linha em `lancamentos_externos`, continuam reconhecidas por
  `compras.assinaturaId` e mês. Não há migração de dados.

## R7 — Importação atômica

- **Decision**: separar de `createCardPurchase` e `createPixPurchase` uma inserção síncrona que recebe
  a transação. Estabelecimento, categoria e tags são resolvidos antes de abri-la.
- **Rationale**: hoje cada compra abre a própria transação, e uma falha no meio deixa a importação
  pela metade. As transações usadas no projeto são síncronas, então não comportam `await` dentro.

## R8 — Desfazer

- **Decision**: remover o que o lote criou e soltar o que só foi ligado. Compras criadas pelo lote e
  depois editadas, divididas ou reconhecidas por outra importação são listadas, e o usuário escolhe
  entre remover tudo, manter essas ou cancelar.
- **Como saber se foi editada**: comparar a compra com o lançamento original e verificar tags,
  comentário, divisão e reembolso. Não exige coluna nova. Um falso positivo só gera um aviso a mais.
- **Lotes antigos**: também podem ser desfeitos, por `compras.loteImportacaoId`.

## R9 — Duplicatas anteriores à feature

- **Decision**: busca sob demanda, em tela própria, que nunca age sozinha. O usuário escolhe qual
  compra fica; reembolsos ligados à outra passam para ela. "São diferentes" fica em
  `duplicatas_descartadas`.
- **Cuidado**: a busca só compara compras de **origens ou lotes diferentes**. Duas linhas iguais do
  mesmo arquivo são gastos reais.

## R10 — Versão do backup

- **Decision**: manter `schemaVersion` 1, com as listas novas vazias por padrão.
- **Rationale**: backups antigos continuam válidos, e uma versão anterior do app ainda lê os novos,
  só descartando as decisões.

## R11 — Estabelecimento a partir do nome do banco

- **Decision**: `suggestLearnablePattern` retira o prefixo da maquininha ("PG *", "MP *") e o sufixo de
  terminal, e devolve `null` se sobrar algo genérico ou com menos de 4 letras. A tela mostra o texto
  e a contagem antes de salvar, usando `addPattern`, que já existe.
- **Rationale**: padrões casam por "contém" e `addPattern` já associa compras antigas. Um padrão como
  "PG *" ou "MERCADO" espalharia o erro pelo histórico.
- **Compra ligada**: a busca de compras antigas olha também `lancamentos_externos.descricaoOriginal`,
  porque a descrição digitada raramente contém o nome do banco.
- **Pluggy**: o campo `merchant` exige plano Pro, então é no máximo um complemento futuro.
