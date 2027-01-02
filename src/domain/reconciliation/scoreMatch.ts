import { differenceInCalendarDays } from 'date-fns';

import { isNameCompatible } from './normalizeDescription';
import type { Candidate, IncomingEntry, InvoicePeriod, MatchScore } from './types';

const NEAR_DAYS = 3;
const SUBSCRIPTION_DAYS = 5;
const SUBSCRIPTION_VALUE_TOLERANCE_PERCENT = 20;

function samePeriod(a: InvoicePeriod | null, b: InvoicePeriod | null): boolean {
  return a !== null && b !== null && a.year === b.year && a.month === b.month;
}

/**
 * Quão provável é que o lançamento seja esta parcela
 * (`contracts/reconciliation.md` § scoreMatch). `null` = não é.
 */
export function scoreMatch(entry: IncomingEntry, candidate: Candidate): MatchScore | null {
  if (entry.cartaoId !== candidate.cartaoId) return null;
  if (Math.sign(entry.valor) !== Math.sign(candidate.valor)) return null;
  if (entry.parcelasTotal !== candidate.parcelasTotal) return null;
  if (entry.parcelaNumero !== candidate.numeroParcela) return null;
  // Duas assinaturas de mesmo preço no mesmo dia são dois gastos.
  if (
    entry.assinaturaId !== null &&
    candidate.assinaturaId !== null &&
    entry.assinaturaId !== candidate.assinaturaId
  ) {
    return null;
  }

  const isInstallment = entry.parcelasTotal > 1;
  const isSubscription = entry.assinaturaId !== null || candidate.assinaturaId !== null;
  const valueGap = Math.abs(entry.valor - candidate.valor);
  // Centavos do arredondamento podem cair em parcelas diferentes.
  const sameValue = valueGap <= (isInstallment ? entry.parcelasTotal : 0);
  // Antes das contas de data: descarta quase todas as candidatas.
  if (!sameValue && !isSubscription) return null;

  const daysFrom = (date: Date) => Math.abs(differenceInCalendarDays(entry.data, date));
  const days = candidate.dataAncora
    ? Math.min(daysFrom(candidate.dataCompra), daysFrom(candidate.dataAncora))
    : daysFrom(candidate.dataCompra);
  const sameDay = days === 0;
  // A data de uma parcela pode ser a da compra ou a da cobrança (research R4).
  const near =
    days <= NEAR_DAYS ||
    (isInstallment && samePeriod(entry.faturaPeriodo, candidate.faturaPeriodo));

  if (!near && !(isSubscription && days <= SUBSCRIPTION_DAYS)) return null;

  const bothKnown = entry.estabelecimentoId !== null && candidate.estabelecimentoId !== null;
  const sameEstablishment = bothKnown && entry.estabelecimentoId === candidate.estabelecimentoId;
  const conflict = bothKnown && !sameEstablishment;
  const nameOk =
    !conflict && (sameEstablishment || isNameCompatible(entry.descricao, candidate.descricao));

  if (sameValue) {
    if (near && nameOk) return sameDay ? 'EXATO' : 'FORTE';
    if (sameDay && !conflict && !isSubscription) return 'FORTE';
    return 'FRACO';
  }

  // Assinatura que mudou de preço: só com nome compatível, e sempre pergunta.
  const reference = Math.max(Math.abs(entry.valor), Math.abs(candidate.valor));
  const withinTolerance = valueGap * 100 <= reference * SUBSCRIPTION_VALUE_TOLERANCE_PERCENT;
  return withinTolerance && nameOk ? 'FRACO' : null;
}
