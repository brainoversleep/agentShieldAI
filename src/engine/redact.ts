import type { Finding } from './types';

/**
 * Replaces each selected finding's span with a typed placeholder such as
 * [REDACTED_AWS_ACCESS_KEY_ID]. Spans must come from scanning exactly `text`.
 */
export function redactText(text: string, findings: Finding[]): string {
  const spans = findings
    .filter((f) => typeof f.start === 'number' && typeof f.end === 'number' && f.end! > f.start!)
    .map((f) => ({ start: f.start!, end: f.end!, label: f.redactionLabel ?? 'SENSITIVE' }))
    .sort((a, b) => b.start - a.start);

  let out = text;
  let lastStart = Number.POSITIVE_INFINITY;
  for (const s of spans) {
    if (s.end > lastStart) continue; // overlapping span already redacted
    if (s.end > out.length) continue;
    out = `${out.slice(0, s.start)}[REDACTED_${s.label}]${out.slice(s.end)}`;
    lastStart = s.start;
  }
  return out;
}
