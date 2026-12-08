// Shared test fixtures (not a test file itself).
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

export const lenses = JSON.parse(read('prompts/lenses.json')).lenses;
export const options = JSON.parse(read('prompts/options.json'));
export const templates = { system: read('prompts/system-prompt.md'), user: read('prompts/user-prompt.md') };
export const input = { topic: 'hotel close to the train station', purpose: 'ideas', audience: 'decide', placement: 'any', voice: 'punchy' };

// A well-formed model answer: one angle per lens, in order.
export function validAnswer(overrides = {}) {
  return {
    status: 'ok',
    message: '',
    angles: lenses.map((lens, i) => ({
      name: `Angle ${i + 1}`,
      lens: lens.name,
      audience: 'An audience.',
      idea: 'An idea.',
      headline: 'A headline.',
      format: 'A format.',
      proof: 'A proof.',
    })),
    ...overrides,
  };
}

export const geminiBody = (text) => ({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] });
export const groqBody = (text) => ({ choices: [{ message: { content: text }, finish_reason: 'stop' }] });

// A fake fetch that answers from a script, one step per call, and records every call.
// A step is { status, body } or an Error to throw.
export function fakeFetch(steps) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url: String(url), init });
    const step = steps[calls.length - 1];
    if (!step) throw new Error('fakeFetch: no scripted step for this call');
    if (step instanceof Error) throw step;
    return new Response(JSON.stringify(step.body ?? {}), { status: step.status ?? 200 });
  };
  fn.calls = calls;
  return fn;
}

export const ENV = { GEMINI_API_KEY: 'test-gemini-key-123', GROQ_API_KEY: 'test-groq-key-456' };
export const CHAIN = [
  { provider: 'gemini', model: 'gemini-3.1-flash-lite' },
  { provider: 'gemini', model: 'gemini-3.5-flash-lite' },
  { provider: 'groq', model: 'openai/gpt-oss-120b' },
];
