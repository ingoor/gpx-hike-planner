// Runs "Sync between devices" (sync.js) in the app: when to sync, pairing, and the state the screens show.
import { useSyncExternalStore } from 'react';
import { PAIRING, PROTO } from './proto.js';
import { netFetch } from './connection.js';
import { applySynced, onPlansChanged, readPlans } from './savedPlans.js';
import { newCode } from './syncCode.js';
import { connectTo } from './syncClient.js';
import { SyncError, syncOnce } from './sync.js';
import * as local from './syncStore.js';

// The address of the online storage (server/). An empty VITE_SYNC_ADDRESS builds the app without "Sync between devices".
export const SYNC_ADDRESS = import.meta.env.VITE_SYNC_ADDRESS ?? 'https://hike-planner-sync.ingoor.workers.dev';

const AFTER_CHANGE_MS = 4000;
const EVERY_MS = 5 * 60000; // while the app is on the screen
const TIMEOUT_MS = 60000;

const connect = connectTo(SYNC_ADDRESS, (url, options) => netFetch(url, { ...options, signal: AbortSignal.timeout(TIMEOUT_MS) }));
let applied = false; // whether plans were changed here by the sync that runs
const store = {
  ...local,
  plans: readPlans,
  apply: async (...change) => { const ok = await applySynced(...change); applied ||= ok; return ok; },
};

// code: null when not paired. error: a kind of SyncError, or 'failed' (something went wrong on this device)
let view = { ready: false, code: null, syncedAt: null, busy: false, error: null, ended: false, waiting: [], tooLarge: [], full: false };
const viewers = new Set();
const show = (next) => { view = { ...view, ...next }; viewers.forEach((v) => v()); };
const watch = (viewer) => { viewers.add(viewer); return () => { viewers.delete(viewer); }; };
export const useSync = () => useSyncExternalStore(watch, () => view);

// Called with { removed } after plans came from another device
const receivers = new Set();
export function onPlansReceived(receiver) { receivers.add(receiver); return () => { receivers.delete(receiver); }; }
const received = (removed) => receivers.forEach((r) => r({ removed }));

// The app can be open in more than one tab: one syncs at a time, and tells the others
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(PROTO + 'hike-planner-sync');
let queue = Promise.resolve();
function alone(fn) {
  const next = queue.then(() => (navigator.locks ? navigator.locks.request(PROTO + 'hike-planner-sync', fn) : fn()));
  queue = next.catch(() => {});
  return next;
}

// A plan that is open in a tab is not replaced there: its next automatic save would undo the change
const OPEN = PROTO + 'hike-planner-open ';
let openId = null;
let close = () => {};
let closed = null; // the lock of the plan that was open before, until it is released
let lock = null;
export function setOpenPlan(id) {
  if (id === openId) return;
  openId = id;
  closed = lock;
  close();
  lock = id && navigator.locks ? navigator.locks.request(OPEN + id, { mode: 'shared' }, () => new Promise((release) => {
    if (openId === id) close = release; else release();
  })) : null;
}
async function heldPlans() {
  await closed;
  const locks = (await navigator.locks?.query())?.held ?? [];
  const others = locks.map((l) => l.name).filter((n) => n.startsWith(OPEN)).map((n) => n.slice(OPEN.length));
  return new Set([...others, ...(openId ? [openId] : [])]);
}

async function readView() {
  const state = await local.loadState();
  return { ready: true, code: state?.code ?? null, syncedAt: state?.syncedAt ?? null, ended: !state && await local.wasEnded() };
}

