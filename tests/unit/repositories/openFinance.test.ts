import { asc, eq } from 'drizzle-orm';

import { db } from '@/db/client';
import * as schema from '@/db/schema';
import type { BankTransaction, Connection } from '@/domain/openFinance/types';
import { archiveCard, createCard } from '@/repositories/cardsRepository';
import { importCsv } from '@/repositories/csvImportRepository';
import {
  listExistingDuplicates,
  listReviewItems,
  mergeDuplicates,
  previewUndo,
  resolveAsDifferent,
  resolveAsSame,
  undoImport,
} from '@/repositories/externalEntriesRepository';
import {
  addConnection,
  answerBankChange,
  bringBack,
  disconnect,
  keepMissingPurchase,
  listBankQuestions,
  listConnections,
  listSyncBatches,
  replaceConnection,
  saveAccountLinks,
  syncAll,
  undoSync,
} from '@/repositories/openFinanceRepository';
import {
  createCardPurchase,
  deletePurchase,
  updatePurchase,
} from '@/repositories/purchasesRepository';
import * as server from '@/services/personalServer';

jest.mock('@/db/client', () => ({
  db: jest.requireActual('../../helpers/memoryDb').createMemoryDb(),
}));
jest.mock('expo-crypto', () => ({
  randomUUID: () => jest.requireActual('node:crypto').randomUUID(),
}));
jest.mock('expo-document-picker', () => ({}));
jest.mock('expo-file-system', () => ({}));
jest.mock('expo-file-system/legacy', () => ({}));
jest.mock('@/repositories/logoStore', () => ({ deleteOwnedLogo: jest.fn() }));
let mockAccess: { url: string; token: string } | null;
jest.mock('@/repositories/serverCredentials', () => ({
  getServerAccess: async () => mockAccess,
  clearServerAccess: async () => {
    mockAccess = null;
  },
}));
jest.mock('@/services/personalServer', () => ({
  ...jest.requireActual('@/services/personalServer'),
  fetchConnection: jest.fn(),
  fetchTransactions: jest.fn(),
}));
const fetchConnection = jest.mocked(server.fetchConnection);
const fetchTransactions = jest.mocked(server.fetchTransactions);

const ITEM = '00000000-0000-4000-8000-000000000001';
const OTHER_ITEM = '00000000-0000-4000-8000-000000000002';
const connection = (extra: Partial<Connection> = {}): Connection => ({
  itemId: ITEM,
  instituicao: 'Banco Aurora',
  situacao: 'OK',
  autorizacaoVenceEm: null,
  contas: [
    { id: 'conta-1', tipo: 'CARTAO', nome: 'Platinum', final: '1234' },
    { id: 'corrente', tipo: 'CONTA', nome: 'Conta', final: null },
  ],
  ...extra,
});
const tx = (id: string, extra: Partial<BankTransaction> = {}): BankTransaction => ({
  id,
  data: '2026-09-15T15:00:00.000Z',
  dataCompra: null,
  descricao: 'LIVRARIA HORIZONTE',
  valor: 5000,
  situacao: 'CONFIRMADO',
  tipo: 'OUTRO',
  parcela: null,
  ...extra,
});
const part = (numero: number, data: string, extra: Partial<BankTransaction> = {}) =>
  tx(`p${numero}`, {
    data: `${data}T03:00:00.000Z`,
    dataCompra: '2026-09-12T18:00:00.000Z',
    descricao: `MOVEIS LUME ${numero}/4`,
    valor: 10_000,
    parcela: { numero, total: 4 },
    ...extra,
  });

const purchases = () =>
  db.select().from(schema.compras).orderBy(asc(schema.compras.criadoEm)).all();
const entries = () => db.select().from(schema.lancamentosExternos).all();
const installments = () =>
  db
    .select({
      numero: schema.parcelas.numero,
      valor: schema.parcelas.valor,
      mes: schema.faturas.referenciaMes,
    })
    .from(schema.parcelas)
    .innerJoin(schema.faturas, eq(schema.parcelas.faturaId, schema.faturas.id))
    .orderBy(asc(schema.parcelas.numero))
    .all();

