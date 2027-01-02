import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

// Valores monetários são sempre inteiros em centavos (evita erro de ponto
// flutuante em somas de fatura/saldo — FR-011, FR-015, SC-003). Datas são
// Unix timestamp em milissegundos. IDs são UUID v4 (expo-crypto).
// Ver specs/001-personal-finance-tracker/data-model.md para o contrato
// completo de cada tabela.

// ---------------------------------------------------------------------------
// Categoria (FR-027..FR-030, FR-037)
// ---------------------------------------------------------------------------
export const categorias = sqliteTable('categorias', {
  id: text('id').primaryKey(),
  nome: text('nome').notNull(),
  icone: text('icone').notNull(),
  predefinida: integer('predefinida', { mode: 'boolean' }).notNull(),
});

// ---------------------------------------------------------------------------
// Cartão (FR-001, FR-002, FR-025)
// ---------------------------------------------------------------------------
export const cartoes = sqliteTable('cartoes', {
  id: text('id').primaryKey(),
  nome: text('nome').notNull(),
  diaFechamento: integer('dia_fechamento').notNull(),
  diaVencimento: integer('dia_vencimento').notNull(),
  // Issue #16: `true` = o cartão fecha às 00:00 do dia de fechamento (ex.:
  // Nubank), então uma compra feita nesse dia já cai na fatura seguinte;
  // `false` = fecha às 23:59 (ex.: Mercado Pago), a compra ainda entra na
  // fatura que fecha naquele dia. Ver domain/invoices/resolveInvoicePeriod.ts.
  compraNoFechamentoVaiParaProxima: integer('compra_no_fechamento_vai_para_proxima', {
    mode: 'boolean',
  })
    .notNull()
    .default(true),
  arquivadoEm: integer('arquivado_em', { mode: 'timestamp_ms' }),
  criadoEm: integer('criado_em', { mode: 'timestamp_ms' }).notNull(),
  // FR-058: marca do cartão (opcional). `dominio` só serve para buscar o
  // logotipo; `logoCachePath` segue as regras de `estabelecimentos`
  // (ver repositories/logoStore.ts); `cor` é `#RRGGBB` da paleta fixa.
  dominio: text('dominio'),
  logoCachePath: text('logo_cache_path'),
  cor: text('cor'),
});

// ---------------------------------------------------------------------------
// Estabelecimento + Padrão de Reconhecimento (FR-031..FR-036)
// ---------------------------------------------------------------------------
export const estabelecimentos = sqliteTable('estabelecimentos', {
  id: text('id').primaryKey(),
  nomeExibicao: text('nome_exibicao').notNull(),
  iconeRespaldo: text('icone_respaldo').notNull(),
  dominio: text('dominio'),
  logoCachePath: text('logo_cache_path'),
  // Categoria padrão: Compras associadas a este Estabelecimento (manual,
  // por padrão de reconhecimento ou importação CSV) herdam esta Categoria
  // quando não têm uma própria — ver establishmentsRepository.
  categoriaId: text('categoria_id').references(() => categorias.id),
  criadoEm: integer('criado_em', { mode: 'timestamp_ms' }).notNull(),
});

export const padroesReconhecimento = sqliteTable('padroes_reconhecimento', {
  id: text('id').primaryKey(),
  estabelecimentoId: text('estabelecimento_id')
    .notNull()
    .references(() => estabelecimentos.id),
  texto: text('texto').notNull(),
});

// ---------------------------------------------------------------------------
// Tag (FR-007, FR-008)
// ---------------------------------------------------------------------------
export const tags = sqliteTable(
  'tags',
  {
    id: text('id').primaryKey(),
    nome: text('nome').notNull(),
  },
  (t) => [uniqueIndex('tags_nome_unique').on(t.nome)],
);

// ---------------------------------------------------------------------------
// Reserva de Dinheiro Guardado + Lançamento de Reserva (FR-019..FR-021)
// ---------------------------------------------------------------------------
export const reservas = sqliteTable('reservas', {
  id: text('id').primaryKey(),
  nome: text('nome').notNull(),
  taxaRendimentoMensalPercentual: real('taxa_rendimento_mensal_percentual'),
  arquivadoEm: integer('arquivado_em', { mode: 'timestamp_ms' }),
});

export const lancamentosReserva = sqliteTable('lancamentos_reserva', {
  id: text('id').primaryKey(),
  reservaId: text('reserva_id')
    .notNull()
    .references(() => reservas.id),
  tipo: text('tipo', {
    enum: ['DEPOSITO', 'RETIRADA', 'RENDIMENTO_MANUAL', 'RENDIMENTO_AUTOMATICO'],
  }).notNull(),
  valor: integer('valor').notNull(),
  data: integer('data', { mode: 'timestamp_ms' }).notNull(),
  observacao: text('observacao'),
});

