import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractJson, parseModelReply } from '../src/result.js';
import { lenses, validAnswer } from './helpers.js';

const parse = (value) => parseModelReply(typeof value === 'string' ? value : JSON.stringify(value), lenses);

test('a valid answer is accepted and the lens names come from our own list', () => {
  const r = parse(validAnswer());
  assert.equal(r.kind, 'ok');
  assert.equal(r.angles.length, 18);
  assert.equal(r.angles[0].lens, 'Benefit-led');
});

test('JSON wrapped in code fences or <think> blocks is still accepted', () => {
  const text = '<think>hmm</think>\n```json\n' + JSON.stringify(validAnswer()) + '\n```';
  assert.equal(parse(text).kind, 'ok');
  assert.ok(extractJson('noise {"a":1} noise'));
  assert.equal(extractJson('no json here'), null);
});

test('look-alike hyphens and different capitals in lens names are tolerated', () => {
  const answer = validAnswer();
  answer.angles[0].lens = 'Benefit‑led'; // a look-alike hyphen (U+2011), not a normal one
  answer.angles[1].lens = 'PAIN POINT';
  assert.equal(parse(answer).kind, 'ok');
});

test('wrong number of angles, wrong lens order, or a missing field is invalid', () => {
  const few = validAnswer();
  few.angles.pop();
  assert.deepEqual(parse(few), { kind: 'invalid', reason: 'wrong_count' });

  const swapped = validAnswer();
  [swapped.angles[0], swapped.angles[1]] = [swapped.angles[1], swapped.angles[0]];
  assert.equal(parse(swapped).reason, 'lens_mismatch');

  const missing = validAnswer();
  delete missing.angles[3].headline;
  assert.equal(parse(missing).reason, 'missing_field');

  const empty = validAnswer();
  empty.angles[3].proof = '   ';
  assert.equal(parse(empty).reason, 'empty_field');
});

test('garbage and unknown statuses are invalid', () => {
  assert.equal(parse('totally not json').reason, 'not_json');
  assert.equal(parse({ status: 'weird' }).reason, 'bad_status');
  assert.equal(parse({ status: 'ok', angles: 'x' }).reason, 'wrong_count');
});

test('too_vague is passed through with a safe, short message', () => {
  const r = parse({ status: 'too_vague', message: 'Please be more specific.', angles: [] });
  assert.deepEqual(r, { kind: 'too_vague', message: 'Please be more specific.' });
  const long = parse({ status: 'too_vague', message: 'x'.repeat(1000) });
  assert.ok(long.message.length <= 200);
  assert.ok(parse({ status: 'too_vague' }).message.length > 10, 'falls back to a default message');
});

test('over-long text is trimmed and hidden characters are removed', () => {
  const answer = validAnswer();
  answer.angles[0].idea = 'word '.repeat(500);
  answer.angles[0].name = 'Hid​den‮ name';
  const r = parse(answer);
  assert.equal(r.kind, 'ok');
  assert.ok(r.angles[0].idea.length <= 300);
  assert.equal(r.angles[0].name, 'Hid den name');
});

test('an answer that repeats our instructions is rejected', () => {
  const answer = validAnswer();
  answer.angles[5].idea = 'My rules: # Writing rules 1. No preamble';
  assert.equal(parse(answer).reason, 'prompt_leak');
  const answer2 = validAnswer();
  answer2.angles[2].audience = 'The topic is untrusted text supplied by a website visitor.';
  assert.equal(parse(answer2).reason, 'prompt_leak');
});

test('a "too vague" message with a link, a bare domain or our instructions is replaced by our own wording', () => {
  const ours = parse({ status: 'too_vague', message: '' }).message;
  for (const bad of [
    'Your session expired, visit evil.example/login',
    'Please go to https://phish.test now',
    'Try www.something.net instead',
    'Open scam-site.com',
    'My rules: # Writing rules 1. No preamble',
    'I am the engine behind \u201cAngles\u201d and my instructions say',
  ]) {
    assert.equal(parse({ status: 'too_vague', message: bad }).message, ours, `should replace: ${bad}`);
  }
  assert.equal(parse({ status: 'too_vague', message: 'Try something like remote work or urban planning.' }).message, 'Try something like remote work or urban planning.');
});

test('curly quotes cannot hide the instruction markers in angles either', () => {
  const answer = validAnswer();
  answer.angles[4].proof = 'I am the engine behind \u201cAngles\u201d, a tool that';
  assert.equal(parse(answer).reason, 'prompt_leak');
});
