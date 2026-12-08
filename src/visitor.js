// Who is visiting, and are they the owner? Pure functions (unit-tested); they use only the standard Web Crypto API.

const encoder = new TextEncoder();
const toHex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');

// "1.2.3.4" -> [1, 2, 3, 4], or null when it is not a valid IPv4 address.
function parseIpv4(text) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n <= 255) ? parts : null;
}

// Cloudflare puts the real client address in the CF-Connecting-IP header. IPv4 stays as it is; IPv6 is reduced to its
// first 64 bits (the part one household or network owns), so changing the end of an address does not dodge the limit.
// IPv4 written inside IPv6 (::ffff:1.2.3.4 or ::ffff:102:304) is turned back into plain IPv4.
export function normalizeIp(raw) {
  const ip = String(raw ?? '').trim().toLowerCase();
  if (!ip) return 'unknown';
  const v4 = parseIpv4(ip);
  if (v4) return v4.join('.');
  if (!ip.includes(':')) return 'unknown';

  const sides = ip.split('::');
  if (sides.length > 2) return 'unknown';
  const parts = (s) => (s ? s.split(':') : []);
  const head = parts(sides[0]);
  const tail = sides.length === 2 ? parts(sides[1]) : [];

  // An IPv6 address may end in a dotted IPv4 address: turn it into two hex groups.
  const closing = sides.length === 2 ? tail : head; // the list that holds the last group
  if (closing.length && closing[closing.length - 1].includes('.')) {
    const octets = parseIpv4(closing[closing.length - 1]);
    if (!octets) return 'unknown';
    closing.splice(-1, 1, ((octets[0] << 8) | octets[1]).toString(16), ((octets[2] << 8) | octets[3]).toString(16));
  }

  const missing = 8 - head.length - tail.length;
  if (sides.length === 1 ? head.length !== 8 : missing < 1) return 'unknown';
  const groups = sides.length === 1 ? head : [...head, ...Array(missing).fill('0'), ...tail];
  if (!groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return 'unknown';

  const n = groups.map((g) => parseInt(g, 16));
  if (n.slice(0, 5).every((x) => x === 0) && n[5] === 0xffff) return `${n[6] >> 8}.${n[6] & 255}.${n[7] >> 8}.${n[7] & 255}`;
  return `${n.slice(0, 4).map((x) => x.toString(16)).join(':')}::/64`;
}

// A one-way key for "this visitor today". It cannot be reversed without the secret, and it changes every day,
// so a visitor cannot be followed from one day to the next. 128 bits are plenty to tell visitors apart.
export async function hashVisitor(ip, day, secret) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(`${day}|${normalizeIp(ip)}`));
  return toHex(mac).slice(0, 32);
}

export const OWNER_TOKEN_MIN_LENGTH = 32;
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
