import { toTransactionPage } from '../src/mapping.ts';
import type { PluggyTransaction } from '../src/pluggy.ts';

type Counts = Record<string, number>;

const DAY_MS = 86_400_000;

function tally(values: string[]): Counts {
  const counts: Counts = {};
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return counts;
}

/** Só deixa passar códigos fixos da API ("PAGAMENTO_FATURA"), nunca texto livre. */
function code(value: unknown): string {
  if (value === null || value === undefined) return 'vazio';
  return typeof value === 'string' && /^[A-Z_]{1,40}$/.test(value) ? value : 'outro';
}

const sign = (amount: number) => (amount > 0 ? 'positivo' : amount < 0 ? 'negativo' : 'zero');

/** Diferença em faixas: um número exato de dias não ajuda e diria mais do que precisa. */
function gap(days: number): string {
  const size = Math.abs(days);
  if (size < 1) return 'mesmo dia';
  if (size <= 5) return 'até 5 dias';
  if (size <= 25) return '6 a 25 dias';
  return size <= 35 ? 'cerca de 1 mês' : 'mais de 35 dias';
}

const daysBetween = (a: string, b: string) =>
  Math.floor(Date.parse(b) / DAY_MS) - Math.floor(Date.parse(a) / DAY_MS);

/**
 * Tipo de horário, sem mostrar qual: meia-noite em UTC costuma ser "só o
 * dia", 03:00 é meia-noite no Brasil, e o resto é a hora da compra.
 */
function clock(iso: string | null | undefined): string {
  if (!iso) return 'vazio';
  const time = /T(\d{2}:\d{2})/.exec(iso)?.[1];
  const zone = /(Z|[+-]\d{2}:?\d{2})$/.test(iso) ? '' : ' sem fuso';
  if (!time) return 'só o dia';
  if (time === '00:00') return `meia-noite UTC${zone}`;
  return (time === '03:00' ? 'meia-noite no Brasil' : 'com hora') + zone;
}

const utcDay = (iso: string) => Math.floor(Date.parse(iso) / DAY_MS);
/** Regra proposta em R9: meia-noite UTC é dia puro; o resto vai para UTC-3. */
const appDay = (iso: string) =>
  clock(iso).startsWith('com hora') || clock(iso).startsWith('meia-noite no Brasil')
    ? utcDay(new Date(Date.parse(iso) - 3 * 3_600_000).toISOString())
    : utcDay(iso);

/** Créditos que anulam uma cobrança de mesmo valor, no mesmo dia ou perto dele. */
function describeCredits(transactions: PluggyTransaction[]): Counts {
  const charges = transactions.filter((item) => item.amount > 0);
  return tally(
    transactions
      .filter((item) => item.amount < 0 && item.operationType !== 'PAGAMENTO_FATURA')
      .map((credit) => {
        const pair = charges
          .filter((charge) => Math.abs(charge.amount + credit.amount) < 0.005)
          .map((charge) => Math.abs(daysBetween(charge.date, credit.date)))
          .sort((a, b) => a - b)[0];
        const kind = code(credit.creditCardMetadata?.otherCreditsType);
        return `${code(credit.operationType)} / ${kind} / ${pair === undefined ? 'sem cobrança igual' : `cobrança igual: ${gap(pair)}`}`;
      }),
  );
}

/** Mesma compra parcelada: nome sem números, total de parcelas e valor aproximado. */
function groupKey(transaction: PluggyTransaction): string {
  const name = (transaction.descriptionRaw || transaction.description || '')
    .toLowerCase()
    .replace(/[\d/]+/g, '')
    .trim();
  const total = transaction.creditCardMetadata?.totalInstallments;
  return `${name}|${total}|${Math.round(transaction.amount)}`;
}

/**
 * Forma dos dados de uma conta, para confirmar as suposições R7 a R9.
 * Devolve apenas contagens, nomes de campo e códigos fixos: nenhum valor,
 * nome, data ou identificador.
 */
