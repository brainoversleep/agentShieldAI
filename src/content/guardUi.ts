import type { Finding, Severity } from '../engine/types';
import { BASE_CSS, createShadowUi, el, onTrustedClick, shieldIcon, type ShadowUi } from './shadowHost';

const SEV_COLORS: Record<Severity, string> = {
  critical: '#F43F5E',
  high: '#F97316',
  medium: '#F59E0B',
  low: '#38BDF8',
};

export const GUARD_CSS = `${BASE_CSS}
.backdrop { position: fixed; inset: 0; background: rgba(2,6,23,.62); backdrop-filter: blur(3px);
  display: flex; align-items: center; justify-content: center; padding: 16px; animation: fade .15s ease-out; }
.modal { width: min(560px, 100%); max-height: min(640px, calc(100vh - 32px)); display: flex; flex-direction: column;
  background: #0B1020; color: #E2E8F0; border: 1px solid #1E293B; border-radius: 16px;
  box-shadow: 0 24px 64px rgba(0,0,0,.55); overflow: hidden; animation: pop .18s ease-out; }
.head { display: flex; gap: 12px; align-items: flex-start; padding: 18px 20px 14px; border-bottom: 1px solid #1E293B; }
.badge { flex: none; width: 36px; height: 36px; border-radius: 10px; display: grid; place-items: center;
  background: linear-gradient(135deg,#4F46E5,#7C3AED); color: #fff; }
.title { font-size: 16px; font-weight: 650; color: #F8FAFC; margin: 0 0 3px; }
.sub { font-size: 13px; color: #94A3B8; margin: 0; line-height: 1.45; }
.list { overflow: auto; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
.item { display: grid; grid-template-columns: auto 1fr; gap: 10px; padding: 10px 12px; border-radius: 12px;
  background: #111831; border: 1px solid #1E293B; }
.item input { margin-top: 3px; width: 16px; height: 16px; accent-color: #6366F1; }
.row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.name { font-size: 13.5px; font-weight: 600; color: #F1F5F9; }
.pill { font-size: 10.5px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; padding: 2px 7px;
  border-radius: 999px; color: #0B1020; }
.ev { font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; color: #C7D2FE; background: #0B1020;
  border: 1px solid #1E293B; padding: 3px 7px; border-radius: 6px; margin-top: 6px; display: inline-block; word-break: break-all; }
.why { font-size: 12px; color: #94A3B8; margin-top: 6px; line-height: 1.45; }
.foot { display: flex; align-items: center; gap: 8px; padding: 14px 16px; border-top: 1px solid #1E293B; background: #0A0F1E; flex-wrap: wrap; }
.note { font-size: 11.5px; color: #64748B; flex-basis: 100%; display: flex; align-items: center; gap: 6px; margin-bottom: 2px; }
.spacer { flex: 1; }
.btn { padding: 9px 14px; border-radius: 10px; font-size: 13px; font-weight: 600; }
.primary { background: #6366F1; color: #fff; } .primary:hover { background: #4F46E5; }
.ghost { background: transparent; color: #CBD5E1; border: 1px solid #334155; } .ghost:hover { background: #1E293B; }
.danger { background: transparent; color: #FDA4AF; border: 1px solid #4C1D2B; } .danger:hover { background: #2A0F18; }
.chip { position: fixed; display: flex; align-items: center; gap: 6px; padding: 5px 10px 5px 7px; border-radius: 999px;
  font-size: 12px; font-weight: 600; color: #fff; background: #BE123C; box-shadow: 0 6px 18px rgba(190,18,60,.35);
  animation: fade .15s ease-out; white-space: nowrap; }
.chip.ok { background: #312E81; box-shadow: none; opacity: .9; }
.toast { position: fixed; right: 20px; bottom: 20px; width: min(380px, calc(100vw - 40px)); padding: 12px 14px;
  border-radius: 12px; background: #0B1020; color: #E2E8F0; border: 1px solid #1E293B; box-shadow: 0 16px 40px rgba(0,0,0,.45);
  display: grid; grid-template-columns: auto 1fr auto; gap: 10px; align-items: start; animation: pop .18s ease-out; }
.toast .t { font-size: 13px; font-weight: 650; color: #F8FAFC; margin: 0 0 2px; }
.toast .d { font-size: 12px; color: #94A3B8; margin: 0; line-height: 1.45; }
.toast .x { background: transparent; color: #64748B; font-size: 16px; line-height: 1; padding: 2px 4px; }
.warn { color: #FB7185; } .info { color: #818CF8; }
@keyframes fade { from { opacity: 0 } to { opacity: 1 } }
@keyframes pop { from { opacity: 0; transform: translateY(6px) scale(.98) } to { opacity: 1; transform: none } }
@media (prefers-reduced-motion: reduce) { * { animation: none !important; } }
`;

