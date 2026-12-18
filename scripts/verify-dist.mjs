/**
 * Release gate: fails the build if the packaged extension violates any of
 * AgentShield's security invariants. "AgentShield must never become a new
 * security vulnerability while attempting to prevent one."
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const errors = [];
const fail = (m) => errors.push(m);

const files = [];
(function walk(d) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    statSync(p).isDirectory() ? walk(p) : files.push(p);
  }
})(DIST);
const rel = (p) => relative(DIST, p);

// ── Manifest invariants ─────────────────────────────────────────────────────
const m = JSON.parse(readFileSync(join(DIST, 'manifest.json'), 'utf8'));
const ALLOWED_PERMISSIONS = new Set(['storage', 'activeTab', 'scripting']);
for (const p of m.permissions ?? []) if (!ALLOWED_PERMISSIONS.has(p)) fail(`manifest: unexpected permission "${p}"`);
if (m.host_permissions?.length) fail('manifest: host_permissions must be empty (use activeTab)');
// The only network access: optional, user-granted, AI provider origins (opt-in deep scan).
const AI_ORIGINS = ['https://api.anthropic.com', 'https://generativelanguage.googleapis.com'];
const optHosts = [...(m.optional_host_permissions ?? [])].sort();
if (JSON.stringify(optHosts) !== JSON.stringify(AI_ORIGINS.map((o) => `${o}/*`).sort())) {
  fail(`manifest: optional_host_permissions must be exactly the AI provider origins, got ${JSON.stringify(optHosts)}`);
}
if (m.web_accessible_resources) fail('manifest: web_accessible_resources must not be exposed');
if (m.externally_connectable) fail('manifest: externally_connectable must not be set');
const ALLOWED_MATCHES = new Set(['https://chatgpt.com/*', 'https://chat.openai.com/*', 'https://gemini.google.com/*']);
for (const cs of m.content_scripts ?? []) {
  for (const mt of cs.matches) if (!ALLOWED_MATCHES.has(mt)) fail(`manifest: content script match "${mt}" not allowed`);
  if (cs.all_frames) fail('manifest: content scripts must not run in all frames');
  if (cs.world === 'MAIN') fail('manifest: content scripts must run in the isolated world');
}
const csp = m.content_security_policy?.extension_pages ?? '';
for (const d of ["script-src 'self'", "object-src 'none'", "frame-ancestors 'none'", "default-src 'self'"]) {
  if (!csp.includes(d)) fail(`manifest: CSP missing ${d}`);
}
if (/unsafe-(eval|inline)|wasm-unsafe/.test(csp)) fail('manifest: CSP must not allow unsafe-*');
const directives = Object.fromEntries(csp.split(';').map((d) => d.trim().split(/\s+/)).filter((p) => p[0]).map(([k, ...v]) => [k, v]));
if (JSON.stringify([...(directives['connect-src'] ?? [])].sort()) !== JSON.stringify([...AI_ORIGINS].sort())) {
  fail(`manifest: CSP connect-src must list exactly ${AI_ORIGINS.join(' ')}`);
}
for (const [k, v] of Object.entries(directives)) {
  if (k !== 'connect-src' && v.some((x) => /^https?:|^\*$|^data:$/.test(x) && !(k === 'img-src' && x === 'data:'))) fail(`manifest: CSP ${k} allows remote sources`);
}

// ── Code invariants ─────────────────────────────────────────────────────────
const NETWORK = [/\bfetch\s*\(/, /\bXMLHttpRequest\b/, /\bnew\s+WebSocket\b/, /\bsendBeacon\b/, /\bnew\s+EventSource\b/, /\bimportScripts\s*\(/];
const DYNAMIC_CODE = [/(?<![|\w.$])eval\s*\((?!\?)/, /\bnew\s+Function\s*\(/, /setTimeout\(\s*["'`]/];
const UNSAFE_DOM = [/\.innerHTML\s*=/, /\.outerHTML\s*=/, /insertAdjacentHTML/, /document\.write\s*\(/];

// Only the background service worker may talk to the network (AI providers,
// further restricted at runtime by CSP connect-src and an origin allow-list).
const NETWORK_ALLOWED = new Set(['background.js']);
for (const f of files.filter((p) => p.endsWith('.js'))) {
  const src = readFileSync(f, 'utf8');
  if (!NETWORK_ALLOWED.has(rel(f))) for (const r of NETWORK) if (r.test(src)) fail(`${rel(f)}: network API ${r} found`);
  if (/\bimportScripts\s*\(/.test(src)) fail(`${rel(f)}: importScripts found`);
  // API keys must never be written to storage readable by content scripts or synced off-device.
  if (/storage\.(local|sync)\.set\([^)]*ai\.key/.test(src)) fail(`${rel(f)}: API key written to storage.local/sync`);
  for (const r of DYNAMIC_CODE) if (r.test(src)) fail(`${rel(f)}: dynamic code ${r} found`);
  // Content scripts run inside untrusted pages: no HTML-string sinks at all.
  if (rel(f).startsWith('content/')) for (const r of UNSAFE_DOM) if (r.test(src)) fail(`${rel(f)}: unsafe DOM sink ${r}`);
}
for (const f of files.filter((p) => p.endsWith('.html'))) {
  const src = readFileSync(f, 'utf8');
  if (/<script[^>]+src=["']https?:/i.test(src) || /<link[^>]+href=["']https?:/i.test(src)) fail(`${rel(f)}: remote resource`);
  if (/<script(?![^>]*\bsrc=)[^>]*>\s*\S/i.test(src)) fail(`${rel(f)}: inline script`);
}
if (files.some((f) => f.endsWith('.map'))) fail('source maps must not ship');

if (errors.length) {
  console.error(`✗ verify-dist: ${errors.length} problem(s)\n  - ${errors.join('\n  - ')}`);
  process.exit(1);
}
console.log(`✓ verify-dist: ${files.length} files pass all security invariants`);
