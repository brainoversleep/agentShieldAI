import { useEffect, useState } from 'react';
import type { Finding } from '../../engine/types';
import type { SecurityEvent } from '../../shared/events';
import { sendToBackground, type TabScanResult } from '../../shared/messages';
import { adapterForHost } from '../../shared/sites';
import { useSettings, timeAgo } from '../lib/hooks';
import { Card, EventRow, FindingCard, SEVERITY_STYLES, ShieldLogo, Spinner, Toggle } from '../components/ui';
import { AiResultView } from '../components/ai';
import { useAiRun } from '../lib/ai';
import { MODELS } from '../../ai/models';

interface ActiveTab {
  id: number;
  host: string;
  scannable: boolean;
}

async function getActiveTab(): Promise<ActiveTab | null> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return null;
  let host = '';
  let scannable = false;
  try {
    const u = new URL(tab.url ?? '');
    host = u.protocol === 'file:' ? 'Local file' : u.hostname;
    scannable = /^(https?|file):$/.test(u.protocol);
  } catch {
    /* no URL access */
  }
  return { id: tab.id, host, scannable };
}

export function App() {
  const [settings, update] = useSettings();
  const [tab, setTab] = useState<ActiveTab | null>(null);
  const [result, setResult] = useState<TabScanResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [events, setEvents] = useState<SecurityEvent[]>([]);
  const ai = useAiRun();

  useEffect(() => {
    void (async () => {
      const t = await getActiveTab();
      setTab(t);
      if (t) {
        const r = await sendToBackground({ type: 'get-tab-result', tabId: t.id });
        if (r.ok) setResult(r.result);
        const a = await sendToBackground({ type: 'get-ai-result', tabId: t.id });
        if (a.ok) ai.setOutcome(a.outcome);
      }
      const ev = await sendToBackground({ type: 'list-events', limit: 3 });
      if (ev.ok) setEvents(ev.events);
    })();
  }, []);

  const scan = async () => {
    if (!tab) return;
    setScanning(true);
    setError(null);
    const r = await sendToBackground({ type: 'scan-tab', tabId: tab.id }).catch(() => ({ ok: false as const, error: 'Scan failed.' }));
    setScanning(false);
    if (r.ok) {
      setResult(r.result);
      ai.setOutcome(null);
      const ev = await sendToBackground({ type: 'list-events', limit: 3 });
      if (ev.ok) setEvents(ev.events);
    } else setError(r.error);
  };

  const locate = async (f: Finding) => {
    if (!tab || f.segmentId === undefined) return;
    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'agentshield:highlight', segmentId: f.segmentId }, { frameId: 0 });
      window.close();
    } catch {
      setError('The page changed since the scan. Scan again to locate findings.');
    }
  };

  const on = settings.protectionEnabled;
  const site = tab?.host ? adapterForHost(tab.host) : undefined;
  const guarded = !!site && on && settings.sites[site.id];
  const level = result?.riskLevel ?? 'safe';

  return (
    <div className="w-[380px] bg-ink-950 text-slate-200">
      {/* Header */}
      <header className="flex items-center gap-3 border-b border-ink-700 px-4 py-3">
        <ShieldLogo size={30} paused={!on} />
        <div className="min-w-0 flex-1">
          <h1 className="text-[15px] font-semibold tracking-tight text-white">AgentShield AI</h1>
          <p className="flex items-center gap-1.5 text-[11.5px] text-slate-400">
            <span className={`h-1.5 w-1.5 rounded-full ${on ? 'bg-emerald-400 shadow-[0_0_6px_#34D399]' : 'bg-amber-400'}`} />
            {on ? 'Protected · on-device analysis' : 'Protection paused'}
          </p>
        </div>
        <Toggle checked={on} label="Protection" onChange={(v) => update((s) => ({ ...s, protectionEnabled: v }))} />
      </header>

      <main className="space-y-3 p-3">
        {/* Current page */}
        <Card className="p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">Current page</p>
              <p className="truncate text-[13.5px] font-medium text-slate-100">{tab?.host || 'Unavailable'}</p>
            </div>
            {guarded && (
              <span className="flex-none rounded-full bg-indigo-500/15 px-2 py-0.5 text-[11px] font-semibold text-indigo-300 ring-1 ring-indigo-500/30">
                {site!.name} guard on
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={scan}
            disabled={!on || scanning || !tab?.scannable}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-[13.5px] font-semibold text-white shadow-lg shadow-indigo-500/20 transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400 disabled:shadow-none"
          >
            {scanning ? <Spinner /> : <ScanIcon />}
            {scanning ? 'Scanning…' : result ? 'Scan again' : 'Scan current page'}
          </button>
          {!tab?.scannable && tab && (
            <p className="mt-2 text-[11.5px] text-slate-500">Chrome doesn't allow extensions to scan this kind of page.</p>
          )}
          {error && <p className="mt-2 rounded-lg bg-rose-500/10 px-2.5 py-2 text-[12px] text-rose-200 ring-1 ring-rose-500/20" role="alert">{error}</p>}
        </Card>

        {/* Results */}
        {result && (
          <section aria-label="Scan results" className="space-y-2">
            <div className={`flex items-center gap-3 rounded-2xl p-3 ring-1 ${SEVERITY_STYLES[level].bg} ${SEVERITY_STYLES[level].ring}`}>
              <div className={`grid h-10 w-10 flex-none place-items-center rounded-full ${SEVERITY_STYLES[level].bg} ring-2 ${SEVERITY_STYLES[level].ring}`}>
                {level === 'safe' ? <CheckIcon /> : <AlertIcon />}
              </div>
              <div className="min-w-0">
                <p className={`text-[14px] font-semibold ${SEVERITY_STYLES[level].text}`}>
                  {level === 'safe'
                    ? 'No prompt injection found'
                    : `${result.findings.length} suspicious instruction${result.findings.length > 1 ? 's' : ''} found`}
                </p>
                <p className="text-[11.5px] text-slate-400">
                  {Math.round(result.scannedChars / 1024)} KB · {result.segmentCount} blocks ({result.hiddenSegmentCount} hidden) · {result.durationMs} ms ·{' '}
                  {timeAgo(result.scannedAt)}
                  {result.truncated && ' · partial (page very large)'}
                </p>
              </div>
            </div>
            {level !== 'safe' && (
              <p className="px-1 text-[11.5px] leading-relaxed text-slate-400">
                Avoid asking an AI assistant or agent to read or act on this page.
              </p>
            )}
            <div className="max-h-[260px] space-y-2 overflow-y-auto pr-0.5">
              {result.findings.map((f) => (
                <FindingCard key={f.id} finding={f} onLocate={locate} />
              ))}
            </div>
          </section>
        )}

        {/* Optional AI deep scan (opt-in, cloud) */}
        {result && settings.ai.enabled && (
          <Card className="p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">AI deep scan</p>
                <p className="text-[11.5px] text-slate-400">
                  Sends this page's text to {MODELS[settings.ai.provider].vendor} with secrets and personal data redacted.
                </p>
              </div>
              <button
                type="button"
                onClick={() => tab && ai.start({ type: 'analyze-tab', tabId: tab.id })}
                disabled={ai.state.running || !on}
                className="flex-none rounded-lg bg-violet-500/20 px-3 py-1.5 text-[12px] font-semibold text-violet-200 ring-1 ring-violet-400/30 hover:bg-violet-500/30 disabled:opacity-50"
              >
                {ai.state.outcome ? 'Run again' : `Ask ${MODELS[settings.ai.provider].label}`}
              </button>
            </div>
            {(ai.state.running || ai.state.outcome || ai.state.error) && (
              <div className="mt-2.5">
                <AiResultView state={ai.state} compact />
              </div>
            )}
          </Card>
        )}

        {/* Recent activity */}
        {events.length > 0 && (
          <Card className="px-3 pb-1 pt-2.5">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">Recent activity</p>
            <ul className="divide-y divide-ink-700">
              {events.map((e) => (
                <EventRow key={e.id} event={e} />
              ))}
            </ul>
          </Card>
        )}
      </main>

      <footer className="flex items-center justify-between border-t border-ink-700 px-4 py-2.5">
        <span className="text-[11px] text-slate-500">
          {settings.ai.enabled ? '🔒 Local by default · AI only on request' : '🔒 Nothing leaves your browser'}
        </span>
        <button
          type="button"
          onClick={() => chrome.runtime.openOptionsPage()}
          className="text-[12px] font-medium text-indigo-300 hover:text-indigo-200"
        >
          Dashboard & settings →
        </button>
      </footer>
    </div>
  );
}

const ScanIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
    <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 12h10" />
  </svg>
);
const CheckIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#6EE7B7" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);
const AlertIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#FDA4AF" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
    <path d="M12 8v5M12 16.5v.5" />
    <path d="M10.3 3.9 2.6 17.3A2 2 0 0 0 4.3 20h15.4a2 2 0 0 0 1.7-2.7L13.7 3.9a2 2 0 0 0-3.4 0Z" />
  </svg>
);