// ---------------------------------------------------------------------------
// Configuração de Renda (FR-013)
// ---------------------------------------------------------------------------
export const configuracoesRenda = sqliteTable('configuracoes_renda', {
  id: text('id').primaryKey(),
  valor: integer('valor').notNull(),
  vigenteDesde: integer('vigente_desde', { mode: 'timestamp_ms' }).notNull(),
});

// ---------------------------------------------------------------------------
// Meta de Consumo Ideal — singleton (FR-042)
// ---------------------------------------------------------------------------
export const metaConsumoIdeal = sqliteTable('meta_consumo_ideal', {
  id: text('id').primaryKey(),
  percentualDaRenda: real('percentual_da_renda').notNull(),
});

// ---------------------------------------------------------------------------
// Fatura (FR-002, FR-011)
// ---------------------------------------------------------------------------
export const faturas = sqliteTable(
  'faturas',
  {
    id: text('id').primaryKey(),
    cartaoId: text('cartao_id')
      .notNull()
      .references(() => cartoes.id),
    referenciaAno: integer('referencia_ano').notNull(),
    referenciaMes: integer('referencia_mes').notNull(),
    dataFechamento: integer('data_fechamento', { mode: 'timestamp_ms' }).notNull(),
    dataVencimento: integer('data_vencimento', { mode: 'timestamp_ms' }).notNull(),
    // Só é escrita como 'ABERTA' (na criação) ou 'PAGA' (em markInvoiceAsPaid)
    // — a distinção de exibição ABERTA vs. FECHADA nunca lê esta coluna,
    // é sempre recalculada de `pagaEm`/`dataFechamento` via
    // domain/invoices/computeInvoiceStatus.ts, para nunca ficar desatualizada
    // conforme o tempo passa.
    status: text('status', { enum: ['ABERTA', 'FECHADA', 'PAGA'] }).notNull(),
    pagaEm: integer('paga_em', { mode: 'timestamp_ms' }),
  },
  (t) => [
    uniqueIndex('faturas_cartao_ano_mes_unique').on(t.cartaoId, t.referenciaAno, t.referenciaMes),
  ],
);

// ---------------------------------------------------------------------------
// Lote de Importação (FR-009, FR-010, FR-026)
// ---------------------------------------------------------------------------
export const lotesImportacao = sqliteTable('lotes_importacao', {
  id: text('id').primaryKey(),
  cartaoId: text('cartao_id')
    .notNull()
    .references(() => cartoes.id),
  formato: text('formato', { enum: ['GENERICO', 'NUBANK'] }).notNull(),
  importadoEm: integer('importado_em', { mode: 'timestamp_ms' }).notNull(),
  nomeArquivo: text('nome_arquivo').notNull(),
  totalLinhas: integer('total_linhas').notNull(),
  linhasImportadas: integer('linhas_importadas').notNull(),
  linhasIgnoradas: integer('linhas_ignoradas').notNull(),
});

// ---------------------------------------------------------------------------
// Assinatura + AssinaturaTag (FR-016..FR-018)
// ---------------------------------------------------------------------------
export const assinaturas = sqliteTable('assinaturas', {
  id: text('id').primaryKey(),
  nome: text('nome').notNull(),
  valor: integer('valor').notNull(),
  formaPagamento: text('forma_pagamento', { enum: ['PIX', 'CARTAO'] }).notNull(),
  cartaoId: text('cartao_id').references(() => cartoes.id),
  diaCobranca: integer('dia_cobranca').notNull(),
  dataInicio: integer('data_inicio', { mode: 'timestamp_ms' }).notNull(),
  canceladaEm: integer('cancelada_em', { mode: 'timestamp_ms' }),
  categoriaId: text('categoria_id').references(() => categorias.id),
});

export const assinaturaTags = sqliteTable(
  'assinatura_tags',
  {
    assinaturaId: text('assinatura_id')
      .notNull()
      .references(() => assinaturas.id),
    tagId: text('tag_id')
      .notNull()
      .references(() => tags.id),
  },
  (t) => [primaryKey({ columns: [t.assinaturaId, t.tagId] })],
);

