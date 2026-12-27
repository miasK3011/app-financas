import { addDays, differenceInCalendarDays, isBefore, startOfDay, subDays } from 'date-fns';

import { resolveInvoicePeriod } from '@/domain/invoices/resolveInvoicePeriod';
import { clampDayToMonth } from '@/domain/shared/dateClamp';

const MISSING_SYNCS = 3;
const MISSING_DAYS = 7;
const MAX_HISTORY_DAYS = 180;
const SYNC_INTERVAL_MS = 12 * 60 * 60 * 1000;

/** FR-024: só avisa depois de 3 sincronizações com sucesso, em pelo menos 7 dias. */
export function shouldWarnMissing(
  ausencias: number,
  ausenteDesde: Date | null,
  today: Date,
): boolean {
  return (
    ausencias >= MISSING_SYNCS &&
    ausenteDesde !== null &&
    differenceInCalendarDays(today, ausenteDesde) >= MISSING_DAYS
  );
}

/** FR-018: começo da fatura aberta, para não mexer no que já foi pago. */
export function defaultStartDate(
  card: { diaFechamento: number; compraNoFechamentoVaiParaProxima: boolean },
  today: Date,
): Date {
  const { year, month } = resolveInvoicePeriod(
    card.diaFechamento,
    today,
    card.compraNoFechamentoVaiParaProxima,
  );
  const previousClosing =
    month === 1
      ? clampDayToMonth(card.diaFechamento, year - 1, 12)
      : clampDayToMonth(card.diaFechamento, year, month - 1);
  const start = startOfDay(previousClosing);
  return card.compraNoFechamentoVaiParaProxima ? start : addDays(start, 1);
}

/** Relê sempre tudo desde a data inicial, até 180 dias atrás (research R6). */
export function fetchFrom(dataInicial: Date, today: Date): Date {
  const oldest = subDays(startOfDay(today), MAX_HISTORY_DAYS);
  return isBefore(dataInicial, oldest) ? oldest : startOfDay(dataInicial);
}

/** FR-020: ao abrir, no máximo uma vez a cada 12 horas. */
export function isSyncDue(lastSuccess: Date | null, now: Date): boolean {
  return lastSuccess === null || now.getTime() - lastSuccess.getTime() >= SYNC_INTERVAL_MS;
}
