import { DB, open, QueryResult, Scalar, SQLBatchTuple } from '@op-engineering/op-sqlite';

export interface DatabaseExecutor {
  execute: (query: string, params?: Scalar[]) => Promise<QueryResult>;
  executeBatch: (commands: SQLBatchTuple[]) => Promise<{ rowsAffected?: number }>;
  transaction: (
    fn: (tx: {
      execute: (query: string, params?: Scalar[]) => Promise<QueryResult>;
    }) => Promise<void>,
  ) => Promise<void>;
}

let dbInstance: DB | null = null;

export function getDatabase(): DatabaseExecutor {
  if (!dbInstance) {
    dbInstance = open({ name: 'logi_music.db' });
  }
  return dbInstance;
}

