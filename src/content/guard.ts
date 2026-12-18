/**
 * Input guard for supported AI chat apps (ChatGPT, Gemini).
 *
 * Intercepts message submission (Enter key, send button, form submit) in the
 * capture phase, before the app's own handlers run. If the outgoing text
 * contains secrets or PII, the submission is stopped and the user decides:
 * redact, send anyway, or cancel. All analysis is local and synchronous.
 */
import { CATEGORY_LABELS, redactText, scanOutgoing, scanPasted, type Finding } from '../engine';
import { draftFromFindings, type EventAction, type EventType } from '../shared/events';
import { detectOptions, loadSettings, onSettingsChanged, type Settings } from '../shared/settings';
import { adapterForHost, type SiteAdapter } from '../shared/sites';
import { isModalOpen, positionChip, showFindingsModal, showToast, updateChip } from './guardUi';

const adapter: SiteAdapter | undefined = adapterForHost(location.hostname);
let settings: Settings | null = null;

/** One-shot approval for exactly this text after the user clicked "Send anyway". */
let approved: { hash: string; until: number } | null = null;
let suppressPasteScan = false;

const active = (): boolean => !!(adapter && settings?.protectionEnabled && settings.sites[adapter.id]);

// ── DOM helpers ──────────────────────────────────────────────────────────────

type InputEl = HTMLTextAreaElement | HTMLInputElement | HTMLElement;

function findInput(from?: EventTarget | null): InputEl | null {
  if (!adapter) return null;
  const sel = adapter.inputSelectors.join(',');
  if (from instanceof Element) {
    const hit = from.closest(sel);
    if (hit) return hit as InputEl;
  }
  const activeEl = document.activeElement;
  if (activeEl instanceof Element) {
    const hit = activeEl.closest(sel);
    if (hit) return hit as InputEl;
  }
  return document.querySelector(sel) as InputEl | null;
}

function findSendButton(input: InputEl | null): HTMLButtonElement | null {
  if (!adapter) return null;
  const scope = input?.closest('form') ?? document;
  for (const s of adapter.sendButtonSelectors) {
    const b = scope.querySelector<HTMLButtonElement>(s) ?? document.querySelector<HTMLButtonElement>(s);
    if (b && !b.disabled) return b;
  }
  return null;
}

function isSendButton(target: EventTarget | null): HTMLButtonElement | null {
  if (!adapter || !(target instanceof Element)) return null;
  return target.closest<HTMLButtonElement>(adapter.sendButtonSelectors.join(','));
}

function getText(input: InputEl): string {
  if (input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement) return input.value;
  return input.innerText ?? input.textContent ?? '';
}

const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

function setText(input: InputEl, text: string): boolean {
  input.focus();
  if (input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement) {
    const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return input.value === text;
  }

  const selectAll = () => {
    const range = document.createRange();
    range.selectNodeContents(input);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  };

  // 1) Paste-style replacement: rich editors (ProseMirror, Quill) handle this
  //    through their own pipeline, which keeps their internal state in sync.
  selectAll();
  suppressPasteScan = true;
  try {
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  } finally {
    suppressPasteScan = false;
  }
  if (squash(getText(input)) === squash(text)) return true;

  // 2) execCommand fallback (deprecated but still the most compatible path).
  selectAll();
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  document.execCommand('insertText', false, text);
  if (squash(getText(input)) === squash(text)) return true;

  // 3) Last resort: plain text replacement.
  input.textContent = text;
  input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' }));
  return squash(getText(input)) === squash(text);
}

