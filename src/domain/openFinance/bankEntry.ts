import type { BankEntry, BankTransaction } from './types';

const BRAZIL_OFFSET_MS = 3 * 60 * 60 * 1000;

/**
 * Dia no Brasil (research R9). Meia-noite UTC é como o banco manda "só o
 * dia"; qualquer outro horário é um instante e precisa virar UTC-3, senão a
 * compra das 22h cairia no dia seguinte.
 */
export function bankDay(iso: string): Date {
  const [, year, month, day, time] = /^(\d{4})-(\d{2})-(\d{2})(?:T(.*))?$/.exec(iso) ?? [];
  if (!year) throw new Error('Data do banco em formato desconhecido');
  if (!time || /^00:00(:00(\.0+)?)?(Z|\+00:?00)?$/.test(time)) {
    return new Date(Number(year), Number(month) - 1, Number(day));
  }
  const local = new Date(new Date(iso).getTime() - BRAZIL_OFFSET_MS);
  return new Date(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
}

export type TransactionKind = 'LANCAR' | 'DESCARTAR' | 'REVISAR' | 'ADIAR';

/**
 * Pagamento de fatura não é compra. Sem valor em reais, espera o banco
 * converter. Outros créditos entram com o sinal que vieram (research R9).
 */
export function classifyTransaction(tx: BankTransaction): TransactionKind {
  if (tx.tipo === 'PAGAMENTO_FATURA') return 'DESCARTAR';
  if (tx.valor === null) return 'ADIAR';
  if (tx.valor === 0) return 'DESCARTAR';
  if (tx.valor < 0 && /^pagamento (recebido|de fatura)/i.test(tx.descricao)) return 'DESCARTAR';
  if (tx.tipo === 'ESTORNO' && tx.valor > 0) return 'REVISAR';
  return 'LANCAR';
}

/** "LOJA 3/10" e "LOJA - Parcela 3/10" → "LOJA": o número já vem em outro campo. */
function withoutInstallment(descricao: string, parcela: BankTransaction['parcela']): string {
  if (!parcela) return descricao;
  const suffix = new RegExp(
    `[\\s\\-–(]*(?:parc(?:ela)?\\.?\\s*)?0*${parcela.numero}\\s*(?:/|de)\\s*0*${parcela.total}\\)?\\s*$`,
    'i',
  );
  return descricao.replace(suffix, '').trim() || descricao;
}

export function toBankEntry(tx: BankTransaction & { valor: number }): BankEntry {
  return {
    chave: tx.id,
    descricao: withoutInstallment(tx.descricao, tx.parcela) || 'Compra do banco',
    valor: tx.valor,
    data: bankDay(tx.data),
    dataCompra: tx.dataCompra ? bankDay(tx.dataCompra) : null,
    parcelaNumero: tx.parcela?.numero ?? 1,
    parcelasTotal: tx.parcela?.total ?? 1,
    situacao: tx.situacao,
  };
}
