import { useCallback, useState } from 'react';

import { type ConnectionOverview, listConnections } from '@/repositories/openFinanceRepository';
import { getServerAccess } from '@/repositories/serverCredentials';

import { useRefreshOnFocus } from './useRefreshOnFocus';

export function useOpenFinance() {
  const [ligado, setLigado] = useState(false);
  const [connections, setConnections] = useState<ConnectionOverview[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const [access, list] = await Promise.all([getServerAccess(), listConnections()]);
      setLigado(access !== null);
      setConnections(list);
    } finally {
      setLoading(false);
    }
  }, []);
  useRefreshOnFocus(refresh);

  return { ligado, connections, loading, refresh };
}
