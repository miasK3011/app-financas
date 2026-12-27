import { and, eq } from 'drizzle-orm';
import * as DocumentPicker from 'expo-document-picker';
import { randomUUID } from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { readAsStringAsync } from 'expo-file-system/legacy';

import { db } from '@/db/client';
import { cartoes, lancamentosExternos, lotesImportacao } from '@/db/schema';
import { parse as parseGeneric } from '@/domain/csvImport/genericParser';
import { parse as parseNubank } from '@/domain/csvImport/nubankParser';
import type { CompraDraft, SkippedRow } from '@/domain/csvImport/types';
import { suggestLearnablePattern } from '@/domain/establishmentMatching/suggestLearnablePattern';
import { csvEntryKeys } from '@/domain/reconciliation/entryKey';
import type { IncomingEntry } from '@/domain/reconciliation/types';

import { loadEstablishmentMatcher } from './establishmentsRepository';
import {
  decideEntries,
  insertPurchaseFromEntry,
  invoicePeriodFor,
  storeOutcomes,
} from './externalEntriesRepository';

export type CsvFormat = 'GENERICO' | 'NUBANK';

/**
 * Mesmo contorno do bug conhecido do Expo Go (expo/expo#21792) já
 * documentado em `backupRepository.ts` — copiar o arquivo escolhido
 * para o cache do próprio app antes de ler, usando a mesma família de
 * API (`File`) tanto para copiar quanto para ler.
 */
async function copyPickedFileToOwnCache(uri: string, name: string): Promise<string> {
  const source = new File(uri);
  const destination = new File(Paths.cache, `csv-import-${Date.now()}-${name}`);
  if (destination.exists) destination.delete();
  await source.copy(destination);
  return destination.uri;
}

async function readFileText(uri: string): Promise<string> {
  try {
    return await new File(uri).text();
  } catch (newApiError) {
    try {
      return await readAsStringAsync(uri);
    } catch (legacyApiError) {
      throw new Error(`${(newApiError as Error).message} / ${(legacyApiError as Error).message}`);
    }
  }
}

export type PickedCsvFile = { name: string; text: string };

/** Abre o seletor de arquivo nativo e já devolve o texto lido. `null` se o usuário cancelar. */
export async function pickCsvFile(): Promise<PickedCsvFile | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    copyToCacheDirectory: false,
  });
  if (result.canceled || !result.assets?.[0]) {
    return null;
  }
  const asset = result.assets[0];
  const localUri = await copyPickedFileToOwnCache(asset.uri, asset.name);
  const text = await readFileText(localUri);
  return { name: asset.name, text };
}

/** Loja que apareceu nas compras novas e ainda não tem cadastro (FR-036). */
export type UnregisteredStore = { nome: string; compras: number };

export type ImportCsvResult = {
  /** `null` quando o arquivo não trouxe nada novo: nenhum lote é criado. */
  loteId: string | null;
  totalLinhas: number;
  criadas: number;
  /** Ligadas agora a uma Compra existente ou já conhecidas de antes. */
  reconhecidas: number;
  emDuvida: number;
  /** Linhas inválidas, mais as que o usuário já excluiu ou ignorou. */
  ignoradas: number;
  skipped: SkippedRow[];
  lojasSemCadastro: UnregisteredStore[];
};

/** O banco só aceita uma Compra válida; aqui a linha ruim vira aviso em vez de barrar o arquivo. */
function invalidReason(draft: CompraDraft): string | null {
  if (draft.valorTotalOriginal === 0) return 'Valor zero';
  if (draft.parcelaAtual < 1 || draft.parcelaAtual > draft.parcelasTotal) {
    return 'Número da parcela inválido';
  }
  return null;
}

/**
 * FR-009/FR-010/FR-026 e feature 004: interpreta o CSV, compara cada
 * linha com o que já existe e grava tudo numa única transação — uma
 * falha no meio não deixa metade da fatura importada.
 */
