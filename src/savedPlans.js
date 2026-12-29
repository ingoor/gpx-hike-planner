// Saved plans (#43): the trail file and every setting, kept in this browser only (IndexedDB).
// Nothing leaves the device, unless the person pairs it with another one (sync.js). A plan's id is the file name and size, so the same file updates one entry.
//
// Two lists: "Recent" is filled automatically and keeps the newest MAX_RECENT_PLANS; "Saved" holds the plans the
// person chose to keep, which are never deleted automatically. Saved plans are in a database of their own: earlier
// versions of the app, which share this storage, delete everything but the newest 20 plans in the first one.
// Do not rename the databases: existing plans would disappear.

import { markGone } from './syncStore.js';

const RECENT_DB = 'gpx-hike-planner';
const SAVED_DB = 'gpx-hike-planner-saved';
const STORE = 'plans';
export const MAX_RECENT_PLANS = 20;

function openDb(name) {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('No IndexedDB')); return; }
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run(name, mode, fn) {
  return openDb(name).then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const result = fn(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(result?.result ?? result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(tx.error); };
  }));
}

const all = (db) => run(db, 'readonly', (store) => store.getAll());
const put = (db, plans) => run(db, 'readwrite', (store) => { plans.forEach((p) => store.put(p)); });
const remove = (db, ids) => run(db, 'readwrite', (store) => { ids.forEach((id) => store.delete(id)); });
const newestFirst = (plans) => plans.sort((a, b) => b.savedAt - a.savedAt);

// One change at a time: each one reads both databases and then writes
let last = Promise.resolve();
function inTurn(fn) {
  const next = last.then(fn);
  last = next.catch(() => {});
  return next;
}

// Told after the person's changes (not after those that came from another device), so that they can be synced
const listeners = new Set();
export function onPlansChanged(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; }
const changed = () => listeners.forEach((listener) => listener());

export const planId = (fileName, size) => `${fileName}|${size}`;

// Reads both lists. A plan marked `saved` in the recent database, or found in both, belongs to the saved one:
// its newest version is moved there. It is removed from the recent database only after that has worked.
async function readBoth() {
  const recent = await all(RECENT_DB);
  const saved = new Map((await all(SAVED_DB)).map((p) => [p.id, p]));
  const move = recent.filter((p) => p.saved || saved.has(p.id));
  if (move.length) {
    const newer = move.filter((p) => !(saved.get(p.id)?.savedAt >= p.savedAt)).map((p) => ({ ...p, saved: true }));
    await put(SAVED_DB, newer);
    await remove(RECENT_DB, move.map((p) => p.id));
    newer.forEach((p) => saved.set(p.id, p));
  }
  const moved = new Set(move.map((p) => p.id));
  return { saved: newestFirst([...saved.values()]), recent: newestFirst(recent.filter((p) => !moved.has(p.id))) };
}

async function trimRecent() {
  const old = newestFirst(await all(RECENT_DB)).slice(MAX_RECENT_PLANS);
  if (old.length) await remove(RECENT_DB, old.map((p) => p.id));
}

// All plans of both lists, newest first:
// [{ id, fileName, trailName, savedAt, distanceKm, days, settings, dayEnds, file, saved, … }] (saved: true, or false for a recent one)
export function listPlans() {
  return inTurn(async () => {
    try {
      const { saved, recent } = await readBoth();
      return newestFirst([...saved.map((p) => ({ ...p, saved: true })), ...recent.map((p) => ({ ...p, saved: false }))]);
    } catch {
      // The saved plans cannot be read: show at least the recent ones
      return newestFirst(await all(RECENT_DB).catch(() => []));
    }
  });
}

// Stores or updates a plan. With `saved: true` it goes to the saved list; without it, it stays in the list it is in,
// and a new one goes to the recent list. Returns whether it worked.
export function savePlan(plan) {
  return inTurn(async () => {
    try {
      const keep = plan.saved || (await readBoth()).saved.some((p) => p.id === plan.id);
      if (keep) {
        await put(SAVED_DB, [{ ...plan, saved: true }]);
        await remove(RECENT_DB, [plan.id]);
      } else {
        await put(RECENT_DB, [plan]);
        await trimRecent();
      }
      changed();
      return true;
    } catch {
      return false;
    }
  });
}