let cardId: string;
/** Uma sincronização em que o banco devolve exatamente isto. */
async function sync(...items: BankTransaction[]) {
  fetchTransactions.mockResolvedValue(items);
  const summary = await syncAll({ forcar: true });
  if (!summary) throw new Error('não sincronizou');
  return summary;
}
const summaryOf = (criadas: number, reconhecidas = 0, emDuvida = 0) => ({
  criadas,
  reconhecidas,
  emDuvida,
  ignoradas: 0,
  erros: [],
});

async function linkCard(dataInicial = new Date(2026, 8, 10)) {
  const [{ contas }] = await listConnections();
  await saveAccountLinks([{ contaId: contas[0].id, cartaoId: cardId, dataInicial }]);
}

beforeEach(async () => {
  jest.useFakeTimers({ now: new Date(2026, 8, 20, 12), doNotFake: ['nextTick', 'setImmediate'] });
  for (const table of [
    schema.lancamentosExternos,
    schema.sincronizacoes,
    schema.contasExternas,
    schema.conexoesExternas,
    schema.duplicatasDescartadas,
    schema.parcelas,
    schema.compras,
    schema.lotesImportacao,
    schema.faturas,
    schema.cartoes,
  ]) {
    db.delete(table).run();
  }
  mockAccess = { url: 'https://exemplo.workers.dev', token: 'chave' };
  fetchConnection.mockReset().mockResolvedValue(connection());
  fetchTransactions.mockReset().mockResolvedValue([]);
  cardId = (
    await createCard({
      nome: 'Cartão',
      diaFechamento: 10,
      diaVencimento: 17,
      compraNoFechamentoVaiParaProxima: true,
    })
  ).id;
  await addConnection(ITEM);
  await linkCard();
});
afterEach(() => jest.useRealTimers());

const manual = (extra: Partial<Parameters<typeof createCardPurchase>[0]> = {}) =>
  createCardPurchase({
    descricao: 'Livraria Horizonte',
    valorTotalOriginal: 5000,
    dataCompra: new Date(2026, 8, 15),
    cartaoId: cardId,
    ...extra,
  });

