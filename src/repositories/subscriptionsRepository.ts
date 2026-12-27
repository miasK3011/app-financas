import { and, eq, isNull } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';
import { z } from 'zod';

import { db } from '@/db/client';
import {
  assinaturaTags,
  assinaturas,
  cartoes,
  compras,
  lancamentosExternos,
  tags,
} from '@/db/schema';
import { subscriptionEntryKey } from '@/domain/reconciliation/entryKey';
import type { IncomingEntry } from '@/domain/reconciliation/types';
import { monthlySubscriptionsTotal } from '@/domain/subscriptions/monthlySubscriptionsTotal';
import {
  type ExistingGeneratedCharge,
  pendingChargesFor,
} from '@/domain/subscriptions/pendingChargesFor';

import { loadEstablishmentMatcher } from './establishmentsRepository';
import {
  decideEntries,
  insertPurchaseFromEntry,
  invoicePeriodFor,
  storeOutcomes,
} from './externalEntriesRepository';
import type { DbExecutor } from './invoicesRepository';
import { findOrCreateTag } from './tagsRepository';

export type Subscription = typeof assinaturas.$inferSelect;

export const subscriptionInputSchema = z
  .object({
    nome: z.string().min(1),
    valor: z.number().int().positive(),
    formaPagamento: z.enum(['PIX', 'CARTAO']),
    cartaoId: z.string().optional(),
    diaCobranca: z.number().int().min(1).max(31),
    categoriaId: z.string().optional(),
    tagNomes: z.array(z.string()).optional(),
  })
  .refine((data) => data.formaPagamento !== 'CARTAO' || Boolean(data.cartaoId), {
    message: 'Assinaturas no cartão exigem um cartão selecionado',
    path: ['cartaoId'],
  });

export type SubscriptionInput = z.infer<typeof subscriptionInputSchema>;

/**
 * FR-016/FR-007: resolve (criando se preciso) cada nome de tag e grava
 * o vínculo `AssinaturaTag` — o "template" copiado para cada Compra
 * gerada no momento da geração (data-model.md § Assinatura).
 */
async function attachTagsToSubscription(
  assinaturaId: string,
  tagNomes: string[] | undefined,
): Promise<void> {
  if (!tagNomes || tagNomes.length === 0) return;
  const tagRows = await Promise.all(tagNomes.map((nome) => findOrCreateTag(nome)));
  await db.insert(assinaturaTags).values(tagRows.map((tag) => ({ assinaturaId, tagId: tag.id })));
}

/** FR-016: `dataInicio` é sempre o momento do cadastro — nenhuma tela pede essa data ao usuário. */
export async function createSubscription(input: SubscriptionInput): Promise<Subscription> {
  const parsed = subscriptionInputSchema.parse(input);

  const [subscription] = await db
    .insert(assinaturas)
    .values({
      id: randomUUID(),
      nome: parsed.nome,
      valor: parsed.valor,
      formaPagamento: parsed.formaPagamento,
      cartaoId: parsed.formaPagamento === 'CARTAO' ? parsed.cartaoId : null,
      diaCobranca: parsed.diaCobranca,
      dataInicio: new Date(),
      canceladaEm: null,
      categoriaId: parsed.categoriaId,
    })
    .returning();

  await attachTagsToSubscription(subscription.id, parsed.tagNomes);
  return subscription;
}

export type UpdateSubscriptionInput = {
  nome?: string;
  valor?: number;
  formaPagamento?: 'PIX' | 'CARTAO';
  cartaoId?: string | null;
  diaCobranca?: number;
  categoriaId?: string | null;
};

/**
 * Edge Case (FR-017): muda só a configuração vigente da Assinatura —
 * nunca reescreve Compras já geradas, pois cada uma guarda sua própria
 * cópia de forma de pagamento/cartão/categoria/tags de quando foi
 * criada. Só afeta as próximas gerações de `generatePendingCharges`.
 */
export async function updateSubscription(
  id: string,
  updates: UpdateSubscriptionInput,
): Promise<void> {
  await db.update(assinaturas).set(updates).where(eq(assinaturas.id, id));
}

export async function setSubscriptionTags(assinaturaId: string, tagNomes: string[]): Promise<void> {
  await db.delete(assinaturaTags).where(eq(assinaturaTags.assinaturaId, assinaturaId));
  await attachTagsToSubscription(assinaturaId, tagNomes);
}

export async function listTagsForSubscription(assinaturaId: string): Promise<string[]> {
  const rows = await db
    .select({ nome: tags.nome })
    .from(assinaturaTags)
    .innerJoin(tags, eq(assinaturaTags.tagId, tags.id))
    .where(eq(assinaturaTags.assinaturaId, assinaturaId));
  return rows.map((row) => row.nome);
}

