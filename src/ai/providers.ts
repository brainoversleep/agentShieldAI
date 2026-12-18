/**
 * Streaming model callers: Claude through the official Anthropic SDK, Gemini
 * through its REST streaming endpoint. Both run in the background service
 * worker (and in Node for the benchmark), never in a page or content script.
 *
 * Every request goes through `guardedFetch`, which:
 *  - allows only the provider's fixed origin (so a key can't be sent elsewhere),
 *  - refuses redirects (fetch would forward custom auth headers such as
 *    x-api-key / x-goog-api-key to the redirect target),
 *  - sends no cookies, no referrer, and bypasses the HTTP cache.
 */
import Anthropic from '@anthropic-ai/sdk';
import type { ChatTurn } from './prompt';
import { MODELS, PROVIDER_ORIGINS, type ModelInfo, type ProviderId } from './models';
import { readSse } from './stream';

export type StopKind = 'end' | 'max_tokens' | 'refusal' | 'safety' | 'other';

export interface CallParams {
  system: string;
  turns: ChatTurn[];
  schema: Record<string, unknown>;
  maxOutputTokens: number;
  signal?: AbortSignal;
  onText?: (delta: string) => void;
}

export interface CallResult {
  text: string;
  stop: StopKind;
  inputTokens: number;
  outputTokens: number;
  /** Time to first text token, ms (null if no text arrived). */
  ttftMs: number | null;
  durationMs: number;
}

export type ErrorKind = 'auth' | 'rate_limit' | 'bad_request' | 'server' | 'network' | 'timeout' | 'aborted';

export class ProviderError extends Error {
  constructor(
    readonly kind: ErrorKind,
    message: string,
    readonly status?: number,
  ) {
    super(scrubSecrets(message).slice(0, 240));
    this.name = 'ProviderError';
  }
}

export type ModelCaller = (p: CallParams) => Promise<CallResult>;

export const REQUEST_TIMEOUT_MS = 45_000;

/** Removes anything key-shaped from text that might be shown or logged. */
export function scrubSecrets(s: string): string {
  return s
    .replace(/sk-ant-[A-Za-z0-9_-]{6,}/g, 'sk-ant-[redacted]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, 'AIza[redacted]')
    .replace(/([?&]key=)[^&\s]+/gi, '$1[redacted]');
}

export function guardedFetch(origin: string, base: typeof fetch = fetch): typeof fetch {
  return (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (url.origin !== origin || url.protocol !== 'https:') {
      return Promise.reject(new ProviderError('bad_request', `Blocked request to non-allow-listed origin ${url.origin}`));
    }
    return base(input, {
      ...init,
      redirect: 'error',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    });
  };
}

export function makeCaller(provider: ProviderId, opts: { apiKey?: string; fetch?: typeof fetch } = {}): ModelCaller {
  const model = MODELS[provider];
  const f = guardedFetch(PROVIDER_ORIGINS[provider], opts.fetch);
  return provider === 'anthropic' ? anthropicCaller(model, opts.apiKey, f) : geminiCaller(model, opts.apiKey, f);
}

// ── Claude (official SDK) ─────────────────────────────────────────────────────

function anthropicCaller(model: ModelInfo, apiKey: string | undefined, f: typeof fetch): ModelCaller {
  const client = new Anthropic({
    // Undefined in Node lets the SDK resolve ANTHROPIC_API_KEY or an `ant auth login` profile.
    ...(apiKey ? { apiKey } : {}),
    // Bring-your-own-key: the key belongs to the person using the extension,
    // lives only in the background worker, and is never exposed to web pages.
    dangerouslyAllowBrowser: true,
    maxRetries: 1,
    timeout: REQUEST_TIMEOUT_MS,
    fetch: f,
  });

  return async ({ system, turns, schema, maxOutputTokens, signal, onText }) => {
    const t0 = performance.now();
    let ttft: number | null = null;
    try {
      const stream = client.messages.stream(
        {
          model: model.id,
          max_tokens: maxOutputTokens,
          system,
          messages: turns.map((t) => ({ role: t.role, content: t.content })),
          // Low effort keeps this classifier fast and cheap; thinking stays adaptive.
          output_config: { effort: 'low', format: { type: 'json_schema', schema } },
        },
        { signal },
      );
      stream.on('text', (delta) => {
        if (ttft === null) ttft = performance.now() - t0;
        onText?.(delta);
      });
      const msg = await stream.finalMessage();
      const text = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
      const u = msg.usage;
      return {
        text,
        stop: msg.stop_reason === 'end_turn' ? 'end' : msg.stop_reason === 'max_tokens' ? 'max_tokens' : msg.stop_reason === 'refusal' ? 'refusal' : 'other',
        inputTokens: u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
        outputTokens: u.output_tokens,
        ttftMs: ttft,
        durationMs: performance.now() - t0,
      };
    } catch (err) {
      throw mapAnthropicError(err);
    }
  };
}

function mapAnthropicError(err: unknown): ProviderError {
  if (err instanceof ProviderError) return err;
  if (err instanceof Anthropic.APIUserAbortError) return new ProviderError('aborted', 'Request cancelled');
  if (err instanceof Anthropic.AuthenticationError) return new ProviderError('auth', 'Anthropic rejected the API key (401). Check or replace it in Settings.', 401);
  if (err instanceof Anthropic.PermissionDeniedError) return new ProviderError('auth', 'This API key is not allowed to use the model (403).', 403);
  if (err instanceof Anthropic.RateLimitError) return new ProviderError('rate_limit', 'Anthropic rate limit reached (429). Try again shortly.', 429);
  if (err instanceof Anthropic.BadRequestError) return new ProviderError('bad_request', `Anthropic rejected the request: ${err.message}`, 400);
  if (err instanceof Anthropic.APIConnectionTimeoutError) return new ProviderError('timeout', 'Anthropic did not respond in time.');
  if (err instanceof Anthropic.APIConnectionError) return new ProviderError('network', 'Could not reach Anthropic. Check your connection.');
  if (err instanceof Anthropic.APIError) return new ProviderError('server', `Anthropic error ${err.status ?? ''}: ${err.message}`, err.status);
  return new ProviderError('server', err instanceof Error ? err.message : 'Unexpected error');
}

// ── Gemini (REST streaming) ───────────────────────────────────────────────────

interface GeminiChunk {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> }; finishReason?: string }>;
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  promptFeedback?: { blockReason?: string };
  error?: { code?: number; message?: string; status?: string };
}

