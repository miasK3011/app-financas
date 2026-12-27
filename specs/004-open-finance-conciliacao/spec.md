# Feature Specification: Conciliação de lançamentos e Open Finance como fonte de dados

**Feature Branch**: `004-open-finance-conciliacao`

**Created**: 2026-12-26

**Status**: Draft

**Input**: User description: "Adicionar Open Finance (Pluggy) como uma fonte de dados a mais, inteligente o suficiente para identificar compras que já estão registradas e evitar duplicação. Levantar todos os problemas que podem acontecer, ver como integrar sem bagunçar o que já existe e melhorar funcionalidades existentes. Inclui a issue #12 (assinatura + CSV duplicam a compra)."

## Clarifications

### Session 2026-12-26

- Q: Por onde começar? → A: Pela conciliação (US1 e US2), que não depende da Pluggy. O plano técnico
  atual cobre só essas duas histórias.
- Q: O app fala com a Pluggy direto ou por um servidor pessoal? → A: Em aberto até o plano da US3. O
  servidor é mais seguro; a conexão direta é mais fácil para compartilhar o app com quem é leigo.
  **Respondido em 2026-12-26**: servidor pessoal. US3 e US4 seguem na
  [feature 005](../005-open-finance-servidor-pessoal/spec.md), que substitui a FR-016.
- Q: O que fazer quando chega uma loja sem cadastro? → A: A compra entra sem estabelecimento e o app
  sugere a criação; nada é criado sozinho.

**Análise de apoio**: [analise-impacto.md](./analise-impacto.md) — riscos, evidências no código e nas tabelas.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Importar sem duplicar o que já existe (Priority: P1)

O usuário registra compras à mão, tem assinaturas que geram cobranças sozinhas e importa a fatura em
CSV. Hoje nenhuma dessas fontes conhece as outras: a assinatura e a linha do CSV viram duas compras,
e importar as faturas de dois meses seguidos repete as parcelas restantes de toda compra parcelada.
Com esta história, tudo que entra no app é comparado com o que já existe antes de virar compra.

**Why this priority**: Corrige erros que já distorcem fatura e estatísticas hoje, e é a base sem a
qual o Open Finance multiplicaria o problema. Tem valor mesmo sem nenhuma integração.

**Independent Test**: Com uma assinatura já cobrada no mês e uma compra em 10x importada no mês
anterior, importar a fatura do mês e conferir que nenhuma das duas aparece repetida e que o total da
fatura é igual ao do arquivo.

**Acceptance Scenarios**:

1. **Given** a cobrança do mês de uma assinatura de R$ 39,90 já gerada, **When** o usuário importa
   uma fatura com essa cobrança, **Then** existe uma única compra, ainda ligada à assinatura.
2. **Given** a fatura com a cobrança já importada e a assinatura ainda não gerada no mês, **When**
   chega o dia da cobrança, **Then** o app liga a compra existente à assinatura e não cria outra.
3. **Given** "Loja X 4/10" importada em setembro, **When** o usuário importa a fatura de outubro com
   "Loja X 5/10", **Then** a parcela 5 é reconhecida e nenhuma parcela é criada de novo.
4. **Given** uma fatura já importada, **When** o usuário importa o mesmo arquivo, **Then** nenhuma
   compra nova é criada.
5. **Given** duas compras reais de R$ 8,00 no mesmo lugar e dia no arquivo e só uma no app,
   **When** a importação ocorre, **Then** uma é ligada à existente e a outra entra como nova.
6. **Given** uma compra com categoria, tags, comentário e divisão, **When** ela é reconhecida numa
   importação, **Then** nada do que o usuário preencheu muda.

---

### User Story 2 - Resolver dúvidas e desfazer (Priority: P1)

Quando o app não tem certeza se dois lançamentos são o mesmo, ele pergunta. O usuário vê os dois lado
a lado e escolhe "É a mesma", "São diferentes" ou "Ignorar". Também pode desfazer uma importação ou
sincronização inteira.

**Why this priority**: Juntar por engano esconde um gasto real; separar por engano duplica. Sem esta
tela, o app teria de escolher um dos erros em silêncio.

**Independent Test**: Importar um lançamento de mesmo valor e data próxima, mas nome diferente de uma
compra existente; ver a dúvida, resolver e conferir o total; desfazer a importação e conferir que
tudo voltou ao estado anterior.

**Acceptance Scenarios**:

