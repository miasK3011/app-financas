# Implementation Plan: Conciliação de lançamentos (US1 e US2)

**Branch**: `004-open-finance-conciliacao` | **Date**: 2026-12-26 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/004-open-finance-conciliacao/spec.md`

## Summary

Tudo que entra no app por CSV ou assinatura passa por um conciliador antes de virar compra. O
conciliador é uma função pura que classifica cada lançamento em **já conhecido**, **ligado**,
**novo** ou **em dúvida**. A decisão fica gravada em `lancamentos_externos`, o que torna a importação
repetível, permite desfazê-la e impede que o que foi excluído volte.

- **US1**: conciliador, `importCsv` atômico e geração de assinatura pelo mesmo caminho. Corrige E1 a
  E4 da [análise de impacto](./analise-impacto.md) e a issue #12.
- **US2**: tela Revisar, desfazer importação, busca de duplicatas antigas e sugestão de
  estabelecimento a partir do nome original.

**Fora deste plano**: US3 a US6 (Pluggy) e MCP. O tipo de conexão com a Pluggy segue em aberto, e
nada aqui depende dele.

## Technical Context

**Language/Version**: TypeScript ~6.0 (strict), Expo SDK 58 (managed workflow).

**Primary Dependencies**: as existentes (`expo-router`, Tamagui, Drizzle, `date-fns`, `papaparse`).
Nenhuma nova.

**Storage**: SQLite local. Uma migration aditiva: duas tabelas novas, nenhuma coluna alterada.

**Testing**: Jest para `src/domain/reconciliation/**`; migration aplicada sobre um banco com dados
fora do app; telas validadas no aparelho pelo [quickstart](./quickstart.md).

**Target Platform**: Android.

**Project Type**: Mobile app (projeto Expo único).

**Performance Goals**: importar 200 linhas contra 5.000 parcelas em até 2 s no aparelho.

**Constraints**: offline; importação tudo ou nada; nenhum dado do usuário alterado sem confirmação.

**Scale/Scope**: 1 módulo de domínio, 1 repositório novo, 5 repositórios alterados, 3 telas novas e
3 alteradas.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Princípio (v2.0.0) | Avaliação | Status |
|---|---|---|
| I. Offline-First | Nenhum uso de rede | ✅ |
| II. Stack fixa | Nenhuma dependência nova | ✅ |
| III. Android-only | Nada específico de iOS | ✅ |
| IV. Integridade dos dados | Migration aditiva; backup inclui as tabelas novas e lê os antigos; dúvida sempre pergunta; importação pode ser desfeita | ✅ |
| V. YAGNI | Só o necessário para CSV e assinatura; tabelas de conexão e sincronização ficam para a US3 | ✅ |

**Re-check pós-design**: ✅ sem violações.

## Project Structure

### Documentation (this feature)

```text
specs/004-open-finance-conciliacao/
├── spec.md
├── analise-impacto.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── reconciliation.md     # regras e funções puras
│   └── import-and-review.md  # repositórios e telas
├── checklists/requirements.md
└── tasks.md                  # /speckit-tasks
```

### Source Code (repository root)

```text
src/
├── domain/
│   ├── reconciliation/                 # NOVO
│   │   ├── types.ts
│   │   ├── normalizeDescription.ts     # nome comparável + isNameCompatible
│   │   ├── entryKey.ts                 # chave estável de cada linha
│   │   ├── scoreMatch.ts               # FORTE | FRACO | null para um par
│   │   ├── reconcile.ts                # decide o lote inteiro
│   │   ├── findExistingDuplicates.ts   # duplicatas anteriores à feature
│   │   └── planUndo.ts                 # o que desfazer remove, mantém ou avisa
│   ├── establishmentMatching/suggestLearnablePattern.ts  # NOVO: padrão seguro ou nada
│   ├── statistics/subscriptionsShare.ts  # usa assinaturaId em vez de origem
│   └── backup/serializeBackup.ts         # + 2 tabelas, com padrão vazio
├── repositories/
│   ├── externalEntriesRepository.ts    # NOVO: candidatos, decisões, revisão, desfazer
│   ├── purchasesRepository.ts          # inserção reutilizável na transação; deletePurchase
│   ├── csvImportRepository.ts          # concilia e grava numa transação
│   ├── subscriptionsRepository.ts      # concilia e serializa a geração
│   ├── cardsRepository.ts              # deleteCard limpa as tabelas novas
│   ├── statisticsRepository.ts         # expõe assinaturaId
│   └── backupRepository.ts             # exporta e restaura as tabelas novas
├── hooks/useReviewItems.ts             # NOVO
├── db/schema.ts + migrations/          # + 2 tabelas
└── app/
    ├── _layout.tsx                     # registra as rotas
    ├── conciliacao/revisar.tsx         # NOVO
    ├── conciliacao/importacoes.tsx     # NOVO: histórico e desfazer
    ├── conciliacao/duplicatas.tsx      # NOVO: duplicatas antigas
    ├── cartao/importar-csv/resultado.tsx  # reconhecidas, novas, em dúvida, ignoradas
    ├── compra/[compraId].tsx           # texto ao excluir cobrança de assinatura
    └── (tabs)/mais/index.tsx           # itens Revisar e Importações

tests/unit/domain/reconciliation/       # NOVO
```

**Structure Decision**: segue o padrão do projeto, com regra em função pura e repositório só para
consulta e escrita. As telas novas ficam no stack raiz porque são abertas de mais de uma aba, o que
evita o bug de navegação cruzada já corrigido nos PRs #13 e #14.

## Ordem de entrega

1. Domínio e testes, sem efeito no app.
2. Migration, backup e exclusões.
3. CSV pelo conciliador (US1).
4. Assinaturas pelo conciliador (US1, fecha a #12).
5. Revisar e desfazer (US2).
6. Duplicatas antigas (US2).

As etapas 3 e 5 vão na mesma versão: sem a tela Revisar, um item em dúvida ficaria invisível.

## Dependências e riscos

- **Branch `feat/cartao-branding`**: já mesclada na `main` (PR #27). A migration desta feature é a
  `0004`.
- **Prévia visual**: as três telas novas e o resultado da importação passam por prévia HTML aprovada
  antes de serem implementadas.
- **Data das parcelas 2 em diante no CSV do Nubank**: não confirmada; ver R4 em
  [research.md](./research.md).

## Complexity Tracking

Sem violações da constituição.
