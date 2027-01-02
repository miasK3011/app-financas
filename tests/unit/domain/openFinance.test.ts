import { bankDay, classifyTransaction, toBankEntry } from '@/domain/openFinance/bankEntry';
import { describeSyncError } from '@/domain/openFinance/errorMessages';
import { continuesPlan, groupInstallments } from '@/domain/openFinance/groupInstallments';
import { type KnownEntry, matchKnownEntries } from '@/domain/openFinance/matchKnownEntries';
import {
  defaultStartDate,
  fetchFrom,
  isSyncDue,
  shouldWarnMissing,
} from '@/domain/openFinance/syncRules';
import type { BankEntry, BankTransaction } from '@/domain/openFinance/types';

const day = (month: number, date: number, year = 2026) => new Date(year, month - 1, date);

const transaction = (extra: Partial<BankTransaction> = {}): BankTransaction & { valor: number } =>
  ({
    id: 'tx',
    data: '2026-09-10T15:00:00.000Z',
    dataCompra: null,
    descricao: 'LOJA AZUL',
    valor: 5000,
    situacao: 'CONFIRMADO',
    tipo: 'OUTRO',
    parcela: null,
    ...extra,
  }) as BankTransaction & { valor: number };

const entry = (extra: Partial<BankEntry> = {}): BankEntry => ({
  chave: 'a',
  descricao: 'LOJA AZUL',
  valor: 5000,
  data: day(9, 10),
  dataCompra: null,
  parcelaNumero: 1,
  parcelasTotal: 1,
  situacao: 'CONFIRMADO',
  ...extra,
});
const known = (extra: Partial<KnownEntry> = {}): KnownEntry => ({
  ...entry(),
  id: 'k1',
  acompanhado: true,
  ...extra,
});

describe('bankDay', () => {
  it.each([
    ['2026-09-10T00:00:00.000Z', day(9, 10)],
    ['2026-09-10', day(9, 10)],
    ['2026-09-10T03:00:00.000Z', day(9, 10)],
    // 22h30 do dia 10 no Brasil.
    ['2026-09-11T01:30:00.000Z', day(9, 10)],
    ['2027-01-01T02:59:59.000Z', day(12, 31)],
    ['2026-09-10T22:30:00-03:00', day(9, 10)],
  ])('%s', (iso, expected) => expect(bankDay(iso)).toEqual(expected));

  it('recusa formato desconhecido', () => expect(() => bankDay('10/09/2026')).toThrow());
});

describe('classifyTransaction', () => {
  it.each([
    [{ tipo: 'PAGAMENTO_FATURA', valor: -90000 }, 'DESCARTAR'],
    [{ descricao: 'Pagamento recebido', valor: -90000 }, 'DESCARTAR'],
    [{ descricao: 'Pagamento recebido', valor: 100 }, 'LANCAR'],
    [{ valor: null }, 'ADIAR'],
    [{ valor: 0 }, 'DESCARTAR'],
    [{ tipo: 'ESTORNO', valor: -100 }, 'LANCAR'],
    [{ tipo: 'ESTORNO', valor: 100 }, 'REVISAR'],
    [{ valor: -100 }, 'LANCAR'],
  ] as [Partial<BankTransaction>, string][])('%j → %s', (extra, kind) =>
    expect(classifyTransaction({ ...transaction(), ...extra })).toBe(kind),
  );
});

describe('toBankEntry', () => {
  it.each([
    ['LOJA AZUL 3/10', 'LOJA AZUL'],
    ['LOJA AZUL - Parcela 3/10', 'LOJA AZUL'],
    ['LOJA AZUL 03/10', 'LOJA AZUL'],
    ['LOJA 24/7', 'LOJA 24/7'],
    ['3/10', '3/10'],
  ])('tira só a própria parcela do nome: %s', (descricao, expected) =>
    expect(
      toBankEntry(transaction({ descricao, parcela: { numero: 3, total: 10 } }) as never).descricao,
    ).toBe(expected),
  );
});

describe('matchKnownEntries', () => {
  it('mesmo id: conhecido, com o que mudou', () => {
    const result = matchKnownEntries([entry({ valor: 5500, data: day(9, 11) })], [known()]);
    expect(result.conhecidos).toMatchObject([{ knownId: 'k1', mudou: ['VALOR', 'DATA'] }]);
    expect(result.ausentes).toEqual([]);
  });

  it('id trocado e conteúdo igual ao de um que sumiu: o mesmo', () => {
    const result = matchKnownEntries([entry({ chave: 'novo' })], [known()]);
    expect(result.conhecidos).toMatchObject([{ knownId: 'k1', mudou: ['ID'] }]);
  });

  it('conteúdo igual ao de um que continua lá: outro gasto', () => {
    const result = matchKnownEntries([entry(), entry({ chave: 'b' })], [known()]);
    expect(result.novos.map((item) => item.chave)).toEqual(['b']);
  });

  it('parecido com um que sumiu: dúvida; diferente demais: novo', () => {
    const similar = matchKnownEntries([entry({ chave: 'b', valor: 5500 })], [known()]);
    expect(similar.duvidas).toMatchObject([{ knownId: 'k1' }]);
    expect(similar.ausentes).toEqual(['k1']);
    const other = matchKnownEntries([entry({ chave: 'b', valor: 9000 })], [known()]);
    expect(other.novos).toHaveLength(1);
  });
});

