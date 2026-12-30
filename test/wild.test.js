// "Wild route": the search goes around towns, main roads, industry and power lines, and says how quiet a route is.
import assert from 'node:assert/strict';
import test from 'node:test';
import { judge } from '../src/compare.js';
import { searchKey } from '../src/foundRoutes.js';
import { splitByCell } from '../src/offlineArea.js';
import { networkQuery } from '../src/routeData.js';
import { addElements, buildGraph, createStore, metres } from '../src/router.js';
import { describe, figures, findDirect, findInOrder, findLoops, goAround } from '../src/routeSearch.js';
import { supplyWarnings } from '../src/supply.js';
import { INDUSTRY, MAIN, POWER, TOWN, WILD } from '../src/wild.js';

const at = (x, y) => [32 + y / 111195, 35 + x / (111195 * Math.cos((32 * Math.PI) / 180))];
const geo = (...points) => points.map((p) => { const [lat, lon] = at(...p); return { lat, lon }; });
const box = (x0, y0, x1, y1) => geo([x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]);

// areas: more elements with a geometry; ways: [tags, ...points in metres]
function network(ways, areas) {
  const nodes = new Map();
  const elements = [];
  const node = ([x, y]) => {
    const key = `${x}/${y}`;
    if (!nodes.has(key)) { nodes.set(key, nodes.size + 1); const [lat, lon] = at(x, y); elements.push({ type: 'node', id: nodes.size, lat, lon }); }
    return nodes.get(key);
  };
  const list = ways.map(([tags, ...points], i) => ({ type: 'way', id: 100 + i, tags, nodes: points.map(node) }));
  const store = createStore();
  addElements(store, [...elements, ...list, ...areas.map(([tags, geometry], i) => ({ type: 'way', id: 900 + i, tags, geometry }))]);
  return buildGraph(store);
}
const pace = { movingSpeed: 4, packWeight: 5, bodyWeight: 75, packSlowdown: null, breakPerKm: 0, breakPer100m: 0, packBreakRate: 0 };
const base = { type: 'direct', start: at(-3000, 0), finish: at(3000, 0), waypoints: [], limit: {}, startWithin: 0, maxKm: null, inOrder: false, roads: 500, kinds: [], footpaths: false, difficulty: 'any', pace };
const ctx = () => ({ heightAt: () => 100, pace, tick: async () => {}, onProgress: () => {}, searchMs: 1500 });
const near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a} is not near ${b}`);
const path = { highway: 'path' };

// A straight path through a village (x -700 to 700), and a way around it at y = `around`
const village = (around, areas = [[{ landuse: 'residential' }, box(-700, -200, 700, 200)]]) => network([
  [path, [-3000, 0], [-1000, 0], [1000, 0], [3000, 0]], [path, [-1000, 0], [-1000, around], [1000, around], [1000, 0]],
], areas);
const search = async (g, req, find = findDirect) => { const found = await find(g, req, ctx()); return { ...found, routes: found.routes.map((r) => describe(g, r, req)) }; };

test('without the slider the route goes straight through, and tells how much of it is in the village', async () => {
  const { routes: [r], base: none } = await search(village(400), base);
  near(r.km, 6, 0.05);
  near(r.townM, 1400, 40);
  near(r.quiet, 1 - 1400 / 6000, 0.01);
  assert.equal(none, undefined);
});

test('"Avoid towns" goes around the village, and shows what that costs', async () => {
  const g = village(400);
  const { routes: [r], base: plain } = await search(g, { ...base, wild: 1 });
  near(r.km, 6.8, 0.05);
  assert.equal(r.townM, 0);
  assert.equal(r.quiet, 1);
  near(figures(g, plain, base).km, 6, 0.05);
  near(figures(g, plain, base).townM, 1400, 40);
});

test('"Accepted detour" decides how long the way around may be, whatever the step of the slider', async () => {
  const g = village(1200); // 2.4 km more: 40 %
  for (const wild of [1, 2, 3]) {
    near((await search(g, { ...base, wild, detour: 25 })).routes[0].km, 6, 0.05);
    near((await search(g, { ...base, wild, detour: 50 })).routes[0].km, 8.4, 0.05);
    near((await search(g, { ...base, wild })).routes[0].km, 8.4, 0.05); // +50 % when nothing is set
  }
  const far = village(5000); // 10 km more
  near((await search(far, { ...base, wild: 1, detour: 100 })).routes[0].km, 6, 0.05);
  near((await search(far, { ...base, wild: 1, detour: 'any' })).routes[0].km, 16, 0.05);
});

test('also a short bit of village is worth a detour, within the accepted one', async () => {
  const g = village(600, [[{ landuse: 'residential' }, box(-50, -200, 50, 200)]]); // 1.2 km around 100 m of village
  near((await search(g, { ...base, wild: 1 })).routes[0].km, 7.2, 0.05);
  near((await search(g, { ...base, wild: 1, detour: 10 })).routes[0].km, 6, 0.05);
});

// Three villages on the way: around the first +0.8 km, the second +2 km, the third +6 km
const three = () => network([
  [path, [-6000, 0], [-5000, 0], [-3000, 0], [-1000, 0], [1000, 0], [3000, 0], [5000, 0], [6000, 0]],
  [path, [-5000, 0], [-5000, 400], [-3000, 400], [-3000, 0]], [path, [-1000, 0], [-1000, 1000], [1000, 1000], [1000, 0]], [path, [3000, 0], [3000, 3000], [5000, 3000], [5000, 0]],
], [...[-4000, 0, 4000].map((x) => [{ landuse: 'residential' }, box(x - 500, -200, x + 500, 200)])]);

test('as many villages as the accepted detour allows are gone around, the cheap ones first', async () => {
  const req = { ...base, start: at(-6000, 0), finish: at(6000, 0), wild: 1 };
  const km = async (detour) => { const [r] = (await search(three(), { ...req, detour })).routes; return [r.km, r.townM]; };
  for (const [detour, km0, town0] of [[10, 12.8, 2000], [25, 14.8, 1000], [100, 20.8, 0]]) {
    const [a, b] = await km(detour);
    near(a, km0, 0.05);
    near(b, town0, 60);
  }
});

test('each village on a route has the price of its way around, and "Go around" takes it', async () => {
  const g = three();
  g.store.places.set('x', { lat: at(0, 0)[0], lon: at(0, 0)[1], name: 'Yanuh', reach: 1500 });
  const req = { ...base, start: at(-6000, 0), finish: at(6000, 0), waypoints: [at(-5500, 0), at(5500, 0)], inOrder: true };
  const { routes: [r] } = await search(g, req, findInOrder);
  assert.deepEqual(r.towns.map((x) => [x.name, Math.round(x.extraM / 100)]), [[null, 8], ['Yanuh', 20], [null, 60]]);
  const { lo, hi } = r.towns[1];
  const changed = describe(g, goAround(g, req, { track: r.track, vias: r.vias, around: { lo, hi } }, ctx()), req);
  near(changed.km, 14, 0.05);
  assert.equal(changed.towns.length, 2);
  assert.equal(changed.vias.length, 2);
  near(changed.vias[1].m, 13500, 5);
  near(changed.repeatM, 0, 1);
  // Out and back: there and back again
  const back = await search(g, { ...req, type: 'back', inOrder: false, waypoints: [] });
  near(back.routes[0].towns[0].extraM, 1600, 20);
});

test('no way around a village that has only one way in and out, or that holds a waypoint', async () => {
  const g = network([[path, [-3000, 0], [0, 0], [3000, 0]]], [[{ landuse: 'residential' }, box(-700, -200, 700, 200)]]);
  const { routes: [r] } = await search(g, base);
  assert.equal(r.towns[0].extraM, null);
  const { routes: [own] } = await search(village(400), { ...base, waypoints: [at(-500, 0)] });
  assert.equal(own.towns[0].own, true);
  assert.equal(own.towns[0].extraM, null);
});

test('main roads, quarries and power lines count from their own step on', async () => {
  const quarry = village(400, [[{ landuse: 'quarry' }, box(-700, -200, 700, 200)]]);
  near((await search(quarry, { ...base, wild: 1 })).routes[0].km, 6, 0.05);
  const around = (await search(quarry, { ...base, wild: 2 })).routes[0];
  near(around.km, 6.8, 0.05);
  const power = village(400, [[{ power: 'line' }, geo([-900, 0], [900, 0])]]);
  near((await search(power, { ...base, wild: 2 })).routes[0].km, 6, 0.05);
  near((await search(power, { ...base, wild: 3 })).routes[0].km, 6.8, 0.05);
});

test('waypoints in their order: the slider leads around the village, and without it the shortest way stays', async () => {
  const g = village(400);
  const req = { ...base, waypoints: [at(-2000, 0), at(2000, 0)], inOrder: true };
  near((await search(g, req, findInOrder)).routes[0].km, 6, 0.05);
  const { routes: [r], base: plain } = await search(g, { ...req, wild: 1 }, findInOrder);
  near(r.km, 6.8, 0.05);
  near(plain.km, 6, 0.05);
});

test('a waypoint in the village is still passed, and its town is told apart from the others', async () => {
  const g = network([
    [path, [-3000, 0], [-1000, 0], [0, 0], [1000, 0], [3000, 0]], [path, [-1000, 0], [-1000, 400], [0, 400], [1000, 400], [1000, 0]], [path, [0, 0], [0, 400]],
  ], [[{ place: 'village' }, box(-700, -200, 700, 200)]]);
  const { routes: [r] } = await search(g, { ...base, waypoints: [at(0, 0)], wild: 3 });
  assert.ok(r.points.some((p) => metres(p.lat, p.lon, ...at(0, 0)) < 5));
  assert.ok(r.townM > 150 && r.townM < 1000, `${r.townM}`); // straight through are 1400 m
  near(r.ownTownM, r.townM, 1);
});

test('loops keep out of the village as well', async () => {
  const ways = [];
  for (let i = -3; i <= 3; i++) {
    ways.push([path, ...Array.from({ length: 7 }, (_, k) => [i * 700, (k - 3) * 700])], [path, ...Array.from({ length: 7 }, (_, k) => [(k - 3) * 700, i * 700])]);
  }
  const g = network(ways, [[{ landuse: 'residential' }, box(-1500, -500, 1500, 1500)]]);
  const req = { ...base, type: 'loop', finish: null, start: at(0, -1400), limit: { km: 9 }, maxKm: 9 };
  const { routes } = await search(g, { ...req, wild: 1 }, findLoops);
  assert.ok(routes[0].townM < 50, `${routes[0].townM}`);
  assert.ok(routes[0].km <= 9);
  // Around a waypoint, without a length
  const { routes: [r], base: plain } = await search(g, { ...req, limit: {}, maxKm: null, waypoints: [at(0, 2100)], wild: 1 }, findLoops);
  assert.ok(r.km <= plain.km * 1.5 + 0.01);
  assert.ok(r.townM <= figures(g, plain, req).townM);
});

test('what is loud where', () => {
  const g = network([[path, [0, 0], [10, 0]], [{ highway: 'secondary' }, [0, 2000], [1000, 2000]], [{ highway: 'secondary', tunnel: 'yes' }, [0, 3000], [1000, 3000]], [{ highway: 'residential' }, [0, 4000], [1000, 4000]]], [
    [{ landuse: 'residential' }, box(1000, 0, 2000, 1000)], [{ landuse: 'industrial' }, box(3000, 0, 4000, 1000)], [{ power: 'line' }, geo([5000, 0], [5000, 1000])],
    [{ place: 'town', boundary: 'administrative' }, box(7000, 0, 8000, 1000)],
  ]);
  const loud = (x, y) => g.loudAt(...at(x, y));
  assert.equal(loud(1500, 500), TOWN);
  assert.equal(loud(950, 500), 0);
  assert.equal(loud(3500, 500), INDUSTRY);
  assert.equal(loud(2930, 500), INDUSTRY);
  assert.equal(loud(2850, 500), 0);
  assert.equal(loud(5070, 500), POWER);
  assert.equal(loud(500, 2070), MAIN);
  assert.equal(loud(500, 3000), 0);
  assert.equal(loud(500, 4000), TOWN);
  assert.equal(loud(7500, 500), 0);
});

test('a hole in a built-up area is quiet, also when its outline comes in parts', () => {
  const store = createStore();
  const [a, b, c, d] = geo([0, 0], [2000, 0], [2000, 2000], [0, 2000]);
  addElements(store, [{ type: 'relation', id: 1, tags: { type: 'multipolygon', landuse: 'residential' }, members: [
    { type: 'way', role: 'outer', geometry: [a, b, c] }, { type: 'way', role: 'outer', geometry: [c, d, a] }, { type: 'way', role: 'inner', geometry: box(800, 800, 1200, 1200) }] }]);
  const g = buildGraph(store);
  assert.equal(g.loudAt(...at(400, 1000)), TOWN);
  assert.equal(g.loudAt(...at(1000, 1000)), 0);
});

test('stored maps keep the loud places, and the map request asks for them', () => {
  const el = { type: 'way', id: 5, nodes: [1, 2], tags: { power: 'line' }, geometry: [{ lat: 32.01, lon: 35.01 }, { lat: 32.06, lon: 35.01 }] };
  const cells = splitByCell([el], ['640/700', '641/700'], 0.05);
  assert.deepEqual([...cells.values()].map((x) => x.length), [1, 1]);
  assert.match(networkQuery([32, 35, 32.1, 35.1], 'full'), /"landuse"~"\^\(residential/);
});

test('plans from before the slider count as "Off"', () => {
  assert.equal(searchKey(base), searchKey({ ...base, wild: 0 }));
  assert.notEqual(searchKey(base), searchKey({ ...base, wild: 1 }));
  assert.equal(WILD.length, 4);
});

test('days without a shop or water are told, joined when they follow each other', () => {
  assert.deepEqual(supplyWarnings({ noFood: [], noWater: [], days: 3 }), []);
  assert.deepEqual(supplyWarnings({ noFood: [1], noWater: [], days: 1 }), []); // one day needs no shop
  assert.equal(supplyWarnings({ noFood: [1], noWater: [1], days: 1 }).length, 1);
  const [a, b, c] = supplyWarnings({ noFood: [2, 3, 5], noWater: [4], days: 5 });
  assert.match(a, /^Days 2 and 3: no shop.*these 2 days\.$/);
  assert.match(b, /^Day 5: no shop.*the day\.$/);
  assert.match(c, /^Day 4: no water point/);
});

test('a map stored before the slider is loaded again for a search, but not for a change by hand', async () => {
  const { loadCells } = await import('../src/routeData.js');
  const cells = new Map([['640/700', 'full']]);
  const asked = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => { asked.push(url); return new Response(JSON.stringify({ elements: [] })); };
  try {
    const run = (surveyed, survey) => loadCells(cells, new Map(cells), () => {}, new AbortController().signal, () => {}, surveyed, survey);
    await run(new Set(), false);
    assert.equal(asked.length, 0);
    await run(new Set(['640/700']), true);
    assert.equal(asked.length, 0);
    const surveyed = new Set();
    await run(surveyed, true);
    assert.equal(asked.length, 1);
    assert.ok(surveyed.has('640/700'));
  } finally { globalThis.fetch = realFetch; }
});

test('Compare: fewer towns and a shorter detour count only when chosen; missing figures are no advantage', () => {
  const s = (townKm, extraKm, repeatKm) => ({ days: 1, minutes: 300, ascent: 100, steepKm: 0, dark: 0, peak: null, weather: null, waterPoints: null, resupply: null, roadKm: 0, quiet: 0.8, townKm, extraKm, repeatKm });
  const [a, b] = [s(0, 4, 0), s(1.2, 0, 2)];
  const all = judge(a, b);
  assert.equal(all.total, 1); // walked twice
  assert.match(all.a[0], /^Nothing walked twice instead of 2.0 km/);
  assert.match(judge(a, b, ['towns']).a[0], /^Nothing through towns instead of 1.2 km/);
  assert.match(judge(a, b, ['extra']).b[0], /^No detour for “Wild route” instead of 4.0 km/);
  assert.deepEqual(judge(a, { ...b, townKm: null }, ['towns']).unknown, ['Fewer towns']);
});
