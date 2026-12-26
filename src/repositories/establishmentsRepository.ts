import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { z } from 'zod';

import { BRANDFETCH_CLIENT_ID } from '@/config/brandfetch';
import { db } from '@/db/client';
import { categorias, compras, estabelecimentos, padroesReconhecimento } from '@/db/schema';
import { matchEstablishment } from '@/domain/establishmentMatching/matchEstablishment';
import { reevaluateUnassignedTransactions } from '@/domain/establishmentMatching/reevaluateUnassignedTransactions';

export type Establishment = typeof estabelecimentos.$inferSelect;
export type RecognitionPattern = typeof padroesReconhecimento.$inferSelect;

export const establishmentInputSchema = z.object({
  nomeExibicao: z.string().min(1),
  iconeRespaldo: z.string().min(1),
  dominio: z.string().optional(),
  categoriaId: z.string().optional(),
});

export type EstablishmentInput = z.infer<typeof establishmentInputSchema>;

export async function createEstablishment(input: EstablishmentInput): Promise<Establishment> {
  const parsed = establishmentInputSchema.parse(input);
  const [establishment] = await db
    .insert(estabelecimentos)
    .values({
      id: randomUUID(),
      nomeExibicao: parsed.nomeExibicao,
      iconeRespaldo: parsed.iconeRespaldo,
      dominio: parsed.dominio ?? null,
      logoCachePath: null,
      categoriaId: parsed.categoriaId ?? null,
      criadoEm: new Date(),
    })
    .returning();
  return establishment;
}

export type UpdateEstablishmentInput = {
  nomeExibicao?: string;
  iconeRespaldo?: string;
  dominio?: string | null;
  categoriaId?: string | null;
};

export async function updateEstablishment(
  id: string,
  updates: UpdateEstablishmentInput,
): Promise<void> {
  const previous = 'categoriaId' in updates ? await getEstablishment(id) : undefined;
  await db.update(estabelecimentos).set(updates).where(eq(estabelecimentos.id, id));

  if (previous && updates.categoriaId && updates.categoriaId !== previous.categoriaId) {
    await propagateCategoryToPurchases(id, updates.categoriaId, previous.categoriaId);
  }
}

/**
 * Herança de Categoria: ao definir/trocar a Categoria de um
 * Estabelecimento, as Compras dele passam a usá-la — mas só as que não
 * têm Categoria, ou que ainda estão com a Categoria ANTIGA do
 * Estabelecimento (presumidamente herdada). Uma Categoria escolhida
 * pelo usuário que difere da do Estabelecimento nunca é sobrescrita.
 * Remover a Categoria do Estabelecimento não mexe nas Compras.
 */
async function propagateCategoryToPurchases(
  establishmentId: string,
  categoriaId: string,
  previousCategoriaId: string | null,
): Promise<void> {
  const semCategoria = isNull(compras.categoriaId);
  await db
    .update(compras)
    .set({ categoriaId })
    .where(
      and(
        eq(compras.estabelecimentoId, establishmentId),
        previousCategoriaId
          ? or(semCategoria, eq(compras.categoriaId, previousCategoriaId))
          : semCategoria,
      ),
    );
}

/** Categoria herdada por uma Compra nova sem Categoria própria. */
export async function getEstablishmentCategoryId(
  establishmentId: string | null | undefined,
): Promise<string | null> {
  if (!establishmentId) return null;
  const establishment = await getEstablishment(establishmentId);
  return establishment?.categoriaId ?? null;
}

export async function listEstablishments(): Promise<Establishment[]> {
  return db.select().from(estabelecimentos);
}

export type EstablishmentWithPatternCount = Establishment & {
  patternCount: number;
  categoriaNome: string | null;
};

/**
 * Para a lista de Estabelecimentos (T118) — quantidade de padrões
 * cadastrados de cada um e o nome da Categoria padrão.
 */
export async function listEstablishmentsWithPatternCount(): Promise<
  EstablishmentWithPatternCount[]
