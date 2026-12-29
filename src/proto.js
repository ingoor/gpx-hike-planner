// One-screen prototype: it is served from the same web address as the live app, so without this file both would share
// their storage. Everything the prototype keeps gets its own names; the live app's plans are only ever read, on request.
export const PROTO = 'one-screen ';

// The sync between devices is off: paired, the prototype could change the real plans on every device
export const PAIRING = false;

const raw = typeof Storage === 'undefined' ? null : { get: Storage.prototype.getItem, set: Storage.prototype.setItem, remove: Storage.prototype.removeItem };
if (raw && !Storage.prototype.oneScreen) {
  Storage.prototype.oneScreen = true;
  Storage.prototype.getItem = function get(key) { return raw.get.call(this, PROTO + key); };
  Storage.prototype.setItem = function set(key, value) { raw.set.call(this, PROTO + key, value); };
  Storage.prototype.removeItem = function remove(key) { raw.remove.call(this, PROTO + key); };
}

// The plans in one database of the live app, or none. Read only; a database that is not there is not made
function readLive(name) {
  return new Promise((resolve) => {
    const req = indexedDB.open(name);
    req.onupgradeneeded = () => req.transaction.abort();
    req.onerror = (e) => { e.preventDefault(); resolve([]); };
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('plans')) { db.close(); resolve([]); return; }
      const all = db.transaction('plans', 'readonly').objectStore('plans').getAll();
      all.onsuccess = () => { db.close(); resolve(all.result); };
      all.onerror = () => { db.close(); resolve([]); };
    };
  });
}
// Copies of the plans of the live app, and of its parameter sets and calibration hikes (into the prototype's own storage)
export async function copyOfLive(keys) {
  const saved = (await readLive('gpx-hike-planner-saved')).map((p) => ({ ...p, saved: true }));
  const known = new Set(saved.map((p) => p.id));
  const recent = (await readLive('gpx-hike-planner')).filter((p) => !known.has(p.id));
  for (const key of keys) {
    const value = raw.get.call(localStorage, key);
    if (value !== null && localStorage.getItem(key) === null) localStorage.setItem(key, value);
  }
  return [...saved, ...recent];
}
