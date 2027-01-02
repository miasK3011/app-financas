import { and, asc, desc, eq, gte, inArray, lt, lte, or, sql } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';

import { db } from '@/db/client';
import {
  cartoes,
  categorias,
  compraTags,
  compras,
  duplicatasDescartadas,
  entradasAvulsas,
  estabelecimentos,
  faturas,
  lancamentosExternos,
  parcelas,
  tags,
} from '@/db/schema';
import { resolveResponsibility } from '@/domain/expenseSplitting/resolveResponsibility';
import { validateManualResponsibility } from '@/domain/expenseSplitting/validateManualResponsibility';
import { allocateInstallmentsToInvoices } from '@/domain/installments/allocateInstallmentsToInvoices';
import {
  anchorDate,
  anchorInstallment,
  canStartMidway,
} from '@/domain/installments/anchorInstallment';
import { splitInstallments } from '@/domain/installments/splitInstallments';
import { computeInvoiceStatus } from '@/domain/invoices/computeInvoiceStatus';
import { subscriptionEntryKey } from '@/domain/reconciliation/entryKey';
import type { ForecastRow, PurchaseListRow } from '@/domain/purchasesOverview/types';
import { purchaseSchema } from '@/domain/shared/purchaseSchema';
import { resolvePeriod } from '@/domain/statistics/resolvePeriod';

import {
  getEstablishmentCategoryId,
  matchEstablishmentForDescription,
} from './establishmentsRepository';
import {
  type DbExecutor,
  deleteEmptyUnpaidInvoices,
  ensureInvoice,
  listInvoicesDueInMonth,
} from './invoicesRepository';
import { findOrCreateTag } from './tagsRepository';

export type Purchase = typeof compras.$inferSelect;

/**
 * FR-007/FR-008: resolve (criando se preciso, via `tagsRepository`)
 * cada nome de tag e grava o vínculo `CompraTag` uma única vez por
 * Compra — todas as Parcelas herdam via `compraId`, nunca por parcela.
 */
async function attachTagsToCompra(compraId: string, tagNomes: string[] | undefined): Promise<void> {
  const tagIds = await resolveTagIds(tagNomes);
  if (tagIds.length === 0) return;
  await db.insert(compraTags).values(tagIds.map((tagId) => ({ compraId, tagId })));
}

async function resolveTagIds(tagNomes: string[] | undefined): Promise<string[]> {
  const found = await Promise.all((tagNomes ?? []).map((nome) => findOrCreateTag(nome)));
  return found.map((tag) => tag.id);
}

/**
 * Grava as Parcelas de uma Compra a partir dos seus campos atuais —
 * usado tanto na criação quanto em `rebuildInstallments` (edição de
 * valor/data/cartão/parcelas, issue #17), para as duas nunca divergirem.
 * Pix: sempre 1 parcela SEM fatura (`faturaId = null`) — conta direto no
 * saldo do mês pela `dataCompra` (data-model.md § Parcela; FR-015).
 * Cartão: FR-004..FR-006 — divide o valor entre as parcelas
 * (`splitInstallments`) e aloca cada uma na Fatura certa
 * (`allocateInstallmentsToInvoices` + `ensureInvoice`). Importação CSV
 * ancora a data na parcela da linha; o resto, na parcela 1 (issue #18).
 */
function writeInstallments(
  executor: DbExecutor,
  compra: Purchase,
  card: typeof cartoes.$inferSelect | null,
  responsabilidadeEfetiva: number,
  today: Date = new Date(),
): void {
  if (compra.formaPagamento === 'PIX' || !card) {
    executor
      .insert(parcelas)
      .values({
        id: randomUUID(),
        compraId: compra.id,
        faturaId: null,
        numero: 1,
        valor: compra.valorTotalOriginal,
        valorResponsabilidade: responsabilidadeEfetiva,
      })
      .run();
    return;
  }

  const plan = splitInstallments({
    valorTotalOriginal: compra.valorTotalOriginal,
    parcelasTotal: compra.parcelasTotal,
    parcelaAtual: compra.parcelaAtual,
    valorResponsabilidade: responsabilidadeEfetiva,
  });
  const allocations = allocateInstallmentsToInvoices(
    plan,
    card,
    anchorDate(compra),
    anchorInstallment(compra),
  );

  for (const [index, installment] of plan.entries()) {
    const allocation = allocations[index];
    const invoice = ensureInvoice(executor, card, allocation.year, allocation.month, today);
    executor
      .insert(parcelas)
      .values({
        id: randomUUID(),
        compraId: compra.id,
        faturaId: invoice.id,
        numero: installment.numero,
        valor: installment.valor,
        valorResponsabilidade: installment.valorResponsabilidade,
      })
      .run();
  }
}

