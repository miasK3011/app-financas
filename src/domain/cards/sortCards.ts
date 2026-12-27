/** Ordenações da tela Cartões. */
export type CardSort = 'NOME' | 'MAIOR_FATURA' | 'MAIS_USADO';

export const CARD_SORT_OPTIONS: readonly { value: CardSort; label: string }[] = [
  { value: 'NOME', label: 'Nome' },
  { value: 'MAIOR_FATURA', label: 'Maior fatura' },
  { value: 'MAIS_USADO', label: 'Mais usado' },
];

type SortableCard = { id: string; nome: string; arquivadoEm: Date | null };

const byName = (a: SortableCard, b: SortableCard) =>
  a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' });

/**
 * Ordena os cartões da tela Cartões. Arquivados ficam sempre no fim
 * (também ordenados). Empates — e cartões sem fatura/uso — caem na
 * ordem por nome.
 *
 * @param openTotals total das faturas abertas por cartão (centavos)
 * @param usage nº de compras recentes por cartão
 */
export function sortCards<T extends SortableCard>(
  cards: readonly T[],
  sort: CardSort,
  openTotals: Readonly<Record<string, number>>,
  usage: Readonly<Record<string, number>>,
): T[] {
  const metric = (card: T) =>
    sort === 'MAIOR_FATURA'
      ? (openTotals[card.id] ?? 0)
      : sort === 'MAIS_USADO'
        ? (usage[card.id] ?? 0)
        : 0;

  return [...cards].sort((a, b) => {
    const archived = Number(Boolean(a.arquivadoEm)) - Number(Boolean(b.arquivadoEm));
    if (archived !== 0) return archived;
    const diff = metric(b) - metric(a);
    return diff !== 0 ? diff : byName(a, b);
  });
}
