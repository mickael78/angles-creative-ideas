// Step 4a "hello" version: proves the Worker, the static page and the Durable Object all work locally.
import { DurableObject } from 'cloudflare:workers';

// The "tally book": one instance keeps a counter in its own private SQLite database.
export class Limiter extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS hello (id INTEGER PRIMARY KEY, hits INTEGER NOT NULL)');
    this.sql.exec('INSERT OR IGNORE INTO hello (id, hits) VALUES (1, 0)');
  }

  ping() {
    this.sql.exec('UPDATE hello SET hits = hits + 1 WHERE id = 1');
    return this.sql.exec('SELECT hits FROM hello WHERE id = 1').one().hits;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/ping') {
      const stub = env.LIMITER.get(env.LIMITER.idFromName('hello'));
      const hits = await stub.ping();
      return Response.json({ ok: true, message: 'The Worker and the Durable Object are working.', hits });
    }

    return Response.json({ error: 'Not found' }, { status: 404 });
  },
};
