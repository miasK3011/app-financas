import { ApiError } from './errors.ts';

const BASE_URL = 'https://api.pluggy.ai';
const TIMEOUT_MS = 15_000;
/** A chave vale 2 h; renova antes para não vencer no meio de uma consulta. */
const API_KEY_TTL_MS = 110 * 60_000;

export type PluggyCredentials = { clientId: string; clientSecret: string };

/** Só os campos lidos; a resposta real tem muitos outros. */
export type PluggyItem = {
  id: string;
  connector?: { name?: string } | null;
  status?: string;
  executionStatus?: string;
  consentExpiresAt?: string | null;
};
export type PluggyAccount = {
  id: string;
  type?: string;
  name?: string | null;
  marketingName?: string | null;
  number?: string | null;
  bankData?: { transferNumber?: string | null } | null;
};
export type PluggyTransaction = {
  id: string;
  providerId?: string | null;
  date: string;
  description?: string | null;
  descriptionRaw?: string | null;
  amount: number;
  amountInAccountCurrency?: number | null;
  currencyCode?: string | null;
  status?: string;
  type?: string;
  operationType?: string | null;
  creditCardMetadata?: {
    installmentNumber?: number | null;
    totalInstallments?: number | null;
    purchaseDate?: string | null;
    transactionDateTime?: string | null;
    billForecastDate?: string | null;
    billPostDate?: string | null;
    billId?: string | null;
    otherCreditsType?: string | null;
    cardNumber?: string | null;
  } | null;
};
export type PluggyPage = { results: PluggyTransaction[]; next: string | null };

/** Cliente de leitura. A chave temporária vive só na memória desta instância. */
export class PluggyClient {
  private apiKey: { value: string; expiresAt: number } | null = null;
  private readonly credentials: PluggyCredentials;
  private readonly now: () => number;

  constructor(credentials: PluggyCredentials, now: () => number = Date.now) {
    this.credentials = credentials;
    this.now = now;
  }

  uses(credentials: PluggyCredentials): boolean {
    return (
      this.credentials.clientId === credentials.clientId &&
      this.credentials.clientSecret === credentials.clientSecret
    );
  }

  /** Pede uma chave nova: é assim que se sabe se a credencial ainda vale. */
  async authenticate(): Promise<string> {
    const response = await this.send('/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(this.credentials),
    });
    if ([400, 401, 403].includes(response.status)) throw new ApiError('PLUGGY_CREDENCIAL');
    const { apiKey } = await readJson<{ apiKey?: string }>(response);
    if (!apiKey) throw new ApiError('PLUGGY_FORA');
    this.apiKey = { value: apiKey, expiresAt: this.now() + API_KEY_TTL_MS };
    return apiKey;
  }

  getItem(itemId: string): Promise<PluggyItem> {
    return this.get(`/items/${itemId}`);
  }

  async listAccounts(itemId: string): Promise<PluggyAccount[]> {
    const { results } = await this.get<{ results: PluggyAccount[] }>(`/accounts?itemId=${itemId}`);
    return results;
  }

  listTransactions(accountId: string, from: string, cursor: string | null): Promise<PluggyPage> {
    const query = new URLSearchParams({ accountId, dateFrom: from });
    if (cursor) query.set('after', cursor);
    return this.get(`/v2/transactions?${query}`);
  }

  private async get<T>(path: string): Promise<T> {
    const cached = this.apiKey && this.apiKey.expiresAt > this.now() ? this.apiKey.value : null;
    const request = (key: string) => this.send(path, { headers: { 'X-API-KEY': key } });

    let response = await request(cached ?? (await this.authenticate()));
    if (cached && (response.status === 401 || response.status === 403)) {
      response = await request(await this.authenticate());
    }
    // Com chave recém-emitida, a recusa é deste recurso, não da credencial.
    if ([400, 401, 403, 404].includes(response.status)) throw new ApiError('NAO_ENCONTRADO');
    return readJson<T>(response);
  }

  private async send(path: string, init: RequestInit): Promise<Response> {
    try {
      return await fetch(BASE_URL + path, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new ApiError('PLUGGY_FORA');
    }
  }
}

async function readJson<T>(response: Response): Promise<T> {
  if (response.status === 429) throw new ApiError('AGUARDE');
  if (!response.ok) throw new ApiError('PLUGGY_FORA');
  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError('PLUGGY_FORA');
  }
}

/** `next` é uma query pronta ("?accountId=…&after=…"); só o cursor interessa. */
export function nextCursor(next: string | null): string | null {
  return next ? new URLSearchParams(next.replace(/^[^?]*\?/, '')).get('after') : null;
}
