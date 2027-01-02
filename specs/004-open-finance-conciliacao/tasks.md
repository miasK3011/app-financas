# Tasks: Conciliação de lançamentos (US1 e US2)

**Input**: Design documents from `/specs/004-open-finance-conciliacao/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md),
[data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: para a lógica pura de `src/domain/**`, no padrão do projeto. Telas são validadas no aparelho.

**Escopo**: US3 a US6 (Pluggy) ficam para outro plano.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: arquivo diferente, sem dependência de tarefa incompleta
- **[Story]**: US1 ou US2

## Phase 1: Setup

- [X] T001 Confirmar a linha de base em `package.json`: `npx jest --testPathIgnorePatterns '/.claude/' '/node_modules/'`, `npx tsc --noEmit` e `npx eslint src tests` sem erros

## Phase 2: Foundational (bloqueia US1 e US2)

- [X] T002 [P] Criar os tipos `EntrySource`, `IncomingEntry`, `Candidate`, `Outcome` e `MatchScore` em `src/domain/reconciliation/types.ts`, conforme `contracts/reconciliation.md`
- [X] T003 [P] Criar `normalizeDescription` e `isNameCompatible` em `src/domain/reconciliation/normalizeDescription.ts` (sem acento, caixa, pontuação e prefixo de maquininha; contém com mínimo de 4 letras ou palavra comum não genérica)
- [X] T004 [P] Criar `csvEntryKeys` (posição entre linhas iguais) e `subscriptionEntryKey` (`assinaturaId:AAAA-MM`) em `src/domain/reconciliation/entryKey.ts`
- [X] T005 Criar `scoreMatch` em `src/domain/reconciliation/scoreMatch.ts` (EXATO, FORTE, FRACO ou null)
- [X] T006 Criar `reconcile` em `src/domain/reconciliation/reconcile.ts`, com grupos, duas passadas e regra de parcela já ligada
- [X] T007 Cobrir todos os "Casos obrigatórios de teste" do contrato em `tests/unit/domain/reconciliation.test.ts`
- [X] T008 Adicionar `lancamentos_externos` (índice único em `(fonte, chave)`; índices em `compraId`, `loteImportacaoId`, `decisao`) e `duplicatas_descartadas` (PK composta) em `src/db/schema.ts` e gerar a migration `0004` com `npm run db:generate`
- [X] T009 Aplicar as migrations 0000 a 0004 em um SQLite temporário com dados fictícios e conferir que as tabelas existentes não mudam
- [X] T010 Incluir as duas tabelas no backup, com `.default([])` e `schemaVersion` 1, em `src/domain/backup/serializeBackup.ts` e `src/repositories/backupRepository.ts`; testar backup antigo e novo em `tests/unit/domain/backup.test.ts`

**Checkpoint**: app igual ao de antes, com a base pronta.

## Phase 3: User Story 1 - Importar sem duplicar (P1) 🎯 MVP

**Goal**: CSV e assinaturas passam pelo conciliador.

**Independent Test**: quickstart, cenários 1 a 7.

- [X] T011 [US1] Separar de `createCardPurchase` e `createPixPurchase` uma inserção síncrona que recebe a transação, com estabelecimento, categoria e tags já resolvidos, em `src/repositories/purchasesRepository.ts`
- [X] T012 [US1] Criar em `src/repositories/externalEntriesRepository.ts` a leitura de candidatas por cartão ou Pix, das chaves conhecidas e a gravação de decisões dentro de uma transação
- [X] T013 [US1] Reescrever `importCsv` em `src/repositories/csvImportRepository.ts`: conciliar e gravar tudo numa transação, devolver o novo `ImportCsvResult` e não criar lote quando não houver novidade
- [X] T014 [US1] Fazer `generatePendingCharges` em `src/repositories/subscriptionsRepository.ts` conciliar cada cobrança, preencher `compras.assinaturaId` ao ligar e rodar uma chamada por vez
- [X] T015 [US1] Tratar `lancamentos_externos` e `duplicatas_descartadas` em `deletePurchase` (`src/repositories/purchasesRepository.ts`) e `deleteCard` (`src/repositories/cardsRepository.ts`), conforme `data-model.md`
- [X] T016 [P] [US1] Usar `assinaturaId` no lugar de `origem` em `src/domain/statistics/subscriptionsShare.ts`, `src/domain/statistics/types.ts` e `src/repositories/statisticsRepository.ts`, com teste em `tests/unit/domain/statistics.test.ts`
- [X] T017 [US1] Atualizar o texto ao excluir cobrança de assinatura em `src/app/compra/[compraId].tsx`

**Checkpoint**: issue #12 corrigida. Não publicar sem a Phase 4: itens em dúvida ficariam invisíveis.

## Phase 4: User Story 2 - Resolver dúvidas e desfazer (P1)

**Goal**: revisar, desfazer, tratar duplicatas antigas e sugerir estabelecimentos.

**Independent Test**: quickstart, cenários 8 a 12, 15 e 16.

- [X] T018 [P] [US2] Criar `planUndo` em `src/domain/reconciliation/planUndo.ts` com testes em `tests/unit/domain/reconciliation.test.ts`
- [X] T019 [P] [US2] Criar `findExistingDuplicates` em `src/domain/reconciliation/findExistingDuplicates.ts` com testes em `tests/unit/domain/reconciliation.test.ts`
- [X] T020 [P] [US2] Criar `suggestLearnablePattern` em `src/domain/establishmentMatching/suggestLearnablePattern.ts` com testes em `tests/unit/domain/establishmentMatching.test.ts`
- [X] T021 [US2] Montar a prévia HTML de Resultado, Revisar, Importações e Possíveis duplicatas em `design/conciliacao/preview.html` e obter aprovação do usuário
- [X] T022 [US2] Adicionar revisão, desfazer e duplicatas em `src/repositories/externalEntriesRepository.ts`, cada ação numa transação
- [X] T023 [US2] Adicionar `countPurchasesForPattern` e incluir `descricaoOriginal` na associação de compras antigas em `src/repositories/establishmentsRepository.ts`, respeitando `estabelecimentoManual`
- [X] T024 [US2] Mostrar novas, reconhecidas, em dúvida, ignoradas e lojas sem cadastro em `src/app/cartao/importar-csv/resultado.tsx`
- [X] T025 [US2] Criar `src/hooks/useReviewItems.ts` e a tela `src/app/conciliacao/revisar.tsx`, com a oferta de reconhecer o nome após "É a mesma"
- [X] T026 [US2] Criar `src/app/conciliacao/importacoes.tsx`, com desfazer e aviso das compras alteradas
- [X] T027 [US2] Criar `src/app/conciliacao/duplicatas.tsx`
- [X] T028 [US2] Registrar as rotas em `src/app/_layout.tsx` e os itens com contagem em `src/app/(tabs)/mais/index.tsx`

## Phase 5: Polish

- [X] T029 (parte automática feita em `tests/unit/repositories/reconciliation.test.ts`; falta o aparelho) Medir a importação de 200 linhas contra 5.000 parcelas em `tests/unit/domain/reconciliation.test.ts` e no aparelho (meta: 2 s) *(2027-01-02: encerrada sem medição; o usuário não percebe lentidão ao abrir nem ao navegar)*
- [X] T030 Validar no aparelho os 16 cenários de `specs/004-open-finance-conciliacao/quickstart.md` *(2027-01-02: confirmado pelo usuário em uso diário no aparelho, com valores batendo com as faturas; não foi um roteiro cenário a cenário)*
- [X] T031 [P] Anotar nas specs 001 (`contracts/csv-import.md`, `contracts/subscriptions.md`) que a feature 004 mudou a importação e a geração de cobranças

## Dependencies

- Phase 2 bloqueia tudo. T002 a T004 → T005 → T006 → T007. T008 → T009 e T010.
- US1: T011 e T012 → T013 e T014. T015 depende de T008.
- US2: T018 a T020 dependem só do domínio. T021 vem antes de T024 a T027.
- US1 e US2 vão na mesma versão.

## Parallel Example

- Domínio: T003 e T004 juntos; depois T018, T019 e T020.
- T016 é independente das demais tarefas da US1.

## Implementation Strategy

1. Domínio com testes (T001 a T007, T018 a T020): nenhum efeito no app.
2. Banco e backup (T008 a T010).
3. US1, em paralelo com a prévia das telas (T021).
4. US2 e validação no aparelho.
