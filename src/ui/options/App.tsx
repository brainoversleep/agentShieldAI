import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Sensitivity } from '../../engine/types';
import type { SecurityEvent } from '../../shared/events';
import { sendToBackground, type Stats } from '../../shared/messages';
import { RETENTION_CHOICES, type Settings } from '../../shared/settings';
import { SITE_ADAPTERS } from '../../shared/sites';
import { useSettings } from '../lib/hooks';
import { ACTION_LABEL, Card, describeEvent, SeverityBadge, ShieldLogo, Toggle, TYPE_LABEL } from '../components/ui';
import { AiSettings } from './AiSettings';

type Section = 'overview' | 'protection' | 'ai' | 'history' | 'privacy';
const SECTIONS: Array<{ id: Section; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'protection', label: 'Protection' },
  { id: 'ai', label: 'AI analysis' },
  { id: 'history', label: 'Security history' },
  { id: 'privacy', label: 'Privacy & permissions' },
];

function initialSection(): Section {
  const h = location.hash.slice(1) as Section;
  return SECTIONS.some((s) => s.id === h) ? h : 'overview';
}

export function App() {
  const [settings, update, loaded] = useSettings();
  const [section, setSection] = useState<Section>(initialSection);
  const [events, setEvents] = useState<SecurityEvent[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);

  const refresh = useCallback(async () => {
    const [ev, st] = await Promise.all([sendToBackground({ type: 'list-events' }), sendToBackground({ type: 'get-stats' })]);
    if (ev.ok) setEvents(ev.events);
    if (st.ok) setStats(st.stats);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const go = (s: Section) => {
    setSection(s);
    history.replaceState(null, '', `#${s}`);
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-6xl gap-8 px-6 py-8">
      <aside className="sticky top-8 h-fit w-56 flex-none">
        <div className="mb-8 flex items-center gap-3">
          <ShieldLogo size={36} paused={!settings.protectionEnabled} />
          <div>
            <p className="text-[15px] font-semibold text-white">AgentShield AI</p>
            <p className="text-[12px] text-slate-500">v{chrome.runtime.getManifest().version}</p>
          </div>
        </div>
        <nav className="space-y-1" aria-label="Sections">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => go(s.id)}
              aria-current={section === s.id ? 'page' : undefined}
              className={`block w-full rounded-lg px-3 py-2 text-left text-[13.5px] font-medium transition ${
                section === s.id ? 'bg-indigo-500/15 text-indigo-200' : 'text-slate-400 hover:bg-ink-800 hover:text-slate-200'
              }`}
            >
              {s.label}
            </button>
          ))}
        </nav>
      </aside>

      <main className="min-w-0 flex-1 pb-16">
        {!loaded ? null : section === 'overview' ? (
          <Overview settings={settings} update={update} stats={stats} events={events} go={go} />
        ) : section === 'protection' ? (
          <Protection settings={settings} update={update} />
        ) : section === 'ai' ? (
          <AiSettings settings={settings} update={update} />
        ) : section === 'history' ? (
          <History settings={settings} update={update} events={events} refresh={refresh} />
        ) : (
          <Privacy />
        )}
      </main>
    </div>
  );
}

type Update = (patch: (s: Settings) => Settings) => void;

function PageTitle({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="mb-6">
      <h1 className="text-2xl font-semibold tracking-tight text-white">{title}</h1>
      <p className="mt-1 text-[14px] text-slate-400">{sub}</p>
    </div>
  );
}

function Row({ title, desc, children }: { title: string; desc: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-6 px-5 py-4">
      <div>
        <p className="text-[14px] font-medium text-slate-100">{title}</p>
        <p className="mt-0.5 text-[13px] leading-relaxed text-slate-400">{desc}</p>
      </div>
      <div className="flex-none pt-0.5">{children}</div>
    </div>
  );
}

// ── Overview ────────────────────────────────────────────────────────────────

