// Plans that were made in the test version of the one-screen layout (December 2026). It kept its plans in databases of its
// own, in the same browser. They are only read here, and offered once in Plans (TrailAnalyzer.jsx).
import { listBin } from './savedPlans.js';

const ANSWERED = 'testPlansAnswered';

// The plans in one database, or none. A database that is not there is not made
function read(name) {
  return new Promise((resolve) => {
    const req = indexedDB.open(name);
    req.onupgradeneeded = () => req.transaction.abort();
    req.onerror = (e) => { e.preventDefault(); resolve([]); };
    req.onsuccess = () => {
      const db = req.result;
      const done = (plans) => { db.close(); resolve(plans); };
      if (!db.objectStoreNames.contains('plans')) { done([]); return; }
      const all = db.transaction('plans', 'readonly').objectStore('plans').getAll();
      all.onsuccess = () => done(all.result);
      all.onerror = () => done([]);
    };
  });
}

// Those that are not among `plans` and were not deleted here either
export async function testPlansMissing(plans) {
  try {
    if (localStorage.getItem(ANSWERED)) return [];
    const saved = (await read('one-screen gpx-hike-planner-saved')).map((p) => ({ ...p, saved: true }));
    const recent = await read('one-screen gpx-hike-planner');
    if (!saved.length && !recent.length) return [];
    const known = new Set([...plans.map((p) => p.id), ...(await listBin()).map((x) => x.plan.id)]);
    return [...saved, ...recent].filter((p) => !known.has(p.id) && known.add(p.id));
  } catch {
    return [];
  }
}
export function answerTestPlans() {
  try { localStorage.setItem(ANSWERED, '1'); } catch { /* no storage */ }
}
