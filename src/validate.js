// Input checks for POST /api/angles.
// Pure functions (no Cloudflare APIs) so they can be unit-tested with `npm test`.

export const TOPIC_MAX_LENGTH = 200;

const KEYBOARD_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const GROUPS = ['purpose', 'audience', 'placement', 'voice'];

export const NOT_A_TOPIC_MESSAGE =
  'That doesn\'t look like a topic yet. Try a few real words, for example "remote work" or "learning to cook".';

const fail = (message) => ({ ok: false, message });

// Removes control, zero-width and text-direction characters (they can hide instructions) and tidies spaces.
export function cleanTopic(raw) {
  return String(raw)
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Checks the shape of the request and returns clean values, or an error message for the visitor.
// `options` is the content of prompts/options.json.
export function parseRequest(body, options) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return fail('The request was not valid.');
  if (typeof body.topic !== 'string') return fail('Please enter a topic.');

  const topic = cleanTopic(body.topic);
  if (!topic) return fail('Please enter a topic.');
  if (topic.length > TOPIC_MAX_LENGTH) return fail(`Please keep the topic under ${TOPIC_MAX_LENGTH} characters.`);

  const choices = {};
  for (const group of GROUPS) {
    const value = body[group] ?? options[group].default;
    if (typeof value !== 'string' || !options[group].options.some((o) => o.id === value)) {
      return fail('One of the options is not valid.');
    }
    choices[group] = value;
  }
  return { ok: true, value: { topic, ...choices } };
}

// Cheap, free check for the most obvious junk, so it never costs a try or an AI request.
// It is deliberately small: the AI itself returns "too_vague" for anything subtler.
export function checkTopic(topic) {
  const letters = (topic.match(/\p{L}/gu) ?? []).join('').toLowerCase();
  if (letters.length < 2) return fail(NOT_A_TOPIC_MESSAGE);
  if (/^(.)\1+$/u.test(letters)) return fail(NOT_A_TOPIC_MESSAGE);
  if (letters.length >= 4) {
    const mash = KEYBOARD_ROWS.some((row) => row.includes(letters) || [...row].reverse().join('').includes(letters));
    if (mash) return fail(NOT_A_TOPIC_MESSAGE);
  }
  // Plain English-letter words: 5+ letters with no vowel at all, or a run of 7+ consonants, are almost never real.
  const words = topic.toLowerCase().match(/[a-z]{5,}/g) ?? [];
  if (words.some((word) => !/[aeiouy]/.test(word) || /[^aeiouy]{7,}/.test(word))) return fail(NOT_A_TOPIC_MESSAGE);
  return { ok: true };
}