// One sync, to be called inside alone()
async function pass() {
  let state = await local.loadState();
  if (!state) return;
  let result = null;
  applied = false;
  try {
    result = await syncOnce({ store, connect, held: heldPlans });
  } catch (e) {
    if (e.kind === 'ended') await local.setPairing(null, true);
    if (e.kind !== 'unknown') throw e;
    // The storage deletes a pairing that was not used for a year: start it again with the plans of this device
    await (await connect(state.code)).start();
    await local.saveState({ ...state, rev: 0, items: {} });
    result = await syncOnce({ store, connect, held: heldPlans });
  } finally {
    if (applied) { received(result?.removed ?? []); channel?.postMessage('plans'); }
  }
  show({ waiting: result.waiting, tooLarge: result.tooLarge, full: result.full });
  state = await local.loadState();
  for (const code of state.toEnd ?? []) {
    await (await connect(code)).end().catch((e) => { if (!['unknown', 'ended'].includes(e.kind)) throw e; });
    state = { ...state, toEnd: state.toEnd.filter((c) => c !== code) };
    await local.saveState(state);
  }
}

// Does `fn` and shows how it went. Returns the kind of error, or null
async function shown(fn) {
  show({ busy: true });
  let error = null;
  try {
    await alone(fn);
  } catch (e) {
    error = e instanceof SyncError ? e.kind : 'failed';
    if (error === 'failed') console.error(e);
  }
  show({ busy: false, error, ...await readView().catch(() => ({})) });
  channel?.postMessage('view');
  return error;
}

let running = null;
let once = false; // asked for while one was running
export function syncNow() {
  clearTimeout(timer);
  if (running) { once = true; return running; }
  running = (async () => {
    let error;
    do { once = false; error = await shown(pass); } while (once && !error);
    running = null;
    return error;
  })();
  return running;
}
let timer = 0;
const soon = (ms) => { clearTimeout(timer); timer = setTimeout(() => { if (view.code) syncNow(); }, ms); };

const fresh = (code, more = {}) => ({ code, rev: 0, items: {}, ...more });

// Makes a pairing with this device in it
export const startPairing = () => shown(async () => {
  const code = await newCode();
  await (await connect(code)).start();
  await local.setPairing(fresh(code));
  await pass();
});
// Joins the pairing of another device
export const joinPairing = (code) => shown(async () => {
  if ((await local.loadState())?.code === code) { await pass(); return; }
  await (await connect(code)).changes(0);
  await local.setPairing(fresh(code));
  await pass();
});
// The person has read that another device ended the sync
export async function forgetEnded() {
  if (view.code || !view.ended) return;
  await alone(async () => { if (!await local.loadState()) await local.setPairing(null); }).catch(() => {});
  show(await readView().catch(() => ({})));
}
// Whether something needs the person: plans are not reaching the other devices. Being offline has its own sign
export const syncProblem = (sync, online) => (sync.code
  ? Boolean((sync.error && (online || sync.error !== 'unreachable')) || sync.full || sync.tooLarge.length)
  : sync.ended);
// Only this device stops; its plans stay
export const leavePairing = () => shown(() => local.setPairing(null));
// All devices stop, and the online copy is deleted. The plans stay on every device
export const endPairing = () => shown(async () => {
  const state = await local.loadState();
  for (const code of [state.code, ...state.toEnd ?? []]) await (await connect(code)).end().catch((e) => { if (!['unknown', 'ended'].includes(e.kind)) throw e; });
  await local.setPairing(null);
});
// A new code with the plans of this device, for example after losing a phone: all others are out until they get the new one
export const renewPairing = () => shown(async () => {
  await pass();
  const old = await local.loadState();
  const code = await newCode();
  await (await connect(code)).start();
  await local.setPairing(fresh(code, { toEnd: [old.code, ...old.toEnd ?? []] }));
  await pass();
});

if (PAIRING && SYNC_ADDRESS && typeof window !== 'undefined') {
  readView().then((v) => { show(v); soon(0); }).catch(() => show({ ready: true, error: 'failed' }));
  onPlansChanged(() => soon(AFTER_CHANGE_MS));
  window.addEventListener('online', () => soon(1000));
  // On the way out as well: a change of the last seconds
  document.addEventListener('visibilitychange', () => soon(0));
  setInterval(() => { if (document.visibilityState === 'visible') soon(0); }, EVERY_MS);
  channel?.addEventListener('message', ({ data }) => {
    if (data === 'plans') received([]);
    readView().then(show).catch(() => {});
  });
}
