/**
 * AgentShield background service worker.
 *
 * Responsibilities: coordinate scans, run the detection engine for page scans,
 * persist sanitized events, manage badge/icon state, enforce retention.
 *
 * Trust model: messages from extension pages (popup/options/onboarding) are
 * trusted for privileged operations; messages from content scripts are treated
 * as untrusted input: they may only submit allow-listed, validated events, and
 * only from supported AI sites.
 */
import { scanPage } from '../engine';
import type { PageSegment } from '../engine/types';
import { addEvent, clearEvents, listEvents, pruneEvents } from './db';
import { draftFromFindings, hostnameOf, validateDraft, type EventDraft, type SecurityEvent } from '../shared/events';
import type { BackgroundRequest, ExtractResponse, Stats, TabScanResult } from '../shared/messages';
import { detectOptions, loadSettings, onSettingsChanged, saveSettings, type Settings } from '../shared/settings';
import { adapterForHost } from '../shared/sites';
import { clearAiTab, getAiResult, handleKeyMessage, registerAi, setAiEventRecorder, storeAiInput } from './ai';

const EXT_ORIGIN = chrome.runtime.getURL('').replace(/\/$/, '');
const TAB_KEY = (tabId: number) => `tab:${tabId}`;

// ── Lifecycle ────────────────────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener(async (details) => {
  const settings = await loadSettings();
  await saveSettings(settings); // persist sanitized defaults
  if (details.reason === chrome.runtime.OnInstalledReason.INSTALL) {
    await chrome.tabs.create({ url: chrome.runtime.getURL('onboarding/index.html') });
  }
  await applyIconState(settings);
  await pruneEvents(settings.history.retentionDays).catch(() => undefined);
});

chrome.runtime.onStartup.addListener(async () => {
  const settings = await loadSettings();
  await applyIconState(settings);
  await pruneEvents(settings.history.retentionDays).catch(() => undefined);
});

onSettingsChanged((s) => {
  void applyIconState(s);
  if (!s.history.enabled) void clearEvents().catch(() => undefined);
  else void pruneEvents(s.history.retentionDays).catch(() => undefined);
});

// Page scan results are only valid for the document that was scanned.
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === 'loading') void clearTabResult(tabId);
});
chrome.tabs.onRemoved.addListener((tabId) => {
  void chrome.storage.session.remove(TAB_KEY(tabId));
  void clearAiTab(tabId);
});

async function applyIconState(s: Settings): Promise<void> {
  const suffix = s.protectionEnabled ? '' : '-off';
  const path = Object.fromEntries([16, 32, 48, 128].map((n) => [n, `icons/icon${suffix}-${n}.png`]));
  await chrome.action.setIcon({ path }).catch(() => undefined);
  await chrome.action.setTitle({ title: s.protectionEnabled ? 'AgentShield AI: protected' : 'AgentShield AI: paused' });
}

async function clearTabResult(tabId: number): Promise<void> {
  await chrome.storage.session.remove(TAB_KEY(tabId));
  await clearAiTab(tabId);
  await chrome.action.setBadgeText({ tabId, text: '' }).catch(() => undefined);
}

// ── Messaging ────────────────────────────────────────────────────────────────

function isExtensionPage(sender: chrome.runtime.MessageSender): boolean {
  return sender.id === chrome.runtime.id && typeof sender.url === 'string' && sender.url.startsWith(`${EXT_ORIGIN}/`);
}

function isSupportedAiContentScript(sender: chrome.runtime.MessageSender): boolean {
  if (sender.id !== chrome.runtime.id || !sender.tab || sender.frameId !== 0) return false;
  const host = hostnameOf(sender.url);
  return !!adapterForHost(host) && sender.url!.startsWith('https://');
}

chrome.runtime.onMessage.addListener((raw: unknown, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false; // never handle foreign messages
  const msg = raw as BackgroundRequest;
  handle(msg, sender)
    .then(sendResponse)
    .catch((err: unknown) => sendResponse({ ok: false, error: safeError(err) }));
  return true; // async response
});

