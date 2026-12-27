# Data Model: Open Finance pelo servidor pessoal

Migration `0005`, só acréscimos. O **servidor não tem banco**. Endereço e chave do servidor ficam no
`expo-secure-store`, não aqui.

## `conexoes_externas` (nova)

| Campo | Tipo | Regra |
|---|---|---|
| `id` | text PK | UUID local |
| `itemId` | text único | Id na Pluggy; muda ao substituir a conexão |
| `instituicao` | text | Nome do banco |
| `situacao` | text | Valores de `Connection.situacao` |
| `autorizacaoVenceEm` | timestamp, nulo | |
| `criadoEm` | timestamp | |

## `contas_externas` (nova)

| Campo | Tipo | Regra |
|---|---|---|
| `id` | text PK | UUID local |
| `conexaoId` | text FK | |
| `contaExternaId` | text único | Id na Pluggy; muda ao substituir a conexão |
| `nome`, `final` | text | `final` = 4 últimos dígitos do cartão |
| `cartaoId` | text FK, nulo, único | Nulo = não usar (FR-017) |
| `dataInicial` | timestamp, nulo | Obrigatória com `cartaoId` |

## `sincronizacoes` (nova)

| Campo | Tipo | Regra |
|---|---|---|
| `id` | text PK | |
| `contaExternaId` | text FK → `contas_externas.id` | |
| `iniciadaEm`, `finalizadaEm` | timestamp | |
| `resultado` | text | `SUCESSO`, o código do erro, ou `DESFEITA` |
| `criadas`, `reconhecidas`, `emDuvida`, `ignoradas` | integer | |

Guarda as que trouxeram algo e, por conta, a última com sucesso e o último erro. As demais são
apagadas ao gravar uma nova.

## `lancamentos_externos` (colunas novas, todas nulas nas linhas atuais)

| Campo | Regra |
|---|---|
| `contaExternaId`, `sincronizacaoId` | Preenchidos em `OPEN_FINANCE`; voltam a nulo ao desconectar |
| `situacaoBanco` | `PENDENTE` ou `CONFIRMADO` |
| `ausencias` (padrão 0), `ausenteDesde` | Zeram quando reaparece |
| `mudancaPendente` | JSON `{ valor?, data? }` (centavos e ms) quando o banco mudou uma compra que não pode ser alterada sozinha |

`fonte` ganha `OPEN_FINANCE`, com `chave` = id da transação na Pluggy.

## `compras`

`origem` ganha `OPEN_FINANCE`. É texto sem restrição no banco: nenhuma linha é reescrita.

## Efeito nas operações existentes

| Operação | Regra nova |
|---|---|
| Excluir cartão | Desassocia a conta; apaga os lançamentos `OPEN_FINANCE` dele |
| Arquivar cartão | A conta deixa de sincronizar |
| Unir duplicatas, excluir compra | Sem mudança: já tratam qualquer `fonte` |
| Desconectar | Apaga conexões e contas; compras e decisões ficam |
| Backup | Inclui as três tabelas e as colunas novas, com padrão vazio. **Nunca** endereço nem chave |
| Restaurar | Em outro celular, volta desligada até informar o servidor de novo. No mesmo, o acesso continua salvo |

**Limitação**: uma versão antiga do app recusa um backup que contenha compra de origem
`OPEN_FINANCE`. Backups antigos continuam aceitos na versão nova.