export function summarizeTransactions(transactions: PluggyTransaction[], now: number) {
  const installments = transactions.filter(
    (item) => (item.creditCardMetadata?.totalInstallments ?? 0) > 1,
  );
  const groups = new Map<string, PluggyTransaction[]>();
  for (const item of installments) {
    const key = groupKey(item);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const numberOf = (item: PluggyTransaction) => item.creditCardMetadata?.installmentNumber ?? 0;
  const sorted = [...groups.values()].map((group) =>
    [...group].sort((a, b) => numberOf(a) - numberOf(b)),
  );

  const filled = tally(
    transactions.flatMap((item) => [
      ...Object.entries(item).flatMap(([key, value]) => (value == null ? [] : [key])),
      ...Object.entries(item.creditCardMetadata ?? {}).flatMap(([key, value]) =>
        value == null ? [] : [`creditCardMetadata.${key}`],
      ),
    ]),
  );
  const providerIds = transactions.flatMap((item) => (item.providerId ? [item.providerId] : []));

  const start = performance.now();
  toTransactionPage(
    JSON.parse(JSON.stringify({ results: transactions.slice(0, 500), next: null })),
  );
  const elapsed = performance.now() - start;

  return {
    total: transactions.length,
    situacao: tally(transactions.map((item) => code(item.status))),
    'tipo + operação + sinal': tally(
      transactions.map(
        (item) => `${code(item.type)} / ${code(item.operationType)} / ${sign(item.amount)}`,
      ),
    ),
    'horário de date': tally(transactions.map((item) => clock(item.date))),
    'horário de transactionDateTime': tally(
      transactions.map((item) => clock(item.creditCardMetadata?.transactionDateTime)),
    ),
    'date x transactionDateTime, em dias no Brasil': tally(
      transactions.flatMap((item) => {
        const exact = item.creditCardMetadata?.transactionDateTime;
        if (!exact) return [];
        const later = (item.creditCardMetadata?.installmentNumber ?? 1) > 1;
        const days = appDay(item.date) - appDay(exact);
        const label =
          Math.abs(days) === 1 ? `${days > 0 ? '1 dia depois' : '1 dia antes'}` : gap(days);
        return [`${later ? 'parcela 2+' : 'demais'} / ${clock(item.date)} / ${label}`];
      }),
    ),
    'créditos (menos pagamento de fatura)': describeCredits(transactions),
    'fatura prevista (billForecastDate)': {
      horario: tally(transactions.map((item) => clock(item.creditCardMetadata?.billForecastDate))),
      'faturas distintas': new Set(
        transactions.flatMap(
          (item) => item.creditCardMetadata?.billForecastDate?.slice(0, 10) ?? [],
        ),
      ).size,
      'billId distintos': new Set(
        transactions.flatMap((item) => item.creditCardMetadata?.billId ?? []),
      ).size,
      'compra → fatura prevista': tally(
        transactions.flatMap((item) => {
          const bill = item.creditCardMetadata?.billForecastDate;
          return bill ? [gap(daysBetween(item.date, bill))] : [];
        }),
      ),
      'igual a billPostDate': transactions.filter(
        ({ creditCardMetadata: card }) =>
          card?.billForecastDate &&
          card.billForecastDate.slice(0, 10) === card.billPostDate?.slice(0, 10),
      ).length,
    },
    'com data futura': transactions.filter((item) => Date.parse(item.date) > now).length,
    'data futura, em detalhe': tally(
      transactions
        .filter((item) => Date.parse(item.date) > now)
        .map((item) => {
          const card = item.creditCardMetadata;
          const numero = card?.installmentNumber;
          const parcela = !numero ? 'sem parcela' : numero === 1 ? 'parcela 1' : 'parcela 2+';
          const original = (iso: string | null | undefined) =>
            !iso ? 'vazio' : Date.parse(iso) > now ? 'futuro' : 'passado';
          return [
            code(item.status),
            parcela,
            `purchaseDate ${original(card?.purchaseDate)}`,
            `transactionDateTime ${original(card?.transactionDateTime)}`,
          ].join(' / ');
        }),
    ),
    'parece pagamento de fatura pelo nome': tally(
      transactions
        .filter((item) => /pagamento/i.test(item.descriptionRaw || item.description || ''))
        .map((item) => `${code(item.operationType)} / ${sign(item.amount)}`),
    ),
    parcelas: {
      lancamentos: installments.length,
      'compras (grupos)': groups.size,
      'parcelas recebidas por compra': tally(sorted.map((group) => String(group.length))),
      'grupos com número repetido': sorted.filter(
        (group) => new Set(group.map(numberOf)).size < group.length,
      ).length,
      'compras com um só purchaseDate': sorted.filter(
        (group) =>
          new Set(
            group.map(({ creditCardMetadata: card }) =>
              card?.purchaseDate ? appDay(card.purchaseDate) : null,
            ),
          ).size === 1,
      ).length,
      'horário de purchaseDate': tally(
        installments.map((item) => clock(item.creditCardMetadata?.purchaseDate)),
      ),
      'distância entre parcelas seguidas': tally(
        sorted.flatMap((group) =>
          group.slice(1).map((item, index) => gap(daysBetween(group[index].date, item.date))),
        ),
      ),
      'data x purchaseDate, parcela 1': tally(purchaseGaps(installments, true, numberOf)),
      'data x purchaseDate, demais': tally(purchaseGaps(installments, false, numberOf)),
      'nome traz a parcela ("3/10")': installments.filter((item) =>
        /\d+\s*\/\s*\d+/.test(item.descriptionRaw || item.description || ''),
      ).length,
    },
    'moeda estrangeira': {
      total: transactions.filter((item) => (item.currencyCode ?? 'BRL') !== 'BRL').length,
      'com valor em reais': transactions.filter(
        (item) => (item.currencyCode ?? 'BRL') !== 'BRL' && item.amountInAccountCurrency != null,
      ).length,
    },
    'cartões diferentes na conta': new Set(
      transactions.flatMap((item) => item.creditCardMetadata?.cardNumber ?? []),
    ).size,
    'providerId repetido': providerIds.length - new Set(providerIds).size,
    'campos preenchidos': filled,
    'ms para tratar uma página (este computador)': Math.ceil(elapsed),
  };
}

function purchaseGaps(
  installments: PluggyTransaction[],
  first: boolean,
  numberOf: (item: PluggyTransaction) => number,
): string[] {
  return installments
    .filter((item) => (numberOf(item) === 1) === first)
    .map((item) => {
      const purchaseDate = item.creditCardMetadata?.purchaseDate;
      return purchaseDate ? gap(daysBetween(purchaseDate, item.date)) : 'sem purchaseDate';
    });
}
