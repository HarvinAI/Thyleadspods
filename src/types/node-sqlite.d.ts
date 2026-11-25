declare module "node:sqlite" {
  type SQLValue = null | number | bigint | string | Uint8Array;
  export interface StatementSync {
    all(...params: unknown[]): unknown[];
    get(...params: unknown[]): unknown;
    run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
    iterate(...params: unknown[]): IterableIterator<unknown>;
  }
  export interface FunctionOptions { deterministic?: boolean; directOnly?: boolean; useBigIntArguments?: boolean; varargs?: boolean }
  export class DatabaseSync {
    constructor(path: string, options?: { open?: boolean; readOnly?: boolean; enableForeignKeyConstraints?: boolean; timeout?: number });
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
    function(name: string, options: FunctionOptions, fn: (...args: SQLValue[]) => SQLValue): void;
    function(name: string, fn: (...args: SQLValue[]) => SQLValue): void;
    close(): void;
  }
}
