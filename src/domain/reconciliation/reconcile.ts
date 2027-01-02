import { format, isSameDay } from 'date-fns';

import { anchorDate } from '@/domain/installments/anchorInstallment';

import { normalizeDescription } from './normalizeDescription';
import { scoreMatch } from './scoreMatch';
import type { Candidate, Comparable, IncomingEntry, MatchScore, Outcome } from './types';

type Group<T> = { items: T[] };
type Edge = { entryGroup: number; candidateGroup: number; score: MatchScore };

function identityOf(item: Comparable, date: Date, numero: number): string {
  return [
    item.cartaoId,
    format(date, 'yyyy-MM-dd'),
    item.valor,
    normalizeDescription(item.descricao),
    `${numero}/${item.parcelasTotal}`,
    item.assinaturaId,
    item.estabelecimentoId,
  ].join('|');
}

function groupBy<T>(items: T[], keyOf: (item: T) => string): Group<T>[] {
  const groups = new Map<string, Group<T>>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.items.push(item);
    else groups.set(key, { items: [item] });
  }
  return Array.from(groups.values());
}

/**
 * Parcela já ligada a uma linha que NÃO veio neste lote: o banco pode ter
 * mudado o título, então ainda pode ser a mesma — mas só como dúvida, e
 * só no mesmo dia (ou mesma fatura, se parcelada). Sem essa restrição, o
 * mesmo café em dias próximos viraria pergunta toda vez.
 */
export function scoreRespectingLinks(
  entry: IncomingEntry,
  candidate: Candidate,
): MatchScore | null {
  const score = scoreMatch(entry, candidate);
  if (score === null || candidate.chavesLigadas.length === 0) return score;
  const plausible = entry.parcelasTotal > 1 || isSameDay(entry.data, candidate.dataCompra);
  return plausible ? 'FRACO' : null;
}

/**
 * Decide o lote inteiro (`contracts/reconciliation.md` § reconcile): na
 * dúvida devolve `REVISAR`, porque ligar errado esconde um gasto real.
 */
export function reconcile(
  entries: IncomingEntry[],
  candidates: Candidate[],
  known: ReadonlySet<string>,
): Outcome[] {
  const presentKeys = new Set(entries.map((entry) => entry.chave));
  const fresh = entries.filter((entry) => !known.has(entry.chave));
  const available = candidates.filter(
    (candidate) => !candidate.chavesLigadas.some((chave) => presentKeys.has(chave)),
  );

  const entryGroups = groupBy(fresh, (entry) => identityOf(entry, entry.data, entry.parcelaNumero));
  const candidateGroups = groupBy(
    available,
    (item) =>
      `${identityOf(item, anchorDate(item), item.numeroParcela)}|${item.chavesLigadas.length > 0}`,
  );
  for (const group of candidateGroups) {
    group.items.sort((a, b) => a.criadoEm.getTime() - b.criadoEm.getTime());
  }

  const edges: Edge[] = [];
  entryGroups.forEach((entryGroup, entryIndex) => {
    candidateGroups.forEach((candidateGroup, candidateIndex) => {
      const score = scoreRespectingLinks(entryGroup.items[0], candidateGroup.items[0]);
      if (score) edges.push({ entryGroup: entryIndex, candidateGroup: candidateIndex, score });
    });
  });

  const outcomes = new Map<string, Outcome>();
  const isLive = (edge: Edge) =>
    entryGroups[edge.entryGroup].items.length > 0 &&
    candidateGroups[edge.candidateGroup].items.length > 0;

  // Pares exatos primeiro: tiram do caminho o que é óbvio, e o resto
  // deixa de parecer ambíguo.
  const passes: MatchScore[][] = [['EXATO'], ['EXATO', 'FORTE']];
  for (const accepted of passes) {
    const live = edges.filter((edge) => accepted.includes(edge.score) && isLive(edge));
    const unique = live.filter(
      (edge) =>
        live.filter((other) => other.entryGroup === edge.entryGroup).length === 1 &&
        live.filter((other) => other.candidateGroup === edge.candidateGroup).length === 1,
    );
    for (const edge of unique) {
      const entryItems = entryGroups[edge.entryGroup].items;
      const candidateItems = candidateGroups[edge.candidateGroup].items;
      const pairs = Math.min(entryItems.length, candidateItems.length);
      const linkedCandidates = candidateItems.splice(0, pairs);
      entryItems.splice(0, pairs).forEach((entry, index) => {
        const { compraId, numeroParcela } = linkedCandidates[index];
        outcomes.set(entry.chave, { tipo: 'LIGAR', chave: entry.chave, compraId, numeroParcela });
      });
    }
  }

  entryGroups.forEach((group, index) => {
    const doubtful = edges.some((edge) => edge.entryGroup === index && isLive(edge));
    for (const { chave } of group.items) {
      outcomes.set(chave, { tipo: doubtful ? 'REVISAR' : 'CRIAR', chave });
    }
  });

  return entries.map(
    ({ chave }): Outcome => outcomes.get(chave) ?? { tipo: 'JA_CONHECIDO', chave },
  );
}
