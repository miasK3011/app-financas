import { db } from '@/db/client';
import * as schema from '@/db/schema';
import { validateBackupFile } from '@/domain/backup/validateBackupFile';
import { exportAll, restoreAll } from '@/repositories/backupRepository';

jest.mock('@/db/client', () => ({
  db: jest.requireActual('../../helpers/memoryDb').createMemoryDb(),
}));
jest.mock('expo-document-picker', () => ({}));
jest.mock('expo-file-system', () => ({}));
jest.mock('expo-file-system/legacy', () => ({}));
jest.mock('expo-sharing', () => ({}));
jest.mock('@/repositories/logoMaintenance', () => ({ refreshMissingLogos: async () => {} }));

const at = new Date(2026, 8, 15);
const purchase = (id: string) => ({
  id,
  descricao: `Compra ${id}`,
  valorTotalOriginal: 5000,
  dataCompra: at,
  formaPagamento: 'PIX' as const,
  parcelasTotal: 1,
  parcelaAtual: 1,
  origem: 'MANUAL' as const,
  criadoEm: at,
});
const entry = (id: string) => ({
  id,
  fonte: 'OPEN_FINANCE' as const,
  chave: id,
  descricaoOriginal: 'LOJA',
  valor: 5000,
  data: at,
  parcelaNumero: 1,
  parcelasTotal: 1,
  decisao: 'IGNORADO' as const,
  criadoEm: at,
});

it('restaura anos de uso, acima do limite de parâmetros do SQLite', async () => {
  for (let i = 0; i < 4001; i++) {
    db.insert(schema.compras)
      .values(purchase(`c${i}`))
      .run();
    db.insert(schema.lancamentosExternos)
      .values(entry(`e${i}`))
      .run();
  }
  const before = JSON.parse(JSON.stringify(await exportAll()));

  const checked = validateBackupFile(before);
  if (!checked.valid) throw new Error(checked.reason);
  await restoreAll(checked.file);

  const { data } = JSON.parse(JSON.stringify(await exportAll()));
  expect(data).toEqual(before.data);
  expect(data.compras).toHaveLength(4001);
});

it('se uma parte falhar, volta tudo ao que era', async () => {
  const before = await exportAll();
  const broken = JSON.parse(JSON.stringify(before));
  // Id repetido só na última parte: as anteriores já foram gravadas.
  broken.data.compras.push(broken.data.compras[0]);
  const checked = validateBackupFile(broken);
  if (!checked.valid) throw new Error(checked.reason);
  await expect(restoreAll(checked.file)).rejects.toThrow();
  expect((await exportAll()).data).toEqual(before.data);
});