// Moves a plan to the saved list, or back to the recent one, where it counts as the newest. Returns whether it worked.
export function setPlanSaved(id, saved) {
  return inTurn(async () => {
    try {
      const lists = await readBoth();
      const plan = lists[saved ? 'recent' : 'saved'].find((p) => p.id === id);
      if (!plan) return lists[saved ? 'saved' : 'recent'].some((p) => p.id === id);
      if (saved) {
        await put(SAVED_DB, [{ ...plan, saved: true }]);
        await remove(RECENT_DB, [id]);
      } else {
        await put(RECENT_DB, [{ ...plan, saved: false, savedAt: Date.now() }]);
        await markGone(id, 'unsaved');
        await remove(SAVED_DB, [id]);
        await trimRecent();
      }
      changed();
      return true;
    } catch {
      return false;
    }
  });
}

export function deletePlan(id) {
  return inTurn(async () => {
    // ignore errors: nothing to delete
    if ((await all(SAVED_DB).catch(() => [])).some((p) => p.id === id)) await markGone(id, 'deleted');
    await remove(SAVED_DB, [id]).catch(() => {});
    await remove(RECENT_DB, [id]).catch(() => {});
    changed();
  });
}

// Adds the plans of a backup. Nothing on this device is lost: of two versions of a plan the newer one stays, and
// recent plans that do not fit beside the ones here go to the saved list. Throws when they cannot be stored.
// Returns { added, updated, unchanged, overflow } (overflow: how many of the added went to Saved for lack of room).
export function addPlans(plans) {
  return inTurn(async () => {
    const { saved, recent } = await readBoth();
    const here = new Map([...saved, ...recent].map((p) => [p.id, p]));
    const isSaved = new Set(saved.map((p) => p.id));
    const toSaved = []; const toRecent = [];
    const count = { added: 0, updated: 0, unchanged: 0, overflow: 0 };
    let room = MAX_RECENT_PLANS - recent.length;
    for (const p of newestFirst([...plans])) {
      const mine = here.get(p.id);
      const newest = mine && mine.savedAt >= p.savedAt ? mine : p;
      const keep = Boolean(p.saved) || isSaved.has(p.id);
      if (mine) {
        if (newest === mine && keep === isSaved.has(p.id)) { count.unchanged += 1; continue; }
        count.updated += 1;
      } else count.added += 1;
      if (keep) toSaved.push(newest);
      else if (mine) toRecent.push(newest);
      else if (room > 0) { room -= 1; toRecent.push(newest); } else { count.overflow += 1; toSaved.push(newest); }
    }
    await put(SAVED_DB, toSaved.map((p) => ({ ...p, saved: true })));
    await remove(RECENT_DB, toSaved.map((p) => p.id));
    await put(RECENT_DB, toRecent.map((p) => ({ ...p, saved: false })));
    changed();
    return count;
  });
}

// For sync.js: both lists, or an error when they cannot be read (an empty list must mean that there are no plans)
export const readPlans = () => inTurn(readBoth);

// For sync.js: a change from another device. change: { put: plan } for the saved list, or { gone: 'deleted' | 'unsaved' },
// and copies: plans to add. Does nothing and returns false when plan `id` is not the version saved at `seen` any more
// (null: not here).
export function applySynced(id, seen, { put: plan = null, gone = null, copies = [] }) {
  return inTurn(async () => {
    const { saved, recent } = await readBoth();
    const mine = [...saved, ...recent].find((p) => p.id === id);
    if ((mine?.savedAt ?? null) !== seen) return false;
    await put(SAVED_DB, copies.filter((p) => p.saved));
    await put(RECENT_DB, copies.filter((p) => !p.saved));
    if (plan) {
      await put(SAVED_DB, [{ ...plan, saved: true }]);
      await remove(RECENT_DB, [id]);
    } else if (gone) {
      if (gone === 'unsaved' && mine) await put(RECENT_DB, [{ ...mine, saved: false }]);
      await remove(SAVED_DB, [id]);
    }
    await trimRecent();
    return true;
  });
}

// Whether the browser promises not to delete the plans when storage runs low: true, false, or null when it cannot tell
export async function storageProtected() {
  try { return (await navigator.storage?.persisted?.()) ?? null; } catch { return null; }
}

// Asks the browser for that promise, once per visit. Some browsers show a question, others decide by themselves.
let asked = null;
export function protectStorage() {
  asked ??= (async () => {
    try { return (await storageProtected()) || ((await navigator.storage?.persist?.()) ?? null); } catch { return null; }
  })();
  return asked;
}
