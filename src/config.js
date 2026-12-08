// Settings that can change without touching the logic.

// Tried in this order; the next one is used only if the previous fails.
// Override without a code change by setting PROVIDER_CHAIN, e.g. "gemini:gemini-3.1-flash-lite,groq:openai/gpt-oss-120b".
export const DEFAULT_CHAIN = [
  { provider: 'gemini', model: 'gemini-3.1-flash-lite' },
  { provider: 'gemini', model: 'gemini-3.5-flash-lite' },
  { provider: 'groq', model: 'openai/gpt-oss-120b' },
];

// Normal answers take 8 to 20 seconds, but Google's free tier has slow spells of 50 to 90 seconds, and Romanian
// answers are longer. The total stays under Cloudflare's own limit of about 100 seconds for a waiting browser request.
export const PER_PROVIDER_TIMEOUT_MS = 45_000;
export const TOTAL_BUDGET_MS = 90_000;
export const MIN_ATTEMPT_MS = 5_000; // not worth starting another provider with less time than this left

export const KNOWN_PROVIDERS = ['gemini', 'groq'];
export const DEFAULT_DAILY_TRIES = 5;
// Requests to AI providers per day for the whole site (failed ones included). Gemini's free limit is 500 per model per day.
export const DEFAULT_GLOBAL_DAILY_REQUESTS = 400;
// After this many wrong owner tokens from one visitor in a day, owner tokens from them are ignored.
export const OWNER_MAX_FAILURES = 5;
// Tries given back to one visitor per day (vague topics, AI outages). Beyond this a refused request uses the try,
// so nobody can loop requests that cost AI quota but never count against them.
export const MAX_REFUNDS_PER_DAY = 3;

// "provider:model,provider:model" -> [{ provider, model }], or null if anything in it is invalid.
export function parseChain(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  const chain = [];
  for (const part of text.split(',')) {
    const colon = part.indexOf(':');
    if (colon === -1) return null;
    const provider = part.slice(0, colon).trim();
    const model = part.slice(colon + 1).trim();
    if (!KNOWN_PROVIDERS.includes(provider) || !/^[A-Za-z0-9._/-]{1,80}$/.test(model)) return null;
    chain.push({ provider, model });
  }
  return chain;
}

export function getChain(env) {
  return parseChain(env.PROVIDER_CHAIN) ?? DEFAULT_CHAIN;
}

// Whole number from 1 to 1000, otherwise the default.
export function getDailyTries(env) {
  const n = Number(env.DAILY_TRIES);
  return Number.isInteger(n) && n >= 1 && n <= 1000 ? n : DEFAULT_DAILY_TRIES;
}

// Whole number from 1 to 100000, otherwise the default.
export function getGlobalDailyRequests(env) {
  const n = Number(env.GLOBAL_DAILY_REQUESTS);
  return Number.isInteger(n) && n >= 1 && n <= 100_000 ? n : DEFAULT_GLOBAL_DAILY_REQUESTS;
}
