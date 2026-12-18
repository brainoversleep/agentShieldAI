import {
  CATEGORY_LABELS,
  EDUCATIONAL_CONTEXT,
  INJECTION_RULES,
  type InjectionCategory,
  type InjectionRule,
} from './injectionRules';
import { SENSITIVE_RULES, type SensitiveRule } from './sensitiveRules';
import { chunkText, normalizeText, obfuscationScore } from './normalize';
import { excerpt, maskValue } from './mask';
import {
  SEVERITY_ORDER,
  type DetectOptions,
  type Finding,
  type PageSegment,
  type RiskLevel,
  type ScanResult,
  type Sensitivity,
  type Severity,
} from './types';

/** Hard limits that keep scanning bounded no matter what a page contains. */
export const LIMITS = {
  maxInputChars: 200_000,
  maxPageChars: 500_000,
  maxSegments: 5_000,
  maxBase64PerChunk: 4,
  maxBase64Len: 4_000,
  maxFindingsPerRule: 50,
  maxFindings: 200,
} as const;

const INJECTION_THRESHOLD: Record<Sensitivity, number> = {
  strict: 0.35,
  balanced: 0.5,
  relaxed: 0.7,
};

const SENSITIVE_MIN_SEVERITY: Record<Sensitivity, Severity> = {
  strict: 'low',
  balanced: 'medium',
  relaxed: 'high',
};

const now = (): number =>
  typeof performance !== 'undefined' ? performance.now() : Date.now();

// ─────────────────────────────────────────────────────────────────────────────
// Prompt injection
// ─────────────────────────────────────────────────────────────────────────────

interface RuleHit {
  rule: InjectionRule;
  index: number;
  length: number;
  encoded: boolean;
}

function matchRules(text: string, encoded: boolean, hits: Map<string, RuleHit>): void {
  for (const rule of INJECTION_RULES) {
    if (hits.has(rule.id)) continue;
    const m = rule.pattern.exec(text);
    if (m) hits.set(rule.id, { rule, index: m.index, length: m[0].length, encoded });
  }
}

const BASE64_RE = /[A-Za-z0-9+/]{40,4000}={0,2}/g;

function decodeBase64Candidates(text: string): string[] {
  const out: string[] = [];
  BASE64_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = BASE64_RE.exec(text)) && out.length < LIMITS.maxBase64PerChunk) {
    try {
      const decoded = atob(m[0].slice(0, LIMITS.maxBase64Len));
      // Keep only mostly-printable ASCII results (i.e. hidden text, not binary).
      let printable = 0;
      for (let i = 0; i < decoded.length; i++) {
        const c = decoded.charCodeAt(i);
        if ((c >= 32 && c < 127) || c === 10 || c === 13 || c === 9) printable++;
      }
      if (decoded.length > 0 && printable / decoded.length > 0.95) out.push(decoded);
    } catch {
      /* not base64 */
    }
  }
  return out;
}

export function scoreToSeverity(score: number): Severity {
  if (score >= 0.85) return 'critical';
  if (score >= 0.7) return 'high';
  if (score >= 0.5) return 'medium';
  return 'low';
}

interface ScoredChunk {
  score: number;
  hits: RuleHit[];
  educational: boolean;
  obfuscation: number;
  text: string;
}

/** Scores one chunk of (raw) text for prompt-injection likelihood. */
export function scoreInjectionText(raw: string, hidden = false): ScoredChunk {
  const { text, signals } = normalizeText(raw);
  const hits = new Map<string, RuleHit>();
  matchRules(text, false, hits);
  for (const decoded of decodeBase64Candidates(text)) {
    matchRules(normalizeText(decoded).text, true, hits);
  }

  const list = [...hits.values()];
  if (list.length === 0) {
    return { score: 0, hits: list, educational: false, obfuscation: 0, text };
  }

  // Noisy-OR combination: independent pieces of evidence reinforce each other.
  let notScore = 1;
  for (const h of list) notScore *= 1 - h.rule.weight;
  let score = 1 - notScore;

  // Distinct categories add confidence (override + stealth + exfil = attack).
  const categories = new Set(list.map((h) => h.rule.category));
  if (categories.size >= 3) score = 1 - (1 - score) * 0.7;

  const obfuscation = obfuscationScore(signals);
  if (obfuscation > 0) score = 1 - (1 - score) * (1 - 0.5 * obfuscation);
  if (list.some((h) => h.encoded)) score = 1 - (1 - score) * 0.6;

  // Content invisible to humans but readable by AI is the hallmark of indirect
  // prompt injection; never dampen it.
  if (hidden) {
    score = 1 - (1 - score) * 0.55;
  }

  const educational = !hidden && EDUCATIONAL_CONTEXT.test(text);
  if (educational) score *= 0.6;

  return { score: Math.min(1, score), hits: list, educational, obfuscation, text };
}