describe('sincronizar', () => {
  it('cria o que falta, reconhece o que existe e não muda nada na segunda vez', async () => {
    await manual();
    const bank = [tx('a'), tx('b', { descricao: 'MERCADO SOL', valor: 7000 })];
    expect(await sync(...bank)).toEqual(summaryOf(1, 1));
    const before = { compras: purchases(), parcelas: installments() };
    expect(before.compras.map((compra) => compra.origem)).toEqual(['MANUAL', 'OPEN_FINANCE']);

    expect(await sync(...bank)).toEqual(summaryOf(0));
    expect({ compras: purchases(), parcelas: installments() }).toEqual(before);
  });

  it('mantém dois gastos iguais no mesmo dia, mesmo chegando separados', async () => {
    expect(await sync(tx('a'))).toEqual(summaryOf(1));
    expect(await sync(tx('a'), tx('b'))).toEqual(summaryOf(1));
    expect(purchases()).toHaveLength(2);
  });

  it('descarta pagamento de fatura e o que é anterior à data inicial', async () => {
    const summary = await sync(
      tx('pg', { tipo: 'PAGAMENTO_FATURA', valor: -90_000 }),
      tx('velha', { data: '2026-09-09T15:00:00.000Z' }),
      tx('usd', { valor: null }),
    );
    expect(summary).toEqual({ ...summaryOf(0), ignoradas: 1 });
    expect(purchases()).toEqual([]);
  });

  it('cobrança e crédito iguais se anulam', async () => {
    await sync(tx('a'), tx('b', { valor: -5000 }));
    expect(installments().reduce((sum, item) => sum + item.valor, 0)).toBe(0);
  });

  it('importar a fatura depois não repete a compra do banco', async () => {
    await sync(tx('a'));
    const csv = 'date,title,amount\n2026-09-15,Livraria Horizonte,50.00';
    expect(await importCsv(cardId, 'NUBANK', 'f.csv', csv)).toMatchObject({
      criadas: 0,
      reconhecidas: 1,
    });
  });

  it('id trocado pelo banco não cria outra compra', async () => {
    await sync(tx('a'));
    expect(await sync(tx('a2'))).toEqual(summaryOf(0));
    expect(entries().map((row) => row.chave)).toEqual(['a2']);
  });

  it('falha no meio não grava nada; erro vira aviso com o motivo', async () => {
    fetchTransactions.mockRejectedValue(new server.PersonalServerError('PLUGGY_FORA'));
    expect((await syncAll({ forcar: true }))?.erros).toEqual(['PLUGGY_FORA']);
    expect(entries()).toEqual([]);
    expect((await listConnections())[0].erro).toBe('PLUGGY_FORA');
    await sync(tx('a'));
    expect((await listConnections())[0].erro).toBeNull();
  });

  it('autorização vencida: não busca nem marca ausência', async () => {
    await sync(tx('a'));
    fetchTransactions.mockClear();
    fetchConnection.mockResolvedValue(connection({ situacao: 'AUTORIZACAO_VENCIDA', contas: [] }));
    expect((await syncAll({ forcar: true }))?.erros).toEqual(['AUTORIZACAO_VENCIDA']);
    expect(fetchTransactions).not.toHaveBeenCalled();
    expect(entries()[0].ausencias).toBe(0);
  });

  it('cartão arquivado não sincroniza', async () => {
    await archiveCard(cardId);
    fetchConnection.mockClear();
    expect(await syncAll({ forcar: false })).toBeNull();
    expect(fetchConnection).not.toHaveBeenCalled();
  });

  it('ao abrir, só depois de 12 horas; desligado, nunca', async () => {
    await sync(tx('a'));
    expect(await syncAll({ forcar: false })).toBeNull();
    jest.setSystemTime(new Date(2026, 8, 21, 1));
    expect(await syncAll({ forcar: false })).not.toBeNull();
    mockAccess = null;
    fetchConnection.mockClear();
    expect(await syncAll({ forcar: true })).toBeNull();
    expect(fetchConnection).not.toHaveBeenCalled();
  });
});