export type NewPurchase = {
  descricao: string;
  valorTotalOriginal: number;
  dataCompra: Date;
  /** Cobrança da `parcelaAtual`, se não for ela a `dataCompra` (`purchaseDates`). */
  dataAncora?: Date | null;
  /** `null` = Pix. */
  card: typeof cartoes.$inferSelect | null;
  parcelasTotal?: number;
  parcelaAtual?: number;
  comentario?: string;
  categoriaId?: string | null;
  estabelecimentoId?: string | null;
  estabelecimentoManual?: boolean;
  valorResponsabilidade?: number;
  motivo?: string;
  responsavel?: string;
  origem?: Purchase['origem'];
  assinaturaId?: string | null;
  loteImportacaoId?: string | null;
  tagIds?: string[];
};

/**
 * Grava Compra, Parcelas e tags dentro da transação recebida — o único
 * caminho de criação, usado pelo cadastro, pela importação e pelas
 * assinaturas. Estabelecimento, categoria e tags já chegam resolvidos,
 * porque a transação do expo-sqlite é síncrona.
 */
export function insertPurchase(executor: DbExecutor, input: NewPurchase): Purchase {
  const { card } = input;
  const origem = input.origem ?? 'MANUAL';
  const parsed = purchaseSchema.parse({
    descricao: input.descricao,
    valorTotalOriginal: input.valorTotalOriginal,
    dataCompra: input.dataCompra,
    formaPagamento: card ? 'CARTAO' : 'PIX',
    cartaoId: card?.id,
    parcelasTotal: input.parcelasTotal ?? 1,
    parcelaAtual: input.parcelaAtual ?? 1,
  });
  if (input.valorResponsabilidade !== undefined) {
    validateManualResponsibility(input.valorResponsabilidade, parsed.valorTotalOriginal);
  }
  const valorResponsabilidade = input.valorResponsabilidade ?? null;

  const inserted = executor
    .insert(compras)
    .values({
      id: randomUUID(),
      descricao: parsed.descricao,
      valorTotalOriginal: parsed.valorTotalOriginal,
      dataCompra: parsed.dataCompra,
      dataAncora: canStartMidway(origem) ? input.dataAncora : null,
      formaPagamento: parsed.formaPagamento,
      cartaoId: card?.id ?? null,
      parcelasTotal: parsed.parcelasTotal,
      // Issue #18: fora da importação CSV, a data é a da compra ORIGINAL e
      // todas as parcelas (1..N) são criadas — as já vencidas caem em
      // faturas que nascem PAGAS (`ensureInvoice`). Só CSV e banco criam a
      // partir da parcela recebida ("Parcela 4/10").
      parcelaAtual: canStartMidway(origem) ? parsed.parcelaAtual : 1,
      comentario: input.comentario,
      categoriaId: input.categoriaId,
      estabelecimentoId: input.estabelecimentoId,
      estabelecimentoManual: input.estabelecimentoManual ?? false,
      origem,
      loteImportacaoId: input.loteImportacaoId,
      assinaturaId: input.assinaturaId,
      valorResponsabilidade,
      motivo: input.motivo,
      responsavel: input.responsavel,
      criadoEm: new Date(),
    })
    .returning()
    .get();
  writeInstallments(
    executor,
    inserted,
    card,
    resolveResponsibility(
      { valorTotalOriginal: parsed.valorTotalOriginal, valorResponsabilidade },
      [],
    ),
  );
  if (input.tagIds && input.tagIds.length > 0) {
    executor
      .insert(compraTags)
      .values(input.tagIds.map((tagId) => ({ compraId: inserted.id, tagId })))
      .run();
  }
  return inserted;
}

export type CreateCardPurchaseInput = {
  descricao: string;
  valorTotalOriginal: number;
  dataCompra: Date;
  cartaoId: string;
  categoriaId?: string;
  /** Total de parcelas (default 1 — compra à vista). */
  parcelasTotal?: number;
  /**
   * Só usado pela importação CSV (parcela da linha, "Parcela 4/10"). Fora
   * dela é sempre 1: `dataCompra` é a data da compra original e todas as
   * parcelas são criadas (issue #18).
   */
  parcelaAtual?: number;
  comentario?: string;
  tagNomes?: string[];
  /**
   * Default `'MANUAL'` — `csvImportRepository` passa `'CSV_IMPORT'` +
   * `loteImportacaoId` (FR-009); `subscriptionsRepository` passa
   * `'ASSINATURA'` + `assinaturaId` (FR-017).
   */
  origem?: Purchase['origem'];
  loteImportacaoId?: string;
  assinaturaId?: string;
  /** US12/FR-046..FR-048 — validado por `validateManualResponsibility` antes de salvar. */
  valorResponsabilidade?: number;
  motivo?: string;
  responsavel?: string;
  /** US10/FR-034 — se ausente, tenta matching automático por `matchEstablishmentForDescription`. */
  estabelecimentoId?: string;
};

