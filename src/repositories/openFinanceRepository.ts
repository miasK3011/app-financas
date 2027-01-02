import { and, desc, eq, gt, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm';
import { differenceInCalendarDays, addDays, format, isBefore } from 'date-fns';
import { randomUUID } from 'expo-crypto';

import { db } from '@/db/client';
import {
  cartoes,
  compras,
  conexoesExternas,
  contasExternas,
  lancamentosExternos,
  parcelas,
  faturas,
  sincronizacoes,
} from '@/db/schema';
import { canStartMidway, purchaseDates } from '@/domain/installments/anchorInstallment';
import { bankName, isGenericBankName } from '@/domain/openFinance/bankName';
import { classifyTransaction, toBankEntry } from '@/domain/openFinance/bankEntry';
import { describeSyncError, type SyncErrorCode } from '@/domain/openFinance/errorMessages';
import { continuesPlan, groupInstallments } from '@/domain/openFinance/groupInstallments';
import { type KnownChange, matchKnownEntries } from '@/domain/openFinance/matchKnownEntries';
import { fetchFrom, isSyncDue, shouldWarnMissing } from '@/domain/openFinance/syncRules';
import type { BankEntry, BankTransaction, Connection } from '@/domain/openFinance/types';
import type { IncomingEntry, Outcome } from '@/domain/reconciliation/types';
import { notifyDataChanged } from '@/services/dataChanged';
import { fetchConnection, fetchTransactions, PersonalServerError } from '@/services/personalServer';
import { setSyncState } from '@/services/syncState';

import { loadEstablishmentMatcher } from './establishmentsRepository';
import {
  buildUndoPreview,
  decideEntries,
  dropInstallmentsAddedByUndone,
  type ExternalEntry,
  hasInstallment,
  insertEntry,
  insertPurchaseFromEntry,
  invoicePeriodFor,
  StaleReviewError,
  storeOutcomes,
  type UndoMode,
} from './externalEntriesRepository';
import type { DbExecutor } from './invoicesRepository';
import { deletePurchaseRows, rebuildInstallmentsIn } from './purchasesRepository';
import { clearServerAccess, getServerAccess, type ServerAccess } from './serverCredentials';
import { generatePendingCharges } from './subscriptionsRepository';

type Card = typeof cartoes.$inferSelect;
export type BankConnection = typeof conexoesExternas.$inferSelect;
export type BankCardAccount = typeof contasExternas.$inferSelect;
type SyncRecord = typeof sincronizacoes.$inferSelect;

const SUCCESS = 'SUCESSO';
const UNDONE = 'DESFEITA';

async function requireAccess(): Promise<ServerAccess> {
  const access = await getServerAccess();
  if (!access) throw new Error('Configure o servidor primeiro');
  return access;
}

// ---------------------------------------------------------------------------
// Conexões e contas
// ---------------------------------------------------------------------------

export type ConnectionOverview = {
  conexao: BankConnection;
  contas: BankCardAccount[];
  ultimoSucesso: Date | null;
  /** Código do problema atual, ou `null` se a última tentativa deu certo. */
  erro: string | null;
};

export async function listConnections(): Promise<ConnectionOverview[]> {
  const accounts = db.select().from(contasExternas).all();
  const records = db.select().from(sincronizacoes).orderBy(desc(sincronizacoes.finalizadaEm)).all();
  return db
    .select()
    .from(conexoesExternas)
    .orderBy(conexoesExternas.criadoEm)
    .all()
    .map((conexao) => {
      const contas = accounts.filter((conta) => conta.conexaoId === conexao.id);
      const active = new Set(contas.filter((conta) => conta.cartaoId).map((conta) => conta.id));
      const own = records.filter(
        (record) => active.has(record.contaExternaId) && record.resultado !== UNDONE,
      );
      return {
        conexao,
        contas,
        ultimoSucesso: own.find((record) => record.resultado === SUCCESS)?.finalizadaEm ?? null,
        erro: own.find((record) => record.resultado !== SUCCESS)?.resultado ?? null,
      };
    });
}

function cardAccounts(connection: Connection): Connection['contas'] {
  return connection.contas.filter((conta) => conta.tipo === 'CARTAO');
}

export type AddConnectionResult =
  | { tipo: 'ADICIONADA' | 'JA_EXISTIA'; conexaoId: string; instituicao: string; cartoes: number }
  /** O mesmo banco já está aqui com outro código: provavelmente foi reconectado. */
  | {
      tipo: 'MESMO_BANCO';
      conexaoId: string;
      instituicao: string;
      cartoes: number;
      nova: Connection;
    };

const ITEM_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Busca o banco pelo código do Pluggy Passport e guarda os cartões dele. */
export async function addConnection(rawItemId: string): Promise<AddConnectionResult> {
  const itemId = rawItemId.trim().toLowerCase();
  if (!ITEM_ID.test(itemId)) throw new PersonalServerError('NAO_ENCONTRADO');
  const connection = await fetchConnection(await requireAccess(), itemId);
  const cards = cardAccounts(connection).length;
  const base = { instituicao: bankName(connection) ?? 'Banco', cartoes: cards };

  const existing = db.select().from(conexoesExternas).all();
  const same = existing.find((row) => row.itemId === itemId);
  if (same) {
    db.transaction((tx) => refreshConnection(tx, same.id, connection));
    return { tipo: 'JA_EXISTIA', conexaoId: same.id, ...base };
  }
  const sameBank = findSameBank(existing, connection);
  if (sameBank) {
    return { tipo: 'MESMO_BANCO', conexaoId: sameBank.id, ...base, nova: connection };
  }
  return { tipo: 'ADICIONADA', conexaoId: insertConnection(connection), ...base };
}

/**
 * Reconectado = tem um cartão igual (nome e final) ou o mesmo nome de banco.
 * O nome do conector não conta: pelo Meu Pluggy ele é igual em todos.
 */
function findSameBank(existing: BankConnection[], connection: Connection) {
  const cards = cardAccounts(connection);
  const known = db.select().from(contasExternas).all();
  const match = known.find((conta) =>
    cards.some((card) => card.final && card.final === conta.final && card.nome === conta.nome),
  );
  return (
    existing.find((row) => row.id === match?.conexaoId) ??
    (isGenericBankName(connection.instituicao)
      ? undefined
      : existing.find((row) => row.instituicao === connection.instituicao))
  );
}

/** Também usada quando a pessoa tem mesmo duas contas no mesmo banco. */
export function insertConnection(connection: Connection): string {
  const id = randomUUID();
  db.transaction((tx) => {
    tx.insert(conexoesExternas)
      .values({
        id,
        itemId: connection.itemId.toLowerCase(),
        instituicao: bankName(connection) ?? 'Banco',
        situacao: connection.situacao,
        autorizacaoVenceEm: parseDate(connection.autorizacaoVenceEm),
        criadoEm: new Date(),
      })
      .run();
    refreshConnection(tx, id, connection);
  });
  return id;
}

/**
 * O banco foi conectado de novo e ganhou outro código (research R5): os
 * cartões associados continuam, reconhecidos pelo final e pelo nome.
 */
export async function replaceConnection(conexaoId: string, connection: Connection): Promise<void> {
  db.transaction((tx) => {
    const old = tx
      .select()
      .from(contasExternas)
      .where(eq(contasExternas.conexaoId, conexaoId))
      .all();
    const incoming = cardAccounts(connection);
    const taken = new Set<string>();
    const pick = (match: (account: (typeof incoming)[number]) => boolean) => {
      const options = incoming.filter((account) => !taken.has(account.id) && match(account));
      return options.length === 1 ? options[0] : undefined;
    };
    for (const conta of old) {
      const next =
        pick((account) => account.id === conta.contaExternaId) ??
        pick((account) => account.final === conta.final && account.nome === conta.nome) ??
        pick((account) => account.final !== null && account.final === conta.final) ??
        pick((account) => account.nome === conta.nome);
      if (next) {
        taken.add(next.id);
        tx.update(contasExternas)
          .set({ contaExternaId: next.id })
          .where(eq(contasExternas.id, conta.id))
          .run();
      }
    }
    tx.update(conexoesExternas)
      .set({ itemId: connection.itemId.toLowerCase() })
      .where(eq(conexoesExternas.id, conexaoId))
      .run();
    refreshConnection(tx, conexaoId, connection);
  });
}

/** Situação e cartões como o banco informa agora. Associações não mudam. */
function refreshConnection(tx: DbExecutor, conexaoId: string, connection: Connection): void {
  tx.update(conexoesExternas)
    .set({
      // Autorização vencida vem sem cartões: fica o nome que já estava.
      instituicao: bankName(connection) ?? undefined,
      situacao: connection.situacao,
      autorizacaoVenceEm: parseDate(connection.autorizacaoVenceEm),
    })
    .where(eq(conexoesExternas.id, conexaoId))
    .run();
  for (const account of cardAccounts(connection)) {
    const values = { nome: account.nome, final: account.final };
    tx.insert(contasExternas)
      .values({ id: randomUUID(), conexaoId, contaExternaId: account.id, ...values })
      .onConflictDoUpdate({ target: contasExternas.contaExternaId, set: values })
      .run();
  }
}

function parseDate(iso: string | null): Date | null {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

export type AccountLink = { contaId: string; cartaoId: string | null; dataInicial: Date | null };

/** FR-017/FR-018. Todas de uma vez: trocar dois cartões entre si é uma operação só. */
export async function saveAccountLinks(links: AccountLink[]): Promise<void> {
  db.transaction((tx) => {
    const ids = links.map((link) => link.contaId);
    tx.update(contasExternas)
      .set({ cartaoId: null, dataInicial: null })
      .where(inArray(contasExternas.id, ids))
      .run();
    for (const { contaId, cartaoId, dataInicial } of links) {
      if (!cartaoId) continue;
      if (!dataInicial) throw new Error('Escolha desde quando buscar as compras');
      const taken = tx
        .select({ id: contasExternas.id })
        .from(contasExternas)
        .where(eq(contasExternas.cartaoId, cartaoId))
        .get();
      if (taken) throw new Error('Este cartão já recebe as compras de outro cartão do banco');
      tx.update(contasExternas)
        .set({ cartaoId, dataInicial })
        .where(eq(contasExternas.id, contaId))
        .run();
    }
  });
}

/** FR-015: apaga acesso e conexões. As compras ficam, e as decisões também. */
export async function disconnect(): Promise<void> {
  await clearServerAccess();
  await runExclusive(async () => {
    db.transaction((tx) => {
      tx.update(lancamentosExternos)
        .set({ contaExternaId: null, sincronizacaoId: null, mudancaPendente: null, ausencias: 0 })
        .where(eq(lancamentosExternos.fonte, 'OPEN_FINANCE'))
        .run();
      tx.delete(sincronizacoes).run();
      tx.delete(contasExternas).run();
      tx.delete(conexoesExternas).run();
    });
    setSyncState({ emAndamento: false, resumo: null });
  });
}

// ---------------------------------------------------------------------------
// Sincronização
// ---------------------------------------------------------------------------

export type SyncSummary = {
  criadas: number;
  reconhecidas: number;
  emDuvida: number;
  /** Compras em outra moeda que o banco ainda não converteu. */
  ignoradas: number;
  erros: string[];
};

type SyncCounts = Omit<SyncSummary, 'erros'>;
const NO_COUNTS: SyncCounts = { criadas: 0, reconhecidas: 0, emDuvida: 0, ignoradas: 0 };

let running: Promise<unknown> = Promise.resolve();

/** Uma por vez: abrir o app e tocar em "Sincronizar" pode coincidir. */
function runExclusive<T>(task: () => Promise<T>): Promise<T> {
  const next = running.catch(() => {}).then(task);
  running = next;
  return next;
}

/**
 * FR-020: sem `forcar`, só busca o que está há 12 horas sem sincronizar.
 * Devolve `null` quando não havia nada a fazer, inclusive se desligado.
 */
export function syncAll({ forcar }: { forcar: boolean }): Promise<SyncSummary | null> {
  return runExclusive(async () => {
    const access = await getServerAccess();
    if (!access) return null;
    const now = new Date();
    const activeCards = new Set(
      db
        .select({ id: cartoes.id })
        .from(cartoes)
        .where(isNull(cartoes.arquivadoEm))
        .all()
        .map((card) => card.id),
    );
    const due = (await listConnections()).flatMap(({ conexao, contas, ultimoSucesso }) => {
      const active = contas.filter((conta) => conta.cartaoId && activeCards.has(conta.cartaoId));
      return active.length > 0 && (forcar || isSyncDue(ultimoSucesso, now))
        ? [{ conexao, active }]
        : [];
    });
    if (due.length === 0) return null;

    setSyncState({ emAndamento: true, resumo: null });
    let summary: SyncSummary | null = null;
    try {
      // Antes, para a cobrança do banco encontrar a da assinatura já lançada.
      await generatePendingCharges(now);
      summary = await syncConnections(access, due, now);
      return summary;
    } finally {
      setSyncState({ emAndamento: false, resumo: summary });
      notifyDataChanged();
    }
  });
}

async function syncConnections(
  access: ServerAccess,
  due: { conexao: BankConnection; active: BankCardAccount[] }[],
  now: Date,
): Promise<SyncSummary> {
  const summary: SyncSummary = { ...NO_COUNTS, erros: [] };
  let serverError: SyncErrorCode | null = null;
  for (const { conexao, active } of due) {
    try {
      if (serverError) throw new PersonalServerError(serverError);
      const connection = await fetchConnection(access, conexao.itemId);
      db.transaction((tx) => refreshConnection(tx, conexao.id, connection));
      if (connection.situacao !== 'OK') throw new PersonalServerError(connection.situacao);
    } catch (error) {
      const code = codeOf(error);
      if (describeSyncError(code).doServidor) serverError = code;
      for (const conta of active) recordSync(db, conta.id, now, code);
      summary.erros.push(code);
      continue;
    }
    for (const conta of active) {
      try {
        const counts = await syncAccount(access, conta, now);
        summary.criadas += counts.criadas;
        summary.reconhecidas += counts.reconhecidas;
        summary.emDuvida += counts.emDuvida;
        summary.ignoradas += counts.ignoradas;
      } catch (error) {
        // Defeito nosso, não do servidor: só o tipo, que não traz dados.
        if (!(error instanceof PersonalServerError)) {
          console.error('[open finance] falha ao gravar', (error as Error).name);
        }
        const code = codeOf(error);
        recordSync(db, conta.id, now, code);
        summary.erros.push(code);
      }
    }
  }
  return summary;
}

function codeOf(error: unknown): SyncErrorCode {
  return error instanceof PersonalServerError ? error.code : ('FALHA_AO_GRAVAR' as SyncErrorCode);
}

async function syncAccount(
  access: ServerAccess,
  conta: BankCardAccount,
  now: Date,
): Promise<SyncCounts> {
  const { cartaoId, dataInicial } = conta;
  if (!cartaoId || !dataInicial) return NO_COUNTS;
  const card = db.select().from(cartoes).where(eq(cartoes.id, cartaoId)).get();
  if (!card || card.arquivadoEm) return NO_COUNTS;

  const from = fetchFrom(dataInicial, now);
  const transactions = await fetchTransactions(
    access,
    conta.contaExternaId,
    format(from, 'yyyy-MM-dd'),
  );

  // FR-026: tudo ou nada.
  return db.transaction((tx) => {
    const current = tx.select().from(contasExternas).where(eq(contasExternas.id, conta.id)).get();
    if (
      current?.cartaoId !== cartaoId ||
      current.dataInicial?.getTime() !== dataInicial.getTime()
    ) {
      return NO_COUNTS; // A associação mudou durante a busca: a próxima usa a nova.
    }
    return applyTransactions(tx, { conta, card, dataInicial, from, now }, transactions);
  });
}

type SyncContext = { conta: BankCardAccount; card: Card; dataInicial: Date; from: Date; now: Date };

function applyTransactions(
  tx: DbExecutor,
  context: SyncContext,
  transactions: BankTransaction[],
): SyncCounts {
  const { conta, card, dataInicial, now } = context;
  const counts = { ...NO_COUNTS };
  const syncId = randomUUID();

  const forceReview = new Set<string>();
  const entries: BankEntry[] = [];
  for (const transaction of transactions) {
    const kind = classifyTransaction(transaction);
    if (kind === 'DESCARTAR' || kind === 'ADIAR') {
      if (kind === 'ADIAR') counts.ignoradas += 1;
      continue;
    }
    const entry = toBankEntry({ ...transaction, valor: transaction.valor as number });
    if (isBefore(entry.data, dataInicial)) continue; // FR-025
    if (kind === 'REVISAR') forceReview.add(entry.chave);
    entries.push(entry);
  }

  const known = loadKnown(tx, conta, card.id, new Set(entries.map((entry) => entry.chave)));
  const match = matchKnownEntries(
    entries,
    known.map((row) => ({
      ...row,
      descricao: row.descricaoOriginal,
      acompanhado: row.contaExternaId === conta.id && row.decisao !== 'IGNORADO',
    })),
  );
  const knownById = new Map(known.map((row) => [row.id, row]));

  for (const { entry, knownId, mudou } of match.conhecidos) {
    const row = knownById.get(knownId);
    if (row) refreshKnownEntry(tx, context, row, entry, mudou);
  }

  const fresh = new Set(match.novos.map((entry) => entry.chave));
  const missing = new Set(match.ausentes);
  for (const { entry, knownId } of match.duvidas) {
    fresh.add(entry.chave);
    if (knownById.get(knownId)?.decisao === 'PENDENTE') {
      // Ninguém decidiu sobre o antigo ainda: o novo toma o lugar dele.
      tx.delete(lancamentosExternos).where(eq(lancamentosExternos.id, knownId)).run();
      missing.delete(knownId);
    } else {
      forceReview.add(entry.chave);
    }
  }

  const matchEstablishment = loadEstablishmentMatcher(tx);
  const toIncoming = (entry: BankEntry): IncomingEntry => ({
    chave: entry.chave,
    fonte: 'OPEN_FINANCE',
    cartaoId: card.id,
    descricao: entry.descricao,
    estabelecimentoId: matchEstablishment(entry.descricao).estabelecimentoId,
    valor: entry.valor,
    data: entry.data,
    dataCompra: entry.dataCompra,
    assinaturaId: null,
    parcelaNumero: entry.parcelaNumero,
    parcelasTotal: entry.parcelasTotal,
    faturaPeriodo: invoicePeriodFor(card, entry.data),
  });
  const statusByKey = new Map(entries.map((entry) => [entry.chave, entry.situacao]));
  const store = (list: IncomingEntry[], outcomes: Outcome[]) =>
    storeOutcomes(
      tx,
      list,
      outcomes,
      (entry) =>
        insertPurchaseFromEntry(tx, entry, card, null, matchEstablishment(entry.descricao)),
      (entry) => ({
        contaExternaId: conta.id,
        sincronizacaoId: syncId,
        situacaoBanco: statusByKey.get(entry.chave),
      }),
    );

  // Parcelas: uma por compra passa pelo conciliador; as demais vão junto.
  const { grupos, ambiguos } = groupInstallments(entries.filter((item) => item.parcelasTotal > 1));
  for (const entry of ambiguos) if (fresh.has(entry.chave)) forceReview.add(entry.chave);
  const followers: { entry: BankEntry; leaderKey: string }[] = [];
  const rowByKey = (chave: string) =>
    tx
      .select()
      .from(lancamentosExternos)
      .where(
        and(eq(lancamentosExternos.fonte, 'OPEN_FINANCE'), eq(lancamentosExternos.chave, chave)),
      )
      .get();
  for (const group of grupos) {
    const newOnes = group.filter(
      (entry) => fresh.has(entry.chave) && !forceReview.has(entry.chave),
    );
    if (newOnes.length === 0) continue;
    const alreadyHere = group.find((entry) => !fresh.has(entry.chave));
    const leaderKey =
      alreadyHere?.chave ?? findEarlierInstallment(known, newOnes[0])?.chave ?? newOnes[0].chave;
    for (const entry of newOnes) {
      if (entry.chave !== leaderKey) followers.push({ entry, leaderKey });
    }
  }

  const following = new Set(followers.map(({ entry }) => entry.chave));
  // Inclui os já conhecidos: sem eles, dois cafés iguais no mesmo dia pareceriam um só.
  const batch = entries.filter((entry) => !following.has(entry.chave)).map(toIncoming);
  const outcomes = decideEntries(tx, 'OPEN_FINANCE', batch).map((outcome): Outcome =>
    outcome.tipo !== 'JA_CONHECIDO' && forceReview.has(outcome.chave)
      ? { tipo: 'REVISAR', chave: outcome.chave }
      : outcome,
  );
  store(batch, outcomes);
  for (const { tipo } of outcomes) {
    if (tipo === 'CRIAR') counts.criadas += 1;
    else if (tipo === 'LIGAR') counts.reconhecidas += 1;
    else if (tipo === 'REVISAR') counts.emDuvida += 1;
  }

  const created = new Set(
    outcomes.filter(({ tipo }) => tipo === 'CRIAR').map(({ chave }) => chave),
  );
  for (const { entry, leaderKey } of followers) {
    const leader = rowByKey(leaderKey);
    const incoming = toIncoming(entry);
    if (leader?.decisao === 'IGNORADO' || leader?.decisao === 'EXCLUIDO') {
      // A compra que o usuário tirou do app não volta pela parcela do mês seguinte.
      insertEntry(tx, incoming, {
        contaExternaId: conta.id,
        sincronizacaoId: leader.sincronizacaoId,
        situacaoBanco: entry.situacao,
        decisao: leader.decisao,
        decididoEm: now,
      });
    } else if (leader?.compraId && canLink(tx, leader.compraId, entry.parcelaNumero)) {
      store(
        [incoming],
        [
          {
            tipo: 'LIGAR',
            chave: entry.chave,
            compraId: leader.compraId,
            numeroParcela: entry.parcelaNumero,
          },
        ],
      );
      if (!created.has(leaderKey)) counts.reconhecidas += 1;
    } else {
      store([incoming], [{ tipo: 'REVISAR', chave: entry.chave }]);
      counts.emDuvida += 1;
    }
  }

  markMissing(
    tx,
    context,
    known.filter((row) => missing.has(row.id)),
  );
  recordSync(tx, conta.id, now, SUCCESS, counts, syncId);
  return counts;
}

/**
 * O que já veio do banco para esta conta. Inclui o que ficou de uma conexão
 * desfeita, reconhecido pelo cartão, e o que chegou de novo com o mesmo id.
 */
function loadKnown(
  tx: DbExecutor,
  conta: BankCardAccount,
  cartaoId: string,
  incomingKeys: ReadonlySet<string>,
): ExternalEntry[] {
  return tx
    .select()
    .from(lancamentosExternos)
    .where(eq(lancamentosExternos.fonte, 'OPEN_FINANCE'))
    .all()
    .filter(
      (row) =>
        row.contaExternaId === conta.id ||
        (row.contaExternaId === null && row.cartaoId === cartaoId) ||
        incomingKeys.has(row.chave),
    );
}

/** Parcela anterior da mesma compra que já saiu do período relido. */
function findEarlierInstallment(
  known: ExternalEntry[],
  entry: BankEntry,
): ExternalEntry | undefined {
  const comparable = (row: ExternalEntry) => ({ ...row, descricao: row.descricaoOriginal });
  const earlier = known.filter((row) => continuesPlan(comparable(row), entry));
  // Mais de uma compra possível: o conciliador decide ou pergunta.
  const plans = new Set(earlier.map((row) => row.compraId ?? row.decisao));
  return plans.size === 1 ? earlier[0] : undefined;
}

function canLink(tx: DbExecutor, compraId: string, numero: number): boolean {
  if (hasInstallment(tx, compraId, numero)) return true;
  const compra = tx.select().from(compras).where(eq(compras.id, compraId)).get();
  return Boolean(compra && canStartMidway(compra.origem) && numero < compra.parcelaAtual);
}

function refreshKnownEntry(
  tx: DbExecutor,
  { conta, card }: SyncContext,
  row: ExternalEntry,
  entry: BankEntry,
  mudou: KnownChange[],
): void {
  let { mudancaPendente } = row;
  const compra = row.compraId
    ? tx.select().from(compras).where(eq(compras.id, row.compraId)).get()
    : undefined;
  if (compra && (mudou.includes('VALOR') || mudou.includes('DATA'))) {
    // Antes de atualizar o lançamento: a comparação usa o valor antigo dele.
    const automatic = row.decisao === 'CRIADO' && !wasTouched(tx, row, compra.id);
    mudancaPendente = relevantChange(tx, card, row, entry, mudou, automatic);
    if (automatic && mudancaPendente) {
      applyBankChange(tx, compra.id, entry.parcelasTotal, mudancaPendente);
      mudancaPendente = null;
    }
  }
  if (compra) showOriginalDate(tx, compra, row, entry);
  tx.update(lancamentosExternos)
    .set({
      chave: entry.chave,
      contaExternaId: conta.id,
      situacaoBanco: entry.situacao,
      valor: entry.valor,
      data: entry.data,
      dataCompra: entry.dataCompra,
      ausencias: 0,
      ausenteDesde: null,
      mudancaPendente,
    })
    .where(eq(lancamentosExternos.id, row.id))
    .run();
}

/** O banco varia em alguns dias a data de uma mesma cobrança. */
const BILLING_DATE_DRIFT_DAYS = 5;

/**
 * Corrige a Compra que entrou com a data da cobrança no lugar da original,
 * antes de o app separar as duas. A fatura não muda, e uma data que o usuário
 * tenha escolhido fica.
 */
function showOriginalDate(
  tx: DbExecutor,
  compra: typeof compras.$inferSelect,
  row: ExternalEntry,
  entry: BankEntry,
): void {
  if (compra.origem !== 'OPEN_FINANCE' || compra.dataAncora) return;
  if ((row.numeroParcela ?? row.parcelaNumero) !== compra.parcelaAtual) return;
  const drift = Math.abs(differenceInCalendarDays(compra.dataCompra, row.data));
  if (drift > BILLING_DATE_DRIFT_DAYS) return;
  const dates = purchaseDates({ ...entry, data: compra.dataCompra });
  if (!dates.dataAncora) return;
  tx.update(compras).set(dates).where(eq(compras.id, compra.id)).run();
}

type BankChange = { valor?: number; data?: number };

/**
 * Só o que muda alguma coisa no app: valor diferente do que está lá, ou data
 * que a leva para outra fatura (ou qualquer data, se o app puder trocar
 * sozinho). A data de uma parcela é a da cobrança e não conta.
 */
function relevantChange(
  tx: DbExecutor,
  card: Card,
  row: ExternalEntry,
  entry: BankEntry,
  mudou: KnownChange[],
  automatic: boolean,
): BankChange | null {
  const parcela = tx
    .select({ valor: parcelas.valor, ano: faturas.referenciaAno, mes: faturas.referenciaMes })
    .from(parcelas)
    .innerJoin(faturas, eq(parcelas.faturaId, faturas.id))
    .where(
      and(
        eq(parcelas.compraId, row.compraId ?? ''),
        eq(parcelas.numero, row.numeroParcela ?? row.parcelaNumero),
      ),
    )
    .get();
  if (!parcela) return null;

  const change: BankChange = {};
  const tolerance = entry.parcelasTotal > 1 ? entry.parcelasTotal : 0;
  if (Math.abs(parcela.valor - entry.valor) > tolerance && mudou.includes('VALOR')) {
    change.valor = entry.valor;
  }
  if (entry.parcelasTotal === 1 && mudou.includes('DATA')) {
    const next = invoicePeriodFor(card, entry.data);
    const movesInvoice = next?.year !== parcela.ano || next?.month !== parcela.mes;
    if (movesInvoice || automatic) change.data = entry.data.getTime();
  }
  return change.valor === undefined && change.data === undefined ? null : change;
}

/** Mesma regra de "alterada" do desfazer: na dúvida, pergunta. */
function wasTouched(tx: DbExecutor, row: ExternalEntry, compraId: string): boolean {
  if (!row.sincronizacaoId) return true;
  const { plan } = buildUndoPreview(tx, { sincronizacaoId: row.sincronizacaoId }, [compraId]);
  return !plan.remover.includes(compraId);
}

function applyBankChange(
  tx: DbExecutor,
  compraId: string,
  parcelasTotal: number,
  { valor, data }: BankChange,
): void {
  const compra = tx.select().from(compras).where(eq(compras.id, compraId)).get();
  if (!compra) throw new StaleReviewError('Esta compra não existe mais');
  const total = valor === undefined ? compra.valorTotalOriginal : valor * parcelasTotal;
  tx.update(compras)
    .set({
      valorTotalOriginal: total,
      dataCompra: data === undefined ? compra.dataCompra : new Date(data),
      // A parte do usuário não pode passar do novo total (FR-048).
      valorResponsabilidade:
        compra.valorResponsabilidade === null
          ? null
          : Math.min(compra.valorResponsabilidade, total),
    })
    .where(eq(compras.id, compraId))
    .run();
  rebuildInstallmentsIn(tx, compraId);
}

/** FR-024: conta a ausência, sem apagar compra nenhuma. */
function markMissing(
  tx: DbExecutor,
  { conta, from, now }: SyncContext,
  rows: ExternalEntry[],
): void {
  // O primeiro dia pode vir cortado pelo fuso.
  const firstSafeDay = addDays(from, 1);
  for (const row of rows) {
    if (row.contaExternaId !== conta.id || isBefore(row.data, firstSafeDay)) continue;
    if (row.decisao === 'IGNORADO' || row.decisao === 'EXCLUIDO') continue;
    const ausencias = row.ausencias + 1;
    const ausenteDesde = row.ausenteDesde ?? now;
    const target = eq(lancamentosExternos.id, row.id);
    if (row.decisao === 'PENDENTE' && shouldWarnMissing(ausencias, ausenteDesde, now)) {
      // Nunca virou compra: não há o que perguntar.
      tx.delete(lancamentosExternos).where(target).run();
    } else {
      tx.update(lancamentosExternos).set({ ausencias, ausenteDesde }).where(target).run();
    }
  }
}

/**
 * Guarda as que trouxeram algo, a última com sucesso e, enquanto durar, o
 * erro atual: um sucesso apaga o erro anterior.
 */
function recordSync(
  tx: DbExecutor,
  contaExternaId: string,
  iniciadaEm: Date,
  resultado: string,
  counts: SyncCounts = NO_COUNTS,
  id: string = randomUUID(),
): void {
  const { criadas, reconhecidas, emDuvida, ignoradas } = counts;
  tx.insert(sincronizacoes)
    .values({
      id,
      contaExternaId,
      iniciadaEm,
      finalizadaEm: new Date(),
      resultado,
      criadas,
      reconhecidas,
      emDuvida,
      ignoradas,
    })
    .run();
  const isError = (record: SyncRecord) =>
    record.resultado !== SUCCESS && record.resultado !== UNDONE;
  const old = tx
    .select()
    .from(sincronizacoes)
    .where(and(eq(sincronizacoes.contaExternaId, contaExternaId), ne(sincronizacoes.id, id)))
    .all()
    .filter(
      (record) =>
        record.criadas + record.reconhecidas + record.emDuvida === 0 &&
        (isError(record) || resultado === SUCCESS),
    );
  for (const record of old) {
    tx.delete(sincronizacoes).where(eq(sincronizacoes.id, record.id)).run();
  }
}

// ---------------------------------------------------------------------------
// Histórico e desfazer
// ---------------------------------------------------------------------------

export type SyncBatch = {
  id: string;
  instituicao: string;
  cartaoNome: string;
  finalizadaEm: Date;
  novas: number;
  reconhecidas: number;
  emDuvida: number;
  desfeita: boolean;
};

export async function listSyncBatches(): Promise<SyncBatch[]> {
  return db
    .select({
      record: sincronizacoes,
      instituicao: conexoesExternas.instituicao,
      cartaoNome: cartoes.nome,
    })
    .from(sincronizacoes)
    .innerJoin(contasExternas, eq(sincronizacoes.contaExternaId, contasExternas.id))
    .innerJoin(conexoesExternas, eq(contasExternas.conexaoId, conexoesExternas.id))
    .innerJoin(cartoes, eq(contasExternas.cartaoId, cartoes.id))
    .where(
      or(
        gt(sincronizacoes.criadas, 0),
        gt(sincronizacoes.reconhecidas, 0),
        gt(sincronizacoes.emDuvida, 0),
      ),
    )
    .orderBy(desc(sincronizacoes.finalizadaEm))
    .all()
    .map(({ record, instituicao, cartaoNome }) => ({
      id: record.id,
      instituicao,
      cartaoNome,
      finalizadaEm: record.finalizadaEm,
      novas: record.criadas,
      reconhecidas: record.reconhecidas,
      emDuvida: record.emDuvida,
      desfeita: record.resultado === UNDONE,
    }));
}

/**
 * FR-043: remove o que a sincronização criou e marca os lançamentos como
 * ignorados. Apagá-los, como na importação, faria tudo voltar em 12 horas.
 */
export async function undoSync(sincronizacaoId: string, mode: UndoMode): Promise<void> {
  await runExclusive(async () => {
    db.transaction((tx) => {
      const { plan } = buildUndoPreview(tx, { sincronizacaoId });
      const changed = plan.comAlteracoes.map((item) => item.compraId);
      const removed = mode === 'REMOVER_TUDO' ? [...plan.remover, ...changed] : plan.remover;

      const own = and(
        eq(lancamentosExternos.sincronizacaoId, sincronizacaoId),
        inArray(lancamentosExternos.decisao, ['LIGADO', 'CRIADO', 'PENDENTE']),
      );
      const linked = new Set(
        tx
          .select()
          .from(lancamentosExternos)
          .where(own)
          .all()
          .flatMap(({ compraId }) => (compraId && !removed.includes(compraId) ? [compraId] : [])),
      );
      const ignored = {
        decisao: 'IGNORADO',
        compraId: null,
        numeroParcela: null,
        mudancaPendente: null,
        ausencias: 0,
        ausenteDesde: null,
        decididoEm: new Date(),
      } as const;
      tx.update(lancamentosExternos).set(ignored).where(own).run();

      for (const compraId of removed) {
        const ofPurchase = eq(lancamentosExternos.compraId, compraId);
        // Parcelas de outras sincronizações acompanham esta: voltam juntas.
        tx.update(lancamentosExternos)
          .set({ ...ignored, sincronizacaoId })
          .where(and(ofPurchase, eq(lancamentosExternos.fonte, 'OPEN_FINANCE')))
          .run();
        tx.delete(lancamentosExternos).where(ofPurchase).run();
        deletePurchaseRows(tx, compraId);
      }
      for (const compraId of linked) dropInstallmentsAddedByUndone(tx, compraId);
      tx.update(sincronizacoes)
        .set({ resultado: UNDONE })
        .where(eq(sincronizacoes.id, sincronizacaoId))
        .run();
    });
  });
}

/** Esquece o "ignorar" de uma sincronização desfeita e busca de novo. */
export async function bringBack(sincronizacaoId: string): Promise<SyncSummary | null> {
  await runExclusive(async () => {
    db.transaction((tx) => {
      tx.delete(lancamentosExternos)
        .where(
          and(
            eq(lancamentosExternos.sincronizacaoId, sincronizacaoId),
            eq(lancamentosExternos.decisao, 'IGNORADO'),
          ),
        )
        .run();
      tx.delete(sincronizacoes).where(eq(sincronizacoes.id, sincronizacaoId)).run();
    });
  });
  return syncAll({ forcar: true });
}

// ---------------------------------------------------------------------------
// Mudanças e ausências a revisar
// ---------------------------------------------------------------------------

export type BankQuestion = {
  entryId: string;
  compraId: string;
  descricao: string;
  cartaoNome: string;
  dataCompra: Date;
  valor: number;
} & (
  | { tipo: 'MUDOU'; novoValor: number | null; novaData: Date | null }
  | { tipo: 'SUMIU'; dias: number }
);

export async function listBankQuestions(today: Date = new Date()): Promise<BankQuestion[]> {
  const rows = db
    .select({ entry: lancamentosExternos, compra: compras, cartaoNome: cartoes.nome })
    .from(lancamentosExternos)
    .innerJoin(compras, eq(lancamentosExternos.compraId, compras.id))
    .innerJoin(cartoes, eq(compras.cartaoId, cartoes.id))
    .where(
      and(
        eq(lancamentosExternos.fonte, 'OPEN_FINANCE'),
        or(isNotNull(lancamentosExternos.mudancaPendente), gt(lancamentosExternos.ausencias, 0)),
      ),
    )
    .all();

  const asked = new Set<string>();
  return rows.flatMap(({ entry, compra, cartaoNome }): BankQuestion[] => {
    if (asked.has(compra.id)) return [];
    const base = {
      entryId: entry.id,
      compraId: compra.id,
      descricao: compra.descricao,
      cartaoNome,
      dataCompra: compra.dataCompra,
      valor: compra.valorTotalOriginal,
    };
    if (entry.mudancaPendente) {
      asked.add(compra.id);
      const { valor, data } = entry.mudancaPendente;
      return [
        {
          ...base,
          tipo: 'MUDOU',
          novoValor: valor === undefined ? null : valor * entry.parcelasTotal,
          novaData: data === undefined ? null : new Date(data),
        },
      ];
    }
    if (
      !entry.ausenteDesde ||
      !shouldWarnMissing(entry.ausencias, entry.ausenteDesde, today) ||
      isStillInBank(compra.id)
    ) {
      return [];
    }
    asked.add(compra.id);
    return [{ ...base, tipo: 'SUMIU', dias: differenceInCalendarDays(today, entry.ausenteDesde) }];
  });
}

/** Compra parcelada: uma parcela que sumiu não quer dizer que a compra acabou. */
function isStillInBank(compraId: string): boolean {
  return Boolean(
    db
      .select({ id: lancamentosExternos.id })
      .from(lancamentosExternos)
      .where(
        and(
          eq(lancamentosExternos.fonte, 'OPEN_FINANCE'),
          eq(lancamentosExternos.compraId, compraId),
          eq(lancamentosExternos.ausencias, 0),
        ),
      )
      .get(),
  );
}

export async function answerBankChange(entryId: string, usarDoBanco: boolean): Promise<void> {
  db.transaction((tx) => {
    const target = eq(lancamentosExternos.id, entryId);
    const entry = tx.select().from(lancamentosExternos).where(target).get();
    if (!entry?.mudancaPendente || !entry.compraId) {
      throw new StaleReviewError('Esta mudança já foi resolvida');
    }
    if (usarDoBanco) {
      applyBankChange(tx, entry.compraId, entry.parcelasTotal, entry.mudancaPendente);
    }
    tx.update(lancamentosExternos).set({ mudancaPendente: null }).where(target).run();
  });
}

/** "Manter": a compra fica, e o app deixa de esperar por ela no banco. */
export async function keepMissingPurchase(compraId: string): Promise<void> {
  db.update(lancamentosExternos)
    .set({ contaExternaId: null, ausencias: 0, ausenteDesde: null })
    .where(
      and(
        eq(lancamentosExternos.fonte, 'OPEN_FINANCE'),
        eq(lancamentosExternos.compraId, compraId),
      ),
    )
    .run();
}
