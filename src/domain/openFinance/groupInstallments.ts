import { addMonths, differenceInCalendarDays, format } from 'date-fns';

import {
  isSameNameTruncated,
  normalizeDescription,
} from '@/domain/reconciliation/normalizeDescription';

import type { BankEntry } from './types';

type Installment = Pick<
  BankEntry,
  'descricao' | 'valor' | 'data' | 'parcelaNumero' | 'parcelasTotal'
>;

/** Centavos do arredondamento caem em parcelas diferentes. */
function sameValue(a: Installment, b: Installment): boolean {
  return Math.abs(a.valor - b.valor) <= a.parcelasTotal;
}

/**
 * Junta as parcelas de uma mesma compra (research R8), em ordem crescente.
 * Compras idênticas no mesmo dia são intercambiáveis: a enésima repetição de
 * cada número vai para o enésimo grupo. Sem a data da compra não dá para
 * saber se são idênticas, e as repetidas viram `ambiguos`.
 */
export function groupInstallments(entries: BankEntry[]): {
  grupos: BankEntry[][];
  ambiguos: BankEntry[];
} {
  const plans: BankEntry[][] = [];
  const byIdentity = new Map<string, BankEntry[][]>();
  const sorted = [...entries].sort((a, b) => a.parcelaNumero - b.parcelaNumero);
  for (const entry of sorted) {
    // Com o dia da compra, o nome pode vir cortado; sem ele, só o nome inteiro separa.
    const identity = [
      entry.dataCompra
        ? format(entry.dataCompra, 'yyyy-MM-dd')
        : normalizeDescription(entry.descricao),
      entry.parcelasTotal,
    ].join('|');
    const siblings = byIdentity.get(identity) ?? [];
    byIdentity.set(identity, siblings);
    const plan = siblings.find(
      ([first]) => sameValue(first, entry) && isSameNameTruncated(first.descricao, entry.descricao),
    );
    if (plan) {
      plan.push(entry);
    } else {
      const created = [entry];
      siblings.push(created);
      plans.push(created);
    }
  }

  const grupos: BankEntry[][] = [];
  const ambiguos: BankEntry[] = [];
  for (const plan of plans) {
    const copies: BankEntry[][] = [];
    const seen = new Map<number, number>();
    for (const entry of plan) {
      const index = seen.get(entry.parcelaNumero) ?? 0;
      seen.set(entry.parcelaNumero, index + 1);
      (copies[index] ??= []).push(entry);
    }
    if (copies.length > 1 && plan[0].dataCompra === null) ambiguos.push(...plan);
    else grupos.push(...copies);
  }
  return { grupos, ambiguos };
}

/** Se `later` é a continuação, meses depois, da compra que já trouxe `earlier`. */
export function continuesPlan(earlier: Installment, later: Installment): boolean {
  const months = later.parcelaNumero - earlier.parcelaNumero;
  if (months <= 0 || later.parcelasTotal !== earlier.parcelasTotal) return false;
  if (!sameValue(earlier, later)) return false;
  if (!isSameNameTruncated(earlier.descricao, later.descricao)) return false;
  // A 1ª parcela traz o dia da compra; as outras, o da cobrança.
  const expected = addMonths(earlier.data, months);
  return Math.abs(differenceInCalendarDays(later.data, expected)) <= 31;
}