/**
 * FR-004..FR-006: cria uma Compra no cartão e suas Parcelas
 * (`writeInstallments`) numa única transação.
 */
export async function createCardPurchase(input: CreateCardPurchaseInput): Promise<Purchase> {
  const [card] = await db.select().from(cartoes).where(eq(cartoes.id, input.cartaoId));
  if (!card) {
    throw new Error(`Cartão ${input.cartaoId} não encontrado`);
  }
  return createPurchase({ ...input, card });
}

/** Resolve estabelecimento, categoria e tags antes de abrir a transação. */
async function createPurchase({
  tagNomes,
  ...input
}: NewPurchase & { tagNomes?: string[]; estabelecimentoId?: string }): Promise<Purchase> {
  const estabelecimentoId =
    input.estabelecimentoId ?? (await matchEstablishmentForDescription(input.descricao));
  // Sem Categoria explícita, herda a do Estabelecimento (manual ou casado).
  const categoriaId = input.categoriaId ?? (await getEstablishmentCategoryId(estabelecimentoId));
  const tagIds = await resolveTagIds(tagNomes);

  return db.transaction((tx) =>
    insertPurchase(tx, {
      ...input,
      estabelecimentoId,
      estabelecimentoManual: input.estabelecimentoId !== undefined,
      categoriaId,
      tagIds,
    }),
  );
}

export type CreatePixPurchaseInput = {
  descricao: string;
  valorTotalOriginal: number;
  dataCompra: Date;
  categoriaId?: string;
  comentario?: string;
  tagNomes?: string[];
  /** Default `'MANUAL'` — `subscriptionsRepository` passa `'ASSINATURA'` + `assinaturaId` (FR-017). */
  origem?: 'MANUAL' | 'ASSINATURA';
  assinaturaId?: string;
  /** US12/FR-046..FR-048 — validado por `validateManualResponsibility` antes de salvar. */
  valorResponsabilidade?: number;
  motivo?: string;
  responsavel?: string;
  /** US10/FR-034 — se ausente, tenta matching automático por `matchEstablishmentForDescription`. */
  estabelecimentoId?: string;
};

/**
 * User Story 2: uma Compra Pix é sempre 1 parcela SEM fatura — ver
 * `writeInstallments`.
 */
export async function createPixPurchase(input: CreatePixPurchaseInput): Promise<Purchase> {
  return createPurchase({ ...input, card: null });
}

/**
 * Compra Pix com a parte efetiva do usuário (Σ `parcelas.valorResponsabilidade`,
 * já resolvida no write). Nome distinto de `compras.valorResponsabilidade`
 * (manual, nullable) — data-model da feature 003.
 */
export type PixPurchaseWithShare = Purchase & { parteUsuario: number };

/**
 * Compras Pix de um mês de referência — base do saldo do mês (FR-015 da
 * 001; FR-001 da 003: o saldo desconta `parteUsuario`, não o total).
 */
export async function listPixPurchasesForMonth(
  year: number,
  month: number,
): Promise<PixPurchaseWithShare[]> {
  const monthStart = new Date(year, month - 1, 1);
  const monthEnd = new Date(year, month, 1);
  const rows = await db
    .select({
      compra: compras,
      parteUsuario: sql<number>`coalesce(sum(${parcelas.valorResponsabilidade}), ${compras.valorTotalOriginal})`,
    })
    .from(compras)
    .leftJoin(parcelas, eq(parcelas.compraId, compras.id))
    .where(
      and(
        eq(compras.formaPagamento, 'PIX'),
        gte(compras.dataCompra, monthStart),
        lt(compras.dataCompra, monthEnd),
      ),
    )
    .groupBy(compras.id);

  return rows.map(({ compra, parteUsuario }) => ({
    ...compra,
    parteUsuario: Number(parteUsuario),
  }));
}

export async function getPurchase(compraId: string): Promise<Purchase | undefined> {
  const [purchase] = await db.select().from(compras).where(eq(compras.id, compraId));
  return purchase;
}

export type InvoicePurchaseRow = {
  parcelaId: string;
  numero: number;
  valor: number;
  valorResponsabilidade: number;
  compra: Purchase;
  /** Para `TransactionAvatar` (FR-030) — `null` até a Compra ter uma categoria. */
  categoria: { icone: string; nome: string } | null;
  /** Idem — sempre `null` até a User Story 10 existir. */
  estabelecimento: { logoCachePath: string | null; iconeRespaldo: string } | null;
  /** Etiquetas da Compra (FR-007/FR-008) — exibidas como chips em Fatura · Detalhe. */
  tags: string[];
};

/**
 * Compras (via sua Parcela) alocadas em uma Fatura específica — usado
 * pela tela Fatura · Detalhe. `valor`/`valorResponsabilidade` vêm da
 * Parcela (o que de fato recai nesta fatura), o resto vem da Compra.
 * `categoria`/`estabelecimento` vêm via left join só para alimentar
 * `TransactionAvatar` sem uma segunda consulta por linha. `tags` vem de
 * uma segunda consulta em lote (não dá para agregar array em SQLite via
 * drizzle aqui) para não fazer N+1 por linha.
 */
