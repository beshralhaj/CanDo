import { ANTHROPIC_BROWSER_HEADERS } from './browserHeaders';
import { ANTHROPIC_VERSION, type AiProviderId } from './providers';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatRequest {
  provider: AiProviderId;
  model: string;
  apiKey: string;
  system: string;
  messages: ChatMessage[];
  maxTokens?: number;
  signal?: AbortSignal;
}

export type AiErrorKind = 'auth' | 'model' | 'rate' | 'network' | 'timeout' | 'server' | 'blocked' | 'bad_response' | 'cancelled';

export class AiError extends Error {
  constructor(
    public readonly kind: AiErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'AiError';
  }
}

const TIMEOUT_MS = 90000;

/** Pulls a human message out of the three providers' error shapes. */
function errorMessage(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const err = (body as { error?: unknown }).error;
  if (typeof err === 'string') return err;
  if (typeof err === 'object' && err !== null) {
    const m = (err as { message?: unknown }).message;
    if (typeof m === 'string') return m;
  }
  return null;
}

function classify(status: number, body: unknown): AiError {
  const detail = errorMessage(body);
  if (status === 401 || status === 403) return new AiError('auth', 'The API key was rejected. Check it in Kova settings.');
  if (status === 404) return new AiError('model', `Model not found. ${detail ?? 'Check the model id in Kova settings.'}`);
  if (status === 429) return new AiError('rate', 'Rate limit or quota reached. Wait a moment, or check your plan with the provider.');
  if (status === 400) return new AiError('bad_response', detail ?? 'The provider rejected the request.');
  if (status >= 500) return new AiError('server', 'The AI provider is having trouble right now. Try again shortly.');
  return new AiError('server', detail ?? `Unexpected response (${status}).`);
}

async function postJson(url: string, headers: Record<string, string>, body: unknown, signal?: AbortSignal): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort);
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (e) {
    if (signal?.aborted) throw new AiError('cancelled', 'Cancelled.');
    if (e instanceof Error && e.name === 'AbortError') throw new AiError('timeout', 'The AI provider took too long to answer.');
    throw new AiError('network', 'Could not reach the AI provider. Check your connection.');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  if (!res.ok) throw classify(res.status, json);
  return json;
}

async function callGemini(req: ChatRequest): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(req.model)}:generateContent`;
  const json = (await postJson(
    url,
    { 'x-goog-api-key': req.apiKey },
    {
      systemInstruction: { parts: [{ text: req.system }] },
      contents: req.messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
      generationConfig: { maxOutputTokens: req.maxTokens ?? 4096 },
    },
    req.signal,
  )) as {
    candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
    promptFeedback?: { blockReason?: string };
  };
  if (json.promptFeedback?.blockReason) throw new AiError('blocked', 'Gemini declined to answer this request.');
  const parts = json.candidates?.[0]?.content?.parts ?? [];
  const text = parts
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text)
    .join('');
  if (!text.trim()) throw new AiError('bad_response', 'Gemini returned an empty answer.');
  return text;
}

async function callOpenAI(req: ChatRequest): Promise<string> {
  const json = (await postJson(
    'https://api.openai.com/v1/chat/completions',
    { Authorization: `Bearer ${req.apiKey}` },
    {
      model: req.model,
      messages: [{ role: 'system', content: req.system }, ...req.messages],
      max_completion_tokens: req.maxTokens ?? 4096,
    },
    req.signal,
  )) as { choices?: { message?: { content?: string | null; refusal?: string | null } }[] };
  const message = json.choices?.[0]?.message;
  if (message?.refusal) throw new AiError('blocked', message.refusal);
  const text = message?.content ?? '';
  if (!text.trim()) throw new AiError('bad_response', 'OpenAI returned an empty answer.');
  return text;
}

async function callAnthropic(req: ChatRequest): Promise<string> {
  // API version 2026-10-21: sampling params (temperature/top_p/top_k) are removed and must not be sent.
  const json = (await postJson(
    'https://api.anthropic.com/v1/messages',
    {
      'x-api-key': req.apiKey,
      'anthropic-version': ANTHROPIC_VERSION,
      ...ANTHROPIC_BROWSER_HEADERS,
    },
    {
      model: req.model,
      max_tokens: req.maxTokens ?? 4096,
      system: req.system,
      messages: req.messages,
    },
    req.signal,
  )) as { content?: { type: string; text?: string }[]; stop_reason?: string };
  const text = (json.content ?? [])
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('');
  if (!text.trim()) {
    if (json.stop_reason === 'refusal') throw new AiError('blocked', 'Claude declined to answer this request.');
    throw new AiError('bad_response', 'Claude returned an empty answer.');
  }
  return text;
}

/** One non-streaming chat turn against the chosen provider. */
export async function sendChat(req: ChatRequest): Promise<string> {
  if (!req.apiKey) throw new AiError('auth', 'Add an API key in Kova settings first.');
  if (!req.model.trim()) throw new AiError('model', 'Choose a model in Kova settings.');
  switch (req.provider) {
    case 'gemini':
      return callGemini(req);
    case 'openai':
      return callOpenAI(req);
    case 'anthropic':
      return callAnthropic(req);
  }
}

/** Minimal round trip used by "Test connection". */
export async function testConnection(provider: AiProviderId, model: string, apiKey: string): Promise<string> {
  const reply = await sendChat({
    provider,
    model,
    apiKey,
    system: 'You are a connection test. Reply with exactly: OK',
    messages: [{ role: 'user', content: 'Reply with OK.' }],
    maxTokens: 512,
  });
  return reply.trim().slice(0, 60);
}
