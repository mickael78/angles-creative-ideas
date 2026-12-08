# Operating notes

Practical notes for running Angles after it is live: what the numbers mean, where to look when something goes wrong, and how to rotate a key. Nothing in here is secret.

## What lives where

| Thing | Where |
|---|---|
| The tool | https://angles.mihai-pintilie.workers.dev (Cloudflare Worker named `angles`) |
| The code | https://github.com/mickael78/angles-creative-ideas (deploys automatically when `main` changes) |
| Runtime secrets | Cloudflare dashboard: Workers and Pages, `angles`, Settings, **Variables and Secrets** |
| Build settings and build token | Cloudflare dashboard: Workers and Pages, `angles`, Settings, **Builds** |
| Visitor counters | A Durable Object named `Limiter` (SQLite inside Cloudflare, created by the migration in `wrangler.jsonc`) |
| Private notes and screenshots | `z-mp/` on the owner's computer, ignored by Git, never published |

Build variables and runtime secrets are different things. The four secrets (`GEMINI_API_KEY`, `GROQ_API_KEY`, `IP_HASH_SECRET`, `OWNER_TOKEN`) must be **runtime** secrets. If they are only build variables, the site answers "The tool is not set up correctly right now".

## The numbers

| Limit | Value | Reset |
|---|---|---|
| Tries per visitor | 5 per day (`DAILY_TRIES`) | Midnight UTC |
| Site-wide AI requests | 400 per day (`GLOBAL_DAILY_REQUESTS`); failed requests count too | Midnight UTC |
| Gemini 3.1 Flash Lite (free) | 500 requests per day, 15 per minute | Midnight US Pacific |
| Gemini 3.5 Flash Lite (free) | 500 requests per day (its own allowance) | Midnight US Pacific |
| Groq gpt-oss-120b (free) | 1,000 requests and 200,000 tokens per day, 8,000 tokens per minute | Daily and per minute |
| Time per model / per request | 45 s / 90 s | |

One try costs about 5,000 to 6,500 tokens on Groq, so Groq can answer roughly one request a minute. It is the last link of the chain, used when Google times out or fails.

## Reading the logs

Cloudflare dashboard: **Observability, Logs**. At the top, next to the word "Logs", is a dropdown that defaults to **HTTP requests**. Change it to **Workers** and look at the `angles` service.

- **Workers** shows only our own lines, one per request that reached the AI: `status`, `owner`, `requests` (how many AI requests were really sent) and `attempts` (provider, model, outcome, milliseconds for each model tried). They never contain a topic, a visitor address or a key. Cloudflare's automatic per-request logs are switched off in `wrangler.jsonc` on purpose. Each entry also carries Cloudflare's own tags (a request id, a ray id, the script version, and the method and path of the request). An expanded live entry was checked on 2026-12-08: it contains no request headers, no visitor address, no query string and no topic.
- **HTTP requests** is Cloudflare's own edge log of visits to every domain on the account. It belongs to Cloudflare and is visible to the account owner only. It includes visitor details, which is why the page's privacy note says the host keeps its own access logs.
- Retention is set by Cloudflare (about 7 days on the free plan).

Outcomes you may see in `attempts`:

| Outcome | Meaning |
|---|---|
| `ok` | The model answered and the answer passed validation |
| `too_vague` | The model said the topic is not specific enough (the visitor's try is refunded) |
| `invalid:<reason> (<detail>)` | The answer failed validation: wrong count, wrong lens, a missing field (the detail names the field and card number), or it repeated the instructions |
| `http:<code>` | The provider returned an error (503 is "high demand", 429 is a rate limit, 404 an unknown model) |
| `timeout` | No answer within 45 seconds. The provider's other models are skipped. |
| `truncated`, `empty`, `network` | The reply was cut off, empty, or the connection failed |
| `no_key` | The key for that provider is not set |
| `skipped`, `budget` | Not tried: the provider had just timed out, or the 90 seconds were used up |

## When something looks wrong

| Symptom | Look at | Likely cause |
|---|---|---|
| Visitors see "The AI services are busy" | Logs, Workers: the `attempts` of the last requests | A slow or overloaded Google spell and an exhausted or rate-limited Groq. Try again later. |
| Visitors see "daily capacity" | Logs, `requests` over the day | The site-wide cap was reached. Raising `GLOBAL_DAILY_REQUESTS` helps only until Gemini's own 500 per model per day is used. |
| "The tool is not set up correctly" | Settings, Variables and Secrets | `IP_HASH_SECRET` (or another secret) is missing at runtime |
| Everyone shares one counter | `CF-Connecting-IP` | Only happens locally; on Cloudflare the header is always set and cannot be forged |
| Many `invalid:` lines | The detail in brackets | The model is drifting from the output format; consider tightening the prompt |

## Using owner mode

Open the site once with `#owner=<your OWNER_TOKEN>` at the end of the address. The browser stores it and removes it from the address bar; the page then shows "Owner mode". It skips your per-visitor limit but never the site-wide cap. Five wrong tokens from one visitor lock out token checks for that visitor for the day. To stop using it in a browser, clear the site's data in that browser.

## Rotating a key, or when one leaks

Treat a leaked key as compromised, even if it was only exposed briefly: **revoke first, clean up second.**

1. **Gemini:** create a new key in Google AI Studio (same project, billing stays off), put it in Cloudflare as the runtime secret `GEMINI_API_KEY`, then delete the old key in AI Studio.
2. **Groq:** same steps with `GROQ_API_KEY` in the Groq console.
3. **`IP_HASH_SECRET`:** replace it with a new random value (64 hex characters). The only effect is that today's visitor counters start over.
4. **`OWNER_TOKEN`:** replace it with a new random value of at least 32 characters, then rebuild your owner address.
5. **If a secret ever reaches GitHub,** deleting the file does not remove it from history. Revoke the key at the provider immediately. GitHub's secret scanning and push protection are on for this repository as a safety net, not a replacement for care.
6. **After any change** to a secret, check `/api/status` on the live site and run one real request.

## The build token

The Worker is built and deployed by Cloudflare using an API token named **angles build token**, restricted to Workers Scripts (edit), Account Settings (read), User Details (read) and Memberships (read). **It expires on 8 December 2027.** Before that date, open your profile, API Tokens, edit the token and extend the expiry. Keep exactly those four permissions: builds fail after expiry, and a broader token puts the account's domains at risk.

## Changing the prompt, the angle types or the models

1. Edit the files in `prompts/` (or change `PROVIDER_CHAIN` as a Worker variable to switch models without touching code).
2. Run `npm test`.
3. Try real topics locally with `node --env-file=.env scripts/test-prompt.mjs --provider gemini --model gemini-3.1-flash-lite --topic "your topic"` and read the saved result. Judge cards by one question: would an ordinary business owner think "I could do that, I always felt that"?
4. Commit and push. Cloudflare redeploys within about a minute.

Free model names change. `node --env-file=.env scripts/list-models.mjs` lists what the keys can use today.

## Developer notes (Windows with OneDrive)

- Git's history can be kept outside OneDrive with `git init --separate-git-dir <folder outside OneDrive>`, which avoids sync damage to the hidden Git folder.
- npm replaces a `node_modules` junction with a real folder on every install. After any `npm install`, run `powershell -File scripts/relink-node-modules.ps1` to move it back outside OneDrive. The real folder must itself be named `node_modules`.
- `wrangler dev` loads `.env` automatically; no separate `.dev.vars` is needed.
- Stop local servers when finished: `wrangler dev` leaves its runtime process running on port 8787.
