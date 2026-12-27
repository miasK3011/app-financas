import { eq } from 'drizzle-orm';

import { db } from '@/db/client';
import * as schema from '@/db/schema';
import { createCard, deleteCard } from '@/repositories/cardsRepository';
import { importCsv } from '@/repositories/csvImportRepository';
import {
  addPattern,
  countPurchasesForPattern,
  createEstablishment,
} from '@/repositories/establishmentsRepository';
import {
  dismissDuplicate,
  getLearnOffer,
  ignoreEntry,
  listExistingDuplicates,
  listImportBatches,
  listReviewItems,
  mergeDuplicates,
  previewUndo,
  resolveAsDifferent,
  resolveAsSame,
  undoImport,
} from '@/repositories/externalEntriesRepository';
import {
  createCardPurchase,
  createPixPurchase,
  deletePurchase,
  setPurchaseTags,
  updatePurchase,
} from '@/repositories/purchasesRepository';
import {
  createSubscription,
  generatePendingCharges,
  type SubscriptionInput,
} from '@/repositories/subscriptionsRepository';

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

const NUBANK_HEADER = 'date,title,amount\n';
const nubank = (cardId: string, lines: string[], name = 'fatura.csv') =>
  importCsv(cardId, 'NUBANK', name, NUBANK_HEADER + lines.join('\n'));

const purchases = () => db.select().from(schema.compras).all();
const entries = () => db.select().from(schema.lancamentosExternos).all();
const installments = () =>
  db
    .select({
      numero: schema.parcelas.numero,
      valor: schema.parcelas.valor,
      ano: schema.faturas.referenciaAno,
      mes: schema.faturas.referenciaMes,
    })
    .from(schema.parcelas)
    .innerJoin(schema.faturas, eq(schema.parcelas.faturaId, schema.faturas.id))
    .orderBy(schema.parcelas.numero)
    .all();
/** Tudo o que os totais do app leem. */
const totals = () => ({
  parcelas: installments(),
  compras: purchases().map(({ descricao, valorTotalOriginal }) => ({
    descricao,
    valorTotalOriginal,
  })),
});

const TODAY = new Date(2026, 8, 20);
let cardId: string;

const subscribe = async (overrides: Partial<SubscriptionInput> = {}) => {
  const subscription = await createSubscription({
    nome: 'Netflix',
    valor: 3990,
    formaPagamento: 'CARTAO',
    cartaoId: cardId,
    diaCobranca: 5,
    ...overrides,
  });
  await db.update(schema.assinaturas).set({ dataInicio: new Date(2026, 0, 1) });
  return subscription;
};

beforeEach(async () => {
  for (const table of [
    schema.lancamentosExternos,
    schema.duplicatasDescartadas,
    schema.entradasAvulsas,
    schema.compraTags,
    schema.assinaturaTags,
    schema.parcelas,
    schema.compras,
    schema.assinaturas,
    schema.lotesImportacao,
    schema.faturas,
    schema.padroesReconhecimento,
    schema.estabelecimentos,
    schema.categorias,
    schema.tags,
    schema.cartoes,
  ]) {
    db.delete(table).run();
  }
  const card = await createCard({
    nome: 'Cartão A',
    diaFechamento: 25,
    diaVencimento: 5,
    compraNoFechamentoVaiParaProxima: true,
  });
  cardId = card.id;
});