describe('parcelas', () => {
  it('vira uma compra só, e as próximas se ligam a ela', async () => {
    expect(await sync(part(1, '2026-09-12'))).toEqual(summaryOf(1));
    expect(installments().map((item) => item.mes)).toEqual([10, 11, 12, 1]);
    const bank = [part(1, '2026-09-12'), part(2, '2026-10-10')];
    expect(await sync(...bank)).toEqual(summaryOf(0, 1));
    expect(purchases()).toHaveLength(1);
    expect(purchases()[0]).toMatchObject({ descricao: 'MOVEIS LUME', valorTotalOriginal: 40_000 });
  });

  it('todas de uma vez também', async () => {
    const all = [1, 2, 3, 4].map((n) => part(n, `2026-${String(8 + n).padStart(2, '0')}-12`));
    expect(await sync(...all)).toEqual(summaryOf(1));
    expect(entries().map((row) => row.numeroParcela)).toEqual([1, 2, 3, 4]);
    expect(installments()).toHaveLength(4);
  });

  it('comprada antes da data inicial: começa na parcela recebida, na fatura certa', async () => {
    await sync(part(3, '2026-09-13', { dataCompra: '2026-07-12T18:00:00.000Z' }));
    expect(installments()).toMatchObject([
      { numero: 3, mes: 10 },
      { numero: 4, mes: 11 },
    ]);
    // Mostra o dia da compra; a cobrança só define a fatura.
    expect(purchases()[0]).toMatchObject({
      dataCompra: new Date(2026, 6, 12),
      dataAncora: new Date(2026, 8, 13),
    });
  });

  describe('cobrança futura de uma compra antiga', () => {
    const future = part(3, '2026-10-05', { dataCompra: '2026-07-12T18:00:00.000Z' });
    const bought = new Date(2026, 6, 12);

    it('aparece no dia da compra, e desfazer não a trata como editada', async () => {
      await sync(future);
      expect(purchases()[0].dataCompra).toEqual(bought);
      expect(installments()).toMatchObject([
        { numero: 3, mes: 10 },
        { numero: 4, mes: 11 },
      ]);
      const [batch] = await listSyncBatches();
      await undoSync(batch.id, 'MANTER_ALTERADAS');
      expect(purchases()).toEqual([]);
    });

    /** Como as versões anteriores gravavam: a cobrança no lugar da compra. */
    async function syncedByOldVersion(dataCompra = new Date(2026, 9, 5)) {
      await sync(future);
      db.update(schema.compras).set({ dataCompra, dataAncora: null }).run();
      db.update(schema.lancamentosExternos).set({ dataCompra: null }).run();
    }

    it('corrige a que já tinha entrado, sem mexer nas faturas', async () => {
      await syncedByOldVersion();
      const before = installments();
      expect(await sync(future)).toEqual(summaryOf(0));
      expect(purchases()).toMatchObject([
        { dataCompra: bought, dataAncora: new Date(2026, 9, 5), parcelaAtual: 3 },
      ]);
      expect(installments()).toEqual(before);
    });

    it('não troca a data que o usuário escolheu', async () => {
      const chosen = new Date(2026, 6, 20);
      await syncedByOldVersion(chosen);
      await sync(future);
      expect(purchases()[0].dataCompra).toEqual(chosen);
    });

    it('editar data ou valor mantém as parcelas nas faturas do banco', async () => {
      await sync(future);
      const months = installments().map((item) => item.mes);
      await updatePurchase(purchases()[0].id, {
        dataCompra: new Date(2026, 6, 10),
        valorTotalOriginal: 44_000,
      });
      expect(installments().map((item) => item.mes)).toEqual(months);
    });

    it('a parcela anterior que chega depois não perde o dia da compra', async () => {
      await sync(future);
      const second = part(2, '2026-09-12', { dataCompra: '2026-07-12T18:00:00.000Z' });
      await sync(second, future);
      expect(purchases()).toMatchObject([{ dataCompra: bought, parcelaAtual: 2 }]);
      expect(installments().map((item) => item.numero)).toEqual([2, 3, 4]);
    });
  });

  describe('banco que corta o nome da 2ª parcela em diante', () => {
    const total = { total: 2 };
    const first = part(1, '2026-09-12', {
      descricao: 'COMERCIO LUME DE ALIMEN',
      parcela: { numero: 1, ...total },
    });
    const second = part(2, '2026-11-05', {
      descricao: 'COMERCIO LUME DE A',
      parcela: { numero: 2, ...total },
    });

    it('as duas na mesma sincronização: uma compra só', async () => {
      expect(await sync(first, second)).toEqual(summaryOf(1));
      expect(installments().map((item) => item.numero)).toEqual([1, 2]);
    });

    it('a que já entrou em dobro aparece em "Possíveis duplicatas" e pode ser unida', async () => {
      await sync({ ...second, descricao: 'OUTRA LOJA' }, first);
      db.update(schema.compras)
        .set({ descricao: 'COMERCIO LUME DE A' })
        .where(eq(schema.compras.descricao, 'OUTRA LOJA'))
        .run();
      expect(installments()).toHaveLength(3);
      const [offer, ...others] = await listExistingDuplicates();
      expect(others).toEqual([]);
      await mergeDuplicates(offer.lados[0].compraId, offer.lados[1].compraId);
      expect(purchases().map((item) => item.descricao)).toEqual(['COMERCIO LUME DE ALIMEN']);
      expect(installments()).toHaveLength(2);
      expect(await sync(first, second)).toEqual(summaryOf(0));
      expect(purchases()).toHaveLength(1);
    });
  });

  it('reconhece a compra parcelada que o usuário digitou', async () => {
    await manual({
      descricao: 'Moveis Lume',
      valorTotalOriginal: 40_000,
      dataCompra: new Date(2026, 6, 12),
      parcelasTotal: 4,
    });
    const third = part(3, '2026-09-13', { dataCompra: '2026-07-12T18:00:00.000Z' });
    expect(await sync(third)).toEqual(summaryOf(0, 1));
    expect(installments()).toHaveLength(4);
  });

  it('compra excluída não volta pela parcela seguinte', async () => {
    await sync(part(1, '2026-09-12'));
    await deletePurchase(purchases()[0].id);
    expect(await sync(part(1, '2026-09-12'), part(2, '2026-10-10'))).toEqual(summaryOf(0));
    expect(purchases()).toEqual([]);
  });

  it('continua reconhecendo quando a primeira já saiu do período relido', async () => {
    await sync(part(1, '2026-09-12'));
    db.update(schema.contasExternas)
      .set({ dataInicial: new Date(2026, 9, 1) })
      .run();
    expect(await sync(part(2, '2026-10-10'))).toEqual(summaryOf(0, 1));
    expect(purchases()).toHaveLength(1);
  });
});