> {
  const [establishmentsList, patterns, categoryList] = await Promise.all([
    listEstablishments(),
    db.select().from(padroesReconhecimento),
    db.select({ id: categorias.id, nome: categorias.nome }).from(categorias),
  ]);

  return establishmentsList.map((establishment) => ({
    ...establishment,
    patternCount: patterns.filter((pattern) => pattern.estabelecimentoId === establishment.id)
      .length,
    categoriaNome:
      categoryList.find((category) => category.id === establishment.categoriaId)?.nome ?? null,
  }));
}

export async function getEstablishment(id: string): Promise<Establishment | undefined> {
  const [establishment] = await db
    .select()
    .from(estabelecimentos)
    .where(eq(estabelecimentos.id, id));
  return establishment;
}

export async function listPatternsForEstablishment(
  establishmentId: string,
): Promise<RecognitionPattern[]> {
  return db
    .select()
    .from(padroesReconhecimento)
    .where(eq(padroesReconhecimento.estabelecimentoId, establishmentId));
}

/**
 * FR-033: casa uma descrição contra TODOS os padrões cadastrados —
 * usada por `purchasesRepository`/`csvImportRepository` ao criar uma
 * Compra nova (matching automático).
 */
export async function matchEstablishmentForDescription(descricao: string): Promise<string | null> {
  const rows = await db
    .select({
      estabelecimentoId: padroesReconhecimento.estabelecimentoId,
      texto: padroesReconhecimento.texto,
      estabelecimentoCriadoEm: estabelecimentos.criadoEm,
    })
    .from(padroesReconhecimento)
    .innerJoin(estabelecimentos, eq(padroesReconhecimento.estabelecimentoId, estabelecimentos.id));

  return matchEstablishment(descricao, rows);
}

/**
 * FR-035: aplica um Padrão recém-criado às Compras ainda sem
 * Estabelecimento nenhum — nunca sobrescreve uma associação manual
 * (candidatas já filtradas por `estabelecimentoId IS NULL`, então
 * `estabelecimentoManual` só entra como segunda defesa via o próprio
 * domínio — FR-034).
 */
async function applyPatternToUnassignedTransactions(pattern: {
  texto: string;
  estabelecimentoId: string;
}): Promise<void> {
  const candidates = await db
    .select({
      id: compras.id,
      descricao: compras.descricao,
      estabelecimentoManual: compras.estabelecimentoManual,
    })
    .from(compras)
    .where(isNull(compras.estabelecimentoId));

  const matchingIds = reevaluateUnassignedTransactions(
    { texto: pattern.texto },
    candidates.map((row) => ({
      compraId: row.id,
      descricao: row.descricao,
      estabelecimentoManual: row.estabelecimentoManual,
    })),
  );

  if (matchingIds.length > 0) {
    await db
      .update(compras)
      .set({ estabelecimentoId: pattern.estabelecimentoId })
      .where(inArray(compras.id, matchingIds));

    // Compras recém-associadas sem Categoria herdam a do Estabelecimento.
    const categoriaId = await getEstablishmentCategoryId(pattern.estabelecimentoId);
    if (categoriaId) {
      await db
        .update(compras)
        .set({ categoriaId })
        .where(and(inArray(compras.id, matchingIds), isNull(compras.categoriaId)));
    }
  }
}

/** FR-032/FR-035: cria o Padrão e retroatribui automaticamente as Compras elegíveis. */
export async function addPattern(
  establishmentId: string,
  texto: string,
): Promise<RecognitionPattern> {
  const [pattern] = await db
    .insert(padroesReconhecimento)
    .values({ id: randomUUID(), estabelecimentoId: establishmentId, texto })
    .returning();

  await applyPatternToUnassignedTransactions({ texto, estabelecimentoId: establishmentId });
  return pattern;
}

export async function deletePattern(id: string): Promise<void> {
  await db.delete(padroesReconhecimento).where(eq(padroesReconhecimento.id, id));
}