describe('importar sem duplicar', () => {
  it('reconhece a cobrança de assinatura que já está no app', async () => {
    const subscription = await subscribe();
    await generatePendingCharges(TODAY);
    const before = totals();

    const result = await nubank(cardId, ['2026-09-06,NETFLIX.COM,"39,90"']);

    expect(result).toMatchObject({ criadas: 0, reconhecidas: 1, emDuvida: 0 });
    expect(totals()).toEqual(before);
    expect(purchases()[0].assinaturaId).toBe(subscription.id);
  });

  it('não gera a cobrança que a fatura já trouxe', async () => {
    const subscription = await subscribe();
    await nubank(cardId, ['2026-09-06,NETFLIX.COM,"39,90"']);

    await generatePendingCharges(TODAY);
    await generatePendingCharges(TODAY);

    expect(purchases()).toHaveLength(1);
    expect(purchases()[0]).toMatchObject({
      origem: 'CSV_IMPORT',
      assinaturaId: subscription.id,
    });
  });

  it('gera uma cobrança só com chamadas simultâneas, e copia categoria e tags', async () => {
    db.insert(schema.categorias)
      .values({ id: 'lazer', nome: 'Lazer', icone: 'Film', predefinida: true })
      .run();
    await subscribe({ categoriaId: 'lazer', tagNomes: ['casa'] });
    await Promise.all([generatePendingCharges(TODAY), generatePendingCharges(TODAY)]);

    expect(purchases()).toHaveLength(1);
    expect(purchases()[0].categoriaId).toBe('lazer');
    expect(db.select().from(schema.compraTags).all()).toHaveLength(1);
  });

  it('não traz de volta a cobrança excluída, nem a criada antes da conciliação', async () => {
    await subscribe();
    await generatePendingCharges(TODAY);
    await deletePurchase(purchases()[0].id);
    await generatePendingCharges(TODAY);
    expect(purchases()).toHaveLength(0);

    const outra = await subscribe({ nome: 'Spotify', valor: 2190 });
    await createCardPurchase({
      descricao: 'Spotify',
      valorTotalOriginal: 2190,
      dataCompra: new Date(2026, 8, 5),
      cartaoId: cardId,
      origem: 'ASSINATURA',
      assinaturaId: outra.id,
    });
    await generatePendingCharges(TODAY);
    expect(purchases()).toHaveLength(1);
    await deletePurchase(purchases()[0].id);
    await generatePendingCharges(TODAY);
    expect(purchases()).toHaveLength(0);
  });

  it('duas faturas seguidas de uma compra parcelada ficam em uma compra', async () => {
    await nubank(cardId, ['2026-09-10,Loja X - Parcela 4/10,"100,00"']);
    const before = totals();
    const result = await nubank(cardId, ['2026-10-10,Loja X - Parcela 5/10,"100,00"']);

    expect(result).toMatchObject({ criadas: 0, reconhecidas: 1 });
    expect(totals()).toEqual(before);
    expect(installments().map((row) => row.numero)).toEqual([4, 5, 6, 7, 8, 9, 10]);
  });

  it('faturas fora de ordem completam a compra, e desfazer volta ao que era', async () => {
    await nubank(cardId, ['2026-09-10,Loja X - Parcela 4/10,"100,00"']);
    const before = totals();

    const result = await nubank(cardId, ['2026-07-10,Loja X - Parcela 2/10,"100,00"']);
    expect(result).toMatchObject({ criadas: 0, reconhecidas: 1 });
    expect(purchases()).toHaveLength(1);
    expect(installments().map(({ numero, mes }) => [numero, mes])).toEqual([
      [2, 7],
      [3, 8],
      [4, 9],
      [5, 10],
      [6, 11],
      [7, 12],
      [8, 1],
      [9, 2],
      [10, 3],
    ]);

    await undoImport(result.loteId!, 'MANTER_ALTERADAS');
    expect(totals()).toEqual(before);
  });

  it('o mesmo arquivo de novo não cria nada, nem lote', async () => {
    const lines = ['2026-09-10,Café,"8,00"', '2026-09-10,Café,"8,00"', '2026-09-11,Pão,"5,00"'];
    expect(await nubank(cardId, lines)).toMatchObject({ criadas: 3 });
    const before = totals();

    expect(await nubank(cardId, lines)).toMatchObject({
      loteId: null,
      criadas: 0,
      reconhecidas: 3,
    });
    expect(totals()).toEqual(before);
    expect(await listImportBatches()).toHaveLength(1);
  });

  it('não altera a compra registrada pelo usuário', async () => {
    const compra = await createCardPurchase({
      descricao: 'Almoço com a equipe',
      valorTotalOriginal: 9000,
      dataCompra: new Date(2026, 8, 10),
      cartaoId: cardId,
      tagNomes: ['trabalho'],
      valorResponsabilidade: 3000,
      comentario: 'rateio',
    });
    const before = totals();
    const result = await nubank(cardId, ['2026-09-10,REST SABOR,"90,00"']);

    expect(result).toMatchObject({ criadas: 0, reconhecidas: 1 });
    expect(totals()).toEqual(before);
    expect(purchases()).toEqual([compra]);
  });

  it('linha inválida vira aviso e as outras entram', async () => {
    const result = await nubank(cardId, [
      '2026-09-10,Ajuste,"0,00"',
      '2026-09-10,Loja - Parcela 5/3,"10,00"',
      '2026-09-10,Pão,"5,00"',
    ]);
    expect(result).toMatchObject({ criadas: 1, ignoradas: 2 });
  });

  it('sugere uma vez cada loja sem cadastro', async () => {
    const result = await nubank(cardId, [
      '2026-09-10,PG *AURORA CAFES,"8,00"',
      '2026-09-12,PG *AURORA CAFES,"9,00"',
      '2026-09-12,MERCADO,"30,00"',
    ]);
    expect(result.lojasSemCadastro).toEqual([{ nome: 'AURORA CAFES', compras: 2 }]);
  });
});

