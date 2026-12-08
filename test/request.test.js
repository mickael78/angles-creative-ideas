import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isCrossSiteRequest, mediaType, readLimitedText } from '../src/request.js';

const h = (obj) => new Headers(obj);
const URL_ = 'https://angles.example/api/angles';

test('mediaType keeps only the media type, so tricks do not match application/json', () => {
  assert.equal(mediaType(h({ 'content-type': 'application/json' })), 'application/json');
  assert.equal(mediaType(h({ 'content-type': 'Application/JSON; charset=utf-8' })), 'application/json');
  assert.equal(mediaType(h({ 'content-type': 'text/plain;application/json' })), 'text/plain');
  assert.equal(mediaType(h({ 'content-type': 'text/plain; application/json' })), 'text/plain');
  assert.equal(mediaType(h({})), '');
});

test('isCrossSiteRequest allows our own page and header-less clients, and blocks other sites', () => {
  assert.equal(isCrossSiteRequest(h({ 'Sec-Fetch-Site': 'same-origin', Origin: 'https://angles.example' }), URL_), false);
  assert.equal(isCrossSiteRequest(h({}), URL_), false, 'curl and tests send neither header');
  assert.equal(isCrossSiteRequest(h({ 'Sec-Fetch-Site': 'cross-site' }), URL_), true);
  assert.equal(isCrossSiteRequest(h({ 'Sec-Fetch-Site': 'same-site' }), URL_), true, 'even a sibling subdomain');
  assert.equal(isCrossSiteRequest(h({ Origin: 'https://evil.example' }), URL_), true);
  assert.equal(isCrossSiteRequest(h({ Origin: 'null' }), URL_), true);
  assert.equal(isCrossSiteRequest(h({ Origin: 'not a url' }), URL_), true);
  assert.equal(isCrossSiteRequest(h({ Origin: 'https://angles.example' }), URL_), false);
});

const post = (body, headers = {}) => new Request('https://angles.example/x', { method: 'POST', body, headers });

test('readLimitedText returns small bodies and counts bytes, not characters', async () => {
  assert.equal(await readLimitedText(post('{"topic":"sleep"}'), 2048), '{"topic":"sleep"}');
  assert.equal(await readLimitedText(post('a'.repeat(2048)), 2048), 'a'.repeat(2048));
  assert.equal(await readLimitedText(post('a'.repeat(2049)), 2048), null);
  // 1000 characters but 3000 bytes: the old character count would have let it through.
  assert.equal(await readLimitedText(post('€'.repeat(1000)), 2048), null);
  assert.equal(await readLimitedText(new Request('https://angles.example/x', { method: 'POST' }), 2048), '');
});

test('readLimitedText stops a streamed body that has no length header', async () => {
  const stream = new ReadableStream({
    start(controller) {
      for (let i = 0; i < 10; i++) controller.enqueue(new TextEncoder().encode('x'.repeat(1000)));
      controller.close();
    },
  });
  const req = new Request('https://angles.example/x', { method: 'POST', body: stream, duplex: 'half' });
  assert.equal(await readLimitedText(req, 2048), null);
});

test('readLimitedText rejects early when the declared length is already too big', async () => {
  const req = post('small', { 'content-length': '999999' });
  assert.equal(await readLimitedText({ headers: req.headers, body: req.body }, 2048), null);
});