1. **Given** um lançamento parecido com uma compra, sem certeza, **When** a importação termina,
   **Then** ele fica pendente, não altera nenhum total, e o app mostra quantos itens há para revisar.
2. **Given** um item pendente, **When** o usuário escolhe "É a mesma", **Then** os dois ficam ligados
   e os dados da compra existente são preservados.
3. **Given** um item pendente, **When** o usuário escolhe "São diferentes", **Then** ele vira compra
   nova; se escolher "Ignorar", ele não entra e não volta a ser perguntado.
4. **Given** uma importação concluída, **When** o usuário a desfaz, **Then** as compras criadas por
   ela somem e as ligações com compras que já existiam são removidas, sem alterar essas compras.
5. **Given** uma compra criada pela importação que o usuário depois editou ou dividiu, **When** ele
   desfaz a importação, **Then** o app avisa quais foram editadas e pede confirmação para removê-las.
6. **Given** o usuário confirmou que "PG *PADARIA DO ZE" é a sua compra "Padaria", já com
   estabelecimento, **When** a decisão é salva, **Then** o app oferece reconhecer esse nome da
   próxima vez, mostrando o texto que será usado e quantas compras antigas serão associadas.
7. **Given** uma importação trouxe uma loja sem cadastro, **When** o resultado aparece, **Then** as
   compras dela entram sem estabelecimento e o app sugere criá-lo, com nome já limpo e editável.

---

### User Story 3 - Conectar o banco e associar aos meus cartões (Priority: P2)

Em Mais → Open Finance, o usuário lê um passo a passo, informa as credenciais do seu acesso pessoal à
Pluggy e vê as contas disponíveis. Para cada cartão do banco, escolhe um cartão já cadastrado, cria
um novo ou decide não usar. Escolhe também a partir de quando trazer lançamentos.

**Why this priority**: É a porta de entrada da integração, mas depende da conciliação para ser segura.

**Independent Test**: Informar credenciais válidas, associar um cartão, fechar e reabrir o app e
conferir que a associação continua; desconectar e conferir que as compras permanecem.

**Acceptance Scenarios**:

1. **Given** a integração nunca configurada, **When** o usuário usa o app, **Then** nada muda em
   relação a hoje e nenhum dado é buscado.
2. **Given** credenciais inválidas, **When** o usuário tenta conectar, **Then** vê o motivo e nada é
   salvo.
3. **Given** contas encontradas, **When** a lista aparece, **Then** nenhum cartão é associado sem o
   usuário confirmar.
4. **Given** um cartão associado, **When** o usuário exporta um backup, **Then** o arquivo não contém
   nenhuma credencial.
5. **Given** a integração ativa, **When** o usuário desconecta, **Then** as credenciais são apagadas e
   todas as compras já trazidas continuam no app.

---

### User Story 4 - Compras do cartão chegam sozinhas (Priority: P2)

Ao abrir o app, ou quando o usuário toca em "Sincronizar", as compras dos cartões associados chegam e
passam pela conciliação das US1 e US2: o que já existe é reconhecido, o que é novo entra no dia certo
e na fatura certa, o duvidoso vai para revisão.

**Why this priority**: É o valor principal pedido: deixar de registrar compras à mão.

**Independent Test**: Com parte das compras do mês já registradas à mão, sincronizar e conferir que
nenhuma se repetiu e que a fatura do app bate com a do banco; sincronizar de novo e ver zero novidades.

**Acceptance Scenarios**:

1. **Given** uma compra registrada à mão ontem, **When** o banco a envia hoje com o nome da
   maquininha, **Then** o app não a duplica.
2. **Given** uma compra nova em 6x, **When** o banco envia seis lançamentos separados ou um por mês,
   **Then** o app mostra uma única compra em 6x na data original.
3. **Given** o pagamento da fatura enviado pelo banco, **When** a sincronização ocorre, **Then** ele
   não vira compra nem entrada.
4. **Given** uma compra trazida do banco que o usuário excluiu, **When** sincroniza de novo, **Then**
   ela não volta.
5. **Given** uma compra pendente que o banco altera ao confirmar (valor, data ou identificação),
   **When** sincroniza de novo, **Then** continua existindo uma única compra; se o valor mudou em
   compra editada pelo usuário, o app pergunta.
6. **Given** um lançamento que o banco deixou de enviar, **When** sincroniza, **Then** a compra não é
   apagada; se continuar ausente, o app avisa e o usuário decide.