describe('o banco mudou ou deixou de mostrar', () => {
  it('atualiza sozinho a compra que ele criou e ninguém editou', async () => {
    await sync(tx('a', { situacao: 'PENDENTE' }));
    await sync(tx('a', { valor: 5500 }));
    expect(purchases()[0].valorTotalOriginal).toBe(5500);
    expect(await listBankQuestions()).toEqual([]);
  });

  it.each([
    [true, 5500],
    [false, 5000],
  ])('pergunta antes de mudar uma compra do usuário (usar o do banco: %s)', async (use, final) => {
    await manual();
    await sync(tx('a'));
    await sync(tx('a', { valor: 5500 }));
    expect(purchases()[0].valorTotalOriginal).toBe(5000);
    const [question] = await listBankQuestions();
    expect(question).toMatchObject({ tipo: 'MUDOU', valor: 5000, novoValor: 5500 });
    await answerBankChange(question.entryId, use);
    expect(purchases()[0].valorTotalOriginal).toBe(final);
    await sync(tx('a', { valor: 5500 }));
    expect(await listBankQuestions()).toEqual([]);
  });

  it('também pergunta se a compra do banco foi editada', async () => {
    await sync(tx('a'));
    await updatePurchase(purchases()[0].id, { comentario: 'presente' });
    await sync(tx('a', { valor: 5500 }));
    expect(purchases()[0].valorTotalOriginal).toBe(5000);
    expect(await listBankQuestions()).toHaveLength(1);
  });

  it('id e valor trocados juntos: dúvida que oferece o valor novo', async () => {
    await sync(tx('a'));
    expect(await sync(tx('b', { valor: 5500 }))).toEqual(summaryOf(0, 0, 1));
    const [item] = await listReviewItems();
    expect(item.opcoes).toMatchObject([{ valor: 5000, podeUsarValorDaFatura: true }]);
    await resolveAsSame(item.entry.id, item.opcoes[0].compraId, 1, { usarValorDaFatura: true });
    expect(purchases().map((compra) => compra.valorTotalOriginal)).toEqual([5500]);
    expect(entries().map((row) => row.chave)).toEqual(['b']);
  });

  it('sumiu: só pergunta após 3 sincronizações e 7 dias, e "manter" encerra', async () => {
    await sync(tx('a'));
    for (const date of [21, 22, 23]) {
      jest.setSystemTime(new Date(2026, 8, date, 12));
      await sync();
    }
    expect(await listBankQuestions()).toEqual([]);
    jest.setSystemTime(new Date(2026, 8, 28, 12));
    const [question] = await listBankQuestions();
    expect(question).toMatchObject({ tipo: 'SUMIU', dias: 7 });
    await keepMissingPurchase(question.compraId);
    await sync();
    expect(purchases()).toHaveLength(1);
    expect(entries()[0].ausencias).toBe(0);
    // Se o banco voltar a mostrar, continua sendo a mesma.
    expect(await sync(tx('z'))).toEqual(summaryOf(0));
  });
});