function geminiCaller(model: ModelInfo, apiKey: string | undefined, f: typeof fetch): ModelCaller {
  return async ({ system, turns, schema, maxOutputTokens, signal, onText }) => {
    if (!apiKey) throw new ProviderError('auth', 'No Gemini API key is set.');
    const t0 = performance.now();
    let ttft: number | null = null;
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const sig = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const url = `${PROVIDER_ORIGINS.google}/v1beta/models/${encodeURIComponent(model.id)}:streamGenerateContent?alt=sse`;

    let res: Response;
    try {
      res = await f(url, {
        method: 'POST',
        // Key in a header, never in the URL, where it could end up in logs.
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: turns.map((t) => ({ role: t.role === 'assistant' ? 'model' : 'user', parts: [{ text: t.content }] })),
          generationConfig: {
            responseMimeType: 'application/json',
            responseJsonSchema: schema,
            maxOutputTokens,
            thinkingConfig: { thinkingLevel: 'low' },
          },
        }),
        signal: sig,
      });
    } catch (err) {
      throw fetchFailure(err, signal, 'Google');
    }

    if (!res.ok || !res.body) {
      let detail = '';
      try {
        const j = (await res.json()) as GeminiChunk;
        detail = j.error?.message ?? '';
      } catch { /* non-JSON error body */ }
      throw httpError('Gemini', res.status, detail);
    }

    let text = '';
    let stop: StopKind = 'other';
    let inputTokens = 0;
    let outputTokens = 0;
    try {
      for await (const ev of readSse(res.body)) {
        let chunk: GeminiChunk;
        try {
          chunk = JSON.parse(ev.data) as GeminiChunk;
        } catch {
          continue;
        }
        if (chunk.error) throw httpError('Gemini', chunk.error.code ?? 500, chunk.error.message ?? '');
        if (chunk.promptFeedback?.blockReason) stop = 'safety';
        const cand = chunk.candidates?.[0];
        for (const part of cand?.content?.parts ?? []) {
          if (part.thought || typeof part.text !== 'string' || !part.text) continue;
          if (ttft === null) ttft = performance.now() - t0;
          text += part.text;
          onText?.(part.text);
        }
        const fr = cand?.finishReason;
        if (fr) stop = fr === 'STOP' ? 'end' : fr === 'MAX_TOKENS' ? 'max_tokens' : fr === 'SAFETY' || fr === 'PROHIBITED_CONTENT' ? 'safety' : 'other';
        const u = chunk.usageMetadata;
        if (u) {
          inputTokens = u.promptTokenCount ?? inputTokens;
          outputTokens = (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) || outputTokens;
        }
      }
    } catch (err) {
      throw fetchFailure(err, signal, 'Google');
    }
    return { text, stop, inputTokens, outputTokens, ttftMs: ttft, durationMs: performance.now() - t0 };
  };
}

function httpError(vendor: string, status: number, detail: string): ProviderError {
  const d = detail ? `: ${detail}` : '';
  if (status === 401 || status === 403 || /api key/i.test(detail)) return new ProviderError('auth', `${vendor} rejected the API key (${status}). Check or replace it in Settings.`, status);
  if (status === 429) return new ProviderError('rate_limit', `${vendor} rate limit or quota reached (429). Try again later.`, 429);
  if (status >= 400 && status < 500) return new ProviderError('bad_request', `${vendor} rejected the request (${status})${d}`, status);
  return new ProviderError('server', `${vendor} error ${status}${d}`, status);
}

function fetchFailure(err: unknown, userSignal: AbortSignal | undefined, vendor: string): ProviderError {
  if (err instanceof ProviderError) return err;
  if (userSignal?.aborted) return new ProviderError('aborted', 'Request cancelled');
  if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) return new ProviderError('timeout', `${vendor} did not respond in time.`);
  return new ProviderError('network', `Could not reach ${vendor}. Check your connection.`);
}