describe('revisar', () => {
  const setup = async () => {
    const compra = await createCardPurchase({
      descricao: 'Presente',
      valorTotalOriginal: 8000,
      dataCompra: new Date(2026, 8, 10),
      cartaoId: cardId,
    });
    const before = totals();
    const line = '2026-09-12,PG *PADARIA DO ZE,"80,00"';
    expect(await nubank(cardId, [line])).toMatchObject({ criadas: 0, emDuvida: 1 });
    expect(totals()).toEqual(before);
    const [item] = await listReviewItems();
    return { compra, before, item, line };
  };

  it('é a mesma: liga e não muda totais', async () => {
    const { compra, before, item } = await setup();
    expect(item.opcoes.map((option) => option.compraId)).toEqual([compra.id]);
    await resolveAsSame(item.entry.id, compra.id, 1);
    expect(totals()).toEqual(before);
    expect(await listReviewItems()).toEqual([]);
    await expect(resolveAsSame(item.entry.id, compra.id, 1)).rejects.toThrow('já foi resolvido');
  });

  it('são diferentes: cria, e não pergunta de novo em duplicatas', async () => {
    const { item } = await setup();
    await resolveAsDifferent(item.entry.id);
    expect(purchases()).toHaveLength(2);
    expect(await listExistingDuplicates()).toEqual([]);
    expect((await listImportBatches())[0]).toMatchObject({ novas: 1, emDuvida: 0 });
  });

  it('ignorar: não cria nem pergunta de novo', async () => {
    const { before, item, line } = await setup();
    await ignoreEntry(item.entry.id);
    expect(await nubank(cardId, [line])).toMatchObject({ loteId: null, emDuvida: 0, ignoradas: 1 });
    expect(totals()).toEqual(before);
  });

  it('compra excluída antes da decisão deixa de ser opção', async () => {
    const { compra, item } = await setup();
    await deletePurchase(compra.id);
    await expect(resolveAsSame(item.entry.id, compra.id, 1)).rejects.toThrow('não existe mais');
    expect((await listReviewItems())[0].opcoes).toEqual([]);
  });

  it('assinatura com preço novo: usa o valor da fatura só nesta cobrança', async () => {
    await subscribe();
    await generatePendingCharges(TODAY);
    await nubank(cardId, ['2026-09-06,NETFLIX.COM,"44,90"']);
    const [item] = await listReviewItems();
    expect(item.opcoes[0].podeUsarValorDaFatura).toBe(true);

    await resolveAsSame(item.entry.id, item.opcoes[0].compraId, 1, { usarValorDaFatura: true });
    expect(installments()).toMatchObject([{ valor: 4490 }]);
    expect(db.select().from(schema.assinaturas).all()[0].valor).toBe(3990);
  });

  it('oferece reconhecer o nome do banco, com a contagem de compras antigas', async () => {
    const { compra, item } = await setup();
    const loja = await createEstablishment({
      nomeExibicao: 'Padaria do Zé',
      iconeRespaldo: 'Store',
    });
    await updatePurchase(compra.id, { estabelecimentoId: loja.id });
    // Antiga, com outro nome no app: só o nome do banco a identifica.
    const antiga = await createCardPurchase({
      descricao: 'Pão',
      valorTotalOriginal: 1200,
      dataCompra: new Date(2026, 7, 3),
      cartaoId: cardId,
    });
    await nubank(cardId, ['2026-08-03,PG *PADARIA DO ZE,"12,00"']);

    await resolveAsSame(item.entry.id, compra.id, 1);
    const offer = await getLearnOffer(item.entry.id);
    expect(offer).toMatchObject({ texto: 'PADARIA DO ZE', estabelecimentoId: loja.id });
    expect(await countPurchasesForPattern(offer!.texto)).toBe(1);

    await addPattern(loja.id, offer!.texto);
    expect(purchases().find((row) => row.id === antiga.id)?.estabelecimentoId).toBe(loja.id);
    expect(await getLearnOffer(item.entry.id)).toBeNull();
  });
});

