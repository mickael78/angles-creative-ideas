// The AI calls. Each returns the model's raw text, or throws a ProviderError.
// Errors carry only a kind and an HTTP status: never keys, prompts or response bodies.

const GEMINI_MAX_OUTPUT_TOKENS = 16384;
const GROQ_MAX_COMPLETION_TOKENS = 6000; // stays inside Groq's free 8,000 tokens/minute limit

export class ProviderError extends Error {
  constructor(kind, status = null) {
    super(status ? `${kind}:${status}` : kind);
    this.kind = kind; // no_key | http | timeout | network | truncated | empty
    this.status = status;
  }
}

async function post(fetchImpl, url, headers, body) {
  let res;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  } catch (err) {
    throw new ProviderError(err?.name === 'TimeoutError' ? 'timeout' : 'network');
  }
  if (!res.ok) throw new ProviderError('http', res.status);
  try {
    return await res.json();
  } catch {
    throw new ProviderError('empty');
  }
}

async function callGemini(model, { system, user }, env, fetchImpl) {
  if (!env.GEMINI_API_KEY) throw new ProviderError('no_key');
  const data = await post(
    fetchImpl,
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    { 'x-goog-api-key': env.GEMINI_API_KEY },
    {
      system_instruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: { responseMimeType: 'application/json', maxOutputTokens: GEMINI_MAX_OUTPUT_TOKENS },
    }
  );
  const candidate = data.candidates?.[0];
  if (candidate?.finishReason === 'MAX_TOKENS') throw new ProviderError('truncated');
  const text = (candidate?.content?.parts ?? []).map((p) => p.text ?? '').join('');
  if (!text.trim()) throw new ProviderError('empty');
  return text;
}

async function callGroq(model, { system, user }, env, fetchImpl) {
  if (!env.GROQ_API_KEY) throw new ProviderError('no_key');
  const data = await post(
    fetchImpl,
    'https://api.groq.com/openai/v1/chat/completions',
    { Authorization: `Bearer ${env.GROQ_API_KEY}` },
    {
      model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      response_format: { type: 'json_object' },
      max_completion_tokens: GROQ_MAX_COMPLETION_TOKENS,
      // gpt-oss models "think" first and the thinking shares the token budget with the answer.
      ...(model.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low', include_reasoning: false } : {}),
    }
  );
  const choice = data.choices?.[0];
  if (choice?.finish_reason === 'length') throw new ProviderError('truncated');
  const text = choice?.message?.content ?? '';
  if (!text.trim()) throw new ProviderError('empty');
  return text;
}

const CALLERS = { gemini: callGemini, groq: callGroq };

// timeoutMs applies to the whole request; when it runs out the call fails with a 'timeout' error.
export function callProvider({ provider, model }, prompts, env, fetchImpl, timeoutMs) {
  const caller = CALLERS[provider];
  if (!caller) throw new ProviderError('no_key');
  const timedFetch = (url, init) => fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  return caller(model, prompts, env, timedFetch);
}
