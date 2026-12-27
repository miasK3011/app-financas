import { normalizeServerUrl } from '@/repositories/serverCredentials';
import { checkServer, fetchConnection, fetchTransactions } from '@/services/personalServer';

import worker from '../../../server/src/index';

jest.mock('expo-crypto', () => ({}));
jest.mock('expo-secure-store', () => ({}));

const ITEM = '00000000-0000-4000-8000-000000000001';
const ACCOUNT = '00000000-0000-4000-8000-000000000002';
const access = { url: 'https://exemplo.workers.dev', token: 'chave-do-app' };
const env = { PLUGGY_CLIENT_ID: 'id', PLUGGY_CLIENT_SECRET: 'segredo', APP_TOKEN: access.token };
const originalFetch = globalThis.fetch;

/** Pluggy simulada: duas páginas de lançamentos. */
function pluggy(url: URL): unknown {
  if (url.pathname.endsWith('/auth')) return { apiKey: 'temporaria' };
  if (url.pathname.includes('/items/')) {
    return { id: ITEM, status: 'UPDATED', connector: { name: 'Banco Aurora' } };
  }
  if (url.pathname.includes('/accounts')) {
    return { results: [{ id: ACCOUNT, type: 'CREDIT', name: 'Platinum', number: '1234' }] };
  }
  const second = url.searchParams.has('after');
  return {
    results: [
      {
        id: second ? 'b' : 'a',
        date: '2026-09-11T01:30:00.000Z',
        description: 'LOJA 2/3',
        amount: 10.5,
        currencyCode: 'BRL',
        status: 'POSTED',
        operationType: 'PAGAMENTO',
        creditCardMetadata: { installmentNumber: 2, totalInstallments: 3 },
      },
    ],
    next: second ? null : 'https://api.pluggy.ai/v2/transactions?after=cursor-1',
  };
}

beforeEach(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin === access.url) return worker.fetch(new Request(url, init), env);
    return Response.json(pluggy(url));
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('o app conversa com o servidor', () => {
  it('testa a conexão, lê o banco e junta todas as páginas', async () => {
    await expect(checkServer(access)).resolves.toBeUndefined();
    expect(await fetchConnection(access, ITEM)).toMatchObject({
      instituicao: 'Banco Aurora',
      situacao: 'OK',
      contas: [{ id: ACCOUNT, tipo: 'CARTAO', final: '1234' }],
    });
    const items = await fetchTransactions(access, ACCOUNT, '2026-09-10');
    expect(items.map((item) => item.id)).toEqual(['a', 'b']);
    expect(items[0]).toMatchObject({ valor: 1050, parcela: { numero: 2, total: 3 } });
  });

  it('chave errada', async () => {
    await expect(checkServer({ ...access, token: 'outra' })).rejects.toMatchObject({
      code: 'CHAVE_RECUSADA',
    });
  });

  it.each([
    ['sem internet', () => Promise.reject(new TypeError('x')), 'SERVIDOR_FORA'],
    ['página qualquer', async () => new Response('<html>'), 'RESPOSTA_INVALIDA'],
    ['outro serviço', async () => Response.json({ ok: true }), 'RESPOSTA_INVALIDA'],
    ['queda', async () => new Response('erro', { status: 502 }), 'SERVIDOR_FORA'],
  ] as const)('%s', async (_name, reply, code) => {
    globalThis.fetch = reply as unknown as typeof fetch;
    await expect(checkServer(access)).rejects.toMatchObject({ code });
  });

  it('segunda página com erro: nada, em vez de uma lista pela metade', async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      return calls === 1
        ? Response.json({ itens: [], proximo: 'x' })
        : Response.json({ erro: 'PLUGGY_FORA' }, { status: 502 });
    }) as unknown as typeof fetch;
    await expect(fetchTransactions(access, ACCOUNT, '2026-09-10')).rejects.toMatchObject({
      code: 'PLUGGY_FORA',
    });
  });
});

it.each([
  [' https://Meu.Exemplo.workers.dev/ ', 'https://meu.exemplo.workers.dev'],
  ['http://meu.workers.dev', null],
  ['https://meu.workers.dev/v1/status', null],
  ['https://alguem@meu.workers.dev', null],
  ['meu.workers.dev', null],
])('endereço %s', (raw, expected) => expect(normalizeServerUrl(raw)).toBe(expected));
