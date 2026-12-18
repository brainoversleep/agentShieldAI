import type { Finding, RiskLevel } from '../engine/types';
import { INJECTION_RULE_IDS } from '../engine/injectionRules';
import { SENSITIVE_RULE_IDS } from '../engine/sensitiveRules';

/**
 * A *sanitized* security event. By design it holds no page text, prompt text,
 * secret values, masked values or full URLs: only hostname, rule ids and counts.
 * Even someone with access to the history store learns nothing sensitive.
 */
export type EventType = 'page_scan' | 'submission_warning' | 'paste_warning' | 'ai_scan';
export type EventAction = 'detected' | 'redacted' | 'sent_anyway' | 'cancelled' | 'clean';

export interface SecurityEvent {
  id: string;
  ts: number;
  type: EventType;
  action: EventAction;
  site: string;
  riskLevel: RiskLevel;
  counts: { injection: number; secret: number; pii: number };
  rules: string[];
}

/** What a content script may submit; the background fills in id/ts/site. */
export interface EventDraft {
  type: EventType;
  action: EventAction;
  riskLevel: RiskLevel;
  counts: { injection: number; secret: number; pii: number };
  rules: string[];
}

const TYPES: readonly EventType[] = ['page_scan', 'submission_warning', 'paste_warning', 'ai_scan'];
const ACTIONS: readonly EventAction[] = ['detected', 'redacted', 'sent_anyway', 'cancelled', 'clean'];
const LEVELS: readonly RiskLevel[] = ['safe', 'low', 'medium', 'high', 'critical'];
const HOST_RE = /^(?=.{1,253}$)[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})*$/;

const count = (v: unknown): number => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 10_000 ? n : 0;
};

export function draftFromFindings(
  type: EventType,
  action: EventAction,
  findings: Finding[],
  riskLevel: RiskLevel,
): EventDraft {
  return {
    type,
    action,
    riskLevel,
    counts: {
      injection: findings.filter((f) => f.kind === 'prompt_injection').length,
      secret: findings.filter((f) => f.kind === 'secret').length,
      pii: findings.filter((f) => f.kind === 'pii').length,
    },
    rules: [...new Set(findings.flatMap((f) => f.ruleIds))].slice(0, 20),
  };
}

/** Strict allow-list validation of an untrusted event draft. Returns null if invalid. */
export function validateDraft(raw: unknown): EventDraft | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!TYPES.includes(r.type as EventType)) return null;
  if (!ACTIONS.includes(r.action as EventAction)) return null;
  if (!LEVELS.includes(r.riskLevel as RiskLevel)) return null;
  const c = (r.counts ?? {}) as Record<string, unknown>;
  const rules = Array.isArray(r.rules)
    ? r.rules
        .filter((x): x is string => typeof x === 'string' && (INJECTION_RULE_IDS.has(x) || SENSITIVE_RULE_IDS.has(x)))
        .slice(0, 20)
    : [];
  return {
    type: r.type as EventType,
    action: r.action as EventAction,
    riskLevel: r.riskLevel as RiskLevel,
    counts: { injection: count(c.injection), secret: count(c.secret), pii: count(c.pii) },
    rules: [...new Set(rules)],
  };
}

export function hostnameOf(url: string | undefined): string {
  if (!url) return 'unknown';
  try {
    const u = new URL(url);
    if (u.protocol === 'file:') return 'local-file';
    const h = u.hostname.toLowerCase();
    return HOST_RE.test(h) ? h : 'unknown';
  } catch {
    return 'unknown';
  }
}
