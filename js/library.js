// PDF sheet-music library stored on the device in IndexedDB (works offline).

const DB_NAME = 'alung-violin';
const STORE = 'sheets';

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    let result;
    Promise.resolve(fn(store)).then((r) => { result = r; });
    t.oncomplete = () => { db.close(); resolve(result); };
    t.onerror = () => { db.close(); reject(t.error); };
    t.onabort = () => { db.close(); reject(t.error || new Error('Penyimpanan dibatalkan (mungkin memori penuh)')); };
  });
}

const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export async function addSheet(file, thumb, extra = {}) {
  const data = file ? await file.arrayBuffer() : null;
  const sheet = {
    id: (crypto.randomUUID?.() || String(Date.now() + Math.random())),
    name: (extra.name || file?.name || 'Lagu').replace(/\.pdf$/i, ''),
    size: file ? file.size : 0,
    added: Date.now(),
    opened: 0,
    lastPage: 1,
    zoom: 1,
    thumb: thumb || null,
    data, // ArrayBuffer (more reliable than Blob in older iOS IndexedDB); null = lesson only
    lesson: extra.lesson || null,
  };
  await tx('readwrite', (s) => s.put(sheet));
  return sheet;
}

export async function listSheets() {
  const all = await tx('readonly', (s) => reqP(s.getAll()));
  // don't keep the big buffers around for the list
  return all.map(({ data, lesson, ...meta }) => ({ ...meta, hasLesson: !!lesson })).sort((a, b) => (b.opened || b.added) - (a.opened || a.added));
}

export const getSheet = (id) => tx('readonly', (s) => reqP(s.get(id)));

export function updateSheet(id, patch) {
  return tx('readwrite', (s) => {
    const r = s.get(id);
    r.onsuccess = () => { if (r.result) s.put({ ...r.result, ...patch }); };
  });
}

export const deleteSheet = (id) => tx('readwrite', (s) => s.delete(id));

export async function requestPersistence() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {}
}

export async function storageEstimate() {
  try { return await navigator.storage.estimate(); } catch { return null; }
}

export function formatBytes(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
  if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
  return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB';
}
