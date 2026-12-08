import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CHAIN, getChain, getDailyTries, getGlobalDailyRequests, parseChain } from '../src/config.js';

test('parseChain reads "provider:model" lists, including models that contain slashes', () => {
  assert.deepEqual(parseChain('gemini:gemini-3.1-flash-lite, groq:openai/gpt-oss-120b'), [
    { provider: 'gemini', model: 'gemini-3.1-flash-lite' },
    { provider: 'groq', model: 'openai/gpt-oss-120b' },
  ]);
});

test('parseChain rejects unknown providers, odd characters and empty input', () => {
  for (const bad of ['', '   ', undefined, 'openai:gpt-5', 'gemini', 'gemini:bad model', 'gemini:a;b', 'gemini:ok,nothing']) {
    assert.equal(parseChain(bad), null, `should reject ${JSON.stringify(bad)}`);
  }
});

test('getChain falls back to the default chain when the setting is missing or invalid', () => {
  assert.deepEqual(getChain({}), DEFAULT_CHAIN);
  assert.deepEqual(getChain({ PROVIDER_CHAIN: 'nonsense' }), DEFAULT_CHAIN);
  assert.deepEqual(getChain({ PROVIDER_CHAIN: 'groq:openai/gpt-oss-20b' }), [{ provider: 'groq', model: 'openai/gpt-oss-20b' }]);
});

test('getDailyTries accepts whole numbers from 1 to 1000, otherwise 5', () => {
  assert.equal(getDailyTries({}), 5);
  assert.equal(getDailyTries({ DAILY_TRIES: '50' }), 50);
  for (const bad of ['0', '-1', '1001', '2.5', 'abc', '']) assert.equal(getDailyTries({ DAILY_TRIES: bad }), 5);
});

test('getGlobalDailyRequests accepts whole numbers from 1 to 100000, otherwise 400', () => {
  assert.equal(getGlobalDailyRequests({}), 400);
  assert.equal(getGlobalDailyRequests({ GLOBAL_DAILY_REQUESTS: '250' }), 250);
  for (const bad of ['0', '-5', '100001', '1.5', 'many', '']) assert.equal(getGlobalDailyRequests({ GLOBAL_DAILY_REQUESTS: bad }), 400);
});
