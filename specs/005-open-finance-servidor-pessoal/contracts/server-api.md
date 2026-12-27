# Contrato: servidor pessoal

Base: `https://<nome>.workers.dev`. Só HTTPS e só `GET`. Resposta sempre em JSON, com
`Cache-Control: no-store`. Sem CORS: nenhum navegador precisa chamar.

## Segredos

| Nome | Origem |
|---|---|
| `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET` | Pluggy Passport → Acesso à API |
| `APP_TOKEN` | Gerado pelo app |

Faltando qualquer um, toda chamada responde `503 SERVIDOR_INCOMPLETO`.

## Rotas

### `GET /v1/status`

`{ "versao": 1 }`, depois de conferir a chave do app e a credencial da Pluggy.

### `GET /v1/connections/{itemId}`

```ts
type Connection = {
  itemId: string;
  instituicao: string;
  situacao: 'OK' | 'ATUALIZANDO' | 'AUTORIZACAO_VENCIDA' | 'ACAO_NECESSARIA' | 'ERRO_NO_BANCO';
  autorizacaoVenceEm: string | null;
  contas: { id: string; tipo: 'CARTAO' | 'CONTA'; nome: string; final: string | null }[];
};
```

| Pluggy | `situacao` |
|---|---|
| `UPDATED` | `OK` |
| `UPDATING` | `ATUALIZANDO` |
| `LOGIN_ERROR` com `USER_AUTHORIZATION_EXPIRED`, `_REVOKED` ou `_NOT_GRANTED` | `AUTORIZACAO_VENCIDA` |
| `WAITING_USER_INPUT`, `WAITING_USER_ACTION`, outros `LOGIN_ERROR`, `USER_AUTHORIZATION_PENDING` | `ACAO_NECESSARIA` |
| Outros `OUTDATED` e qualquer valor desconhecido | `ERRO_NO_BANCO` |

`instituicao` é o nome do conector. Quando ele é `MeuPluggy` (igual para todo banco), vale o banco do
código COMPE no início de `bankData.transferNumber`; sem conta corrente ou com código desconhecido,
fica `MeuPluggy` e o app mostra o nome dos cartões.

`final` só vem para cartão. Número de conta corrente nunca é enviado.

### `GET /v1/accounts/{accountId}/transactions?from=AAAA-MM-DD[&cursor=…]`

```ts
type TransactionPage = { itens: BankTransaction[]; proximo: string | null };

type BankTransaction = {
  id: string;
  data: string;            // como veio, em ISO
  dataCompra: string | null; // creditCardMetadata.purchaseDate
  descricao: string;       // descriptionRaw ?? description
  valor: number | null;    // centavos de real; null = sem valor em reais
  situacao: 'PENDENTE' | 'CONFIRMADO';
  tipo: 'PAGAMENTO_FATURA' | 'ESTORNO' | 'OUTRO';
  parcela: { numero: number; total: number } | null;
};
```

Campos fora desta lista **não são enviados**, em especial `paymentData`, `owner` e `taxNumber`. A
seleção é por lista permitida: um campo novo da Pluggy fica de fora por padrão.

## Erros

`{ "erro": CODIGO }`, sem repassar a mensagem da Pluggy.

| HTTP | Código | O que o app diz |
|---|---|---|
| 401 | `CHAVE_RECUSADA` | A chave do app não confere com a do servidor |
| 404 | `NAO_ENCONTRADO` | Este identificador não existe ou não está liberado |
| 405 | `METODO_INVALIDO` | (erro de versão) |
| 400 | `PEDIDO_INVALIDO` | (erro de versão) |
| 429 | `AGUARDE` | Muitas consultas; tente em um minuto |
| 502 | `PLUGGY_CREDENCIAL` | A credencial da Pluggy venceu ou mudou, com os passos para trocar |
| 502 | `PLUGGY_FORA` | Serviço indisponível; tente mais tarde |
| 503 | `SERVIDOR_INCOMPLETO` | Falta configurar um segredo na Cloudflare |

## Casos obrigatórios de teste

Sem chave, chave errada, segredo ausente e método diferente de `GET` → recusado **sem** chamar a
Pluggy. `itemId` ou `accountId` que não seja UUID → `400`. Resposta com `paymentData` e `taxNumber`
preenchidos → ausentes na saída. Chave temporária expirada → renova uma vez e repete. Nenhum erro
contém segredo.
