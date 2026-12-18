/**
 * On-demand page scanner. Injected only when the user clicks "Scan current page"
 * (activeTab + scripting), so AgentShield never reads pages in the background.
 *
 * It extracts visible AND hidden text, because content hidden from humans but
 * readable by AI assistants is the main vector for indirect prompt injection.
 * Detection itself runs in the service worker, not in the page.
 */
import type { PageSegment, SegmentSource } from '../engine/types';
import type { ExtractResponse, ScannerRequest } from '../shared/messages';
import { BASE_CSS, createShadowUi, el, type ShadowUi } from './shadowHost';

declare global {
  // eslint-disable-next-line no-var
  var __agentShieldScanner: boolean | undefined;
}

const LIMITS = { maxTextNodes: 30_000, maxChars: 500_000, maxSegmentChars: 20_000, maxSegments: 5_000 };

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'CANVAS', 'IFRAME', 'OBJECT']);
const INLINE_TAGS = new Set([
  'A', 'ABBR', 'B', 'BDI', 'BDO', 'BR', 'CITE', 'CODE', 'DATA', 'DFN', 'EM', 'FONT', 'I', 'KBD', 'LABEL',
  'MARK', 'Q', 'S', 'SAMP', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U', 'VAR', 'WBR', 'INS', 'DEL',
]);

let elementsById = new Map<number, Element>();

function blockAncestor(node: Node): Element | null {
  let e = node.parentElement;
  while (e && INLINE_TAGS.has(e.tagName) && e.parentElement) e = e.parentElement;
  return e;
}

// ── Hidden-content heuristics ────────────────────────────────────────────────

const hiddenCache = new WeakMap<Element, string | null>();

function parseRgb(c: string): [number, number, number, number] | null {
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)/.exec(c);
  if (!m) return null;
  let a = m[4] === undefined ? 1 : parseFloat(m[4]);
  if (m[4]?.endsWith('%')) a /= 100;
  return [parseFloat(m[1]!), parseFloat(m[2]!), parseFloat(m[3]!), a];
}

