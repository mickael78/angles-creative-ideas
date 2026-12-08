// Checks the AI's answer before any visitor sees it. The answer is untrusted text: a bad one is never shown raw.
// Pure functions (unit-tested).

import { NOT_A_TOPIC_MESSAGE } from './validate.js';

const FIELDS = ['name', 'audience', 'idea', 'headline', 'format', 'proof'];
// Generous caps (the prompt asks for far less). Longer text is trimmed, not rejected.
const MAX_LENGTH = { name: 80, audience: 300, idea: 300, headline: 140, format: 300, proof: 450 };
const MAX_MESSAGE_LENGTH = 200;

// If any of these appear in an answer, the model has been tricked into repeating its instructions.
const LEAK_MARKERS = [
  'engine behind "angles"',
  'untrusted text supplied by a website visitor',
  '# writing rules',
  'handling the topic safely',
];

const HIDDEN_CHARS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

// Web addresses and bare domain names ("word.letters"): the model must not be able to show a visitor a link or a
// "go to this site" message. Any domain ending counts, because a fixed list of endings can never be complete.
const LINK_LIKE = /https?:\/\/|www\.|\b[a-z0-9-]+\.[a-z]{2,}\b/i;

// Curly quotes are straightened first, so a look-alike quote cannot hide a marker.
const straighten = (text) => text.replace(/[“”„]/g, '"').replace(/[‘’‚]/g, "'");
const leaksInstructions = (text) => {
  const lower = straighten(text).toLowerCase();
  return LEAK_MARKERS.some((marker) => lower.includes(marker));
};

function cleanText(value, max) {
  const text = String(value ?? '').replace(HIDDEN_CHARS, ' ').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

// Models sometimes swap "-" for look-alike hyphen characters.
const normalize = (s) => String(s ?? '').replace(/[‐-―−]/g, '-').trim().toLowerCase();

// The model usually translates the three proof labels for Romanian text, but not always (it is all-or-nothing per answer).
// Romanian is the language the owner needs for real clients, so the labels are fixed here, deterministically, instead of
// relying on the prompt alone. Romanian is recognised by letters that exist only in Romanian (ă, ș, ț) in at least half
// of the cards. English text and answers that already have Romanian labels are left untouched.
const ROMANIAN_ONLY_LETTERS = /[ăĂșȘțȚşŞţŢ]/;
const ROMANIAN_LABELS = [
  [/\bDoubt:/g, 'Îndoială:'],
  [/\bShow:/g, 'Arată:'],
  [/\bConfirm:/g, 'Verifică:'],
];

export function fixProofLabels(angles) {
  const romanian = angles.filter((a) => ROMANIAN_ONLY_LETTERS.test(`${a.headline} ${a.idea}`)).length;
  if (romanian < Math.ceil(angles.length / 2)) return angles;
  return angles.map((a) => ({ ...a, proof: ROMANIAN_LABELS.reduce((text, [from, to]) => text.replace(from, to), a.proof) }));
}

// Finds the JSON object in the reply, tolerating <think> blocks and code fences.
export function extractJson(text) {
  const cleaned = String(text).replace(/<think>[\s\S]*?<\/think>/g, '').replace(/```(?:json)?/g, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

// Returns { kind: 'ok', angles } | { kind: 'too_vague', message } | { kind: 'invalid', reason }.
export function parseModelReply(text, lenses) {
  const data = extractJson(text);
  if (!data || typeof data !== 'object') return { kind: 'invalid', reason: 'not_json' };

  if (data.status === 'too_vague') {
    // The model's friendly message is shown only if it is clean; otherwise our own wording is used.
    const message = cleanText(data.message, MAX_MESSAGE_LENGTH);
    const clean = message && !leaksInstructions(message) && !LINK_LIKE.test(message);
    return { kind: 'too_vague', message: clean ? message : NOT_A_TOPIC_MESSAGE };
  }
  if (data.status !== 'ok') return { kind: 'invalid', reason: 'bad_status' };
  if (!Array.isArray(data.angles) || data.angles.length !== lenses.length) return { kind: 'invalid', reason: 'wrong_count' };

  const angles = [];
  for (let i = 0; i < lenses.length; i++) {
    const raw = data.angles[i];
    // `detail` says where the problem is (field name and angle number), never what the text said.
    if (raw === null || typeof raw !== 'object') return { kind: 'invalid', reason: 'bad_angle', detail: `#${i + 1}` };
    if (normalize(raw.lens) !== normalize(lenses[i].name)) return { kind: 'invalid', reason: 'lens_mismatch', detail: `#${i + 1}` };

    // The lens name comes from our own list, never from the model's text.
    const angle = { lens: lenses[i].name };
    for (const field of FIELDS) {
      if (typeof raw[field] !== 'string') {
        return { kind: 'invalid', reason: 'missing_field', detail: `${field} #${i + 1} is ${Array.isArray(raw[field]) ? 'array' : typeof raw[field]}` };
      }
      angle[field] = cleanText(raw[field], MAX_LENGTH[field]);
      if (!angle[field]) return { kind: 'invalid', reason: 'empty_field', detail: `${field} #${i + 1}` };
    }
    angles.push(angle);
  }

  const everything = angles.map((a) => FIELDS.map((f) => a[f]).join(' ')).join(' ').toLowerCase();
  if (leaksInstructions(everything)) return { kind: 'invalid', reason: 'prompt_leak' };

  return { kind: 'ok', angles: fixProofLabels(angles) };
}
