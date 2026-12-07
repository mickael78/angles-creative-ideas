// Lists the models each provider offers to our API keys. Read-only; prints model names only, never keys.
// Run from the project folder:  node --env-file=.env scripts/list-models.mjs

async function getJson(url, headers) {
  const res = await fetch(url, { headers });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = body?.error?.message ?? res.statusText;
    throw new Error(`HTTP ${res.status}: ${msg}`);
  }
  return body;
}

async function listGemini() {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY is not set in .env');
  const data = await getJson(
    'https://generativelanguage.googleapis.com/v1beta/models?pageSize=200',
    { 'x-goog-api-key': key }
  );
  return (data.models ?? [])
    .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
    .map((m) => m.name.replace(/^models\//, ''))
    .sort();
}

async function listGroq() {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error('GROQ_API_KEY is not set in .env');
  const data = await getJson('https://api.groq.com/openai/v1/models', {
    Authorization: `Bearer ${key}`,
  });
  return (data.data ?? []).map((m) => m.id).sort();
}

for (const [name, fn] of [['Gemini', listGemini], ['Groq', listGroq]]) {
  console.log(`\n=== ${name} ===`);
  try {
    const models = await fn();
    console.log(models.join('\n'));
    console.log(`(${models.length} models)`);
  } catch (err) {
    console.log(`Failed: ${err.message}`);
  }
}