describe('desfazer importação', () => {
  it('volta aos totais de antes e permite importar de novo', async () => {
    await subscribe();
    await generatePendingCharges(TODAY);
    const before = totals();
    const lines = ['2026-09-06,NETFLIX.COM,"39,90"', '2026-09-10,Tênis - Parcela 1/3,"50,00"'];
    const { loteId } = await nubank(cardId, lines);
    expect(purchases()).toHaveLength(2);

    await undoImport(loteId!, 'MANTER_ALTERADAS');
    expect(totals()).toEqual(before);
    expect(await listImportBatches()).toEqual([]);
    expect(await nubank(cardId, lines)).toMatchObject({ criadas: 1, reconhecidas: 1 });
  });

  it('avisa das compras alteradas e respeita a escolha', async () => {
    const { loteId } = await nubank(cardId, [
      '2026-09-10,Livraria,"62,50"',
      '2026-09-11,Café,"8,00"',
      '2026-09-12,Jantar,"90,00"',
    ]);
    const find = (descricao: string) => purchases().find((row) => row.descricao === descricao)!;
    await setPurchaseTags(find('Livraria').id, ['estudo']);
    await updatePurchase(find('Jantar').id, { valorResponsabilidade: 4500 });

    const preview = await previewUndo({ loteId: loteId! });
    expect(preview.plan.remover).toHaveLength(1);
    expect(preview.alteradas.map(({ descricao, motivos }) => [descricao, motivos]).sort()).toEqual([
      ['Jantar', ['DIVIDIDA']],
      ['Livraria', ['EDITADA']],
    ]);

    await undoImport(loteId!, 'MANTER_ALTERADAS');
    expect(
      purchases()
        .map((row) => row.descricao)
        .sort(),
    ).toEqual(['Jantar', 'Livraria']);
    expect(entries()).toEqual([]);
  });

  it('assinatura ligada a uma compra removida volta a ser gerada', async () => {
    await subscribe();
    const { loteId } = await nubank(cardId, ['2026-09-06,NETFLIX.COM,"39,90"']);
    await generatePendingCharges(TODAY);
    await undoImport(loteId!, 'REMOVER_TUDO');
    expect(purchases()).toHaveLength(0);
    await generatePendingCharges(TODAY);
    expect(purchases()).toMatchObject([{ origem: 'ASSINATURA' }]);
  });
});

describe('possíveis duplicatas', () => {
  const setup = async () => {
    const subscription = await subscribe();
    const cobranca = await createCardPurchase({
      descricao: 'Netflix',
      valorTotalOriginal: 3990,
      dataCompra: new Date(2026, 8, 5),
      cartaoId: cardId,
      origem: 'ASSINATURA',
      assinaturaId: subscription.id,
    });
    const linha = await createCardPurchase({
      descricao: 'NETFLIX.COM',
      valorTotalOriginal: 3990,
      dataCompra: new Date(2026, 8, 6),
      cartaoId: cardId,
      origem: 'CSV_IMPORT',
    });
    return { cobranca, linha, subscription };
  };

  it('une: reembolso e assinatura passam para a que fica', async () => {
    const { cobranca, linha, subscription } = await setup();
    const [offer] = await listExistingDuplicates();
    expect(offer.lados.map((side) => side.compraId).sort()).toEqual([cobranca.id, linha.id].sort());
    db.insert(schema.entradasAvulsas)
      .values({
        id: 'reembolso',
        descricao: 'Metade',
        valor: 1990,
        data: TODAY,
        compraVinculadaId: cobranca.id,
      })
      .run();

    await mergeDuplicates(linha.id, cobranca.id);
    expect(purchases()).toMatchObject([{ id: linha.id, assinaturaId: subscription.id }]);
    expect(db.select().from(schema.parcelas).all()).toMatchObject([
      { valor: 3990, valorResponsabilidade: 2000 },
    ]);
    expect(await listExistingDuplicates()).toEqual([]);
    await generatePendingCharges(TODAY);
    expect(purchases()).toHaveLength(1);
  });

  it('são diferentes: não aponta de novo', async () => {
    const { cobranca, linha } = await setup();
    await dismissDuplicate(linha.id, cobranca.id);
    expect(await listExistingDuplicates()).toEqual([]);
  });
});

it('excluir o cartão não deixa lançamentos presos a ele', async () => {
  await subscribe();
  await generatePendingCharges(TODAY);
  await nubank(cardId, ['2026-09-06,NETFLIX.COM,"39,90"', '2026-09-10,Pão,"5,00"']);
  await createPixPurchase({ descricao: 'Feira', valorTotalOriginal: 500, dataCompra: TODAY });
  await deleteCard(cardId);
  expect(entries()).toMatchObject([
    { fonte: 'ASSINATURA', decisao: 'EXCLUIDO', cartaoId: null, compraId: null },
  ]);
  expect(purchases()).toMatchObject([{ descricao: 'Feira' }]);
});

it('importa 200 linhas contra 5.000 parcelas em até 2 s', async () => {
  for (let i = 0; i < 500; i++) {
    await createCardPurchase({
      descricao: `Compra ${i}`,
      valorTotalOriginal: 100000 + i * 10,
      dataCompra: new Date(2026, i % 12, (i % 27) + 1),
      cartaoId: cardId,
      parcelasTotal: 10,
    });
  }
  const lines = Array.from(
    { length: 200 },
    (_, i) => `2026-09-${String((i % 28) + 1).padStart(2, '0')},Item ${i},"${i + 1},00"`,
  );
  const start = performance.now();
  await nubank(cardId, lines);
  expect(performance.now() - start).toBeLessThan(2000);
});