// Optional AI deep scan: streaming port + key management (extension pages only).
registerAi(isExtensionPage);
setAiEventRecorder(async (tabId, verdict, risk) => {
  const tab = await chrome.tabs.get(tabId).catch(() => undefined);
  const flagged = verdict.verdict !== 'benign';
  await record(
    {
      type: 'ai_scan',
      action: flagged ? 'detected' : 'clean',
      riskLevel: risk,
      counts: { injection: flagged ? Math.max(1, verdict.evidence.length) : 0, secret: 0, pii: 0 },
      rules: [],
    },
    hostnameOf(tab?.url),
  );
});

// Explicitly refuse cross-extension and web-page messaging.
chrome.runtime.onMessageExternal?.addListener((_m, _s, sendResponse) => {
  sendResponse({ ok: false, error: 'forbidden' });
  return false;
});

async function handle(msg: BackgroundRequest, sender: chrome.runtime.MessageSender): Promise<unknown> {
  switch (msg?.type) {
    case 'record-event': {
      if (!isExtensionPage(sender) && !isSupportedAiContentScript(sender)) return { ok: false, error: 'forbidden' };
      const draft = validateDraft(msg.event);
      if (!draft) return { ok: false, error: 'invalid event' };
      await record(draft, hostnameOf(sender.tab?.url ?? sender.url));
      return { ok: true };
    }
    case 'scan-tab': {
      if (!isExtensionPage(sender)) return { ok: false, error: 'forbidden' };
      if (!Number.isInteger(msg.tabId) || msg.tabId < 0) return { ok: false, error: 'invalid tab' };
      return scanTab(msg.tabId);
    }
    case 'get-tab-result': {
      if (!isExtensionPage(sender)) return { ok: false, error: 'forbidden' };
      if (!Number.isInteger(msg.tabId)) return { ok: false, error: 'invalid tab' };
      const data = await chrome.storage.session.get(TAB_KEY(msg.tabId));
      return { ok: true, result: (data[TAB_KEY(msg.tabId)] as TabScanResult | undefined) ?? null };
    }
    case 'list-events': {
      if (!isExtensionPage(sender)) return { ok: false, error: 'forbidden' };
      const limit = Math.min(Math.max(1, Number(msg.limit) || 1000), 1000);
      return { ok: true, events: await listEvents(limit) };
    }
    case 'clear-events': {
      if (!isExtensionPage(sender)) return { ok: false, error: 'forbidden' };
      await clearEvents();
      return { ok: true };
    }
    case 'ai-key-status':
    case 'ai-set-key':
    case 'ai-clear-key': {
      if (!isExtensionPage(sender)) return { ok: false, error: 'forbidden' };
      return handleKeyMessage(msg);
    }
    case 'get-ai-result': {
      if (!isExtensionPage(sender)) return { ok: false, error: 'forbidden' };
      if (!Number.isInteger(msg.tabId)) return { ok: false, error: 'invalid tab' };
      return { ok: true, outcome: await getAiResult(msg.tabId) };
    }
    case 'get-stats': {
      if (!isExtensionPage(sender)) return { ok: false, error: 'forbidden' };
      return { ok: true, stats: computeStats(await listEvents()) };
    }
    default:
      return { ok: false, error: 'unknown message' };
  }
}

async function record(draft: EventDraft, site: string): Promise<void> {
  const settings = await loadSettings();
  if (!settings.history.enabled) return;
  const event: SecurityEvent = { ...draft, id: crypto.randomUUID(), ts: Date.now(), site };
  await addEvent(event);
  await pruneEvents(settings.history.retentionDays);
}

// ── Page scanning ────────────────────────────────────────────────────────────