export async function listActiveSubscriptions(): Promise<Subscription[]> {
  return db.select().from(assinaturas).where(isNull(assinaturas.canceladaEm));
}

export async function listAllSubscriptions(): Promise<Subscription[]> {
  return db.select().from(assinaturas);
}

export async function getSubscription(id: string): Promise<Subscription | undefined> {
  const [subscription] = await db.select().from(assinaturas).where(eq(assinaturas.id, id));
  return subscription;
}

export async function cancelSubscription(id: string): Promise<void> {
  await db
    .update(assinaturas)
    .set({ canceladaEm: new Date() })
    .where(and(eq(assinaturas.id, id), isNull(assinaturas.canceladaEm)));
}

/** FR-018 */
export async function getMonthlySubscriptionsTotal(): Promise<number> {
  return monthlySubscriptionsTotal(await listActiveSubscriptions());
}

let runningGeneration: Promise<void> = Promise.resolve();

/**
 * FR-017: gera, de forma idempotente, as cobranças do mês — chamada a cada
 * abertura do app e ao entrar em Início/Assinaturas, às vezes ao mesmo
 * tempo; por isso uma chamada espera a anterior.
 */
export function generatePendingCharges(today: Date = new Date()): Promise<void> {
  const run = runningGeneration.catch(() => {}).then(() => generateCharges(today));
  runningGeneration = run;
  return run;
}

/**
 * Feature 004: antes de criar, compara cada cobrança com o que já existe.
 * Se a fatura importada já a trouxe, só marca aquela Compra como cobrança
 * da assinatura. Excluída pelo usuário, não volta no mesmo mês.
 */
async function generateCharges(today: Date): Promise<void> {
  const active = await listActiveSubscriptions();
  if (active.length === 0) return;

  db.transaction((tx) => {
    const pending = pendingChargesFor(active, listGeneratedCharges(tx), today);
    if (pending.length === 0) return;

    const cards = new Map(
      tx
        .select()
        .from(cartoes)
        .all()
        .map((card) => [card.id, card]),
    );
    const cardOf = (cartaoId: string | null) => (cartaoId ? (cards.get(cartaoId) ?? null) : null);
    const matchEstablishment = loadEstablishmentMatcher(tx);

    const entries = pending.flatMap((charge): IncomingEntry[] => {
      const subscription = active.find((item) => item.id === charge.assinaturaId);
      if (!subscription) return [];
      const card = cardOf(subscription.cartaoId);
      if (subscription.formaPagamento === 'CARTAO' && !card) return [];
      return [
        {
          chave: subscriptionEntryKey(subscription.id, charge.year, charge.month),
          fonte: 'ASSINATURA',
          cartaoId: card?.id ?? null,
          descricao: subscription.nome,
          estabelecimentoId: matchEstablishment(subscription.nome).estabelecimentoId,
          valor: subscription.valor,
          data: charge.chargeDate,
          assinaturaId: subscription.id,
          parcelaNumero: 1,
          parcelasTotal: 1,
          faturaPeriodo: invoicePeriodFor(card, charge.chargeDate),
        },
      ];
    });

    storeOutcomes(tx, entries, decideEntries(tx, 'ASSINATURA', entries), null, (entry) =>
      insertPurchaseFromEntry(
        tx,
        entry,
        cardOf(entry.cartaoId),
        null,
        matchEstablishment(entry.descricao),
      ),
    );
  });
}

/**
 * Cobranças anteriores à feature 004, que não têm lançamento: o mês vem da
 * data da Compra. As demais são reconhecidas pela chave do lançamento, que
 * não muda se o usuário editar a data.
 */
function listGeneratedCharges(tx: DbExecutor): ExistingGeneratedCharge[] {
  return tx
    .select({ assinaturaId: compras.assinaturaId, dataCompra: compras.dataCompra })
    .from(compras)
    .leftJoin(
      lancamentosExternos,
      and(
        eq(lancamentosExternos.compraId, compras.id),
        eq(lancamentosExternos.fonte, 'ASSINATURA'),
      ),
    )
    .where(and(eq(compras.origem, 'ASSINATURA'), isNull(lancamentosExternos.id)))
    .all()
    .flatMap(({ assinaturaId, dataCompra }) =>
      assinaturaId
        ? [{ assinaturaId, year: dataCompra.getFullYear(), month: dataCompra.getMonth() + 1 }]
        : [],
    );
}
