import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { eq } from 'drizzle-orm';

import { db } from '@/db/client';
import * as schema from '@/db/schema';
import { validateBackupFile } from '@/domain/backup/validateBackupFile';
import { exportAll, restoreAll } from '@/repositories/backupRepository';
import { createCard, deleteCard, updateCard } from '@/repositories/cardsRepository';
import { insertPurchase, rebuildInstallments } from '@/repositories/purchasesRepository';

jest.mock('@/db/client', () => ({
  db: jest.requireActual('../../helpers/memoryDb').createMemoryDb(),
}));
jest.mock('expo-crypto', () => ({
  randomUUID: () => jest.requireActual('node:crypto').randomUUID(),
}));
jest.mock('expo-document-picker', () => ({}));
jest.mock('expo-file-system', () => ({}));
jest.mock('expo-file-system/legacy', () => ({}));
jest.mock('expo-sharing', () => ({}));
jest.mock('@/repositories/logoStore', () => ({ deleteOwnedLogo: jest.fn() }));
jest.mock('@/repositories/logoMaintenance', () => ({
  refreshMissingLogos: () => Promise.resolve(),
}));

const CARD = {
  nome: 'Cartão',
  diaFechamento: 10,
  diaVencimento: 17,
  compraNoFechamentoVaiParaProxima: true,
};
const NOW = new Date('2026-09-20T12:00:00.000Z');

/** Um banco conectado, com uma compra na parcela 3 de 5 vinda dele. */
async function seedBank() {
  const card = await createCard(CARD);
  db.insert(schema.conexoesExternas)
    .values({
      id: 'conexao',
      itemId: 'item',
      instituicao: 'Banco',
      situacao: 'OK',
      autorizacaoVenceEm: NOW,
      criadoEm: NOW,
    })
    .run();
  db.insert(schema.contasExternas)
    .values({
      id: 'conta',
      conexaoId: 'conexao',
      contaExternaId: 'externa',
      nome: 'Cartão do banco',
      final: '1234',
      cartaoId: card.id,
      dataInicial: NOW,
    })
    .run();
  db.insert(schema.sincronizacoes)
    .values({
      id: 'sync',
      contaExternaId: 'conta',
      iniciadaEm: NOW,
      finalizadaEm: NOW,
      resultado: 'SUCESSO',
      criadas: 1,
    })
    .run();
  const compra = insertPurchase(db, {
    descricao: 'Loja',
    valorTotalOriginal: 50_000,
    dataCompra: new Date(2026, 8, 5),
    card,
    parcelasTotal: 5,
    parcelaAtual: 3,
    origem: 'OPEN_FINANCE',
  });
  db.insert(schema.lancamentosExternos)
    .values({
      id: 'lancamento',
      fonte: 'OPEN_FINANCE',
      chave: 'tx',
      cartaoId: card.id,
      descricaoOriginal: 'LOJA 3/5',
      valor: 10_000,
      data: NOW,
      parcelaNumero: 3,
      parcelasTotal: 5,
      decisao: 'CRIADO',
      compraId: compra.id,
      numeroParcela: 3,
      criadoEm: NOW,
      contaExternaId: 'conta',
      sincronizacaoId: 'sync',
      situacaoBanco: 'CONFIRMADO',
      ausencias: 1,
      ausenteDesde: NOW,
      mudancaPendente: { valor: 11_000, data: NOW.getTime() },
    })
    .run();
  return { card, compra };
}

const invoiceMonths = () =>
  db
    .select({ numero: schema.parcelas.numero, mes: schema.faturas.referenciaMes })
    .from(schema.parcelas)
    .innerJoin(schema.faturas, eq(schema.parcelas.faturaId, schema.faturas.id))
    .orderBy(schema.parcelas.numero)
    .all();

beforeEach(() => {
  for (const table of [
    schema.lancamentosExternos,
    schema.sincronizacoes,
    schema.contasExternas,
    schema.conexoesExternas,
    schema.parcelas,
    schema.compras,
    schema.faturas,
    schema.cartoes,
  ]) {
    db.delete(table).run();
  }
});

describe('migration 0005', () => {
  it('mantém os lançamentos que já existiam, com as colunas novas vazias', () => {
    const { DatabaseSync } = (
      process as unknown as { getBuiltinModule(id: string): typeof import('node:sqlite') }
    ).getBuiltinModule('node:sqlite');
    const sqlite = new DatabaseSync(':memory:');
    const folder = join(__dirname, '../../../src/db/migrations');
    const files = readdirSync(folder)
      .filter((name) => name.endsWith('.sql'))
      .sort();
    const run = (names: string[]) =>
      names.forEach((name) => sqlite.exec(readFileSync(join(folder, name), 'utf8')));

    run(files.filter((name) => name < '0005'));
    sqlite.exec(`INSERT INTO lancamentos_externos
      (id, fonte, chave, descricao_original, valor, data, decisao, criado_em)
      VALUES ('l1', 'CSV_IMPORT', 'k', 'Café', 800, 1, 'PENDENTE', 1)`);
    run(files.filter((name) => name.startsWith('0005')));

    expect(sqlite.prepare('SELECT * FROM lancamentos_externos').get()).toMatchObject({
      id: 'l1',
      valor: 800,
      decisao: 'PENDENTE',
      conta_externa_id: null,
      ausencias: 0,
      mudanca_pendente: null,
    });
    expect(sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });
});

describe('compra vinda do banco no meio do parcelamento', () => {
  it('começa na parcela recebida, na fatura da data dela, e continua assim ao refazer', async () => {
    const { card, compra } = await seedBank();
    const expected = invoiceMonths();
    expect(expected.map((row) => row.numero)).toEqual([3, 4, 5]);
    expect(expected[1].mes).toBe(expected[0].mes + 1);

    await rebuildInstallments(compra.id);
    expect(invoiceMonths()).toEqual(expected);

    // Mudar só o vencimento refaz a alocação, sem tirar parcela do lugar.
    await updateCard(card.id, { ...CARD, diaVencimento: 18 });
    expect(invoiceMonths()).toEqual(expected);
  });
});

describe('backup com Open Finance', () => {
  it('devolve tudo igual depois de exportar e restaurar', async () => {
    await seedBank();
    const before = await exportAll();
    const file = validateBackupFile(JSON.parse(JSON.stringify(before)));
    if (!file.valid) throw new Error(file.reason);
    await restoreAll(file.file);
    expect((await exportAll()).data).toEqual(before.data);
  });

  it('aceita backup anterior e desfaz a conexão atual, sem deixar sobras', async () => {
    await seedBank();
    const raw = JSON.parse(JSON.stringify(await exportAll()));
    for (const key of ['conexoesExternas', 'contasExternas', 'sincronizacoes'])
      delete raw.data[key];
    raw.data.compras = [];
    raw.data.parcelas = [];
    raw.data.lancamentosExternos = [];
    const file = validateBackupFile(raw);
    if (!file.valid) throw new Error(file.reason);
    await restoreAll(file.file);
    expect(db.select().from(schema.contasExternas).all()).toEqual([]);
    expect(db.select().from(schema.conexoesExternas).all()).toEqual([]);
  });
});

describe('excluir cartão associado a um banco', () => {
  it('apaga os lançamentos dele e deixa a conta conectada, sem cartão', async () => {
    const { card } = await seedBank();
    await deleteCard(card.id);
    expect(db.select().from(schema.lancamentosExternos).all()).toEqual([]);
    expect(db.select().from(schema.contasExternas).get()).toMatchObject({
      id: 'conta',
      cartaoId: null,
      dataInicial: null,
    });
  });
});