// ---------------------------------------------------------------------------
// Compra (FR-003..FR-008, FR-046..FR-055 — User Story 12)
// ---------------------------------------------------------------------------
export const compras = sqliteTable('compras', {
  id: text('id').primaryKey(),
  descricao: text('descricao').notNull(),
  valorTotalOriginal: integer('valor_total_original').notNull(),
  dataCompra: integer('data_compra', { mode: 'timestamp_ms' }).notNull(),
  // Cobrança da `parcelaAtual`, quando o banco informa também o dia da compra:
  // é ela que define a fatura. NULL = a própria `dataCompra` define.
  dataAncora: integer('data_ancora', { mode: 'timestamp_ms' }),
  formaPagamento: text('forma_pagamento', { enum: ['PIX', 'CARTAO'] }).notNull(),
  cartaoId: text('cartao_id').references(() => cartoes.id),
  parcelasTotal: integer('parcelas_total').notNull().default(1),
  parcelaAtual: integer('parcela_atual').notNull().default(1),
  comentario: text('comentario'),
  categoriaId: text('categoria_id').references(() => categorias.id),
  estabelecimentoId: text('estabelecimento_id').references(() => estabelecimentos.id),
  estabelecimentoManual: integer('estabelecimento_manual', { mode: 'boolean' })
    .notNull()
    .default(false),
  valorResponsabilidade: integer('valor_responsabilidade'),
  motivo: text('motivo'),
  responsavel: text('responsavel'),
  origem: text('origem', {
    enum: ['MANUAL', 'CSV_IMPORT', 'ASSINATURA', 'OPEN_FINANCE'],
  }).notNull(),
  assinaturaId: text('assinatura_id').references(() => assinaturas.id),
  loteImportacaoId: text('lote_importacao_id').references(() => lotesImportacao.id),
  criadoEm: integer('criado_em', { mode: 'timestamp_ms' }).notNull(),
});

export const compraTags = sqliteTable(
  'compra_tags',
  {
    compraId: text('compra_id')
      .notNull()
      .references(() => compras.id),
    tagId: text('tag_id')
      .notNull()
      .references(() => tags.id),
  },
  (t) => [primaryKey({ columns: [t.compraId, t.tagId] })],
);

// ---------------------------------------------------------------------------
// Parcela (FR-004..FR-006, FR-055)
// ---------------------------------------------------------------------------
export const parcelas = sqliteTable('parcelas', {
  id: text('id').primaryKey(),
  compraId: text('compra_id')
    .notNull()
    .references(() => compras.id),
  // NULL quando a Compra é PIX — uma Parcela PIX não pertence a nenhuma
  // Fatura, entra direto no saldo do mês pela dataCompra (data-model.md).
  faturaId: text('fatura_id').references(() => faturas.id),
  numero: integer('numero').notNull(),
  valor: integer('valor').notNull(),
  valorResponsabilidade: integer('valor_responsabilidade').notNull(),
});

// ---------------------------------------------------------------------------
// Entrada Avulsa (FR-014, FR-050, FR-051)
// ---------------------------------------------------------------------------
export const entradasAvulsas = sqliteTable('entradas_avulsas', {
  id: text('id').primaryKey(),
  descricao: text('descricao').notNull(),
  valor: integer('valor').notNull(),
  data: integer('data', { mode: 'timestamp_ms' }).notNull(),
  compraVinculadaId: text('compra_vinculada_id').references(() => compras.id),
});

