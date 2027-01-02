import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { File, Paths } from 'expo-file-system';
import { readAsStringAsync } from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

import { db } from '@/db/client';
import {
  assinaturaTags,
  assinaturas,
  cartoes,
  categorias,
  compraTags,
  compras,
  conexoesExternas,
  configuracoesRenda,
  contasExternas,
  duplicatasDescartadas,
  entradasAvulsas,
  estabelecimentos,
  faturas,
  lancamentosExternos,
  lancamentosReserva,
  lotesImportacao,
  metaConsumoIdeal,
  padroesReconhecimento,
  parcelas,
  reservas,
  sincronizacoes,
  tags,
} from '@/db/schema';
import type { BackupFile, FullDataSnapshot } from '@/domain/backup/serializeBackup';
import { serializeBackup } from '@/domain/backup/serializeBackup';
import { type ValidateBackupResult, validateBackupFile } from '@/domain/backup/validateBackupFile';

import type { DbExecutor } from './invoicesRepository';
import { refreshMissingLogos } from './logoMaintenance';

/** Lê todas as tabelas por completo — sem paginação (volume de uso pessoal). */
export async function exportAll(): Promise<BackupFile> {
  const snapshot: FullDataSnapshot = {
    cartoes: await db.select().from(cartoes),
    faturas: await db.select().from(faturas),
    compras: await db.select().from(compras),
    parcelas: await db.select().from(parcelas),
    tags: await db.select().from(tags),
    compraTags: await db.select().from(compraTags),
    assinaturas: await db.select().from(assinaturas),
    assinaturaTags: await db.select().from(assinaturaTags),
    configuracoesRenda: await db.select().from(configuracoesRenda),
    entradasAvulsas: await db.select().from(entradasAvulsas),
    reservas: await db.select().from(reservas),
    lancamentosReserva: await db.select().from(lancamentosReserva),
    lotesImportacao: await db.select().from(lotesImportacao),
    categorias: await db.select().from(categorias),
    estabelecimentos: await db.select().from(estabelecimentos),
    padroesReconhecimento: await db.select().from(padroesReconhecimento),
    metaConsumoIdeal: (await db.select().from(metaConsumoIdeal))[0] ?? null,
    lancamentosExternos: await db.select().from(lancamentosExternos),
    duplicatasDescartadas: await db.select().from(duplicatasDescartadas),
    conexoesExternas: await db.select().from(conexoesExternas),
    contasExternas: await db.select().from(contasExternas),
    sincronizacoes: await db.select().from(sincronizacoes),
  };

  return serializeBackup(snapshot);
}

/** Longe dos 32.766 parâmetros que o SQLite do celular aceita por comando. */
const ROWS_PER_INSERT = 500;

function insertInParts<T extends SQLiteTable>(
  tx: DbExecutor,
  table: T,
  rows: T['$inferInsert'][],
): void {
  for (let start = 0; start < rows.length; start += ROWS_PER_INSERT) {
    tx.insert(table)
      .values(rows.slice(start, start + ROWS_PER_INSERT))
      .run();
  }
}

/**
 * FR-024: substituição INTEGRAL, nunca mesclagem. Uma única transação
 * — deleta tudo (filhos antes de pais) e insere tudo de volta (pais
 * antes de filhos); se qualquer passo falhar, a transação inteira é
 * revertida e o banco nunca fica parcialmente restaurado.
 */
export async function restoreAll(file: BackupFile): Promise<void> {
  const { data } = file;

  db.transaction((tx) => {
    // Deleta filhos antes de pais.
    tx.delete(lancamentosExternos).run();
    tx.delete(sincronizacoes).run();
    tx.delete(contasExternas).run();
    tx.delete(conexoesExternas).run();
    tx.delete(duplicatasDescartadas).run();
    tx.delete(entradasAvulsas).run();
    tx.delete(parcelas).run();
    tx.delete(compraTags).run();
    tx.delete(compras).run();
    tx.delete(assinaturaTags).run();
    tx.delete(assinaturas).run();
    tx.delete(lotesImportacao).run();
    tx.delete(faturas).run();
    tx.delete(metaConsumoIdeal).run();
    tx.delete(configuracoesRenda).run();
    tx.delete(lancamentosReserva).run();
    tx.delete(padroesReconhecimento).run();
    tx.delete(reservas).run();
    tx.delete(tags).run();
    tx.delete(estabelecimentos).run();
    tx.delete(cartoes).run();
    tx.delete(categorias).run();

    // Insere pais antes de filhos.
    insertInParts(tx, categorias, data.categorias);
    insertInParts(tx, cartoes, data.cartoes);
    insertInParts(tx, estabelecimentos, data.estabelecimentos);
    insertInParts(tx, tags, data.tags);
    insertInParts(tx, reservas, data.reservas);
    insertInParts(tx, configuracoesRenda, data.configuracoesRenda);
    if (data.metaConsumoIdeal) tx.insert(metaConsumoIdeal).values(data.metaConsumoIdeal).run();
    insertInParts(tx, padroesReconhecimento, data.padroesReconhecimento);
    insertInParts(tx, lancamentosReserva, data.lancamentosReserva);
    insertInParts(tx, faturas, data.faturas);
    insertInParts(tx, lotesImportacao, data.lotesImportacao);
    insertInParts(tx, assinaturas, data.assinaturas);
    insertInParts(tx, assinaturaTags, data.assinaturaTags);
    insertInParts(tx, compras, data.compras);
    insertInParts(tx, compraTags, data.compraTags);
    insertInParts(tx, parcelas, data.parcelas);
    insertInParts(tx, entradasAvulsas, data.entradasAvulsas);
    insertInParts(tx, conexoesExternas, data.conexoesExternas);
    insertInParts(tx, contasExternas, data.contasExternas);
    insertInParts(tx, sincronizacoes, data.sincronizacoes);
    insertInParts(tx, lancamentosExternos, data.lancamentosExternos);
    insertInParts(tx, duplicatasDescartadas, data.duplicatasDescartadas);
  });

  // FR-060: as imagens não vão no backup — rebaixa em segundo plano os
  // logotipos cujo arquivo não existe neste aparelho.
  refreshMissingLogos({ resetAttempts: true }).catch(() => {});
}

