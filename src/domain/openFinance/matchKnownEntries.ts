import { differenceInCalendarDays, format, isSameDay } from 'date-fns';

import {
  isNameCompatible,
  normalizeDescription,
} from '@/domain/reconciliation/normalizeDescription';

import type { BankEntry } from './types';

/** Um lançamento do banco já recebido em outra sincronização. */
export type KnownEntry = Pick<
  BankEntry,
  'chave' | 'descricao' | 'valor' | 'data' | 'parcelaNumero' | 'parcelasTotal'
> & {
  id: string;
  /** `false`: o usuário já disse para manter a compra mesmo sem o banco. */
  acompanhado: boolean;
};

export type KnownChange = 'VALOR' | 'DATA' | 'ID';

export type KnownMatch = {
  conhecidos: { entry: BankEntry; knownId: string; mudou: KnownChange[] }[];
  /** Parece um que sumiu, mas mudou demais para decidir sozinho. */
  duvidas: { entry: BankEntry; knownId: string }[];
  novos: BankEntry[];
  /** Ids locais do que o banco não mandou mais. */
  ausentes: string[];
};

const SIMILAR_DAYS = 5;
const SIMILAR_VALUE_PERCENT = 20;

type Comparable = Omit<KnownEntry, 'id' | 'acompanhado'>;

function contentKey(item: Comparable): string {
  return [
    // A data de cobrança de uma parcela é do banco, não da compra: pode variar.
    item.parcelasTotal > 1 ? '' : format(item.data, 'yyyy-MM-dd'),
    item.valor,
    `${item.parcelaNumero}/${item.parcelasTotal}`,
    normalizeDescription(item.descricao),
  ].join('|');
}

export function isSimilar(a: Comparable, b: Comparable): boolean {
  if (a.parcelaNumero !== b.parcelaNumero || a.parcelasTotal !== b.parcelasTotal) return false;
  if (Math.sign(a.valor) !== Math.sign(b.valor)) return false;
  if (Math.abs(differenceInCalendarDays(a.data, b.data)) > SIMILAR_DAYS) return false;
  const reference = Math.max(Math.abs(a.valor), Math.abs(b.valor));
  const closeValue = Math.abs(a.valor - b.valor) * 100 <= reference * SIMILAR_VALUE_PERCENT;
  return closeValue && isNameCompatible(a.descricao, b.descricao);
}

/**
 * Casa o que chegou com o já recebido, mesmo com id trocado (research R7).
 * Só procura id trocado entre os que SUMIRAM: dois gastos iguais de verdade
 * continuam os dois na resposta.
 */
export function matchKnownEntries(incoming: BankEntry[], known: KnownEntry[]): KnownMatch {
  const result: KnownMatch = { conhecidos: [], duvidas: [], novos: [], ausentes: [] };
  const byKey = new Map(known.map((item) => [item.chave, item]));
  const missing = new Set(known);

  const unmatched = incoming.filter((entry) => {
    const same = byKey.get(entry.chave);
    if (!same) return true;
    missing.delete(same);
    const mudou: KnownChange[] = [];
    if (same.valor !== entry.valor) mudou.push('VALOR');
    if (!isSameDay(same.data, entry.data)) mudou.push('DATA');
    result.conhecidos.push({ entry, knownId: same.id, mudou });
    return false;
  });

  const missingByContent = new Map<string, KnownEntry[]>();
  for (const item of missing) {
    const key = contentKey(item);
    missingByContent.set(key, [...(missingByContent.get(key) ?? []), item]);
  }
  const stillNew = unmatched.filter((entry) => {
    const same = missingByContent.get(contentKey(entry))?.shift();
    if (!same) return true;
    missing.delete(same);
    result.conhecidos.push({ entry, knownId: same.id, mudou: ['ID'] });
    return false;
  });

  const claimed = new Set<string>();
  for (const entry of stillNew) {
    const similar = [...missing].find(
      (item) => item.acompanhado && !claimed.has(item.id) && isSimilar(entry, item),
    );
    if (similar) {
      claimed.add(similar.id);
      result.duvidas.push({ entry, knownId: similar.id });
    } else {
      result.novos.push(entry);
    }
  }

  result.ausentes = [...missing].map((item) => item.id);
  return result;
}
