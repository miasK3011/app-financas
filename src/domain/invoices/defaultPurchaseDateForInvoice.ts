import { clampDayToMonth } from '@/domain/shared/dateClamp';

type ClosingRule = { diaFechamento: number; compraNoFechamentoVaiParaProxima: boolean };

/** Dia de fechamento do cartão no mês `month` (1-12) de `year`, já ajustado a meses curtos. */
function closingDate(card: ClosingRule, year: number, month: number): Date {
  const normalized = new Date(year, month - 1, 1);
  return clampDayToMonth(card.diaFechamento, normalized.getFullYear(), normalized.getMonth() + 1);
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/**
 * Período de compras da fatura de referência `year`/`month` — o inverso
 * de `resolveInvoicePeriod`: vai do fechamento do mês anterior até o
 * fechamento deste mês, com o dia do fechamento entrando na fatura
 * seguinte quando `compraNoFechamentoVaiParaProxima` (issue #16).
 */
export function invoicePurchaseWindow(
  card: ClosingRule,
  year: number,
  month: number,
): { start: Date; end: Date } {
  const previousClosing = closingDate(card, year, month - 1);
  const closing = closingDate(card, year, month);
  return card.compraNoFechamentoVaiParaProxima
    ? { start: previousClosing, end: addDays(closing, -1) }
    : { start: addDays(previousClosing, 1), end: closing };
}

/**
 * Data que Nova compra vem preenchida ao ser aberta a partir de uma
 * fatura: hoje, se hoje cai nessa fatura; senão o primeiro dia em que
 * uma compra cai nela.
 */
export function defaultPurchaseDateForInvoice(
  card: ClosingRule,
  year: number,
  month: number,
  today: Date = new Date(),
): Date {
  const { start, end } = invoicePurchaseWindow(card, year, month);
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return day >= start && day <= end ? day : start;
}
