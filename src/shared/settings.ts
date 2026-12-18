import type { DetectOptions, Sensitivity } from '../engine/types';
import { isProviderId, type ProviderId } from '../ai/models';

export type SiteId = 'chatgpt' | 'gemini';

export interface Settings {
  version: 1;
  protectionEnabled: boolean;
  sensitivity: Sensitivity;
  detect: { secrets: boolean; pii: boolean; injection: boolean };
  sites: Record<SiteId, boolean>;
  /** Scan pasted text in AI inputs (secrets + injected instructions). */
  pasteWarnings: boolean;
  /** Small live status chip next to the AI input box. */
  liveIndicator: boolean;
  history: { enabled: boolean; retentionDays: number };
  /**
   * Optional cloud AI deep scan (off by default). When on, the page text you
   * choose to deep-scan is redacted and sent to the selected provider.
   */
  ai: { enabled: boolean; provider: ProviderId };
  onboardingComplete: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  protectionEnabled: true,
  sensitivity: 'balanced',
  detect: { secrets: true, pii: true, injection: true },
  sites: { chatgpt: true, gemini: true },
  pasteWarnings: true,
  liveIndicator: true,
  history: { enabled: true, retentionDays: 30 },
  ai: { enabled: false, provider: 'anthropic' },
  onboardingComplete: false,
};

export const SETTINGS_KEY = 'agentshield.settings';
export const RETENTION_CHOICES = [1, 7, 30, 90, 365] as const;
export const MAX_EVENTS = 1000;

const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/**
 * Storage is writable by any extension context, so every read is validated
 * and unknown or malformed values fall back to safe defaults.
 */
export function sanitizeSettings(raw: unknown): Settings {
  const r = obj(raw);
  const d = DEFAULT_SETTINGS;
  const detect = obj(r.detect);
  const sites = obj(r.sites);
  const history = obj(r.history);
  const ai = obj(r.ai);
  const sensitivity: Sensitivity = ['strict', 'balanced', 'relaxed'].includes(r.sensitivity as string)
    ? (r.sensitivity as Sensitivity)
    : d.sensitivity;
  const days = Number(history.retentionDays);
  return {
    version: 1,
    protectionEnabled: bool(r.protectionEnabled, d.protectionEnabled),
    sensitivity,
    detect: {
      secrets: bool(detect.secrets, d.detect.secrets),
      pii: bool(detect.pii, d.detect.pii),
      injection: bool(detect.injection, d.detect.injection),
    },
    sites: {
      chatgpt: bool(sites.chatgpt, d.sites.chatgpt),
      gemini: bool(sites.gemini, d.sites.gemini),
    },
    pasteWarnings: bool(r.pasteWarnings, d.pasteWarnings),
    liveIndicator: bool(r.liveIndicator, d.liveIndicator),
    history: {
      enabled: bool(history.enabled, d.history.enabled),
      retentionDays: (RETENTION_CHOICES as readonly number[]).includes(days) ? days : d.history.retentionDays,
    },
    ai: {
      enabled: bool(ai.enabled, d.ai.enabled),
      provider: isProviderId(ai.provider) ? ai.provider : d.ai.provider,
    },
    onboardingComplete: bool(r.onboardingComplete, d.onboardingComplete),
  };
}

export async function loadSettings(): Promise<Settings> {
  const data = await chrome.storage.local.get(SETTINGS_KEY);
  return sanitizeSettings(data[SETTINGS_KEY]);
}

export async function saveSettings(s: Settings): Promise<void> {
  await chrome.storage.local.set({ [SETTINGS_KEY]: sanitizeSettings(s) });
}

export function onSettingsChanged(cb: (s: Settings) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && SETTINGS_KEY in changes) cb(sanitizeSettings(changes[SETTINGS_KEY]!.newValue));
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

export function detectOptions(s: Settings): DetectOptions {
  return { sensitivity: s.sensitivity, ...s.detect };
}
