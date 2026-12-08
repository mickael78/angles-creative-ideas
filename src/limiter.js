// The "tally book": a Durable Object (a small, reliable, single-threaded memory with its own SQLite database).
// It counts how many tries each visitor key has used on each day. Because it handles one request at a time,
// two visitors arriving at the same moment can never be miscounted.
import { DurableObject } from 'cloudflare:workers';

export class Limiter extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS tries (day TEXT NOT NULL, key TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (day, key))'
    );
  }

  // How many tries are left for this key today (read only).
  remaining(day, key, max) {
    const row = this.sql.exec('SELECT count FROM tries WHERE day = ? AND key = ?', day, key).toArray()[0];
    return Math.max(0, max - (row?.count ?? 0));
  }

  // Uses one try if any is left. Returns whether it was allowed and how many remain.
  use(day, key, max) {
    const before = this.remaining(day, key, max);
    if (before <= 0) return { allowed: false, remaining: 0 };
    this.sql.exec(
      'INSERT INTO tries (day, key, count) VALUES (?, ?, 1) ON CONFLICT (day, key) DO UPDATE SET count = count + 1',
      day,
      key
    );
    return { allowed: true, remaining: before - 1 };
  }

  // Gives one try back (the answer failed, or the topic was too vague). Never goes below zero used.
  refund(day, key, max) {
    this.sql.exec('UPDATE tries SET count = MAX(count - 1, 0) WHERE day = ? AND key = ?', day, key);
    return { remaining: this.remaining(day, key, max) };
  }
}
