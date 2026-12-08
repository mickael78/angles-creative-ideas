# Angles

**Describe what you want to promote. Get 18 distinct marketing angles, each with a headline, a target audience, a low-cost way to run it, and the doubt it answers.**

Live tool: https://angles.mihai-pintilie.workers.dev

Angles is a small, free web tool for people who think their business is boring and have no marketing agency. You type what you want to promote (a bakery, a hotel next to a train station, a pair of shoes on a classified-ads site) and it returns 18 marketing angles, one for each angle type, written to give an ordinary owner the spark of "I could actually do that this week".

It is also a portfolio project: it runs entirely on free tiers (Cloudflare Workers and free AI model APIs), with no card on file anywhere, and it is built to survive being public.

## What you get

For every request, 18 cards. Each card has:

| Field | What it is |
|---|---|
| Name and angle type | A short name, plus one of 18 types: Benefit-led, Pain point, Objection flip, Audience niche, Moment, Emotion, Social proof, Proof test, Local pride, Story, Offer or bundle, Honest urgency, Contrast, Surprise use, Playful, Identity, Trend or season, Positive contrarian |
| Headline | A ready-to-use line |
| The idea | The promise, in a longer sentence |
| Who it's for | The audience and why they care |
| Format | A concrete, low-cost way to start this week (a sign, a phone video, a listing title, a chalkboard) |
| Objection and proof | A real customer doubt, what to show, and what to confirm first |

Four optional dropdowns steer the result: the goal, who to reach, **where it will appear** (an online listing, a social post, a sign, a paid ad, an email...), and the brand voice. Results can be copied card by card, copied all at once, or downloaded as Markdown. The cards follow the language of the topic you type.

The AI is told never to invent facts about your business. Where it needs one, it writes a placeholder such as `[year]` or `[reason for selling]` for you to fill in. Everything it writes is a starting point, not a finished campaign: check every claim before you use it.

## How it works

```
Browser                 Cloudflare Worker                       AI providers (free tiers)
  page  --POST-->  checks the request, hashes the visitor,  -->  Gemini 3.1 Flash Lite
  (public/)        counts tries, builds the prompt,              then Gemini 3.5 Flash Lite
                   calls the AI, validates the answer            then Groq gpt-oss-120b
                        |
                  Durable Object (SQLite): per-visitor tries,
                  site-wide daily cap, owner lockout
```

- **Static page** in `public/`: plain HTML, CSS and JavaScript, no framework. All the visual styling is in one file, `public/styles.css`. AI text is only ever inserted as plain text, never as HTML.
- **Worker** in `src/`: validates input, protects the quota, talks to the AI providers and checks the answer before anyone sees it.
- **Prompts** in `prompts/`: the 18 angle types (`lenses.json`), the dropdown options (`options.json`), and the instructions sent to the AI (`system-prompt.md`). Visitors send only dropdown ids; the wording that reaches the AI comes from these files.
- **Fallback chain:** each model is tried in order. If Google times out, its other model is skipped and Groq is tried. Each model gets 45 seconds, and the whole request at most 90.

## Safety and limits

- **Keys stay on the server.** They are Worker secrets, never in the page or in this repository.
- **5 tries per visitor per day**, counted with a one-way hash of the visitor's address mixed with the date and a secret (IPv6 is grouped by network). The raw address is not stored by this code and cannot be recovered from the hash, and the hash changes every day.
- **A site-wide cap** on requests to the AI providers protects the free quotas. When it is reached, visitors get a friendly message and no try is charged.
- Obvious junk, vague topics and failed requests do not cost a try (refunds are themselves capped, so they cannot be farmed).
- **Hardening:** strict content-security and other headers, requests from other websites are refused, request size is capped in bytes, the topic is treated as untrusted text, placed between tags in the prompt and never as instructions, and the AI's answer is validated (exact structure, no leaked instructions, trimmed length) before display.
- The topic is sent to the AI provider (Google, or Groq as a backup). Free AI tiers may use submitted text to improve their products, so visitors are told not to enter private information. The site is hosted by Cloudflare, which keeps its own standard access logs.
- An independent code review of this repository found eight issues, all fixed and covered by tests.

## Run it locally

You need Node.js (developed on Node 24) and free API keys from [Google AI Studio](https://aistudio.google.com) and [Groq](https://console.groq.com).

```bash
npm install
cp .env.example .env     # on Windows: copy .env.example .env  (then fill in the values, see below)
npm run dev              # http://localhost:8787
npm test                 # 66 automated tests, no AI calls
```

`.env` is ignored by Git. Locally, every request comes from the same address, so all your test requests share one visitor.

| Setting | Required | Meaning |
|---|---|---|
| `GEMINI_API_KEY` | Yes | Google AI Studio key (free tier, no billing) |
| `GROQ_API_KEY` | Yes | Groq key (free tier) |
| `IP_HASH_SECRET` | Yes | Long random value used to hash visitors. Without it the site refuses to run. |
| `OWNER_TOKEN` | No | At least 32 random characters. Opening the site once with `#owner=<token>` on the address skips the per-visitor limit for you (never the site-wide cap). |
| `DAILY_TRIES` | No | Tries per visitor per day (default 5) |
| `GLOBAL_DAILY_REQUESTS` | No | Site-wide daily cap on AI requests (default 400) |
| `PROVIDER_CHAIN` | No | Models to try in order, for example `gemini:gemini-3.1-flash-lite,groq:openai/gpt-oss-120b` |

Two scripts help when you change the prompt: `node --env-file=.env scripts/list-models.mjs` lists the models your keys can use, and `node --env-file=.env scripts/test-prompt.mjs --provider gemini --model <model> --topic "<topic>"` runs one topic through the real prompt and checks the structure of the answer.

## Deploy on Cloudflare

1. Connect this repository in the Cloudflare dashboard (Workers and Pages, create from a Git repository). The build needs no build command, and the deploy command is `npx wrangler deploy`.
2. Give the build a **least-privilege API token**: Workers Scripts (edit) and Account Settings (read) on your account, plus User Details (read) and Memberships (read). No zone or DNS permissions are needed. Set an expiry and note it.
3. Add `GEMINI_API_KEY`, `GROQ_API_KEY`, `IP_HASH_SECRET` and `OWNER_TOKEN` as **runtime secrets** under the Worker's *Settings, Variables and Secrets*. Secrets added under the *build* settings are not visible to the running site.
4. Keep preview URLs off (`wrangler.jsonc` already does).

The Durable Object that holds the counters is created automatically by the migration in `wrangler.jsonc`.

## Project layout

```
public/    the page: index.html, styles.css, app.js, markdown.js, _headers
src/       the Worker: request handling, limits, AI calls, answer validation
prompts/   angle types, dropdown options, system and user prompt
test/      66 tests (validation, prompts, answer checks, fallback chain, visitor hashing)
scripts/   model listing and prompt testing helpers
docs/      OPERATIONS.md: limits, reading the logs, rotating keys, the build token
SPEC.md    the full specification, decisions and test findings
```

`SPEC.md` is the long version of this README: it records why each decision was made, what was tried, and what the tests found, including a redesign from essay-style "creative angles" to marketing angles after testing with real topics.

## Limits worth knowing

- It runs on free AI tiers. They have daily limits, occasional slow spells (answers can take over a minute) and occasional errors. The fallback chain and the site-wide cap exist because of this.
- Small free models make mistakes. They can sound confident and be wrong, and a few cards in any result are generic. The tool is for sparking ideas, not for publishing text unchecked, and it says so on the page.
- The page itself is in English.

## License

MIT. See [LICENSE](LICENSE).
