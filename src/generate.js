// Runs the provider chain: tries each model once, in order, until one gives a valid answer.
// Every attempt is recorded (never the topic, the prompt or any key).

import { MIN_ATTEMPT_MS, PER_PROVIDER_TIMEOUT_MS, TOTAL_BUDGET_MS } from './config.js';
import { buildPrompts } from './prompt.js';
import { callProvider, ProviderError } from './providers.js';
import { parseModelReply } from './result.js';

// Returns { status: 'ok', angles, model, attempts } | { status: 'too_vague', message, attempts } | { status: 'failed', attempts }.
export async function generateAngles({ input, lenses, options, templates, env, chain, fetchImpl, now = Date.now }) {
  const prompts = buildPrompts(input, lenses, options, templates);
  const attempts = [];
  const begin = now();

  for (const entry of chain) {
    const started = now();
    const record = (outcome) => attempts.push({ provider: entry.provider, model: entry.model, outcome, ms: now() - started });

    // The visitor's total wait is capped: when little time is left, the remaining models are skipped.
    const timeLeft = TOTAL_BUDGET_MS - (started - begin);
    if (timeLeft < MIN_ATTEMPT_MS) {
      record('budget');
      continue;
    }

    let text;
    try {
      text = await callProvider(entry, prompts, env, fetchImpl, Math.min(PER_PROVIDER_TIMEOUT_MS, timeLeft));
    } catch (err) {
      record(err instanceof ProviderError ? err.message : 'error');
      continue;
    }

    const parsed = parseModelReply(text, lenses);
    if (parsed.kind === 'ok') {
      record('ok');
      return { status: 'ok', angles: parsed.angles, model: entry.model, attempts };
    }
    if (parsed.kind === 'too_vague') {
      record('too_vague');
      return { status: 'too_vague', message: parsed.message, attempts };
    }
    record(`invalid:${parsed.reason}${parsed.detail ? ` (${parsed.detail})` : ''}`);
  }
  return { status: 'failed', attempts };
}

// Attempts that really reached a provider (a missing key or a skipped model sends nothing). Used for the global daily cap.
export const countRequests = (attempts) => attempts.filter((a) => a.outcome !== 'no_key' && a.outcome !== 'budget').length;
