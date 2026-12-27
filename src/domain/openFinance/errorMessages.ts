import type { ConnectionStatus, ErrorCode } from './types';

export type SyncErrorCode =
  | ErrorCode
  | Exclude<ConnectionStatus, 'OK'>
  /** Sem internet, tempo esgotado ou endereço que não responde. */
  | 'SERVIDOR_FORA'
  /** Respondeu algo que não é o servidor do app. */
  | 'RESPOSTA_INVALIDA';

export type SyncErrorInfo = {
  titulo: string;
  comoResolver: string;
  /** Onde o problema se resolve; `null` = é só esperar ou tentar de novo. */
  abrir: 'GUIA' | 'PLUGGY' | 'SERVIDOR' | null;
  /** Vale para todos os bancos, não só para um. */
  doServidor: boolean;
};

const MESSAGES: Record<SyncErrorCode, SyncErrorInfo> = {
  SERVIDOR_FORA: {
    titulo: 'Não foi possível falar com o servidor',
    comoResolver: 'Confira a internet e o endereço do servidor. O app tenta de novo ao abrir.',
    abrir: 'SERVIDOR',
    doServidor: true,
  },
  RESPOSTA_INVALIDA: {
    titulo: 'O endereço não é do servidor do app',
    comoResolver: 'Confira o endereço que a Cloudflare mostrou ao publicar.',
    abrir: 'SERVIDOR',
    doServidor: true,
  },
  CHAVE_RECUSADA: {
    titulo: 'O servidor recusou a chave do app',
    comoResolver: 'Copie a chave de novo e troque o segredo APP_TOKEN na Cloudflare.',
    abrir: 'SERVIDOR',
    doServidor: true,
  },
  SERVIDOR_INCOMPLETO: {
    titulo: 'Falta configurar o servidor',
    comoResolver: 'Algum dos três segredos não foi preenchido na Cloudflare.',
    abrir: 'GUIA',
    doServidor: true,
  },
  PLUGGY_CREDENCIAL: {
    titulo: 'A Pluggy recusou a senha do servidor',
    comoResolver:
      'Ela vence a cada 180 dias. Gere outra na Pluggy e troque na Cloudflare. Não precisa mudar nada no app.',
    abrir: 'GUIA',
    doServidor: true,
  },
  PLUGGY_FORA: {
    titulo: 'A Pluggy está fora do ar',
    comoResolver: 'Não é preciso fazer nada. O app tenta de novo ao abrir.',
    abrir: null,
    doServidor: true,
  },
  AGUARDE: {
    titulo: 'Muitas consultas seguidas',
    comoResolver: 'Espere um minuto e tente de novo.',
    abrir: null,
    doServidor: true,
  },
  METODO_INVALIDO: {
    titulo: 'O servidor está em outra versão',
    comoResolver: 'Publique o servidor de novo com a versão mais recente.',
    abrir: 'GUIA',
    doServidor: true,
  },
  PEDIDO_INVALIDO: {
    titulo: 'O servidor está em outra versão',
    comoResolver: 'Publique o servidor de novo com a versão mais recente.',
    abrir: 'GUIA',
    doServidor: true,
  },
  NAO_ENCONTRADO: {
    titulo: 'A Pluggy não encontrou este banco',
    comoResolver:
      'O código pode ter mudado ou não estar liberado em Acesso à API. Adicione o banco de novo com o código atual; os cartões associados são mantidos.',
    abrir: 'PLUGGY',
    doServidor: false,
  },
  AUTORIZACAO_VENCIDA: {
    titulo: 'A autorização venceu',
    comoResolver: 'Renove no Pluggy Passport e sincronize de novo. Suas compras continuam aqui.',
    abrir: 'PLUGGY',
    doServidor: false,
  },
  ACAO_NECESSARIA: {
    titulo: 'O banco pede uma ação sua',
    comoResolver: 'Abra o Pluggy Passport, siga o que ele pedir e sincronize de novo.',
    abrir: 'PLUGGY',
    doServidor: false,
  },
  ERRO_NO_BANCO: {
    titulo: 'O banco não respondeu à Pluggy',
    comoResolver: 'Costuma se resolver sozinho. O app tenta de novo ao abrir.',
    abrir: null,
    doServidor: false,
  },
  ATUALIZANDO: {
    titulo: 'A Pluggy está atualizando este banco',
    comoResolver: 'Tente de novo em alguns minutos.',
    abrir: null,
    doServidor: false,
  },
};

const UNKNOWN: SyncErrorInfo = {
  titulo: 'Não foi possível sincronizar',
  comoResolver: 'Nada foi alterado. Tente de novo.',
  abrir: null,
  doServidor: false,
};

/** FR-042: o que houve e o que fazer. O código vem do banco de dados, por isso `string`. */
export function describeSyncError(code: string): SyncErrorInfo {
  return (MESSAGES as Record<string, SyncErrorInfo>)[code] ?? UNKNOWN;
}
