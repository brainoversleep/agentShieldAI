/**
 * One AI analysis: stream → parse → validate → (on failure) retry once with
 * the validation errors → validate again. The extension and the benchmark both
 * use this same code path, so benchmark numbers describe what users get.
 */
import { buildRetryTurns, buildUserMessage, newNonce, SYSTEM_PROMPT, type ChatTurn } from './prompt';
import { validateReply, VERDICT_SCHEMA, type AiVerdict } from './schema';
import { costUsd, type ModelInfo } from './models';
import { ProviderError, type ErrorKind, type ModelCaller, type StopKind } from './providers';
import { peekJsonString } from './stream';

export const MAX_OUTPUT_TOKENS = 2_048;
export const MAX_ATTEMPTS = 2; // first try + one retry

export type AnalyzePhase = 'requesting' | 'streaming' | 'validating' | 'retrying';

export interface AttemptRecord {
  valid: boolean;
  errors: string[];
  stop: StopKind;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
  ttftMs: number | null;
}

export interface AnalyzeResult {
  ok: boolean;
  verdict?: AiVerdict;
  /** Valid JSON that passed every check on the first attempt. */
  validFirstTry: boolean;
  attempts: AttemptRecord[];
  error?: string;
  errorKind?: ErrorKind | 'invalid_output';
  model: string;
  latencyMs: number;
  ttftMs: number | null;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface AnalyzeOptions {
  caller: ModelCaller;
  model: ModelInfo;
  /** Prepared, already-redacted content (see prepareContent). */
  content: string;
  signal?: AbortSignal;
  onPhase?: (phase: AnalyzePhase, attempt: number) => void;
  /** Receives the partially streamed `summary` text as it grows. */
  onSummary?: (partial: string) => void;
}

export async function analyzeContent(o: AnalyzeOptions): Promise<AnalyzeResult> {
  const t0 = performance.now();
  const attempts: AttemptRecord[] = [];
  let turns: ChatTurn[] = [{ role: 'user', content: buildUserMessage(o.content, newNonce()) }];
  let verdict: AiVerdict | undefined;
  let failure: { kind: AnalyzeResult['errorKind']; message: string } | undefined;

  for (let n = 1; n <= MAX_ATTEMPTS; n++) {
    o.onPhase?.(n === 1 ? 'requesting' : 'retrying', n);
    let buf = '';
    let lastSummary = '';
    let streaming = false;
    try {
      const res = await o.caller({
        system: SYSTEM_PROMPT,
        turns,
        schema: VERDICT_SCHEMA as unknown as Record<string, unknown>,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        signal: o.signal,
        onText: (d) => {
          if (!streaming) { streaming = true; o.onPhase?.('streaming', n); }
          buf += d;
          const s = peekJsonString(buf, 'summary');
          if (s !== null && s !== lastSummary) { lastSummary = s; o.onSummary?.(s.slice(0, 400)); }
        },
      });
      o.onPhase?.('validating', n);
      const v = validateReply(res.text, o.content);
      const errors = v.ok ? [] : [...v.errors];
      if (!v.ok && res.stop !== 'end') errors.unshift(`the reply was cut off (stop reason: ${res.stop})`);
      attempts.push({ valid: v.ok, errors, stop: res.stop, inputTokens: res.inputTokens, outputTokens: res.outputTokens, durationMs: res.durationMs, ttftMs: res.ttftMs });
      if (v.ok) { verdict = v.value; failure = undefined; break; }
      failure = { kind: 'invalid_output', message: `The model's reply failed validation: ${errors.slice(0, 3).join('; ')}` };
      turns = buildRetryTurns(turns.slice(0, 1), res.text, errors);
    } catch (err) {
      const pe = err instanceof ProviderError ? err : new ProviderError('server', 'Unexpected error');
      failure = { kind: pe.kind, message: pe.message };
      break; // transport/auth errors are not retried here (the SDK already retries transient ones)
    }
  }

  const inputTokens = attempts.reduce((s, a) => s + a.inputTokens, 0);
  const outputTokens = attempts.reduce((s, a) => s + a.outputTokens, 0);
  return {
    ok: !!verdict,
    verdict,
    validFirstTry: attempts[0]?.valid === true,
    attempts,
    error: verdict ? undefined : failure?.message,
    errorKind: verdict ? undefined : failure?.kind,
    model: o.model.id,
    latencyMs: performance.now() - t0,
    ttftMs: attempts[0]?.ttftMs ?? null,
    inputTokens,
    outputTokens,
    costUsd: costUsd(o.model, inputTokens, outputTokens),
  };
}
