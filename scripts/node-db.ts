/** Minimal expo-sqlite async API over node:sqlite, shared by the check scripts. */
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';

type P = (string | number | null)[] | Record<string, string | number | null>;
const norm = (args: unknown[]): P => (args.length === 1 && typeof args[0] === 'object' && args[0] !== null ? (args[0] as P) : (args as P));

export class NodeDb {
  constructor(private readonly db: DatabaseSync) {}
  async execAsync(sql: string) { this.db.exec(sql); }
  private stmt(sql: string, args: unknown[]) {
    const p = norm(args);
    return { s: this.db.prepare(sql), p };
  }
  async runAsync(sql: string, ...args: unknown[]) {
    const { s, p } = this.stmt(sql, args);
    const r = Array.isArray(p) ? s.run(...p) : s.run(p);
    return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
  }
  async getFirstAsync<T>(sql: string, ...args: unknown[]) {
    const { s, p } = this.stmt(sql, args);
    return ((Array.isArray(p) ? s.get(...p) : s.get(p)) ?? null) as T | null;
  }
  async getAllAsync<T>(sql: string, ...args: unknown[]) {
    const { s, p } = this.stmt(sql, args);
    return (Array.isArray(p) ? s.all(...p) : s.all(p)) as T[];
  }
  private depth = 0;
  async withTransactionAsync(task: () => Promise<void>) {
    // expo-sqlite does not support nesting either; mirror that so we catch it.
    assert.equal(this.depth, 0, 'nested transaction');
    this.depth += 1;
    this.db.exec('BEGIN');
    try { await task(); this.db.exec('COMMIT'); } catch (e) { this.db.exec('ROLLBACK'); throw e; } finally { this.depth -= 1; }
  }
}