function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${s.length}:${(h >>> 0).toString(36)}`;
}

function record(type: EventType, action: EventAction, findings: Finding[]): void {
  const { riskLevel } = scanSummary(findings);
  chrome.runtime
    .sendMessage({ type: 'record-event', event: draftFromFindings(type, action, findings, riskLevel) })
    .catch(() => undefined);
}

function scanSummary(findings: Finding[]) {
  const order = { low: 1, medium: 2, high: 3, critical: 4 } as const;
  const top = findings.reduce<Finding | null>((a, f) => (!a || order[f.severity] > order[a.severity] ? f : a), null);
  return { riskLevel: top?.severity ?? ('safe' as const) };
}

// ── Submission interception ──────────────────────────────────────────────────

/** Returns true if the submission must be blocked. */
function guardSubmission(e: Event, input: InputEl): boolean {
  if (!active() || !settings) return false;
  const text = getText(input);
  if (!text.trim()) return false;

  const h = hash(text);
  if (approved && approved.hash === h && Date.now() < approved.until) {
    approved = null;
    return false;
  }

  const result = scanOutgoing(text, detectOptions(settings));
  if (result.findings.length === 0) return false;

  e.preventDefault();
  e.stopImmediatePropagation();
  e.stopPropagation();
  if (!isModalOpen()) void handleFindings(input, text, result.findings, 'submit');
  return true;
}

async function handleFindings(input: InputEl, text: string, findings: Finding[], mode: 'submit' | 'review') {
  const choice = await showFindingsModal({ findings, siteName: adapter!.name, mode });
  if (choice.action === 'redact') {
    // Re-validate that the input still holds the text we scanned before applying offsets.
    const current = getText(input);
    if (current !== text) {
      showToast('Message changed', 'Your message was edited while the dialog was open. Please send again to re-check it.', 'info');
      return;
    }
    const ok = setText(input, redactText(text, choice.selected));
    record(mode === 'submit' ? 'submission_warning' : 'paste_warning', 'redacted', choice.selected);
    showToast(
      ok ? `Redacted ${choice.selected.length} item${choice.selected.length === 1 ? '' : 's'}` : 'Could not update the message',
      ok
        ? 'Review your message, then press send when you are ready.'
        : 'This site blocked automatic editing. Please remove the highlighted values manually.',
      ok ? 'info' : 'warn',
    );
    refreshChip(input);
  } else if (choice.action === 'send') {
    record('submission_warning', 'sent_anyway', findings);
    approved = { hash: hash(text), until: Date.now() + 10_000 };
    const btn = findSendButton(input);
    if (btn) btn.click();
    else showToast('Approved', 'Press send again to submit your message.', 'info');
  } else if (mode === 'submit') {
    record('submission_warning', 'cancelled', findings);
  }
}

/** While a warning is pending, nothing may be submitted, whatever the event's origin. */
function blockWhilePending(e: Event): boolean {
  if (!isModalOpen()) return false;
  e.preventDefault();
  e.stopImmediatePropagation();
  return true;
}

function onKeyDown(e: KeyboardEvent): void {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.altKey) return;
  const input = findInput(e.target);
  if (!input || !(e.target instanceof Node) || !input.contains(e.target)) return;
  if (blockWhilePending(e)) return;
  guardSubmission(e, input);
}

function onClick(e: MouseEvent): void {
  const btn = isSendButton(e.target);
  if (!btn) return;
  if (blockWhilePending(e)) return;
  const input = findInput(btn);
  if (input) guardSubmission(e, input);
}

function onSubmit(e: SubmitEvent): void {
  if (blockWhilePending(e)) return;
  const form = e.target as HTMLFormElement;
  const input = adapter ? (form.querySelector(adapter.inputSelectors.join(',')) as InputEl | null) : null;
  if (input) guardSubmission(e, input);
}

// ── Paste scanning ───────────────────────────────────────────────────────────

function onPaste(e: ClipboardEvent): void {
  if (suppressPasteScan || !active() || !settings?.pasteWarnings) return;
  const input = findInput(e.target);
  if (!input || !(e.target instanceof Node) || !input.contains(e.target)) return;
  const text = e.clipboardData?.getData('text/plain') ?? '';
  if (text.length < 8) return;

  const r = scanPasted(text, detectOptions(settings));
  if (!r.findings.length) return;
  const inj = r.findings.filter((f) => f.kind === 'prompt_injection');
  const sens = r.findings.length - inj.length;
  if (inj.length) {
    const cats = [...new Set(inj.flatMap((f) => f.categories))].slice(0, 2).join(', ');
    showToast(
      'Pasted text contains hidden AI instructions',
      `It looks like content meant to manipulate the AI (${cats || CATEGORY_LABELS.instruction_override}). Check it before sending.`,
    );
  } else {
    showToast(
      `Pasted text contains ${sens} sensitive item${sens === 1 ? '' : 's'}`,
      'AgentShield will ask before anything is sent. You can also click the red badge to review and redact now.',
    );
  }
  record('paste_warning', 'detected', r.findings);
}

// ── Live indicator ───────────────────────────────────────────────────────────

let liveTimer: number | undefined;
let chipInput: InputEl | null = null;

function refreshChip(input: InputEl | null): void {
  if (!input || !active() || !settings?.liveIndicator) {
    updateChip(null, 0, () => undefined);
    return;
  }
  const text = getText(input);
  const r = text.trim() ? scanOutgoing(text, detectOptions(settings)) : { findings: [] as Finding[] };
  chipInput = r.findings.length ? input : null;
  updateChip(input, r.findings.length, () => {
    const current = getText(input);
    const now = scanOutgoing(current, detectOptions(settings!));
    if (now.findings.length && !isModalOpen()) void handleFindings(input, current, now.findings, 'review');
  });
}

function onInput(e: Event): void {
  const input = findInput(e.target);
  if (!input || !(e.target instanceof Node) || !input.contains(e.target)) return;
  window.clearTimeout(liveTimer);
  liveTimer = window.setTimeout(() => refreshChip(input), 300);
}

const reposition = () => chipInput && positionChip(chipInput);

// ── Boot ─────────────────────────────────────────────────────────────────────

async function boot(): Promise<void> {
  if (!adapter) return;
  settings = await loadSettings();
  onSettingsChanged((s) => {
    settings = s;
    refreshChip(chipInput ?? findInput());
  });

  // Capture phase on window runs before any handler the page registers.
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('click', onClick, true);
  window.addEventListener('submit', onSubmit as EventListener, true);
  window.addEventListener('paste', onPaste, true);
  window.addEventListener('input', onInput, true);
  window.addEventListener('scroll', reposition, { capture: true, passive: true });
  window.addEventListener('resize', reposition, { passive: true });
}

void boot();
