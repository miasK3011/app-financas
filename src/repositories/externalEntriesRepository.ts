import { and, asc, count, desc, eq, gt, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';

import { db } from '@/db/client';
import {
  assinaturas,
  assinaturaTags,
  cartoes,
  categorias,
  compras,
  compraTags,
  duplicatasDescartadas,
  entradasAvulsas,
  estabelecimentos,
  faturas,
  lancamentosExternos,
  lotesImportacao,
  parcelas,
} from '@/db/schema';
import { canStartMidway, purchaseDates } from '@/domain/installments/anchorInstallment';
import { suggestLearnablePattern } from '@/domain/establishmentMatching/suggestLearnablePattern';
import { allocateInstallmentNumber } from '@/domain/installments/allocateInstallmentsToInvoices';
import { isSimilar } from '@/domain/openFinance/matchKnownEntries';
import {
  type DuplicatePair,
  duplicatePair,
  type ExistingPurchase,
  findExistingDuplicates,
} from '@/domain/reconciliation/findExistingDuplicates';
import { planUndo, type UndoPlan, type UndoReason } from '@/domain/reconciliation/planUndo';
import { reconcile, scoreRespectingLinks } from '@/domain/reconciliation/reconcile';
import type {
  Candidate,
  EntrySource,
  IncomingEntry,
  InvoicePeriod,
  Outcome,
} from '@/domain/reconciliation/types';

import { loadEstablishmentMatcher } from './establishmentsRepository';
import type { DbExecutor } from './invoicesRepository';
import {
  deletePurchaseRows,
  ensureSubscriptionEntry,
  insertPurchase,
  type Purchase,
  rebuildInstallmentsIn,
  recomputeResponsibilityIn,
} from './purchasesRepository';

type Card = typeof cartoes.$inferSelect;
export type ExternalEntry = typeof lancamentosExternos.$inferSelect;

/** A Compra escolhida sumiu ou mudou desde que a tela foi aberta: recarregar. */
export class StaleReviewError extends Error {}

/** Fatura em que uma cobrança com esta data cai — `null` para Pix. */
export function invoicePeriodFor(card: Card | null, data: Date): InvoicePeriod | null {
  return card ? allocateInstallmentNumber(1, card, data) : null;
}

function shiftPeriod(period: InvoicePeriod, months: number): InvoicePeriod {
  const index = period.year * 12 + (period.month - 1) + months;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

function samePaymentMethod(cartaoId: string | null) {
  return cartaoId === null ? isNull(compras.cartaoId) : eq(compras.cartaoId, cartaoId);
}

/**
 * Parcelas do cartão (ou Pix) que um lançamento da `fonte` poderia ser.
 *
 * Uma compra importada na parcela 5/10 só tem as parcelas 5 a 10. As
 * anteriores entram aqui como candidatas mesmo sem existir: importar
 * depois a fatura da 4/10 completa essa compra (`linkEntry`) em vez de
 * criar outra com as parcelas 4 a 10 repetidas.
 */
function loadCandidates(tx: DbExecutor, cartaoId: string | null, fonte: EntrySource): Candidate[] {
  const rows = tx
    .select({
      compraId: compras.id,
      numeroParcela: parcelas.numero,
      cartaoId: compras.cartaoId,
      descricao: compras.descricao,
      estabelecimentoId: compras.estabelecimentoId,
      valor: parcelas.valor,
      dataCompra: compras.dataCompra,
      dataAncora: compras.dataAncora,
      parcelasTotal: compras.parcelasTotal,
      parcelaAtual: compras.parcelaAtual,
      origem: compras.origem,
      assinaturaId: compras.assinaturaId,
      criadoEm: compras.criadoEm,
      ano: faturas.referenciaAno,
      mes: faturas.referenciaMes,
    })
    .from(parcelas)
    .innerJoin(compras, eq(parcelas.compraId, compras.id))
    .leftJoin(faturas, eq(parcelas.faturaId, faturas.id))
    .where(samePaymentMethod(cartaoId))
    .all();

  const linkedKeys = new Map<string, string[]>();
  const links = tx
    .select({
      compraId: lancamentosExternos.compraId,
      numeroParcela: lancamentosExternos.numeroParcela,
      chave: lancamentosExternos.chave,
    })
    .from(lancamentosExternos)
    .where(and(eq(lancamentosExternos.fonte, fonte), isNotNull(lancamentosExternos.compraId)))
    .all();
  for (const link of links) {
    const key = `${link.compraId}|${link.numeroParcela}`;
    linkedKeys.set(key, [...(linkedKeys.get(key) ?? []), link.chave]);
  }

  return rows.flatMap(({ ano, mes, origem, parcelaAtual, ...row }): Candidate[] => {
    const faturaPeriodo = ano !== null && mes !== null ? { year: ano, month: mes } : null;
    const candidate: Candidate = {
      ...row,
      faturaPeriodo,
      chavesLigadas: linkedKeys.get(`${row.compraId}|${row.numeroParcela}`) ?? [],
    };
    if (!canStartMidway(origem) || row.numeroParcela !== parcelaAtual || !faturaPeriodo) {
      return [candidate];
    }
    const missing = Array.from({ length: parcelaAtual - 1 }, (_, index): Candidate => ({
      ...candidate,
      numeroParcela: index + 1,
      faturaPeriodo: shiftPeriod(faturaPeriodo, index + 1 - parcelaAtual),
      chavesLigadas: [],
    }));
    return [candidate, ...missing];
  });
}

/** Compara um lote recebido com o que já existe. Não grava nada. */
export function decideEntries(
  tx: DbExecutor,
  fonte: EntrySource,
  entries: IncomingEntry[],
): Outcome[] {
  const known = new Set(
    tx
      .select({ chave: lancamentosExternos.chave })
      .from(lancamentosExternos)
      .where(eq(lancamentosExternos.fonte, fonte))
      .all()
      .map((row) => row.chave),
  );
  const fresh = entries.filter((entry) => !known.has(entry.chave));
  const candidates = [...new Set(fresh.map((entry) => entry.cartaoId))].flatMap((cartaoId) =>
    loadCandidates(tx, cartaoId, fonte),
  );
  return reconcile(entries, candidates, known);
}

export type EntryExtra = Partial<typeof lancamentosExternos.$inferInsert>;

/** Grava um lançamento recebido; sem `decisao` em `extra`, fica em dúvida. */
export function insertEntry(
  tx: DbExecutor,
  entry: IncomingEntry,
  extra: EntryExtra = {},
): ExternalEntry {
  return tx
    .insert(lancamentosExternos)
    .values({
      id: randomUUID(),
      fonte: entry.fonte,
      chave: entry.chave,
      assinaturaId: entry.assinaturaId,
      cartaoId: entry.cartaoId,
      descricaoOriginal: entry.descricao,
      valor: entry.valor,
      data: entry.data,
      dataCompra: entry.dataCompra,
      parcelaNumero: entry.parcelaNumero,
      parcelasTotal: entry.parcelasTotal,
      decisao: 'PENDENTE',
      criadoEm: new Date(),
      ...extra,
    })
    .returning()
    .get();
}

/** Grava cada decisão. `create` faz a Compra de quem não tem correspondente. */
export function storeOutcomes(
  tx: DbExecutor,
  entries: IncomingEntry[],
  outcomes: Outcome[],
  create: (entry: IncomingEntry) => Purchase,
  /** De onde veio: lote, ou conta e sincronização. */
  extra: (entry: IncomingEntry) => EntryExtra = () => ({}),
): void {
  const byKey = new Map(entries.map((entry) => [entry.chave, entry]));

  for (const outcome of outcomes) {
    const entry = byKey.get(outcome.chave);
    if (!entry || outcome.tipo === 'JA_CONHECIDO') continue;

    const row = insertEntry(tx, entry, extra(entry));

    if (outcome.tipo === 'LIGAR') {
      linkEntry(tx, row, outcome.compraId, outcome.numeroParcela);
    } else if (outcome.tipo === 'CRIAR') {
      markDecided(tx, row.id, 'CRIADO', create(entry).id, entry.parcelaNumero);
    }
  }
}

function markDecided(
  tx: DbExecutor,
  entryId: string,
  decisao: 'LIGADO' | 'CRIADO' | 'IGNORADO',
  compraId: string | null = null,
  numeroParcela: number | null = null,
): void {
  tx.update(lancamentosExternos)
    .set({ decisao, compraId, numeroParcela, decididoEm: new Date() })
    .where(eq(lancamentosExternos.id, entryId))
    .run();
}

/**
 * Liga o lançamento a uma parcela. A Compra não muda, com duas exceções:
 * ganha a assinatura quando o lançamento é a cobrança dela, e ganha as
 * parcelas anteriores quando a fatura mais antiga chega depois.
 */
function linkEntry(
  tx: DbExecutor,
  entry: ExternalEntry,
  compraId: string,
  numeroParcela: number,
): void {
  const compra = tx.select().from(compras).where(eq(compras.id, compraId)).get();
  if (!compra) throw new StaleReviewError('Esta compra não existe mais');

  if (!hasInstallment(tx, compraId, numeroParcela)) {
    if (!canStartMidway(compra.origem) || numeroParcela >= compra.parcelaAtual) {
      throw new StaleReviewError('Esta parcela não existe mais');
    }
    startPurchaseAt(tx, compra, numeroParcela, entry);
  }

  if (entry.assinaturaId && !compra.assinaturaId) {
    tx.update(compras)
      .set({ assinaturaId: entry.assinaturaId })
      .where(eq(compras.id, compraId))
      .run();
  }
  markDecided(tx, entry.id, 'LIGADO', compraId, numeroParcela);
}

export function hasInstallment(tx: DbExecutor, compraId: string, numero: number): boolean {
  return Boolean(
    tx
      .select({ id: parcelas.id })
      .from(parcelas)
      .where(and(eq(parcelas.compraId, compraId), eq(parcelas.numero, numero)))
      .get(),
  );
}

/** Uma Compra de CSV ou do banco guarda a data da sua primeira parcela conhecida: mudam juntas. */
function startPurchaseAt(
  tx: DbExecutor,
  compra: Purchase,
  parcelaAtual: number,
  { data, dataCompra }: Pick<ExternalEntry, 'data' | 'dataCompra'>,
): void {
  // A fatura em CSV não informa o dia da compra: vale o que o banco já disse.
  const known = dataCompra ?? (compra.dataAncora ? compra.dataCompra : null);
  tx.update(compras)
    .set({
      parcelaAtual,
      ...purchaseDates({ data, dataCompra: known, parcelaNumero: parcelaAtual }),
    })
    .where(eq(compras.id, compra.id))
    .run();
  rebuildInstallmentsIn(tx, compra.id);
}

// ---------------------------------------------------------------------------
// Revisão
// ---------------------------------------------------------------------------

export type ReviewOption = {
  compraId: string;
  numeroParcela: number;
  descricao: string;
  estabelecimentoNome: string | null;
  estabelecimento: { logoCachePath: string | null; iconeRespaldo: string } | null;
  categoria: { icone: string; nome: string } | null;
  valor: number;
  dataCompra: Date;
  parcelasTotal: number;
  ehAssinatura: boolean;
  /** Cobrança de assinatura com outro valor na fatura: oferece corrigir. */
  podeUsarValorDaFatura: boolean;
};

export type ReviewItem = {
  entry: ExternalEntry;
  cartaoNome: string | null;
  opcoes: ReviewOption[];
};

export async function countReviewItems(): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(lancamentosExternos)
    .where(eq(lancamentosExternos.decisao, 'PENDENTE'));
  return row?.total ?? 0;
}

function toIncomingEntry(
  entry: ExternalEntry,
  card: Card | null,
  estabelecimentoId: string | null,
): IncomingEntry {
  return {
    chave: entry.chave,
    fonte: entry.fonte,
    cartaoId: entry.cartaoId,
    descricao: entry.descricaoOriginal,
    estabelecimentoId,
    valor: entry.valor,
    data: entry.data,
    dataCompra: entry.dataCompra,
    assinaturaId: entry.assinaturaId,
    parcelaNumero: entry.parcelaNumero,
    parcelasTotal: entry.parcelasTotal,
    faturaPeriodo: invoicePeriodFor(card, entry.data),
  };
}

const SCORE_ORDER = { EXATO: 0, FORTE: 1, FRACO: 2 } as const;

/** Candidatas de agora, da mais provável para a menos. */
function matchingCandidates(entry: IncomingEntry, candidates: Candidate[]): Candidate[] {
  return candidates
    .flatMap((candidate) => {
      const score = scoreRespectingLinks(entry, candidate);
      return score ? [{ candidate, order: SCORE_ORDER[score] }] : [];
    })
    .sort((a, b) => a.order - b.order)
    .map(({ candidate }) => candidate);
}

/**
 * Compras ligadas a um lançamento do banco que sumiu e se parece com este:
 * o banco pode ter trocado id e valor juntos (feature 005, research R7).
 */
function replacedBankCandidates(
  tx: DbExecutor,
  entry: ExternalEntry,
  candidates: Candidate[],
): Candidate[] {
  if (entry.fonte !== 'OPEN_FINANCE' || entry.cartaoId === null) return [];
  const comparable = (row: ExternalEntry) => ({ ...row, descricao: row.descricaoOriginal });
  const vanished = tx
    .select()
    .from(lancamentosExternos)
    .where(
      and(
        eq(lancamentosExternos.fonte, 'OPEN_FINANCE'),
        eq(lancamentosExternos.cartaoId, entry.cartaoId),
        isNotNull(lancamentosExternos.compraId),
        gt(lancamentosExternos.ausencias, 0),
      ),
    )
    .all()
    .filter((row) => isSimilar(comparable(entry), comparable(row)));
  return candidates.filter((candidate) =>
    vanished.some(
      (row) => row.compraId === candidate.compraId && row.numeroParcela === candidate.numeroParcela,
    ),
  );
}

/** Itens em dúvida, com as candidatas recalculadas na hora. */
export async function listReviewItems(): Promise<ReviewItem[]> {
  const pending = db
    .select()
    .from(lancamentosExternos)
    .where(eq(lancamentosExternos.decisao, 'PENDENTE'))
    .orderBy(asc(lancamentosExternos.data), asc(lancamentosExternos.criadoEm))
    .all();
  if (pending.length === 0) return [];

  const cards = new Map(
    db
      .select()
      .from(cartoes)
      .all()
      .map((card) => [card.id, card]),
  );
  const matchEstablishment = loadEstablishmentMatcher(db);
  const cache = new Map<string, Candidate[]>();

  return pending.map((entry): ReviewItem => {
    const cacheKey = `${entry.cartaoId}|${entry.fonte}`;
    const candidates = cache.get(cacheKey) ?? loadCandidates(db, entry.cartaoId, entry.fonte);
    cache.set(cacheKey, candidates);

    const card = entry.cartaoId ? (cards.get(entry.cartaoId) ?? null) : null;
    const incoming = toIncomingEntry(
      entry,
      card,
      matchEstablishment(entry.descricaoOriginal).estabelecimentoId,
    );
    const matches = [
      ...new Set([
        ...matchingCandidates(incoming, candidates),
        ...replacedBankCandidates(db, entry, candidates),
      ]),
    ];
    const display = loadPurchaseDisplay(matches.map((match) => match.compraId));

    return {
      entry,
      cartaoNome: card?.nome ?? null,
      opcoes: matches.map((match) => ({
        compraId: match.compraId,
        numeroParcela: match.numeroParcela,
        descricao: match.descricao,
        valor: match.valor,
        dataCompra: match.dataCompra,
        parcelasTotal: match.parcelasTotal,
        ehAssinatura: match.assinaturaId !== null,
        podeUsarValorDaFatura: canUseEntryValue(entry, match),
        ...(display.get(match.compraId) ?? {
          estabelecimentoNome: null,
          estabelecimento: null,
          categoria: null,
        }),
      })),
    };
  });
}

function canUseEntryValue(
  entry: ExternalEntry,
  compra: { valor: number; parcelasTotal: number; assinaturaId: string | null },
): boolean {
  return (
    // O banco pode trocar o id e o valor juntos (gorjeta, combustível).
    (entry.fonte === 'OPEN_FINANCE' ||
      (entry.fonte === 'CSV_IMPORT' && compra.assinaturaId !== null)) &&
    compra.parcelasTotal === 1 &&
    compra.valor !== entry.valor
  );
}

type PurchaseDisplay = Pick<ReviewOption, 'estabelecimentoNome' | 'estabelecimento' | 'categoria'>;

function loadPurchaseDisplay(compraIds: string[]): Map<string, PurchaseDisplay> {
  if (compraIds.length === 0) return new Map();
  const rows = db
    .select({
      id: compras.id,
      estabelecimentoNome: estabelecimentos.nomeExibicao,
      logoCachePath: estabelecimentos.logoCachePath,
      iconeRespaldo: estabelecimentos.iconeRespaldo,
      categoriaIcone: categorias.icone,
      categoriaNome: categorias.nome,
    })
    .from(compras)
    .leftJoin(estabelecimentos, eq(compras.estabelecimentoId, estabelecimentos.id))
    .leftJoin(categorias, eq(compras.categoriaId, categorias.id))
    .where(inArray(compras.id, compraIds))
    .all();
  return new Map(
    rows.map((row) => [
      row.id,
      {
        estabelecimentoNome: row.estabelecimentoNome,
        estabelecimento: row.iconeRespaldo
          ? { logoCachePath: row.logoCachePath, iconeRespaldo: row.iconeRespaldo }
          : null,
        categoria: row.categoriaIcone
          ? { icone: row.categoriaIcone, nome: row.categoriaNome ?? '' }
          : null,
      },
    ]),
  );
}

function getPendingEntry(tx: DbExecutor, entryId: string): ExternalEntry {
  const entry = tx
    .select()
    .from(lancamentosExternos)
    .where(and(eq(lancamentosExternos.id, entryId), eq(lancamentosExternos.decisao, 'PENDENTE')))
    .get();
  if (!entry) throw new StaleReviewError('Este lançamento já foi resolvido');
  return entry;
}

/** "É a mesma". `usarValorDaFatura` corrige só esta cobrança, nunca a assinatura. */
export async function resolveAsSame(
  entryId: string,
  compraId: string,
  numeroParcela: number,
  { usarValorDaFatura = false }: { usarValorDaFatura?: boolean } = {},
): Promise<void> {
  db.transaction((tx) => {
    const entry = getPendingEntry(tx, entryId);
    linkEntry(tx, entry, compraId, numeroParcela);
    dropReplacedBankEntries(tx, entry, compraId, numeroParcela);

    const compra = tx.select().from(compras).where(eq(compras.id, compraId)).get();
    if (
      usarValorDaFatura &&
      compra &&
      canUseEntryValue(entry, { ...compra, valor: compra.valorTotalOriginal })
    ) {
      tx.update(compras)
        .set({
          valorTotalOriginal: entry.valor,
          // A parte do usuário não pode passar do novo total (FR-048).
          valorResponsabilidade:
            compra.valorResponsabilidade === null
              ? null
              : Math.min(compra.valorResponsabilidade, entry.valor),
        })
        .where(eq(compras.id, compraId))
        .run();
      rebuildInstallmentsIn(tx, compraId);
    }
  });
}

/** O banco trocou o id deste lançamento: o registro antigo não vai mais aparecer. */
function dropReplacedBankEntries(
  tx: DbExecutor,
  entry: ExternalEntry,
  compraId: string,
  numeroParcela: number,
): void {
  if (entry.fonte !== 'OPEN_FINANCE') return;
  tx.delete(lancamentosExternos)
    .where(
      and(
        eq(lancamentosExternos.fonte, 'OPEN_FINANCE'),
        eq(lancamentosExternos.compraId, compraId),
        eq(lancamentosExternos.numeroParcela, numeroParcela),
        gt(lancamentosExternos.ausencias, 0),
        ne(lancamentosExternos.id, entry.id),
      ),
    )
    .run();
}

/** "São diferentes": cria a Compra pelo mesmo caminho da importação. */
export async function resolveAsDifferent(entryId: string): Promise<void> {
  db.transaction((tx) => {
    const entry = getPendingEntry(tx, entryId);
    const card = entry.cartaoId
      ? (tx.select().from(cartoes).where(eq(cartoes.id, entry.cartaoId)).get() ?? null)
      : null;
    if (entry.cartaoId && !card) throw new StaleReviewError('Este cartão não existe mais');

    const match = loadEstablishmentMatcher(tx)(entry.descricaoOriginal);
    const incoming = toIncomingEntry(entry, card, match.estabelecimentoId);
    const lookalikes = matchingCandidates(
      incoming,
      loadCandidates(tx, entry.cartaoId, entry.fonte),
    );
    const compra = insertPurchaseFromEntry(tx, incoming, card, entry.loteImportacaoId, match);
    markDecided(tx, entry.id, 'CRIADO', compra.id, entry.parcelaNumero);

    // Já respondido aqui: "Possíveis duplicatas" não deve perguntar de novo.
    for (const other of new Set(lookalikes.map((item) => item.compraId))) {
      saveDismissedPair(tx, compra.id, other);
    }

    if (entry.loteImportacaoId) {
      const lote = tx
        .select()
        .from(lotesImportacao)
        .where(eq(lotesImportacao.id, entry.loteImportacaoId))
        .get();
      if (lote) {
        tx.update(lotesImportacao)
          .set({ linhasImportadas: lote.linhasImportadas + 1 })
          .where(eq(lotesImportacao.id, lote.id))
          .run();
      }
    }
  });
}

export async function ignoreEntry(entryId: string): Promise<void> {
  db.transaction((tx) => markDecided(tx, getPendingEntry(tx, entryId).id, 'IGNORADO'));
}

/**
 * Cria a Compra de um lançamento sem correspondente. Cobrança de
 * assinatura copia a categoria e as tags VIGENTES da assinatura (FR-017).
 */
export function insertPurchaseFromEntry(
  tx: DbExecutor,
  entry: IncomingEntry,
  card: Card | null,
  loteImportacaoId: string | null,
  match: { estabelecimentoId: string | null; categoriaId: string | null },
): Purchase {
  const subscription = entry.assinaturaId
    ? tx.select().from(assinaturas).where(eq(assinaturas.id, entry.assinaturaId)).get()
    : undefined;
  const tagIds = subscription
    ? tx
        .select({ tagId: assinaturaTags.tagId })
        .from(assinaturaTags)
        .where(eq(assinaturaTags.assinaturaId, subscription.id))
        .all()
        .map((row) => row.tagId)
    : [];

  return insertPurchase(tx, {
    descricao: entry.descricao,
    // O valor do lançamento é o da parcela; a Compra guarda o total.
    valorTotalOriginal: entry.valor * entry.parcelasTotal,
    ...purchaseDates(entry),
    card,
    parcelasTotal: entry.parcelasTotal,
    parcelaAtual: entry.parcelaNumero,
    categoriaId: subscription?.categoriaId ?? match.categoriaId,
    estabelecimentoId: match.estabelecimentoId,
    origem: entry.fonte,
    assinaturaId: entry.assinaturaId,
    loteImportacaoId,
    tagIds,
  });
}

export type LearnOffer = { estabelecimentoId: string; estabelecimentoNome: string; texto: string };

/**
 * Depois de "É a mesma": se a Compra tem estabelecimento e o nome do
 * banco ainda não o reconhece, sugere o texto a aprender (FR-035).
 */
export async function getLearnOffer(entryId: string): Promise<LearnOffer | null> {
  const row = db
    .select({
      fonte: lancamentosExternos.fonte,
      descricaoOriginal: lancamentosExternos.descricaoOriginal,
      estabelecimentoId: estabelecimentos.id,
      estabelecimentoNome: estabelecimentos.nomeExibicao,
    })
    .from(lancamentosExternos)
    .innerJoin(compras, eq(lancamentosExternos.compraId, compras.id))
    .innerJoin(estabelecimentos, eq(compras.estabelecimentoId, estabelecimentos.id))
    .where(eq(lancamentosExternos.id, entryId))
    .get();
  if (!row || row.fonte === 'ASSINATURA') return null;
  if (loadEstablishmentMatcher(db)(row.descricaoOriginal).estabelecimentoId) return null;

  const texto = suggestLearnablePattern(row.descricaoOriginal);
  if (!texto) return null;
  return {
    texto,
    estabelecimentoId: row.estabelecimentoId,
    estabelecimentoNome: row.estabelecimentoNome,
  };
}

// ---------------------------------------------------------------------------
// Importações e desfazer
// ---------------------------------------------------------------------------

export type ImportBatch = {
  id: string;
  nomeArquivo: string;
  cartaoNome: string;
  importadoEm: Date;
  novas: number;
  reconhecidas: number;
  emDuvida: number;
};

export async function listImportBatches(): Promise<ImportBatch[]> {
  const batches = db
    .select({ lote: lotesImportacao, cartaoNome: cartoes.nome })
    .from(lotesImportacao)
    .innerJoin(cartoes, eq(lotesImportacao.cartaoId, cartoes.id))
    .orderBy(desc(lotesImportacao.importadoEm))
    .all();
  const totals = db
    .select({
      loteId: lancamentosExternos.loteImportacaoId,
      decisao: lancamentosExternos.decisao,
      total: count(),
    })
    .from(lancamentosExternos)
    .where(isNotNull(lancamentosExternos.loteImportacaoId))
    .groupBy(lancamentosExternos.loteImportacaoId, lancamentosExternos.decisao)
    .all();

  return batches.map(({ lote, cartaoNome }) => {
    const totalOf = (decisao: ExternalEntry['decisao']) =>
      totals.find((row) => row.loteId === lote.id && row.decisao === decisao)?.total ?? 0;
    return {
      id: lote.id,
      nomeArquivo: lote.nomeArquivo,
      cartaoNome,
      importadoEm: lote.importadoEm,
      novas: lote.linhasImportadas,
      reconhecidas: totalOf('LIGADO'),
      emDuvida: totalOf('PENDENTE'),
    };
  });
}

export type UndoPreview = {
  plan: UndoPlan;
  alteradas: { compraId: string; descricao: string; valor: number; motivos: UndoReason[] }[];
};

/** O que se desfaz de uma vez: um arquivo importado ou uma sincronização. */
export type UndoSource = { loteId: string } | { sincronizacaoId: string };

function entriesOf(source: UndoSource) {
  return 'loteId' in source
    ? eq(lancamentosExternos.loteImportacaoId, source.loteId)
    : eq(lancamentosExternos.sincronizacaoId, source.sincronizacaoId);
}

function entriesFromElsewhere(source: UndoSource) {
  const [column, id] =
    'loteId' in source
      ? [lancamentosExternos.loteImportacaoId, source.loteId]
      : [lancamentosExternos.sincronizacaoId, source.sincronizacaoId];
  return and(
    inArray(lancamentosExternos.fonte, ['CSV_IMPORT', 'OPEN_FINANCE']),
    or(isNull(column), ne(column, id)),
  );
}

export async function previewUndo(source: UndoSource): Promise<UndoPreview> {
  return buildUndoPreview(db, source);
}

/** Sem `compraIds`, considera todas as Compras criadas por `source`. */
export function buildUndoPreview(
  tx: DbExecutor,
  source: UndoSource,
  compraIds?: string[],
): UndoPreview {
  const batchEntries = tx.select().from(lancamentosExternos).where(entriesOf(source)).all();
  const createdIds = batchEntries.flatMap((entry) =>
    entry.decisao === 'CRIADO' && entry.compraId ? [entry.compraId] : [],
  );
  const purchases = tx
    .select({ compra: compras, categoriaHerdada: estabelecimentos.categoriaId })
    .from(compras)
    .leftJoin(estabelecimentos, eq(compras.estabelecimentoId, estabelecimentos.id))
    .where(
      compraIds
        ? inArray(compras.id, compraIds)
        : 'loteId' in source
          ? eq(compras.loteImportacaoId, source.loteId)
          : inArray(compras.id, createdIds),
    )
    .all();
  const ids = purchases.map(({ compra }) => compra.id);
  const own = new Set(ids);

  const createdEntries = new Map(
    batchEntries
      .filter((entry) => entry.decisao === 'CRIADO')
      .map((entry) => [entry.compraId, entry]),
  );
  const usedElsewhere = new Set(
    tx
      .select({ compraId: lancamentosExternos.compraId })
      .from(lancamentosExternos)
      .where(and(inArray(lancamentosExternos.compraId, ids), entriesFromElsewhere(source)))
      .all()
      .map((row) => row.compraId),
  );
  const tagged = new Set(
    tx
      .select({ compraId: compraTags.compraId })
      .from(compraTags)
      .where(inArray(compraTags.compraId, ids))
      .all()
      .map((row) => row.compraId),
  );
  const refunded = new Set(
    tx
      .select({ compraId: entradasAvulsas.compraVinculadaId })
      .from(entradasAvulsas)
      .where(inArray(entradasAvulsas.compraVinculadaId, ids))
      .all()
      .map((row) => row.compraId),
  );

  const plan = planUndo({
    lancamentosLigados: batchEntries
      .filter((entry) => entry.decisao === 'LIGADO' && !own.has(entry.compraId ?? ''))
      .map((entry) => entry.id),
    compras: purchases.map(({ compra, categoriaHerdada }) => {
      const entry = createdEntries.get(compra.id);
      return {
        compraId: compra.id,
        atual: compra,
        original: entry
          ? {
              descricao: entry.descricaoOriginal,
              valorTotalOriginal: entry.valor * entry.parcelasTotal,
              dataCompra: purchaseDates(entry).dataCompra,
            }
          : null,
        temDadosDoUsuario:
          Boolean(compra.comentario) ||
          compra.estabelecimentoManual ||
          tagged.has(compra.id) ||
          (compra.categoriaId !== null && compra.categoriaId !== categoriaHerdada),
        dividida:
          compra.valorResponsabilidade !== null || Boolean(compra.motivo || compra.responsavel),
        temReembolso: refunded.has(compra.id),
        usadaEmOutraImportacao: usedElsewhere.has(compra.id),
      };
    }),
  });

  const byId = new Map(purchases.map(({ compra }) => [compra.id, compra]));
  return {
    plan,
    alteradas: plan.comAlteracoes.flatMap(({ compraId, motivos }) => {
      const compra = byId.get(compraId);
      return compra
        ? [{ compraId, motivos, descricao: compra.descricao, valor: compra.valorTotalOriginal }]
        : [];
    }),
  };
}

export type UndoMode = 'REMOVER_TUDO' | 'MANTER_ALTERADAS';

/**
 * FR-013: desfaz uma importação. Compras que já existiam nunca saem. Os
 * lançamentos do lote somem, então o arquivo pode ser importado de novo.
 */
export async function undoImport(loteId: string, mode: UndoMode): Promise<void> {
  db.transaction((tx) => {
    // Recalculado aqui: a Compra pode ter mudado com o aviso aberto.
    const { plan } = buildUndoPreview(tx, { loteId });
    const changed = plan.comAlteracoes.map((item) => item.compraId);
    const removed = mode === 'REMOVER_TUDO' ? [...plan.remover, ...changed] : plan.remover;

    const linkedPurchases = tx
      .selectDistinct({ compraId: lancamentosExternos.compraId })
      .from(lancamentosExternos)
      .where(
        and(
          eq(lancamentosExternos.loteImportacaoId, loteId),
          isNotNull(lancamentosExternos.compraId),
        ),
      )
      .all()
      .flatMap(({ compraId }) => (compraId && !removed.includes(compraId) ? [compraId] : []));

    tx.delete(lancamentosExternos).where(eq(lancamentosExternos.loteImportacaoId, loteId)).run();
    for (const compraId of removed) {
      // Inclui a assinatura e outras importações ligadas a ela: sem a
      // Compra, precisam poder criá-la de novo.
      tx.delete(lancamentosExternos).where(eq(lancamentosExternos.compraId, compraId)).run();
      deletePurchaseRows(tx, compraId);
    }
    tx.update(compras)
      .set({ loteImportacaoId: null })
      .where(eq(compras.loteImportacaoId, loteId))
      .run();
    for (const compraId of linkedPurchases) dropInstallmentsAddedByUndone(tx, compraId);
    tx.delete(lotesImportacao).where(eq(lotesImportacao.id, loteId)).run();
  });
}

/** Devolve ao tamanho anterior a Compra que a importação desfeita tinha completado (`linkEntry`). */
export function dropInstallmentsAddedByUndone(tx: DbExecutor, compraId: string): void {
  const compra = tx.select().from(compras).where(eq(compras.id, compraId)).get();
  if (!compra || !canStartMidway(compra.origem)) return;
  const first = tx
    .select()
    .from(lancamentosExternos)
    .where(
      and(
        eq(lancamentosExternos.compraId, compraId),
        inArray(lancamentosExternos.fonte, ['CSV_IMPORT', 'OPEN_FINANCE']),
      ),
    )
    .orderBy(asc(lancamentosExternos.numeroParcela))
    .get();
  if (first?.numeroParcela && first.numeroParcela > compra.parcelaAtual) {
    startPurchaseAt(tx, compra, first.numeroParcela, first);
  }
}

// ---------------------------------------------------------------------------
// Possíveis duplicatas
// ---------------------------------------------------------------------------

export type DuplicateSide = {
  compraId: string;
  descricao: string;
  origem: Purchase['origem'];
  dataCompra: Date;
  valor: number;
  parcelas: { primeira: number; ultima: number; total: number };
  categoriaNome: string | null;
  estabelecimentoNome: string | null;
  comentario: string | null;
  temTags: boolean;
  dividida: boolean;
};

export type DuplicateOffer = {
  cartaoNome: string | null;
  /** A mais completa primeiro: é a que vem marcada para ficar. */
  lados: [DuplicateSide, DuplicateSide];
};

export async function listExistingDuplicates(): Promise<DuplicateOffer[]> {
  const rows = db
    .select({
      compra: compras,
      numero: parcelas.numero,
      valor: parcelas.valor,
      ano: faturas.referenciaAno,
      mes: faturas.referenciaMes,
      cartaoNome: cartoes.nome,
      categoriaNome: categorias.nome,
      estabelecimentoNome: estabelecimentos.nomeExibicao,
    })
    .from(compras)
    .innerJoin(parcelas, eq(parcelas.compraId, compras.id))
    .leftJoin(faturas, eq(parcelas.faturaId, faturas.id))
    .leftJoin(cartoes, eq(compras.cartaoId, cartoes.id))
    .leftJoin(categorias, eq(compras.categoriaId, categorias.id))
    .leftJoin(estabelecimentos, eq(compras.estabelecimentoId, estabelecimentos.id))
    .orderBy(asc(parcelas.numero))
    .all();
  const tagged = new Set(
    db
      .selectDistinct({ compraId: compraTags.compraId })
      .from(compraTags)
      .all()
      .map((row) => row.compraId),
  );

  const purchases = new Map<string, ExistingPurchase>();
  const sides = new Map<string, DuplicateSide & { cartaoNome: string | null }>();
  for (const row of rows) {
    const { compra, numero, valor, ano, mes } = row;
    const existing = purchases.get(compra.id) ?? { ...compra, compraId: compra.id, parcelas: [] };
    existing.parcelas.push({
      numero,
      valor,
      faturaPeriodo: ano !== null && mes !== null ? { year: ano, month: mes } : null,
    });
    purchases.set(compra.id, existing);

    const side = sides.get(compra.id);
    if (side) side.parcelas.ultima = numero;
    else {
      sides.set(compra.id, {
        compraId: compra.id,
        descricao: compra.descricao,
        origem: compra.origem,
        dataCompra: compra.dataCompra,
        valor,
        parcelas: { primeira: numero, ultima: numero, total: compra.parcelasTotal },
        categoriaNome: row.categoriaNome,
        estabelecimentoNome: row.estabelecimentoNome,
        comentario: compra.comentario,
        temTags: tagged.has(compra.id),
        dividida: compra.valorResponsabilidade !== null,
        cartaoNome: row.cartaoNome,
      });
    }
  }

  const dismissed = db.select().from(duplicatasDescartadas).all();
  return findExistingDuplicates([...purchases.values()], dismissed).flatMap((pair) => {
    const a = sides.get(pair.compraAId);
    const b = sides.get(pair.compraBId);
    if (!a || !b) return [];
    return [
      { cartaoNome: a.cartaoNome, lados: completeness(b) > completeness(a) ? [b, a] : [a, b] },
    ];
  });
}

/** Parcelas pesam mais: perder uma muda o total de uma fatura. */
function completeness(side: DuplicateSide): number {
  const details = [
    side.categoriaNome,
    side.estabelecimentoNome,
    side.comentario,
    side.temTags,
    side.dividida,
    side.origem !== 'CSV_IMPORT',
  ].filter(Boolean).length;
  return (side.parcelas.ultima - side.parcelas.primeira) * 10 + details;
}

/** Mantém uma Compra e descarta a outra; reembolsos e ligações passam para a que fica. */
export async function mergeDuplicates(keepId: string, removeId: string): Promise<void> {
  db.transaction((tx) => {
    const get = (id: string) => tx.select().from(compras).where(eq(compras.id, id)).get();
    const keep = get(keepId);
    const remove = get(removeId);
    if (!keep || !remove) throw new StaleReviewError('Uma das compras não existe mais');

    ensureSubscriptionEntry(tx, removeId);
    if (remove.assinaturaId && !keep.assinaturaId) {
      tx.update(compras)
        .set({ assinaturaId: remove.assinaturaId })
        .where(eq(compras.id, keepId))
        .run();
    }
    tx.update(lancamentosExternos)
      .set({ compraId: keepId, decisao: 'LIGADO' })
      .where(eq(lancamentosExternos.compraId, removeId))
      .run();
    tx.update(entradasAvulsas)
      .set({ compraVinculadaId: keepId })
      .where(eq(entradasAvulsas.compraVinculadaId, removeId))
      .run();
    deletePurchaseRows(tx, removeId);
    recomputeResponsibilityIn(tx, keepId);
  });
}

function saveDismissedPair(tx: DbExecutor, aId: string, bId: string): void {
  const pair: DuplicatePair = duplicatePair(aId, bId);
  tx.insert(duplicatasDescartadas)
    .values({ ...pair, criadoEm: new Date() })
    .onConflictDoNothing()
    .run();
}

export async function dismissDuplicate(aId: string, bId: string): Promise<void> {
  saveDismissedPair(db, aId, bId);
}
