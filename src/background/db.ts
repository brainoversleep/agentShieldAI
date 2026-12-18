import type { SecurityEvent } from '../shared/events';
import { MAX_EVENTS } from '../shared/settings';

/** Minimal promise wrapper over IndexedDB (no third-party dependency). */
const DB_NAME = 'agentshield';
const DB_VERSION = 1;
const STORE = 'events';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('ts', 'ts');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function addEvent(event: SecurityEvent): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).put(event);
  await done(tx);
}

/** Newest first. */
export async function listEvents(limit = MAX_EVENTS): Promise<SecurityEvent[]> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readonly');
  const index = tx.objectStore(STORE).index('ts');
  const out: SecurityEvent[] = [];
  await new Promise<void>((resolve, reject) => {
    const req = index.openCursor(null, 'prev');
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor || out.length >= limit) return resolve();
      out.push(cursor.value as SecurityEvent);
      cursor.continue();
    };
    req.onerror = () => reject(req.error);
  });
  return out;
}

export async function clearEvents(): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).clear();
  await done(tx);
}

/** Enforce retention: drop events older than `retentionDays` and beyond MAX_EVENTS. */
export async function pruneEvents(retentionDays: number): Promise<void> {
  const db = await openDb();
  const cutoff = Date.now() - retentionDays * 86_400_000;
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  const index = store.index('ts');

  index.openCursor(IDBKeyRange.upperBound(cutoff, true)).onsuccess = function () {
    const c = this.result;
    if (c) {
      c.delete();
      c.continue();
    }
  };

  let kept = 0;
  index.openCursor(null, 'prev').onsuccess = function () {
    const c = this.result;
    if (!c) return;
    kept++;
    if (kept > MAX_EVENTS) c.delete();
    c.continue();
  };
  await done(tx);
}
