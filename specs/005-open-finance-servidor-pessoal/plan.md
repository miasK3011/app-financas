# Implementation Plan: Open Finance pelo servidor pessoal

**Branch**: `005-open-finance-servidor-pessoal` | **Date**: 2026-12-26 | **Spec**: [spec.md](./spec.md)

## Summary

Um servidor pequeno, publicado pela própria pessoa na Cloudflare, guarda a credencial da Pluggy e
repassa ao app só os campos necessários, sem armazenar nada. O app decide tudo: reconhece o que já
recebeu, junta parcelas e usa o conciliador da 004.

```text
Banco ──(1x por dia)──> Pluggy <──credencial── Servidor pessoal <──chave do app── App (SQLite)
                                               não guarda dados                  única fonte da verdade
```

## Technical Context

**Language/Version**: TypeScript ~6.0 (strict); app em Expo SDK 58; servidor em Cloudflare Workers.

**Primary Dependencies**: app + `expo-secure-store` (única nova, incluída no Expo Go). Servidor:
nenhuma em produção; `wrangler` só para desenvolver e publicar.

**Storage**: SQLite local, migration `0005` aditiva. Servidor sem armazenamento.

**Testing**: Jest para domínio, repositórios (SQLite em memória, já existente) e servidor (com a
Pluggy simulada). Sonda com dados reais, fora do repositório.

**Target Platform**: Android; Workers no plano gratuito.

**Performance Goals**: abrir o app não espera a rede; uma página de 500 transações dentro de 10 ms de
CPU no servidor.

**Constraints**: tudo ou nada por conta; nenhum dado financeiro ou segredo em log, backup ou
repositório; app igual ao de hoje com a integração desligada.

**Scale/Scope**: 1 servidor com 3 rotas, 1 módulo de domínio, 2 repositórios, 4 telas novas.

## Constitution Check

| Princípio | Avaliação | Status |
|---|---|---|
| I. Offline-First | A v2.0.0 exigia **toda** credencial no celular, o que impede o servidor. A emenda 2.1.0, nesta branch, permite a credencial da Pluggy no servidor pessoal, que não guarda dados | ✅ com a emenda |
| II. Stack fixa | Nenhum concorrente de UI, ORM ou banco | ✅ |
| III. Android-only | Nada de iOS | ✅ |
| IV. Integridade | Migration aditiva; dúvida pergunta; nunca apaga; desfazer funciona | ✅ |
| V. YAGNI | US5, US6 e MCP fora; servidor sem banco nem webhooks | ✅ |

**Re-check pós-design**: ✅.

## Segurança

| Ameaça | Proteção |
|---|---|
| Alguém descobre o endereço | Chave de 256 bits; sem ela, nem a Pluggy é chamada |
| Celular perdido | Trocar `APP_TOKEN` na Cloudflare corta o acesso |
| Conta Cloudflare invadida | Dá acesso de leitura aos dados na Pluggy. O guia pede verificação em duas etapas; revogar no Pluggy Passport encerra |
| Dados de terceiros | Lista permitida de campos no servidor |
| Segredo no repositório público | `.dev.vars*` no `.gitignore`, com exceção para o exemplo vazio |

## Project Structure

```text
server/                                # NOVO, pacote isolado
├── package.json, wrangler.jsonc       # observability desligado; tipos conferidos pelo tsc da raiz
├── .dev.vars.example                  # nomes dos segredos, sem valores
├── README.md                          # guia de configuração
├── src/{index,auth,errors,pluggy,mapping,contract}.ts
└── scripts/{probe,summarize}.ts       # sonda: imprime só a forma dos dados

src/
├── domain/openFinance/{types,bankDay,classifyTransaction,matchKnownEntries,groupInstallments,shouldWarnMissing}.ts
├── domain/installments/anchorInstallment.ts   # troca as checagens de origem CSV_IMPORT
├── services/personalServer.ts         # chamadas, tempo limite e erros
├── repositories/{serverCredentials,openFinanceRepository}.ts
├── repositories/{externalEntries,backup,cards,purchases}Repository.ts   # alterados
├── hooks/useOpenFinance.ts
└── app/open-finance/{index,servidor,banco,cartoes}.tsx

tests/unit/{server,domain/openFinance,repositories}/
```

## Ordem de entrega

1. **Servidor e sonda.** Publicar, testar a chave e rodar a sonda. *Depende do usuário: acesso à
   Pluggy e conta Cloudflare.*
2. **Ajustar R7 a R9** com a resposta da sonda.
3. Domínio e testes.
4. Migration, backup e exclusões.
5. Prévia das telas → aprovação.
6. US3: configurar, conectar e associar.
7. US4: sincronizar, revisar, desfazer.
8. Guia para leigos e botão de publicação.

As etapas 6 e 7 vão na mesma versão. O código das etapas 1, 3 e 4 pode ser escrito e testado com dados
simulados antes da sonda; **a sincronização não vai para uso real antes dela**.

## Riscos

| Risco | Ação |
|---|---|
| A sonda contradiz R7 a R9 | Por isso vem antes; só o domínio muda |
| 10 ms de CPU não bastam | Medir na etapa 1; reduzir o período por chamada |
| Segredo da Pluggy vence em 180 dias | Erro próprio com instruções |
| Banco do usuário fora do Open Finance da Pluggy | Aparece na etapa 1, antes de investir nas telas |

## Complexity Tracking

| Desvio | Por quê | Alternativa rejeitada |
|---|---|---|
| Segundo pacote no repositório | O segredo não pode ficar no app | Conexão direta: a Pluggy a desaconselha |
