import { PermanentError } from '../lib/jobs';
import { http } from './http';

// One interface over the AI services an organisation may choose. Text sent to a cloud service is already masked.
// "compatible" covers every service that speaks the OpenAI chat format at its own address (DeepSeek, OpenRouter,
// Gemini, Groq, Mistral, OpenAI, and Ollama or LM Studio on the organisation's own server).
export type AiProvider = 'test' | 'openai' | 'gemini' | 'anthropic' | 'compatible';
export interface AiConfig {
  provider: AiProvider;
  apiKey?: string | undefined;
  model?: string | null | undefined;
  /** For "compatible": the service address, for example https://api.deepseek.com or http://localhost:11434/v1 */
  baseUrl?: string | null | undefined;
}
export interface AiResult {
  text: string;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
}

export const DEFAULT_MODELS: Record<AiProvider, string> = {
  test: 'test',
  openai: 'gpt-4o-mini',
  gemini: 'gemini-2.5-flash',
  anthropic: 'claude-haiku-5-5',
  compatible: '',
};
export const PROVIDER_LABELS: Record<AiProvider, string> = {
  test: 'Test mode',
  openai: 'ChatGPT (OpenAI)',
  gemini: 'Gemini (Google)',
  anthropic: 'Claude (Anthropic)',
  compatible: 'AI service',
};

const chatUrl = (base: string) => `${base.replace(/\/+$/, '')}/chat/completions`;
const isLocalUrl = (u: string) => /^https?:\/\/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1)/.test(u);

/** Block cloud metadata and link-local endpoints — the most dangerous SSRF targets on hosted servers. */
function assertSafeUrl(u: string, label: string): void {
  let parsed: URL;
  try { parsed = new URL(u); } catch { throw new PermanentError(`${label}: invalid URL`); }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new PermanentError(`${label}: URL must use http or https`);
  const h = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  // Link-local (169.254/16) covers AWS/GCP/Azure instance metadata and similar.
  if (/^169\.254\./.test(h) || h === 'fd00::ec2:254' || h === '100.100.100.200') {
    throw new PermanentError(`${label}: URL is not allowed`);
  }
}

/** The models a service offers (most services list them at /models), to choose from instead of typing a name. */
export async function listModels(cfg: AiConfig): Promise<string[]> {
  if (cfg.provider === 'test') return ['test'];
  if (cfg.provider === 'anthropic') return [DEFAULT_MODELS.anthropic];
  const base =
    cfg.provider === 'openai'
      ? 'https://api.openai.com/v1'
      : cfg.provider === 'gemini'
        ? 'https://generativelanguage.googleapis.com/v1beta/openai'
        : cfg.baseUrl;
  if (!base) throw new PermanentError('Enter the service address');
  assertSafeUrl(base, 'AI service');
  const res = await http.fetch(`${base.replace(/\/+$/, '')}/models`, {
    headers: cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {},
    signal: AbortSignal.timeout(20_000),
  });
  const j = await readJson(res, 'AI service');
  return (j.data ?? j.models ?? [])
    .map((m: any) => String(m.id ?? m.name ?? '').replace(/^models\//, ''))
    .filter(Boolean)
    .sort();
}

async function readJson(res: Response, who: string) {
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = `${who}: ${j?.error?.message ?? j?.error?.type ?? res.status}`;
    if (res.status >= 400 && res.status < 500 && res.status !== 429) throw new PermanentError(msg);
    throw new Error(msg);
  }
  return j;
}

export async function complete(cfg: AiConfig, system: string, user: string, maxTokens = 900): Promise<AiResult> {
  const model = cfg.model || DEFAULT_MODELS[cfg.provider];
  switch (cfg.provider) {
    case 'test': {
      // No network: shows what the app would send, so the Bank Admin can check the masking.
      const wantsJson = /JSON/.test(system);
      const text = wantsJson
        ? JSON.stringify({
            subject: 'Draft subject (test mode)',
            body: `Test mode: no AI provider is connected.\n\nThe request that would be sent (names masked):\n${user.slice(0, 600)}`,
          })
        : `Test mode: no AI provider is connected. The request that would be sent (names masked):\n${user.slice(0, 600)}`;
      return { text, model };
    }
    case 'compatible': {
      if (!cfg.baseUrl) throw new PermanentError('The AI service address is missing');
      if (!model) throw new PermanentError('Choose a model for this AI service');
      assertSafeUrl(cfg.baseUrl, 'AI service');
      const res = await http.fetch(chatUrl(cfg.baseUrl), {
        method: 'POST',
        headers: { ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          temperature: 0.3,
          max_tokens: maxTokens,
          stream: false,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        }),
        // A model on the organisation's own server can be slow on a small machine.
        signal: AbortSignal.timeout(isLocalUrl(cfg.baseUrl) ? 180_000 : 60_000),
      });
      const j = await readJson(res, 'AI service');
      const text = String(j.choices?.[0]?.message?.content ?? '').replace(/<think>[\s\S]*?<\/think>/g, '');
      return { text, model: j.model ?? model, inputTokens: j.usage?.prompt_tokens, outputTokens: j.usage?.completion_tokens };
    }
    case 'openai': {
      const res = await http.fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          temperature: 0.4,
          max_tokens: maxTokens,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        }),
      });
      const j = await readJson(res, 'OpenAI');
      return { text: j.choices?.[0]?.message?.content ?? '', model, inputTokens: j.usage?.prompt_tokens, outputTokens: j.usage?.completion_tokens };
    }
    case 'gemini': {
      const res = await http.fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'x-goog-api-key': cfg.apiKey ?? '', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          generationConfig: { temperature: 0.4, maxOutputTokens: maxTokens },
        }),
      });
      const j = await readJson(res, 'Gemini');
      const text = (j.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? '').join('');
      return { text, model, inputTokens: j.usageMetadata?.promptTokenCount, outputTokens: j.usageMetadata?.candidatesTokenCount };
    }
    case 'anthropic': {
      const res = await http.fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': cfg.apiKey ?? '', 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, system, max_tokens: maxTokens, temperature: 0.4, messages: [{ role: 'user', content: user }] }),
      });
      const j = await readJson(res, 'Claude');
      const text = (j.content ?? [])
        .filter((c: any) => c.type === 'text')
        .map((c: any) => c.text)
        .join('');
      return { text, model, inputTokens: j.usage?.input_tokens, outputTokens: j.usage?.output_tokens };
    }
  }
}
