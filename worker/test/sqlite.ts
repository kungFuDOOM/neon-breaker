import { DatabaseSync } from 'node:sqlite';
import type { SqlLike } from '../src/store';

/** Adapts node:sqlite to the DO SqlStorage.exec shape so the real SQL runs in tests. */
export function memorySql(): SqlLike {
  const db = new DatabaseSync(':memory:');
  return {
    exec(query: string, ...b: unknown[]) {
      const rows = db.prepare(query).all(...(b as never[])) as Array<Record<string, unknown>>;
      return { toArray: () => rows };
    },
  };
}
