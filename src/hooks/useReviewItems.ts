import { useCallback, useState } from 'react';

import {
  countReviewItems,
  listReviewItems,
  type ReviewItem,
} from '@/repositories/externalEntriesRepository';
import { type BankQuestion, listBankQuestions } from '@/repositories/openFinanceRepository';

import { useRefreshOnFocus } from './useRefreshOnFocus';

/** Fila de lançamentos em dúvida; `resolvidos` conta os desta visita ("2 de 3"). */
export function useReviewItems() {
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [questions, setQuestions] = useState<BankQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [resolvidos, setResolvidos] = useState(0);

  const refresh = useCallback(async () => {
    try {
      setItems(await listReviewItems());
      setQuestions(await listBankQuestions());
    } finally {
      setLoading(false);
    }
  }, []);

  useRefreshOnFocus(refresh);

  const advance = useCallback(async () => {
    await refresh();
    setResolvidos((current) => current + 1);
  }, [refresh]);

  return { items, questions, loading, resolvidos, refresh, advance };
}

/** Quantos lançamentos esperam decisão — contador em Mais. */
export function useReviewCount(): number {
  const [total, setTotal] = useState(0);
  const refresh = useCallback(async () => {
    const [items, questions] = await Promise.all([countReviewItems(), listBankQuestions()]);
    setTotal(items + questions.length);
  }, []);
  useRefreshOnFocus(refresh);
  return total;
}
