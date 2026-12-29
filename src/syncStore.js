// What "Sync between devices" keeps on this device: the pairing code with what was last synced, and the plans the person
// deleted since. In a database of its own; the plans are in savedPlans.js. Without a pairing nothing is stored.

import { PROTO } from './proto.js';

const DB = PROTO + 'gpx-hike-planner-sync';
const STATE = 'state';
const MARKS = 'marks';

function open() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('No IndexedDB')); return; }
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STATE);
      req.result.createObjectStore(MARKS, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function run(store, mode, fn) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

// { code, rev, items, syncedAt, toEnd (codes of replaced pairings still to be ended) }, or null when not paired
export const loadState = async () => (await run(STATE, 'readonly', (s) => s.get('state'))) ?? null;
export const saveState = (state) => run(STATE, 'readwrite', (s) => s.put(state, 'state'));

// A new pairing, or none (null), in place of the present one. ended: another device ended it, to be told to the person
export async function setPairing(state, ended = false) {
  await run(MARKS, 'readwrite', (s) => s.clear());
  await run(STATE, 'readwrite', (s) => { s.put(ended, 'ended'); return state ? s.put(state, 'state') : s.delete('state'); });
}
export const wasEnded = async () => Boolean(await run(STATE, 'readonly', (s) => s.get('ended')));

// The person deleted a saved plan or moved it back to Recent (how: 'deleted' | 'unsaved'). Only a plan noted here is
// deleted on the other devices. If this fails, the plan comes back with the next sync.
export async function markGone(id, how) {
  try {
    if (await loadState()) await run(MARKS, 'readwrite', (s) => s.put({ id, how, at: Date.now() }));
  } catch { /* see above */ }
}
export const marks = () => run(MARKS, 'readonly', (s) => s.getAll());
export const unmark = ({ id, at }) => run(MARKS, 'readwrite', (s) => {
  const req = s.get(id);
  req.onsuccess = () => { if (req.result?.at === at) s.delete(id); };
});
