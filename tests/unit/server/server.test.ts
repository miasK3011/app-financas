import { summarizeTransactions } from '../../../server/scripts/summarize';
import worker from '../../../server/src/index';
import { connectionStatus } from '../../../server/src/mapping';
import type { PluggyTransaction } from '../../../server/src/pluggy';

const ITEM = '11111111-1111-4111-8111-111111111111';
const ACCOUNT = '22222222-2222-4222-8222-222222222222';
const TOKEN = 'chave-do-app-ficticia';

/** Credencial diferente por teste: o servidor reaproveita a chave temporária na memória. */
let run = 0;
const envFor = () => ({
  PLUGGY_CLIENT_ID: `id-${run}`,
  PLUGGY_CLIENT_SECRET: 'segredo-ficticio',
  APP_TOKEN: TOKEN,
});

type Handler = (url: string, init: RequestInit) => { status?: number; body?: unknown };
const originalFetch = globalThis.fetch;
let calls: { url: string; init: RequestInit }[];
let respond: Handler;

beforeEach(() => {
  run += 1;
  calls = [];
  respond = () => ({ status: 500 });
  globalThis.fetch = (async (input: string, init: RequestInit) => {
    calls.push({ url: input, init });
    if (input.endsWith('/auth')) {
      const custom = respond(input, init);
      return Response.json(custom.body ?? { apiKey: `temp-${calls.length}` }, {
        status: custom.body || custom.status === 401 ? (custom.status ?? 200) : 200,
      });
    }
    const { status = 200, body = {} } = respond(input, init);
    return Response.json(body, { status });
  }) as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = originalFetch;
});

const call = async (
  path: string,
  { token = TOKEN, method = 'GET', env = envFor() as Partial<ReturnType<typeof envFor>> } = {},
) => {
  const response = await worker.fetch(
    new Request(`https://servidor.test${path}`, {
      method,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }),
    env,
  );
  return { status: response.status, headers: response.headers, body: await response.json() };
};

const transaction = (overrides: Partial<PluggyTransaction> = {}): PluggyTransaction => ({
  id: 'tx-1',
  date: '2026-09-10T00:00:00.000Z',
  descriptionRaw: 'PG *LOJA FICTICIA',
  amount: 45.9,
  currencyCode: 'BRL',
  status: 'PENDING',
  type: 'DEBIT',
  ...overrides,
});
const TX_PATH = `/v1/accounts/${ACCOUNT}/transactions?from=2026-09-01`;

describe('acesso', () => {
  it.each([
    ['sem chave', { token: '' }, 401, 'CHAVE_RECUSADA'],
    ['chave errada', { token: 'outra' }, 401, 'CHAVE_RECUSADA'],
    ['outro método', { method: 'POST' }, 405, 'METODO_INVALIDO'],
    ['segredo ausente', { env: { APP_TOKEN: TOKEN } }, 503, 'SERVIDOR_INCOMPLETO'],
  ])('%s: recusa sem chamar a Pluggy', async (_, options, status, erro) => {
    expect(await call('/v1/status', options)).toMatchObject({ status, body: { erro } });
    expect(calls).toEqual([]);
  });

  it.each([
    '/',
    '/v1/connections/nao-e-uuid',
    `/v1/connections/${ITEM}/outra`,
    `/v1/accounts/..%2Fitems/transactions?from=2026-09-01`,
    `/v1/accounts/${ACCOUNT}/transactions`,
    `/v1/accounts/${ACCOUNT}/transactions?from=ontem`,
  ])('pedido inválido %s não chega à Pluggy', async (path) => {
    expect(await call(path)).toMatchObject({ status: 400, body: { erro: 'PEDIDO_INVALIDO' } });
    expect(calls).toEqual([]);
  });

  it('confere a credencial da Pluggy e não deixa a resposta em cache', async () => {
    const result = await call('/v1/status');
    expect(result).toMatchObject({ status: 200, body: { versao: 1 } });
    expect(result.headers.get('Cache-Control')).toBe('no-store');
  });
});