let ui: ShadowUi | null = null;
function getUi(): ShadowUi {
  if (!ui || !ui.host.isConnected) ui = createShadowUi('agentshield-guard', GUARD_CSS);
  return ui;
}

// ── Modal ────────────────────────────────────────────────────────────────────

export type ModalChoice = { action: 'redact'; selected: Finding[] } | { action: 'send' } | { action: 'cancel' };

let modalOpen = false;
export const isModalOpen = (): boolean => modalOpen;

export function showFindingsModal(opts: {
  findings: Finding[];
  siteName: string;
  mode: 'submit' | 'review';
}): Promise<ModalChoice> {
  const { root } = getUi();
  modalOpen = true;
  const previouslyFocused = document.activeElement as HTMLElement | null;

  return new Promise((resolve) => {
    const checks = new Map<Finding, HTMLInputElement>();
    const items = opts.findings.map((f) => {
      const cb = el('input', { type: 'checkbox', 'aria-label': `Redact ${f.title}` });
      cb.checked = true;
      checks.set(f, cb);
      const pill = el('span', { class: 'pill' }, f.severity);
      pill.style.background = SEV_COLORS[f.severity];
      return el(
        'label',
        { class: 'item' },
        cb,
        el(
          'div',
          {},
          el('div', { class: 'row' }, el('span', { class: 'name' }, f.title), pill),
          el('code', { class: 'ev' }, f.evidence),
          el('div', { class: 'why' }, f.explanation),
        ),
      );
    });

    const n = opts.findings.length;
    const secrets = opts.findings.filter((f) => f.kind === 'secret').length;
    const title =
      secrets === n
        ? `${n === 1 ? 'A secret was' : `${n} secrets were`} found in your message`
        : secrets === 0
          ? `Personal information found in your message`
          : `${n} sensitive items found in your message`;
    const sub =
      opts.mode === 'submit'
        ? `Nothing has been sent to ${opts.siteName}. Review the ${n === 1 ? 'item' : `${n} items`} below and choose what to do.`
        : `AgentShield found ${n === 1 ? '1 item' : `${n} items`} you may not want to share with ${opts.siteName}.`;

    const redactBtn = el('button', { class: 'btn primary', type: 'button' }, 'Redact selected');
    const sendBtn = el('button', { class: 'btn danger', type: 'button' }, 'Send anyway');
    const cancelBtn = el('button', { class: 'btn ghost', type: 'button' }, opts.mode === 'submit' ? 'Cancel' : 'Close');

    const modal = el(
      'div',
      { class: 'modal', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'as-title', 'aria-describedby': 'as-sub' },
      el(
        'div',
        { class: 'head' },
        el('div', { class: 'badge' }, shieldIcon(20, '#fff')),
        el('div', {}, el('h2', { class: 'title', id: 'as-title' }, title), el('p', { class: 'sub', id: 'as-sub' }, sub)),
      ),
      el('div', { class: 'list' }, ...items),
      el(
        'div',
        { class: 'foot' },
        el('span', { class: 'note' }, '🔒 Checked on your device. Nothing left your browser.'),
        el('span', { class: 'spacer' }),
        cancelBtn,
        opts.mode === 'submit' ? sendBtn : null,
        redactBtn,
      ),
    );
    const backdrop = el('div', { class: 'backdrop' }, modal);
    root.appendChild(backdrop);

    const updateRedact = () => {
      const k = [...checks.values()].filter((c) => c.checked).length;
      redactBtn.textContent = k ? `Redact ${k} selected` : 'Redact selected';
      redactBtn.toggleAttribute('disabled', k === 0);
      redactBtn.style.opacity = k ? '1' : '.5';
    };
    checks.forEach((c) => c.addEventListener('change', updateRedact));
    updateRedact();

    const close = (choice: ModalChoice) => {
      modalOpen = false;
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
      previouslyFocused?.focus?.();
      resolve(choice);
    };

    onTrustedClick(redactBtn, () => {
      const selected = [...checks.entries()].filter(([, c]) => c.checked).map(([f]) => f);
      if (selected.length) close({ action: 'redact', selected });
    });
    onTrustedClick(sendBtn, () => close({ action: 'send' }));
    onTrustedClick(cancelBtn, () => close({ action: 'cancel' }));
    backdrop.addEventListener('click', (e) => {
      if (e.isTrusted && e.target === backdrop) close({ action: 'cancel' });
    });

    // Keyboard: Esc cancels; Tab is trapped in the dialog; keys never reach the page.
    const focusables = () => [...modal.querySelectorAll<HTMLElement>('input,button:not([disabled])')];
    const onKey = (e: KeyboardEvent) => {
      if (!modalOpen) return;
      e.stopImmediatePropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        close({ action: 'cancel' });
      } else if (e.key === 'Tab') {
        const f = focusables();
        if (!f.length) return;
        const active = root.activeElement as HTMLElement | null;
        const i = active ? f.indexOf(active) : -1;
        e.preventDefault();
        f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length]!.focus();
      } else if (e.key === 'Enter' && !root.activeElement) {
        e.preventDefault(); // stop Enter from submitting the chat underneath
      }
    };
    document.addEventListener('keydown', onKey, true);
    setTimeout(() => redactBtn.focus(), 0);
  });
}