7. **Given** sem internet ou com o serviço fora do ar, **When** o usuário abre o app, **Then** tudo
   funciona e a tela de Open Finance mostra a última sincronização e o erro.

---

### User Story 5 - Melhorar o que já existe com os dados do banco (Priority: P3)

Com os dados do banco, o app passa a conferir e sugerir: compara o total da fatura fechada com o do
banco, avisa quando uma assinatura mudou de preço, sugere categoria com base em compras anteriores do
mesmo estabelecimento.

**Why this priority**: Aumenta a confiança e reduz trabalho manual, mas só faz sentido com US4 pronta.

**Independent Test**: Com uma fatura fechada faltando uma compra, conferir que o app aponta a
diferença; com uma assinatura que subiu de preço, conferir que sugere atualizar o valor.

**Acceptance Scenarios**:

1. **Given** uma fatura cujo total no banco é conhecido, **When** o usuário a abre, **Then** vê
   "Confere com o banco" ou a diferença em reais.
2. **Given** uma assinatura de R$ 39,90 cobrada a R$ 44,90, **When** ela é reconhecida após
   confirmação do usuário, **Then** a compra do mês mostra o valor real e o app oferece atualizar a
   assinatura.
3. **Given** compras anteriores de um estabelecimento sempre na mesma categoria, **When** chega uma
   nova compra dele, **Then** ela recebe essa categoria, identificada como sugestão editável.
4. **Given** o usuário pagou a fatura no banco, **When** esse pagamento é sincronizado, **Then** o app sugere marcar a
   fatura como paga, sem marcar sozinho.

---

### User Story 6 - Pix e outros movimentos da conta, com revisão (Priority: P3)

O usuário associa também a conta corrente. Pix enviados são conciliados com as compras Pix; todos os
outros movimentos passam por revisão, porque boa parte não é gasto (transferência entre contas,
pagamento de fatura, depósito em reserva) ou já é contada (salário).

**Why this priority**: É a parte com maior risco de estragar o saldo do mês, e o app hoje só conhece
Pix e cartão como forma de pagamento.

**Independent Test**: Com renda configurada, sincronizar uma conta que tenha salário, um Pix de
compra, uma transferência própria e o pagamento da fatura; conferir que o saldo só muda pelo Pix.

**Acceptance Scenarios**:

1. **Given** um Pix de compra já registrado, **When** o banco o envia, **Then** ele é reconhecido.
2. **Given** renda mensal configurada, **When** o salário cai na conta, **Then** ele não é somado de
   novo ao saldo.
3. **Given** pagamento de fatura, transferência entre contas próprias ou depósito em reserva,
   **When** sincroniza, **Then** nenhum deles vira gasto automaticamente.
4. **Given** um Pix recebido, **When** aparece na revisão, **Then** o usuário pode registrá-lo como
   entrada, ligá-lo como reembolso de uma compra ou ignorá-lo.

### Edge Cases

- **Valor dividido com centavos**: R$ 100 em 3x pode ser 33,34 + 33,33 + 33,33 no app e outra
  distribuição no banco; a diferença de arredondamento não impede o reconhecimento.
- **Parcelamento já em andamento**: a primeira sincronização pode trazer só da parcela 4 em diante; o
  app não inventa as anteriores nem muda faturas passadas.
- **Duas compras parceladas iguais** na mesma loja e dia: se não der para separar, vai para revisão.
- **Compra perto da meia-noite ou no dia de fechamento**: conta o dia no horário do Brasil; a fatura
  segue a regra do cartão, e uma divergência com o banco é apontada, não corrigida em silêncio.
- **Compra em moeda estrangeira**: usa o valor em reais; sem valor em reais, vai para revisão. IOF
  separado entra como lançamento próprio.
- **Estorno**: reduz a fatura em que caiu e não apaga a compra original.
- **Tarifas, juros e multa**: contados uma única vez, mesmo que também apareçam no resumo da fatura.
- **Cartão adicional ou virtual**: compras aparecem no cartão ao qual a conta foi associada.
- **Cartão arquivado**: deixa de sincronizar. **Cartão excluído**: a associação é removida.
- **Reconectar o banco**: o mesmo histórico volta com outra identificação e não pode duplicar.
- **Autorização vencida**: o serviço passa a responder vazio; isso é tratado como erro de conexão,
  nunca como "todas as compras sumiram".
