// The "tally book": a Durable Object (a small, reliable, single-threaded memory with its own SQLite database).
// It handles one request at a time, so two visitors arriving at the same moment can never be miscounted.
//
// It keeps three small tables, and only for today:
//   tries           how many tries each (hashed) visitor has used
//   global_requests how many requests the whole site has sent to AI providers
//   owner_failures  how many wrong owner tokens each (hashed) visitor has sent
// Days before today are deleted on the next request, so the database never grows.
import { DurableObject } from 'cloudflare:workers';

export class Limiter extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS tries (day TEXT NOT NULL, key TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (day, key))');
    this.sql.exec('CREATE TABLE IF NOT EXISTS global_requests (day TEXT PRIMARY KEY, count INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS owner_failures (day TEXT NOT NULL, key TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (day, key))');
  }

  #prune(day) {
    for (const table of ['tries', 'global_requests', 'owner_failures']) this.sql.exec(`DELETE FROM ${table} WHERE day < ?`, day);
  }

  #globalUsed(day) {
    return this.sql.exec('SELECT count FROM global_requests WHERE day = ?', day).toArray()[0]?.count ?? 0;
  }

  // How many tries are left for this visitor today (read only).
  remaining(day, key, max) {
    const row = this.sql.exec('SELECT count FROM tries WHERE day = ? AND key = ?', day, key).toArray()[0];
    return Math.max(0, max - (row?.count ?? 0));
  }

  // Is the site as a whole still under its daily cap for AI requests?
  globalOpen(day, globalMax) {
    this.#prune(day);
    return this.#globalUsed(day) < globalMax;
  }

  // Uses one try if the site is under its cap and the visitor has any left.
  // Returns { allowed, remaining } or { allowed: false, reason: 'global' | 'visitor', remaining }.
  use(day, key, max, globalMax) {
    this.#prune(day);
    const before = this.remaining(day, key, max);
    if (this.#globalUsed(day) >= globalMax) return { allowed: false, reason: 'global', remaining: before };
    if (before <= 0) return { allowed: false, reason: 'visitor', remaining: 0 };
    this.sql.exec(
      'INSERT INTO tries (day, key, count) VALUES (?, ?, 1) ON CONFLICT (day, key) DO UPDATE SET count = count + 1',
      day,
      key
    );
    return { allowed: true, remaining: before - 1 };
  }

  // Gives one try back (the answer failed, or the topic was too vague).
  refund(day, key, max) {
    this.sql.exec('UPDATE tries SET count = MAX(count - 1, 0) WHERE day = ? AND key = ?', day, key);
    return { remaining: this.remaining(day, key, max) };
  }

  // Adds requests that were really sent to AI providers to the site-wide daily count. These are never refunded.
  addRequests(day, count) {
    if (!Number.isInteger(count) || count <= 0) return;
    this.sql.exec(
      'INSERT INTO global_requests (day, count) VALUES (?, ?) ON CONFLICT (day) DO UPDATE SET count = count + excluded.count',
      day,
      count
    );
  }

  // Wrong owner tokens: after maxFailures from one visitor today, their owner tokens are ignored.
  ownerBlocked(day, key, maxFailures) {
    const row = this.sql.exec('SELECT count FROM owner_failures WHERE day = ? AND key = ?', day, key).toArray()[0];
    return (row?.count ?? 0) >= maxFailures;
  }

  recordOwnerFailure(day, key) {
    this.sql.exec(
      'INSERT INTO owner_failures (day, key, count) VALUES (?, ?, 1) ON CONFLICT (day, key) DO UPDATE SET count = count + 1',
      day,
      key
    );
  }
}
