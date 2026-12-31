// Persistência local: localStorage (preferências/favoritos/histórico)
// e IndexedDB (arquivos de gravações de rádio).

const PREFIX = 'arp:';

export function load(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}

export function save(key, value) {
  try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch { /* sem espaço */ }
}

// ---- IndexedDB: gravações (blobs de áudio) ----
const DB_NAME = 'agregador-radio-podcast';
const STORE = 'recordings';

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    const req = fn(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    t.oncomplete = () => db.close();
  });
}

export const recordingsDb = {
  add: (rec) => tx('readwrite', (s) => s.put(rec)),
  all: async () => (await tx('readonly', (s) => s.getAll()))
    .sort((a, b) => b.createdAt - a.createdAt),
  remove: (id) => tx('readwrite', (s) => s.delete(id)),
};
