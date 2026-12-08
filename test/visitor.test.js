import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashVisitor, isOwner, normalizeIp, ownerEnabled } from '../src/visitor.js';

test('normalizeIp keeps IPv4 and unwraps IPv4-in-IPv6', () => {
  assert.equal(normalizeIp('203.0.113.7'), '203.0.113.7');
  assert.equal(normalizeIp(' 203.0.113.7 '), '203.0.113.7');
  assert.equal(normalizeIp('::ffff:203.0.113.7'), '203.0.113.7');
});

test('normalizeIp reduces IPv6 to its first 64 bits, however it is written', () => {
  const expected = '2001:db8:1:2::/64';
  assert.equal(normalizeIp('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), expected);
  assert.equal(normalizeIp('2001:0DB8:0001:0002::1'), expected);
  assert.equal(normalizeIp('2001:db8:1:2::'), expected);
  assert.equal(normalizeIp('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(normalizeIp('::1'), '0:0:0:0::/64');
});

test('normalizeIp returns "unknown" for anything that is not an address', () => {
  for (const bad of [undefined, null, '', '   ', 'hello', '1.2.3', '1:2:3', '2001:db8::1::2', 'zzzz::1', '1:2:3:4:5:6:7:8:9']) {
    assert.equal(normalizeIp(bad), 'unknown', `should reject ${JSON.stringify(bad)}`);
  }
});

test('hashVisitor is stable, one-way looking, and changes with day, secret and network', async () => {
  const a = await hashVisitor('203.0.113.7', '2026-12-08', 'secret-one');
  assert.match(a, /^[0-9a-f]{32}$/);
  assert.equal(a, await hashVisitor('203.0.113.7', '2026-12-08', 'secret-one'));
  assert.notEqual(a, await hashVisitor('203.0.113.7', '2026-12-09', 'secret-one'), 'differs from day to day');
  assert.notEqual(a, await hashVisitor('203.0.113.7', '2026-12-08', 'secret-two'), 'differs with the secret');
  assert.notEqual(a, await hashVisitor('203.0.113.8', '2026-12-08', 'secret-one'), 'differs between visitors');
  assert.ok(!a.includes('203'), 'does not contain the address');
});

test('IPv6 addresses in the same /64 are the same visitor', async () => {
  const x = await hashVisitor('2001:db8:1:2::1', '2026-12-08', 's');
  const y = await hashVisitor('2001:db8:1:2:ffff:ffff:ffff:ffff', '2026-12-08', 's');
  const z = await hashVisitor('2001:db8:1:3::1', '2026-12-08', 's');
  assert.equal(x, y);
  assert.notEqual(x, z);
});

test('isOwner accepts only the exact secret', async () => {
  const secret = 'a-long-random-owner-secret-0123456789';
  assert.equal(await isOwner(secret, secret), true);
  assert.equal(await isOwner(secret + 'x', secret), false);
  assert.equal(await isOwner(secret.slice(0, -1), secret), false);
  assert.equal(await isOwner('', secret), false);
  assert.equal(await isOwner(undefined, secret), false);
  assert.equal(await isOwner(12345, secret), false);
  assert.equal(await isOwner('x'.repeat(500), secret), false);
});

test('owner mode is off when the secret is missing or too short, even if the token matches', async () => {
  assert.equal(ownerEnabled(undefined), false);
  assert.equal(ownerEnabled('short'), false);
  assert.equal(ownerEnabled('x'.repeat(24)), true);
  assert.equal(await isOwner('short', 'short'), false);
  assert.equal(await isOwner('', ''), false);
  assert.equal(await isOwner(undefined, undefined), false);
});
