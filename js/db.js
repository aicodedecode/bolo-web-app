/* Local-only IndexedDB storage for Bolo v0.6.
 * Stores:
 *   - entries: structured notes & journal entries (indexed by createdAt, kind)
 *   - audio: raw recorded/uploaded audio Blobs keyed by entry id
 * Upgrades in v0.6:
 *   - Storage usage estimator (navigator.storage.estimate + counts)
 *   - Full backup export/import with optional base64 audio blobs
 *   - Orphaned audio cleanup helper
 */

const DB_NAME = 'bolo-local-db';
const DB_VERSION = 3;
const STORE_ENTRIES = 'entries';
const STORE_AUDIO = 'audio';
const STORE_DELETED = 'deleted';

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_ENTRIES)) {
        const entries = db.createObjectStore(STORE_ENTRIES, { keyPath: 'id' });
        entries.createIndex('createdAt', 'createdAt', { unique: false });
        entries.createIndex('kind', 'kind', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_AUDIO)) {
        db.createObjectStore(STORE_AUDIO, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_DELETED)) {
        db.createObjectStore(STORE_DELETED, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

export async function saveEntry(entry) {
  const db = await openDB();
  const stamped = { ...entry, updatedAt: new Date().toISOString() };
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_ENTRIES, 'readwrite');
    tx.objectStore(STORE_ENTRIES).put(stamped);
    tx.oncomplete = () => resolve(stamped);
    tx.onerror = () => reject(tx.error);
  });
}

export async function getEntry(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_ENTRIES, 'readonly');
    const req = tx.objectStore(STORE_ENTRIES).get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function listEntries(kind = null) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_ENTRIES, 'readonly');
    const req = tx.objectStore(STORE_ENTRIES).getAll();
    req.onsuccess = () => {
      let items = req.result || [];
      if (kind) items = items.filter((item) => item.kind === kind);
      items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function deleteEntry(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_ENTRIES, STORE_AUDIO, STORE_DELETED], 'readwrite');
    tx.objectStore(STORE_ENTRIES).delete(id);
    tx.objectStore(STORE_AUDIO).delete(id);
    // tombstone: sync uses this so a deletion on one device is not undone by a pull on another
    tx.objectStore(STORE_DELETED).put({ id, deletedAt: new Date().toISOString() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listTombstones() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_DELETED, 'readonly');
    const req = tx.objectStore(STORE_DELETED).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(tx.error);
  });
}

export async function saveAudio(id, blob, mimeType = 'audio/webm') {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_AUDIO, 'readwrite');
    tx.objectStore(STORE_AUDIO).put({ id, blob, mimeType, savedAt: new Date().toISOString() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAudio(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_AUDIO, 'readonly');
    const req = tx.objectStore(STORE_AUDIO).get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function listAllAudio() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_AUDIO, 'readonly');
    const req = tx.objectStore(STORE_AUDIO).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl, fallbackMime = 'audio/webm') {
  const [header, b64] = (dataUrl || '').split(',');
  const mimeMatch = header?.match(/data:([^;]+)/);
  const mime = mimeMatch ? mimeMatch[1] : fallbackMime;
  const bin = atob(b64 || '');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export async function getStorageUsage() {
  const entries = await listEntries();
  const audioList = await listAllAudio();
  const audioBytes = audioList.reduce((sum, a) => sum + (a.blob?.size || 0), 0);
  let usedBytes = null;
  let quotaBytes = null;
  if (navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      usedBytes = est.usage ?? null;
      quotaBytes = est.quota ?? null;
    } catch {
      /* ignore */
    }
  }
  return {
    entryCount: entries.length,
    audioCount: audioList.length,
    audioBytes,
    usedBytes,
    quotaBytes
  };
}

export async function cleanOrphanedAudio() {
  const entries = await listEntries();
  const validIds = new Set(entries.map((e) => e.id));
  const audioList = await listAllAudio();
  const orphans = audioList.filter((a) => !validIds.has(a.id));
  if (!orphans.length) return 0;

  const db = await openDB();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_AUDIO, 'readwrite');
    const store = tx.objectStore(STORE_AUDIO);
    for (const o of orphans) store.delete(o.id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return orphans.length;
}

export async function exportAllData({ includeAudio = false } = {}) {
  const entries = await listEntries();
  let audio = [];
  if (includeAudio) {
    const rawAudio = await listAllAudio();
    for (const item of rawAudio) {
      if (!item.blob) continue;
      audio.push({
        id: item.id,
        mimeType: item.mimeType || item.blob.type || 'audio/webm',
        savedAt: item.savedAt,
        dataUrl: await blobToDataUrl(item.blob)
      });
    }
  }
  return {
    app: 'bolo',
    version: 3,
    includesAudio: includeAudio,
    exportedAt: new Date().toISOString(),
    entries,
    audio,
    tombstones: await listTombstones()
  };
}

export async function importEntries(entries, audioItems = [], tombstones = []) {
  if (!Array.isArray(entries)) throw new Error('Invalid backup format.');
  const db = await openDB();
  await new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_ENTRIES, STORE_AUDIO, STORE_DELETED], 'readwrite');
    const eStore = tx.objectStore(STORE_ENTRIES);
    for (const item of entries) {
      if (item && item.id) eStore.put(item);
    }
    if (Array.isArray(audioItems) && audioItems.length) {
      const aStore = tx.objectStore(STORE_AUDIO);
      for (const a of audioItems) {
        if (a && a.id && (a.blob || a.dataUrl)) {
          aStore.put({
            id: a.id,
            blob: a.blob || dataUrlToBlob(a.dataUrl, a.mimeType),
            mimeType: a.mimeType || 'audio/webm',
            savedAt: a.savedAt || new Date().toISOString()
          });
        }
      }
    }
    if (Array.isArray(tombstones) && tombstones.length) {
      const dStore = tx.objectStore(STORE_DELETED);
      for (const t of tombstones) {
        if (t && t.id) dStore.put({ id: t.id, deletedAt: t.deletedAt || new Date().toISOString() });
      }
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return { entriesImported: entries.length, audioImported: Array.isArray(audioItems) ? audioItems.length : 0 };
}

export async function wipeAllData() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_ENTRIES, STORE_AUDIO, STORE_DELETED], 'readwrite');
    tx.objectStore(STORE_ENTRIES).clear();
    tx.objectStore(STORE_AUDIO).clear();
    tx.objectStore(STORE_DELETED).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
