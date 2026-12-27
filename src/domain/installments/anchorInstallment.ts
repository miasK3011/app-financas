export type PurchaseOrigin = 'MANUAL' | 'CSV_IMPORT' | 'ASSINATURA' | 'OPEN_FINANCE';

/**
 * Origens em que a primeira parcela que o app conhece pode não ser a 1 (ex.:
 * a fatura mais antiga importada já traz "Parcela 4/10"). Nas demais, a data
 * é sempre a da compra original e todas as parcelas existem (issue #18).
 */
export function canStartMidway(origem: PurchaseOrigin): boolean {
  return origem === 'CSV_IMPORT' || origem === 'OPEN_FINANCE';
}

/** Parcela a que `dataCompra` se refere: é ela que cai na fatura dessa data. */
export function anchorInstallment(compra: {
  origem: PurchaseOrigin;
  parcelaAtual: number;
}): number {
  return canStartMidway(compra.origem) ? compra.parcelaAtual : 1;
}