- **Restaurar backup antigo**: a próxima sincronização reconhece as compras existentes.
- **App fechado no meio da sincronização**: a próxima continua sem repetir nem perder lançamentos.

## Requirements *(mandatory)*

### Functional Requirements

**Conciliação (todas as fontes)**

- **FR-001**: O sistema DEVE comparar todo lançamento de CSV, assinatura ou Open Finance com as
  compras existentes antes de criar uma compra.
- **FR-002**: O sistema DEVE ligar automaticamente somente quando a correspondência for única dos
  dois lados, com mesmo cartão (ou ambos Pix), mesmo valor, mesma parcela quando houver, e: mesmo
  dia, ou até 3 dias de diferença com estabelecimento ou nome compatível. Lançamentos idênticos entre
  si contam como um grupo, ligado um a um até onde houver par.
- **FR-002a**: Para compra parcelada, cair na mesma fatura vale como "data próxima", porque a data
  informada pode ser a da compra ou a da cobrança da parcela.
- **FR-003**: Se ambos tiverem estabelecimentos conhecidos e diferentes, o sistema NÃO DEVE ligar
  automaticamente.
- **FR-004**: O que não cumprir FR-002, mas tiver mesmo valor e data próxima, DEVE ir para revisão.
  Para cobrança de assinatura, a janela é de 5 dias, e valor até 20% diferente também vai para
  revisão se o nome for compatível. Cobrança de assinatura só é ligada sem perguntar quando o nome
  também for compatível.
- **FR-005**: Dentro de uma mesma importação ou sincronização, cada lançamento DEVE corresponder a no
  máximo uma parcela e cada parcela a no máximo um lançamento.
- **FR-006**: Para parcelas, o sistema DEVE tolerar diferença de até 1 centavo por parcela da compra.
- **FR-007**: Ligar NÃO DEVE alterar nenhum dado visível da compra existente; o nome original do banco
  DEVE ficar guardado à parte. Reconhecer uma compra como cobrança de assinatura só registra o
  vínculo entre as duas.
- **FR-008**: O sistema DEVE lembrar cada decisão (ligada, nova, ignorada, excluída) e não perguntar
  nem recriar de novo.
- **FR-009**: A ligação DEVE sobreviver à edição de valor, data, cartão ou parcelas da compra.
- **FR-010**: A geração de assinatura DEVE reconhecer cobrança já existente no mês, e excluir uma
  cobrança gerada NÃO DEVE fazê-la reaparecer.
- **FR-011**: Itens pendentes de revisão NÃO DEVEM entrar em fatura, saldo ou estatística.
- **FR-012**: O resultado DEVE informar quantos lançamentos foram reconhecidos, criados, ignorados e
  ficaram em dúvida.
- **FR-013**: Usuários DEVEM poder desfazer uma importação ou sincronização inteira.
- **FR-014**: A migração NÃO DEVE alterar compras existentes. Possíveis duplicatas antigas DEVEM ser
  oferecidas para revisão, nunca unidas automaticamente; ao unir, o usuário escolhe qual fica.

**Estabelecimentos**

- **FR-034**: Lançamentos externos DEVEM usar os padrões de reconhecimento existentes (FR-033 da 001)
  sobre o nome original.
- **FR-035**: O sistema NÃO DEVE criar estabelecimento nem padrão sem confirmação; para loja sem
  cadastro, DEVE sugerir a criação com nome e padrão editáveis.
- **FR-036**: Antes de salvar um padrão sugerido, o sistema DEVE mostrar quantas compras antigas serão
  associadas, e NÃO DEVE sugerir padrão com menos de 4 letras ou só com termos genéricos.
- **FR-037**: O sistema NÃO DEVE trocar nem preencher o estabelecimento de uma compra em que o usuário
  o definiu ou removeu.
- **FR-038**: O sistema NÃO DEVE sugerir estabelecimento para Pix, porque o recebedor pode ser uma
  pessoa.

**Conexão**

- **FR-015**: A integração DEVE vir desligada, ser opcional e poder ser desconectada sem perder
  compras.
- **FR-016**: As credenciais DEVEM ficar só no armazenamento seguro do dispositivo e fora de backup,
  registros de erro e telas (exibidas mascaradas).
- **FR-017**: O usuário DEVE confirmar a associação de cada conta a um cartão; uma conta só pode ser
  associada a um cartão, e um cartão a uma conta.
- **FR-018**: O usuário DEVE escolher a data inicial; o padrão é o começo da fatura aberta.
- **FR-019**: O sistema DEVE avisar quando a autorização vencer e explicar como renovar.

