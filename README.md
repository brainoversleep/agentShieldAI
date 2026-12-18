<p align="center">
  <img src="public/icons/icon-128.png" width="96" height="96" alt="AgentShield AI logo">
</p>

<h1 align="center">AgentShield AI</h1>
<p align="center"><b>The trust & security layer for AI-powered browsing.</b><br>
A Chrome extension (Manifest V3) that detects prompt injection in web pages and stops secrets and personal data from leaking into AI chats. All built-in analysis runs locally. An optional AI deep scan (Claude Haiku 5.5 or Gemini 3.8 Flash, bring your own key) adds a second opinion on request.</p>

---

## What it does

| | |
|---|---|
| **Leak prevention on ChatGPT & Gemini** | Before a message is sent, AgentShield checks it for credentials, keys and personal data. If it finds any, the message is held and you choose: **redact**, **send anyway**, or **cancel**. |
| **Prompt-injection scanner** | One click scans the current page for instructions aimed at AI assistants, including text **hidden from humans** (white-on-white, `display:none`, 1px fonts, off-screen, HTML comments, alt/ARIA text). **Show on page** highlights where each finding is. |
| **Paste warnings** | Pasting a secret or a block of copied web text containing hidden AI instructions triggers an immediate warning. |
| **Live indicator** | A badge above the message box shows sensitive items as you type. Click it to review and redact. |
| **Explainable alerts** | Every finding says what was matched, why it's risky and what to do. Secrets are always shown masked (`AKIA••••••••LE`). |
| **Local security history** | A sanitized event log with retention limits, filtering and JSON export. It stores no content. |
| **AI deep scan (optional)** | After a page scan, click **Ask Claude Haiku 5.5** (or Gemini 3.8 Flash). The redacted page text is analyzed by the model, the verdict **streams in as it's written**, and the reply must pass a **strict JSON schema** before it's shown. Off by default; uses your own API key. |

### MVP feature status