describe('Pluggy', () => {
  it('credencial recusada tem erro próprio, sem vazar o segredo nem a mensagem', async () => {
    respond = () => ({ status: 401, body: { message: 'segredo-ficticio inválido' } });
    const result = await call('/v1/status');
    expect(result).toMatchObject({ status: 502, body: { erro: 'PLUGGY_CREDENCIAL' } });
    expect(JSON.stringify(result.body)).not.toContain('segredo');
  });

  it('reaproveita a chave temporária, e renova uma vez se ela for recusada', async () => {
    const env = envFor();
    respond = (url) => (url.endsWith('/auth') ? {} : { body: { results: [], next: null } });
    await call(TX_PATH, { env });
    await call(TX_PATH, { env });
    expect(calls.filter(({ url }) => url.endsWith('/auth'))).toHaveLength(1);

    let refused = false;
    respond = (url) => {
      if (url.endsWith('/auth')) return {};
      if (refused) return { body: { results: [], next: null } };
      refused = true;
      return { status: 401 };
    };
    expect((await call(TX_PATH, { env })).status).toBe(200);
    expect(calls.filter(({ url }) => url.endsWith('/auth'))).toHaveLength(2);
  });

  it.each([
    [404, 404, 'NAO_ENCONTRADO'],
    [403, 404, 'NAO_ENCONTRADO'],
    [429, 429, 'AGUARDE'],
    [500, 502, 'PLUGGY_FORA'],
  ])('erro %i da Pluggy vira %i', async (upstream, status, erro) => {
    respond = (url) => (url.endsWith('/auth') ? {} : { status: upstream });
    expect(await call(TX_PATH)).toMatchObject({ status, body: { erro } });
  });

  it('rede fora do ar', async () => {
    globalThis.fetch = (async () => {
      throw new Error('sem rede');
    }) as typeof fetch;
    expect(await call('/v1/status')).toMatchObject({ body: { erro: 'PLUGGY_FORA' } });
  });
});

describe('dados', () => {
  it('conexão: só os campos do contrato, sem número de conta corrente', async () => {
    respond = (url) => {
      if (url.endsWith('/auth')) return {};
      if (url.includes('/items/')) {
        return { body: { id: ITEM, connector: { name: 'Banco Fictício' }, status: 'UPDATED' } };
      }
      return {
        body: {
          results: [
            {
              id: 'c1',
              type: 'CREDIT',
              name: 'Gold',
              number: '1234',
              taxNumber: '000',
              owner: 'X',
            },
            { id: 'c2', type: 'BANK', name: 'Conta', number: '0001/98765-4', balance: 10 },
          ],
        },
      };
    };
    expect((await call(`/v1/connections/${ITEM}`)).body).toEqual({
      itemId: ITEM,
      instituicao: 'Banco Fictício',
      situacao: 'OK',
      autorizacaoVenceEm: null,
      contas: [
        { id: 'c1', tipo: 'CARTAO', nome: 'Gold', final: '1234' },
        { id: 'c2', tipo: 'CONTA', nome: 'Conta', final: null },
      ],
    });
  });

  it.each([
    ['MeuPluggy', '260/0001/98765-4', 'Nubank'],
    ['MeuPluggy', '77/0001/98765-4', 'Inter'],
    ['MeuPluggy', '999/0001/98765-4', 'MeuPluggy'],
    ['MeuPluggy', null, 'MeuPluggy'],
    ['Banco Fictício', '260/0001/98765-4', 'Banco Fictício'],
  ])('conector %s com conta %s vira %s', async (name, transferNumber, esperado) => {
    respond = (url) => {
      if (url.endsWith('/auth')) return {};
      if (url.includes('/items/')) return { body: { id: ITEM, connector: { name } } };
      return { body: { results: [{ id: 'c2', type: 'BANK', bankData: { transferNumber } }] } };
    };
    const { body } = await call(`/v1/connections/${ITEM}`);
    expect(body.instituicao).toBe(esperado);
    expect(JSON.stringify(body)).not.toContain('98765');
  });

  it('transações: converte, descarta dados de terceiros e devolve só o cursor', async () => {
    const extra = {
      paymentData: { payer: { documentNumber: { value: '11122233344' } } },
      merchant: { cnpj: '99' },
    };
    respond = (url) =>
      url.endsWith('/auth')
        ? {}
        : {
            body: {
              results: [
                {
                  ...transaction({
                    creditCardMetadata: { installmentNumber: 2, totalInstallments: 6 },
                  }),
                  ...extra,
                },
                transaction({ id: 'tx-2', amount: -150, operationType: 'PAGAMENTO_FATURA' }),
                transaction({ id: 'tx-3', currencyCode: 'USD', amountInAccountCurrency: 55.123 }),
                transaction({ id: 'tx-4', currencyCode: 'USD' }),
              ],
              next: `?accountId=${ACCOUNT}&after=abc%3D%3D`,
            },
          };
    const { body } = await call(`${TX_PATH}&cursor=x%26ids%3D1`);

    expect(body.proximo).toBe('abc==');
    expect(body.itens[0]).toEqual({
      id: 'tx-1',
      data: '2026-09-10T00:00:00.000Z',
      dataCompra: null,
      descricao: 'PG *LOJA FICTICIA',
      valor: 4590,
      situacao: 'PENDENTE',
      tipo: 'OUTRO',
      parcela: { numero: 2, total: 6 },
    });
    expect(body.itens.slice(1).map(({ valor, tipo }: never) => [valor, tipo])).toEqual([
      [-15000, 'PAGAMENTO_FATURA'],
      [5512, 'OUTRO'],
      [null, 'OUTRO'],
    ]);
    // O cursor recebido não consegue acrescentar parâmetros à consulta.
    expect(new URL(calls.at(-1)!.url).searchParams.get('ids')).toBeNull();
  });

  it.each([
    ['UPDATED', 'SUCCESS', 'OK'],
    ['LOGIN_ERROR', 'USER_AUTHORIZATION_EXPIRED', 'AUTORIZACAO_VENCIDA'],
    ['LOGIN_ERROR', 'INVALID_CREDENTIALS', 'ACAO_NECESSARIA'],
    ['OUTDATED', 'USER_AUTHORIZATION_PENDING', 'ACAO_NECESSARIA'],
    ['OUTDATED', 'SITE_NOT_AVAILABLE', 'ERRO_NO_BANCO'],
    ['ALGO_NOVO', '', 'ERRO_NO_BANCO'],
  ])('situação %s/%s → %s', (status, executionStatus, expected) => {
    expect(connectionStatus({ id: ITEM, status, executionStatus })).toBe(expected);
  });
});

