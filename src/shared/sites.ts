import type { SiteId } from './settings';

export interface SiteAdapter {
  id: SiteId;
  name: string;
  hosts: string[];
  /** Ordered most-specific first. */
  inputSelectors: string[];
  sendButtonSelectors: string[];
}

/**
 * Selectors for the supported AI chat UIs. These apps change their DOM often;
 * every list ends with generic fallbacks so a redesign degrades gracefully.
 */
export const SITE_ADAPTERS: SiteAdapter[] = [
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    hosts: ['chatgpt.com', 'chat.openai.com'],
    inputSelectors: [
      '#prompt-textarea',
      'div.ProseMirror[contenteditable="true"]',
      'form textarea',
      '[contenteditable="true"][role="textbox"]',
    ],
    sendButtonSelectors: [
      'button[data-testid="send-button"]',
      'button#composer-submit-button',
      'button[aria-label="Send prompt"]',
      'form button[type="submit"]',
    ],
  },
  {
    id: 'gemini',
    name: 'Gemini',
    hosts: ['gemini.google.com'],
    inputSelectors: [
      'rich-textarea .ql-editor[contenteditable="true"]',
      'div.ql-editor[contenteditable="true"]',
      '[contenteditable="true"][role="textbox"]',
      'textarea',
    ],
    sendButtonSelectors: [
      'button.send-button',
      'button[aria-label="Send message"]',
      'button[aria-label*="Send" i]',
    ],
  },
];

export function adapterForHost(hostname: string): SiteAdapter | undefined {
  return SITE_ADAPTERS.find((a) => a.hosts.some((h) => hostname === h || hostname.endsWith(`.${h}`)));
}