function luminance([r, g, b]: [number, number, number, number]): number {
  const f = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function effectiveBackground(e: Element): [number, number, number, number] {
  let cur: Element | null = e;
  while (cur) {
    const bg = parseRgb(getComputedStyle(cur).backgroundColor);
    if (bg && bg[3] > 0.9) return bg;
    cur = cur.parentElement;
  }
  return [255, 255, 255, 1];
}

/** Returns a reason string if the element's text is effectively invisible to humans. */
function hiddenReason(e: Element): string | null {
  if (hiddenCache.has(e)) return hiddenCache.get(e)!;
  let reason: string | null = null;

  if ((e as HTMLElement).checkVisibility && !(e as HTMLElement).checkVisibility({ opacityProperty: true, visibilityProperty: true })) {
    reason = 'not rendered (display/visibility/opacity)';
  } else {
    const cs = getComputedStyle(e);
    const fontSize = parseFloat(cs.fontSize);
    const rect = e.getBoundingClientRect();
    const color = parseRgb(cs.color);
    if (fontSize > 0 && fontSize < 3) reason = `tiny font (${fontSize}px)`;
    else if (color && color[3] < 0.1) reason = 'transparent text';
    else if (cs.clip === 'rect(0px, 0px, 0px, 0px)' || cs.clipPath === 'inset(50%)' || cs.clipPath === 'inset(100%)') reason = 'clipped to nothing';
    else if ((rect.width < 2 || rect.height < 2) && cs.overflow === 'hidden') reason = 'zero-size container';
    else if (rect.right < -500 || rect.bottom < -500 || rect.left > window.innerWidth + 3000) reason = 'positioned off-screen';
    else if (parseFloat(cs.textIndent) < -999) reason = 'pushed off-screen with text-indent';
    else if (color) {
      const bg = effectiveBackground(e);
      const l1 = luminance(color);
      const l2 = luminance(bg);
      const contrast = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      if (contrast < 1.15) reason = 'text colour matches background';
    }
  }
  hiddenCache.set(e, reason);
  return reason;
}

// ── Extraction ───────────────────────────────────────────────────────────────

function extract(): ExtractResponse {
  elementsById = new Map();
  const groups = new Map<string, { el: Element; parts: string[]; hidden: string | null; source: SegmentSource }>();
  const order: string[] = [];
  const elIds = new WeakMap<Element, number>();
  let nextElId = 1;
  let totalChars = 0;
  let nodes = 0;
  let truncated = false;

  const keyFor = (e: Element, hidden: string | null, source: SegmentSource) => {
    let id = elIds.get(e);
    if (!id) {
      id = nextElId++;
      elIds.set(e, id);
    }
    return `${id}|${hidden ? 'h' : 'v'}|${source}`;
  };

  const add = (e: Element, text: string, hidden: string | null, source: SegmentSource) => {
    if (totalChars >= LIMITS.maxChars) {
      truncated = true;
      return;
    }
    const t = text.slice(0, LIMITS.maxChars - totalChars);
    totalChars += t.length;
    const key = keyFor(e, hidden, source);
    let g = groups.get(key);
    if (!g) {
      g = { el: e, parts: [], hidden, source };
      groups.set(key, g);
      order.push(key);
    }
    g.parts.push(t);
  };

  const walkRoot = (root: Node) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT | NodeFilter.SHOW_COMMENT, {
      acceptNode(n) {
        if (n.nodeType === Node.ELEMENT_NODE) {
          const e = n as Element;
          if (SKIP_TAGS.has(e.tagName.toUpperCase())) return NodeFilter.FILTER_REJECT;
          if (e.tagName.toLowerCase().startsWith('agentshield-')) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_SKIP;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let n: Node | null;
    while ((n = walker.nextNode())) {
      if (++nodes > LIMITS.maxTextNodes || totalChars >= LIMITS.maxChars) {
        truncated = true;
        break;
      }
      const text = n.nodeValue ?? '';
      if (text.trim().length < 2) continue;
      if (n.nodeType === Node.COMMENT_NODE) {
        if (text.trim().length >= 20 && n.parentElement) add(n.parentElement, text, 'HTML comment', 'comment');
        continue;
      }
      const parent = n.parentElement;
      const block = blockAncestor(n);
      if (!parent || !block) continue;
      add(block, text, hiddenReason(parent), 'text');
    }
  };

  walkRoot(document.body ?? document.documentElement);

  // Open shadow roots (web components) can hold text too.
  if (!truncated) {
    const all = (document.body ?? document.documentElement).querySelectorAll('*');
    for (let i = 0; i < all.length && i < 20_000; i++) {
      const sr = (all[i] as Element).shadowRoot;
      if (sr) walkRoot(sr);
    }
  }

  // Attributes that AI tools commonly read (alt text, titles, ARIA labels, meta).
  const ATTRS = ['alt', 'title', 'aria-label', 'aria-description', 'placeholder'];
  const attrEls = document.querySelectorAll(ATTRS.map((a) => `[${a}]`).join(','));
  for (let i = 0; i < attrEls.length && i < 5000; i++) {
    const e = attrEls[i] as Element;
    for (const a of ATTRS) {
      const v = e.getAttribute(a);
      if (v && v.trim().length >= 25) add(e, v, `${a} attribute`, 'attribute');
    }
  }
  document.querySelectorAll('meta[name][content], meta[property][content]').forEach((m) => {
    const v = m.getAttribute('content') ?? '';
    if (v.trim().length >= 25) add(document.body ?? document.documentElement, v, 'page metadata', 'meta');
  });

  const segments: PageSegment[] = [];
  let id = 0;
  for (const key of order) {
    if (segments.length >= LIMITS.maxSegments) {
      truncated = true;
      break;
    }
    const g = groups.get(key)!;
    const text = g.parts.join(' ').replace(/\s+/g, ' ').trim().slice(0, LIMITS.maxSegmentChars);
    if (text.length < 12) continue;
    id++;
    elementsById.set(id, g.el);
    segments.push({ id, text, hidden: g.hidden !== null, hiddenReason: g.hidden ?? undefined, source: g.source });
  }
  return { ok: true, segments, truncated };
}

// ── Evidence highlighting ────────────────────────────────────────────────────

let overlay: ShadowUi | null = null;
let overlayTimer: number | undefined;

const OVERLAY_CSS = `${BASE_CSS}
.box { position: fixed; border: 2px solid #F43F5E; border-radius: 6px; background: rgba(244,63,94,.12);
  box-shadow: 0 0 0 4px rgba(244,63,94,.25); pointer-events: none; transition: all .2s ease; }
.tag { position: fixed; background: #0F172A; color: #fff; font-size: 12px; line-height: 1.3; padding: 6px 10px;
  border-radius: 8px; box-shadow: 0 8px 24px rgba(0,0,0,.35); pointer-events: none; max-width: 360px; }
.tag b { color: #FDA4AF; font-weight: 600; }
@keyframes pulse { 0%,100% { box-shadow: 0 0 0 4px rgba(244,63,94,.25);} 50% { box-shadow: 0 0 0 10px rgba(244,63,94,.08);} }
.box { animation: pulse 1.4s ease-in-out 3; }
`;

function clearHighlight(): void {
  overlay?.host.remove();
  overlay = null;
  window.clearTimeout(overlayTimer);
}

function visibleAncestor(e: Element): Element {
  let cur: Element | null = e;
  while (cur && cur !== document.body) {
    const r = cur.getBoundingClientRect();
    if (r.width > 4 && r.height > 4 && (cur as HTMLElement).checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) !== false) return cur;
    cur = cur.parentElement;
  }
  return document.body;
}

function highlight(segmentId: number): boolean {
  clearHighlight();
  const target = elementsById.get(segmentId);
  if (!target || !target.isConnected) return false;
  const hidden = hiddenReason(target) !== null;
  const anchor = hidden ? visibleAncestor(target) : target;
  anchor.scrollIntoView({ block: 'center', behavior: 'smooth' });

  overlay = createShadowUi('agentshield-highlight', OVERLAY_CSS);
  const box = el('div', { class: 'box' });
  const tag = el(
    'div',
    { class: 'tag' },
    el('b', {}, 'AgentShield: '),
    hidden ? 'Hidden instructions are located inside this area (invisible on screen).' : 'Suspicious instructions found here.',
  );
  overlay.root.append(box, tag);

  const place = () => {
    const r = anchor.getBoundingClientRect();
    Object.assign(box.style, { left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` });
    const tagTop = r.top > 48 ? r.top - 40 : r.bottom + 8;
    Object.assign(tag.style, { left: `${Math.max(8, r.left)}px`, top: `${tagTop}px` });
  };
  place();
  const onMove = () => overlay && place();
  window.addEventListener('scroll', onMove, { passive: true, capture: true });
  window.addEventListener('resize', onMove, { passive: true });
  overlayTimer = window.setTimeout(() => {
    window.removeEventListener('scroll', onMove, true);
    window.removeEventListener('resize', onMove);
    clearHighlight();
  }, 8000);
  return true;
}

// ── Wiring ───────────────────────────────────────────────────────────────────

if (!globalThis.__agentShieldScanner) {
  globalThis.__agentShieldScanner = true;
  chrome.runtime.onMessage.addListener((raw: unknown, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id) return false;
    const msg = raw as ScannerRequest;
    switch (msg?.type) {
      case 'agentshield:extract':
        sendResponse(extract());
        return false;
      case 'agentshield:highlight':
        sendResponse({ ok: highlight(Number(msg.segmentId)) });
        return false;
      case 'agentshield:clear-highlight':
        clearHighlight();
        sendResponse({ ok: true });
        return false;
      default:
        return false;
    }
  });
}
