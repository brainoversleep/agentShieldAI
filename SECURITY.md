# Security policy & threat model

## Reporting a vulnerability

Please report suspected vulnerabilities privately to the maintainers rather than opening a public issue. Include steps to reproduce, the affected version (`manifest.json` → `version`) and the impact you expect. We aim to acknowledge reports within 3 business days.

## Assets we protect

1. **User secrets and personal data** typed or pasted into AI chats.
2. **The user's AI assistant** being manipulated by content on web pages (indirect prompt injection).
3. **The extension itself**, which must not become a data-exfiltration channel or a way to escalate privilege.
4. **The user's AI provider API key** (only if they enable the optional AI deep scan).

## Threats and mitigations

| Threat | Mitigation |
|---|---|
| A hostile web page reads data through the extension | No `web_accessible_resources`, no `externally_connectable`, and `onMessageExternal` is refused. Content scripts use the isolated world. The worker checks `sender.id` and origin on every message. |
| A hostile page tampers with or auto-approves warnings | Closed shadow root. `textContent` only. Clicks with `isTrusted=false` are ignored. Submissions stay blocked while a warning is open (covered by e2e test). |
| A compromised content script abuses the worker | Content scripts may only send `record-event`, and only from supported AI hosts over HTTPS. Payloads are validated against allow-listed types, actions and rule IDs, with bounded counts. Scanning and history operations require an extension-page sender. |
| The extension leaks data over the network | Network code exists only in the background worker (`verify-dist` fails the build if `fetch`/XHR/WebSocket appears in any other bundle). CSP `connect-src` lists only `https://api.anthropic.com` and `https://generativelanguage.googleapis.com`. Those origins are *optional* host permissions, requested only when the user turns AI deep scan on. Every request also passes an origin allow-list in code, with `redirect: 'error'`, `credentials: 'omit'` and no referrer. |
| API key theft | The key is held only by the background worker. UI pages can set, test or delete it but no message ever returns it (they get a 4-character hint). Session storage uses `TRUSTED_CONTEXTS`, so content scripts can't read it. "Remember on this device" stores it AES-GCM encrypted in the extension's own IndexedDB under a non-extractable WebCrypto key. It is never in `storage.local` (readable by content scripts) or `storage.sync`. Gemini keys go in a header, never the URL. Errors are scrubbed of key-shaped strings. The build gate checks that no key is written to `storage.local` or `storage.sync`. |
| A page uses AI deep scan to exfiltrate data | Only extension pages can start an analysis; the port is sender-checked. The only text that can be sent is the size-capped content of a page scan the user started. Secrets and PII are redacted at the strictest level before sending, regardless of settings. ChatGPT and Gemini message text is never sent. |
| Prompt injection against the AI classifier itself | Page text is wrapped in a delimiter with a random per-request nonce and labelled untrusted in the system prompt. The reply must pass a strict schema plus semantic checks: evidence quotes must exist in the analyzed text, URLs are rejected in model prose, and control and bidi characters are rejected. The AI verdict can only **raise** the risk shown, never lower the local rules' rating, so a page that talks the model into "benign" gains nothing. |
| Malicious or malformed model output reaching the UI | Output is untrusted: parsed with `JSON.parse` only, validated field by field with length caps, retried once with the validation errors, then dropped. It is rendered as React text, never HTML or links. Stream size is capped at 1 MB. |
| Cost abuse | One analysis in flight at a time, a 2 s minimum gap, a cap of 200 per day, and `max_tokens` 2048. Users are told to use a key with a spending limit. |
| Sensitive data persists on disk | Events contain no content (hostname, rule IDs and counts only). Scan results with page excerpts live in `chrome.storage.session` and are cleared on navigation and tab close. Disabling history deletes stored events. |
| ReDoS or resource exhaustion from page content | Bounded regex quantifiers (tested with 50 KB pathological strings). Caps on characters, segments, text nodes, findings and base64 decodes. |
| XSS in extension pages | React rendering (no `dangerouslySetInnerHTML`). CSP `script-src 'self'` with no inline scripts and no remote resources (enforced by the build gate). |
| Supply-chain compromise | Three direct runtime dependencies (React, React DOM, the official `@anthropic-ai/sdk`). Exact version pins plus lockfile. `ignore-scripts=true`. `npm audit` in `npm run check`. Gemini is called over plain REST, so it adds no dependency. |
| Over-broad permissions | Only `activeTab`, `scripting` and `storage`, plus the two AI origins as optional permissions that are requested only on opt-in and removed when AI deep scan is turned off. Page scanning happens only after an explicit user gesture. |

## Residual risks (accepted for the MVP)

- An AI site's own page can always read what the user types: AgentShield guards against *accidental* disclosure, not a malicious AI provider.
- Rule-based detection can be evaded by sufficiently novel paraphrasing. The optional AI deep scan narrows this gap but is itself a probabilistic classifier.
- A key remembered on the device is encrypted against storage dumps and sync, not against malware with control of the user's OS account. Session-only storage (the default) limits exposure to the browser session.
- With AI deep scan on, redacted page text is processed by the chosen provider under that provider's data policy.
- If a site changes its DOM, the guard may stop intercepting until its selectors are updated. The live indicator and paste warnings degrade the same way.