function Overview({
  settings,
  update,
  stats,
  events,
  go,
}: {
  settings: Settings;
  update: Update;
  stats: Stats | null;
  events: SecurityEvent[];
  go: (s: Section) => void;
}) {
  const scans = stats?.byType.page_scan ?? 0;
  const tiles = [
    { label: 'Leaks prevented', value: stats?.secretsBlocked ?? 0, hint: 'Secrets & personal data redacted or blocked' },
    { label: 'Risky pages found', value: stats?.injectionPages ?? 0, hint: 'Pages with prompt-injection content' },
    { label: 'Pages scanned', value: scans, hint: 'Manual scans run' },
    { label: 'Events (30 days)', value: stats?.last30d ?? 0, hint: 'All logged security events' },
  ];
  return (
    <>
      <PageTitle title="Overview" sub="Your AI-browsing security at a glance. All numbers are computed locally." />
      <Card className={`mb-6 flex items-center gap-4 p-5 ${settings.protectionEnabled ? '' : 'ring-1 ring-amber-500/30'}`}>
        <ShieldLogo size={44} paused={!settings.protectionEnabled} />
        <div className="flex-1">
          <p className="text-[16px] font-semibold text-white">{settings.protectionEnabled ? 'You are protected' : 'Protection is paused'}</p>
          <p className="text-[13px] text-slate-400">
            {settings.protectionEnabled
              ? `Guarding ${SITE_ADAPTERS.filter((s) => settings.sites[s.id]).map((s) => s.name).join(' & ') || 'no AI sites'} · ${settings.sensitivity} sensitivity`
              : 'AgentShield will not check messages or scan pages until you turn it back on.'}
          </p>
        </div>
        <Toggle checked={settings.protectionEnabled} label="Protection" onChange={(v) => update((s) => ({ ...s, protectionEnabled: v }))} />
      </Card>

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {tiles.map((t) => (
          <Card key={t.label} className="p-4">
            <p className="text-[12px] font-medium text-slate-400">{t.label}</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums text-white">{t.value}</p>
            <p className="mt-1 text-[11.5px] text-slate-500">{t.hint}</p>
          </Card>
        ))}
      </div>

      <Card className="p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-white">Latest events</h2>
          <button type="button" onClick={() => go('history')} className="text-[13px] font-medium text-indigo-300 hover:text-indigo-200">
            View all →
          </button>
        </div>
        {events.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-slate-500">
            No events yet. Scan a page from the toolbar, or chat on ChatGPT or Gemini as usual.
          </p>
        ) : (
          <EventsTable events={events.slice(0, 6)} />
        )}
      </Card>
    </>
  );
}

// ── Protection ──────────────────────────────────────────────────────────────

const SENSITIVITY: Array<{ id: Sensitivity; label: string; desc: string }> = [
  { id: 'strict', label: 'Strict', desc: 'Flags more, including emails and phone numbers and weaker injection signals. Expect occasional false alarms.' },
  { id: 'balanced', label: 'Balanced', desc: 'Recommended. Catches credentials, financial and ID numbers, and clear injection attempts.' },
  { id: 'relaxed', label: 'Relaxed', desc: 'Only high-confidence, high-severity findings. Fewest interruptions.' },
];

function Protection({ settings, update }: { settings: Settings; update: Update }) {
  return (
    <>
      <PageTitle title="Protection" sub="Choose what AgentShield checks and how cautious it should be." />

      <h2 className="mb-2 text-[13px] font-semibold uppercase tracking-wider text-slate-500">Sensitivity</h2>
      <div className="mb-8 grid gap-3 md:grid-cols-3" role="radiogroup" aria-label="Sensitivity">
        {SENSITIVITY.map((o) => {
          const sel = settings.sensitivity === o.id;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={sel}
              onClick={() => update((s) => ({ ...s, sensitivity: o.id }))}
              className={`rounded-2xl border p-4 text-left transition ${
                sel ? 'border-indigo-400 bg-indigo-500/10 ring-1 ring-indigo-400' : 'border-ink-700 bg-ink-900 hover:border-slate-600'
              }`}
            >
              <p className="text-[14px] font-semibold text-white">{o.label}</p>
              <p className="mt-1 text-[12.5px] leading-relaxed text-slate-400">{o.desc}</p>
            </button>
          );
        })}
      </div>

      <h2 className="mb-2 text-[13px] font-semibold uppercase tracking-wider text-slate-500">Detection</h2>
      <Card className="mb-8 divide-y divide-ink-700">
        <Row title="Secrets & credentials" desc="API keys, tokens, private keys, passwords and connection strings, across 25+ formats.">
          <Toggle checked={settings.detect.secrets} label="Secrets" onChange={(v) => update((s) => ({ ...s, detect: { ...s.detect, secrets: v } }))} />
        </Row>
        <Row title="Personal information" desc="Payment cards, SSN, Aadhaar, PAN, IBAN, emails and phone numbers, with checksum validation.">
          <Toggle checked={settings.detect.pii} label="Personal information" onChange={(v) => update((s) => ({ ...s, detect: { ...s.detect, pii: v } }))} />
        </Row>
        <Row title="Prompt injection" desc="Hidden or malicious instructions in web pages and pasted text that try to manipulate AI assistants.">
          <Toggle checked={settings.detect.injection} label="Prompt injection" onChange={(v) => update((s) => ({ ...s, detect: { ...s.detect, injection: v } }))} />
        </Row>
      </Card>

      <h2 className="mb-2 text-[13px] font-semibold uppercase tracking-wider text-slate-500">AI sites</h2>
      <Card className="mb-8 divide-y divide-ink-700">
        {SITE_ADAPTERS.map((a) => (
          <Row key={a.id} title={a.name} desc={`Check messages before they are sent on ${a.hosts.join(', ')}.`}>
            <Toggle checked={settings.sites[a.id]} label={a.name} onChange={(v) => update((s) => ({ ...s, sites: { ...s.sites, [a.id]: v } }))} />
          </Row>
        ))}
        <Row title="Paste warnings" desc="Warn immediately when pasted text contains secrets or hidden AI instructions.">
          <Toggle checked={settings.pasteWarnings} label="Paste warnings" onChange={(v) => update((s) => ({ ...s, pasteWarnings: v }))} />
        </Row>
        <Row title="Live indicator" desc="Show a small badge above the message box while it contains sensitive data.">
          <Toggle checked={settings.liveIndicator} label="Live indicator" onChange={(v) => update((s) => ({ ...s, liveIndicator: v }))} />
        </Row>
      </Card>
    </>
  );
}

