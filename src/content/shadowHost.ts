/**
 * Isolated UI host for content-script UI.
 *
 * - Closed shadow root: page scripts cannot query or restyle our UI.
 * - All text is set with textContent; no innerHTML anywhere, ever.
 * - Interactive handlers check `event.isTrusted` so page scripts cannot
 *   "click" our buttons (e.g. auto-approve "Send anyway").
 */
export interface ShadowUi {
  host: HTMLElement;
  root: ShadowRoot;
}

export function createShadowUi(tag: string, css: string): ShadowUi {
  const host = document.createElement(tag);
  host.style.cssText =
    'all: initial !important; position: fixed !important; inset: 0 auto auto 0 !important; z-index: 2147483647 !important; width: 0 !important; height: 0 !important;';
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = css;
  root.appendChild(style);
  (document.documentElement || document.body).appendChild(host);
  return { host, root };
}

type Child = Node | string | null | undefined | false;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else node.setAttribute(k, v);
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return node;
}

/** Click handler that ignores synthetic (script-generated) events. */
export function onTrustedClick(node: HTMLElement, handler: (e: MouseEvent) => void): void {
  node.addEventListener('click', (e) => {
    if (!e.isTrusted) return;
    e.preventDefault();
    e.stopPropagation();
    handler(e);
  });
}

export const SHIELD_SVG_PATH =
  'M12 2.2 20 5.1v6.1c0 5-3.4 9.3-8 10.6-4.6-1.3-8-5.6-8-10.6V5.1L12 2.2Z';

export function shieldIcon(size = 18, color = 'currentColor'): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', SHIELD_SVG_PATH);
  p.setAttribute('fill', color);
  const c = document.createElementNS(ns, 'path');
  c.setAttribute('d', 'm8.5 12 2.5 2.5 4.5-5');
  c.setAttribute('fill', 'none');
  c.setAttribute('stroke', '#fff');
  c.setAttribute('stroke-width', '2');
  c.setAttribute('stroke-linecap', 'round');
  c.setAttribute('stroke-linejoin', 'round');
  svg.append(p, c);
  return svg;
}

export const BASE_CSS = `
:host { all: initial; }
* { box-sizing: border-box; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
button { font-size: inherit; line-height: inherit; cursor: pointer; border: 0; }
button:focus-visible { outline: 2px solid #A5B4FC; outline-offset: 2px; }
`;
