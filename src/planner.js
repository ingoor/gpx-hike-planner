// The planner screen's side of the background worker (#107), and its remembered choices.

const KEY = 'planner';

let worker = null;
let lastId = 0;
let waiting = null; // { id, onProgress, resolve, reject }

function stopWaiting(message) {
  const w = waiting;
  waiting = null;
  w?.reject(message);
}

function start() {
  worker = new Worker(new URL('./planner.worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (!waiting || data.id !== waiting.id) return;
    if (data.type === 'progress') { waiting.onProgress(data); return; }
    if (data.type === 'result') { const w = waiting; waiting = null; w.resolve(data); return; }
    stopWaiting({ code: data.code, n: data.n, detail: data.detail, done: data.done, parts: data.parts });
  };
  // The worker itself broke down, most likely out of memory: the next search starts with a new one
  worker.onerror = (e) => { worker.terminate(); worker = null; stopWaiting({ code: 'crash', detail: e.message }); };
}

// Resolves with { routes, moved }, or with { route } for a change by hand (edit); rejects with { code, detail, done, parts }. One search at a time: a new one ends the old one.
// seen: tracks of routes that are not wanted again.
export function planRoutes(req, onProgress, { edit = null, seen = [] } = {}) {
  if (!worker) start();
  stopWaiting({ code: 'cancelled' });
  lastId += 1;
  const id = lastId;
  return new Promise((resolve, reject) => {
    waiting = { id, onProgress, resolve, reject };
    worker.postMessage({ type: 'plan', id, req, edit, seen });
  });
}

export function cancelPlan() {
  worker?.postMessage({ type: 'cancel' });
  stopWaiting({ code: 'cancelled' });
}

// Places by name, from OpenStreetMap's Nominatim: [{ name, detail, lat, lon }]. Only asked when the person presses Search.
export async function findPlaces(text, signal) {
  const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=en&q=${encodeURIComponent(text)}`, { signal });
  if (!res.ok) throw new Error(`status ${res.status}`);
  return (await res.json()).map((p) => {
    const [first, ...rest] = String(p.display_name).split(', ');
    return { id: p.place_id, name: p.name || first, detail: rest.join(', '), lat: Number(p.lat), lon: Number(p.lon) };
  });
}

export function loadPlannerForm() {
  try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; }
}
export function savePlannerForm(form) {
  try { localStorage.setItem(KEY, JSON.stringify(form)); } catch { /* storage full or blocked */ }
}
