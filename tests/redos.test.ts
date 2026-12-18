import { describe, expect, it } from 'vitest';
import { INJECTION_RULES, SENSITIVE_RULES, detectSensitive, detectInjection } from '../src/engine';

/**
 * Hostile pages control the text we scan. Every regex must stay fast on
 * pathological input, or a page could freeze the extension (ReDoS).
 */
const N = 50_000;
const NASTY = [
  'a'.repeat(N),
  'A'.repeat(N),
  '0'.repeat(N),
  '1 '.repeat(N / 2),
  'ignore '.repeat(N / 7),
  'ignore previous '.repeat(N / 16),
  '-----BEGIN RSA PRIVATE KEY-----' + 'A'.repeat(N),
  'eyJ' + 'a'.repeat(N) + '.eyJ' + 'a'.repeat(100),
  'password=' + 'x1'.repeat(N / 2),
  'postgres://' + 'a'.repeat(N),
  '![' + 'a'.repeat(N),
  'a@'.repeat(N / 2),
  '+1 '.repeat(N / 3),
  'bearer ' + 'aB1'.repeat(N / 3),
];

describe('regex safety (ReDoS)', () => {
  it.each(INJECTION_RULES.map((r) => [r.id, r] as const))('injection rule %s is linear-time', (_id, rule) => {
    for (const s of NASTY) {
      const t0 = performance.now();
      rule.pattern.exec(s);
      expect(performance.now() - t0, `${rule.id} on ${s.slice(0, 20)}`).toBeLessThan(250);
    }
  });

  it.each(SENSITIVE_RULES.map((r) => [r.id, r] as const))('sensitive rule %s is linear-time', (_id, rule) => {
    const re = new RegExp(rule.pattern.source, rule.pattern.flags);
    for (const s of NASTY) {
      re.lastIndex = 0;
      const t0 = performance.now();
      let guard = 0;
      while (re.exec(s) && guard++ < 100) {
        /* iterate */
      }
      expect(performance.now() - t0, `${rule.id} on ${s.slice(0, 20)}`).toBeLessThan(250);
    }
  });

  it('full pipeline stays bounded on a 200 KB hostile input', () => {
    const big = NASTY.join('\n').slice(0, 200_000);
    const t0 = performance.now();
    detectSensitive(big, { sensitivity: 'strict', secrets: true, pii: true });
    detectInjection([{ id: 1, text: big, hidden: true, source: 'text' }], { sensitivity: 'strict' });
    expect(performance.now() - t0).toBeLessThan(3000);
  });
});