export async function listPurchasesForInvoice(invoiceId: string): Promise<InvoicePurchaseRow[]> {
  const rows = await db
    .select({
      parcela: parcelas,
      compra: compras,
      categoria: { icone: categorias.icone, nome: categorias.nome },
      estabelecimento: {
        logoCachePath: estabelecimentos.logoCachePath,
        iconeRespaldo: estabelecimentos.iconeRespaldo,
      },
    })
    .from(parcelas)
    .innerJoin(compras, eq(parcelas.compraId, compras.id))
    .leftJoin(categorias, eq(compras.categoriaId, categorias.id))
    .leftJoin(estabelecimentos, eq(compras.estabelecimentoId, estabelecimentos.id))
    .where(eq(parcelas.faturaId, invoiceId))
    // FR-013 (003): mais recente primeiro, pela data da compra original.
    .orderBy(desc(compras.dataCompra), desc(compras.criadoEm));

  const compraIds = rows.map((row) => row.compra.id);
  const tagRows = compraIds.length
    ? await db
        .select({ compraId: compraTags.compraId, nome: tags.nome })
        .from(compraTags)
        .innerJoin(tags, eq(compraTags.tagId, tags.id))
        .where(inArray(compraTags.compraId, compraIds))
    : [];
  const tagsByCompraId = new Map<string, string[]>();
  for (const tagRow of tagRows) {
    const current = tagsByCompraId.get(tagRow.compraId) ?? [];
    current.push(tagRow.nome);
    tagsByCompraId.set(tagRow.compraId, current);
  }

  return rows.map(({ parcela, compra, categoria, estabelecimento }) => ({
    parcelaId: parcela.id,
    numero: parcela.numero,
    valor: parcela.valor,
    valorResponsabilidade: parcela.valorResponsabilidade,
    compra,
    categoria: categoria?.icone ? { icone: categoria.icone, nome: categoria.nome ?? '' } : null,
    estabelecimento: estabelecimento?.iconeRespaldo
      ? {
          logoCachePath: estabelecimento.logoCachePath,
          iconeRespaldo: estabelecimento.iconeRespaldo,
        }
      : null,
    tags: tagsByCompraId.get(compra.id) ?? [],
  }));
}

/**
 * Edge Case: "parcela já lançada em fatura fechada/paga fica
 * congelada" — verdadeiro se QUALQUER Parcela desta Compra pertence a
 * uma Fatura cujo status de exibição (via `computeInvoiceStatus`, não
 * a coluna crua) é `FECHADA` ou `PAGA`. Desde a issue #17 não bloqueia
 * mais a edição — só dispara o aviso de confirmação na tela.
 */
export async function hasFrozenInstallments(
  compraId: string,
  today: Date = new Date(),
): Promise<boolean> {
  const rows = await db
    .select({ fatura: faturas, regra: cartoes.compraNoFechamentoVaiParaProxima })
    .from(parcelas)
    .innerJoin(faturas, eq(parcelas.faturaId, faturas.id))
    .innerJoin(cartoes, eq(faturas.cartaoId, cartoes.id))
    .where(eq(parcelas.compraId, compraId));

  return rows.some(({ fatura, regra }) => computeInvoiceStatus(fatura, today, regra) !== 'ABERTA');
}

export type UpdatePurchaseInput = {
  descricao?: string;
  categoriaId?: string | null;
  comentario?: string | null;
  /** US12/FR-046..FR-048 — `null` limpa o valor manual (volta ao total, se não houver entrada vinculada). */
  valorResponsabilidade?: number | null;
  motivo?: string | null;
  responsavel?: string | null;
  /** US10/FR-034 — associar/remover manualmente; sempre marca `estabelecimentoManual = true`. */
  estabelecimentoId?: string | null;
  /** Issue #17 — qualquer um destes refaz as Parcelas (`rebuildInstallments`). */
  valorTotalOriginal?: number;
  dataCompra?: Date;
  formaPagamento?: 'PIX' | 'CARTAO';
  cartaoId?: string | null;
  parcelasTotal?: number;
};

const FINANCIAL_FIELDS = [
  'valorTotalOriginal',
  'dataCompra',
  'formaPagamento',
  'cartaoId',
  'parcelasTotal',
] as const;

/**
 * Descrição/categoria/comentário/estabelecimento só mudam a linha da
 * Compra. `valorResponsabilidade` é uma dimensão separada de "quem pagou
 * de fato", que pode mudar mesmo depois da fatura fechar/ser paga — só
 * propaga às Parcelas via `recomputeResponsibility`. Valor, data, forma
 * de pagamento, cartão e parcelas (issue #17) refazem TODAS as Parcelas
 * via `rebuildInstallments` — inclusive as de faturas já fechadas/pagas;
 * a tela avisa antes (`hasFrozenInstallments`). `estabelecimentoId`
 * definido por esta função é SEMPRE manual — nunca mais será
 * sobrescrito por `establishmentsRepository.addPattern` (FR-034).
 */
