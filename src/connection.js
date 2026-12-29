// Is there an internet connection? The browser only knows whether the device has a network, not whether that network
// reaches the internet. So a failed request is followed by a small check, and the state is one of:
//   'online', 'offline' (no network, such as flight mode) or 'noInternet' (a network without internet, or hardly any signal)
// The planner's worker has its own copy of this module; planner.js tells it the state (setConnection).

const CHECK_MS = 5000; // a check without an answer after this long has failed
const RECHECK_MS = 10000; // how often a lost connection is looked for again
const FRESH_MS = 3000; // a good check this recent is not repeated

const inPage = typeof window !== 'undefined';
let state = typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'online';
let lost = new AbortController(); // ends the requests under way when the connection goes
const listeners = new Set();

export class OfflineError extends Error {
  constructor() { super('No internet connection'); this.name = 'OfflineError'; }
}
if (state !== 'online') lost.abort(new OfflineError());

export const isOnline = () => state === 'online';
export const connectionState = () => state;
export function onConnection(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; }

export function setConnection(next) {
  if (next === state) return;
  const before = state;
  state = next;
  if (next === 'online') lost = new AbortController();
  else if (before === 'online') lost.abort(new OfflineError());
  listeners.forEach((listener) => listener());
}

// HEAD requests pass by the service worker, so a saved copy never counts as an answer
const answers = (url, mode) => fetch(url, { method: 'HEAD', cache: 'no-store', mode, signal: AbortSignal.timeout(CHECK_MS) });
const ownSite = () => answers(`${import.meta.env.BASE_URL}?connection`, 'same-origin');

// Whether the internet can be reached now: this app's own site, or else the map's
export async function reachable() {
  try { await ownSite(); return true; } catch { /* perhaps only for a moment, or only this site */ }
  try { await Promise.any([ownSite(), answers('https://tile.openstreetmap.org/0/0/0.png', 'no-cors')]); return true; } catch { return false; }
}

let checking = null;
let goodAt = 0;
// Finds out the state and resolves with whether there is internet
export function checkConnection() {
  if (state === 'online' && Date.now() - goodAt < FRESH_MS) return Promise.resolve(true);
  checking ??= reachable().then((ok) => {
    checking = null;
    if (ok) goodAt = Date.now();
    setConnection(ok ? 'online' : navigator.onLine === false ? 'offline' : 'noInternet');
    return ok;
  });
  return checking;
}

// fetch for everything that needs the internet: fails at once without a connection, also when it goes halfway
export async function netFetch(url, { signal, ...options } = {}) {
  lost.signal.throwIfAborted();
  try {
    return await fetch(url, { ...options, signal: signal ? AbortSignal.any([signal, lost.signal]) : lost.signal });
  } catch (e) {
    if (inPage && e.name !== 'AbortError' && e.name !== 'OfflineError') checkConnection();
    throw e;
  }
}

if (inPage) {
  window.addEventListener('offline', () => { goodAt = 0; setConnection('offline'); });
  window.addEventListener('online', () => { checkConnection(); });
  const lookAgain = () => { if (state !== 'online' && document.visibilityState === 'visible') checkConnection(); };
  document.addEventListener('visibilitychange', lookAgain);
  setInterval(lookAgain, RECHECK_MS);
  checkConnection();
}

// The start of every message about a missing connection
export const offlineText = (connection = state) => (connection === 'noInternet' ? 'There is no working internet connection.' : 'You are offline.');
