import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { onDataChanged } from '@/services/dataChanged';

/**
 * Recarrega ao ganhar foco e, enquanto a tela está aberta, quando uma
 * sincronização em segundo plano muda os dados por trás dela.
 */
export function useRefreshOnFocus(refresh: () => Promise<void>): void {
  useFocusEffect(
    useCallback(() => {
      refresh();
      return onDataChanged(refresh);
    }, [refresh]),
  );
}
