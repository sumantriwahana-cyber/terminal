import type { AiProvider, AiProviderId, PromptPayload } from './types';
import { ProviderError } from '../market/providers/types';

const DEFAULT_TIMEOUT = Number(process.env.AI_TIMEOUT_MS ?? 25000);

async function postJson<T>(url: string, body: unknown, headers: Record<string, string>, timeoutMs = DEFAULT_TIMEOUT): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new ProviderError(`AI provider HTTP ${res.status}: ${text.slice(0, 300)}`, 'AI_HTTP');
    }
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof ProviderError) throw err;
    if (err instanceof Error && err.name === 'AbortError') throw new ProviderError('AI provider timed out', 'AI_TIMEOUT');
    throw new ProviderError(err instanceof Error ? err.message : 'AI network error', 'AI_NETWORK');
  } finally {
    clearTimeout(timer);
  }
}

// ── OpenAI ───────────────────────────────────────────────────────────────────
const openaiKey = () => process.env.OPENAI_API_KEY?.trim() ?? '';

export const openaiProvider: AiProvider = {
  id: 'openai',
  label: 'OpenAI',
  configured: Boolean(openaiKey()),
  requiresKey: true,
  model: process.env.OPENAI_MODEL ?? 'gpt-4o-mini',
  notes: 'Chat Completions API with JSON response format. Key is read server-side only.',
  async complete(prompt: PromptPayload, opts) {
    const key = openaiKey();
    if (!key) throw new ProviderError('OPENAI_API_KEY not configured', 'NOT_CONFIGURED', false);
    const model = process.env.OPENAI_MODEL ?? 'gpt-4o-mini';
    const data = await postJson<{ choices?: Array<{ message?: { content?: string } }> }>(
      'https://api.openai.com/v1/chat/completions',
      {
        model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: prompt.system },
          { role: 'user', content: `${prompt.user}\n\n${prompt.jsonSchemaHint}` },
        ],
      },
      { authorization: `Bearer ${key}` },
      opts?.timeoutMs,
    );
    const text = data.choices?.[0]?.message?.content;
    if (!text) throw new ProviderError('OpenAI returned an empty completion', 'AI_EMPTY');
    return { text, model };
  },
};

// ── Anthropic ────────────────────────────────────────────────────────────────
const anthropicKey = () => process.env.ANTHROPIC_API_KEY?.trim() ?? '';

export const anthropicProvider: AiProvider = {
  id: 'anthropic',
  label: 'Anthropic Claude',
  configured: Boolean(anthropicKey()),
  requiresKey: true,
  model: process.env.ANTHROPIC_MODEL ?? 'claude-3-5-sonnet-latest',
  notes: 'Messages API with a system prompt. Key is read server-side only.',
  async complete(prompt: PromptPayload, opts) {
    const key = anthropicKey();
    if (!key) throw new ProviderError('ANTHROPIC_API_KEY not configured', 'NOT_CONFIGURED', false);
    const model = process.env.ANTHROPIC_MODEL ?? 'claude-3-5-sonnet-latest';
    const data = await postJson<{ content?: Array<{ text?: string }> }>(
      'https://api.anthropic.com/v1/messages',
      {
        model,
        max_tokens: 1600,
        temperature: 0.2,
        system: prompt.system,
        messages: [{ role: 'user', content: `${prompt.user}\n\n${prompt.jsonSchemaHint}` }],
      },
      { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      opts?.timeoutMs,
    );
    const text = data.content?.map((c) => c.text ?? '').join('\n');
    if (!text) throw new ProviderError('Anthropic returned an empty completion', 'AI_EMPTY');
    return { text, model };
  },
};

// ── Gemini ───────────────────────────────────────────────────────────────────
const geminiKey = () => process.env.GEMINI_API_KEY?.trim() ?? '';

export const geminiProvider: AiProvider = {
  id: 'gemini',
  label: 'Google Gemini',
  configured: Boolean(geminiKey()),
  requiresKey: true,
  model: process.env.GEMINI_MODEL ?? 'gemini-1.5-flash',
  notes: 'generateContent with a JSON mime type. Key is read server-side only.',
  async complete(prompt: PromptPayload, opts) {
    const key = geminiKey();
    if (!key) throw new ProviderError('GEMINI_API_KEY not configured', 'NOT_CONFIGURED', false);
    const model = process.env.GEMINI_MODEL ?? 'gemini-1.5-flash';
    const data = await postJson<{ candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }>(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${key}`,
      {
        systemInstruction: { parts: [{ text: prompt.system }] },
        contents: [{ role: 'user', parts: [{ text: `${prompt.user}\n\n${prompt.jsonSchemaHint}` }] }],
        generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
      },
      {},
      opts?.timeoutMs,
    );
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('\n');
    if (!text) throw new ProviderError('Gemini returned an empty completion', 'AI_EMPTY');
    return { text, model };
  },
};

// ── Local OpenAI-compatible server (Ollama, LM Studio, vLLM) ─────────────────
const localBase = () => process.env.LOCAL_LLM_BASE_URL?.trim() ?? '';

export const localProvider: AiProvider = {
  id: 'local',
  label: 'Local LLM (OpenAI-compatible)',
  configured: Boolean(localBase()),
  requiresKey: true,
  model: process.env.LOCAL_LLM_MODEL ?? 'llama3.1',
  notes: 'Point LOCAL_LLM_BASE_URL at an OpenAI-compatible endpoint (e.g. http://127.0.0.1:11434/v1).',
  async complete(prompt: PromptPayload, opts) {
    const base = localBase();
    if (!base) throw new ProviderError('LOCAL_LLM_BASE_URL not configured', 'NOT_CONFIGURED', false);
    const model = process.env.LOCAL_LLM_MODEL ?? 'llama3.1';
    const data = await postJson<{ choices?: Array<{ message?: { content?: string } }> }>(
      `${base.replace(/\/$/, '')}/chat/completions`,
      {
        model,
        temperature: 0.2,
        messages: [
          { role: 'system', content: prompt.system },
          { role: 'user', content: `${prompt.user}\n\n${prompt.jsonSchemaHint}` },
        ],
      },
      {},
      opts?.timeoutMs,
    );
    const text = data.choices?.[0]?.message?.content;
    if (!text) throw new ProviderError('Local LLM returned an empty completion', 'AI_EMPTY');
    return { text, model };
  },
};

export const AI_PROVIDERS: Record<Exclude<AiProviderId, 'rules'>, AiProvider> = {
  openai: openaiProvider,
  anthropic: anthropicProvider,
  gemini: geminiProvider,
  local: localProvider,
};

export function aiProviderStatus() {
  return [
    {
      id: 'rules' as AiProviderId,
      label: 'Deterministic analysis engine',
      configured: true,
      requiresKey: false,
      model: null,
      notes: 'Built-in explainable analysis: no external calls, fully reproducible from the same snapshot.',
    },
    ...Object.values(AI_PROVIDERS).map((p) => ({
      id: p.id,
      label: p.label,
      configured: p.configured,
      requiresKey: p.requiresKey,
      model: p.model,
      notes: p.notes,
    })),
  ];
}
