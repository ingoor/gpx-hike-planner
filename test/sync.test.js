// node --test: several devices that change, delete and sync plans in any order, with a storage in memory
import test from 'node:test';
import assert from 'node:assert/strict';
import { syncOnce, SyncError } from '../src/sync.js';
import { newCode, openCode, planHash, readCode, showCode } from '../src/syncCode.js';

const copy = (x) => structuredClone(x);
let clock = Date.UTC(2026, 11, 29);
const now = () => { clock += 1000; return clock; };

class Storage {
  rev = 0; items = new Map(); offline = () => false;
  async connect(code) {
    const pairing = await openCode(code);
    const net = () => { if (this.offline()) throw new SyncError('unreachable'); };
    return {
      itemId: pairing.itemId,
      changes: async (since) => { net(); return { rev: this.rev, items: [...this.items].filter(([, x]) => x.rev > since).map(([id, x]) => ({ id, rev: x.rev })) }; },
      read: async (id) => { net(); const x = this.items.get(id); return { rev: x.rev, payload: await pairing.open(x.data, id) }; },
      write: async (id, base, payload) => {
        net();
        const data = await pairing.seal(payload, id);
        await this.between?.();
        if ((this.items.get(id)?.rev ?? 0) !== base) return null;
        this.items.set(id, { rev: this.rev += 1, data });
        if (this.offline()) throw new SyncError('unreachable'); // stored, but the answer got lost
        return this.rev;
      },
    };
  }
}

class Device {
  saved = new Map(); recent = new Map(); marksBy = new Map(); open = new Set();
  constructor(storage, code) {
    this.storage = storage;
    this.state = { code, rev: 0, items: {} };
    this.store = {
      loadState: async () => copy(this.state), saveState: async (s) => { this.state = copy(s); },
      plans: async () => ({ saved: [...this.saved.values()], recent: [...this.recent.values()] }),
      marks: async () => [...this.marksBy.values()],
      unmark: async (m) => { if (this.marksBy.get(m.id)?.at === m.at) this.marksBy.delete(m.id); },
      apply: async (id, seen, { put, gone, copies = [] }) => {
        this.meanwhile?.();
        const mine = this.saved.get(id) ?? this.recent.get(id);
        if ((mine?.savedAt ?? null) !== seen) return false;
        for (const c of copies) (c.saved ? this.saved : this.recent).set(c.id, c);
        if (put) { this.saved.set(id, put); this.recent.delete(id); }
        if (gone) { this.saved.delete(id); if (gone === 'unsaved') this.recent.set(id, mine); }
        return true;
      },
    };
  }
  sync() { return syncOnce({ store: this.store, connect: (c) => this.storage.connect(c), held: async () => this.open }); }
  edit(name, value) {
    const fileName = `${name}.gpx`;
    const file = new File([`trail ${name}`], fileName);
    const id = `${fileName}|${file.size}`;
    this.saved.set(id, { id, fileName, trailName: name, savedAt: now(), distanceKm: 1, days: 1, settings: { trailName: name, value, wpMaxM: Math.random() }, dayEnds: [], file, saved: true });
    this.recent.delete(id);
  }
  look(name) { const p = this.saved.get(this.id(name)); if (p) this.saved.set(p.id, { ...p, savedAt: now() }); }
  id(name) { return `${name}.gpx|${`trail ${name}`.length}`; }
  drop(id, how) {
    const plan = this.saved.get(id);
    this.marksBy.set(id, { id, how, at: now() });
    this.saved.delete(id);
    if (how === 'unsaved') this.recent.set(id, plan);
  }
  values() { return [...this.saved.values()].map((p) => p.settings.value).sort(); }
}
const pair = async (n = 2) => { const s = new Storage(); const code = await newCode(); return [s, ...Array.from({ length: n }, () => new Device(s, code))]; };

test('the code survives typing, and a mistake is noticed', async () => {
  const code = await newCode();
  assert.equal(await readCode(showCode(code).toLowerCase()), code);
  assert.equal(await readCode(`https://x.y/z/#pair=${code}`), code);
  assert.equal(await readCode(code.replace(/0/g, 'o').replace(/1/g, 'l')), code);
  assert.equal(await readCode((code[0] === 'A' ? 'B' : 'A') + code.slice(1)), null);
  assert.equal(await readCode(''), null);
});

test('a plan arrives as it was, and only with the right code and name', async () => {
  const a = await openCode(await newCode());
  const b = await openCode(await newCode());
  const bytes = new Uint8Array([0, 255, 3, 4]);
  const plan = { id: 'x', fileName: 'x.fit', trailName: 'ה', savedAt: 5, settings: { a: [1, undefined], b: NaN }, heights: new Float32Array([1, 2]), planner: new Map([[1, new Date(3)]]), file: new File([bytes], 'x.fit') };
  const sealed = await a.seal({ v: 1, at: 1, plan }, 'item');
  const back = (await a.open(sealed, 'item')).plan;
  assert.deepEqual(new Uint8Array(await back.file.arrayBuffer()), bytes);
  assert.deepEqual([back.trailName, back.heights, back.planner], [plan.trailName, plan.heights, plan.planner]);
  assert.equal(await planHash(back), await planHash(plan));
  await assert.rejects(a.open(sealed, 'other'));
  await assert.rejects(b.open(sealed, 'item'));
  assert.notEqual(a.id, b.id);
});

