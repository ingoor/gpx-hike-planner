// Saved plans (#43): the trail file and every setting, kept in this browser only (IndexedDB).
// Nothing leaves the device, unless the person pairs it with another one (sync.js). A plan's id is the file name and size, so the same file updates one entry.
//
// Two lists: "Recent" is filled automatically and keeps the newest MAX_RECENT_PLANS; "Saved" holds the plans the
// person chose to keep, which are never deleted automatically. Saved plans are in a database of their own: earlier
// versions of the app, which share this storage, delete everything but the newest 20 plans in the first one.
// Do not rename the databases: existing plans would disappear.

import { PROTO } from './proto.js';
import { markGone } from './syncStore.js';
import { planHash } from './syncCode.js';

const RECENT_DB = PROTO + 'gpx-hike-planner';
const SAVED_DB = PROTO + 'gpx-hike-planner-saved';
const BIN_DB = PROTO + 'gpx-hike-planner-bin';
export const BIN_DAYS = 30;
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

// The bin: deleted saved plans, { id, deletedAt, plan }, kept on this device only. A plan deleted twice is in it twice.
const toBin = (plans, deletedAt = Date.now()) => {
  const entries = plans.map((plan) => ({ id: `${plan.id} ${deletedAt}`, deletedAt, plan }));
  return (entries.length ? put(BIN_DB, entries) : Promise.resolve()).then(() => entries.map((x) => x.id));
};

// Deletes plans of either list. Saved ones go to the bin, and are then also deleted on paired devices.
// Returns their ids in the bin, or null when they could not be put there: then nothing is deleted.
export function deletePlans(ids) {
  return inTurn(async () => {
    try {
      const saved = (await all(SAVED_DB).catch(() => [])).filter((p) => ids.includes(p.id));
      const inBin = await toBin(saved);
      for (const { id } of saved) await markGone(id, 'deleted');
      if (saved.length) await remove(SAVED_DB, saved.map((p) => p.id));
      await remove(RECENT_DB, ids);
      changed();
      return inBin;
    } catch {
      return null;
    }
  });
}

// What is in the bin, newest first. Deletes what is older than BIN_DAYS.
export function listBin() {
  return inTurn(async () => {
    try {
      const entries = await all(BIN_DB);
      const isOld = (x) => Date.now() - x.deletedAt > BIN_DAYS * 86400000;
      const old = entries.filter(isOld);
      if (old.length) await remove(BIN_DB, old.map((x) => x.id));
      return entries.filter((x) => !isOld(x)).sort((a, b) => b.deletedAt - a.deletedAt);
    } catch {
      return [];
    }
  });
}

// Puts plans of the bin back in the saved list, also on paired devices. A plan that is there in its place by now goes to
// the bin. Returns whether it worked.
export function restorePlans(binIds) {
  return inTurn(async () => {
    try {
      const back = (await all(BIN_DB)).filter((x) => binIds.includes(x.id)).sort((a, b) => a.deletedAt - b.deletedAt);
      for (const { id, plan } of back) {
        const { saved, recent } = await readBoth();
        await toBin([...saved, ...recent].filter((p) => p.id === plan.id));
        await put(SAVED_DB, [{ ...plan, saved: true, savedAt: Date.now() }]);
        await remove(RECENT_DB, [plan.id]);
        await remove(BIN_DB, [id]);
      }
      changed();
      return true;
    } catch {
      return false;
    }
  });
}

export const emptyBin = () => inTurn(() => run(BIN_DB, 'readwrite', (store) => { store.clear(); }).catch(() => {}));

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

// Another device has restored this plan: it is not a deleted one here any more
async function leaveBin(plan) {
  const same = (await all(BIN_DB)).filter((x) => x.plan.id === plan.id);
  if (!same.length) return;
  const hash = await planHash(plan);
  for (const x of same) if (await planHash(x.plan) === hash) await remove(BIN_DB, [x.id]);
}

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
      await leaveBin(plan).catch(() => {});
    } else if (gone) {
      // A full storage must not stop the sync: the bin of the device where it was deleted has it as well
      if (gone === 'deleted' && mine) await toBin([mine]).catch(() => {});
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
