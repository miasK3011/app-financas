import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { drizzle } from 'drizzle-orm/expo-sqlite';

import * as schema from '@/db/schema';

type SqlValue = string | number | null;
type Statement = {
  all(...params: SqlValue[]): unknown[];
  run(...params: SqlValue[]): { changes: number; lastInsertRowid: number };
  setReturnArrays(enabled: boolean): void;
};

/** O do celular aceita bem menos parâmetros por comando que o do Node. */
const MAX_PARAMS = 32_766;

/**
 * SQLite de verdade em memória, com as migrations do app, atrás da mesma
 * interface do expo-sqlite — testa repositórios sem aparelho. Usa o módulo
 * `node:sqlite`, então não acrescenta dependência ao projeto.
 */
export function createMemoryDb() {
  // `getBuiltinModule` porque o Jest não resolve `node:sqlite` por import.
  const { DatabaseSync } = (
    process as unknown as {
      getBuiltinModule(id: string): {
        DatabaseSync: new (...args: unknown[]) => {
          exec(sql: string): void;
          prepare(sql: string): Statement;
        };
      };
    }
  ).getBuiltinModule('node:sqlite');
  // O app não ativa `foreign_keys`; o teste reproduz isso.
  const sqlite = new DatabaseSync(':memory:', { enableForeignKeyConstraints: false });

  const folder = join(__dirname, '../../src/db/migrations');
  for (const file of readdirSync(folder)
    .filter((name) => name.endsWith('.sql'))
    .sort()) {
    sqlite.exec(readFileSync(join(folder, file), 'utf8'));
  }

  const client = {
    prepareSync(sql: string) {
      const statement = sqlite.prepare(sql);
      const query = (params: SqlValue[], asArrays: boolean) => {
        statement.setReturnArrays(asArrays);
        const rows = statement.all(...params);
        return { getAllSync: () => rows, getFirstSync: () => rows[0] ?? null };
      };
      return {
        executeSync(params: SqlValue[]) {
          if (params.length > MAX_PARAMS) throw new Error('too many SQL variables');
          if (!/^\s*select/i.test(sql)) {
            const { changes, lastInsertRowid } = statement.run(...params);
            return { changes, lastInsertRowId: lastInsertRowid };
          }
          return query(params, false);
        },
        executeForRawResultSync: (params: SqlValue[]) => query(params, true),
      };
    },
  };
  return drizzle(client as unknown as Parameters<typeof drizzle>[0], { schema });
}
