import { eq, isNotNull } from 'drizzle-orm';

import { db } from '@/db/client';
import { cartoes, estabelecimentos } from '@/db/schema';

import {
  adoptLogoPreview,
  downloadLogoPreview,
  isInLogosDirectory,
  isLogoLookupAvailable,
  logoFileExists,
  moveLogoToLogosDirectory,
} from './logoStore';

type LogoOwnerTable = typeof cartoes | typeof estabelecimentos;

/** Uma tentativa de download por dono por sessão (FR-060). */
const attemptedThisSession = new Set<string>();
let running: Promise<void> | null = null;

async function refreshTable(table: LogoOwnerTable): Promise<void> {
  const rows = await db
    .select({ id: table.id, dominio: table.dominio, logoCachePath: table.logoCachePath })
    .from(table)
    .where(isNotNull(table.logoCachePath));

  for (const row of rows) {
    const uri = row.logoCachePath;
    if (!uri) continue;
    const setUri = (logoCachePath: string | null) =>
      db.update(table).set({ logoCachePath }).where(eq(table.id, row.id));

    if (logoFileExists(uri)) {
      // Arquivo do cache legado (antes da FR-060): leva pro diretório permanente.
      if (!isInLogosDirectory(uri)) {
        try {
          await setUri(moveLogoToLogosDirectory(uri));
        } catch (error) {
          console.warn('[logos] falha ao mover logotipo do cache', error);
        }
      }
      continue;
    }

    if (!row.dominio) {
      await setUri(null);
      continue;
    }
    if (!isLogoLookupAvailable || attemptedThisSession.has(row.id)) continue;
    attemptedThisSession.add(row.id);

    const result = await downloadLogoPreview(row.dominio);
    if (result.status === 'found') await setUri(adoptLogoPreview(row.id, result.uri));
    // 404 definitivo: não tenta de novo a cada abertura. Erro de rede: mantém para a próxima.
    else if (result.status === 'notFound') await setUri(null);
  }
}

/**
 * FR-060: garante que todo logotipo salvo (de Cartões e
 * Estabelecimentos) exista no diretório permanente — move os arquivos
 * do cache legado e rebaixa, a partir do domínio, os que sumiram
 * (Android limpou o cache, backup restaurado de outro aparelho, salvo
 * sem conexão). Best-effort e em segundo plano: chamar sem `await`.
 */
export function refreshMissingLogos(options: { resetAttempts?: boolean } = {}): Promise<void> {
  if (options.resetAttempts) attemptedThisSession.clear();
  if (running) return running;
  running = (async () => {
    try {
      await refreshTable(cartoes);
      await refreshTable(estabelecimentos);
    } catch (error) {
      console.warn('[logos] falha ao revisar logotipos (best-effort, ignorada)', error);
    } finally {
      running = null;
    }
  })();
  return running;
}
