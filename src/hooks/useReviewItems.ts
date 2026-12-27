import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import {
  countReviewItems,
  listReviewItems,
  type ReviewItem,
} from '@/repositories/externalEntriesRepository';

/** Fila de lançamentos em dúvida; `resolvidos` conta os desta visita ("2 de 3"). */
export function useReviewItems() {
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [resolvidos, setResolvidos] = useState(0);

  const refresh = useCallback(async () => {
    try {
      setItems(await listReviewItems());
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  const advance = useCallback(async () => {
    await refresh();
    setResolvidos((current) => current + 1);
  }, [refresh]);

  return { items, loading, resolvidos, refresh, advance };
}

/** Quantos lançamentos esperam decisão — contador em Mais. */
export function useReviewCount(): number {
  const [total, setTotal] = useState(0);
  useFocusEffect(
    useCallback(() => {
      countReviewItems().then(setTotal);
    }, []),
  );
  return total;
}