/**
 * T063: exporta os dados atuais para um `.json` em cache e abre o
 * seletor nativo de compartilhar/salvar (o app não escolhe o destino
 * final — quem decide é o usuário, via `expo-sharing`).
 */
export async function exportBackupToFile(): Promise<void> {
  const backup = await exportAll();
  const file = new File(Paths.cache, `app-financas-backup-${Date.now()}.json`);
  if (file.exists) file.delete();
  file.create();
  file.write(JSON.stringify(backup, null, 2));

  const available = await Sharing.isAvailableAsync();
  if (!available) {
    throw new Error('Compartilhamento de arquivos não está disponível neste dispositivo');
  }
  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/json',
    dialogTitle: 'Exportar backup',
  });
}

/**
 * T064, parte 1: abre o seletor de arquivo e copia o escolhido para o cache do
 * app, para lê-lo quantas vezes precisar. Retorna o NOME da cópia, ou `null` se
 * o usuário cancelar. Nunca o caminho: no Expo Go a pasta se chama
 * "%40dono%2Fapp", e passar o URI como parâmetro de rota o decodifica e faz
 * apontar para uma pasta que não existe.
 *
 * Usa o seletor do próprio `expo-file-system`, não o `expo-document-picker`:
 * no Expo Go cada módulo tem seu Context Android, e a permissão de leitura
 * dada a um não vale para o outro (issue #1, expo/expo#21792). Aceita qualquer
 * tipo porque um `.json` recebido de outro aparelho pode chegar sem o tipo
 * certo; quem recusa arquivo errado é `validateBackupFile`.
 */
export async function pickBackupFile(): Promise<string | null> {
  let picked: File;
  try {
    // A forma com objeto de opções trata qualquer erro como cancelamento.
    picked = (await File.pickFileAsync(undefined, '*/*')) as File;
  } catch (error) {
    if (/cancel/i.test(`${(error as { code?: string }).code} ${(error as Error).message}`)) {
      return null;
    }
    throw error;
  }
  const name = `backup-import-${Date.now()}.json`;
  await picked.copy(new File(Paths.cache, name));
  return name;
}

/** Lê a cópia que `pickBackupFile` deixou no cache do app. */
async function readFileText(name: string): Promise<string> {
  const file = new File(Paths.cache, name);
  try {
    return await file.text();
  } catch (newApiError) {
    try {
      return await readAsStringAsync(file.uri);
    } catch (legacyApiError) {
      throw new Error(`${(newApiError as Error).message} / ${(legacyApiError as Error).message}`);
    }
  }
}

/**
 * T064, parte 2: lê e valida o conteúdo de um arquivo de backup ANTES
 * de qualquer escrita no banco — nunca tenta "consertar" um arquivo
 * malformado (contracts/backup.md). Erros de leitura e de parsing são
 * reportados com mensagens distintas e com o motivo original do
 * sistema operacional, para dar um diagnóstico acionável em vez de um
 * "arquivo inválido" genérico.
 */
export async function readAndValidateBackupFile(name: string): Promise<ValidateBackupResult> {
  let text: string;
  try {
    text = await readFileText(name);
  } catch (error) {
    console.error('[backup] falha ao ler arquivo selecionado', name, error);
    return {
      valid: false,
      reason: `Não foi possível ler o arquivo selecionado: ${(error as Error).message}`,
    };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    console.error('[backup] falha ao interpretar o JSON do arquivo', error);
    return {
      valid: false,
      reason: `O arquivo selecionado não é um JSON válido: ${(error as Error).message}`,
    };
  }

  return validateBackupFile(raw);
}