**Sincronização**

- **FR-020**: O sistema DEVE sincronizar ao abrir, no máximo uma vez a cada 12 horas, e quando o
  usuário pedir, sem bloquear o uso.
- **FR-021**: Sincronizar duas vezes sem novidade NÃO DEVE mudar nada.
- **FR-022**: O sistema DEVE reunir parcelas da mesma compra em uma só, na data original, sem criar
  em duplicidade parcelas futuras que o app já prevê.
- **FR-023**: Pagamento de fatura NÃO DEVE virar compra nem entrada.
- **FR-024**: A sincronização NÃO DEVE apagar compras; ausência em 3 sincronizações bem-sucedidas, em
  pelo menos 7 dias, DEVE gerar um aviso para o usuário decidir.
- **FR-025**: Lançamentos anteriores à data inicial NÃO DEVEM criar compras nem alterar faturas pagas.
- **FR-026**: A sincronização DEVE ser tudo ou nada por conta.
- **FR-027**: Compras trazidas DEVEM ser identificáveis como vindas do banco.

**Melhorias e conta corrente**

- **FR-028**: O sistema DEVE mostrar se o total da fatura confere com o do banco, quando disponível.
- **FR-029**: Quando o estabelecimento não tiver categoria padrão (FR-056 da 001), o sistema DEVE
  sugerir uma pelo histórico, sem trocar uma categoria escolhida pelo usuário.
- **FR-030**: O sistema DEVE sugerir, sem aplicar sozinho, novo valor de assinatura e pagamento de
  fatura.
- **FR-031**: Exceto Pix enviado reconhecido por FR-002, todo movimento da conta corrente DEVE
  passar por revisão.
- **FR-032**: O sistema NÃO DEVE guardar CPF, CNPJ, agência ou conta de terceiros.
- **FR-033**: Backups anteriores DEVEM continuar restauráveis, e os novos DEVEM incluir ligações,
  decisões e associações.

### Key Entities

- **Lançamento externo**: o que uma fonte informou (data, valor, nome original, parcela, situação) e
  a decisão tomada sobre ele. Liga-se a uma parcela de uma compra.
- **Conexão**: acesso a um banco, com situação e última sincronização. Não contém credenciais.
- **Associação de conta**: qual conta do banco corresponde a qual cartão do app e a data inicial.
- **Sincronização**: uma execução, com resultado e o que criou, para poder ser desfeita.
- **Compra** e **Parcela** (existentes): ganham "Open Finance" como origem possível.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Em um mês com compras manuais, assinaturas, CSV e Open Finance, zero compras duplicadas
  sem que o usuário tenha sido perguntado.
- **SC-002**: Zero compras reais escondidas por ligação automática errada no mesmo mês.
- **SC-003**: No máximo 10% dos lançamentos exigem revisão a partir do segundo mês.
- **SC-004**: Resolver uma dúvida leva até 10 segundos.
- **SC-005**: Repetir a mesma importação ou sincronização muda zero valores.
- **SC-006**: Com a integração desligada, saldo, faturas e estatísticas são idênticos aos de antes.
- **SC-007**: O total de uma fatura fechada e sincronizada desde o início do ciclo bate com o do
  banco, ou o app mostra a diferença.
- **SC-008**: 100% das edições do usuário permanecem após sincronizar.

## Assumptions

- **A confirmar em /speckit-clarify**: a data inicial padrão é o começo da fatura aberta, para não
  mexer em histórico pago.
- **A confirmar em /speckit-clarify**: compras novas sem nenhum parecido entram direto, marcadas como
  vindas do banco; só dúvidas pedem ação.
- **A confirmar em /speckit-clarify**: a conta corrente (US6) faz parte desta feature, por último.
- Os limites de 3 dias, 5 dias e 20% são pontos de partida, a ajustar com dados reais.
- O usuário usa o acesso pessoal da Pluggy aos próprios dados; não há uso por terceiros.
- Os dados do banco costumam ser atualizados uma vez por dia; não há expectativa de tempo real.
- Antes do plano técnico, um teste com dados reais (fora do repositório) valida os pontos marcados
  como "não confirmado" na análise de impacto.
- Fora de escopo: caixa de entrada MCP (feature seguinte, que reutiliza a conciliação),
  investimentos, empréstimos, iniciar pagamentos e novas formas de pagamento além de Pix e cartão.