test('looking at an old copy does not undo a change', async () => {
  const [, a, b] = await pair();
  a.edit('x', 1); await a.sync(); await b.sync();
  a.edit('x', 2); b.look('x');
  await a.sync(); await b.sync(); await a.sync();
  assert.deepEqual([a.values(), b.values()], [[2], [2]]);
});

test('changed on both: the later one wins and the other is kept', async () => {
  for (const order of [['a', 'b'], ['b', 'a']]) {
    const [, a, b] = await pair();
    a.edit('x', 1); await a.sync(); await b.sync();
    a.edit('x', 2); b.edit('x', 3);
    const d = { a, b };
    await d[order[0]].sync(); await d[order[1]].sync(); await d[order[0]].sync();
    for (const x of [a, b]) {
      assert.deepEqual(x.values(), [2, 3]);
      assert.equal(x.saved.get(x.id('x')).settings.value, 3);
    }
  }
});

test('deletions: passed on, but a change made elsewhere is stronger', async () => {
  const [, a, b] = await pair();
  a.edit('x', 1); a.edit('y', 1); a.edit('z', 1); await a.sync(); await b.sync();
  a.drop(a.id('x'), 'deleted'); a.drop(a.id('y'), 'unsaved'); a.drop(a.id('z'), 'deleted'); b.edit('z', 5);
  await a.sync();
  const { removed } = await b.sync();
  await a.sync();
  assert.deepEqual([a.values(), b.values(), removed.length], [[5], [5], 1]);
  assert.deepEqual([...b.recent.keys()], [b.id('y')]);
});

test('a plan that vanished is fetched again, not deleted elsewhere', async () => {
  const [, a, b] = await pair();
  a.edit('x', 1); await a.sync(); await b.sync();
  b.saved.clear(); await b.sync(); await a.sync();
  assert.deepEqual([a.values(), b.values()], [[1], [1]]);
});

test('a new version leaves the online data of this device', async () => {
  const [, a, b] = await pair();
  a.edit('x', 1); await a.sync(); await b.sync();
  const id = b.id('x');
  b.saved.set(id, { ...b.saved.get(id), water: { fetchedAt: 5, points: [1] }, net: { savedAt: 1, weather: { b: 1 }, countries: {} } });
  a.edit('x', 2);
  a.saved.set(id, { ...a.saved.get(id), water: null, net: { savedAt: 2, weather: { a: 1 }, countries: {} } });
  await a.sync(); await b.sync();
  const { settings, water, net } = b.saved.get(id);
  assert.deepEqual([settings.value, water.fetchedAt, net.weather], [2, 5, { a: 1, b: 1 }]);
});

test('an open plan is not replaced', async () => {
  const [, a, b] = await pair();
  a.edit('x', 1); await a.sync(); await b.sync();
  b.open.add(b.id('x')); a.edit('x', 2); await a.sync();
  assert.deepEqual((await b.sync()).waiting, [b.id('x')]);
  assert.deepEqual(b.values(), [1]);
  b.edit('x', 3); await b.sync(); // not sent over the newer one
  b.open.clear(); await b.sync(); await a.sync();
  assert.deepEqual([a.values(), b.values()], [[2, 3], [2, 3]]);
});

test('any order of changes, on three devices with a bad connection: all end up the same and nothing is lost', async () => {
  let seed = 1;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  for (let run = 0; run < 120; run += 1) {
    const [storage, ...devices] = await pair(3);
    storage.offline = () => rnd() < 0.15;
    let n = 0;
    const replaced = new Set(); // versions the person changed or deleted knowingly
    const all = new Set();
    const change = (d) => {
      const what = rnd();
      const ids = [...d.saved.keys()];
      if (what < 0.55 || !ids.length) {
        const name = pick(['p', 'q']);
        const old = d.saved.get(d.id(name)) ?? d.recent.get(d.id(name));
        if (old) replaced.add(old.settings.value);
        n += 1; all.add(n); d.edit(name, n);
      } else if (what < 0.75) {
        const id = pick(ids);
        replaced.add(d.saved.get(id).settings.value);
        d.drop(id, pick(['deleted', 'unsaved']));
      } else d.look(pick(['p', 'q']));
    };
    for (const d of devices) d.meanwhile = () => { if (rnd() < 0.1) change(d); };
    // Another device can sync in the middle of a sync
    let inside = false;
    storage.between = async () => {
      if (inside || rnd() > 0.2) return;
      inside = true;
      await pick(devices.filter((d) => d !== syncing)).sync().catch(() => {});
      inside = false;
    };
    let syncing = null;
    for (let i = 0; i < 25; i += 1) {
      const d = pick(devices);
      syncing = null;
      if (rnd() < 0.55) change(d);
      else syncing = d;
      if (syncing === d) await d.sync().catch((e) => { if (e.kind !== 'unreachable') throw e; });
    }
    storage.offline = () => false;
    storage.between = null;
    for (const d of devices) d.meanwhile = null;
    for (let i = 0; i < 3; i += 1) for (const d of devices) await d.sync();
    const [first, ...rest] = devices.map((d) => [...d.saved.values()].map((p) => [p.id, p.settings.value]).sort());
    for (const r of rest) assert.deepEqual(r, first, `run ${run}: not the same`);
    const kept = new Set(first.map(([, v]) => v));
    for (const v of all) if (!replaced.has(v)) assert.ok(kept.has(v), `run ${run}: version ${v} is lost`);
    const before = storage.rev;
    for (const d of devices) await d.sync();
    assert.equal(storage.rev, before, 'nothing left to send');
  }
});
