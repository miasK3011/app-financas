import type { SyncSummary } from '@/repositories/openFinanceRepository';

export type SyncState = { emAndamento: boolean; resumo: SyncSummary | null };

let state: SyncState = { emAndamento: false, resumo: null };
const listeners = new Set<() => void>();

/** A sincronização pode ter começado em outra tela, ou ao abrir o app. */
export function getSyncState(): SyncState {
  return state;
}

export function setSyncState(next: SyncState): void {
  state = next;
  for (const listener of [...listeners]) listener();
}

export function subscribeToSyncState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
