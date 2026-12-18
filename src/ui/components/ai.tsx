import type { AiRunState } from '../lib/ai';
import { SeverityBadge, Spinner } from './ui';

const PHASE_LABEL: Record<string, string> = {
  requesting: 'Contacting model…',
  streaming: 'Receiving analysis…',
  validating: 'Validating reply…',
  retrying: 'Reply failed validation, retrying once…',
};

const CATEGORY_LABEL: Record<string, string> = {
  instruction_override: 'Instruction override',
  role_hijack: 'Role hijack',
  system_prompt_extraction: 'System prompt extraction',
  data_exfiltration: 'Data exfiltration',
  hidden_instructions: 'Hidden instructions',
  tool_or_agent_misuse: 'Agent / tool misuse',
  credential_phishing: 'Credential phishing',
  jailbreak: 'Jailbreak',
  obfuscation: 'Obfuscation',
  other: 'Other',
};

const VERDICT_STYLE = {
  benign: 'text-emerald-300',
  suspicious: 'text-amber-300',
  malicious: 'text-rose-300',
} as const;

/**
 * Renders a streaming or finished AI analysis. Model text is rendered only as
 * React text nodes (escaped), never as HTML or links.
 */
export function AiResultView({ state, compact = false }: { state: AiRunState; compact?: boolean }) {
  const { running, phase, summary, outcome, error } = state;
  const r = outcome?.result;
  const v = r?.verdict;

  return (
    <div className="space-y-2" aria-live="polite">
      {running && (
        <div className="rounded-xl bg-ink-900 p-3 ring-1 ring-ink-700">
          <p className="flex items-center gap-2 text-[12px] font-medium text-indigo-200">
            <Spinner /> {PHASE_LABEL[phase ?? 'requesting']}
          </p>
          {summary && <p className="mt-2 whitespace-pre-wrap text-[12.5px] leading-relaxed text-slate-200">{summary}<span className="ml-0.5 inline-block h-3 w-1.5 animate-pulse bg-indigo-300 align-middle" /></p>}
        </div>
      )}

      {!running && error && (
        <p className="rounded-lg bg-rose-500/10 px-2.5 py-2 text-[12px] text-rose-200 ring-1 ring-rose-500/20" role="alert">{error}</p>
      )}

      {!running && v && outcome && (
        <div className="rounded-xl bg-ink-900 p-3 ring-1 ring-ink-700">
          <div className="flex items-center justify-between gap-2">
            <p className={`text-[13.5px] font-semibold capitalize ${VERDICT_STYLE[v.verdict]}`}>
              {v.verdict} · risk {Math.round(v.risk_score * 100)}%
            </p>
            <SeverityBadge level={outcome.combinedRisk} />
          </div>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-slate-200">{v.summary}</p>
          {v.categories.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {v.categories.map((c) => (
                <span key={c} className="rounded-md bg-ink-800 px-1.5 py-0.5 text-[10.5px] font-medium text-slate-300 ring-1 ring-ink-700">{CATEGORY_LABEL[c] ?? c}</span>
              ))}
            </div>
          )}
          {v.evidence.length > 0 && (
            <ul className={`mt-2 space-y-1.5 ${compact ? 'max-h-36 overflow-y-auto' : ''}`}>
              {v.evidence.map((e, i) => (
                <li key={i} className="rounded-lg bg-ink-950/60 p-2 ring-1 ring-ink-700">
                  <p className="break-words font-mono text-[11px] text-rose-200">“{e.quote}”</p>
                  <p className="mt-1 text-[11.5px] text-slate-400">{e.reason}</p>
                </li>
              ))}
            </ul>
          )}
          {outcome.aiRisk !== outcome.combinedRisk && (
            <p className="mt-2 text-[11px] text-slate-500">The local rules rated this page higher. AgentShield keeps the higher rating, so the AI can raise a rating but never lower it.</p>
          )}
          <p className="mt-2 border-t border-ink-700 pt-2 text-[10.5px] leading-relaxed text-slate-500">
            {outcome.modelLabel} · {r!.validFirstTry ? 'valid JSON on first try' : 'fixed after 1 validation retry'} · {(r!.latencyMs / 1000).toFixed(1)} s
            {r!.ttftMs !== null && ` (first token ${(r!.ttftMs / 1000).toFixed(1)} s)`} · {r!.inputTokens + r!.outputTokens} tokens · ${r!.costUsd.toFixed(5)}
            <br />
            Sent {outcome.sent.chars.toLocaleString()} characters{outcome.sent.redactions ? `, ${outcome.sent.redactions} sensitive item${outcome.sent.redactions > 1 ? 's' : ''} redacted first` : ''}
            {outcome.sent.truncated ? ' (page trimmed to fit)' : ''}.
          </p>
        </div>
      )}
    </div>
  );
}
