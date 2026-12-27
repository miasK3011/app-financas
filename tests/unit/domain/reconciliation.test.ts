import { csvEntryKeys, subscriptionEntryKey } from '@/domain/reconciliation/entryKey';
import {
  type ExistingPurchase,
  findExistingDuplicates,
} from '@/domain/reconciliation/findExistingDuplicates';
import {
  isNameCompatible,
  normalizeDescription,
} from '@/domain/reconciliation/normalizeDescription';
import { planUndo, type UndoPurchase } from '@/domain/reconciliation/planUndo';
import { reconcile } from '@/domain/reconciliation/reconcile';
import type { Candidate, IncomingEntry } from '@/domain/reconciliation/types';

const day = (month: number, date: number) => new Date(2026, month - 1, date);
const period = (month: number) => ({ year: 2026, month });
const NONE = new Set<string>();

function entry(overrides: Partial<IncomingEntry> = {}): IncomingEntry {
  return {
    chave: 'e1',
    fonte: 'CSV_IMPORT',
    cartaoId: 'card',
    descricao: 'PG *PADARIA DO ZE',
    estabelecimentoId: null,
    valor: 3990,
    data: day(9, 5),
    assinaturaId: null,
    parcelaNumero: 1,
    parcelasTotal: 1,
    faturaPeriodo: period(9),
    ...overrides,
  };
}

function candidate(overrides: Partial<Candidate> = {}): Candidate {
  return {
    compraId: 'c1',
    numeroParcela: 1,
    cartaoId: 'card',
    descricao: 'Padaria do Zé',
    estabelecimentoId: null,
    valor: 3990,
    dataCompra: day(9, 5),
    parcelasTotal: 1,
    faturaPeriodo: period(9),
    assinaturaId: null,
    chavesLigadas: [],
    criadoEm: day(9, 5),
    ...overrides,
  };
}

const link = (chave: string, compraId: string, numeroParcela = 1) => ({
  tipo: 'LIGAR',
  chave,
  compraId,
  numeroParcela,
});

describe('normalizeDescription / isNameCompatible', () => {
  it('strips gateway prefix, accents, case and punctuation', () => {
    expect(normalizeDescription('PG *Farmácia São-João')).toBe('farmacia sao joao');
  });

  it('keeps brands that look like a gateway prefix', () => {
    expect(normalizeDescription('UBER *TRIP')).toBe('uber trip');
  });

  it.each([
    ['Netflix', 'NETFLIX.COM', true],
    ['Netflix', 'NETFLIXCOM', true],
    ['Padaria do Zé Silva', 'MP *ZE SILVA ME', true],
    ['Mercado Livre', 'Mercado Extra', false],
    ['Loja', 'Loja Xyz', false],
    ['Padaria', 'padaria', true],
    ['Compra importada', 'Compra importada', false],
    ['Almoço', 'Uber', false],
    ['', '', false],
  ])('%s × %s → %s', (a, b, expected) => {
    expect(isNameCompatible(a, b)).toBe(expected);
    expect(isNameCompatible(b, a)).toBe(expected);
  });
});

describe('entry keys', () => {
  const row = {
    descricao: 'Café',
    valor: 800,
    data: day(9, 5),
    parcelaNumero: 1,
    parcelasTotal: 1,
  };

  it('numbers identical rows and is stable across files', () => {
    const first = csvEntryKeys('card', [row]);
    const second = csvEntryKeys('card', [row, { ...row, descricao: ' café ' }]);
    expect(second[0]).toBe(first[0]);
    expect(second[1]).not.toBe(second[0]);
  });

  it('separates cards, installments and signs', () => {
    const keys = [
      ...csvEntryKeys('card', [row, { ...row, valor: -800 }]),
      ...csvEntryKeys('card', [{ ...row, parcelaNumero: 2, parcelasTotal: 3 }]),
      ...csvEntryKeys('other', [row]),
    ];
    expect(new Set(keys).size).toBe(4);
  });

  it('identifies a subscription charge by month', () => {
    expect(subscriptionEntryKey('a1', 2026, 9)).toBe('a1:2026-09');
  });
});

