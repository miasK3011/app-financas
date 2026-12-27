import {
  defaultPurchaseDateForInvoice,
  invoicePurchaseWindow,
} from '@/domain/invoices/defaultPurchaseDateForInvoice';
import { resolveInvoicePeriod } from '@/domain/invoices/resolveInvoicePeriod';

const nubank = { diaFechamento: 15, compraNoFechamentoVaiParaProxima: true };
const mercadoPago = { diaFechamento: 15, compraNoFechamentoVaiParaProxima: false };
const ymd = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate()];

describe('invoicePurchaseWindow', () => {
  it('fecha às 00:00: o dia do fechamento anterior abre a fatura', () => {
    const { start, end } = invoicePurchaseWindow(nubank, 2027, 1);
    expect(ymd(start)).toEqual([2026, 12, 15]);
    expect(ymd(end)).toEqual([2027, 1, 14]);
  });

  it('fecha às 23:59: a fatura começa no dia seguinte ao fechamento anterior', () => {
    const { start, end } = invoicePurchaseWindow(mercadoPago, 2027, 1);
    expect(ymd(start)).toEqual([2026, 12, 16]);
    expect(ymd(end)).toEqual([2027, 1, 15]);
  });

  it('bate com resolveInvoicePeriod nas bordas, inclusive em meses curtos', () => {
    for (const card of [nubank, mercadoPago, { ...nubank, diaFechamento: 31 }]) {
      for (const [year, month] of [
        [2027, 1],
        [2027, 3],
        [2028, 3],
      ]) {
        const { start, end } = invoicePurchaseWindow(card, year, month);
        const rule = card.compraNoFechamentoVaiParaProxima;
        expect(resolveInvoicePeriod(card.diaFechamento, start, rule)).toEqual({ year, month });
        expect(resolveInvoicePeriod(card.diaFechamento, end, rule)).toEqual({ year, month });
        const before = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 1);
        expect(resolveInvoicePeriod(card.diaFechamento, before, rule)).not.toEqual({ year, month });
      }
    }
  });
});

describe('defaultPurchaseDateForInvoice', () => {
  const today = new Date(2026, 11, 26, 20, 45);

  it('fatura atual: hoje', () => {
    expect(ymd(defaultPurchaseDateForInvoice(nubank, 2027, 1, today))).toEqual([2026, 12, 26]);
  });

  it('fatura futura: o primeiro dia em que a compra cai nela', () => {
    expect(ymd(defaultPurchaseDateForInvoice(nubank, 2027, 2, today))).toEqual([2027, 1, 15]);
  });

  it('fatura passada: também o primeiro dia dela', () => {
    expect(ymd(defaultPurchaseDateForInvoice(mercadoPago, 2026, 11, today))).toEqual([
      2026, 10, 16,
    ]);
  });
});
