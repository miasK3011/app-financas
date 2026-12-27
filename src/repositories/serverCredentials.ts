import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

// FR-016: endereço e chave só existem aqui, no armazenamento seguro do
// celular. Nunca no SQLite, no backup, em log ou em mensagem de erro.
const URL_KEY = 'open_finance_servidor_url';
const TOKEN_KEY = 'open_finance_servidor_chave';

export type ServerAccess = { url: string; token: string };

/** `null` enquanto o servidor não foi configurado e testado. */
export async function getServerAccess(): Promise<ServerAccess | null> {
  const [url, token] = await Promise.all([
    SecureStore.getItemAsync(URL_KEY),
    SecureStore.getItemAsync(TOKEN_KEY),
  ]);
  return url && token ? { url, token } : null;
}

/**
 * Chave que a pessoa cola na Cloudflare. Guardada já na primeira vez: quem
 * sai do app para publicar o servidor precisa encontrar a mesma ao voltar.
 */
export async function getOrCreateToken(): Promise<string> {
  const saved = await SecureStore.getItemAsync(TOKEN_KEY);
  if (saved) return saved;
  const token = Array.from(await Crypto.getRandomBytesAsync(32), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  await SecureStore.setItemAsync(TOKEN_KEY, token);
  return token;
}

/** Endereço sem barra final, ou `null` se não for `https://` com domínio. */
export function normalizeServerUrl(raw: string): string | null {
  const match = /^https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?)\/*$/i.exec(raw.trim());
  return match ? `https://${match[1].toLowerCase()}` : null;
}

export async function saveServerUrl(raw: string): Promise<void> {
  const url = normalizeServerUrl(raw);
  if (!url) throw new Error('O endereço precisa começar com https://');
  await SecureStore.setItemAsync(URL_KEY, url);
}

export async function clearServerAccess(): Promise<void> {
  await Promise.all([SecureStore.deleteItemAsync(URL_KEY), SecureStore.deleteItemAsync(TOKEN_KEY)]);
}