// ---------------------------------------------------------------------------
// Open Finance (feature 005). Endereço e chave do servidor pessoal NÃO ficam
// aqui: estão no armazenamento seguro do celular (FR-016), fora do backup.
// ---------------------------------------------------------------------------
export const conexoesExternas = sqliteTable(
  'conexoes_externas',
  {
    id: text('id').primaryKey(),
    // Id na Pluggy: muda quando o usuário precisa conectar o banco de novo.
    itemId: text('item_id').notNull(),
    instituicao: text('instituicao').notNull(),
    situacao: text('situacao', {
      enum: ['OK', 'ATUALIZANDO', 'AUTORIZACAO_VENCIDA', 'ACAO_NECESSARIA', 'ERRO_NO_BANCO'],
    }).notNull(),
    autorizacaoVenceEm: integer('autorizacao_vence_em', { mode: 'timestamp_ms' }),
    criadoEm: integer('criado_em', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [uniqueIndex('conexoes_externas_item_unique').on(t.itemId)],
);

export const contasExternas = sqliteTable(
  'contas_externas',
  {
    id: text('id').primaryKey(),
    conexaoId: text('conexao_id')
      .notNull()
      .references(() => conexoesExternas.id),
    // Id na Pluggy: muda junto com `conexoesExternas.itemId`.
    contaExternaId: text('conta_externa_id').notNull(),
    nome: text('nome').notNull(),
    final: text('final'),
    // NULL = o usuário escolheu não usar esta conta. Um cartão só pode ter uma (FR-017).
    cartaoId: text('cartao_id').references(() => cartoes.id),
    dataInicial: integer('data_inicial', { mode: 'timestamp_ms' }),
  },
  (t) => [
    uniqueIndex('contas_externas_conta_unique').on(t.contaExternaId),
    uniqueIndex('contas_externas_cartao_unique').on(t.cartaoId),
    index('contas_externas_conexao_idx').on(t.conexaoId),
  ],
);

export const sincronizacoes = sqliteTable(
  'sincronizacoes',
  {
    id: text('id').primaryKey(),
    contaExternaId: text('conta_externa_id')
      .notNull()
      .references(() => contasExternas.id),
    iniciadaEm: integer('iniciada_em', { mode: 'timestamp_ms' }).notNull(),
    finalizadaEm: integer('finalizada_em', { mode: 'timestamp_ms' }).notNull(),
    // 'SUCESSO' ou o código do erro (contracts/server-api.md).
    resultado: text('resultado').notNull(),
    criadas: integer('criadas').notNull().default(0),
    reconhecidas: integer('reconhecidas').notNull().default(0),
    emDuvida: integer('em_duvida').notNull().default(0),
    ignoradas: integer('ignoradas').notNull().default(0),
  },
  (t) => [index('sincronizacoes_conta_idx').on(t.contaExternaId, t.finalizadaEm)],
);

// ---------------------------------------------------------------------------
// Lançamento Externo (feature 004) — cada linha de CSV ou cobrança de
// assinatura recebida, com a decisão tomada sobre ela. Itens `PENDENTE`
// só existem aqui: como fatura, saldo e estatísticas leem `parcelas`, eles
// não entram em nenhum total. A ligação usa (compraId, numeroParcela), nunca
// `parcelas.id`, porque editar a Compra recria as Parcelas.
// ---------------------------------------------------------------------------
export const lancamentosExternos = sqliteTable(
  'lancamentos_externos',
  {
    id: text('id').primaryKey(),
    fonte: text('fonte', { enum: ['CSV_IMPORT', 'ASSINATURA', 'OPEN_FINANCE'] }).notNull(),
    // Estável por fonte — ver domain/reconciliation/entryKey.ts.
    chave: text('chave').notNull(),
    loteImportacaoId: text('lote_importacao_id').references(() => lotesImportacao.id),
    assinaturaId: text('assinatura_id').references(() => assinaturas.id),
    // NULL = Pix.
    cartaoId: text('cartao_id').references(() => cartoes.id),
    descricaoOriginal: text('descricao_original').notNull(),
    // Centavos DESTA parcela, com sinal.
    valor: integer('valor').notNull(),
    data: integer('data', { mode: 'timestamp_ms' }).notNull(),
    // Dia da compra original, quando o banco informa; `data` pode ser a da cobrança.
    dataCompra: integer('data_compra', { mode: 'timestamp_ms' }),
    parcelaNumero: integer('parcela_numero').notNull().default(1),
    parcelasTotal: integer('parcelas_total').notNull().default(1),
    decisao: text('decisao', {
      enum: ['LIGADO', 'CRIADO', 'PENDENTE', 'IGNORADO', 'EXCLUIDO'],
    }).notNull(),
    compraId: text('compra_id').references(() => compras.id),
    numeroParcela: integer('numero_parcela'),
    criadoEm: integer('criado_em', { mode: 'timestamp_ms' }).notNull(),
    decididoEm: integer('decidido_em', { mode: 'timestamp_ms' }),
    // Só em `OPEN_FINANCE` (feature 005). As ligações ficam NULL ao desconectar.
    contaExternaId: text('conta_externa_id').references(() => contasExternas.id),
    sincronizacaoId: text('sincronizacao_id').references(() => sincronizacoes.id),
    situacaoBanco: text('situacao_banco', { enum: ['PENDENTE', 'CONFIRMADO'] }),
    ausencias: integer('ausencias').notNull().default(0),
    ausenteDesde: integer('ausente_desde', { mode: 'timestamp_ms' }),
    // O banco mudou uma compra que o app não pode alterar sozinho: centavos e
    // timestamp em ms, à espera da decisão do usuário.
    mudancaPendente: text('mudanca_pendente', { mode: 'json' }).$type<{
      valor?: number;
      data?: number;
    }>(),
  },
  (t) => [
    uniqueIndex('lancamentos_externos_fonte_chave_unique').on(t.fonte, t.chave),
    index('lancamentos_externos_compra_idx').on(t.compraId),
    index('lancamentos_externos_lote_idx').on(t.loteImportacaoId),
    index('lancamentos_externos_decisao_idx').on(t.decisao),
    index('lancamentos_externos_conta_idx').on(t.contaExternaId),
    index('lancamentos_externos_sincronizacao_idx').on(t.sincronizacaoId),
  ],
);

// Pares que o usuário já disse que NÃO são a mesma compra (feature 004).
// Sempre com compraAId < compraBId.
export const duplicatasDescartadas = sqliteTable(
  'duplicatas_descartadas',
  {
    compraAId: text('compra_a_id')
      .notNull()
      .references(() => compras.id),
    compraBId: text('compra_b_id')
      .notNull()
      .references(() => compras.id),
    criadoEm: integer('criado_em', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.compraAId, t.compraBId] })],
);
