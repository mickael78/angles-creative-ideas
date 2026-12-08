// Sends the Angles prompt to one model and checks the reply. Saves results in test-output/.
// Usage (from the project folder):
//   node --env-file=.env scripts/test-prompt.mjs --provider gemini --model gemini-2.5-flash-lite --topic "work meetings"
//   node --env-file=.env scripts/test-prompt.mjs --provider groq --model openai/gpt-oss-20b --topic "work meetings"
// Optional: --purpose <id> --audience <id> --voice <id>  (ids from prompts/options.json)

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');

// ---------- arguments ----------
const args = {};
for (let i = 2; i < process.argv.length; i += 2) {
  args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
}
const { provider, model, topic } = args;
if (!provider || !model || !topic) {
  console.error('Missing --provider, --model or --topic');
  process.exit(1);
}

// ---------- build the prompt from the files in prompts/ ----------
const { lenses } = JSON.parse(read('prompts/lenses.json'));
const options = JSON.parse(read('prompts/options.json'));

function pick(group) {
  const wanted = args[group] ?? options[group].default;
  const found = options[group].options.find((o) => o.id === wanted);
  if (!found) throw new Error(`Unknown ${group} id: ${wanted}`);
  return found.prompt;
}

const lensText = lenses.map((l, i) => `${i + 1}. ${l.name}: ${l.description}`).join('\n');
const systemPrompt = read('prompts/system-prompt.md')
  .replace('{{LENSES}}', lensText)
  .replace('{{PURPOSE}}', pick('purpose'))
  .replace('{{AUDIENCE}}', pick('audience'))
  .replace('{{VOICE}}', pick('voice'))
  .replace('{{PLACEMENT}}', pick('placement'))
  .replace('{{LENS_COUNT}}', String(lenses.length));
const userPrompt = read('prompts/user-prompt.md').replace('{{TOPIC}}', topic);

// ---------- call the provider ----------
async function post(url, headers, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(180_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message ?? res.statusText;
    throw new Error(`HTTP ${res.status}: ${String(msg).slice(0, 400)}`);
  }
  return data;
}

async function callGemini() {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY missing in .env');
  const data = await post(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    { 'x-goog-api-key': key },
    {
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 16384 },
    }
  );
  const cand = data.candidates?.[0];
  const text = (cand?.content?.parts ?? []).map((p) => p.text ?? '').join('');
  return {
    text,
    finish: cand?.finishReason,
    tokens: data.usageMetadata
      ? `in ${data.usageMetadata.promptTokenCount}, out ${data.usageMetadata.candidatesTokenCount}, total ${data.usageMetadata.totalTokenCount}`
      : 'n/a',
  };
}