describe('sonda', () => {
  const secretValues = [
    transaction({
      id: 'ID-SECRETO',
      providerId: 'PROVIDER-SECRETO',
      amount: 7391.57,
      date: '2026-09-17T03:00:00.000Z',
      descriptionRaw: 'NOME SECRETO 1/2',
      operationType: 'Texto livre secreto',
      creditCardMetadata: {
        installmentNumber: 1,
        totalInstallments: 2,
        purchaseDate: '2026-09-17T03:00:00.000Z',
      },
    }),
    transaction({
      amount: 7391.58,
      date: '2026-10-17T03:00:00.000Z',
      descriptionRaw: 'NOME SECRETO 2/2',
      creditCardMetadata: { installmentNumber: 2, totalInstallments: 2 },
    }),
  ];

  it('não imprime valor, nome, data nem id', () => {
    const output = JSON.stringify(summarizeTransactions(secretValues, Date.now()));
    expect(output).not.toMatch(/secreto|7391|2026|-09-|-10-|LOJA/i);
  });

  it('não mostra a hora das compras e reconhece crédito que anula cobrança', () => {
    const report = summarizeTransactions(
      [
        transaction({
          date: '2026-09-10T21:47:00.000Z',
          creditCardMetadata: { transactionDateTime: '2026-09-10T21:47:00.000Z' },
        }),
        transaction({ amount: -45.9, operationType: 'ESTORNO' }),
      ],
      Date.now(),
    );
    expect(JSON.stringify(report)).not.toContain('21:47');
    expect(report['date x transactionDateTime, em dias no Brasil']).toEqual({
      'demais / com hora / mesmo dia': 1,
    });
    expect(report['créditos (menos pagamento de fatura)']).toEqual({
      'ESTORNO / vazio / cobrança igual: mesmo dia': 1,
    });
  });

  it('responde às perguntas em aberto', () => {
    const report = summarizeTransactions(secretValues, Date.parse('2026-10-01'));
    expect(report['horário de date']).toEqual({ 'meia-noite no Brasil': 2 });
    expect(report['com data futura']).toBe(1);
    expect(report.parcelas).toMatchObject({
      'compras (grupos)': 1,
      'compras com um só purchaseDate': 0,
      'parcelas recebidas por compra': { '2': 1 },
      'distância entre parcelas seguidas': { 'cerca de 1 mês': 1 },
      'data x purchaseDate, parcela 1': { 'mesmo dia': 1 },
      'data x purchaseDate, demais': { 'sem purchaseDate': 1 },
    });
  });
});
