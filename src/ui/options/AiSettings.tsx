import { useEffect, useState, type FormEvent } from 'react';
import { MODELS, PRICES_CHECKED, PROVIDER_ORIGINS, type ProviderId } from '../../ai/models';
import { sendToBackground, type AiKeyStatus } from '../../shared/messages';
import type { Settings } from '../../shared/settings';
import { AiResultView } from '../components/ai';
import { Card, Toggle } from '../components/ui';
import { useAiRun } from '../lib/ai';

type Update = (patch: (s: Settings) => Settings) => void;
const PROVIDERS: ProviderId[] = ['anthropic', 'google'];
const originPattern = (p: ProviderId) => `${PROVIDER_ORIGINS[p]}/*`;

const KEY_HELP: Record<ProviderId, { where: string; placeholder: string }> = {
  anthropic: { where: 'Claude Console → API keys (platform.claude.com)', placeholder: 'sk-ant-…' },
  google: { where: 'Google AI Studio → Get API key (aistudio.google.com)', placeholder: 'AIza…' },
};

export function AiSettings({ settings, update }: { settings: Settings; update: Update }) {
  const provider = settings.ai.provider;
  const model = MODELS[provider];
  const [status, setStatus] = useState<Record<ProviderId, AiKeyStatus> | null>(null);
  const [granted, setGranted] = useState<Record<ProviderId, boolean>>({ anthropic: false, google: false });
  const [keyInput, setKeyInput] = useState('');
  const [persist, setPersist] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const test = useAiRun();

  const refreshPerms = async () => {
    const entries = await Promise.all(PROVIDERS.map(async (p) => [p, await chrome.permissions.contains({ origins: [originPattern(p)] })] as const));
    setGranted(Object.fromEntries(entries) as Record<ProviderId, boolean>);
  };

  useEffect(() => {
    void sendToBackground({ type: 'ai-key-status' }).then((r) => r.ok && setStatus(r.status));
    void refreshPerms();
  }, []);

  // Must run inside the click handler: Chrome only shows permission prompts for a user gesture.
  const enable = (on: boolean) => {
    if (!on) {
      update((s) => ({ ...s, ai: { ...s.ai, enabled: false } }));
      void chrome.permissions.remove({ origins: PROVIDERS.map(originPattern) }).finally(refreshPerms);
      return;
    }
    void chrome.permissions.request({ origins: [originPattern(provider)] }).then((ok) => {
      if (ok) update((s) => ({ ...s, ai: { ...s.ai, enabled: true } }));
      else setMsg({ ok: false, text: `AI deep scan needs permission to contact ${model.vendor}.` });
      void refreshPerms();
    });
  };

  const choose = (p: ProviderId) => {
    if (p === provider) return;
    setKeyInput('');
    setMsg(null);
    if (!settings.ai.enabled) {
      update((s) => ({ ...s, ai: { ...s.ai, provider: p } }));
      return;
    }
    void chrome.permissions.request({ origins: [originPattern(p)] }).then(async (ok) => {
      if (!ok) return setMsg({ ok: false, text: `Permission for ${MODELS[p].vendor} was not granted.` });
      update((s) => ({ ...s, ai: { ...s.ai, provider: p } }));
      await chrome.permissions.remove({ origins: [originPattern(provider)] });
      void refreshPerms();
    });
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const r = await sendToBackground({ type: 'ai-set-key', provider, key: keyInput, persist });
    setKeyInput(''); // never keep the key in page state longer than needed
    if (r.ok) {
      setStatus(r.status);
      setMsg({ ok: true, text: 'Key saved.' });
    } else setMsg({ ok: false, text: r.error });
  };

  const remove = async () => {
    const r = await sendToBackground({ type: 'ai-clear-key', provider });
    if (r.ok && 'status' in r) setStatus((r as { status: Record<ProviderId, AiKeyStatus> }).status);
    setMsg({ ok: true, text: 'Key removed from this device.' });
  };

  const st = status?.[provider];

  return (
    <>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-white">AI analysis</h1>
        <p className="mt-1 text-[14px] text-slate-400">
          Optional second opinion from a cloud model for pages the local rules may miss, such as paraphrased or novel attacks. Off by default.
        </p>
      </div>

      <Card className="mb-4 divide-y divide-ink-700">
        <div className="flex items-start justify-between gap-6 px-5 py-4">
          <div>
            <p className="text-[14px] font-medium text-slate-100">AI deep scan</p>
            <p className="mt-0.5 text-[13px] leading-relaxed text-slate-400">
              Adds an "Ask {model.label}" button after a page scan. Nothing is sent unless you click it.
            </p>
          </div>
          <Toggle checked={settings.ai.enabled} label="AI deep scan" onChange={enable} />
        </div>

        <div className="px-5 py-4">
          <p className="mb-2 text-[14px] font-medium text-slate-100">Model</p>
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Model">
            {PROVIDERS.map((p) => {
              const m = MODELS[p];
              const price = m.prices.filter((x) => x.from <= new Date().toISOString().slice(0, 10)).at(-1) ?? m.prices[0]!;
              return (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={provider === p}
                  onClick={() => choose(p)}
                  className={`rounded-xl p-3 text-left ring-1 transition ${provider === p ? 'bg-indigo-500/10 ring-indigo-400/50' : 'bg-ink-950/40 ring-ink-700 hover:ring-slate-600'}`}
                >
                  <p className="text-[13.5px] font-semibold text-slate-100">{m.label}</p>
                  <p className="text-[12px] text-slate-400">
                    {m.vendor} · ${price.input.toFixed(2)} / ${price.output.toFixed(2)} per 1M tokens in / out
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {granted[p] ? 'Access granted' : 'No access granted'} · {status?.[p]?.set ? `key ••••${status[p].hint}` : 'no key'}
                  </p>
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[11.5px] text-slate-500">Prices checked {PRICES_CHECKED}. Gemini 3.8 Flash prices double on 2027-01-01.</p>
        </div>

        <form className="px-5 py-4" onSubmit={save} autoComplete="off">
          <label htmlFor="api-key" className="text-[14px] font-medium text-slate-100">
            {model.vendor} API key
          </label>
          <p className="mt-0.5 text-[12.5px] text-slate-400">Get one from {KEY_HELP[provider].where}. Use a key with a spending limit.</p>
          <div className="mt-2 flex gap-2">
            <input
              id="api-key"
              type="password"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder={st?.set ? `Saved: ••••${st.hint}. Paste to replace.` : KEY_HELP[provider].placeholder}
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 flex-1 rounded-lg bg-ink-950 px-3 py-2 font-mono text-[13px] text-slate-100 ring-1 ring-ink-700 placeholder:text-slate-600 focus:outline-none focus:ring-indigo-400"
            />
            <button type="submit" disabled={!keyInput.trim()} className="rounded-lg bg-indigo-500 px-4 py-2 text-[13px] font-semibold text-white disabled:bg-slate-700 disabled:text-slate-400">
              Save key
            </button>
          </div>
          <label className="mt-2 flex items-center gap-2 text-[12.5px] text-slate-300">
            <input type="checkbox" checked={persist} onChange={(e) => setPersist(e.target.checked)} className="accent-indigo-500" />
            Remember on this device (encrypted). Otherwise the key is forgotten when Chrome closes.
          </label>
          {st?.set && (
            <p className="mt-2 flex items-center gap-3 text-[12.5px] text-slate-400">
              Key ••••{st.hint} saved {st.persisted ? 'on this device, encrypted' : 'for this browser session only'}.
              <button type="button" onClick={remove} className="font-medium text-rose-300 hover:text-rose-200">Remove</button>
            </p>
          )}
          {msg && <p className={`mt-2 text-[12.5px] ${msg.ok ? 'text-emerald-300' : 'text-rose-300'}`} role="status">{msg.text}</p>}
        </form>

        <div className="px-5 py-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-[14px] font-medium text-slate-100">Test connection</p>
              <p className="mt-0.5 text-[13px] text-slate-400">Runs a built-in sample (no personal data) through {model.label} and shows the streamed, validated result.</p>
            </div>
            <button
              type="button"
              disabled={test.state.running || !st?.set || !granted[provider]}
              onClick={() => test.start({ type: 'test-connection', provider })}
              className="flex-none rounded-lg bg-violet-500/20 px-3 py-2 text-[13px] font-semibold text-violet-200 ring-1 ring-violet-400/30 hover:bg-violet-500/30 disabled:opacity-40"
            >
              Run test
            </button>
          </div>
          {!granted[provider] && <p className="mt-2 text-[12px] text-slate-500">Turn on AI deep scan above to grant access first.</p>}
          {(test.state.running || test.state.outcome || test.state.error) && (
            <div className="mt-3">
              <AiResultView state={test.state} />
            </div>
          )}
        </div>
      </Card>

      <Card className="p-5 text-[13px] leading-relaxed text-slate-400">
        <p className="mb-2 font-semibold text-slate-200">What is sent, and what isn't</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Sent, only when you click the button: up to 12,000 characters of the scanned page's text, hidden text first. Secrets and personal data (keys, tokens, cards, emails, phone numbers, IDs) are replaced with placeholders before sending.</li>
          <li>Never sent: what you type into ChatGPT or Gemini, your history, cookies, or the full page URL.</li>
          <li>Your key stays inside AgentShield's background worker. Web pages and content scripts can't read it, and AgentShield's own pages can save or remove it but never read it back.</li>
          <li>The model's reply is untrusted: it must match a strict JSON schema, quotes must exist on the page, and it can only raise the risk rating, never lower it. A reply that fails validation is retried once with the error, then dropped.</li>
          <li>Limits: one analysis at a time, at most 200 per day. Provider charges apply to your own account, and each provider's data policy applies to what is sent.</li>
          <li>"Remember on this device" encrypts the key with a non-exportable browser key. It protects against storage dumps and sync, but not against malware that controls your computer. Session-only is safer.</li>
        </ul>
      </Card>
    </>
  );
}
