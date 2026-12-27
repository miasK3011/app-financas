# Data Model: Conciliação de lançamentos

Duas tabelas novas. Nenhuma coluna existente muda.

## `lancamentos_externos`

| Campo | Tipo | Regra |
|---|---|---|
| `id` | text PK | UUID |
| `fonte` | text | `CSV_IMPORT` ou `ASSINATURA` |
| `chave` | text | Estável por fonte; ver `entryKey` em [reconciliation](./contracts/reconciliation.md) |
| `loteImportacaoId` | text FK, nulo | Obrigatório em `CSV_IMPORT` |
| `assinaturaId` | text FK, nulo | Obrigatório em `ASSINATURA` |
| `cartaoId` | text FK, nulo | Nulo = Pix |
| `descricaoOriginal` | text | Como veio da fonte |
| `valor` | integer | Centavos **desta parcela**, com sinal |
| `data` | timestamp | Como veio da fonte |
| `parcelaNumero`, `parcelasTotal` | integer | 1 e 1 quando à vista |
| `decisao` | text | Ver estados |
| `compraId` | text FK, nulo | Preenchido em `LIGADO` e `CRIADO` |
| `numeroParcela` | integer, nulo | Parcela correspondente |
| `criadoEm`, `decididoEm` | timestamp | `decididoEm` nulo enquanto `PENDENTE` |

**Índices**: único em `(fonte, chave)`; simples em `compraId`, `loteImportacaoId` e `decisao`.

### Estados de `decisao`

```text
             ┌─> LIGADO ───┐
(recebido) ──┼─> CRIADO ───┼─> EXCLUIDO   (usuário excluiu a compra)
             └─> PENDENTE ─┼─> LIGADO     "É a mesma"
                           ├─> CRIADO     "São diferentes"
                           └─> IGNORADO   "Ignorar"
```

- `EXCLUIDO` e `IGNORADO` são finais: a mesma chave não recria nem pergunta.
- Desfazer apaga as linhas do lote, então importar de novo recomeça do zero.

## `duplicatas_descartadas`

| Campo | Tipo | Regra |
|---|---|---|
| `compraAId`, `compraBId` | text FK | PK composta, sempre `compraAId < compraBId` |
| `criadoEm` | timestamp | |

## Efeito nas operações existentes

| Operação | Regra nova |
|---|---|
| Editar compra | Nada: a ligação usa `compraId` e o número da parcela |
| Excluir compra | Lançamentos viram `EXCLUIDO`, com `compraId` nulo. Se for cobrança de assinatura sem lançamento, cria um `EXCLUIDO`. Remove pares descartados |
| Excluir cartão | Apaga os lançamentos CSV do cartão. Os de assinatura ligados a compras dele viram `EXCLUIDO` com `cartaoId` nulo |
| Desfazer importação | Apaga os lançamentos do lote. Assinatura ligada a uma compra removida também perde o lançamento, para a cobrança ser gerada de novo |
| Restaurar backup | Limpa e recria as duas tabelas junto das outras 17 |

O código não ativa `foreign_keys`, então essas regras ficam nos repositórios, dentro da mesma
transação da operação.

## Campos existentes com uso ampliado

- `compras.assinaturaId`: passa a indicar "é cobrança desta assinatura" para qualquer `origem`.
- `lotes_importacao.linhasImportadas`: passa a contar só compras criadas. As demais contagens são
  calculadas de `lancamentos_externos`.
