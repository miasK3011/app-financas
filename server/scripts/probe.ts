import { ApiError } from '../src/errors.ts';
import { connectionStatus } from '../src/mapping.ts';
import { nextCursor, PluggyClient, type PluggyTransaction } from '../src/pluggy.ts';
import { summarizeTransactions } from './summarize.ts';

// Sonda (research R10): mostra só a FORMA dos dados. O resultado pode ser
// colado numa conversa; nunca imprima aqui um valor, nome, data ou id.

const DAYS = 180;
const MAX_PAGES = 10;

const MESSAGES: Partial<Record<string, string>> = {
  PLUGGY_CREDENCIAL: 'A Pluggy recusou a credencial. Confira o Client ID e o Client Secret.',
  NAO_ENCONTRADO:
    'Código do banco não encontrado. Confira se a conexão está liberada em "Acesso à API".',
  AGUARDE: 'Muitas consultas. Espere um minuto e tente de novo.',
  PLUGGY_FORA: 'A Pluggy não respondeu. Tente mais tarde.',
};

async function readTransactions(client: PluggyClient, accountId: string, from: string) {
  const transactions: PluggyTransaction[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const { results, next } = await client.listTransactions(accountId, from, cursor);
    transactions.push(...results);
    cursor = nextCursor(next);
    if (!cursor) break;
  }
  return transactions;
}

async function main() {
  const clientId = process.env.PLUGGY_CLIENT_ID;
  const clientSecret = process.env.PLUGGY_CLIENT_SECRET;
  const itemIds = process.argv.slice(2);
  if (!clientId || !clientSecret) {
    console.log('Preencha PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET no arquivo .dev.vars.');
    return;
  }
  if (itemIds.length === 0) {
    console.log('Informe o código do banco: npm run probe -- CODIGO [OUTRO_CODIGO]');
    return;
  }

  const client = new PluggyClient({ clientId, clientSecret });
  const from = new Date(Date.now() - DAYS * 86_400_000).toISOString().slice(0, 10);

  for (const [index, itemId] of itemIds.entries()) {
    console.log(`\n=== Banco ${index + 1} ===`);
    try {
      const item = await client.getItem(encodeURIComponent(itemId.trim()));
      console.log('Situação:', connectionStatus(item));
      console.log('Informa quando a autorização vence:', item.consentExpiresAt ? 'sim' : 'não');

      const accounts = await client.listAccounts(item.id);
      const cards = accounts.filter((account) => account.type === 'CREDIT');
      console.log(`Contas: ${accounts.length}, sendo ${cards.length} de cartão`);
      for (const [cardIndex, card] of cards.entries()) {
        console.log(`\n--- Cartão ${cardIndex + 1} (últimos ${DAYS} dias) ---`);
        const transactions = await readTransactions(client, card.id, from);
        console.log(JSON.stringify(summarizeTransactions(transactions, Date.now()), null, 2));
      }
    } catch (error) {
      const code = error instanceof ApiError ? error.code : 'ERRO_INESPERADO';
      console.log(MESSAGES[code] ?? `Falhou: ${code}`);
      process.exitCode = 1;
    }
  }
}

main();
