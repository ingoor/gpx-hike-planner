// Saved plans (#43): the trail file and every setting, kept in this browser only (IndexedDB).
// Nothing leaves the device. A plan's id is the file name and size, so the same file updates one entry.

const DB_NAME = 'gpx-hike-planner';
const STORE = 'plans';
export const MAX_SAVED_PLANS = 20;

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('No IndexedDB')); return; }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run(mode, fn) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const result = fn(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(result?.result ?? result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(tx.error); };
  }));
}

export const planId = (fileName, size) => `${fileName}|${size}`;

// All saved plans, newest first: [{ id, fileName, trailName, savedAt, distanceKm, days, start, settings, dayEnds, file }]
export async function listPlans() {
  try {
    const all = await run('readonly', (store) => store.getAll());
    return (all || []).sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

// Saves (or updates) a plan, then keeps only the newest MAX_SAVED_PLANS of those saved automatically. Plans the
// person saved ("Save for later", saved: true) are not counted and never deleted here; an update keeps that mark.
export async function savePlan(plan) {
  try {
    const before = await run('readonly', (store) => store.get(plan.id));
    await run('readwrite', (store) => store.put({ ...plan, saved: Boolean(plan.saved ?? before?.saved) }));
    const all = await listPlans();
    const old = all.filter((p) => !p.saved).slice(MAX_SAVED_PLANS);
    if (old.length) await run('readwrite', (store) => old.forEach((p) => store.delete(p.id)));
    return true;
  } catch {
    return false;
  }
}

export async function deletePlan(id) {
  try {
    await run('readwrite', (store) => store.delete(id));
  } catch {
    // ignore: nothing to delete
  }
}