export async function updatePurchase(
  compraId: string,
  updates: UpdatePurchaseInput,
): Promise<void> {
  const compra = await getPurchase(compraId);
  if (!compra) return;

  const dbUpdates: UpdatePurchaseInput & {
    estabelecimentoManual?: boolean;
    dataAncora?: null;
  } = { ...updates };
  if ('estabelecimentoId' in updates) {
    dbUpdates.estabelecimentoManual = true;
    // Trocou de Estabelecimento e a Compra segue sem Categoria: herda a dele.
    const categoriaFinal = 'categoriaId' in updates ? updates.categoriaId : compra.categoriaId;
    if (!categoriaFinal) {
      const herdada = await getEstablishmentCategoryId(updates.estabelecimentoId);
      if (herdada) dbUpdates.categoriaId = herdada;
    }
  }

  const financialChanged = FINANCIAL_FIELDS.some((field) => {
    if (!(field in updates)) return false;
    const next = updates[field];
    const current = compra[field];
    return next instanceof Date && current instanceof Date
      ? next.getTime() !== current.getTime()
      : next !== current;
  });

  if (financialChanged) {
    const merged = { ...compra, ...dbUpdates };
    if (merged.formaPagamento === 'PIX') {
      dbUpdates.cartaoId = null;
      dbUpdates.parcelasTotal = 1;
      dbUpdates.dataAncora = null;
    }
    purchaseSchema.parse({
      descricao: merged.descricao,
      valorTotalOriginal: merged.valorTotalOriginal,
      dataCompra: merged.dataCompra,
      formaPagamento: merged.formaPagamento,
      cartaoId: merged.formaPagamento === 'CARTAO' ? (merged.cartaoId ?? undefined) : undefined,
      parcelasTotal: merged.formaPagamento === 'PIX' ? 1 : merged.parcelasTotal,
      parcelaAtual: 1,
    });
  }

  const valorTotal = updates.valorTotalOriginal ?? compra.valorTotalOriginal;
  const valorResponsabilidade =
    'valorResponsabilidade' in updates
      ? updates.valorResponsabilidade
      : compra.valorResponsabilidade;
  if (valorResponsabilidade != null) {
    validateManualResponsibility(valorResponsabilidade, valorTotal);
  }

  await db.update(compras).set(dbUpdates).where(eq(compras.id, compraId));

  if (financialChanged || needsInstallmentNormalization(compra)) {
    await rebuildInstallments(compraId);
  } else if ('valorResponsabilidade' in updates) {
    await recomputeResponsibility(compraId);
  }
}

/**
 * Compra manual criada antes da issue #18 com "parcela atual" > 1: só
 * tinha as parcelas restantes, alocadas a partir do mês da data. Ao
 * salvá-la de novo, as Parcelas são refeitas com a regra nova (todas,
 * data = compra original).
 */
function needsInstallmentNormalization(compra: Purchase): boolean {
  return !canStartMidway(compra.origem) && compra.parcelaAtual > 1;
}

/**
 * Issue #17: apaga e recria TODAS as Parcelas da Compra a partir dos
 * seus campos atuais (`writeInstallments`), numa transação só. Faturas
 * que ficarem vazias (do cartão antigo e do novo) são removidas se não
 * estiverem pagas (`deleteEmptyUnpaidInvoices`).
 */
export async function rebuildInstallments(
  compraId: string,
  today: Date = new Date(),
): Promise<void> {
  db.transaction((tx) => rebuildInstallmentsIn(tx, compraId, today));
}

/** `rebuildInstallments` dentro de uma transação já aberta. */
export function rebuildInstallmentsIn(
  tx: DbExecutor,
  compraId: string,
  today: Date = new Date(),
): void {
  const compra = tx.select().from(compras).where(eq(compras.id, compraId)).get();
  if (!compra) return;

  const responsabilidadeEfetiva = effectiveResponsibility(tx, compra);
  const normalized = needsInstallmentNormalization(compra)
    ? { ...compra, parcelaAtual: 1 }
    : compra;
  if (normalized !== compra) {
    tx.update(compras).set({ parcelaAtual: 1 }).where(eq(compras.id, compraId)).run();
  }

  const affectedCardIds = listCardsOfInstallments(tx, compraId);
  const card =
    normalized.formaPagamento === 'CARTAO' && normalized.cartaoId
      ? tx.select().from(cartoes).where(eq(cartoes.id, normalized.cartaoId)).get()
      : undefined;
  if (normalized.formaPagamento === 'CARTAO' && !card) {
    throw new Error(`Cartão ${normalized.cartaoId} não encontrado`);
  }
  if (card) affectedCardIds.add(card.id);

  tx.delete(parcelas).where(eq(parcelas.compraId, compraId)).run();
  writeInstallments(tx, normalized, card ?? null, responsabilidadeEfetiva, today);

  for (const cardId of affectedCardIds) {
    deleteEmptyUnpaidInvoices(tx, cardId);
  }
}

