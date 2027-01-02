export type PurchaseOrigin = 'MANUAL' | 'CSV_IMPORT' | 'ASSINATURA' | 'OPEN_FINANCE';

/**
 * Origens em que a primeira parcela que o app conhece pode não ser a 1 (ex.:
 * a fatura mais antiga importada já traz "Parcela 4/10"). Nas demais, a data
 * é sempre a da compra original e todas as parcelas existem (issue #18).
 */
export function canStartMidway(origem: PurchaseOrigin): boolean {
  return origem === 'CSV_IMPORT' || origem === 'OPEN_FINANCE';
}

/** Parcela a que `anchorDate` se refere: é ela que cai na fatura dessa data. */
export function anchorInstallment(compra: {
  origem: PurchaseOrigin;
  parcelaAtual: number;
}): number {
  return canStartMidway(compra.origem) ? compra.parcelaAtual : 1;
}

/** Data que define a fatura da `anchorInstallment`; o resto do app usa `dataCompra`. */
export function anchorDate(compra: { dataCompra: Date; dataAncora?: Date | null }): Date {
  return compra.dataAncora ?? compra.dataCompra;
}

/**
 * Datas de uma Compra que nasce de um lançamento. Da 2ª parcela em diante o
 * banco data a COBRANÇA, que pode até ser futura: se ele informa também o dia
 * da compra, é esse que aparece, e a cobrança só define a fatura.
 */
export function purchaseDates(entry: {
  data: Date;
  dataCompra?: Date | null;
  parcelaNumero: number;
}): { dataCompra: Date; dataAncora: Date | null } {
  const { data, dataCompra, parcelaNumero } = entry;
  return parcelaNumero > 1 && dataCompra && dataCompra < data
    ? { dataCompra, dataAncora: data }
    : { dataCompra: data, dataAncora: null };
}
