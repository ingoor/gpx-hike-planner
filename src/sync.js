// "Sync between devices": keeps the Saved plans of paired devices the same. Only the Saved list is synced.
//
// For every plan this device notes which version it last had in common with the online storage (`hash`, at revision
// `rev`). So it can tell a change made here from one made elsewhere, also after days without internet:
// - changed on one device: the others get the new version;
// - changed on two devices: the later change wins, and the other version is kept as a plan of its own;
// - deleted on one device: deleted on the others, unless it was changed there since;
// - missing here without a deletion noted (markGone): brought back. A plan is never deleted because it cannot be found.
//
// `store` is this device's side (syncStore.js) and `connect(code)` the storage's (syncClient.js), so that tests can
// use others.
import { planHash } from './syncCode.js';

const VERSION = 1;
const GONE = 'gone'; // the `hash` of a plan that was deleted
const MAX_ROUNDS = 6;

export class SyncError extends Error {
  // kind: 'unreachable' | 'busy' | 'unknown' (no such pairing) | 'ended' | 'refused' | 'full' | 'tooLarge' | 'newer' (made by a newer app)
  constructor(kind) { super(`Sync: ${kind}`); this.name = 'SyncError'; this.kind = kind; }
}

const stamp = (at) => {
  const d = new Date(at);
  const two = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())} ${two(d.getUTCHours())}.${two(d.getUTCMinutes())}.${two(d.getUTCSeconds())}`;
};
// The version that lost, as a plan of its own. The name depends on the version only, so two devices make the same copy.
export function otherVersion(plan, at) {
  const fileName = plan.fileName.replace(/( \(version [^)]*\))?(\.[^.]*)?$/, (_, old, ext = '') => ` (version ${stamp(at)})${ext}`);
  const trailName = `${(plan.trailName || plan.fileName).replace(/ \(other version\)$/, '')} (other version)`;
  const file = new File([plan.file], fileName);
  return { ...plan, id: `${fileName}|${file.size}`, fileName, trailName, settings: { ...plan.settings, trailName }, file };
}

// The new version of a plan with the online data this device has for the same trail, such as weather loaded with "Make
// available offline": the other device may have less of it
function keepData(plan, mine) {
  if (!mine) return plan;
  const newer = (a, b) => ((b?.fetchedAt ?? 0) > (a?.fetchedAt ?? 0) ? b : a ?? null);
  const [old, last] = [plan.net, mine.net].sort((a, b) => (a?.savedAt ?? 0) - (b?.savedAt ?? 0));
  return {
    ...plan,
    water: newer(plan.water, mine.water),
    resupply: newer(plan.resupply, mine.resupply),
    net: old && last ? { ...last, weather: { ...old.weather, ...last.weather }, countries: { ...old.countries, ...last.countries } } : last ?? old ?? null,
    heights: plan.heights ?? mine.heights ?? null,
    ways: plan.ways ?? mine.ways ?? null,
  };
}

// Brings this device and the storage together. held: ids of plans that are open and so may not be replaced now.
// Returns null when it is not paired, else { removed (plans deleted here), waiting (ids of open plans with a
// newer version online), tooLarge (names of plans), full (the online storage took no more) }
export async function syncOnce({ store, connect, held = async () => new Set() }) {
  const state = await store.loadState();
  if (!state) return null;
  const online = await connect(state.code);
  const out = { removed: [], waiting: [], tooLarge: [], full: false };
  const { items } = state;
  const save = () => store.saveState(state);

  // What was changed here since the last time
  const look = async () => {
    const { saved, recent } = await store.plans();
    const marks = await store.marks();
    const here = new Map();
    for (const plan of saved) {
      const key = await online.itemId(plan.id);
      const item = items[key] ??= { rev: 0, onlineRev: 0 };
      item.id = plan.id;
      if (item.seen !== plan.savedAt) {
        const hash = await planHash(plan);
        if (hash !== item.mine) { item.mine = hash; item.at = plan.savedAt; }
        item.seen = plan.savedAt;
      }
      here.set(key, { plan, saved: true });
    }
    for (const plan of recent) here.set(await online.itemId(plan.id), { plan, saved: false });
    const gone = new Map();
    for (const mark of marks) {
      const key = await online.itemId(mark.id);
      const item = items[key];
      const isBack = here.get(key)?.saved;
      if (!isBack && item?.onlineRev && item.hash !== GONE) { gone.set(key, mark); continue; }
      // Saved again, or never sent: nothing to tell the others
      await store.unmark(mark);
      if (!isBack && !item?.onlineRev) delete items[key];
    }
    for (const [key, item] of Object.entries(items)) {
      // Saved once, but neither here nor deleted by the person: fetch it again
      if (!here.get(key)?.saved && !gone.has(key) && item.hash && item.hash !== GONE) { item.rev = 0; delete item.hash; delete item.mine; delete item.seen; }
    }
    return { here, gone };
  };

  const list = async () => {
    const { rev, items: news } = await online.changes(state.rev);
    for (const { id, rev: r } of news) (items[id] ??= { rev: 0, onlineRev: 0 }).onlineRev = r;
    state.rev = rev;
    await save();
  };

  // Takes over what changed online. Returns whether it waits, because the plan is open. When the plan changed here
  // meanwhile nothing is done, and the next round looks again.
  const pull = async (key, item, local, mark, open) => {
    if (open) { out.waiting.push(open); return true; }
    const { rev, payload } = await online.read(key);
    if (payload.v > VERSION) throw new SyncError('newer');
    item.id ??= payload.plan?.id ?? payload.id;
    const seen = local?.plan.savedAt ?? null;
    const mine = local?.saved && item.mine !== item.hash; // changed here since the last time
    const done = async (hash) => {
      Object.assign(item, { rev, hash });
      item.onlineRev = Math.max(item.onlineRev, rev);
      await save();
      return false;
    };
    const apply = (change) => store.apply(item.id, seen, change);

    if (payload.gone) {
      if (local?.saved && !mine) {
        if (!await apply({ gone: payload.gone })) return false;
        if (payload.gone === 'deleted') out.removed.push(local.plan);
        delete item.mine;
        delete item.seen;
      }
      if (mark) await store.unmark(mark);
      return done(GONE);
    }

    const plan = { ...payload.plan, saved: true };
    const hash = await planHash(plan);
    if (local?.saved && item.mine === hash) return done(hash); // the same change on both, or the same plan before pairing
    if (mark && hash === item.hash) return done(hash); // deleted here, not changed elsewhere: the deletion is sent next
    const copies = [];
    if (local?.saved && mine) {
      const wins = payload.at !== item.at ? payload.at > item.at : hash > item.mine;
      if (!wins) {
        if (!await apply({ copies: [{ ...otherVersion(plan, payload.at), saved: true }] })) return false;
        return done(hash); // this version is sent next
      }
      copies.push({ ...otherVersion(local.plan, item.at), saved: true });
    } else if (local && !local.saved) {
      const own = await planHash(local.plan);
      if (own !== hash && own !== item.hash) copies.push({ ...otherVersion(local.plan, local.plan.savedAt), saved: false });
    }
    if (!await apply({ put: keepData(plan, local?.plan), copies })) return false;
    if (mark) await store.unmark(mark);
    Object.assign(item, { mine: hash, at: payload.at, seen: plan.savedAt });
    return done(hash);
  };

  // Returns false when it was changed online meanwhile
  const push = async (key, item, payload, hash) => {
    const rev = await online.write(key, item.rev, payload);
    if (rev === null) return false;
    Object.assign(item, { rev, onlineRev: rev, hash });
    await save();
    return true;
  };

  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    out.waiting = [];
    out.tooLarge = [];
    await list();
    const { here, gone } = await look();
    const open = new Map(await Promise.all([...await held()].map(async (id) => [await online.itemId(id), id])));
    let again = false;
    for (const [key, item] of Object.entries(items)) {
      const local = here.get(key);
      const mark = gone.get(key);
      if (item.onlineRev !== item.rev) {
        if (!await pull(key, item, local, mark, open.get(key))) again = true;
        continue;
      }
      if (mark) {
        if (await push(key, item, { v: VERSION, at: mark.at, gone: mark.how, id: mark.id }, GONE)) {
          await store.unmark(mark);
          delete item.mine;
          delete item.seen;
        } else again = true;
      } else if (local?.saved && item.mine !== item.hash) {
        if (item.tooLarge === item.mine) { out.tooLarge.push(local.plan.trailName || local.plan.fileName); continue; }
        const result = await push(key, item, { v: VERSION, at: item.at, plan: local.plan }, item.mine).catch((e) => {
          if (e.kind === 'tooLarge') item.tooLarge = item.mine;
          else if (e.kind === 'full') out.full = true;
          else throw e;
          return true;
        });
        if (!result) again = true;
      }
    }
    await save();
    if (!again) break;
  }
  state.syncedAt = Date.now();
  await save();
  return out;
}
