import {
  CURRENT_SCHEMA_VERSION,
  serializeBackup,
  type FullDataSnapshot,
} from '@/domain/backup/serializeBackup';
import { validateBackupFile } from '@/domain/backup/validateBackupFile';

const emptySnapshot: FullDataSnapshot = {
  cartoes: [],
  faturas: [],
  compras: [],
  parcelas: [],
  tags: [],
  compraTags: [],
  assinaturas: [],
  assinaturaTags: [],
  configuracoesRenda: [],
  entradasAvulsas: [],
  reservas: [],
  lancamentosReserva: [],
  lotesImportacao: [],
  categorias: [],
  estabelecimentos: [],
  padroesReconhecimento: [],
  metaConsumoIdeal: null,
  lancamentosExternos: [],
  duplicatasDescartadas: [],
  conexoesExternas: [],
  contasExternas: [],
  sincronizacoes: [],
};

describe('validateBackupFile', () => {
  it('accepts a well-formed backup produced by serializeBackup', () => {
    const file = serializeBackup(emptySnapshot);
    const result = validateBackupFile(JSON.parse(JSON.stringify(file)));
    expect(result.valid).toBe(true);
  });

  it('accepts a backup with populated arrays, coercing ISO date strings back to Date', () => {
    const snapshot: FullDataSnapshot = {
      ...emptySnapshot,
      cartoes: [
        {
          id: 'card-1',
          nome: 'Nubank',
          diaFechamento: 10,
          diaVencimento: 17,
          compraNoFechamentoVaiParaProxima: false,
          arquivadoEm: null,
          criadoEm: new Date('2026-01-01'),
          dominio: 'nubank.com.br',
          logoCachePath: null,
          cor: '#820AD1',
        },
      ],
    };
    const file = serializeBackup(snapshot);
    const result = validateBackupFile(JSON.parse(JSON.stringify(file)));
    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.file.data.cartoes[0].criadoEm).toBeInstanceOf(Date);
    }
  });

  it('keeps reconciliation decisions, and accepts backups made before them (feature 004)', () => {
    const snapshot: FullDataSnapshot = {
      ...emptySnapshot,
      lancamentosExternos: [
        {
          id: 'l1',
          fonte: 'CSV_IMPORT',
          chave: 'card|2026-09-05|800|1/1|café|1',
          loteImportacaoId: 'lote-1',
          assinaturaId: null,
          cartaoId: 'card',
          descricaoOriginal: 'Café',
          valor: 800,
          data: new Date('2026-09-05'),
          dataCompra: null,
          parcelaNumero: 1,
          parcelasTotal: 1,
          decisao: 'PENDENTE',
          compraId: null,
          numeroParcela: null,
          criadoEm: new Date('2026-09-06'),
          decididoEm: null,
          contaExternaId: null,
          sincronizacaoId: null,
          situacaoBanco: null,
          ausencias: 0,
          ausenteDesde: null,
          mudancaPendente: null,
        },
      ],
      duplicatasDescartadas: [{ compraAId: 'a', compraBId: 'b', criadoEm: new Date('2026-09-06') }],
    };
    const file = JSON.parse(JSON.stringify(serializeBackup(snapshot)));
    const result = validateBackupFile(file);
    expect(result.valid && result.file.data).toEqual(snapshot);

    delete file.data.lancamentosExternos;
    delete file.data.duplicatasDescartadas;
    const legacy = validateBackupFile(file);
    expect(legacy.valid && legacy.file.data).toEqual(emptySnapshot);
  });

  it('accepts a backup made before establishments had a category, defaulting it to null', () => {
    const file = serializeBackup(emptySnapshot);
    const legacy = {
      ...JSON.parse(JSON.stringify(file)),
      data: {
        ...JSON.parse(JSON.stringify(file.data)),
        estabelecimentos: [
          {
            id: 'est-1',
            nomeExibicao: 'Mercado Exemplo',
            iconeRespaldo: 'ShoppingCart',
            dominio: null,
            logoCachePath: null,
            criadoEm: '2026-01-01T00:00:00.000Z',
          },
        ],
      },
    };
    const result = validateBackupFile(legacy);
    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.file.data.estabelecimentos[0].categoriaId).toBeNull();
    }
  });

  it('accepts a backup made before the closing-day rule existed, defaulting it to true (issue #16)', () => {
    const file = serializeBackup(emptySnapshot);
    const legacy = {
      ...JSON.parse(JSON.stringify(file)),
      data: {
        ...JSON.parse(JSON.stringify(file.data)),
        cartoes: [
          {
            id: 'card-1',
            nome: 'Nubank',
            diaFechamento: 10,
            diaVencimento: 17,
            arquivadoEm: null,
            criadoEm: '2026-01-01T00:00:00.000Z',
          },
        ],
      },
    };
    const result = validateBackupFile(legacy);
    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.file.data.cartoes[0].compraNoFechamentoVaiParaProxima).toBe(true);
    }
  });

  it('accepts a backup made before card branding existed, defaulting its fields to null (FR-058)', () => {
    const file = serializeBackup(emptySnapshot);
    const legacy = {
      ...JSON.parse(JSON.stringify(file)),
      data: {
        ...JSON.parse(JSON.stringify(file.data)),
        cartoes: [
          {
            id: 'card-1',
            nome: 'Nubank',
            diaFechamento: 10,
            diaVencimento: 17,
            compraNoFechamentoVaiParaProxima: true,
            arquivadoEm: null,
            criadoEm: '2026-01-01T00:00:00.000Z',
          },
        ],
      },
    };
    const result = validateBackupFile(legacy);
    expect(result.valid).toBe(true);
    if (result.valid) {
      const [card] = result.file.data.cartoes;
      expect(card.dominio).toBeNull();
      expect(card.logoCachePath).toBeNull();
      expect(card.cor).toBeNull();
    }
  });

  it('rejects an unknown schemaVersion', () => {
    const file = serializeBackup(emptySnapshot);
    const result = validateBackupFile({ ...file, schemaVersion: 999 });
    expect(result.valid).toBe(false);
  });

  it('rejects a file missing the schemaVersion field entirely', () => {
    const result = validateBackupFile({
      exportedAt: new Date().toISOString(),
      data: emptySnapshot,
    });
    expect(result.valid).toBe(false);
  });

  it('rejects a malformed array shape (missing required field in an item)', () => {
    const file = serializeBackup(emptySnapshot);
    const malformed = {
      ...file,
      data: { ...file.data, cartoes: [{ id: 'card-1', nome: 'Nubank' }] },
    };
    const result = validateBackupFile(malformed);
    expect(result.valid).toBe(false);
  });

  it('rejects a non-object payload', () => {
    expect(validateBackupFile('not json').valid).toBe(false);
    expect(validateBackupFile(null).valid).toBe(false);
  });

  it('serializeBackup stamps the current supported schema version', () => {
    const file = serializeBackup(emptySnapshot);
    expect(file.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });
});