describe('groupInstallments', () => {
  const part = (numero: number, extra: Partial<BankEntry> = {}) =>
    entry({
      chave: `p${numero}`,
      parcelaNumero: numero,
      parcelasTotal: 10,
      dataCompra: day(9, 10),
      ...extra,
    });

  it('junta pela compra, mesmo com centavos diferentes e fora de ordem', () => {
    const { grupos } = groupInstallments([part(2, { valor: 4999 }), part(1)]);
    expect(grupos.map((group) => group.map((item) => item.chave))).toEqual([['p1', 'p2']]);
  });

  it('junta mesmo quando o banco corta o nome das parcelas seguintes', () => {
    const first = part(1, { descricao: 'COMERCIO LUME DE ALIMEN' });
    const second = part(2, { descricao: 'COMERCIO LUME DE A', data: day(10, 14) });
    expect(groupInstallments([second, first]).grupos).toEqual([[first, second]]);
    expect(continuesPlan(first, second)).toBe(true);
    // Lojas diferentes no mesmo dia e valor continuam separadas.
    const other = part(2, { chave: 'x', descricao: 'COMERCIO HORIZONTE' });
    expect(groupInstallments([first, other]).grupos).toHaveLength(2);
  });

  it('separa compras de dias ou valores diferentes', () => {
    const { grupos } = groupInstallments([
      part(1),
      part(1, { chave: 'x', dataCompra: day(9, 12) }),
      part(1, { chave: 'y', valor: 7000 }),
    ]);
    expect(grupos).toHaveLength(3);
  });

  it('duas compras idênticas: dois grupos; sem a data da compra, ambíguas', () => {
    const twins = [part(1), part(1, { chave: 'q1' }), part(2), part(2, { chave: 'q2' })];
    expect(groupInstallments(twins).grupos.map((group) => group.length)).toEqual([2, 2]);
    const undated = twins.map((item) => ({ ...item, dataCompra: null }));
    expect(groupInstallments(undated)).toMatchObject({ grupos: [], ambiguos: { length: 4 } });
  });

  it('reconhece a continuação meses depois', () => {
    const first = part(1);
    expect(continuesPlan(first, part(8, { data: day(4, 14, 2027) }))).toBe(true);
    expect(continuesPlan(first, part(8, { data: day(9, 14) }))).toBe(false);
    expect(continuesPlan(part(8), first)).toBe(false);
  });
});

describe('regras de sincronização', () => {
  it('ausência: 3 sincronizações E 7 dias', () => {
    expect(shouldWarnMissing(3, day(9, 1), day(9, 8))).toBe(true);
    expect(shouldWarnMissing(2, day(9, 1), day(9, 30))).toBe(false);
    expect(shouldWarnMissing(9, day(9, 1), day(9, 7))).toBe(false);
  });

  it.each([
    // Compra no dia do fechamento já é da próxima: a fatura aberta começa nele.
    [true, day(12, 26), day(12, 10)],
    [false, day(12, 26), day(12, 11)],
    [true, day(1, 5, 2027), day(12, 10)],
    [true, day(12, 10), day(12, 10)],
    [false, day(12, 10), day(11, 11)],
  ])('data inicial é o começo da fatura aberta (%s)', (next, today, expected) =>
    expect(
      defaultStartDate({ diaFechamento: 10, compraNoFechamentoVaiParaProxima: next }, today),
    ).toEqual(expected),
  );

  it('relê no máximo 180 dias', () => {
    expect(fetchFrom(day(12, 10), day(12, 26))).toEqual(day(12, 10));
    expect(fetchFrom(day(1, 1), day(12, 26))).toEqual(day(6, 29));
  });

  it('12 horas entre sincronizações automáticas', () => {
    const now = new Date(2026, 8, 10, 20);
    expect(isSyncDue(null, now)).toBe(true);
    expect(isSyncDue(new Date(2026, 8, 10, 9), now)).toBe(false);
    expect(isSyncDue(new Date(2026, 8, 10, 8), now)).toBe(true);
  });

  it('código desconhecido ainda tem uma explicação', () => {
    expect(describeSyncError('QUALQUER').titulo).toBe('Não foi possível sincronizar');
  });
});
