import type { DatabaseSync, SQLInputValue, SQLOutputValue, StatementResultingChanges } from "node:sqlite";

type Row = Record<string, SQLOutputValue>;

// The ledger uses a synchronous unit of work: no continuation can interleave
// another request between reconciliation, mutation and commit.
export interface AppDatabase {
  readonly dialect?: "postgres";
  prepare(sql: string): {
    get(...params: SQLInputValue[]): Row | undefined;
    all(...params: SQLInputValue[]): Row[];
    run(...params: SQLInputValue[]): StatementResultingChanges;
  };
  exec: DatabaseSync["exec"];
}