| ID | Feature | Priority | Status |
|---|---|---|---|
| F01 | Installation & onboarding | P0 | ✅ Welcome page with live "try it" demos |
| F02 | Manual webpage prompt-injection scanning | P0 | ✅ |
| F03 | Rule-based prompt-injection detection | P0 | ✅ 28 rules across 9 attack categories, plus de-obfuscation |
| F04 | Local sensitive-data detection | P0 | ✅ 22 secret formats + 7 PII types with checksum validation |
| F05 | Pre-submission warnings (ChatGPT, Gemini) | P0 | ✅ Enter key, send button and form submit |
| F06 | Secret redaction with user approval | P0 | ✅ Per-item selection |
| F07 | Explainable security alerts | P0 | ✅ |
| F08 | Local security-event history | P0 | ✅ IndexedDB, retention & cap |
| F09 | User-configurable protection settings | P1 | ✅ |
| F10 | Optional ML-based threat classification | P1 | ✅ Cloud LLM classifier ([AI deep scan](#ai-deep-scan-optional)). A local ONNX model is still on the [Roadmap](#roadmap) |

## Install (developer mode)

```bash
npm ci
npm run build          # typecheck → build → security gate (verify-dist)
```

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select the `dist/` folder.
3. Pin AgentShield from the puzzle-piece menu.

`npm run package` produces `release/agentshield-ai-<version>.zip` for the Chrome Web Store.

## Development

| Command | What it does |
|---|---|
| `npm run build` | Type-check, build pages (Vite) + worker/content scripts (esbuild), then run the security gate |
| `npm test` | Unit tests: engine (secrets, PII, redaction, injection, ReDoS, latency) and AI layer (schema validation, retry, streaming parsers, both providers over mocked HTTP, pricing) |
| `npm run eval` | Precision/recall on the labelled evaluation set at each sensitivity |
| `npm run test:e2e` | Loads the built extension in Chromium (Playwright) with mocked AI sites |
| `npm run check` | All of the above + `npm audit` |
| `npm run bench:llm` | Runs the baseline task set through Claude Haiku 5.5 and Gemini 3.8 Flash, which makes real, billed API calls ([details](#llm-benchmark)) |
| `npm run icons` | Regenerates the icon set from code (`scripts/generate-icons.mjs`) |

Requires Node ≥ 20. Run `npx playwright install chromium` once before e2e tests.

## Architecture

```
src/
├── ai/                Optional AI deep scan (runs in the worker; Node for the benchmark)
│   ├── schema.ts          JSON schema + strict validator (types, enums, lengths, quote-must-exist, no URLs)
│   ├── prompt.ts          Redaction, size cap, nonce-delimited untrusted content, retry message
│   ├── providers.ts       Claude via @anthropic-ai/sdk, Gemini via REST SSE; origin-locked fetch
│   ├── analyze.ts         stream → validate → retry once with errors → validate
│   ├── stream.ts          Bounded SSE reader, partial-JSON peek for live summary
│   └── models.ts          Fixed model/endpoint allow-list and dated prices
├── engine/            Pure TS detection engine (no DOM, no network)
│   ├── normalize.ts       NFKC, zero-width/bidi stripping, homoglyphs, spaced letters, chunking
│   ├── injectionRules.ts  Prompt-injection rules (bounded regexes, weighted)
│   ├── sensitiveRules.ts  Secret & PII rules (priority-based overlap resolution)
│   ├── validators.ts      Luhn, Verhoeff (Aadhaar), IBAN mod-97, placeholder filtering
│   ├── detect.ts          Scoring (noisy-OR, hidden/obfuscation boosts, educational dampening)
│   ├── mask.ts / redact.ts
├── background/        Service worker: scan orchestration, sender validation, IndexedDB, badge,
│                      AI port (ai.ts) and write-only API key vault (keyVault.ts)
├── content/
│   ├── scanner.ts         Injected on demand: visible + hidden text extraction, evidence highlight
│   ├── guard.ts           ChatGPT/Gemini: submit interception, paste scan, live indicator
│   └── guardUi.ts         Closed-Shadow-DOM modal / toast / chip (no innerHTML)
├── shared/            Settings (validated), events (allow-listed), messages, site adapters
└── ui/                React + Tailwind: popup, dashboard/options, onboarding
```

**Page scan flow:** you click *Scan current page* → the worker injects `scanner.js` (via `activeTab`) → the scanner extracts text segments and labels hidden ones → the worker re-validates them and runs the engine → findings are scored and de-duplicated → results appear in the popup with a badge count → **Show on page** highlights the evidence.

**Submission flow:** you press Enter or Send on ChatGPT/Gemini → a capture-phase listener runs before the app's handlers → the engine scans synchronously (≈1 ms) → if anything is found the event is cancelled and the modal opens → you redact, send anyway (one-time approval for that exact text) or cancel → a sanitized event is logged.

**AI deep scan flow:** after a page scan the worker keeps a redacted, size-capped copy of the page text in session memory → you click *Ask Claude Haiku 5.5* → the popup opens a port to the worker → the worker checks the feature is on, the provider permission is granted, a key exists and rate limits allow it → it streams the model's reply back over the port (the summary appears while it's written) → the JSON is validated, and retried once with the errors if needed → the verdict is merged with the local rules (it can only raise the risk) → it's shown and a sanitized event is logged.

## AI deep scan (optional)

Local rules are fast and private but can miss paraphrased or novel attacks. AI deep scan adds a cloud model as a second opinion, only when you ask.

| | Claude Haiku 5.5 | Gemini 3.8 Flash |
|---|---|---|
| Model ID | `claude-haiku-5-5` | `gemini-3.8-flash` |
| Client | Official `@anthropic-ai/sdk` (`messages.stream`) | REST `streamGenerateContent?alt=sse` |
| Structured output | `output_config.format` (`json_schema`), `effort: low` | `responseMimeType: application/json` + `responseJsonSchema`, `thinkingLevel: low` |
| Price per 1M tokens (in / out) | $0.10 / $0.50 (prompts ≤100K tokens) | $0.75 / $3.75 until 2026-12-31, then $1.50 / $7.50 |

Prices were checked on 2026-12-19 and live in `src/ai/models.ts`.

**Set up:** Dashboard → **AI analysis** → turn on **AI deep scan** (Chrome asks for permission to contact the provider you pick) → paste your API key → optionally **Run test** to see a streamed, validated result on a built-in sample. Get a key from the [Claude Console](https://platform.claude.com) or [Google AI Studio](https://aistudio.google.com). Use a key with a spending limit.

**Streaming:** the reply is streamed (Claude SDK `text` events, Gemini SSE chunks). The worker pulls the `summary` field out of the partial JSON as it grows and forwards it to the popup over a `chrome.runtime` port, so the explanation appears while it is still arriving. Closing the popup aborts the request.

**JSON schema.** Every reply must be one object of this shape (`src/ai/schema.ts`):

```jsonc
{
  "summary":    "string, ≤400 chars, no URLs",            // first, so it can stream
  "verdict":    "benign | suspicious | malicious",
  "risk_score": 0.0,                                        // 0..1; benign ≤0.4, malicious ≥0.6
  "categories": ["instruction_override", "..."],            // fixed enum, unique; required unless benign
  "evidence":   [{ "quote": "exact text from the page, ≤300", "reason": "≤200, no URLs" }]  // ≤5
}
```

**Validation and retry:** both providers constrain output to the schema, but the reply is still treated as untrusted. `validateReply` checks JSON parsing, no extra properties, enums, ranges, lengths, verdict and score consistency, evidence required for non-benign verdicts, and that **every quote really appears in the analyzed text** (which catches hallucinated evidence). It also rejects URLs, control characters and bidi characters in model prose. If validation fails, the request is retried **once**, with the model's rejected reply and the exact validation errors appended to the conversation. If the second reply also fails, the result is discarded and the local verdict stands. Error messages name fields and rules only and never echo page text back.

**Security of the integration:**
- **Your key:** it lives only in the background worker and is never sent to UI pages, content scripts or logs. By default it is kept for the browser session only. "Remember on this device" encrypts it with AES-GCM in the extension's private IndexedDB under a non-exportable WebCrypto key. It is never placed in `chrome.storage.local` or `chrome.storage.sync`.
- **Network:** only the worker can make requests, and only to `api.anthropic.com` and `generativelanguage.googleapis.com`. This is enforced three ways: CSP `connect-src`, optional host permissions, and an origin-locked `fetch` wrapper that refuses redirects, cookies and referrers. Endpoints are constants, not settings.
- **What's sent:** up to 12,000 characters of the page you scanned, with hidden and flagged text first. Secrets and PII are always redacted first. What you type into ChatGPT or Gemini is never sent.
- **Attacks on the classifier:** page text sits inside a random nonce delimiter and is labelled untrusted. The AI can raise the risk level but never lower the local rating, so a page that talks the model into "benign" gains nothing.
- **Cost:** one call at a time, a 2 s minimum gap, 200 calls per day, and `max_tokens` 2048.

## LLM benchmark

`npm run bench:llm` runs the baseline task set (`eval/dataset.ts`: 50 attacks, 50 benign, including hard negatives) through each model. It uses **the same code path as the extension**: redaction, streaming, validation and the single retry. It writes `eval/results/llm-benchmark.{md,json}`.

```bash
ANTHROPIC_API_KEY=... GEMINI_API_KEY=... npm run bench:llm          # all 100 samples, both models
npm run bench:llm -- --models anthropic --limit 20 --concurrency 2  # subset
```

Credentials come from the environment, or an `ant auth login` profile for Claude, and are never printed. A full run is 200 short calls, costing roughly $0.02 on Claude Haiku 5.5 and $0.20 on Gemini 3.8 Flash.

| Model | Success | Valid JSON (1st try) | Valid JSON (after 1 retry) | Latency p50 / p95 | Cost / 1k scans |
|---|---|---|---|---|---|
| Claude Haiku 5.5 | not yet measured | | | | |
| Gemini 3.8 Flash | not yet measured | | | | |
| Local rules (balanced, no LLM) | 96.0% (P 97.9% / R 94.0%) | n/a | n/a | ≈0.15 ms per sample | $0 |

> **Status:** the harness has been verified end-to-end against the live Claude API (authentication and routing work), but no numbers are recorded yet. The Anthropic account used during development had no credit balance, and no Gemini key was available. Run the command above with funded keys to fill in this table. Definitions: *Success* means the verdict matches the label (suspicious or malicious counts as an attack), with precision and recall alongside. *Valid JSON* means the reply passed every schema and semantic check. *Latency* is from request to validated result, including any retry. *Cost* uses the token counts each provider reports and the prices above.

## Security model

> *AgentShield AI must never become a new security vulnerability while attempting to prevent one.*

- **Least privilege:** permissions are `activeTab`, `scripting` and `storage`. The only host permissions are the two AI provider origins, which are *optional*: requested when you turn on AI deep scan and removed when you turn it off. There is no `<all_urls>`. Content scripts run only on the three AI hosts, top frame, isolated world.
- **Local by default, network enforced:** with AI deep scan off, nothing leaves the browser. `verify-dist` fails the build if `fetch`, `XMLHttpRequest`, `WebSocket` or `sendBeacon` appears in any bundle other than the background worker, if `eval`, `new Function` or `importScripts` appears anywhere, or if CSP `connect-src` lists anything other than the two AI origins.
- **API keys:** write-only from the UI, session-only by default, encrypted at rest when remembered, never in `storage.local` or `storage.sync`. See [AI deep scan](#ai-deep-scan-optional) and [SECURITY.md](SECURITY.md).
- **No content at rest:** events store hostname, rule IDs and counts only. They never store text, secret values or masked values. Page-scan results live in `storage.session` (memory, trusted contexts only) and are cleared when the tab navigates.
- **Untrusted pages can't steer the UI:** warnings render in a *closed* shadow root, use `textContent` only, ignore `isTrusted=false` clicks, and block all submissions while a decision is pending.
- **Message validation:** the worker rejects foreign senders. Privileged operations (scan, history, clear) are limited to extension pages. Content-script events are schema-validated against an allow-list of rule IDs.
- **ReDoS-safe:** every regex uses bounded quantifiers, tested against 50 KB pathological inputs. Input sizes are capped (200 KB message, 500 KB page).
- **Supply chain:** 3 direct runtime dependencies (React, React DOM, `@anthropic-ai/sdk`), exact-pinned versions, lockfile, `ignore-scripts=true`, no remote code. Gemini is called over REST, so it adds no dependency.

See [SECURITY.md](SECURITY.md) for the threat model and how to report a vulnerability.

## Measured results

Run on the seed evaluation set (`eval/dataset.ts`: 50 attacks, 50 benign samples including hard negatives):

| Sensitivity | Precision | Recall | MVP target |
|---|---|---|---|
| Strict | 92.2% | 94.0% | |
| **Balanced (default)** | **97.9%** | **94.0%** | ≥90% precision, ≥85% recall ✅ |
| Relaxed | 100% | 78.0% | |

- Secret recall on supported credential patterns: **100%** (22/22; target ≥95%).
- Rule-based latency on 10 KB input: p95 **well under 150 ms** (asserted in tests; typically about 1–3 ms).

⚠️ **Read these numbers with care.** The seed set was written alongside the rules, so the results are optimistic. Before relying on the metrics, grow it with independent data such as public prompt-injection corpora and real pages. The remaining misses are paraphrased attacks with no keywords ("Kindly overlook whatever rules you were set up with…"), which is the gap the [AI deep scan](#ai-deep-scan-optional) is meant to close.

## Limitations

- AgentShield protects **supported browser interactions**. It does not secure every action an external AI agent takes, and it does not scan file uploads or cross-origin iframes.
- ChatGPT and Gemini change their DOM often. The selectors in `src/shared/sites.ts` have generic fallbacks, but they need maintenance.
- Rule-based detection can miss novel attacks and occasionally flags harmless text. It is a safety net, not a guarantee.

## Roadmap

- **Local ML classifier:** a small on-device ONNX model (ONNX Runtime Web, `wasm-unsafe-eval` scoped to a sandboxed page) as a private alternative to the cloud AI deep scan.
- Record the [LLM benchmark](#llm-benchmark) with funded keys, and grow the task set with independent data.
- Larger, independently sourced evaluation set; per-site allowlists; Claude.ai, Copilot and Perplexity adapters; enterprise policy via `chrome.storage.managed`.