function listCardsOfInstallments(executor: DbExecutor, compraId: string): Set<string> {
  return new Set(
    executor
      .select({ cartaoId: faturas.cartaoId })
      .from(parcelas)
      .innerJoin(faturas, eq(parcelas.faturaId, faturas.id))
      .where(eq(parcelas.compraId, compraId))
      .all()
      .map((row) => row.cartaoId),
  );
}

/**
 * Issue #17: exclusão definitiva (sem soft delete) de uma Compra errada.
 * Entradas avulsas vinculadas continuam existindo, só perdem o vínculo;
 * faturas não pagas que ficarem vazias são removidas.
 */
export async function deletePurchase(compraId: string): Promise<void> {
  db.transaction((tx) => {
    markEntriesAsDeleted(tx, compraId);
    deletePurchaseRows(tx, compraId);
  });
}

/**
 * Feature 004: lembra que o usuário excluiu esta Compra, para importar o
 * arquivo de novo ou abrir o app não trazê-la de volta. Cobrança de
 * assinatura anterior à conciliação ainda não tem lançamento: cria um.
 */
function markEntriesAsDeleted(tx: DbExecutor, compraId: string): void {
  ensureSubscriptionEntry(tx, compraId);
  tx.update(lancamentosExternos)
    .set({ decisao: 'EXCLUIDO', compraId: null, numeroParcela: null, decididoEm: new Date() })
    .where(eq(lancamentosExternos.compraId, compraId))
    .run();
}

/** Dá um lançamento à cobrança de assinatura criada antes da feature 004. */
export function ensureSubscriptionEntry(tx: DbExecutor, compraId: string): void {
  const compra = tx.select().from(compras).where(eq(compras.id, compraId)).get();
  if (!compra || compra.origem !== 'ASSINATURA' || !compra.assinaturaId) return;
  const existing = tx
    .select({ id: lancamentosExternos.id })
    .from(lancamentosExternos)
    .where(
      and(eq(lancamentosExternos.compraId, compraId), eq(lancamentosExternos.fonte, 'ASSINATURA')),
    )
    .get();
  if (existing) return;

  tx.insert(lancamentosExternos)
    .values({
      id: randomUUID(),
      fonte: 'ASSINATURA',
      chave: subscriptionEntryKey(
        compra.assinaturaId,
        compra.dataCompra.getFullYear(),
        compra.dataCompra.getMonth() + 1,
      ),
      assinaturaId: compra.assinaturaId,
      cartaoId: compra.cartaoId,
      descricaoOriginal: compra.descricao,
      valor: compra.valorTotalOriginal,
      data: compra.dataCompra,
      decisao: 'CRIADO',
      compraId,
      numeroParcela: 1,
      criadoEm: new Date(),
      decididoEm: new Date(),
    })
    .onConflictDoNothing()
    .run();
}

/** Apaga a Compra e o que depende dela; quem chama cuida dos lançamentos externos. */
export function deletePurchaseRows(tx: DbExecutor, compraId: string): void {
  const affectedCardIds = listCardsOfInstallments(tx, compraId);

  tx.update(entradasAvulsas)
    .set({ compraVinculadaId: null })
    .where(eq(entradasAvulsas.compraVinculadaId, compraId))
    .run();
  tx.delete(duplicatasDescartadas)
    .where(
      or(
        eq(duplicatasDescartadas.compraAId, compraId),
        eq(duplicatasDescartadas.compraBId, compraId),
      ),
    )
    .run();
  tx.delete(compraTags).where(eq(compraTags.compraId, compraId)).run();
  tx.delete(parcelas).where(eq(parcelas.compraId, compraId)).run();
  tx.delete(compras).where(eq(compras.id, compraId)).run();

  for (const cardId of affectedCardIds) {
    deleteEmptyUnpaidInvoices(tx, cardId);
  }
}

function effectiveResponsibility(executor: DbExecutor, compra: Purchase): number {
  const entradasVinculadas = executor
    .select({ valor: entradasAvulsas.valor })
    .from(entradasAvulsas)
    .where(eq(entradasAvulsas.compraVinculadaId, compra.id))
    .all();
  return resolveResponsibility(compra, entradasVinculadas);
}

