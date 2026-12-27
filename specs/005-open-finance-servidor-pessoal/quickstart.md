# Quickstart / Validação

## Automático

```bash
npx jest --testPathIgnorePatterns '/.claude/' '/node_modules/'
npx tsc --noEmit && npx tsc --noEmit -p server
npx eslint src tests server/src
```

## Servidor e sonda (etapa 1)

Pré-requisitos: acesso à API ativado no Pluggy Passport, com um banco conectado, e conta na Cloudflare
com verificação em duas etapas. **Nunca colar credenciais em conversa, issue ou commit.**

| # | Passos | Esperado |
|---|---|---|
| 1 | Preencher `server/.dev.vars` e rodar `npm run probe` | Relatório sem nenhum valor, nome, data ou id |
| 2 | Publicar e chamar `/v1/status` sem chave | `401`, sem consulta à Pluggy |
| 3 | Chamar com a chave certa | `{ "versao": 1 }` |
| 4 | Conferir os logs na Cloudflare | Nenhuma chamada registrada |
| 5 | Medir o tempo de CPU de uma página cheia | Abaixo de 10 ms |

## No aparelho

Exportar um backup antes.

| # | US | Passos | Esperado |
|---|---|---|---|
| 6 | US3 | Atualizar o app sem configurar nada | Tudo igual; nenhuma chamada de rede nova |
| 7 | US3 | Informar endereço ou chave errados | Motivo claro; nada é salvo |
| 8 | US3 | Conectar um banco e associar um cartão | A associação continua após reabrir |
| 9 | US3 | Exportar backup e procurar o endereço e a chave | Não aparecem |
| 10 | US4 | Sincronizar com parte das compras já registradas | Nenhuma repetida; dúvidas em Revisar |
| 11 | US4 | Sincronizar de novo | Zero mudanças |
| 12 | US4 | Conferir uma compra parcelada | Uma compra só, nas faturas certas |
| 13 | US4 | Conferir o pagamento da fatura | Não virou compra |
| 14 | US4 | Excluir uma compra vinda do banco e sincronizar | Não volta |
| 15 | US4 | Desfazer a sincronização e sincronizar de novo | Nada volta até "Trazer de novo" |
| 16 | US4 | Modo avião ao abrir | App normal; o erro só aparece em Open Finance |
| 17 | US3 | Desconectar | Acesso apagado; compras continuam |
