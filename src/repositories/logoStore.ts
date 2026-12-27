import { Directory, File, Paths } from 'expo-file-system';

import { BRANDFETCH_CLIENT_ID } from '@/config/brandfetch';

/**
 * FR-036/FR-057/FR-060: busca best-effort de logotipos na CDN do
 * Brandfetch e o armazenamento local dos arquivos — compartilhado por
 * Estabelecimentos e Cartões.
 *
 * Os arquivos ficam em `Paths.document/logos` (permanente). Até a
 * FR-060 ficavam em `Paths.cache/logos`, que o Android pode limpar a
 * qualquer momento; `refreshMissingLogos` (logoMaintenance.ts) move os
 * que ainda existirem lá e rebaixa os que sumiram.
 */

const LOGO_FETCH_TIMEOUT_MS = 5000;
/** A CDN busca marcas novas sob demanda: a 1ª consulta pode dar 404 e a seguinte já achar. */
const LOGO_RETRY_DELAY_MS = 1500;

/** Content-types de imagem aceitos como logotipo → extensão do arquivo. */
const IMAGE_EXTENSION_BY_CONTENT_TYPE: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/svg+xml': 'svg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

/** Sem client ID não há busca de logotipo — as telas nem mostram a prévia. */
export const isLogoLookupAvailable = Boolean(BRANDFETCH_CLIENT_ID);

/** `"https://www.ifood.com.br/algo"` → `"www.ifood.com.br"`; `""` se não sobrar nada. */
export function normalizeDomain(dominio: string): string {
  return dominio
    .trim()
    .replace(/^[a-z]+:\/\//i, '')
    .split(/[/?#]/)[0]
    .toLowerCase();
}

export function logosDirectory(): Directory {
  const dir = new Directory(Paths.document, 'logos');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

/** O arquivo está no diretório permanente (e não no cache legado)? */
export function isInLogosDirectory(uri: string): boolean {
  return uri.startsWith(logosDirectory().uri);
}

export function logoFileExists(uri: string): boolean {
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
}

/**
 * URI de um arquivo que não existe, gravado quando o logotipo não pôde
 * ser buscado (sem conexão) ao salvar: `refreshMissingLogos` vê um
 * logotipo "ausente" e o busca de novo na próxima abertura do app.
 */
export function pendingLogoUri(ownerId: string): string {
  return new File(logosDirectory(), `${ownerId}-pending`).uri;
}

export type LogoLookupResult =
  { status: 'found'; uri: string } | { status: 'notFound' } | { status: 'error' };

async function requestLogo(host: string): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), LOGO_FETCH_TIMEOUT_MS);
  try {
    return await fetch(`https://cdn.brandfetch.io/${host}?c=${BRANDFETCH_CLIENT_ID}`, {
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Baixa o logotipo do domínio para um arquivo de PRÉVIA
 * (`logos/preview-*`). Só vira o logotipo de alguém via
 * `adoptLogoPreview`; descartar com `discardLogoPreview`.
 *
 * A resposta só é aceita se o `content-type` for de imagem: sem
 * `BRANDFETCH_CLIENT_ID` válido a CDN redireciona (200 final) pra uma
 * página HTML de erro, que não pode ser guardada como logotipo.
 *
 * Não usa `File.downloadFileAsync` com um diretório de destino: no
 * Android o nome do arquivo sai de `URLUtil.guessFileName` sobre a URL
 * (`…/ifood.com.br`), que mantém a extensão desconhecida `.br` — o
 * arquivo ficava `ifood.com.br` e nunca passava como imagem. Aqui o
 * nome e a extensão são definidos pelo app, a partir do content-type.
 */
export async function downloadLogoPreview(dominio: string): Promise<LogoLookupResult> {
  const host = normalizeDomain(dominio);
  if (!BRANDFETCH_CLIENT_ID || !host) return { status: 'notFound' };

  try {
    let response = await requestLogo(host);
    if (response.status === 404) {
      await new Promise((resolve) => setTimeout(resolve, LOGO_RETRY_DELAY_MS));
      response = await requestLogo(host);
    }
    if (!response.ok) return { status: response.status === 404 ? 'notFound' : 'error' };

    const contentType = (response.headers.get('content-type') ?? '').split(';')[0].trim();
    const extension = IMAGE_EXTENSION_BY_CONTENT_TYPE[contentType.toLowerCase()];
    if (!extension) return { status: 'notFound' };

    const bytes = await response.arrayBuffer();
    const file = new File(logosDirectory(), `preview-${Date.now()}.${extension}`);
    file.create();
    await file.write(bytes);
    return { status: 'found', uri: file.uri };
  } catch (error) {
    console.warn('[logos] falha ao buscar logotipo (best-effort, ignorada)', error);
    return { status: 'error' };
  }
}

/** Apaga um arquivo de prévia que não foi adotado (domínio trocado, tela fechada). */
export function discardLogoPreview(uri: string): void {
  if (!uri.includes('/logos/preview-')) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // best-effort
  }
}

/**
 * Transforma uma prévia no logotipo de `ownerId`, renomeando para
 * `logos/<ownerId>-<timestamp>.<ext>` — um URI novo a cada troca evita
 * que o cache de imagem mostre o logotipo anterior. Retorna o URI.
 */
export function adoptLogoPreview(ownerId: string, previewUri: string): string {
  const file = new File(previewUri);
  const extension = file.extension || '.img';
  const newName = `${ownerId}-${Date.now()}${extension}`;
  file.rename(newName);
  return new File(logosDirectory(), newName).uri;
}

/**
 * Apaga o arquivo antigo de um dono — só se for mesmo dele: no formato
 * antigo (`<dominio>.webp`) dois Estabelecimentos do mesmo domínio
 * podiam compartilhar o arquivo.
 */
export function deleteOwnedLogo(uri: string | null | undefined, ownerId: string): void {
  if (!uri || !uri.includes(`/logos/${ownerId}-`)) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // best-effort
  }
}

/** Move um logotipo do cache legado para o diretório permanente; retorna o novo URI. */
export function moveLogoToLogosDirectory(uri: string): string {
  const file = new File(uri);
  file.moveSync(logosDirectory());
  return file.uri;
}