/**
 * FR-051: reexecuta a precedência de responsabilidade (`resolveResponsibility`)
 * e propaga o resultado, se mudou, para `Parcela.valorResponsabilidade`
 * de TODAS as parcelas já existentes da Compra — via `splitInstallments`
 * (mesma proporção, FR-055), nunca reatribuindo fatura nem `Parcela.valor`.
 * Chamado sempre que o valor manual muda ou uma EntradaAvulsa vinculada
 * é criada/editada/excluída/desvinculada.
 */
export async function recomputeResponsibility(compraId: string): Promise<void> {
  db.transaction((tx) => recomputeResponsibilityIn(tx, compraId));
}

/** `recomputeResponsibility` dentro de uma transação já aberta. */
export function recomputeResponsibilityIn(tx: DbExecutor, compraId: string): void {
  const compra = tx.select().from(compras).where(eq(compras.id, compraId)).get();
  if (!compra) return;

  const plan = splitInstallments({
    valorTotalOriginal: compra.valorTotalOriginal,
    parcelasTotal: compra.parcelasTotal,
    parcelaAtual: compra.parcelaAtual,
    valorResponsabilidade: effectiveResponsibility(tx, compra),
  });
  for (const { numero, valorResponsabilidade } of plan) {
    tx.update(parcelas)
      .set({ valorResponsabilidade })
      .where(and(eq(parcelas.compraId, compraId), eq(parcelas.numero, numero)))
      .run();
  }
}

/** Nomes das tags atuais de uma Compra — para pré-preencher a tela de edição (FR-007). */
export async function listTagsForCompra(compraId: string): Promise<string[]> {
  const rows = await db
    .select({ nome: tags.nome })
    .from(compraTags)
    .innerJoin(tags, eq(compraTags.tagId, tags.id))
    .where(eq(compraTags.compraId, compraId));
  return rows.map((row) => row.nome);
}

/**
 * FR-007: substitui TODAS as tags da Compra pela lista dada — nunca
 * mescla (evita "tag fantasma" que o usuário já removeu no formulário
 * continuar vinculada). Usado também para adicionar tags/comentário a
 * uma transação importada via CSV (T079).
 */
export async function setPurchaseTags(compraId: string, tagNomes: string[]): Promise<void> {
  await db.delete(compraTags).where(eq(compraTags.compraId, compraId));
  await attachTagsToCompra(compraId, tagNomes);
}

export type RecentPurchaseRow = {
  compra: Purchase;
  categoria: { icone: string; nome: string } | null;
  estabelecimento: {
    logoCachePath: string | null;
    iconeRespaldo: string;
    nomeExibicao: string;
  } | null;
};

/** Início · Main (Main.dc.html § "Transações recentes"): últimas Compras, mais recente primeiro. */
export async function listRecentPurchases(limit: number): Promise<RecentPurchaseRow[]> {
  const rows = await db
    .select({
      compra: compras,
      categoria: { icone: categorias.icone, nome: categorias.nome },
      estabelecimento: {
        logoCachePath: estabelecimentos.logoCachePath,
        iconeRespaldo: estabelecimentos.iconeRespaldo,
        nomeExibicao: estabelecimentos.nomeExibicao,
      },
    })
    .from(compras)
    .leftJoin(categorias, eq(compras.categoriaId, categorias.id))
    .leftJoin(estabelecimentos, eq(compras.estabelecimentoId, estabelecimentos.id))
    .orderBy(desc(compras.dataCompra))
    .limit(limit);

  return rows.map(({ compra, categoria, estabelecimento }) => ({
    compra,
    categoria: categoria?.icone ? { icone: categoria.icone, nome: categoria.nome ?? '' } : null,
    estabelecimento: estabelecimento?.iconeRespaldo
      ? {
          logoCachePath: estabelecimento.logoCachePath,
          iconeRespaldo: estabelecimento.iconeRespaldo,
          nomeExibicao: estabelecimento.nomeExibicao ?? '',
        }
      : null,
  }));
}

/** Linha da visão de previsão (por Parcela/Fatura — FR-013 da 002, inalterada pela 003). */
function toForecastRow(
  parcela: typeof parcelas.$inferSelect,
  compra: typeof compras.$inferSelect,
  categoria: { icone: string | null; nome: string | null } | null,
  nomeCartao: string | null,
  dataVencimento: Date,
): ForecastRow {
  return {
    parcelaId: parcela.id,
    compraId: compra.id,
    descricao: compra.descricao,
    categoria: categoria?.icone ? { icone: categoria.icone, nome: categoria.nome ?? '' } : null,
    valor: parcela.valor,
    valorResponsabilidade: parcela.valorResponsabilidade,
    formaPagamento: compra.formaPagamento,
    nomeCartao,
    parcela:
      compra.parcelasTotal > 1 ? { atual: parcela.numero, total: compra.parcelasTotal } : null,
    dataCompra: dataVencimento,
  };
}

