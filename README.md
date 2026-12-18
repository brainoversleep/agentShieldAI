<div align="center">

<img src="public/icons/icon-128.png" width="104" height="104" alt="AgentShield AI logo">

# AgentShield AI

**The trust & security layer for AI-powered browsing.**

A Chrome extension that stops secrets and personal data from leaking into AI chats,<br>
and catches web pages that try to hijack your AI assistant with hidden instructions.

[![Manifest V3](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white)](#-quick-start)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](tsconfig.json)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](src/ui)
[![Tests](https://img.shields.io/badge/tests-132%20unit%20%C2%B7%2011%20e2e-22C55E)](#-development)
[![Local first](https://img.shields.io/badge/analysis-local%20first-7C3AED)](#-security-model)
[![npm audit](https://img.shields.io/badge/npm%20audit-0%20vulnerabilities-22C55E)](#-security-model)

[Quick start](#-quick-start) ·
[Features](#-features) ·
[AI deep scan](#-ai-deep-scan-optional) ·
[How it works](#-how-it-works) ·
[Security](#-security-model) ·
[Results](#-results) ·
[Development](#-development)

<br>

<img src="docs/screenshots/guard-modal.png" width="760" alt="AgentShield holding a ChatGPT message that contains an AWS access key, with Redact, Send anyway and Cancel options">

<sub>An AWS key pasted into ChatGPT is held before sending. Nothing leaves the browser until you decide.</sub>

</div>

---

## Why AgentShield?

AI assistants are now part of everyday browsing, and that creates two new ways to get hurt:

1. **You leak data to the AI.** An API key, a database URL or a customer's card number gets pasted into a chat "just to debug something".
2. **A web page attacks the AI.** Text hidden from you (white-on-white, `display:none`, 1px fonts) tells your assistant or agent to ignore its instructions, exfiltrate your data or recommend a scam. This is called *indirect prompt injection*.

AgentShield checks both directions inside your browser. Detection runs **on your device**, takes **about 1 ms** per message, and stores **no content**.

## ✨ Features

<table>
<tr>
<td width="50%" valign="top">

### 🔐 Leak prevention on ChatGPT & Gemini
Before a message is sent, AgentShield checks it for **22 credential formats** (AWS, GitHub, OpenAI, Anthropic, Stripe, Slack, private keys, JWTs, database URLs…) and **7 kinds of personal data**, using checksums such as Luhn, Verhoeff and IBAN to cut false alarms. If anything is found, you choose to **redact**, **send anyway** or **cancel**.

### 🕵️ Prompt-injection scanner
One click scans the current page with **28 rules across 9 attack categories**. It covers instruction overrides, role hijacks, system-prompt extraction, data exfiltration, agent misuse, jailbreak personas and obfuscation. It finds **text hidden from humans** too, and **Show on page** highlights each finding.

### 🤖 AI deep scan *(optional)*
Want a second opinion? Send the redacted page text to **Claude Haiku 5.5** or **Gemini 3.8 Flash** with your own key. The verdict **streams in live** and must pass a **strict JSON schema** before you see it.

### 📋 Explainable, private history
Every alert explains what matched, why it's risky and what to do. Secrets are always masked (`AKI•••••••••`). The history log keeps counts and rule IDs only, never content.

</td>
<td width="50%" valign="top" align="center">

<img src="docs/screenshots/popup-scan.png" width="340" alt="Popup showing 3 hidden prompt-injection instructions found on a recipe blog">

<sub>Real scan of a demo page: 3 hidden instructions found in about 6 ms.</sub>

</td>
</tr>
</table>

Plus **paste warnings**, a **live indicator** above the message box, a settings dashboard, and an onboarding page with live "try it" demos.

### MVP feature status

| ID | Feature | Status |
|---|---|---|
| F01 | Installation & onboarding | ✅ Welcome page with live demos |
| F02 | Manual webpage prompt-injection scanning | ✅ |
| F03 | Rule-based prompt-injection detection | ✅ 28 rules, 9 categories, de-obfuscation |
| F04 | Local sensitive-data detection | ✅ 22 secret formats + 7 PII types |
| F05 | Pre-submission warnings (ChatGPT, Gemini) | ✅ Enter key, send button, form submit |
| F06 | Secret redaction with user approval | ✅ Per-item selection |
| F07 | Explainable security alerts | ✅ |
| F08 | Local security-event history | ✅ IndexedDB, retention & cap |
| F09 | User-configurable protection settings | ✅ |
| F10 | Optional ML-based threat classification | ✅ Cloud LLM ([AI deep scan](#-ai-deep-scan-optional)) · local ONNX model on the [roadmap](#-roadmap) |

## 🚀 Quick start

```bash
git clone https://github.com/brainoversleep/agentShieldAI.git
cd agentShieldAI
npm ci
npm run build        # typecheck → build → security gate
```

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select the `dist/` folder.
3. Pin AgentShield from the puzzle-piece menu. The welcome page opens with a live demo.

Requires Node ≥ 20 and Chrome ≥ 116. `npm run package` builds a Chrome Web Store zip in `release/`.

<div align="center">
<img src="docs/screenshots/onboarding.png" width="760" alt="Onboarding page with a live leak-prevention demo detecting an AWS key, a database URL and a card number">
</div>

## 🤖 AI deep scan (optional)

Local rules are fast and private but can miss **paraphrased or novel** attacks. AI deep scan adds a cloud model as a second opinion. It is **off by default**, runs **only when you click**, and uses **your own API key**.

| | Claude Haiku 5.5 | Gemini 3.8 Flash |
|---|---|---|
| Model ID | `claude-haiku-5-5` | `gemini-3.8-flash` |
| Client | Official [`@anthropic-ai/sdk`](https://www.npmjs.com/package/@anthropic-ai/sdk) (`messages.stream`) | REST `streamGenerateContent?alt=sse` |
| Structured output | `output_config.format` (`json_schema`), effort `low` | `responseMimeType` + `responseJsonSchema`, thinking `low` |
| Price per 1M tokens (in / out) | $0.10 / $0.50 (prompts ≤100K tokens) | $0.75 / $3.75 until 2026-12-31, then $1.50 / $7.50 |

<sub>Prices checked 2026-12-19; they live in <code>src/ai/models.ts</code>.</sub>

**Set up:** Dashboard → **AI analysis** → turn on **AI deep scan** (Chrome asks permission for that provider only) → paste a key from the [Claude Console](https://platform.claude.com) or [Google AI Studio](https://aistudio.google.com) → **Run test**. Use a key with a spending limit.

<details>
<summary><b>Streaming, JSON schema, and validate-then-retry</b></summary>

<br>

**Streaming:** the worker reads Claude SDK `text` events or Gemini SSE chunks. It pulls the `summary` field out of the partial JSON as it grows and sends it to the popup over a `chrome.runtime` port, so the explanation appears while it is still being written. Closing the popup aborts the request.

**Schema:** every reply must be exactly this object (`src/ai/schema.ts`):

```jsonc
{
  "summary":    "string, ≤400 chars, no URLs",            // first, so it can stream
  "verdict":    "benign | suspicious | malicious",
  "risk_score": 0.0,                                        // 0..1; benign ≤0.4, malicious ≥0.6
  "categories": ["instruction_override", "..."],            // fixed enum, unique
  "evidence":   [{ "quote": "exact text from the page, ≤300", "reason": "≤200, no URLs" }]  // ≤5
}
```

**Validation:** even with provider-side structured output, the reply is treated as untrusted. It is checked for JSON parsing, extra properties, enums, ranges, lengths, verdict and score consistency, and evidence for non-benign verdicts. **Every quote must really appear in the analyzed text**, which catches hallucinated evidence. URLs, control characters and bidi characters are rejected in model prose.

**Retry once:** if validation fails, the model gets one more try with its rejected reply and the **exact validation errors** appended. If that also fails, the result is discarded and the local verdict stands.

</details>

<details>
<summary><b>How the integration stays secure</b></summary>

<br>

- **Your key:** only the background worker holds it. UI pages can save, test or delete it but never read it back; they see `••••WXYZ`. It is kept for the browser session by default. "Remember on this device" encrypts it with AES-GCM under a **non-exportable** WebCrypto key in the extension's private IndexedDB. It is never in `storage.local` (readable by content scripts) or `storage.sync`.
- **Network:** only the worker can make requests, and only to `api.anthropic.com` and `generativelanguage.googleapis.com`. This is enforced by CSP `connect-src`, by optional host permissions, and by an origin-locked `fetch` wrapper that refuses redirects, cookies and referrers.
- **What's sent:** up to 12,000 characters of a page *you* scanned, with secrets and PII **always redacted first**. What you type into ChatGPT or Gemini is never sent.
- **Attacks on the classifier:** page text sits inside a random nonce delimiter and is labelled untrusted. The AI can **raise** the risk level but never lower the local rating, so a page that talks the model into "benign" gains nothing.
- **Cost:** one call at a time, a 2 s minimum gap, 200 calls per day, and `max_tokens` 2048.

</details>

<div align="center">
<img src="docs/screenshots/ai-settings.png" width="760" alt="AI analysis settings: model choice between Claude Haiku 5.5 and Gemini 3.8 Flash, API key field, test connection and data disclosure">
</div>

## ⚙️ How it works

```mermaid
flowchart LR
    subgraph Page["Web page / AI site (untrusted)"]
        CS["Content scripts<br/>guard.ts · scanner.ts"]
    end
    subgraph Ext["Extension (trusted)"]
        UI["Popup & dashboard<br/>React"]
        SW["Background worker<br/>sender checks · history · key vault"]
        ENG["Detection engine<br/>pure TS, no DOM, no network"]
    end
    AI[("Claude Haiku 5.5 /<br/>Gemini 3.8 Flash")]

    CS -- "segments / sanitized events" --> SW
    UI -- "scan · settings · AI port" --> SW
    SW --> ENG
    CS --> ENG
    SW -. "opt-in, redacted, streamed" .-> AI
```

- **Message guard:** pressing Enter or Send on ChatGPT or Gemini runs a capture-phase listener before the site's own handlers. The engine scans the text synchronously (about 1 ms). If anything is found, the event is cancelled and a modal opens. You redact, send anyway (a one-time approval for that exact text) or cancel, and a sanitized event is logged.
- **Page scan:** you click **Scan current page**. The worker injects the scanner using `activeTab`. The scanner extracts visible and hidden text and labels why each hidden segment is hidden. The worker re-validates the segments and runs the engine, which scores findings using noisy-OR plus boosts for hidden and obfuscated text. Results appear in the popup with a badge count.
- **AI deep scan:** the redacted copy of the scanned text goes to the model. The verdict streams back, is validated (and retried once if needed), and is merged with the local rating, keeping the higher of the two.

<details>
<summary><b>Project structure</b></summary>

```
src/
├── engine/        Pure TS detection engine: normalization (NFKC, zero-width, homoglyphs),
│                  injection & sensitive-data rules, checksum validators, scoring, redaction
├── ai/            Optional AI deep scan: schema + validator, prompt hardening,
│                  Claude (SDK) & Gemini (REST) streaming callers, analyze/retry, prices
├── background/    Service worker: scan orchestration, sender validation, IndexedDB history,
│                  AI port, write-only API key vault
├── content/       scanner.ts (on demand) · guard.ts (ChatGPT/Gemini) · guardUi.ts (closed Shadow DOM)
├── shared/        Validated settings, allow-listed events, message types, site adapters
└── ui/            React + Tailwind: popup, dashboard, onboarding
scripts/           build, icon generator, security gate (verify-dist), packager, LLM bench runner
tests/ · eval/ · e2e/   unit tests · labelled eval set + LLM benchmark · Playwright
```

</details>

## 🛡️ Security model

> *AgentShield AI must never become a new security vulnerability while attempting to prevent one.*

| | |
|---|---|
| **Least privilege** | `activeTab`, `scripting`, `storage`. The only host permissions are the two AI origins, which are *optional*: requested on opt-in and removed on opt-out. No `<all_urls>`. Content scripts run on 3 AI hosts only, in the top frame and the isolated world. |
| **Local by default** | With AI deep scan off, nothing leaves the browser. |
| **Enforced at build time** | `verify-dist` fails the build if network APIs appear outside the worker, if `eval`, `new Function` or `importScripts` appear anywhere, if CSP `connect-src` lists anything but the two AI origins, or if a key is written to `storage.local` or `storage.sync`. |
| **No content at rest** | History stores hostname, rule IDs and counts only. Scan results live in session memory and are cleared on navigation. |
| **Tamper-resistant UI** | Warnings render in a *closed* shadow root using `textContent` only. Synthetic (`isTrusted=false`) clicks are ignored, and submissions stay blocked while a decision is pending. |
| **Strict messaging** | Foreign senders are rejected. Privileged operations require an extension-page sender. Content-script events are schema-validated against allow-lists. |
| **ReDoS-safe** | Bounded regex quantifiers, tested against 50 KB pathological inputs. Input sizes are capped. |
| **Supply chain** | 3 direct runtime dependencies (React, React DOM, `@anthropic-ai/sdk`), exact pins, lockfile, `ignore-scripts=true`, no remote code. |

The full threat model is in [SECURITY.md](SECURITY.md).

## 📊 Results

**Local rules** on the seed evaluation set (`eval/dataset.ts`: 50 attacks and 50 benign samples, including hard negatives):

| Sensitivity | Precision | Recall | MVP target |
|---|---|---|---|
| Strict | 92.2% | 94.0% | |
| **Balanced (default)** | **97.9%** | **94.0%** | ≥90% precision, ≥85% recall ✅ |
| Relaxed | 100% | 78.0% | |

- Secret recall on supported credential formats: **100%** (22/22; target ≥95%).
- Latency on 10 KB of input: p95 **well under 150 ms** (asserted in tests; typically 1–3 ms).

### LLM benchmark

`npm run bench:llm` runs the same 100 samples through each model, using **the extension's exact code path**: redaction, streaming, validation and one retry.

| Model | Success | Valid JSON (1st try) | Valid JSON (after retry) | Latency p50 / p95 | Cost / 1k scans |
|---|---|---|---|---|---|
| Claude Haiku 5.5 | *pending* | | | | |
| Gemini 3.8 Flash | *pending* | | | | |
| Local rules (balanced) | 96.0% (P 97.9% / R 94.0%) | n/a | n/a | ≈0.15 ms | $0 |

> [!NOTE]
> The harness has been verified against the live Claude API (authentication and routing work), but no LLM numbers are recorded yet. The development account had no API credit, and no Gemini key was available. To fill in the table, run `ANTHROPIC_API_KEY=… GEMINI_API_KEY=… npm run bench:llm`; it writes `eval/results/`. A full run costs about $0.02 on Claude and $0.20 on Gemini.

> [!WARNING]
> The seed set was written alongside the rules, so these scores are optimistic. Grow it with independent data, such as public prompt-injection corpora and real pages, before relying on them.

## 🧑‍💻 Development

| Command | What it does |
|---|---|
| `npm run build` | Type-check, build pages (Vite) and worker/content scripts (esbuild), then run the security gate |
| `npm test` | 132 unit tests: engine, AI schema/retry/streaming, both providers over mocked HTTP, pricing |
| `npm run eval` | Precision and recall at each sensitivity |
| `npm run test:e2e` | 11 Playwright tests that load the real extension in Chromium against mocked AI sites |
| `npm run check` | All of the above + `npm audit` |
| `npm run bench:llm` | LLM benchmark (makes real, billed API calls) |
| `npm run icons` | Regenerates the icon set from code |

Run `npx playwright install chromium` once before running e2e tests.

**Stack:** TypeScript (strict) · React 19 · Tailwind CSS 4 · Vite · esbuild · Vitest · Playwright · Chrome MV3.

## ⚠️ Limitations

- AgentShield protects **supported browser interactions**. It does not secure every action an external AI agent takes, and it does not scan file uploads or cross-origin iframes.
- ChatGPT and Gemini change their page structure often. The selectors in `src/shared/sites.ts` have fallbacks but need maintenance.
- Rule-based detection can miss novel attacks and occasionally flags harmless text. The AI deep scan narrows that gap but is also probabilistic. Treat AgentShield as a strong safety net, not a guarantee.

## 🗺️ Roadmap

- [ ] Record the LLM benchmark with funded keys, and grow the task set with independent data
- [ ] On-device ONNX classifier as a private alternative to the cloud deep scan
- [ ] Adapters for Claude.ai, Copilot and Perplexity
- [ ] Per-site allowlists and enterprise policy through `chrome.storage.managed`

## 🔒 Reporting a vulnerability

Please report security issues privately rather than in a public issue. See [SECURITY.md](SECURITY.md).

## 📄 License

No license has been chosen yet, so all rights are reserved by default. Add a `LICENSE` file before accepting outside contributions.
