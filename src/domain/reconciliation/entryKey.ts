import { format } from 'date-fns';

export type CsvKeyInput = {
  descricao: string;
  valor: number;
  data: Date;
  parcelaNumero: number;
  parcelasTotal: number;
};

/**
 * Chave estável de cada linha do CSV, na ordem recebida (research R3). A
 * posição entre linhas iguais preserva gastos repetidos de verdade: se
 * antes havia um café e agora há dois, só o segundo é novo.
 */
export function csvEntryKeys(cartaoId: string, rows: CsvKeyInput[]): string[] {
  const seen = new Map<string, number>();
  return rows.map((row) => {
    const base = [
      cartaoId,
      format(row.data, 'yyyy-MM-dd'),
      row.valor,
      `${row.parcelaNumero}/${row.parcelasTotal}`,
      row.descricao.trim().replace(/\s+/g, ' ').toLowerCase(),
    ].join('|');
    const position = (seen.get(base) ?? 0) + 1;
    seen.set(base, position);
    return `${base}|${position}`;
  });
}

/** Uma cobrança por assinatura por mês (`month` de 1 a 12). */
export function subscriptionEntryKey(assinaturaId: string, year: number, month: number): string {
  return `${assinaturaId}:${year}-${String(month).padStart(2, '0')}`;
}