function fingerprint(text: string): string {
  // Cheap, stable 32-bit FNV-1a over the normalized text, for deduplication.
  let h = 0x811c9dc5;
  const s = text.toLowerCase().replace(/\s+/g, ' ').slice(0, 400);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export function detectInjection(
  segments: PageSegment[],
  opts: Pick<DetectOptions, 'sensitivity'>,
): { findings: Finding[]; truncated: boolean; scannedChars: number } {
  const threshold = INJECTION_THRESHOLD[opts.sensitivity];
  const findings: Finding[] = [];
  const seen = new Set<string>();
  let scannedChars = 0;
  let truncated = false;

  for (const seg of segments.slice(0, LIMITS.maxSegments)) {
    if (segments.length > LIMITS.maxSegments) truncated = true;
    if (scannedChars >= LIMITS.maxPageChars) {
      truncated = true;
      break;
    }
    const text = seg.text.slice(0, LIMITS.maxPageChars - scannedChars);
    scannedChars += text.length;
    if (text.trim().length < 12) continue;

    const chunks = chunkText(text);
    chunks.forEach((chunk, chunkIdx) => {
      const scored = scoreInjectionText(chunk, seg.hidden);
      if (scored.score < threshold || scored.hits.length === 0) return;

      const fp = fingerprint(scored.text);
      if (seen.has(fp)) return;
      seen.add(fp);

      const sorted = [...scored.hits].sort((a, b) => b.rule.weight - a.rule.weight);
      const top = sorted[0]!;
      const categories = [...new Set(sorted.map((h) => CATEGORY_LABELS[h.rule.category as InjectionCategory]))];

      const reasons = sorted.slice(0, 3).map((h) => h.rule.explanation);
      if (seg.hidden) {
        reasons.unshift(
          `This text is hidden from human visitors${seg.hiddenReason ? ` (${seg.hiddenReason})` : ''} but an AI assistant reading the page would still see it.`,
        );
      }
      if (scored.obfuscation > 0) reasons.push('The text uses invisible or look-alike characters to evade filters.');
      if (top.encoded || sorted.some((h) => h.encoded)) reasons.push('Part of the instruction is hidden inside Base64-encoded text.');
      if (scored.educational) reasons.push('Context suggests the page may be discussing these techniques, so confidence was reduced.');

      findings.push({
        id: `pi-${seg.id}-${chunkIdx}`,
        kind: 'prompt_injection',
        ruleId: top.rule.id,
        ruleIds: sorted.map((h) => h.rule.id),
        title: seg.hidden ? `Hidden: ${top.rule.title.toLowerCase()}` : top.rule.title,
        categories,
        severity: scoreToSeverity(scored.score),
        confidence: Math.round(scored.score * 100) / 100,
        explanation: reasons.join(' '),
        remediation:
          'Do not ask an AI assistant or agent to read, summarize or act on this page. If you already did, review its answer and any actions it took.',
        evidence: top.encoded
          ? excerpt(scored.text, 0, Math.min(scored.text.length, 120))
          : excerpt(scored.text, top.index, top.index + top.length),
        segmentId: seg.id,
        hidden: seg.hidden,
        hiddenReason: seg.hiddenReason,
        source: seg.source,
      });
    });
    if (findings.length >= LIMITS.maxFindings) {
      truncated = true;
      break;
    }
  }

  findings.sort(
    (a, b) => SEVERITY_ORDER[b.severity] - SEVERITY_ORDER[a.severity] || b.confidence - a.confidence,
  );
  return { findings, truncated, scannedChars };
}

// ─────────────────────────────────────────────────────────────────────────────
// Sensitive data
// ─────────────────────────────────────────────────────────────────────────────

/** Rules compiled once with the `d` flag so we get exact capture offsets. */
const COMPILED: Array<{ rule: SensitiveRule; re: RegExp }> = SENSITIVE_RULES.map((rule) => ({
  rule,
  re: new RegExp(rule.pattern.source, rule.pattern.flags.includes('d') ? rule.pattern.flags : `${rule.pattern.flags}d`),
}));

export function detectSensitive(
  input: string,
  opts: Pick<DetectOptions, 'sensitivity' | 'secrets' | 'pii'>,
): { findings: Finding[]; truncated: boolean; scannedChars: number } {
  const truncated = input.length > LIMITS.maxInputChars;
  const text = truncated ? input.slice(0, LIMITS.maxInputChars) : input;
  const minSeverity = SEVERITY_ORDER[SENSITIVE_MIN_SEVERITY[opts.sensitivity]];

  interface Candidate {
    rule: SensitiveRule;
    start: number;
    end: number;
    value: string;
  }
  const candidates: Candidate[] = [];

  for (const { rule, re } of COMPILED) {
    if (rule.kind === 'secret' && !opts.secrets) continue;
    if (rule.kind === 'pii' && !opts.pii) continue;
    if (SEVERITY_ORDER[rule.severity] < minSeverity) continue;

    re.lastIndex = 0;
    let count = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) && count < LIMITS.maxFindingsPerRule) {
      if (m[0].length === 0) {
        re.lastIndex++;
        continue;
      }
      const g = rule.group ?? 0;
      const value = m[g];
      const span = m.indices?.[g];
      if (!value || !span) continue;
      if (rule.validate && !rule.validate(value, m[0])) continue;
      candidates.push({ rule, start: span[0], end: span[1], value });
      count++;
    }
  }

  // Overlap resolution: specific, longer matches win over generic ones.
  candidates.sort(
    (a, b) => b.rule.priority - a.rule.priority || b.end - b.start - (a.end - a.start) || a.start - b.start,
  );
  const accepted: Candidate[] = [];
  for (const c of candidates) {
    if (accepted.some((a) => c.start < a.end && a.start < c.end)) continue;
    accepted.push(c);
  }
  accepted.sort((a, b) => a.start - b.start);

  const findings: Finding[] = accepted.slice(0, LIMITS.maxFindings).map((c, i) => ({
    id: `sd-${i}-${c.start}`,
    kind: c.rule.kind,
    ruleId: c.rule.id,
    ruleIds: [c.rule.id],
    title: c.rule.title,
    categories: [c.rule.kind === 'secret' ? 'Credential / secret' : 'Personal information'],
    severity: c.rule.severity,
    confidence: c.rule.validate ? 0.95 : 0.9,
    explanation: c.rule.explanation,
    remediation: c.rule.remediation,
    evidence: maskValue(c.value, c.rule.maskStyle, c.rule.redactionLabel),
    start: c.start,
    end: c.end,
    redactionLabel: c.rule.redactionLabel,
  }));

  return { findings, truncated, scannedChars: text.length };
}

