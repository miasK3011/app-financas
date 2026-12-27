import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';
import { z } from 'zod';

import { db } from '@/db/client';
import {
  categorias,
  compras,
  estabelecimentos,
  lancamentosExternos,
  padroesReconhecimento,
} from '@/db/schema';
import { matchEstablishment } from '@/domain/establishmentMatching/matchEstablishment';
import { reevaluateUnassignedTransactions } from '@/domain/establishmentMatching/reevaluateUnassignedTransactions';

import type { DbExecutor } from './invoicesRepository';
import {
  adoptLogoPreview,
  deleteOwnedLogo,
  downloadLogoPreview,
  pendingLogoUri,
} from './logoStore';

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
  return loadEstablishmentMatcher(db)(descricao).estabelecimentoId;
}

export type EstablishmentMatch = { estabelecimentoId: string | null; categoriaId: string | null };

/**
 * Lê os padrões uma vez e devolve a função que casa cada descrição — para
 * lotes (importação, cobranças) não consultarem o banco a cada linha.
 */
export function loadEstablishmentMatcher(
  executor: DbExecutor,
): (descricao: string) => EstablishmentMatch {
  const patterns = executor
    .select({
      estabelecimentoId: padroesReconhecimento.estabelecimentoId,
      texto: padroesReconhecimento.texto,
      estabelecimentoCriadoEm: estabelecimentos.criadoEm,
      categoriaId: estabelecimentos.categoriaId,
    })
    .from(padroesReconhecimento)
    .innerJoin(estabelecimentos, eq(padroesReconhecimento.estabelecimentoId, estabelecimentos.id))
    .all();

  return (descricao) => {
    const estabelecimentoId = matchEstablishment(descricao, patterns);
    const pattern = patterns.find((item) => item.estabelecimentoId === estabelecimentoId);
    return { estabelecimentoId, categoriaId: pattern?.categoriaId ?? null };
  };
}

/**
 * Compras sem Estabelecimento que o texto reconheceria, pela descrição ou
 * pelo nome que veio do banco (feature 004: a compra "Pão" ligada a
 * "PG *PADARIA DO ZE"). Nunca inclui uma escolha manual (FR-034).
 */
async function findPurchasesForPattern(texto: string): Promise<string[]> {
  const candidates = await db
    .select({
      compraId: compras.id,
      descricao: compras.descricao,
      descricaoOriginal: lancamentosExternos.descricaoOriginal,
      estabelecimentoManual: compras.estabelecimentoManual,
    })
    .from(compras)
    .leftJoin(lancamentosExternos, eq(lancamentosExternos.compraId, compras.id))
    .where(isNull(compras.estabelecimentoId));

  const names = candidates.flatMap(({ descricaoOriginal, ...row }) =>
    descricaoOriginal ? [row, { ...row, descricao: descricaoOriginal }] : [row],
  );
  return [...new Set(reevaluateUnassignedTransactions({ texto }, names))];
}

/** Quantas compras antigas `addPattern` associaria — mostrado antes de confirmar. */
export async function countPurchasesForPattern(texto: string): Promise<number> {
  const trimmed = texto.trim();
  return trimmed === '' ? 0 : (await findPurchasesForPattern(trimmed)).length;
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
  const matchingIds = await findPurchasesForPattern(pattern.texto);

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

/**
 * Define o logotipo do Estabelecimento a partir de uma prévia baixada
 * (`adoptLogoPreview`), ou remove o logotipo com `null`. Retorna o URI salvo.
 */
export async function saveEstablishmentLogo(
  establishmentId: string,
  previewUri: string | null,
): Promise<string | null> {
  const savedUri = previewUri ? adoptLogoPreview(establishmentId, previewUri) : null;
  const previous = await getEstablishment(establishmentId);
  await db
    .update(estabelecimentos)
    .set({ logoCachePath: savedUri })
    .where(eq(estabelecimentos.id, establishmentId));
  if (previous?.logoCachePath !== savedUri)
    deleteOwnedLogo(previous?.logoCachePath, establishmentId);
  return savedUri;
}

/**
 * FR-060: o logotipo não pôde ser buscado agora (sem conexão) — sem
 * logotipo salvo, grava um URI "pendente" para `refreshMissingLogos`
 * buscá-lo na próxima abertura do app. Com logotipo salvo, mantém.
 */
export async function markEstablishmentLogoPending(establishmentId: string): Promise<void> {
  await db
    .update(estabelecimentos)
    .set({ logoCachePath: pendingLogoUri(establishmentId) })
    .where(and(eq(estabelecimentos.id, establishmentId), isNull(estabelecimentos.logoCachePath)));
}

/**
 * Busca e já salva o logotipo, "fire and forget" — usada quando o
 * Estabelecimento é salvo antes de a prévia terminar. Sem logotipo
 * encontrado mantém o que já estava salvo; offline, marca como pendente.
 */
export async function fetchAndCacheLogo(establishmentId: string, dominio: string): Promise<void> {
  const result = await downloadLogoPreview(dominio);
  if (result.status === 'found') await saveEstablishmentLogo(establishmentId, result.uri);
  else if (result.status === 'error') await markEstablishmentLogoPending(establishmentId);
}
