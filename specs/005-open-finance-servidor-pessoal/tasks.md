# Tasks: Open Finance pelo servidor pessoal

**Input**: [plan.md](./plan.md), [research.md](./research.md), [data-model.md](./data-model.md),
[contracts/](./contracts/)

`[P]` = pode ser feita em paralelo. Histórias US3 e US4 são as da spec 004.

## Phase 1: Servidor e sonda

- [X] T001 Criar o pacote isolado em `server/` (`package.json`, `wrangler.jsonc` com logs desligados, `.dev.vars.example`) e ignorar `.dev.vars*` em `.gitignore`
- [X] T002 Implementar chave do app, cliente da Pluggy, seleção de campos e rotas em `server/src/`, conforme `contracts/server-api.md`
- [X] T003 Cobrir os casos obrigatórios do contrato em `tests/unit/server/server.test.ts`
- [X] T004 Criar a sonda em `server/scripts/probe.ts` e `server/scripts/summarize.ts`, com teste de que nenhum dado é impresso
- [X] T005 Escrever o guia em `server/README.md`
- [X] T006 **Usuário**: rodar a sonda com o próprio acesso à Pluggy
- [X] T006a **Usuário**: rodar a segunda versão da sonda
- [X] T007 Registrar as respostas em `research.md` (R7 a R10) e ajustar as regras

## Phase 2: Base (bloqueia US3 e US4)

- [X] T008 [P] Criar `anchorInstallment` em `src/domain/installments/` e usá-la nas checagens de `CSV_IMPORT` em `purchasesRepository`, `cardsRepository` e `externalEntriesRepository`
- [X] T009 [P] Criar `bankDay`, `classifyTransaction` e `shouldWarnMissing` em `src/domain/openFinance/`, com testes
- [X] T010 [P] Criar `groupInstallments` em `src/domain/openFinance/`, com testes
- [X] T011 Criar `matchKnownEntries` em `src/domain/openFinance/`, com testes
- [X] T012 Migration `0005` em `src/db/schema.ts`, conforme `data-model.md`, verificada em SQLite temporário
- [X] T013 Incluir tabelas, colunas e origem nova no backup, aceitando backups antigos

## Phase 3: US3 — Conectar o banco

- [X] T014 Montar a prévia HTML das quatro telas em `design/open-finance/preview.html` e obter aprovação
- [X] T015 Instalar `expo-secure-store` e criar `src/repositories/serverCredentials.ts`
- [X] T016 Criar `src/services/personalServer.ts`, com tempo limite e erros do contrato
- [X] T017 Criar conexões e associações em `src/repositories/openFinanceRepository.ts`; tratar arquivamento de cartão (a exclusão já foi feita com a T012)
- [X] T018 Criar as telas em `src/app/open-finance/` e o item em Mais

## Phase 4: US4 — Compras chegam sozinhas

- [X] T019 Implementar `syncAll` numa transação por conta, conforme `contracts/sync.md`, com testes em SQLite
- [X] T020 Implementar `undoSync` e `bringBack`, com testes
- [X] T021 Mostrar mudanças e ausências em Revisar, e sincronizações em Importações
- [X] T022 Sincronizar ao abrir, depois das assinaturas, e pelo botão
- [X] T023 Mostrar "Veio do banco" no detalhe da compra

## Phase 5: Final

- [X] T024 Validar os cenários do `quickstart.md` no aparelho *(2027-01-02: confirmado pelo usuário em uso diário no aparelho, com valores batendo com as faturas; não foi um roteiro cenário a cenário)*
- [ ] T025 Completar o guia para leigos e testar o botão "Deploy to Cloudflare"
- [X] T026 Mostrar a compra parcelada no dia original, e não no da cobrança (`compras.data_ancora`, migração 0006), corrigindo as que já entraram (R8, atualização 2027-01-02)
- [ ] T027 Conferir T026 no aparelho, com as compras parceladas do segundo banco
- [X] T028 Juntar parcelas quando o banco corta o nome da 2ª em diante, e apontar em "Possíveis duplicatas" as compras que já entraram em dobro

## Dependências

T006 → T007 → T010, T011 e T019. T008, T009, T012 e T013 não dependem da sonda. T014 antes de T018.
US3 e US4 vão na mesma versão.