/**
 * Tela Compras, mês atual/passado — linha do tempo (feature 003, FR-006/
 * FR-006a/FR-007): uma linha por **Compra** feita no mês (cartão + Pix,
 * pela `dataCompra` real), com o valor cheio e a parte do usuário (Σ das
 * parcelas). Substitui de propósito a regra da 002 (Parcela atribuída ao
 * mês pelo vencimento da fatura): o total desta tela deixa de bater com
 * o "Gastos" da Início, que segue o que vence no mês —
 * `specs/003-minha-parte-e-linha-do-tempo/contracts/purchases-timeline.md`.
 * Mais recente primeiro.
 */
export async function listPurchasesForMonth(
  year: number,
  month: number,
): Promise<PurchaseListRow[]> {
  const period = resolvePeriod('MENSAL', new Date(year, month - 1, 15)).current;

  const rows = await db
    .select({
      compra: compras,
      categoria: { icone: categorias.icone, nome: categorias.nome },
      cartaoNome: cartoes.nome,
      cartaoLogo: cartoes.logoCachePath,
      cartaoCor: cartoes.cor,
      parteUsuario: sql<number>`coalesce(sum(${parcelas.valorResponsabilidade}), ${compras.valorTotalOriginal})`,
    })
    .from(compras)
    .leftJoin(parcelas, eq(parcelas.compraId, compras.id))
    .leftJoin(cartoes, eq(compras.cartaoId, cartoes.id))
    .leftJoin(categorias, eq(compras.categoriaId, categorias.id))
    .where(and(gte(compras.dataCompra, period.start), lte(compras.dataCompra, period.end)))
    .groupBy(compras.id)
    .orderBy(desc(compras.dataCompra), desc(compras.criadoEm));

  return rows.map(({ compra, categoria, cartaoNome, cartaoLogo, cartaoCor, parteUsuario }) => {
    const valorResponsabilidade = Number(parteUsuario);
    return {
      compraId: compra.id,
      descricao: compra.descricao,
      categoria: categoria?.icone ? { icone: categoria.icone, nome: categoria.nome ?? '' } : null,
      valor: compra.valorTotalOriginal,
      valorResponsabilidade,
      isSplit: valorResponsabilidade < compra.valorTotalOriginal,
      formaPagamento: compra.formaPagamento,
      nomeCartao: compra.formaPagamento === 'CARTAO' ? (cartaoNome ?? 'Cartão') : null,
      marcaCartao:
        compra.formaPagamento === 'CARTAO'
          ? { logoCachePath: cartaoLogo ?? null, cor: cartaoCor ?? null }
          : null,
      parcelas:
        compra.parcelasTotal > 1
          ? { atual: compra.parcelaAtual, total: compra.parcelasTotal }
          : null,
      dataCompra: compra.dataCompra,
    };
  });
}

/** `MonthRange.earliest` (`contracts/purchases-overview.md`): data da Compra mais antiga cadastrada. */
export async function getEarliestCompraDate(): Promise<Date | null> {
  const [row] = await db
    .select({ dataCompra: compras.dataCompra })
    .from(compras)
    .orderBy(asc(compras.dataCompra))
    .limit(1);
  return row?.dataCompra ?? null;
}

export type ForecastInvoiceGroup = {
  cartaoNome: string;
  dataVencimento: Date;
  rows: ForecastRow[];
};

/**
 * Tela Compras, mês futuro previsto (FR-013): reaproveita
 * `listInvoicesDueInMonth` + `listPurchasesForInvoice` (já existentes)
 * para agrupar as parcelas já lançadas para o mês por fatura, em vez
 * de por dia (contracts/purchases-overview.md).
 */
export async function listForecastInvoicesForMonth(
  year: number,
  month: number,
): Promise<ForecastInvoiceGroup[]> {
  const invoices = await listInvoicesDueInMonth(year, month);

  return Promise.all(
    invoices.map(async (invoice) => {
      const [card] = await db
        .select({ nome: cartoes.nome, logoCachePath: cartoes.logoCachePath, cor: cartoes.cor })
        .from(cartoes)
        .where(eq(cartoes.id, invoice.cartaoId));
      const cartaoNome = card?.nome ?? 'Cartão';
      const marcaCartao = card ? { logoCachePath: card.logoCachePath, cor: card.cor } : null;
      const purchaseRows = await listPurchasesForInvoice(invoice.id);

      const rows = purchaseRows
        .map((row) =>
          toForecastRow(
            {
              id: row.parcelaId,
              compraId: row.compra.id,
              faturaId: invoice.id,
              numero: row.numero,
              valor: row.valor,
              valorResponsabilidade: row.valorResponsabilidade,
            },
            row.compra,
            row.categoria,
            cartaoNome,
            invoice.dataVencimento,
          ),
        )
        .map((row) => ({
          ...row,
          marcaCartao: row.formaPagamento === 'CARTAO' ? marcaCartao : null,
        }));

      return { cartaoNome, dataVencimento: invoice.dataVencimento, rows };
    }),
  );
}