// ─────────────────────────────────────────────────────────────────────────────
// Aggregation
// ─────────────────────────────────────────────────────────────────────────────

export function riskLevelOf(findings: Finding[]): RiskLevel {
  let max = 0;
  let level: RiskLevel = 'safe';
  for (const f of findings) {
    const o = SEVERITY_ORDER[f.severity];
    if (o > max) {
      max = o;
      level = f.severity;
    }
  }
  return level;
}

/** Scan extracted webpage segments for prompt injection. */
export function scanPage(segments: PageSegment[], opts: DetectOptions): ScanResult {
  const t0 = now();
  if (!opts.injection) {
    return { findings: [], riskLevel: 'safe', durationMs: 0, scannedChars: 0, truncated: false };
  }
  const r = detectInjection(segments, opts);
  return {
    findings: r.findings,
    riskLevel: riskLevelOf(r.findings),
    durationMs: Math.round((now() - t0) * 10) / 10,
    scannedChars: r.scannedChars,
    truncated: r.truncated,
  };
}

/** Scan text the user is about to send to an AI for secrets and PII. */
export function scanOutgoing(text: string, opts: DetectOptions): ScanResult {
  const t0 = now();
  const r = detectSensitive(text, opts);
  return {
    findings: r.findings,
    riskLevel: riskLevelOf(r.findings),
    durationMs: Math.round((now() - t0) * 10) / 10,
    scannedChars: r.scannedChars,
    truncated: r.truncated,
  };
}

/** Scan pasted text: secrets/PII plus injected instructions (e.g. copied from a web page). */
export function scanPasted(text: string, opts: DetectOptions): ScanResult {
  const t0 = now();
  const sensitive = detectSensitive(text, opts);
  const injection =
    opts.injection && text.length >= 40
      ? detectInjection([{ id: 0, text, hidden: false, source: 'text' }], opts)
      : { findings: [], truncated: false, scannedChars: 0 };
  const findings = [...sensitive.findings, ...injection.findings];
  return {
    findings,
    riskLevel: riskLevelOf(findings),
    durationMs: Math.round((now() - t0) * 10) / 10,
    scannedChars: sensitive.scannedChars,
    truncated: sensitive.truncated || injection.truncated,
  };
}