describe('dúvidas', () => {
  it('"são diferentes" cria a compra como vinda do banco', async () => {
    await manual({ descricao: 'Presente', dataCompra: new Date(2026, 8, 14) });
    expect(await sync(tx('a'))).toEqual(summaryOf(0, 0, 1));
    const [item] = await listReviewItems();
    await resolveAsDifferent(item.entry.id);
    expect(purchases().map((compra) => compra.origem)).toEqual(['MANUAL', 'OPEN_FINANCE']);
    expect(await sync(tx('a'))).toEqual(summaryOf(0));
  });
});

describe('desfazer', () => {
  it('remove o que criou, não volta na próxima, e "trazer de novo" traz', async () => {
    await manual();
    await sync(tx('a'), tx('b', { descricao: 'MERCADO SOL', valor: 7000 }));
    const [batch] = await listSyncBatches();
    expect(batch).toMatchObject({ novas: 1, reconhecidas: 1, desfeita: false });
    await undoSync(batch.id, 'MANTER_ALTERADAS');
    expect(purchases().map((compra) => compra.origem)).toEqual(['MANUAL']);

    const bank = [tx('a'), tx('b', { descricao: 'MERCADO SOL', valor: 7000 })];
    expect(await sync(...bank)).toEqual(summaryOf(0));
    expect((await listSyncBatches())[0].desfeita).toBe(true);

    expect(await bringBack(batch.id)).toEqual(summaryOf(1, 1));
    expect(purchases()).toHaveLength(2);
  });

  it('pergunta pela compra alterada e pode mantê-la', async () => {
    await sync(tx('a'));
    await updatePurchase(purchases()[0].id, { comentario: 'presente' });
    const [{ id }] = await listSyncBatches();
    expect((await previewUndo({ sincronizacaoId: id })).alteradas).toHaveLength(1);
    await undoSync(id, 'MANTER_ALTERADAS');
    expect(purchases()).toHaveLength(1);
    // Ao trazer de novo, reconhece a que ficou.
    expect(await bringBack(id)).toEqual(summaryOf(0, 1));
  });

  it('desfazer uma parcelada leva junto as parcelas de outras sincronizações', async () => {
    await sync(part(1, '2026-09-12'));
    const [{ id }] = await listSyncBatches();
    const bank = [part(1, '2026-09-12'), part(2, '2026-10-10')];
    await sync(...bank);
    await undoSync(id, 'REMOVER_TUDO');
    expect(await sync(...bank)).toEqual(summaryOf(0));
    expect(await bringBack(id)).toEqual(summaryOf(1));
    expect(installments()).toHaveLength(4);
  });

  it('desfazer uma importação avisa que a compra também está no banco', async () => {
    const csv = 'date,title,amount\n2026-09-15,Livraria Horizonte,50.00';
    const { loteId } = await importCsv(cardId, 'NUBANK', 'f.csv', csv);
    await sync(tx('a'));
    const { alteradas } = await previewUndo({ loteId: loteId as string });
    expect(alteradas[0].motivos).toEqual(['USADA_EM_OUTRA_IMPORTACAO']);
    await undoImport(loteId as string, 'MANTER_ALTERADAS');
    expect(purchases()).toHaveLength(1);
  });
});