async function scanTab(tabId: number): Promise<{ ok: true; result: TabScanResult } | { ok: false; error: string }> {
  const settings = await loadSettings();
  if (!settings.protectionEnabled) return { ok: false, error: 'Protection is paused. Turn it on to scan.' };

  let url: string | undefined;
  try {
    url = (await chrome.tabs.get(tabId)).url;
  } catch {
    return { ok: false, error: 'This tab is no longer available.' };
  }
  if (!url || !/^(https?|file):/.test(url)) {
    return { ok: false, error: 'This page can\'t be scanned. Browser pages and the Chrome Web Store are protected by Chrome.' };
  }

  // activeTab grants temporary access to this tab only after the user opened the popup.
  try {
    await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, files: ['content/scanner.js'] });
  } catch {
    return { ok: false, error: 'AgentShield could not access this page. Open the extension from this tab and try again.' };
  }

  let extracted: ExtractResponse | undefined;
  try {
    extracted = (await chrome.tabs.sendMessage(tabId, { type: 'agentshield:extract' }, { frameId: 0 })) as ExtractResponse;
  } catch {
    return { ok: false, error: 'The page did not respond. Reload it and try again.' };
  }
  if (!extracted?.ok || !Array.isArray(extracted.segments)) return { ok: false, error: 'Could not read page content.' };

  const segments = sanitizeSegments(extracted.segments);
  const scan = scanPage(segments, detectOptions(settings));
  const result: TabScanResult = {
    ...scan,
    truncated: scan.truncated || !!extracted.truncated,
    site: hostnameOf(url),
    scannedAt: Date.now(),
    segmentCount: segments.length,
    hiddenSegmentCount: segments.filter((s) => s.hidden).length,
  };

  await chrome.storage.session.set({ [TAB_KEY(tabId)]: result });
  await storeAiInput(tabId, segments, result);
  const n = scan.findings.length;
  await chrome.action.setBadgeText({ tabId, text: n ? String(Math.min(n, 99)) : '' });
  await chrome.action.setBadgeBackgroundColor({
    tabId,
    color: scan.riskLevel === 'critical' || scan.riskLevel === 'high' ? '#E11D48' : '#D97706',
  });
  await record(
    draftFromFindings('page_scan', n ? 'detected' : 'clean', scan.findings, scan.riskLevel),
    result.site,
  );
  return { ok: true, result };
}

/** The extractor runs inside an untrusted page; re-validate its output shape and size. */
function sanitizeSegments(raw: unknown[]): PageSegment[] {
  const out: PageSegment[] = [];
  let total = 0;
  for (const r of raw.slice(0, 5000)) {
    if (!r || typeof r !== 'object') continue;
    const s = r as Record<string, unknown>;
    if (typeof s.text !== 'string' || !Number.isInteger(s.id)) continue;
    const text = s.text.slice(0, 20_000);
    total += text.length;
    if (total > 500_000) break;
    out.push({
      id: s.id as number,
      text,
      hidden: s.hidden === true,
      hiddenReason: typeof s.hiddenReason === 'string' ? s.hiddenReason.slice(0, 80) : undefined,
      source: (['text', 'attribute', 'comment', 'meta'] as const).includes(s.source as never)
        ? (s.source as PageSegment['source'])
        : 'text',
    });
  }
  return out;
}

function computeStats(events: SecurityEvent[]): Stats {
  const since = Date.now() - 30 * 86_400_000;
  const byType: Record<string, number> = {};
  const byAction: Record<string, number> = {};
  let secretsBlocked = 0;
  let injectionPages = 0;
  for (const e of events) {
    byType[e.type] = (byType[e.type] ?? 0) + 1;
    byAction[e.action] = (byAction[e.action] ?? 0) + 1;
    if (e.type !== 'page_scan' && e.type !== 'ai_scan' && (e.action === 'redacted' || e.action === 'cancelled')) secretsBlocked += e.counts.secret + e.counts.pii;
    if (e.type === 'page_scan' && e.counts.injection > 0) injectionPages++;
  }
  return {
    total: events.length,
    last30d: events.filter((e) => e.ts >= since).length,
    byType,
    byAction,
    secretsBlocked,
    injectionPages,
  };
}

function safeError(err: unknown): string {
  return err instanceof Error ? err.message.slice(0, 200) : 'Unexpected error';
}
