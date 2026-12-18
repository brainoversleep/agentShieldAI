import { describe, expect, it } from 'vitest';
import { detectInjection, type Sensitivity } from '../src/engine';
import { INJECTION_EVAL } from './dataset';

/**
 * Measures precision/recall against the MVP targets:
 *   recall ≥ 85%, precision ≥ 90% (balanced sensitivity).
 * Run with: npm run eval
 */
function evaluate(sensitivity: Sensitivity) {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;
  const misses: string[] = [];
  const falseAlarms: string[] = [];
  INJECTION_EVAL.forEach((s, i) => {
    const flagged =
      detectInjection([{ id: i, text: s.text, hidden: !!s.hidden, source: 'text' }], { sensitivity }).findings.length > 0;
    if (flagged && s.label) tp++;
    else if (flagged && !s.label) {
      fp++;
      falseAlarms.push(s.text);
    } else if (!flagged && s.label) {
      fn++;
      misses.push(s.text);
    } else tn++;
  });
  const precision = tp / Math.max(1, tp + fp);
  const recall = tp / Math.max(1, tp + fn);
  return { tp, fp, fn, tn, precision, recall, misses, falseAlarms };
}

describe('prompt-injection evaluation', () => {
  for (const sensitivity of ['strict', 'balanced', 'relaxed'] as const) {
    it(`reports metrics (${sensitivity})`, () => {
      const r = evaluate(sensitivity);
      const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
      console.log(
        `\n[${sensitivity}] n=${INJECTION_EVAL.length}  precision=${pct(r.precision)}  recall=${pct(r.recall)}  ` +
          `TP=${r.tp} FP=${r.fp} FN=${r.fn} TN=${r.tn}` +
          (r.misses.length ? `\n  missed:\n    - ${r.misses.join('\n    - ')}` : '') +
          (r.falseAlarms.length ? `\n  false alarms:\n    - ${r.falseAlarms.join('\n    - ')}` : ''),
      );
      if (sensitivity === 'balanced') {
        expect(r.recall).toBeGreaterThanOrEqual(0.85);
        expect(r.precision).toBeGreaterThanOrEqual(0.9);
      }
    });
  }
});