// ── History ─────────────────────────────────────────────────────────────────

function EventsTable({ events }: { events: SecurityEvent[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-[13px]">
        <thead className="text-[11.5px] uppercase tracking-wider text-slate-500">
          <tr>
            <th className="py-2 pr-4 font-medium">When</th>
            <th className="py-2 pr-4 font-medium">Site</th>
            <th className="py-2 pr-4 font-medium">Check</th>
            <th className="py-2 pr-4 font-medium">Outcome</th>
            <th className="py-2 pr-4 font-medium">Risk</th>
            <th className="py-2 font-medium">Findings</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-700">
          {events.map((e) => (
            <tr key={e.id} className="text-slate-300">
              <td className="whitespace-nowrap py-2.5 pr-4 tabular-nums text-slate-400">{new Date(e.ts).toLocaleString()}</td>
              <td className="max-w-[200px] truncate py-2.5 pr-4">{e.site}</td>
              <td className="whitespace-nowrap py-2.5 pr-4">{TYPE_LABEL[e.type]}</td>
              <td className="whitespace-nowrap py-2.5 pr-4">{ACTION_LABEL[e.action]}</td>
              <td className="py-2.5 pr-4">
                <SeverityBadge level={e.riskLevel} />
              </td>
              <td className="py-2.5 text-slate-400" title={e.rules.join('\n')}>
                {describeEvent(e)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function History({
  settings,
  update,
  events,
  refresh,
}: {
  settings: Settings;
  update: Update;
  events: SecurityEvent[];
  refresh: () => Promise<void>;
}) {
  const [filter, setFilter] = useState<'all' | SecurityEvent['type']>('all');
  const [confirming, setConfirming] = useState(false);
  const shown = useMemo(() => (filter === 'all' ? events : events.filter((e) => e.type === filter)), [events, filter]);

  const exportJson = () => {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), events }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agentshield-history-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const clear = async () => {
    await sendToBackground({ type: 'clear-events' });
    setConfirming(false);
    await refresh();
  };

  return (
    <>
      <PageTitle
        title="Security history"
        sub="A local log of what AgentShield detected. It never stores page text, message text or secret values. Only the site name, rule IDs and counts are kept."
      />
      <Card className="mb-6 divide-y divide-ink-700">
        <Row title="Keep history" desc="Turning this off deletes all stored events.">
          <Toggle checked={settings.history.enabled} label="Keep history" onChange={(v) => update((s) => ({ ...s, history: { ...s.history, enabled: v } }))} />
        </Row>
        <Row title="Retention" desc="Events older than this are deleted automatically (max 1,000 events).">
          <select
            value={settings.history.retentionDays}
            onChange={(e) => update((s) => ({ ...s, history: { ...s.history, retentionDays: Number(e.target.value) } }))}
            className="rounded-lg border border-ink-700 bg-ink-850 px-3 py-1.5 text-[13px] text-slate-200"
            aria-label="Retention period"
          >
            {RETENTION_CHOICES.map((d) => (
              <option key={d} value={d}>
                {d === 1 ? '1 day' : `${d} days`}
              </option>
            ))}
          </select>
        </Row>
      </Card>

      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {(['all', 'page_scan', 'ai_scan', 'submission_warning', 'paste_warning'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              aria-pressed={filter === f}
              className={`rounded-full px-3 py-1 text-[12.5px] font-medium ring-1 ${
                filter === f ? 'bg-indigo-500/15 text-indigo-200 ring-indigo-500/40' : 'text-slate-400 ring-ink-700 hover:text-slate-200'
              }`}
            >
              {f === 'all' ? 'All' : TYPE_LABEL[f]}
            </button>
          ))}
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={exportJson} disabled={!events.length} className="rounded-lg px-3 py-1.5 text-[12.5px] font-medium text-slate-300 ring-1 ring-ink-700 hover:bg-ink-800 disabled:opacity-40">
              Export JSON
            </button>
            {confirming ? (
              <>
                <button type="button" onClick={clear} className="rounded-lg bg-rose-600 px-3 py-1.5 text-[12.5px] font-semibold text-white hover:bg-rose-500">
                  Delete all events
                </button>
                <button type="button" onClick={() => setConfirming(false)} className="rounded-lg px-3 py-1.5 text-[12.5px] text-slate-400 ring-1 ring-ink-700">
                  Keep
                </button>
              </>
            ) : (
              <button type="button" onClick={() => setConfirming(true)} disabled={!events.length} className="rounded-lg px-3 py-1.5 text-[12.5px] font-medium text-rose-300 ring-1 ring-rose-500/30 hover:bg-rose-500/10 disabled:opacity-40">
                Clear history
              </button>
            )}
          </div>
        </div>
        {shown.length ? <EventsTable events={shown} /> : <p className="py-10 text-center text-[13px] text-slate-500">No events to show.</p>}
      </Card>
    </>
  );
}

// ── Privacy ─────────────────────────────────────────────────────────────────

function Privacy() {
  const guarantees = [
    ['On-device by default', 'All built-in detection runs locally in your browser. The only network access is the optional AI deep scan, which is off until you turn it on, add your own API key and grant access to that provider. Only the background worker can make network calls, and a Content Security Policy limits them to api.anthropic.com and generativelanguage.googleapis.com.'],
    ['AI deep scan sends redacted text only', 'When you ask for an AI deep scan, the page text is sent to the provider you chose, with secrets and personal data replaced by placeholders first. The messages you type on ChatGPT or Gemini are never sent to an AI provider by AgentShield.'],
    ['Reads pages only when you ask', 'Web pages are scanned only when you click "Scan current page". There is no background browsing surveillance.'],
    ['Secrets never stored', 'Detected values are masked for display and never written to storage. History keeps only the site name, rule IDs and counts.'],
    ['You stay in control', 'AgentShield never silently changes or sends your messages. Redaction happens only after you approve it, item by item.'],
    ['Tamper-resistant UI', 'Warnings render in a closed Shadow DOM and ignore script-generated clicks, so a malicious page can\'t dismiss them or click "Send anyway".'],
  ];
  const perms = [
    ['activeTab', 'Temporary access to the current tab, only after you click the AgentShield toolbar button.'],
    ['scripting', 'Injects the page scanner into that tab when you click "Scan current page".'],
    ['storage', 'Saves your settings on this device.'],
    ['api.anthropic.com / generativelanguage.googleapis.com (optional)', 'Requested only when you turn on AI deep scan, and only for the provider you pick. You can revoke it at any time here or in chrome://extensions.'],
    ['chatgpt.com, chat.openai.com, gemini.google.com', 'Checks the messages you type on these AI sites before they are sent.'],
  ];
  return (
    <>
      <PageTitle title="Privacy & permissions" sub="AgentShield must never become a new security risk while preventing one." />
      <div className="mb-8 grid gap-3 md:grid-cols-2">
        {guarantees.map(([t, d]) => (
          <Card key={t} className="p-4">
            <p className="text-[14px] font-semibold text-white">{t}</p>
            <p className="mt-1 text-[13px] leading-relaxed text-slate-400">{d}</p>
          </Card>
        ))}
      </div>
      <h2 className="mb-2 text-[13px] font-semibold uppercase tracking-wider text-slate-500">Permissions used</h2>
      <Card className="mb-8 divide-y divide-ink-700">
        {perms.map(([p, d]) => (
          <div key={p} className="px-5 py-3.5">
            <code className="text-[12.5px] text-indigo-300">{p}</code>
            <p className="mt-0.5 text-[13px] text-slate-400">{d}</p>
          </div>
        ))}
      </Card>
      <h2 className="mb-2 text-[13px] font-semibold uppercase tracking-wider text-slate-500">Limits</h2>
      <Card className="p-5 text-[13px] leading-relaxed text-slate-400">
        AgentShield protects supported browser interactions. It does not claim to secure every action taken by an external AI agent. Rule-based
        detection can miss novel or heavily paraphrased attacks and occasionally flags harmless text. Treat it as a strong safety net, not a guarantee.
      </Card>
    </>
  );
}