describe('reconcile', () => {
  it('links a CSV row to the subscription charge of the day before', () => {
    const result = reconcile(
      [entry({ descricao: 'NETFLIX.COM', data: day(9, 6) })],
      [candidate({ descricao: 'Netflix', assinaturaId: 'a1' })],
      NONE,
    );
    expect(result).toEqual([link('e1', 'c1')]);
  });

  it('links a subscription charge to a row imported earlier', () => {
    const result = reconcile(
      [entry({ fonte: 'ASSINATURA', assinaturaId: 'a1', descricao: 'Netflix' })],
      [candidate({ descricao: 'NETFLIX.COM', dataCompra: day(9, 4) })],
      NONE,
    );
    expect(result).toEqual([link('e1', 'c1')]);
  });

  describe('installments', () => {
    // Importada como "4/10" em setembro: parcelas 4 a 10 já existem.
    const installments = [4, 5, 6, 7, 8, 9, 10].map((numero) =>
      candidate({
        descricao: 'Loja X Movelaria',
        valor: 10000,
        parcelasTotal: 10,
        numeroParcela: numero,
        dataCompra: day(9, 10),
        faturaPeriodo: { year: numero <= 7 ? 2026 : 2027, month: ((numero + 4) % 12) + 1 },
        chavesLigadas: numero === 4 ? ['old'] : [],
      }),
    );
    const next = entry({
      descricao: 'Loja X Movelaria',
      valor: 10000,
      parcelaNumero: 5,
      parcelasTotal: 10,
    });

    it('recognizes 5/10 when the row carries the charge date', () => {
      const row = { ...next, data: day(10, 10), faturaPeriodo: period(10) };
      expect(reconcile([row], installments, NONE)).toEqual([link('e1', 'c1', 5)]);
    });

    it('recognizes 5/10 when the row carries the purchase date', () => {
      const row = { ...next, data: day(9, 10), faturaPeriodo: period(9) };
      expect(reconcile([row], installments, NONE)).toEqual([link('e1', 'c1', 5)]);
    });

    it('tolerates rounding cents placed on another installment', () => {
      const result = reconcile(
        [entry({ valor: 3334, parcelaNumero: 2, parcelasTotal: 3 })],
        [candidate({ valor: 3333, numeroParcela: 2, parcelasTotal: 3 })],
        NONE,
      );
      expect(result).toEqual([link('e1', 'c1', 2)]);
    });

    it('never links an installment to a one-off purchase', () => {
      const result = reconcile([entry({ parcelasTotal: 2 })], [candidate()], NONE);
      expect(result[0].tipo).toBe('CRIAR');
    });
  });

  it('knows every row of a file imported twice, including ignored and deleted ones', () => {
    const result = reconcile(
      [entry(), entry({ chave: 'e2' })],
      [candidate({ chavesLigadas: ['e1'] })],
      new Set(['e1', 'e2']),
    );
    expect(result.map((item) => item.tipo)).toEqual(['JA_CONHECIDO', 'JA_CONHECIDO']);
  });

  it('links one of two identical rows and creates the other', () => {
    const coffee = { descricao: 'Café Central', valor: 800 };
    const result = reconcile(
      [entry({ ...coffee }), entry({ ...coffee, chave: 'e2' })],
      [candidate(coffee)],
      NONE,
    );
    expect(result).toEqual([link('e1', 'c1'), { tipo: 'CRIAR', chave: 'e2' }]);
  });

  it('pairs identical rows with identical purchases', () => {
    const coffee = { descricao: 'Café Central', valor: 800 };
    const result = reconcile(
      [entry({ ...coffee }), entry({ ...coffee, chave: 'e2' })],
      [
        candidate({ ...coffee, compraId: 'late', criadoEm: day(9, 7) }),
        candidate({ ...coffee, compraId: 'early', criadoEm: day(9, 5) }),
      ],
      NONE,
    );
    expect(result).toEqual([link('e1', 'early'), link('e2', 'late')]);
  });

  it('asks when only value and a nearby date agree', () => {
    const result = reconcile(
      [entry({ descricao: 'XPTO SERVICOS', data: day(9, 7) })],
      [candidate({ descricao: 'Almoço' })],
      NONE,
    );
    expect(result[0].tipo).toBe('REVISAR');
  });

  it('links on the same day even with unrelated names', () => {
    const result = reconcile(
      [entry({ descricao: 'XPTO SERVICOS' })],
      [candidate({ descricao: 'Almoço' })],
      NONE,
    );
    expect(result).toEqual([link('e1', 'c1')]);
  });

  it('asks when the establishments are known and different', () => {
    const result = reconcile(
      [entry({ estabelecimentoId: 'x' })],
      [candidate({ estabelecimentoId: 'y' })],
      NONE,
    );
    expect(result[0].tipo).toBe('REVISAR');
  });

  it('asks when two different purchases fit equally', () => {
    const result = reconcile(
      [entry({ descricao: 'XPTO SERVICOS' })],
      [candidate({ descricao: 'Almoço' }), candidate({ compraId: 'c2', descricao: 'Presente' })],
      NONE,
    );
    expect(result[0].tipo).toBe('REVISAR');
  });

  it('never links a refund to a charge', () => {
    const result = reconcile(
      [entry({ valor: -1550 }), entry({ chave: 'e2', valor: 1550 })],
      [candidate({ valor: 1550 })],
      NONE,
    );
    expect(result).toEqual([{ tipo: 'CRIAR', chave: 'e1' }, link('e2', 'c1')]);
  });

  it('asks instead of duplicating when the bank renames a row', () => {
    const result = reconcile(
      [entry({ descricao: 'PADARIA ZE LTDA' })],
      [candidate({ chavesLigadas: ['renamed'] })],
      NONE,
    );
    expect(result[0].tipo).toBe('REVISAR');
  });

  it('creates the same coffee bought again days later in the next file', () => {
    const coffee = { descricao: 'Café Central', valor: 800 };
    const result = reconcile(
      [entry({ ...coffee, data: day(9, 1) })],
      [candidate({ ...coffee, dataCompra: day(8, 30), chavesLigadas: ['august'] })],
      NONE,
    );
    expect(result[0].tipo).toBe('CRIAR');
  });

  it('creates the second coffee when only the first one was registered by hand', () => {
    const coffee = { descricao: 'Café Central', valor: 800 };
    const result = reconcile(
      [entry({ ...coffee, data: day(8, 30) }), entry({ ...coffee, chave: 'e2', data: day(9, 1) })],
      [candidate({ ...coffee, dataCompra: day(8, 30) })],
      NONE,
    );
    expect(result).toEqual([link('e1', 'c1'), { tipo: 'CRIAR', chave: 'e2' }]);
  });

  describe('subscriptions', () => {
    const netflix = candidate({ compraId: 'netflix', descricao: 'Netflix', assinaturaId: 'n' });
    const spotify = candidate({ compraId: 'spotify', descricao: 'Spotify', assinaturaId: 's' });

    it('asks when the price changed', () => {
      const result = reconcile([entry({ descricao: 'NETFLIX.COM', valor: 4490 })], [netflix], NONE);
      expect(result[0].tipo).toBe('REVISAR');
    });

    it('does not ask about an unrelated purchase of similar value', () => {
      const result = reconcile([entry({ descricao: 'XPTO', valor: 4200 })], [netflix], NONE);
      expect(result[0].tipo).toBe('CRIAR');
    });

    it('asks, instead of linking, on same day and value with an unrelated name', () => {
      const result = reconcile([entry({ descricao: 'SPOTIFY' })], [netflix], NONE);
      expect(result[0].tipo).toBe('REVISAR');
    });

    it('tells apart two subscriptions with the same price and day', () => {
      const result = reconcile(
        [entry({ descricao: 'SPOTIFY' }), entry({ chave: 'e2', descricao: 'NETFLIX.COM' })],
        [netflix, spotify],
        NONE,
      );
      expect(result).toEqual([link('e1', 'spotify'), link('e2', 'netflix')]);
    });

    it('still charges the second subscription after the first one', () => {
      const charge = entry({ fonte: 'ASSINATURA', assinaturaId: 's', descricao: 'Spotify' });
      expect(reconcile([charge], [netflix], NONE)[0].tipo).toBe('CRIAR');
    });
  });

  it('only compares within the same card or Pix', () => {
    const result = reconcile(
      [entry({ cartaoId: null, faturaPeriodo: null })],
      [candidate(), candidate({ compraId: 'pix', cartaoId: null, faturaPeriodo: null })],
      NONE,
    );
    expect(result).toEqual([link('e1', 'pix')]);
  });

  it('does not depend on the order of the rows', () => {
    const rows = [
      entry({ descricao: 'SPOTIFY' }),
      entry({ chave: 'e2', descricao: 'NETFLIX.COM', data: day(9, 6) }),
      entry({ chave: 'e3', descricao: 'XPTO', data: day(9, 7) }),
    ];
    const existing = [
      candidate({ descricao: 'Netflix' }),
      candidate({ compraId: 'c2', descricao: 'Almoço', dataCompra: day(9, 8) }),
    ];
    const byKey = (list: ReturnType<typeof reconcile>) =>
      [...list].sort((a, b) => a.chave.localeCompare(b.chave));
    expect(byKey(reconcile([...rows].reverse(), [...existing].reverse(), NONE))).toEqual(
      byKey(reconcile(rows, existing, NONE)),
    );
  });

  it('handles 200 rows against 5,000 installments quickly', () => {
    const existing = Array.from({ length: 5000 }, (_, index) =>
      candidate({
        compraId: `c${index}`,
        descricao: `Estabelecimento ${index}`,
        valor: 1000 + (index % 700),
        dataCompra: new Date(2026, 0, 1 + (index % 365)),
      }),
    );
    const rows = Array.from({ length: 200 }, (_, index) =>
      entry({ chave: `e${index}`, descricao: `Nova ${index}`, valor: 1000 + index }),
    );
    const start = performance.now();
    expect(reconcile(rows, existing, NONE)).toHaveLength(200);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

describe('findExistingDuplicates', () => {
  function purchase(overrides: Partial<ExistingPurchase> = {}): ExistingPurchase {
    return {
      compraId: 'a',
      origem: 'CSV_IMPORT',
      loteImportacaoId: 'l1',
      cartaoId: 'card',
      descricao: 'Netflix',
      estabelecimentoId: null,
      assinaturaId: null,
      dataCompra: day(9, 5),
      criadoEm: day(9, 5),
      parcelasTotal: 1,
      parcelas: [{ numero: 1, valor: 3990, faturaPeriodo: period(9) }],
      ...overrides,
    };
  }
  const pair = [{ compraAId: 'a', compraBId: 'b' }];

  it('finds a subscription charge repeated by the CSV (issue #12)', () => {
    const subscription = purchase({
      compraId: 'b',
      origem: 'ASSINATURA',
      loteImportacaoId: null,
      assinaturaId: 'n',
      dataCompra: day(9, 4),
    });
    expect(findExistingDuplicates([purchase(), subscription], [])).toEqual(pair);
    expect(findExistingDuplicates([purchase(), subscription], pair)).toEqual([]);
  });

  it('finds installments repeated by consecutive invoices', () => {
    const plan = (from: number) =>
      [4, 5, 6]
        .filter((numero) => numero >= from)
        .map((numero) => ({ numero, valor: 10000, faturaPeriodo: period(numero + 5) }));
    const september = purchase({ parcelasTotal: 6, parcelas: plan(4), dataCompra: day(9, 10) });
    const october = purchase({
      compraId: 'b',
      loteImportacaoId: 'l2',
      parcelasTotal: 6,
      parcelas: plan(5),
      dataCompra: day(10, 10),
    });
    expect(findExistingDuplicates([september, october], [])).toEqual(pair);
  });

  it('trusts repetitions typed by hand, in the same file, or on other days', () => {
    const manual = { origem: 'MANUAL' as const, loteImportacaoId: null };
    expect(
      findExistingDuplicates([purchase(manual), purchase({ ...manual, compraId: 'b' })], []),
    ).toEqual([]);
    expect(findExistingDuplicates([purchase(), purchase({ compraId: 'b' })], [])).toEqual([]);
    expect(
      findExistingDuplicates(
        [purchase(), purchase({ compraId: 'b', loteImportacaoId: 'l2', dataCompra: day(9, 6) })],
        [],
      ),
    ).toEqual([]);
  });
});

describe('planUndo', () => {
  const snapshot = { descricao: 'Loja', valorTotalOriginal: 1000, dataCompra: day(9, 5) };
  const imported: UndoPurchase = {
    compraId: 'c1',
    atual: snapshot,
    original: snapshot,
    temDadosDoUsuario: false,
    dividida: false,
    temReembolso: false,
    usadaEmOutraImportacao: false,
  };

  it('removes untouched purchases and only unlinks existing ones', () => {
    expect(planUndo({ compras: [imported], lancamentosLigados: ['l1'] })).toEqual({
      remover: ['c1'],
      soltar: ['l1'],
      comAlteracoes: [],
    });
  });

  it('lists every reason to ask before removing', () => {
    const plan = planUndo({
      compras: [
        { ...imported, atual: { ...snapshot, descricao: 'Presente' }, dividida: true },
        { ...imported, compraId: 'c2', temReembolso: true, usadaEmOutraImportacao: true },
      ],
      lancamentosLigados: [],
    });
    expect(plan.remover).toEqual([]);
    expect(plan.comAlteracoes).toEqual([
      { compraId: 'c1', motivos: ['EDITADA', 'DIVIDIDA'] },
      { compraId: 'c2', motivos: ['REEMBOLSO', 'USADA_EM_OUTRA_IMPORTACAO'] },
    ]);
  });

  it('can undo batches created before the feature', () => {
    expect(
      planUndo({ compras: [{ ...imported, original: null }], lancamentosLigados: [] }).remover,
    ).toEqual(['c1']);
  });
});