async function callGroq() {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error('GROQ_API_KEY missing in .env');
  const data = await post(
    'https://api.groq.com/openai/v1/chat/completions',
    { Authorization: `Bearer ${key}` },
    {
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      response_format: { type: 'json_object' },
      max_completion_tokens: 6000, // stays inside Groq's 8,000 tokens/minute free limit
      // gpt-oss models "think" first and thinking uses the same token budget as the answer.
      ...(model.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low', include_reasoning: false } : {}),
    }
  );
  const choice = data.choices?.[0];
  return {
    text: choice?.message?.content ?? '',
    finish: choice?.finish_reason,
    tokens: data.usage
      ? `in ${data.usage.prompt_tokens}, out ${data.usage.completion_tokens}, total ${data.usage.total_tokens}`
      : 'n/a',
  };
}

// ---------- check the reply ----------
function parseReply(text) {
  // Tolerate stray <think> blocks and code fences some models add.
  let t = text.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/```(?:json)?/g, '').trim();
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  if (a === -1 || b === -1) throw new Error('no JSON object found in reply');
  return JSON.parse(t.slice(a, b + 1));
}

const BANNED = ['addresses the', 'unforgettable', 'unique experience', 'world-class', 'state of the art', 'elevate', 'unlock', 'game-changer', 'it depends', 'here are some ideas'];
const FIELDS = ['name', 'lens', 'audience', 'idea', 'headline', 'format', 'proof'];

function check(result) {
  const problems = [];
  const notes = [];
  if (result.status === 'too_vague') {
    notes.push(`status=too_vague, message: "${result.message}"`);
    if ((result.angles ?? []).length) problems.push('too_vague but angles list is not empty');
    return { problems, notes };
  }
  if (result.status !== 'ok') problems.push(`unexpected status: ${result.status}`);
  const angles = result.angles ?? [];
  if (angles.length !== lenses.length) problems.push(`expected ${lenses.length} angles, got ${angles.length}`);
  angles.forEach((ang, i) => {
    for (const f of FIELDS) {
      if (typeof ang[f] !== 'string' || !ang[f].trim()) problems.push(`angle ${i + 1}: field "${f}" missing or empty`);
    }
    const expected = lenses[i]?.name;
    // Models sometimes swap "-" for look-alike hyphen characters; treat them as equal.
    const norm = (s) => String(s ?? '').replace(/[‐-―−]/g, '-').trim().toLowerCase();
    if (expected && norm(ang.lens) !== norm(expected)) {
      problems.push(`angle ${i + 1}: lens "${ang.lens}" but expected "${expected}"`);
    }
    const all = FIELDS.map((f) => ang[f] ?? '').join(' ').toLowerCase();
    for (const phrase of BANNED) if (all.includes(phrase)) problems.push(`angle ${i + 1}: banned phrase "${phrase}"`);
  });
  const withDigits = angles.filter((a) => /\d/.test(FIELDS.map((f) => a[f] ?? '').join(' '))).map((a) => a.lens);
  if (withDigits.length) notes.push(`angles containing digits (check for invented statistics): ${withDigits.join(', ')}`);
  const words = angles.reduce((n, a) => n + FIELDS.map((f) => a[f] ?? '').join(' ').split(/\s+/).length, 0);
  notes.push(`approx. words in angles: ${words}`);
  // Three "Label:" parts in any language (Doubt/Show/Confirm, or their translations); "Confirm" may be left out.
  const shaped = angles.filter((a) => (String(a.proof ?? '').match(/\p{L}[\p{L}]{1,20}:/gu) ?? []).length >= 2).length;
  notes.push(`proof lines with the Label: ... Label: ... shape: ${shaped} of ${angles.length}`);
  // Word limits from the prompt (20% tolerance); reported as a note, not a failure.
  const LIMITS = { audience: 30, idea: 25, headline: 12, format: 25, proof: 40 };
  let over = 0;
  for (const a of angles) {
    for (const [f, max] of Object.entries(LIMITS)) {
      if (String(a[f] ?? '').split(/\s+/).filter(Boolean).length > Math.ceil(max * 1.2)) over++;
    }
  }
  notes.push(`fields over their word limit (+20%): ${over} of ${angles.length * 5}`);
  return { problems, notes };
}

function toMarkdown(result) {
  if (!result.angles?.length) return `status: ${result.status}\n\n${result.message ?? ''}\n`;
  return result.angles
    .map(
      (a, i) =>
        `### ${i + 1}. ${a.name}\n**Angle type:** ${a.lens}\n\n**Headline:** ${a.headline}\n\n**The idea:** ${a.idea}\n\n**Who it's for:** ${a.audience}\n\n**Format:** ${a.format}\n\n**Objection and proof:** ${a.proof}\n`
    )
    .join('\n');
}

// ---------- run ----------
const started = Date.now();
console.log(`Provider: ${provider} | Model: ${model}\nTopic: ${topic}\nPrompt size: ${systemPrompt.length + userPrompt.length} characters`);

let reply;
try {
  reply = provider === 'gemini' ? await callGemini() : provider === 'groq' ? await callGroq() : (() => { throw new Error('provider must be gemini or groq'); })();
} catch (err) {
  console.log(`REQUEST FAILED: ${err.message}`);
  process.exitCode = 2; // not process.exit(): on Windows it can crash Node while a request is closing
  await new Promise((r) => setTimeout(r, 200));
  process.exit(2);
}
const seconds = ((Date.now() - started) / 1000).toFixed(1);
console.log(`Time: ${seconds}s | finish reason: ${reply.finish} | tokens: ${reply.tokens}`);

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const base = `${stamp}_${slug(model)}_${slug(topic)}`;
mkdirSync(path.join(root, 'test-output'), { recursive: true });
writeFileSync(path.join(root, 'test-output', `${base}.raw.txt`), reply.text);

let parsed;
try {
  parsed = parseReply(reply.text);
} catch (err) {
  console.log(`INVALID JSON: ${err.message}. Raw reply saved to test-output/${base}.raw.txt`);
  process.exit(3);
}
const { problems, notes } = check(parsed);
writeFileSync(path.join(root, 'test-output', `${base}.md`), `# ${model} | ${topic}\n\n${toMarkdown(parsed)}`);
notes.forEach((n) => console.log(`note: ${n}`));
if (problems.length) {
  console.log(`PROBLEMS (${problems.length}):`);
  problems.slice(0, 15).forEach((p) => console.log(`  - ${p}`));
} else {
  console.log('Checks passed: valid JSON, all fields present, lenses in order, no banned phrases.');
}
console.log(`Saved: test-output/${base}.md`);
