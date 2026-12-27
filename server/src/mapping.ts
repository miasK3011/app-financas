import { bankFromTransferNumber } from './bankNames.ts';
import type {
  BankAccount,
  BankTransaction,
  Connection,
  ConnectionStatus,
  TransactionPage,
} from './contract.ts';
import {
  nextCursor,
  type PluggyAccount,
  type PluggyItem,
  type PluggyPage,
  type PluggyTransaction,
} from './pluggy.ts';

// Cada função monta o objeto campo a campo (FR-041): o que a Pluggy mandar a
// mais, como CPF ou dados de quem recebeu, não tem como passar.

const CONSENT_ENDED = new Set([
  'USER_AUTHORIZATION_EXPIRED',
  'USER_AUTHORIZATION_REVOKED',
  'USER_AUTHORIZATION_NOT_GRANTED',
]);

export function connectionStatus({ status, executionStatus = '' }: PluggyItem): ConnectionStatus {
  if (CONSENT_ENDED.has(executionStatus)) return 'AUTORIZACAO_VENCIDA';
  switch (status) {
    case 'UPDATED':
      return 'OK';
    case 'UPDATING':
      return 'ATUALIZANDO';
    case 'LOGIN_ERROR':
    case 'WAITING_USER_INPUT':
    case 'WAITING_USER_ACTION':
      return 'ACAO_NECESSARIA';
    default:
      return executionStatus === 'USER_AUTHORIZATION_PENDING' ? 'ACAO_NECESSARIA' : 'ERRO_NO_BANCO';
  }
}

function toAccount(account: PluggyAccount): BankAccount {
  const isCard = account.type === 'CREDIT';
  return {
    id: account.id,
    tipo: isCard ? 'CARTAO' : 'CONTA',
    nome: account.marketingName || account.name || (isCard ? 'Cartão' : 'Conta'),
    final: isCard ? (/\d{4}$/.exec(account.number ?? '')?.[0] ?? null) : null,
  };
}

/** O conector "MeuPluggy" é um intermediário: o banco de verdade está na conta corrente. */
function institutionName(item: PluggyItem, accounts: PluggyAccount[]): string {
  const connector = item.connector?.name || 'Banco';
  if (!/^meu\s*pluggy$/i.test(connector)) return connector;
  const banks = accounts.map((account) => bankFromTransferNumber(account.bankData?.transferNumber));
  return banks.find(Boolean) ?? connector;
}

export function toConnection(item: PluggyItem, accounts: PluggyAccount[]): Connection {
  return {
    itemId: item.id,
    instituicao: institutionName(item, accounts),
    situacao: connectionStatus(item),
    autorizacaoVenceEm: item.consentExpiresAt ?? null,
    contas: accounts.map(toAccount),
  };
}

function toCents(transaction: PluggyTransaction): number | null {
  const isBRL = (transaction.currencyCode ?? 'BRL') === 'BRL';
  const reais = isBRL ? transaction.amount : transaction.amountInAccountCurrency;
  return typeof reais === 'number' && Number.isFinite(reais) ? Math.round(reais * 100) : null;
}

export function toTransaction(transaction: PluggyTransaction): BankTransaction {
  const { operationType, creditCardMetadata: card } = transaction;
  const numero = card?.installmentNumber;
  const total = card?.totalInstallments;
  return {
    id: transaction.id,
    data: transaction.date,
    dataCompra: card?.purchaseDate ?? null,
    descricao: (transaction.descriptionRaw || transaction.description || '').trim(),
    valor: toCents(transaction),
    situacao: transaction.status === 'PENDING' ? 'PENDENTE' : 'CONFIRMADO',
    tipo:
      operationType === 'PAGAMENTO_FATURA' || operationType === 'ESTORNO' ? operationType : 'OUTRO',
    parcela: numero && total && total > 1 && numero <= total ? { numero, total } : null,
  };
}

export function toTransactionPage(page: PluggyPage): TransactionPage {
  return { itens: page.results.map(toTransaction), proximo: nextCursor(page.next) };
}
