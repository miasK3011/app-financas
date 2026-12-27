# Análise de impacto: Open Finance (Pluggy) sobre os dados existentes

**Data**: 2026-12-26 | **Spec**: [spec.md](./spec.md)

Base: leitura de `src/db/schema.ts`, repositórios e domínio na `main` (fa8ed60; revisado em 5ef0886) e da documentação da
Pluggy. Nada foi testado com uma conta real.

## 1. A diferença central

| | App | Pluggy |
|---|---|---|
| Unidade | `compras` (valor total) + N `parcelas` | Uma transação por parcela |
| Parcelas futuras | Criadas todas na hora da compra | Todas de uma vez **ou** uma por mês, conforme o banco |
| Fatura | Calculada pelo dia de fechamento do cartão | `billId`, só depois do vencimento |
| Identidade | UUID local | `id` que pode mudar |

Consequência: a ligação é com a **parcela**, não com a compra. Como `rebuildInstallments` apaga e
recria as parcelas com novos ids a cada edição, a chave da ligação é `(compraId, numero)`, nunca
`parcelas.id`.

## 2. Problemas que já existem hoje

| # | Problema | Evidência |
|---|---|---|
| E1 | Assinatura + CSV duplicam (issue #12) | `importCsv` cria toda linha sem consultar `compras` |
| E2 | CSV de meses seguidos duplica parcelas: "4/10" cria 4 a 10 e "5/10" cria 5 a 10 | Reproduzido com `nubankParser` + `splitInstallments` |
| E3 | Reimportar o mesmo arquivo duplica tudo | Mesma causa de E1 |
| E4 | Cobrança de assinatura excluída volta na próxima abertura, no mesmo mês | `deletePurchase` apaga a linha, que é o único registro usado por `pendingChargesFor` |
| E5 | Mês em que o app não foi aberto fica sem cobrança de assinatura | `pendingChargesFor` só olha o mês corrente |

E1, E3, E4 e E5 vêm de leitura do código. E5 não é corrigido pela US1; o Open Finance o ameniza.

## 3. Riscos da integração

### Duplicar ou esconder gasto

| # | Risco | Tratamento |
|---|---|---|
| R1 | O `id` da Pluggy muda se data, valor ou descrição mudarem, e ao reconectar o banco | `id` é só atalho; se não achar, reconciliar por conteúdo |
| R2 | Ligar errado dois gastos de mesmo valor esconde um deles | Só liga com candidato único e mais um sinal; resto vai para revisão |
| R3 | Parcelas sem identificador comum | Agrupar por cartão, loja, total de parcelas e data da 1ª; ambíguo vai para revisão |
| R4 | O total da compra não vem no Open Finance | Somar as parcelas ou estimar valor × N; tolerar centavos |
| R5 | A data das parcelas 2..N pode ser a da fatura, não a da compra | Nunca usar a data de parcela > 1 como `dataCompra` |
| R6 | Compra excluída no app voltaria | Guardar a decisão "excluída" mesmo sem a compra |

### Fatura errada

| # | Risco | Tratamento |
|---|---|---|
| R7 | `balanceCloseDate` é sempre nulo no Open Finance e o fechamento real varia | Manter o dia configurado; comparar quando `billId` aparecer |
| R8 | Data em UTC pode cair no dia anterior no Brasil | Função única de conversão. **Não confirmado** se `00:00Z` significa só o dia; testar |
| R9 | Trazer 12 meses cria faturas antigas já pagas (`ensureInvoice`) e muda o histórico | Data inicial, por padrão a fatura aberta |
| R10 | Taxas no resumo da fatura e também como transação | Usar só as transações |

### Saldo errado (conta corrente)

| # | Risco | Tratamento |
|---|---|---|
| R11 | Salário somado à `configuracoes_renda` conta duas vezes | Crédito nunca vira entrada sozinho |
| R12 | Pagamento de fatura contado além das compras | Ignorar no cartão; revisão na conta |
| R13 | Transferência própria e depósito em `reservas` parecem gasto | Revisão |
| R14 | `formaPagamento` só aceita PIX e CARTAO | Débito, boleto e TED ficam na revisão nesta feature |

### Sincronização

| # | Risco | Tratamento |
|---|---|---|
| R15 | Exclusões só são avisadas por webhook, que exige servidor | Aceitar a limitação: ausência gera aviso, nunca exclusão |
| R16 | Bancos podem omitir uma transação por 1 a 3 dias e devolvê-la com outro id | Aviso só após 3 sincronizações e 7 dias |
| R17 | Autorização vencida responde vazio | Checar a situação da conexão antes de interpretar ausência |
| R18 | A doc desaconselha segredo em app e ligar app direto ao endpoint de transações | Segredo do próprio usuário, no armazenamento seguro. É desvio consciente da recomendação |
| R19 | Geração de assinatura e sincronização rodam juntas na abertura | Executar em sequência, com chave única no banco |

### Privacidade

| # | Risco | Tratamento |
|---|---|---|
| R20 | Pix traz nome e CPF/CNPJ de terceiros | Descartar documentos e dados bancários ao receber |
| R21 | Repositório público | Fixtures anonimizadas; resposta real nunca é commitada |

## 4. Impacto em cada tabela

| Tabela | Mudança proposta |
|---|---|
| `compras` | Novo valor `OPEN_FINANCE` em `origem`. A coluna é texto sem restrição no banco, então não exige reescrever dados |
| `parcelas`, `faturas`, `cartoes`, `assinaturas`, `entradas_avulsas` | Nenhuma coluna alterada |
| `lotes_importacao` | Não reutilizar: exige `cartaoId`, `nomeArquivo` e formato CSV |
| **`conexoes_externas`** (nova) | Banco, situação, última sincronização. Sem credenciais |
| **`contas_externas`** (nova) | Conta externa ↔ `cartaoId`, data inicial |
| **`lancamentos_externos`** (nova) | Fonte, ids externos, dados originais, `compraId` + `numeroParcela`, decisão, lote ou sincronização |
| **`sincronizacoes`** (nova) | Início, fim, resultado, contagens |

A mudança só acrescenta tabelas: desligar a integração deixa o app como está hoje. O detalhamento
fica para `data-model.md`. **Atualização (plano da conciliação)**: US1 e US2 criam só
`lancamentos_externos` e `duplicatas_descartadas`; as outras três ficam para o plano da US3.

## 5. Armadilhas no código

1. **`origem === 'CSV_IMPORT'` decide a âncora das parcelas** em `purchasesRepository.ts` (linhas 86,
   175 e 540) e `cardsRepository.ts` (linha 92). Uma origem nova cairia na regra de compra manual: um
   parcelamento em andamento teria a parcela atual zerada para 1 e as datas deslocadas.
2. **`subscriptionsShare` e `pendingChargesFor` dependem de `origem = 'ASSINATURA'`**. Ao ligar uma
   compra a uma assinatura, elas precisam olhar `assinaturaId`.
3. **Backup**: `origem` é validada por lista fechada e as 17 tabelas são obrigatórias. As novas
   precisam de padrão vazio na leitura, e `restoreAll` precisa limpá-las. Versões antigas do app não
   lerão backups com a nova origem.
4. **`deletePurchase` e `deleteCard`** precisam tratar as ligações. O código não ativa
   `foreign_keys`, então não se deve contar com o banco para isso.
5. **Criar várias compras não é atômico** em `importCsv`: uma falha no meio deixa importação parcial.

## 6. O que melhora no app

| Hoje | Com a conciliação e o Open Finance |
|---|---|
| CSV repete compras | Pode ser reimportado sem efeito |
| Assinatura usa valor fixo | Mostra o valor cobrado e sugere atualizar |
| Só estabelecimento com categoria padrão (FR-056 da 001) categoriza sozinho | Sugestão pelo histórico para os demais |
| Padrão de estabelecimento criado à mão | Aprendido quando o usuário confirma uma ligação |
| Fatura é só estimativa | Conferida com o total do banco |
| Fatura marcada como paga à mão | Sugestão quando o pagamento aparece |

## 7. A confirmar com dados reais, antes do plano

1. O segredo pessoal da Pluggy funciona direto do celular.
2. `date` em `00:00Z`: dia puro ou horário UTC.
3. Padrão de parcelas (todas de uma vez ou por mês) em cada banco usado.
4. Se `purchaseDate` vem preenchido no Open Finance.
5. Sinal e tipo de estorno e de pagamento de fatura.
6. Se cartão adicional ou virtual vem na mesma conta.

## Fontes

- [Transações](https://docs.pluggy.ai/en/docs/products/transactions.md)
- [Parcelas](https://docs.pluggy.ai/en/docs/products/credit-card-installments.md)
- [Ciclo da fatura](https://docs.pluggy.ai/en/docs/products/credit-card-statement-cycle.md)
- [Faturas](https://docs.pluggy.ai/en/docs/products/credit-card-bills.md)
- [Contas](https://docs.pluggy.ai/en/docs/products/accounts.md)
- [Listagem v2](https://docs.pluggy.ai/en/reference/transaction/transactions-list-by-cursor)
- [Uso pessoal](https://docs.pluggy.ai/en/docs/guides/meu-pluggy-personal-use.md)
- [Autenticação](https://docs.pluggy.ai/en/docs/reference/authentication.md)
