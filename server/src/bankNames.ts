/**
 * Nome do banco pelo código COMPE, que abre `bankData.transferNumber`
 * ("260/0001/…"). Só os mais usados: os outros caem no nome do conector.
 */
const BANK_BY_COMPE: Record<string, string> = {
  '001': 'Banco do Brasil',
  '033': 'Santander',
  '041': 'Banrisul',
  '070': 'BRB',
  '077': 'Inter',
  '102': 'XP',
  '104': 'Caixa',
  '208': 'BTG Pactual',
  '237': 'Bradesco',
  '260': 'Nubank',
  '290': 'PagBank',
  '323': 'Mercado Pago',
  '336': 'C6 Bank',
  '341': 'Itaú',
  '348': 'XP',
  '380': 'PicPay',
  '422': 'Safra',
  '748': 'Sicredi',
  '756': 'Sicoob',
};

/** Recebe o número completo e devolve só o nome: o número não sai do servidor. */
export function bankFromTransferNumber(transferNumber?: string | null): string | undefined {
  const compe = /^(\d{1,3})\//.exec(transferNumber ?? '')?.[1];
  return compe && BANK_BY_COMPE[compe.padStart(3, '0')];
}
