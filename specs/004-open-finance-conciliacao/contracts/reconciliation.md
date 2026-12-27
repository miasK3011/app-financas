# Contrato: `domain/reconciliation`

Funções puras: não acessam banco nem relógio.

```ts
type EntrySource = 'CSV_IMPORT' | 'ASSINATURA';

type IncomingEntry = {
  chave: string;
  fonte: EntrySource;
  cartaoId: string | null; // null = Pix
  descricao: string;
  estabelecimentoId: string | null; // resolvido pelos padrões existentes
  valor: number; // centavos desta parcela, com sinal
  data: Date;
  assinaturaId: string | null; // só na fonte ASSINATURA
  parcelaNumero: number;
  parcelasTotal: number;
  faturaPeriodo: { year: number; month: number } | null;
};

/** Uma parcela já gravada, com os dados da compra. */
type Candidate = {
  compraId: string;
  numeroParcela: number;
  cartaoId: string | null;
  descricao: string;
  estabelecimentoId: string | null;
  valor: number;
  dataCompra: Date;
  parcelasTotal: number;
  faturaPeriodo: { year: number; month: number } | null;
  assinaturaId: string | null;
  /** Chaves da mesma fonte já ligadas a esta parcela. */
  chavesLigadas: string[];
  criadoEm: Date;
};

type Outcome =
  | { tipo: 'JA_CONHECIDO'; chave: string }
  | { tipo: 'LIGAR'; chave: string; compraId: string; numeroParcela: number }
  | { tipo: 'CRIAR'; chave: string }
  | { tipo: 'REVISAR'; chave: string };

function reconcile(entries: IncomingEntry[], candidates: Candidate[], known: Set<string>): Outcome[];
function scoreMatch(entry: IncomingEntry, candidate: Candidate): 'EXATO' | 'FORTE' | 'FRACO' | null;
```

## `entryKey`

- CSV: `cartaoId | AAAA-MM-DD | valor | k/N | título normalizado | posição`.
- Assinatura: `assinaturaId:AAAA-MM`.
- Posição: 1, 2, 3… entre linhas iguais do mesmo arquivo.

## `scoreMatch`

Pré-requisitos, senão `null`: mesmo cartão (ou ambos Pix), mesmo sinal, mesmo `k/N`. Uma cobrança já
ligada a **outra** assinatura também é `null` para a fonte `ASSINATURA`.

| Termo | Definição |
|---|---|
| Valor igual | Exato à vista; até `N` centavos de diferença em compra de `N` parcelas |
| Mesmo dia | Dia da entrada = dia de `dataCompra`, no fuso do aparelho |
| Próximo | Até 3 dias; em parcelas, também a mesma fatura |
| Conflito | Os dois estabelecimentos são conhecidos e diferentes |

- **EXATO**: valor igual, sem conflito, mesmo dia e nome compatível.
- **FORTE**: valor igual, sem conflito, e próximo com nome compatível, **ou** mesmo dia sem nome
  compatível quando nenhum dos lados é assinatura.
- **FRACO**: valor igual e próximo, sem cumprir os anteriores.
- **FRACO, assinatura** (um dos lados é cobrança de assinatura): até 5 dias, com valor igual, ou com
  valor até 20% diferente e nome compatível.

## `reconcile`

1. Chave em `known` → `JA_CONHECIDO`.
2. Parcela já ligada a uma chave da mesma fonte: se a chave está no lote atual, não é candidata; se
   está ausente, só vale como FRACO e no mesmo dia (ou na mesma fatura, se parcelada).
3. Agrupa entradas idênticas (cartão, dia, valor, nome normalizado, parcela, assinatura) e candidatas
   idênticas.
4. Primeiro com EXATO, depois com EXATO ou FORTE: um grupo de entradas com um único grupo candidato,
   e vice-versa → liga aos pares, em ordem de criação, até acabar o menor.
5. Sobra com alguma candidata livre → `REVISAR`.
6. Resto → `CRIAR`.

A ordem das entradas não muda o resultado, exceto entre linhas idênticas.

## `findExistingDuplicates(purchases, dismissed)`

Pares de compras com origem ou lote diferente, mesmo cartão, mesmo sinal e `parcelasTotal`, em que ao
menos uma parcela de mesmo número pontua. Exclui pares descartados, compras do mesmo lote e duas
cobranças de assinatura. Entre dois CSVs, compras à vista precisam ser do mesmo dia, porque o banco
informa a data exata.

## `planUndo(batch)`

Devolve `{ remover, soltar, comAlteracoes }`. `comAlteracoes` traz o motivo: `EDITADA`, `DIVIDIDA`,
`REEMBOLSO` ou `USADA_EM_OUTRA_IMPORTACAO`.

## Casos obrigatórios de teste

| Caso | Resultado |
|---|---|
| Assinatura dia 5 e CSV "NETFLIX.COM" dia 6, mesmo valor | LIGAR |
| CSV primeiro, assinatura depois | LIGAR |
| "4/10" importada, chega "5/10" com data da cobrança | LIGAR na parcela 5 |
| O mesmo, com data da compra original | LIGAR na parcela 5 |
| Mesmo arquivo duas vezes | JA_CONHECIDO em tudo |
| Duas linhas de R$ 8,00 iguais e uma no app | LIGAR + CRIAR |
| Mesmo valor, 2 dias, nome sem relação | REVISAR |
| Mesmo valor e dia, estabelecimentos diferentes | REVISAR |
| Um lançamento e duas compras possíveis com nomes diferentes | REVISAR |
| R$ 100 em 3x com centavos em parcelas diferentes | LIGAR |
| Estorno de -15,50 e cobrança de +15,50 no mesmo dia | Nunca ligados entre si |
| Título alterado pelo banco após a primeira importação | REVISAR, não CRIAR |
| Assinatura de 39,90 cobrada a 44,90, nome compatível | REVISAR |
| Item excluído ou ignorado antes | JA_CONHECIDO |
| Duas assinaturas de mesmo preço e dia, com nomes no arquivo | Cada uma na sua |
| Segunda assinatura gerada com a primeira já cobrada no mesmo dia e valor | CRIAR |
| Mesmo café nos dias 30 e 1, em faturas diferentes | CRIAR no segundo arquivo |

## `suggestLearnablePattern(descricaoOriginal): string | null`

Em `domain/establishmentMatching`. O resultado é sempre um trecho do nome original, para casar por
"contém". `null` quando sobra menos de 4 letras ou só termos genéricos.

| Entrada | Saída |
|---|---|
| `PG *PADARIA DO ZE` | `PADARIA DO ZE` |
| `UBER *38220SP` | `UBER` |
| `MP *LOJA`, `PG *`, `MERCADO` | `null` |