// ── Toast ────────────────────────────────────────────────────────────────────

let toastTimer: number | undefined;
let toastEl: HTMLElement | null = null;

export function showToast(title: string, detail: string, tone: 'warn' | 'info' = 'warn', ms = 7000): void {
  const { root } = getUi();
  toastEl?.remove();
  window.clearTimeout(toastTimer);
  const x = el('button', { class: 'x', type: 'button', 'aria-label': 'Dismiss' }, '×');
  const icon = el('div', { class: tone }, shieldIcon(20, 'currentColor'));
  toastEl = el(
    'div',
    { class: 'toast', role: 'status', 'aria-live': 'polite' },
    icon,
    el('div', {}, el('p', { class: 't' }, title), el('p', { class: 'd' }, detail)),
    x,
  );
  root.appendChild(toastEl);
  onTrustedClick(x, () => toastEl?.remove());
  toastTimer = window.setTimeout(() => toastEl?.remove(), ms);
}

// ── Live indicator chip ─────────────────────────────────────────────────────

let chip: HTMLButtonElement | null = null;

export function updateChip(anchor: Element | null, count: number, onClick: () => void): void {
  if (!anchor || count === 0) {
    chip?.remove();
    chip = null;
    return;
  }
  const { root } = getUi();
  if (!chip) {
    chip = el('button', { class: 'chip', type: 'button' });
    root.appendChild(chip);
    onTrustedClick(chip, () => chipHandler?.());
  }
  chipHandler = onClick;
  chip.replaceChildren(shieldIcon(14, '#fff'), `${count} sensitive item${count === 1 ? '' : 's'}. Review`);
  chip.setAttribute('aria-label', `AgentShield: ${count} sensitive item${count === 1 ? '' : 's'} detected in your message. Review.`);
  positionChip(anchor);
}

let chipHandler: (() => void) | null = null;

export function positionChip(anchor: Element | null): void {
  if (!chip || !anchor) return;
  const r = anchor.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return;
  const w = chip.offsetWidth || 190;
  const top = Math.max(8, r.top - 34);
  const left = Math.min(window.innerWidth - w - 8, Math.max(8, r.right - w));
  chip.style.top = `${top}px`;
  chip.style.left = `${left}px`;
}
