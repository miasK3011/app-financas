# Contrato: importação, revisão e desfazer

## Repositórios

```ts
// csvImportRepository
type ImportCsvResult = {
  loteId: string | null; // null = nada novo, nenhum lote criado
  totalLinhas: number;
  criadas: number;
  reconhecidas: number; // ligadas agora ou já conhecidas
  emDuvida: number;
  ignoradas: number; // linhas inválidas + itens ignorados ou excluídos antes
  skipped: SkippedRow[];
  lojasSemCadastro: { nome: string; compras: number }[];
};

// externalEntriesRepository
listReviewItems(): Promise<ReviewItem[]>; // lançamento + candidatas recalculadas na hora
countReviewItems(): Promise<number>;
resolveAsSame(entryId: string, compraId: string, numeroParcela: number, opts?: { usarValorDaFatura?: boolean }): Promise<void>;
resolveAsDifferent(entryId: string): Promise<void>;
ignoreEntry(entryId: string): Promise<void>;
listImportBatches(): Promise<ImportBatch[]>;
previewUndo(loteId: string): Promise<UndoPreview>; // plano + dados das compras alteradas
undoImport(loteId: string, mode: 'REMOVER_TUDO' | 'MANTER_ALTERADAS'): Promise<void>;
listExistingDuplicates(): Promise<DuplicateOffer[]>; // a mais completa primeiro
mergeDuplicates(keepId: string, removeId: string): Promise<void>;
dismissDuplicate(aId: string, bId: string): Promise<void>;

// establishmentsRepository
countPurchasesForPattern(texto: string): Promise<number>; // compras antigas que seriam associadas
```

- `importCsv`, cada `resolve*`, `undoImport` e `mergeDuplicates` são uma única transação.
- Importar um arquivo sem novidade não cria lote nem altera nada.
- `resolveAsDifferent` cria a compra pelo mesmo caminho da importação.
- Se a compra candidata sumir antes da decisão, a tela recarrega as opções em vez de falhar.
- `generatePendingCharges` roda uma vez por vez; uma segunda chamada espera a primeira.
- `mergeDuplicates` move os reembolsos para a compra mantida e recalcula a divisão. O restante da
  outra é descartado, e a tela mostra isso antes de confirmar.
- `usarValorDaFatura` só vale para cobrança de assinatura à vista: corrige aquela compra, nunca a
  assinatura.
- `resolveAsDifferent` descarta os pares com as candidatas mostradas, para "Possíveis duplicatas" não
  repetir a pergunta.
- **Faturas fora de ordem**: uma compra importada na parcela 5/10 também é candidata para as parcelas
  1 a 4, que ainda não existem. Ao ligar a 4/10, a compra passa a começar nela, com a data dessa
  linha. Desfazer essa importação devolve o tamanho anterior.
- Linha com valor zero ou parcela inválida entra em `skipped`; as demais são importadas.

## Telas

| Tela | Conteúdo | Vazio |
|---|---|---|
| **Resultado da importação** | Novas, Reconhecidas, Em dúvida, Ignoradas; botão "Revisar agora" se houver dúvida | "Nada novo neste arquivo" |
| **Revisar** (`/conciliacao/revisar`) | Um item por vez: "Veio da fatura" e "Já no app", com nome, valor, data, cartão e parcela. Ações: É a mesma, São diferentes, Ignorar | "Tudo revisado" |
| **Importações** (`/conciliacao/importacoes`) | Lista plana por data, com arquivo, cartão e contagens; ação Desfazer | "Nenhuma importação ainda" |
| **Possíveis duplicatas** (`/conciliacao/duplicatas`) | Pares, com escolha de qual manter ou "São diferentes" | "Nenhuma duplicata encontrada" |

- Mais → Dados ganha "Revisar lançamentos", com a contagem, e "Importações". "Possíveis duplicatas"
  abre a partir de Importações.
- Depois de "É a mesma", se a compra tem estabelecimento e o nome do banco ainda não o reconhece, a
  tela oferece "Reconhecer *PADARIA DO ZE* como Padaria", com texto editável e a contagem.
- O resultado da importação lista, uma vez por loja, as sem cadastro com sugestão de criação. O toque
  abre o cadastro já existente, preenchido. Pix não gera sugestão.
- Com várias candidatas, Revisar mostra todas para escolha.
- Listas são planas, com divisórias, sem cards, e os botões respondem no toque.
- Excluir cobrança de assinatura passa a dizer: "Esta cobrança não será gerada de novo neste mês. A
  assinatura continua ativa."
