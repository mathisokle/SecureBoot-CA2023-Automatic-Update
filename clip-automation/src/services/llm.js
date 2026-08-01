// Provider-pluggable LLM layer. The pipeline only calls completeJSON(), so the
// underlying model is swappable via environment variables:
//
//   LLM_PROVIDER=anthropic (default)   → Anthropic API (ANTHROPIC_API_KEY)
//   LLM_PROVIDER=openai                → any OpenAI-compatible chat API:
//       OPENAI_API_KEY   — API key ("ollama" works for local Ollama)
//       OPENAI_BASE_URL  — default https://api.openai.com/v1
//                          e.g. http://localhost:11434/v1   (Ollama)
//                               https://openrouter.ai/api/v1 (OpenRouter)
//                               https://api.groq.com/openai/v1 (Groq)
//   LLM_MODEL — model name for either provider
//               (anthropic default: claude-opus-5; openai has no default — set it)

import { LLM_PROVIDER, LLM_MODEL, OPENAI_BASE_URL } from '../config.js';

let anthropicClient = null;
async function getAnthropic() {
  if (!anthropicClient) {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    anthropicClient = new Anthropic();
  }
  return anthropicClient;
}

// Pulls a JSON object out of a response that may be wrapped in code fences or prose.
function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('Model returned no JSON object');
  return JSON.parse(candidate.slice(start, end + 1));
}

async function completeJsonAnthropic({ system, user, schema, maxTokens }) {
  const client = await getAnthropic();
  const response = await client.messages.create({
    model: LLM_MODEL,
    max_tokens: maxTokens,
    system,
    output_config: { format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content: user }],
  });
  if (response.stop_reason === 'refusal') {
    throw new Error('The model refused to process this content');
  }
  const text = response.content.find((b) => b.type === 'text')?.text;
  if (!text) throw new Error('Model returned no output');
  return JSON.parse(text);
}

async function completeJsonOpenAI({ system, user, schema, maxTokens }) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('OPENAI_API_KEY is not set (LLM_PROVIDER=openai)');
  if (!LLM_MODEL) throw new Error('LLM_MODEL is not set (e.g. gpt-4.1, llama3.1:70b)');

  const body = {
    model: LLM_MODEL,
    max_tokens: maxTokens,
    messages: [
      { role: 'system', content: system },
      {
        role: 'user',
        content:
          user +
          '\n\nRespond with a single JSON object matching this JSON Schema — no prose, no code fences:\n' +
          JSON.stringify(schema),
      },
    ],
  };

  // Try strict structured outputs first; some compatible servers reject it,
  // in which case fall back to json_object mode, then to plain text.
  const attempts = [
    { ...body, response_format: { type: 'json_schema', json_schema: { name: 'result', strict: true, schema } } },
    { ...body, response_format: { type: 'json_object' } },
    body,
  ];

  let lastError;
  for (const attempt of attempts) {
    const res = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify(attempt),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      lastError = new Error(`LLM API error ${res.status}: ${data.error?.message || JSON.stringify(data).slice(0, 300)}`);
      // 400s here are usually unsupported response_format — try the next mode.
      if (res.status === 400) continue;
      throw lastError;
    }
    const text = data.choices?.[0]?.message?.content;
    if (!text) throw new Error('Model returned no output');
    return extractJson(text);
  }
  throw lastError;
}

// Returns a parsed object conforming (best-effort) to `schema`.
export async function completeJSON({ system, user, schema, maxTokens = 16000 }) {
  if (LLM_PROVIDER === 'openai') {
    return completeJsonOpenAI({ system, user, schema, maxTokens });
  }
  return completeJsonAnthropic({ system, user, schema, maxTokens });
}

export function describeProvider() {
  return LLM_PROVIDER === 'openai'
    ? `openai-compatible (${OPENAI_BASE_URL}) · model ${LLM_MODEL || 'NOT SET'}`
    : `anthropic · model ${LLM_MODEL}`;
}

export function providerConfigured() {
  return LLM_PROVIDER === 'openai'
    ? Boolean(process.env.OPENAI_API_KEY && LLM_MODEL)
    : Boolean(process.env.ANTHROPIC_API_KEY);
}
