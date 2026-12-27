import { GATEWAY_PREFIX, isSpecificName } from '@/domain/reconciliation/normalizeDescription';

/**
 * Padrão a sugerir a partir do nome que veio do banco (FR-035/FR-036 da
 * 004). É sempre um trecho do original, porque os padrões casam por
 * "contém". `null` quando sobraria algo genérico: um padrão como
 * "MERCADO" espalharia a loja errada pelo histórico inteiro.
 */
export function suggestLearnablePattern(descricaoOriginal: string): string | null {
  const pattern = descricaoOriginal
    .replace(GATEWAY_PREFIX, '')
    .replace(/\*[a-z0-9]*\s*$/i, '')
    .replace(/[^\p{L}\p{N}]+$/u, '')
    .trim();
  return isSpecificName(pattern) ? pattern : null;
}
