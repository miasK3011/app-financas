# Quickstart / Validação: Conciliação

## Automático

```bash
npx jest --testPathIgnorePatterns '/.claude/' '/node_modules/'
npx tsc --noEmit
npx eslint src tests
```

Migration: aplicar todas em um banco SQLite temporário com dados fictícios e conferir que as
contagens e somas das 17 tabelas existentes não mudam.

## No aparelho

Antes de tudo: **exportar um backup** em Mais → Backup. Usar arquivos CSV fictícios.

| # | US | Passos | Esperado |
|---|---|---|---|
| 1 | US1 | Atualizar o app com dados existentes | Saldo, faturas e estatísticas iguais aos de antes |
| 2 | US1 | Assinatura já cobrada; importar CSV com a mesma cobrança | Uma única compra; "1 reconhecida" |
| 3 | US1 | Importar CSV com a cobrança antes do dia; abrir o app no dia | Nenhuma cobrança extra |
| 4 | US1 | Importar "Loja X 4/10" e, em outro arquivo, "Loja X 5/10" | Uma compra; faturas sem repetição. Com fatura real, anotar a data da parcela 5 |
| 5 | US1 | Importar o mesmo arquivo de novo | "Nada novo neste arquivo" |
| 6 | US1 | Excluir uma cobrança de assinatura e reabrir o app | Ela não volta |
| 7 | US1 | Importar linha já registrada com categoria, tag e divisão | Nada muda na compra |
| 8 | US2 | Importar mesmo valor, 2 dias depois, com outro nome | Vai para Revisar; o total da fatura não muda |
| 9 | US2 | Resolver um item com cada uma das três ações | Conforme o [contrato](./contracts/import-and-review.md) |
| 10 | US2 | Desfazer uma importação sem edições | Totais voltam aos de antes |
| 11 | US2 | Editar uma compra importada e desfazer | O app lista a compra e pergunta |
| 12 | US2 | Abrir Possíveis duplicatas com dados antigos | Só pares plausíveis; nada muda sem confirmar |
| 13 | IV | Exportar, restaurar e reimportar o arquivo do cenário 5 | Continua "Nada novo neste arquivo" |
| 14 | IV | Restaurar um backup feito antes desta versão | Restaura sem erro |
| 15 | US2 | Confirmar "É a mesma" em compra com estabelecimento | Oferece reconhecer o nome, com contagem; só salva após confirmar |
| 16 | US2 | Importar loja sem cadastro | Compra entra sem estabelecimento; a sugestão abre o cadastro preenchido |
