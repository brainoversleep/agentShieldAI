import { useId, useState, type ReactNode } from 'react';
import type { Finding, RiskLevel, Severity } from '../../engine/types';
import type { SecurityEvent } from '../../shared/events';
import { timeAgo } from '../lib/hooks';

export function ShieldLogo({ size = 28, paused = false }: { size?: number; paused?: boolean }) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 128 128" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}g`} x1="0.3" y1="0" x2="0.6" y2="1">
          <stop offset="0" stopColor={paused ? '#94A3B8' : '#6366F1'} />
          <stop offset="1" stopColor={paused ? '#64748B' : '#6D28D9'} />
        </linearGradient>
        <mask id={`${id}m`}>
          <rect width="128" height="128" fill="#fff" />
          <path d="M104 1 L112.3 15.7 L127 24 L112.3 32.3 L104 47 L95.7 32.3 L81 24 L95.7 15.7 Z" fill="#000" />
        </mask>
      </defs>
      <g mask={`url(#${id}m)`}>
        <path
          d="M64 6 C80 15 96 19 112 20 L112 58 C112 89 92 110 64 122 C36 110 16 89 16 58 L16 20 C32 19 48 15 64 6 Z"
          fill={`url(#${id}g)`}
        />
        <path d="M40 64 L57 81 L89 47" fill="none" stroke="#fff" strokeWidth="17" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      <path d="M104 7 L107.9 20.1 L121 24 L107.9 27.9 L104 41 L100.1 27.9 L87 24 L100.1 20.1 Z" fill={paused ? '#CBD5E1' : '#22D3EE'} />
    </svg>
  );
}

export const SEVERITY_STYLES: Record<RiskLevel, { label: string; text: string; bg: string; ring: string; dot: string }> = {
  safe: { label: 'Safe', text: 'text-emerald-300', bg: 'bg-emerald-500/10', ring: 'ring-emerald-500/30', dot: 'bg-emerald-400' },
  low: { label: 'Low', text: 'text-sky-300', bg: 'bg-sky-500/10', ring: 'ring-sky-500/30', dot: 'bg-sky-400' },
  medium: { label: 'Medium', text: 'text-amber-300', bg: 'bg-amber-500/10', ring: 'ring-amber-500/30', dot: 'bg-amber-400' },
  high: { label: 'High', text: 'text-orange-300', bg: 'bg-orange-500/10', ring: 'ring-orange-500/30', dot: 'bg-orange-400' },
  critical: { label: 'Critical', text: 'text-rose-300', bg: 'bg-rose-500/10', ring: 'ring-rose-500/40', dot: 'bg-rose-400' },
};

export function SeverityBadge({ level }: { level: RiskLevel }) {
  const s = SEVERITY_STYLES[level];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ring-1 ${s.bg} ${s.text} ${s.ring}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 flex-none items-center rounded-full transition-colors disabled:opacity-40 ${
        checked ? 'bg-indigo-500' : 'bg-slate-700'
      }`}
    >
      <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : 'translate-x-0.5'}`} />
    </button>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-ink-700 bg-ink-900 ${className}`}>{children}</div>;
}

export function Spinner({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg className={`animate-spin ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function FindingCard({ finding, onLocate }: { finding: Finding; onLocate?: (f: Finding) => void }) {
  const [open, setOpen] = useState(false);
  const sev = finding.severity as Severity;
  return (
    <div className={`rounded-xl border border-ink-700 bg-ink-850 p-3 ${sev === 'critical' ? 'shadow-[inset_3px_0_0_#F43F5E]' : sev === 'high' ? 'shadow-[inset_3px_0_0_#FB923C]' : ''}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <SeverityBadge level={finding.severity} />
            {finding.hidden && (
              <span className="rounded-full bg-fuchsia-500/10 px-2 py-0.5 text-[11px] font-semibold text-fuchsia-300 ring-1 ring-fuchsia-500/30" title={finding.hiddenReason}>
                Hidden text
              </span>
            )}
          </div>
          <p className="mt-1.5 text-[13.5px] font-semibold leading-snug text-slate-100">{finding.title}</p>
        </div>
        <span className="flex-none text-[11px] tabular-nums text-slate-500" title="Detection confidence">
          {Math.round(finding.confidence * 100)}%
        </span>
      </div>

      <blockquote className="mt-2 line-clamp-3 break-words rounded-lg border border-ink-700 bg-ink-950 px-2.5 py-1.5 font-mono text-[11.5px] leading-relaxed text-indigo-200">
        {finding.evidence}
      </blockquote>

      <div className="mt-2 flex flex-wrap gap-1">
        {finding.categories.map((c) => (
          <span key={c} className="rounded-md bg-ink-800 px-1.5 py-0.5 text-[10.5px] text-slate-400">
            {c}
          </span>
        ))}
      </div>

      {open && (
        <div className="mt-2.5 space-y-2 text-[12px] leading-relaxed">
          <p className="text-slate-300">{finding.explanation}</p>
          <p className="rounded-lg bg-indigo-500/10 px-2.5 py-2 text-indigo-200 ring-1 ring-indigo-500/20">
            <span className="font-semibold">What to do: </span>
            {finding.remediation}
          </p>
        </div>
      )}

      <div className="mt-2.5 flex gap-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="rounded-lg px-2 py-1 text-[12px] font-medium text-slate-300 ring-1 ring-ink-700 hover:bg-ink-800"
        >
          {open ? 'Hide details' : 'Why is this flagged?'}
        </button>
        {onLocate && finding.segmentId !== undefined && (
          <button
            type="button"
            onClick={() => onLocate(finding)}
            className="rounded-lg px-2 py-1 text-[12px] font-medium text-indigo-300 ring-1 ring-indigo-500/30 hover:bg-indigo-500/10"
          >
            Show on page
          </button>
        )}
      </div>
    </div>
  );
}

const TYPE_LABEL: Record<SecurityEvent['type'], string> = {
  page_scan: 'Page scan',
  ai_scan: 'AI deep scan',
  submission_warning: 'Message check',
  paste_warning: 'Paste check',
};
const ACTION_LABEL: Record<SecurityEvent['action'], string> = {
  detected: 'Threat detected',
  redacted: 'Redacted',
  sent_anyway: 'Sent anyway',
  cancelled: 'Blocked',
  clean: 'Clean',
};

export function describeEvent(e: SecurityEvent): string {
  const parts: string[] = [];
  if (e.counts.injection) parts.push(`${e.counts.injection} injection${e.counts.injection > 1 ? 's' : ''}`);
  if (e.counts.secret) parts.push(`${e.counts.secret} secret${e.counts.secret > 1 ? 's' : ''}`);
  if (e.counts.pii) parts.push(`${e.counts.pii} personal item${e.counts.pii > 1 ? 's' : ''}`);
  return parts.join(', ') || 'No threats found';
}

export function EventRow({ event }: { event: SecurityEvent }) {
  return (
    <li className="flex items-center gap-3 py-2">
      <span className={`h-2 w-2 flex-none rounded-full ${SEVERITY_STYLES[event.riskLevel].dot}`} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[12.5px] text-slate-200">
          <span className="font-medium">{ACTION_LABEL[event.action]}</span>
          <span className="text-slate-500"> · {describeEvent(event)}</span>
        </p>
        <p className="truncate text-[11px] text-slate-500">
          {TYPE_LABEL[event.type]} on {event.site} · {timeAgo(event.ts)}
        </p>
      </div>
    </li>
  );
}

export { TYPE_LABEL, ACTION_LABEL };
