// The "tally book": a Durable Object (a small, reliable, single-threaded memory with its own SQLite database).
// It handles one request at a time, so two visitors arriving at the same moment can never be miscounted.
//
// It keeps four small tables, and only for today:
//   tries           how many tries each (hashed) visitor has used
//   refunds         how many tries each visitor has been given back (capped, so refunds cannot be farmed)
//   global_requests how many requests the whole site has sent (or reserved) with AI providers
//   owner_failures  how many owner-token attempts each visitor has made without success
// Days before today are deleted on the next request, so the database never grows.
import { DurableObject } from 'cloudflare:workers';

export class Limiter extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    for (const table of ['tries', 'refunds', 'owner_failures']) {
      this.sql.exec(`CREATE TABLE IF NOT EXISTS ${table} (day TEXT NOT NULL, key TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (day, key))`);
    }
    this.sql.exec('CREATE TABLE IF NOT EXISTS global_requests (day TEXT PRIMARY KEY, count INTEGER NOT NULL)');
  }

  #prune(day) {
    for (const table of ['tries', 'refunds', 'owner_failures', 'global_requests']) this.sql.exec(`DELETE FROM ${table} WHERE day < ?`, day);
  }

  #count(table, day, key) {
    return this.sql.exec(`SELECT count FROM ${table} WHERE day = ? AND key = ?`, day, key).toArray()[0]?.count ?? 0;
  }

  #bump(table, day, key, by = 1) {
    this.sql.exec(
      `INSERT INTO ${table} (day, key, count) VALUES (?, ?, ?) ON CONFLICT (day, key) DO UPDATE SET count = MAX(count + excluded.count, 0)`,
      day,
      key,
      by
    );
  }

  #globalUsed(day) {
    return this.sql.exec('SELECT count FROM global_requests WHERE day = ?', day).toArray()[0]?.count ?? 0;
  }

  #addGlobal(day, by) {
    this.sql.exec(
      'INSERT INTO global_requests (day, count) VALUES (?, ?) ON CONFLICT (day) DO UPDATE SET count = MAX(count + excluded.count, 0)',
      day,
      Math.max(by, 0)
    );
  }

  // How many tries are left for this visitor today (read only).
  remaining(day, key, max) {
    return Math.max(0, max - this.#count('tries', day, key));
  }

  // Is there room in the site-wide cap for `reserve` more AI requests?
  globalOpen(day, globalMax, reserve = 1) {
    this.#prune(day);
    return this.#globalUsed(day) + reserve <= globalMax;
  }

  // Uses one try and reserves `reserve` AI requests in the site-wide cap, all in one step.
  // Returns { allowed: true, remaining } or { allowed: false, reason: 'global' | 'visitor', remaining }.
  use(day, key, max, globalMax, reserve) {
    this.#prune(day);
    const before = this.remaining(day, key, max);
    if (this.#globalUsed(day) + reserve > globalMax) return { allowed: false, reason: 'global', remaining: before };
    if (before <= 0) return { allowed: false, reason: 'visitor', remaining: 0 };
    this.#bump('tries', day, key);
    this.#addGlobal(day, reserve);
    return { allowed: true, remaining: before - 1 };
  }

  // The owner has no per-visitor limit but still shares the site-wide cap.
  reserveGlobal(day, globalMax, reserve) {
    this.#prune(day);
    if (this.#globalUsed(day) + reserve > globalMax) return false;
    this.#addGlobal(day, reserve);
    return true;
  }

  // After the AI calls: replaces the reservation with the number of requests really sent.
  // If the request was cancelled before this ran, the full reservation simply stays counted.
  settle(day, reserved, actual) {
    const delta = actual - reserved;
    if (!Number.isInteger(delta) || delta === 0) return;
    this.sql.exec('UPDATE global_requests SET count = MAX(count + ?, 0) WHERE day = ?', delta, day);
  }

  // Gives one try back (the answer failed, or the topic was too vague), at most maxRefunds times per visitor per day.
  refund(day, key, max, maxRefunds) {
    if (this.#count('refunds', day, key) >= maxRefunds) return { refunded: false, remaining: this.remaining(day, key, max) };
    this.#bump('refunds', day, key);
    this.#bump('tries', day, key, -1);
    return { refunded: true, remaining: this.remaining(day, key, max) };
  }

  // An owner-token attempt is counted BEFORE the token is checked, so parallel guesses cannot slip past the limit.
  // Returns false when this visitor has used up their attempts today.
  ownerAttempt(day, key, maxFailures) {
    if (this.#count('owner_failures', day, key) >= maxFailures) return false;
    this.#bump('owner_failures', day, key);
    return true;
  }

  // The token was right: that attempt does not count as a failure.
  ownerSuccess(day, key) {
    this.#bump('owner_failures', day, key, -1);
  }
}
