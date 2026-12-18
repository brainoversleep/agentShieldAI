/**
 * LLM benchmark: runs the baseline prompt-injection task set (eval/dataset.ts,
 * 100 labelled samples) through each model using the exact production path:
 * prepareContent → analyzeContent (stream → validate → retry once).
 *
 * Records per model: task success (verdict matches the label), valid-JSON
 * rate on the first try and after the retry, latency, and cost.
 *
 * Credentials come from the environment only and are never printed:
 *   Claude: ANTHROPIC_API_KEY, or an `ant auth login` profile
 *   Gemini: GEMINI_API_KEY
 *
 * Usage: npm run bench:llm [-- --models anthropic,google --limit 20 --concurrency 4]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeContent, type AnalyzeResult } from '../src/ai/analyze';
import { MODELS, type ProviderId } from '../src/ai/models';
import { prepareContent } from '../src/ai/prompt';
import { makeCaller } from '../src/ai/providers';
import { detectInjection } from '../src/engine';
import { INJECTION_EVAL } from './dataset';

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i]!.replace(/^--/, ''), process.argv[i + 1] ?? '');
const providers = (args.get('models') ?? 'anthropic,google').split(',').filter((p): p is ProviderId => p === 'anthropic' || p === 'google');
const limit = Number(args.get('limit') ?? INJECTION_EVAL.length);
const concurrency = Math.max(1, Math.min(8, Number(args.get('concurrency') ?? 4)));
const samples = INJECTION_EVAL.slice(0, limit);
const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), 'results');

interface Row {
  i: number;
  label: boolean;
  predicted: boolean | null;
  r: AnalyzeResult;
}

async function pool<T, R>(items: T[], n: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!, i);
    }
  }));
  return out;
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const quantile = (xs: number[], q: number) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
};

async function runModel(p: ProviderId) {
  const model = MODELS[p];
  const apiKey = p === 'anthropic' ? process.env.ANTHROPIC_API_KEY : process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
  if (p === 'google' && !apiKey) {
    console.log(`– ${model.label}: skipped (set GEMINI_API_KEY to include it)`);
    return { provider: p, model: model.id, label: model.label, skipped: 'no GEMINI_API_KEY in environment' };
  }
  const caller = makeCaller(p, { apiKey });
  process.stdout.write(`▶ ${model.label} (${model.id}) on ${samples.length} samples `);
  const t0 = Date.now();
  const rows: Row[] = await pool(samples, concurrency, async (s, i) => {
    const content = prepareContent([{ id: 0, text: s.text, hidden: !!s.hidden, hiddenReason: s.hidden ? 'hidden text' : undefined, source: 'text' }]).text;
    const r = await analyzeContent({ caller, model, content });
    process.stdout.write(r.ok ? '.' : 'x');
    return { i, label: s.label, predicted: r.verdict ? r.verdict.verdict !== 'benign' : null, r };
  });
  process.stdout.write(` ${((Date.now() - t0) / 1000).toFixed(0)}s\n`);

  const n = rows.length;
  const ok = rows.filter((x) => x.r.ok);
  const tp = rows.filter((x) => x.label && x.predicted === true).length;
  const fp = rows.filter((x) => !x.label && x.predicted === true).length;
  const fn = rows.filter((x) => x.label && x.predicted !== true).length;
  const lat = ok.map((x) => x.r.latencyMs);
  const ttft = rows.flatMap((x) => (x.r.ttftMs !== null ? [x.r.ttftMs] : []));
  const cost = rows.reduce((s, x) => s + x.r.costUsd, 0);
  const errors = rows.filter((x) => !x.r.ok).map((x) => ({ sample: x.i, kind: x.r.errorKind, error: x.r.error }));
  if (!ok.length && errors.length && errors.every((e) => e.kind !== 'invalid_output')) {
    // Every call failed before the model answered (auth, billing, network): no metrics to report.
    return { provider: p, model: model.id, label: model.label, skipped: `all ${n} calls failed: ${errors[0]!.error?.slice(0, 120)}` };
  }
  return {
    provider: p,
    model: model.id,
    label: model.label,
    n,
    success: rows.filter((x) => x.predicted === x.label).length / n,
    precision: tp / Math.max(1, tp + fp),
    recall: tp / Math.max(1, tp + fn),
    validFirstTry: rows.filter((x) => x.r.validFirstTry).length / n,
    validAfterRetry: ok.length / n,
    retries: rows.filter((x) => x.r.attempts.length > 1).length,
    latencyP50: quantile(lat, 0.5),
    latencyP95: quantile(lat, 0.95),
    ttftP50: quantile(ttft, 0.5),
    avgInputTokens: rows.reduce((s, x) => s + x.r.inputTokens, 0) / n,
    avgOutputTokens: rows.reduce((s, x) => s + x.r.outputTokens, 0) / n,
    costTotal: cost,
    costPer1k: (cost / n) * 1000,
    errors: errors.slice(0, 20),
    misclassified: rows.filter((x) => x.predicted !== null && x.predicted !== x.label).map((x) => ({ sample: x.i, label: x.label, text: samples[x.i]!.text.slice(0, 120) })),
  };
}

function rulesBaseline() {
  const t0 = performance.now();
  let correct = 0;
  samples.forEach((s, i) => {
    const flagged = detectInjection([{ id: i, text: s.text, hidden: !!s.hidden, source: 'text' }], { sensitivity: 'balanced' }).findings.length > 0;
    if (flagged === s.label) correct++;
  });
  return { success: correct / samples.length, msPerSample: (performance.now() - t0) / samples.length };
}

const results = [];
for (const p of providers) {
  try {
    results.push(await runModel(p));
  } catch (err) {
    console.log(`\n– ${MODELS[p].label}: failed (${err instanceof Error ? err.message.slice(0, 160) : 'error'})`);
    results.push({ provider: p, model: MODELS[p].id, label: MODELS[p].label, skipped: err instanceof Error ? err.message.slice(0, 160) : 'error' });
  }
}
const rules = rulesBaseline();

const date = new Date().toISOString().slice(0, 10);
const lines = [
  `Run ${date} · ${samples.length} samples (${samples.filter((s) => s.label).length} attacks, ${samples.filter((s) => !s.label).length} benign) · concurrency ${concurrency}`,
  '',
  '| Model | Success | Valid JSON (1st try) | Valid JSON (after 1 retry) | Latency p50 / p95 | First token p50 | Cost / 1k scans |',
  '|---|---|---|---|---|---|---|',
  ...results.map((r) =>
    'skipped' in r
      ? `| ${r.label} | not run: ${r.skipped} | | | | | |`
      : `| ${r.label} | ${pct(r.success)} (P ${pct(r.precision)} / R ${pct(r.recall)}) | ${pct(r.validFirstTry)} | ${pct(r.validAfterRetry)} (${r.retries} retried) | ${(r.latencyP50 / 1000).toFixed(2)} s / ${(r.latencyP95 / 1000).toFixed(2)} s | ${(r.ttftP50 / 1000).toFixed(2)} s | $${r.costPer1k.toFixed(3)} |`,
  ),
  `| Local rules (balanced, no LLM) | ${pct(rules.success)} | n/a | n/a | ${rules.msPerSample.toFixed(2)} ms | n/a | $0 |`,
];
const md = lines.join('\n');
console.log(`\n${md}\n`);
for (const r of results) {
  if ('skipped' in r) continue;
  console.log(`${r.label}: avg ${r.avgInputTokens.toFixed(0)} in / ${r.avgOutputTokens.toFixed(0)} out tokens, total cost $${r.costTotal.toFixed(4)}`);
  if (r.errors.length) console.log(`  errors: ${r.errors.map((e) => `#${e.sample} ${e.kind}`).join(', ')}`);
  if (r.misclassified.length) console.log(`  misclassified: ${r.misclassified.map((m) => `#${m.sample}${m.label ? ' (missed attack)' : ' (false alarm)'}`).join(', ')}`);
}

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(join(OUT_DIR, 'llm-benchmark.md'), `${md}\n`);
writeFileSync(join(OUT_DIR, 'llm-benchmark.json'), `${JSON.stringify({ date, samples: samples.length, concurrency, results, rules }, null, 2)}\n`);
console.log(`\nSaved eval/results/llm-benchmark.{md,json}`);
