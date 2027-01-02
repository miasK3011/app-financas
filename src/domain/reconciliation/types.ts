/** Feature 004 — `contracts/reconciliation.md`. */
export type EntrySource = 'CSV_IMPORT' | 'ASSINATURA' | 'OPEN_FINANCE';

export type InvoicePeriod = { year: number; month: number };

/** O que duas pontas de uma comparação têm em comum. */
export type Comparable = {
  cartaoId: string | null; // null = Pix
  descricao: string;
  estabelecimentoId: string | null;
  valor: number; // centavos DESTA parcela, com sinal
  parcelasTotal: number;
  faturaPeriodo: InvoicePeriod | null;
  assinaturaId: string | null;
};

/** Um lançamento recebido de fora (linha de CSV, cobrança de assinatura). */
export type IncomingEntry = Comparable & {
  chave: string;
  fonte: EntrySource;
  data: Date;
  /** Dia da compra original, quando a fonte informa. */
  dataCompra?: Date | null;
  parcelaNumero: number;
};

/** Uma Parcela já gravada, com os dados da sua Compra. */
export type Candidate = Comparable & {
  compraId: string;
  numeroParcela: number;
  dataCompra: Date;
  /** Cobrança que define a fatura, se não for a `dataCompra`. */
  dataAncora?: Date | null;
  /** Chaves da mesma fonte do lote atual já ligadas a esta parcela. */
  chavesLigadas: string[];
  criadoEm: Date;
};

export type MatchScore = 'EXATO' | 'FORTE' | 'FRACO';

export type Outcome =
  | { tipo: 'JA_CONHECIDO'; chave: string }
  | { tipo: 'LIGAR'; chave: string; compraId: string; numeroParcela: number }
  | { tipo: 'CRIAR'; chave: string }
  | { tipo: 'REVISAR'; chave: string };
