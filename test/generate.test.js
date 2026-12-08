import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countRequests, generateAngles } from '../src/generate.js';
import { CHAIN, ENV, fakeFetch, geminiBody, groqBody, input, lenses, options, templates, validAnswer } from './helpers.js';

const run = (fetchImpl, env = ENV, chain = CHAIN, inputOverride = input) =>
  generateAngles({ input: inputOverride, lenses, options, templates, env, chain, fetchImpl });

const good = JSON.stringify(validAnswer());

test('the first provider answers: one attempt, no fallback', async () => {
  const f = fakeFetch([{ body: geminiBody(good) }]);
  const r = await run(f);
  assert.equal(r.status, 'ok');
  assert.equal(r.model, 'gemini-3.1-flash-lite');
  assert.equal(r.angles.length, 18);
  assert.equal(r.attempts.length, 1);
  assert.equal(f.calls.length, 1);
});

test('a 503 from the first provider falls through to the second', async () => {
  const f = fakeFetch([{ status: 503, body: { error: 'busy' } }, { body: geminiBody(good) }]);
  const r = await run(f);
  assert.equal(r.status, 'ok');
  assert.equal(r.model, 'gemini-3.5-flash-lite');
  assert.deepEqual(r.attempts.map((a) => a.outcome), ['http:503', 'ok']);
});

test('invalid JSON, truncation and network errors each fall through, and all are recorded', async () => {
  const truncated = { body: { candidates: [{ content: { parts: [{ text: '{' }] }, finishReason: 'MAX_TOKENS' }] } };
  const f = fakeFetch([truncated, new TypeError('network down'), { body: groqBody('not json at all') }]);
  const r = await run(f);
  assert.equal(r.status, 'failed');
  assert.deepEqual(r.attempts.map((a) => a.outcome), ['truncated', 'network', 'invalid:not_json']);
  assert.equal(countRequests(r.attempts), 3);
});

test('a timeout is recorded as a timeout', async () => {
  const err = new Error('slow');
  err.name = 'TimeoutError';
  // After a Google timeout the other Google model is skipped, so the next answer comes from Groq.
  const r = await run(fakeFetch([err, { body: groqBody(good) }]));
  assert.equal(r.attempts[0].outcome, 'timeout');
  assert.equal(r.status, 'ok');
});

test('after a timeout the other model of the same provider is skipped and the next provider answers', async () => {
  const slow = new Error('slow');
  slow.name = 'TimeoutError';
  const f = fakeFetch([slow, { body: groqBody(good) }]);
  const r = await run(f);
  assert.equal(r.status, 'ok');
  assert.equal(r.model, 'openai/gpt-oss-120b');
  assert.deepEqual(r.attempts.map((a) => a.outcome), ['timeout', 'skipped', 'ok']);
  assert.equal(f.calls.length, 2, 'the second Google model was never called');
  assert.equal(countRequests(r.attempts), 2, 'a skipped model is not counted against the daily cap');
});

test('an error that is not a timeout does not skip the next model of the same provider', async () => {
  const f = fakeFetch([{ status: 503 }, { body: geminiBody(good) }]);
  const r = await run(f);
  assert.equal(r.model, 'gemini-3.5-flash-lite');
  assert.deepEqual(r.attempts.map((a) => a.outcome), ['http:503', 'ok']);
});

test('Groq is the last resort and uses low reasoning effort', async () => {
  const f = fakeFetch([{ status: 500 }, { status: 429 }, { body: groqBody(good) }]);
  const r = await run(f);
  assert.equal(r.status, 'ok');
  assert.equal(r.model, 'openai/gpt-oss-120b');
  const body = JSON.parse(f.calls[2].init.body);
  assert.equal(body.reasoning_effort, 'low');
  assert.deepEqual(body.response_format, { type: 'json_object' });
});

test('"too vague" from the model stops the chain immediately', async () => {
  const vague = JSON.stringify({ status: 'too_vague', message: 'Be more specific.', angles: [] });
  const f = fakeFetch([{ body: geminiBody(vague) }]);
  const r = await run(f);
  assert.equal(r.status, 'too_vague');
  assert.equal(r.message, 'Be more specific.');
  assert.equal(f.calls.length, 1);
});

test('a provider without a key is skipped and sends nothing', async () => {
  const f = fakeFetch([{ body: groqBody(good) }]);
  const r = await run(f, { GROQ_API_KEY: ENV.GROQ_API_KEY });
  assert.equal(r.status, 'ok');
  assert.equal(f.calls.length, 1);
  assert.deepEqual(r.attempts.map((a) => a.outcome), ['no_key', 'no_key', 'ok']);
  assert.equal(countRequests(r.attempts), 1);
});

test('with no keys at all the result is "failed" and nothing is sent', async () => {
  const f = fakeFetch([]);
  const r = await run(f, {});
  assert.equal(r.status, 'failed');
  assert.equal(f.calls.length, 0);
  assert.equal(countRequests(r.attempts), 0);
});

test('requests carry the key in a header, never in the URL or body, and the topic only in the user message', async () => {
  const f = fakeFetch([{ body: geminiBody(good) }]);
  await run(f);
  const call = f.calls[0];
  assert.match(call.url, /gemini-3\.1-flash-lite:generateContent$/);
  assert.equal(call.init.headers['x-goog-api-key'], ENV.GEMINI_API_KEY);
  assert.ok(!call.url.includes(ENV.GEMINI_API_KEY));
  assert.ok(!call.init.body.includes(ENV.GEMINI_API_KEY));
  const body = JSON.parse(call.init.body);
  assert.ok(body.contents[0].parts[0].text.includes(`<topic>${input.topic}</topic>`));
  assert.ok(!body.system_instruction.parts[0].text.includes(input.topic));
});

test('every request gets a timeout signal, and a slow chain stops when the total budget is spent', async () => {
  const f = fakeFetch([{ status: 503 }, { status: 503 }, { status: 503 }]);
  // A clock that jumps 40 seconds on every reading: after the first attempt the 90 s budget is gone.
  let t = 0;
  const now = () => (t += 40_000);
  const r = await generateAngles({ input, lenses, options, templates, env: ENV, chain: CHAIN, fetchImpl: f, now });
  assert.ok(f.calls[0].init.signal, 'the first request has a timeout signal');
  assert.equal(r.status, 'failed');
  assert.ok(r.attempts.some((a) => a.outcome === 'budget'), 'later models were skipped');
  assert.ok(f.calls.length < CHAIN.length, 'fewer requests than models');
  assert.equal(countRequests(r.attempts), f.calls.length);
});

test('attempts never contain the topic, the prompt or a key', async () => {
  const f = fakeFetch([{ status: 503 }, { status: 503 }, { status: 503 }]);
  const r = await run(f);
  const logged = JSON.stringify(r.attempts);
  assert.ok(!logged.includes(input.topic));
  assert.ok(!logged.includes(ENV.GEMINI_API_KEY));
  assert.ok(!logged.includes(ENV.GROQ_API_KEY));
});
