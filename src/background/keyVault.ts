/**
 * API key vault. Runs ONLY in the background service worker.
 *
 * Threat model and choices:
 *  - Keys are write-only from the UI. Extension pages can set, test or delete
 *    a key and see a 4-character hint, but no message ever returns the key.
 *  - Default storage is chrome.storage.session: held in memory, cleared when the
 *    browser closes, and limited to TRUSTED_CONTEXTS, so content scripts
 *    running inside web pages cannot read it.
 *  - "Remember on this device" (opt-in) stores the key AES-GCM encrypted in the
 *    extension's own IndexedDB, which content scripts and web pages cannot
 *    reach. The wrapping key is a non-extractable WebCrypto key, so no
 *    script can export it. This protects against storage dumps, sync and
 *    accidental disclosure. It cannot protect against malware with full
 *    access to the user's OS profile (nothing in a browser can), and the
 *    options page says so.
 *  - Keys are never stored in chrome.storage.local (readable by content
 *    scripts) or chrome.storage.sync (leaves the device).
 */
import type { ProviderId } from '../ai/models';

const SESSION_PREFIX = 'ai.key.';
const DB_NAME = 'agentshield-vault';
const STORE = 'keys';
const WRAP_ID = '__wrap__';

const FORMATS: Record<ProviderId, RegExp> = {
  anthropic: /^sk-ant-[A-Za-z0-9_-]{20,250}$/,
  google: /^AIza[0-9A-Za-z_-]{30,60}$/,
};

export interface KeyStatus {
  set: boolean;
  persisted: boolean;
  /** Last 4 characters, for recognition only. */
  hint: string | null;
}

interface SessionEntry { key: string; hint: string; persisted: boolean }
interface StoredEntry { iv: Uint8Array<ArrayBuffer>; ct: ArrayBuffer; hint: string; savedAt: number }

export function normalizeKey(provider: ProviderId, raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const k = raw.trim();
  return FORMATS[provider].test(k) ? k : null;
}

let accessLevelSet = false;
async function ensureSessionLockedDown(): Promise<void> {
  if (accessLevelSet) return;
  // Default is already TRUSTED_CONTEXTS; set it explicitly so a future change can't loosen it silently.
  await chrome.storage.session.setAccessLevel({ accessLevel: chrome.storage.AccessLevel.TRUSTED_CONTEXTS });
  accessLevelSet = true;
}

// ── IndexedDB helpers ─────────────────────────────────────────────────────────

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result as T);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

async function wrappingKey(): Promise<CryptoKey> {
  const existing = await idb<CryptoKey | undefined>('readonly', (s) => s.get(WRAP_ID));
  if (existing) return existing;
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await idb('readwrite', (s) => s.put(key, WRAP_ID));
  return key;
}

const aad = (p: ProviderId) => new TextEncoder().encode(`agentshield:${p}`);

// ── Public API ────────────────────────────────────────────────────────────────

export async function setApiKey(provider: ProviderId, raw: unknown, persist: boolean): Promise<KeyStatus> {
  const key = normalizeKey(provider, raw);
  if (!key) throw new Error(provider === 'anthropic' ? 'That does not look like an Anthropic API key (sk-ant-…).' : 'That does not look like a Google AI Studio API key (AIza…).');
  await ensureSessionLockedDown();
  const hint = key.slice(-4);
  if (persist) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(provider) }, await wrappingKey(), new TextEncoder().encode(key));
    const entry: StoredEntry = { iv, ct, hint, savedAt: Date.now() };
    await idb('readwrite', (s) => s.put(entry, provider));
  } else {
    await idb('readwrite', (s) => s.delete(provider));
  }
  const session: SessionEntry = { key, hint, persisted: persist };
  await chrome.storage.session.set({ [SESSION_PREFIX + provider]: session });
  return { set: true, persisted: persist, hint };
}

/** Background-internal. The returned key must never be put into a message, log or error. */
export async function getApiKey(provider: ProviderId): Promise<string | null> {
  await ensureSessionLockedDown();
  const s = (await chrome.storage.session.get(SESSION_PREFIX + provider))[SESSION_PREFIX + provider] as SessionEntry | undefined;
  if (s?.key) return s.key;
  const stored = await idb<StoredEntry | undefined>('readonly', (st) => st.get(provider));
  if (!stored) return null;
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: stored.iv, additionalData: aad(provider) }, await wrappingKey(), stored.ct);
    const key = normalizeKey(provider, new TextDecoder().decode(plain));
    if (!key) return null;
    await chrome.storage.session.set({ [SESSION_PREFIX + provider]: { key, hint: stored.hint, persisted: true } satisfies SessionEntry });
    return key;
  } catch {
    return null; // tampered or undecryptable: behave as if unset
  }
}

export async function keyStatus(provider: ProviderId): Promise<KeyStatus> {
  await ensureSessionLockedDown();
  const s = (await chrome.storage.session.get(SESSION_PREFIX + provider))[SESSION_PREFIX + provider] as SessionEntry | undefined;
  if (s?.key) return { set: true, persisted: s.persisted, hint: s.hint };
  const stored = await idb<StoredEntry | undefined>('readonly', (st) => st.get(provider)).catch(() => undefined);
  return stored ? { set: true, persisted: true, hint: stored.hint } : { set: false, persisted: false, hint: null };
}

export async function clearApiKey(provider: ProviderId): Promise<void> {
  await chrome.storage.session.remove(SESSION_PREFIX + provider);
  await idb('readwrite', (s) => s.delete(provider));
}