export async function importCsv(
  cardId: string,
  format: CsvFormat,
  fileName: string,
  rawCsv: string,
): Promise<ImportCsvResult> {
  const parsed = format === 'NUBANK' ? parseNubank(rawCsv) : parseGeneric(rawCsv);
  const skipped = [...parsed.skipped];
  const drafts = parsed.imported.filter((draft) => {
    const reason = invalidReason(draft);
    if (reason) skipped.push({ rawLine: draft.descricao, reason });
    return reason === null;
  });

  return db.transaction((tx): ImportCsvResult => {
    const card = tx.select().from(cartoes).where(eq(cartoes.id, cardId)).get();
    if (!card) throw new Error('Este cartão não existe mais');

    const matchEstablishment = loadEstablishmentMatcher(tx);
    const rows = drafts.map((draft) => ({
      descricao: draft.descricao,
      // Da parcela: o parser do Nubank multiplicou o valor da linha pelo total.
      valor: Math.round(draft.valorTotalOriginal / draft.parcelasTotal),
      data: draft.dataCompra,
      parcelaNumero: draft.parcelaAtual,
      parcelasTotal: draft.parcelasTotal,
    }));
    const keys = csvEntryKeys(cardId, rows);
    const entries = rows.map((row, index): IncomingEntry => ({
      ...row,
      chave: keys[index],
      fonte: 'CSV_IMPORT',
      cartaoId: cardId,
      assinaturaId: null,
      estabelecimentoId: matchEstablishment(row.descricao).estabelecimentoId,
      faturaPeriodo: invoicePeriodFor(card, row.data),
    }));

    // Lido antes de gravar: diz o que aconteceu com as linhas já conhecidas.
    const previousDecisions = new Map(
      tx
        .select({ chave: lancamentosExternos.chave, decisao: lancamentosExternos.decisao })
        .from(lancamentosExternos)
        .where(
          and(
            eq(lancamentosExternos.fonte, 'CSV_IMPORT'),
            eq(lancamentosExternos.cartaoId, cardId),
          ),
        )
        .all()
        .map((row) => [row.chave, row.decisao]),
    );
    const outcomes = decideEntries(tx, 'CSV_IMPORT', entries);

    const result: ImportCsvResult = {
      loteId: outcomes.some((outcome) => outcome.tipo !== 'JA_CONHECIDO') ? randomUUID() : null,
      totalLinhas: parsed.imported.length + parsed.skipped.length,
      criadas: 0,
      reconhecidas: 0,
      emDuvida: 0,
      ignoradas: 0,
      skipped,
      lojasSemCadastro: [],
    };
    const stores = new Map<string, UnregisteredStore>();
    outcomes.forEach((outcome, index) => {
      const entry = entries[index];
      const previous = previousDecisions.get(outcome.chave);
      if (outcome.tipo === 'CRIAR') {
        result.criadas += 1;
        const nome = entry.estabelecimentoId ? null : suggestLearnablePattern(entry.descricao);
        if (nome) {
          const store = stores.get(nome.toLowerCase()) ?? { nome, compras: 0 };
          store.compras += 1;
          stores.set(nome.toLowerCase(), store);
        }
      } else if (outcome.tipo === 'REVISAR' || previous === 'PENDENTE') {
        result.emDuvida += 1;
      } else if (previous === 'IGNORADO' || previous === 'EXCLUIDO') {
        skipped.push({
          rawLine: entry.descricao,
          reason: previous === 'IGNORADO' ? 'Você já ignorou antes' : 'Você excluiu esta compra',
        });
      } else {
        result.reconhecidas += 1;
      }
    });
    result.ignoradas = skipped.length;
    result.lojasSemCadastro = [...stores.values()].sort((a, b) => b.compras - a.compras);

    if (result.loteId) {
      const { loteId } = result;
      tx.insert(lotesImportacao)
        .values({
          id: loteId,
          cartaoId: cardId,
          formato: format,
          importadoEm: new Date(),
          nomeArquivo: fileName,
          totalLinhas: result.totalLinhas,
          linhasImportadas: result.criadas,
          linhasIgnoradas: result.ignoradas,
        })
        .run();
      storeOutcomes(
        tx,
        entries,
        outcomes,
        (entry) =>
          insertPurchaseFromEntry(tx, entry, card, loteId, matchEstablishment(entry.descricao)),
        () => ({ loteImportacaoId: loteId }),
      );
    }
    return result;
  });
}