const LOGO_FETCH_TIMEOUT_MS = 5000;
/** A CDN busca marcas novas sob demanda: a 1ª consulta pode dar 404 e a seguinte já achar. */
const LOGO_RETRY_DELAY_MS = 1500;

/** Content-types de imagem aceitos como logotipo → extensão do arquivo em cache. */
const IMAGE_EXTENSION_BY_CONTENT_TYPE: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/svg+xml': 'svg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

/** Sem client ID não há busca de logotipo — a tela nem mostra o preview. */
export const isLogoLookupAvailable = Boolean(BRANDFETCH_CLIENT_ID);

/** `"https://www.ifood.com.br/algo"` → `"www.ifood.com.br"`; `""` se não sobrar nada. */
export function normalizeDomain(dominio: string): string {
  return dominio
    .trim()
    .replace(/^[a-z]+:\/\//i, '')
    .split(/[/?#]/)[0]
    .toLowerCase();
}

function logosDirectory(): Directory {
  const dir = new Directory(Paths.cache, 'logos');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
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
 * FR-036/Princípio I: busca best-effort do logotipo na Brandfetch CDN e
 * o grava num arquivo de PREVIEW (`logos/preview-*`) — usado pela tela
 * de Estabelecimento pra mostrar o logotipo enquanto o domínio é
 * digitado. Só vira o logotipo do Estabelecimento via
 * `saveEstablishmentLogo`; descartar com `discardLogoPreview`.
 *
 * A resposta só é aceita se o `content-type` for de imagem: sem
 * `BRANDFETCH_CLIENT_ID` válido a CDN redireciona (200 final) pra uma
 * página HTML de erro, que não pode ser cacheada como logotipo.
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
    console.warn('[estabelecimentos] falha ao buscar logotipo (best-effort, ignorada)', error);
    return { status: 'error' };
  }
}

/** Apaga um arquivo de preview que não foi salvo (domínio trocado, tela fechada). */
export function discardLogoPreview(uri: string): void {
  if (!uri.includes('/logos/preview-')) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // best-effort — é só cache
  }
}

/**
 * Define o logotipo do Estabelecimento a partir de um preview baixado
 * (renomeado pra `logos/<id>-<timestamp>.<ext>` — um URI novo a cada
 * troca evita que o cache de imagem mostre o logotipo anterior), ou
 * remove o logotipo com `null`. Retorna o URI salvo.
 */
export async function saveEstablishmentLogo(
  establishmentId: string,
  previewUri: string | null,
): Promise<string | null> {
  let savedUri: string | null = null;
  if (previewUri) {
    const file = new File(previewUri);
    const extension = file.extension || '.img';
    const newName = `${establishmentId}-${Date.now()}${extension}`;
    file.rename(newName);
    savedUri = new File(logosDirectory(), newName).uri;
  }

  const previous = await getEstablishment(establishmentId);
  await db
    .update(estabelecimentos)
    .set({ logoCachePath: savedUri })
    .where(eq(estabelecimentos.id, establishmentId));

  // Só apaga arquivos deste Estabelecimento — no formato antigo
  // (`<dominio>.webp`), outro Estabelecimento do mesmo domínio podia
  // estar usando o mesmo arquivo.
  const oldUri = previous?.logoCachePath;
  if (oldUri && oldUri !== savedUri && oldUri.includes(`/logos/${establishmentId}-`)) {
    try {
      const oldFile = new File(oldUri);
      if (oldFile.exists) oldFile.delete();
    } catch {
      // best-effort — é só cache
    }
  }
  return savedUri;
}

/**
 * Busca e já salva o logotipo, "fire and forget" — usada quando o
 * Estabelecimento é salvo antes de o preview terminar. Sem logotipo
 * encontrado (ou offline), mantém o que já estava salvo.
 */
export async function fetchAndCacheLogo(establishmentId: string, dominio: string): Promise<void> {
  const result = await downloadLogoPreview(dominio);
  if (result.status === 'found') {
    await saveEstablishmentLogo(establishmentId, result.uri);
  }
}
