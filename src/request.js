// Checks on the incoming HTTP request itself. Pure functions (unit-tested).

// "application/json; charset=utf-8" -> "application/json". Anything else, including tricks like
// "text/plain;application/json" (which a web page may send without any permission check), will not match.
export function mediaType(headers) {
  return (headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
}

// Browsers label every request with where it came from. Our own page is always "same-origin"; a request
// triggered by another website is not, and must not be able to spend a visitor's tries.
// Requests without these headers (command-line tools, tests) are allowed: the normal limits still apply to them.
export function isCrossSiteRequest(headers, url) {
  const site = headers.get('Sec-Fetch-Site');
  if (site && site !== 'same-origin' && site !== 'none') return true;

  const origin = headers.get('Origin');
  if (origin === null) return false;
  if (origin === 'null') return true; // sandboxed frames and data: pages
  try {
    return new URL(origin).host !== new URL(url).host;
  } catch {
    return true;
  }
}

// Reads the body as text but stops as soon as it is bigger than maxBytes (bytes, not characters).
// Returns null when the body is too large. A body without a length header cannot sneak past, because
// the bytes are counted as they arrive.
export async function readLimitedText(request, maxBytes) {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (!request.body) return '';

  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}
