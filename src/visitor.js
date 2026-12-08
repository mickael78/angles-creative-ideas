// Who is visiting, and are they the owner? Pure functions (unit-tested); they use only the standard Web Crypto API.

const encoder = new TextEncoder();
const toHex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');

// Cloudflare puts the real client address in the CF-Connecting-IP header. IPv4 stays as it is; IPv6 is reduced to its
// first 64 bits (the part one household or network owns), so changing the end of an address does not dodge the limit.
export function normalizeIp(raw) {
  const ip = String(raw ?? '').trim().toLowerCase();
  if (!ip) return 'unknown';
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return ip;

  const mapped = ip.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/); // IPv4 written inside IPv6
  if (mapped) return mapped[1];

  if (!ip.includes(':')) return 'unknown';
  const sides = ip.split('::');
  if (sides.length > 2) return 'unknown';
  const head = sides[0] ? sides[0].split(':') : [];
  const tail = sides.length === 2 && sides[1] ? sides[1].split(':') : [];
  const missing = 8 - head.length - tail.length;
  if (sides.length === 1 ? head.length !== 8 : missing < 1) return 'unknown';
  const groups = sides.length === 1 ? head : [...head, ...Array(missing).fill('0'), ...tail];
  if (!groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return 'unknown';
  return `${groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(':')}::/64`;
}

// A one-way key for "this visitor today". It cannot be reversed without the secret, and it changes every day,
// so a visitor cannot be followed from one day to the next. 128 bits are plenty to tell visitors apart.
export async function hashVisitor(ip, day, secret) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(`${day}|${normalizeIp(ip)}`));
  return toHex(mac).slice(0, 32);
}

export const OWNER_TOKEN_MIN_LENGTH = 24;
const OWNER_TOKEN_MAX_LENGTH = 200;

// Owner mode needs a long secret; a short or missing one switches the feature off.
export const ownerEnabled = (secret) => typeof secret === 'string' && secret.length >= OWNER_TOKEN_MIN_LENGTH;

// Compares fixed-length hashes in constant time, so the check does not leak how much of a guess was right.
export async function isOwner(token, secret) {
  if (!ownerEnabled(secret) || typeof token !== 'string' || token.length > OWNER_TOKEN_MAX_LENGTH) return false;
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(token)),
    crypto.subtle.digest('SHA-256', encoder.encode(secret)),
  ]);
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}
