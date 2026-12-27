/** O que o servidor devolve ao app — specs/005-.../contracts/server-api.md. */
export type ConnectionStatus =
  'OK' | 'ATUALIZANDO' | 'AUTORIZACAO_VENCIDA' | 'ACAO_NECESSARIA' | 'ERRO_NO_BANCO';

export type Connection = {
  itemId: string;
  instituicao: string;
  situacao: ConnectionStatus;
  autorizacaoVenceEm: string | null;
  contas: BankAccount[];
};

export type BankAccount = {
  id: string;
  tipo: 'CARTAO' | 'CONTA';
  nome: string;
  /** 4 últimos dígitos do cartão. Sempre `null` em conta corrente. */
  final: string | null;
};

export type BankTransaction = {
  id: string;
  providerId: string | null;
  data: string;
  dataCompra: string | null;
  descricao: string;
  /** Centavos de real, positivo = gasto no cartão. `null` = sem valor em reais. */
  valor: number | null;
  situacao: 'PENDENTE' | 'CONFIRMADO';
  tipo: 'PAGAMENTO_FATURA' | 'ESTORNO' | 'OUTRO';
  parcela: { numero: number; total: number } | null;
};

export type TransactionPage = { itens: BankTransaction[]; proximo: string | null };

export type ErrorCode =
  | 'CHAVE_RECUSADA'
  | 'NAO_ENCONTRADO'
  | 'METODO_INVALIDO'
  | 'PEDIDO_INVALIDO'
  | 'AGUARDE'
  | 'PLUGGY_CREDENCIAL'
  | 'PLUGGY_FORA'
  | 'SERVIDOR_INCOMPLETO';
