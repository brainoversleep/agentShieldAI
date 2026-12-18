/**
 * Fixed allow-list of providers, models, endpoints and prices.
 *
 * Endpoints are compile-time constants, not settings, so a tampered setting
 * can never redirect an API key to another host. The manifest CSP
 * (`connect-src`) and optional_host_permissions list exactly these origins,
 * and scripts/verify-dist.mjs enforces that.
 */
export type ProviderId = 'anthropic' | 'google';

export interface ModelInfo {
  id: string;
  provider: ProviderId;
  label: string;
  vendor: string;
  /** USD per 1M tokens, with the date each price takes effect (ISO yyyy-mm-dd, inclusive). */
  prices: Array<{ from: string; input: number; output: number; note?: string }>;
  /** Prompts above this many input tokens use `longPrices` (Claude Haiku 5.5: 100K). */
  longPromptThreshold?: number;
  longPrices?: { input: number; output: number };
}

export const PROVIDER_ORIGINS: Record<ProviderId, string> = {
  anthropic: 'https://api.anthropic.com',
  google: 'https://generativelanguage.googleapis.com',
};

export const MODELS: Record<ProviderId, ModelInfo> = {
  anthropic: {
    id: 'claude-haiku-5-5',
    provider: 'anthropic',
    label: 'Claude Haiku 5.5',
    vendor: 'Anthropic',
    prices: [{ from: '2026-01-01', input: 0.1, output: 0.5 }],
    longPromptThreshold: 100_000,
    longPrices: { input: 0.5, output: 2.5 },
  },
  google: {
    id: 'gemini-3.8-flash',
    provider: 'google',
    label: 'Gemini 3.8 Flash',
    vendor: 'Google',
    prices: [
      { from: '2026-01-01', input: 0.75, output: 3.75, note: 'introductory price' },
      { from: '2027-01-01', input: 1.5, output: 7.5 },
    ],
  },
};

export const PRICES_CHECKED = '2026-12-19';

/** Cost in USD. Output tokens include thinking tokens for both providers. */
export function costUsd(model: ModelInfo, inputTokens: number, outputTokens: number, at = new Date()): number {
  const day = at.toISOString().slice(0, 10);
  let p = model.prices[0]!;
  for (const q of model.prices) if (q.from <= day) p = q;
  const rate = model.longPromptThreshold && model.longPrices && inputTokens > model.longPromptThreshold ? model.longPrices : p;
  return (inputTokens * rate.input + outputTokens * rate.output) / 1_000_000;
}

export const isProviderId = (v: unknown): v is ProviderId => v === 'anthropic' || v === 'google';
