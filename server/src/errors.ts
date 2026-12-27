import type { ErrorCode } from './contract.ts';

const HTTP_STATUS: Record<ErrorCode, number> = {
  CHAVE_RECUSADA: 401,
  NAO_ENCONTRADO: 404,
  METODO_INVALIDO: 405,
  PEDIDO_INVALIDO: 400,
  AGUARDE: 429,
  PLUGGY_CREDENCIAL: 502,
  PLUGGY_FORA: 502,
  SERVIDOR_INCOMPLETO: 503,
};

/** Só o código sai do servidor: mensagens da Pluggy podem conter dados. */
export class ApiError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode) {
    super(code);
    this.code = code;
  }

  get status(): number {
    return HTTP_STATUS[this.code];
  }
}
