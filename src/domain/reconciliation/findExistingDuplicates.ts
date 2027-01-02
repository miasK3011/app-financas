import { differenceInCalendarDays, isSameDay } from 'date-fns';

import { anchorDate, type PurchaseOrigin } from '@/domain/installments/anchorInstallment';

import { isSameNameTruncated } from './normalizeDescription';
import { scoreMatch } from './scoreMatch';
import type { Candidate, Comparable, InvoicePeriod } from './types';

/** Uma Compra já gravada, com todas as suas Parcelas. */
export type ExistingPurchase = Omit<Comparable, 'valor' | 'faturaPeriodo'> & {
  compraId: string;
  origem: PurchaseOrigin;
  loteImportacaoId: string | null;
  dataCompra: Date;
  dataAncora?: Date | null;
  criadoEm: Date;
  parcelas: { numero: number; valor: number; faturaPeriodo: InvoicePeriod | null }[];
};

export type DuplicatePair = { compraAId: string; compraBId: string };

/** Maior janela de data que `scoreMatch` aceita para compra à vista. */
const MAX_DAYS = 5;

/** Par em ordem fixa — mesma forma da PK de `duplicatas_descartadas`. */
export function duplicatePair(a: string, b: string): DuplicatePair {
  return a < b ? { compraAId: a, compraBId: b } : { compraAId: b, compraBId: a };
}

function canBeDuplicates(a: ExistingPurchase, b: ExistingPurchase): boolean {
  if (a.origem === 'OPEN_FINANCE' && b.origem === 'OPEN_FINANCE') {
    // Uma compra que entrou em duas porque o banco cortou o nome das parcelas
    // seguintes. Começando na mesma parcela, são dois gastos reais.
    return (
      a.parcelasTotal > 1 &&
      a.parcelas[0]?.numero !== b.parcelas[0]?.numero &&
      isSameDay(a.dataCompra, b.dataCompra) &&
      isSameNameTruncated(a.descricao, b.descricao)
    );
  }
  if (a.origem === b.origem) {
    // Repetições digitadas ou do mesmo arquivo são gastos reais.
    if (a.origem !== 'CSV_IMPORT' || a.loteImportacaoId === b.loteImportacaoId) return false;
    // O banco informa a data exata: dias diferentes são compras diferentes.
    if (a.parcelasTotal === 1 && !isSameDay(a.dataCompra, b.dataCompra)) return false;
  }
  return true;
}

function sharesAnInstallment(a: ExistingPurchase, b: ExistingPurchase): boolean {
  return a.parcelas.some((left) =>
    b.parcelas.some((right) => {
      if (left.numero !== right.numero) return false;
      const candidate: Candidate = {
        ...b,
        numeroParcela: right.numero,
        valor: right.valor,
        faturaPeriodo: right.faturaPeriodo,
        chavesLigadas: [],
      };
      const entry = {
        ...a,
        chave: a.compraId,
        fonte: 'CSV_IMPORT' as const,
        data: anchorDate(a),
        parcelaNumero: left.numero,
        valor: left.valor,
        faturaPeriodo: left.faturaPeriodo,
      };
      return scoreMatch(entry, candidate) !== null;
    }),
  );
}

/**
 * Possíveis duplicatas anteriores à conciliação (FR-014, research R9).
 * Só aponta pares: quem decide é sempre o usuário.
 */
export function findExistingDuplicates(
  purchases: ExistingPurchase[],
  dismissed: DuplicatePair[],
): DuplicatePair[] {
  const ignored = new Set(dismissed.map((pair) => `${pair.compraAId}|${pair.compraBId}`));

  const buckets = new Map<string, ExistingPurchase[]>();
  for (const purchase of purchases) {
    const key = `${purchase.cartaoId}|${purchase.parcelasTotal}`;
    buckets.set(key, [...(buckets.get(key) ?? []), purchase]);
  }

  const pairs: DuplicatePair[] = [];
  for (const bucket of buckets.values()) {
    const sorted = [...bucket].sort((a, b) => a.dataCompra.getTime() - b.dataCompra.getTime());
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const [a, b] = [sorted[i], sorted[j]];
        const tooFar = differenceInCalendarDays(b.dataCompra, a.dataCompra) > MAX_DAYS;
        // Parceladas podem coincidir pela fatura, com datas distantes.
        if (tooFar && a.parcelasTotal === 1) break;
        if (!canBeDuplicates(a, b)) continue;
        const pair = duplicatePair(a.compraId, b.compraId);
        if (ignored.has(`${pair.compraAId}|${pair.compraBId}`)) continue;
        if (sharesAnInstallment(a, b)) pairs.push(pair);
      }
    }
  }
  return pairs;
}
