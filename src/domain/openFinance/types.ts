// Só tipos: o app e o servidor pessoal compartilham o contrato, não o código.
export type {
  BankTransaction,
  Connection,
  ConnectionStatus,
  ErrorCode,
  TransactionPage,
} from '../../../server/src/contract';

/** Um lançamento do banco já interpretado (`contracts/sync.md`). */
export type BankEntry = {
  /** Id na Pluggy; pode mudar para o mesmo lançamento (research R7). */
  chave: string;
  descricao: string;
  /** Centavos desta parcela, com sinal. */
  valor: number;
  /** Dia da compra; da 2ª parcela em diante, o da cobrança. */
  data: Date;
  /** Dia da compra original, igual em todas as parcelas. Nem todo banco informa. */
  dataCompra: Date | null;
  parcelaNumero: number;
  parcelasTotal: number;
  situacao: 'PENDENTE' | 'CONFIRMADO';
};
