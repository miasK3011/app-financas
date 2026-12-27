import { hasValidToken } from './auth.ts';
import { ApiError } from './errors.ts';
import { toConnection, toTransactionPage } from './mapping.ts';
import { PluggyClient } from './pluggy.ts';

export type Env = {
  PLUGGY_CLIENT_ID?: string;
  PLUGGY_CLIENT_SECRET?: string;
  APP_TOKEN?: string;
};

const API_VERSION = 1;
const UUID = '([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})';
const CONNECTION_ROUTE = new RegExp(`^/v1/connections/${UUID}$`, 'i');
const TRANSACTIONS_ROUTE = new RegExp(`^/v1/accounts/${UUID}/transactions$`, 'i');
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Reaproveitado entre chamadas da mesma instância, para não pedir chave à toa. */
let sharedClient: PluggyClient | null = null;

function clientFor(clientId: string, clientSecret: string): PluggyClient {
  const credentials = { clientId, clientSecret };
  if (!sharedClient?.uses(credentials)) sharedClient = new PluggyClient(credentials);
  return sharedClient;
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}

/** Nada chega à Pluggy antes de método, configuração e chave estarem certos. */
async function route(request: Request, env: Env): Promise<unknown> {
  if (request.method !== 'GET') throw new ApiError('METODO_INVALIDO');
  const { PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET, APP_TOKEN } = env;
  if (!PLUGGY_CLIENT_ID || !PLUGGY_CLIENT_SECRET || !APP_TOKEN) {
    throw new ApiError('SERVIDOR_INCOMPLETO');
  }
  if (!(await hasValidToken(request, APP_TOKEN))) throw new ApiError('CHAVE_RECUSADA');

  const { pathname, searchParams } = new URL(request.url);
  const pluggy = clientFor(PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET);

  if (pathname === '/v1/status') {
    await pluggy.authenticate();
    return { versao: API_VERSION };
  }

  const itemId = CONNECTION_ROUTE.exec(pathname)?.[1];
  if (itemId) {
    const item = await pluggy.getItem(itemId);
    return toConnection(item, await pluggy.listAccounts(itemId));
  }

  const accountId = TRANSACTIONS_ROUTE.exec(pathname)?.[1];
  const from = searchParams.get('from') ?? '';
  if (accountId && DATE.test(from)) {
    const page = await pluggy.listTransactions(accountId, from, searchParams.get('cursor'));
    return toTransactionPage(page);
  }

  throw new ApiError('PEDIDO_INVALIDO');
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return json(await route(request, env));
    } catch (error) {
      const known = error instanceof ApiError ? error : new ApiError('PLUGGY_FORA');
      return json({ erro: known.code }, known.status);
    }
  },
};
