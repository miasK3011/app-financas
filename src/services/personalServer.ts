import { z } from 'zod';

import type { SyncErrorCode } from '@/domain/openFinance/errorMessages';
import type { BankTransaction, Connection, TransactionPage } from '@/domain/openFinance/types';
import type { ServerAccess } from '@/repositories/serverCredentials';

const TIMEOUT_MS = 20_000;
/** 500 lançamentos por página: muito acima de 180 dias de uso pessoal. */
const MAX_PAGES = 40;

const connectionSchema: z.ZodType<Connection> = z.object({
  itemId: z.string(),
  instituicao: z.string(),
  situacao: z.enum([
    'OK',
    'ATUALIZANDO',
    'AUTORIZACAO_VENCIDA',
    'ACAO_NECESSARIA',
    'ERRO_NO_BANCO',
  ]),
  autorizacaoVenceEm: z.string().nullable(),
  contas: z.array(
    z.object({
      id: z.string(),
      tipo: z.enum(['CARTAO', 'CONTA']),
      nome: z.string(),
      final: z.string().nullable(),
    }),
  ),
});

const pageSchema: z.ZodType<TransactionPage> = z.object({
  itens: z.array(
    z.object({
      id: z.string(),
      data: z.string(),
      dataCompra: z.string().nullable(),
      descricao: z.string(),
      valor: z.number().int().nullable(),
      situacao: z.enum(['PENDENTE', 'CONFIRMADO']),
      tipo: z.enum(['PAGAMENTO_FATURA', 'ESTORNO', 'OUTRO']),
      parcela: z.object({ numero: z.number().int(), total: z.number().int() }).nullable(),
    }),
  ),
  proximo: z.string().nullable(),
});

const statusSchema = z.object({ versao: z.number() });
const errorSchema = z.object({
  erro: z.enum([
    'CHAVE_RECUSADA',
    'NAO_ENCONTRADO',
    'METODO_INVALIDO',
    'PEDIDO_INVALIDO',
    'AGUARDE',
    'PLUGGY_CREDENCIAL',
    'PLUGGY_FORA',
    'SERVIDOR_INCOMPLETO',
  ]),
});

/** Só o código: endereço e chave nunca vão para mensagem de erro. */
export class PersonalServerError extends Error {
  readonly code: SyncErrorCode;

  constructor(code: SyncErrorCode) {
    super(code);
    this.code = code;
  }
}

async function get<T>(access: ServerAccess, path: string, schema: z.ZodType<T>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response: Response;
  let text: string;
  try {
    response = await fetch(`${access.url}${path}`, {
      headers: { Authorization: `Bearer ${access.token}`, Accept: 'application/json' },
      signal: controller.signal,
    });
    text = await response.text();
  } catch {
    throw new PersonalServerError('SERVIDOR_FORA');
  } finally {
    clearTimeout(timer);
  }

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new PersonalServerError(response.status >= 500 ? 'SERVIDOR_FORA' : 'RESPOSTA_INVALIDA');
  }
  if (!response.ok) {
    const known = errorSchema.safeParse(body);
    throw new PersonalServerError(known.success ? known.data.erro : 'RESPOSTA_INVALIDA');
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new PersonalServerError('RESPOSTA_INVALIDA');
  return parsed.data;
}

export async function checkServer(access: ServerAccess): Promise<void> {
  await get(access, '/v1/status', statusSchema);
}

export function fetchConnection(access: ServerAccess, itemId: string): Promise<Connection> {
  return get(access, `/v1/connections/${encodeURIComponent(itemId)}`, connectionSchema);
}

/** Todas as páginas ou erro: uma lista pela metade pareceria compras que sumiram. */
export async function fetchTransactions(
  access: ServerAccess,
  accountId: string,
  from: string,
): Promise<BankTransaction[]> {
  const items: BankTransaction[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const query: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';
    const result: TransactionPage = await get(
      access,
      `/v1/accounts/${encodeURIComponent(accountId)}/transactions?from=${from}${query}`,
      pageSchema,
    );
    items.push(...result.itens);
    if (!result.proximo) return items;
    cursor = result.proximo;
  }
  throw new PersonalServerError('RESPOSTA_INVALIDA');
}