describe('conexões', () => {
  it('banco conectado de novo mantém o cartão e reconhece as compras', async () => {
    await sync(tx('a'));
    const again = connection({
      itemId: OTHER_ITEM,
      contas: [{ id: 'conta-9', tipo: 'CARTAO', nome: 'Platinum', final: '1234' }],
    });
    fetchConnection.mockResolvedValue(again);
    const result = await addConnection(OTHER_ITEM);
    if (result.tipo !== 'MESMO_BANCO') throw new Error(result.tipo);
    await replaceConnection(result.conexaoId, result.nova);
    const [{ contas }] = await listConnections();
    expect(contas).toMatchObject([{ contaExternaId: 'conta-9', cartaoId: cardId }]);
    expect(await sync(tx('outro-id'))).toEqual(summaryOf(0));
  });

  describe('pelo Meu Pluggy, que dá o mesmo nome a todos', () => {
    const viaMeuPluggy = (itemId: string, id: string, nome: string, final: string) =>
      connection({
        itemId,
        instituicao: 'MeuPluggy',
        contas: [{ id, tipo: 'CARTAO', nome, final }],
      });
    beforeEach(async () => {
      await disconnect();
      mockAccess = { url: 'https://exemplo.workers.dev', token: 'chave' };
      fetchConnection.mockResolvedValue(viaMeuPluggy(ITEM, 'c1', 'Platinum', '1234'));
      await addConnection(ITEM);
    });

    it('outro banco entra direto, com nome próprio', async () => {
      fetchConnection.mockResolvedValue(viaMeuPluggy(OTHER_ITEM, 'c2', 'Gold', '5678'));
      expect((await addConnection(OTHER_ITEM)).tipo).toBe('ADICIONADA');
      const names = (await listConnections()).map(({ conexao }) => conexao.instituicao);
      expect(names.sort()).toEqual(['Gold, final 5678', 'Platinum, final 1234']);
    });

    it('o mesmo cartão com outro código ainda pergunta', async () => {
      fetchConnection.mockResolvedValue(viaMeuPluggy(OTHER_ITEM, 'c9', 'Platinum', '1234'));
      expect((await addConnection(OTHER_ITEM)).tipo).toBe('MESMO_BANCO');
    });

    it('sem cartões na resposta, mantém o nome que tinha', async () => {
      fetchConnection.mockResolvedValue(
        connection({ instituicao: 'MeuPluggy', situacao: 'AUTORIZACAO_VENCIDA', contas: [] }),
      );
      await addConnection(ITEM);
      expect((await listConnections())[0].conexao.instituicao).toBe('Platinum, final 1234');
    });
  });

  it('desconectar mantém compras e decisões; reconectar não repete nem ressuscita', async () => {
    await sync(tx('a'), tx('b', { descricao: 'MERCADO SOL', valor: 7000 }));
    await deletePurchase(purchases()[1].id);
    await disconnect();
    expect(mockAccess).toBeNull();
    expect(await listConnections()).toEqual([]);
    expect(purchases()).toHaveLength(1);

    mockAccess = { url: 'https://exemplo.workers.dev', token: 'chave' };
    await addConnection(ITEM);
    await linkCard();
    const bank = [tx('a9'), tx('b9', { descricao: 'MERCADO SOL', valor: 7000 })];
    expect(await sync(...bank)).toEqual(summaryOf(0));
    expect(purchases()).toHaveLength(1);
  });

  it('um cartão só recebe de uma conta, e a troca entre dois funciona', async () => {
    const second = await createCard({
      nome: 'Outro',
      diaFechamento: 5,
      diaVencimento: 12,
      compraNoFechamentoVaiParaProxima: true,
    });
    fetchConnection.mockResolvedValue(
      connection({
        contas: [
          { id: 'conta-1', tipo: 'CARTAO', nome: 'Platinum', final: '1234' },
          { id: 'conta-2', tipo: 'CARTAO', nome: 'Básico', final: '5678' },
        ],
      }),
    );
    await addConnection(ITEM);
    const [{ contas }] = await listConnections();
    const dataInicial = new Date(2026, 8, 10);
    const link = (a: string, b: string) =>
      saveAccountLinks([
        { contaId: contas[0].id, cartaoId: a, dataInicial },
        { contaId: contas[1].id, cartaoId: b, dataInicial },
      ]);
    await link(cardId, second.id);
    await link(second.id, cardId);
    await expect(link(cardId, cardId)).rejects.toThrow('já recebe');
    const [after] = await listConnections();
    expect(after.contas.map((conta) => conta.cartaoId)).toEqual([second.id, cardId]);
  });

  it('código malformado nem chega ao servidor', async () => {
    fetchConnection.mockClear();
    await expect(addConnection('../status')).rejects.toMatchObject({ code: 'NAO_ENCONTRADO' });
    expect(fetchConnection).not.toHaveBeenCalled();
  });
});
