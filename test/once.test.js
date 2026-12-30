// A route never goes back the way it came when there is another way on (Ingo, Dec 30 2026).
import assert from 'node:assert/strict';
import test from 'node:test';
import { addElements, buildGraph, createStore, metres } from '../src/router.js';
import { describe, findDirect, findInOrder } from '../src/routeSearch.js';

const at = (x, y) => [32 + y / 111195, 35 + x / (111195 * Math.cos((32 * Math.PI) / 180))];
function network(ways) {
  const nodes = new Map();
  const elements = [];
  const node = ([x, y]) => {
    const key = `${x}/${y}`;
    if (!nodes.has(key)) { nodes.set(key, nodes.size + 1); const [lat, lon] = at(x, y); elements.push({ type: 'node', id: nodes.size, lat, lon }); }
    return nodes.get(key);
  };
  const store = createStore();
  const list = ways.map(([tags, ...points], i) => ({ type: 'way', id: 100 + i, tags, nodes: points.map(node) }));
  addElements(store, [...elements, ...list]);
  return buildGraph(store);
}
const pace = { movingSpeed: 4, packWeight: 5, bodyWeight: 75, packSlowdown: null, breakPerKm: 0, breakPer100m: 0, packBreakRate: 0 };
const base = { type: 'direct', limit: {}, startWithin: 0, maxKm: null, inOrder: true, roads: 500, kinds: [], footpaths: false, difficulty: 'any', pace };
const ctx = () => ({ heightAt: () => 100, pace, tick: async () => {}, onProgress: () => {} });
const search = async (g, req, find = findInOrder) => (await find(g, req, ctx())).routes.map((r) => describe(g, r, req));
const near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a} is not near ${b}`);
const passes = (r, x, y) => r.points.some((p) => metres(p.lat, p.lon, ...at(x, y)) < 5);
const path = { highway: 'path' };

// From the start (0, 0) a path to a waypoint at (4000, 0). The finish is at (1000, -1000), below a side path at x = 1000.
// Back over the same path are 4 km; the other way on, over (4000, -3000), is longer
const turn = [[path, [0, 0], [1000, 0], [4000, 0]], [path, [1000, 0], [1000, -1000]], [path, [4000, 0], [4000, -3000], [1000, -3000], [1000, -1000]]];
const wish = { ...base, start: at(0, 0), finish: at(1000, -1000), waypoints: [at(500, 0), at(4000, 0)] };

test('after the last waypoint the route goes on another way, not back, whatever the slider says', async () => {
  const g = network(turn);
  for (const wild of [0, 1, 2, 3]) {
    const routes = await search(g, { ...wish, wild });
    for (const r of routes) { assert.equal(Math.round(r.repeatM), 0); assert.deepEqual(r.backAt, []); }
    near(routes[0].km, 12, 0.05);
  }
});

test('the same for waypoints in any order', async () => {
  const g = network(turn);
  for (const r of await search(g, { ...wish, inOrder: false }, findDirect)) near(r.repeatM, 0, 1);
});

test('a waypoint at a dead end is reached and left the same way, and the route says so', async () => {
  const [r] = await search(network(turn.slice(0, 2)), wish);
  near(r.km, 8, 0.05);
  near(r.repeatM, 3000, 5);
  assert.deepEqual(r.backAt, [2]);
});

test('a track right beside the path is no other way', async () => {
  const beside = [path, [4000, 0], [3950, -20], [1050, -20], [1000, 0]];
  const [r] = await search(network([...turn, beside]), wish);
  assert.ok(passes(r, 4000, -3000));
});

test('an early part leaves the only way free that a later part needs', async () => {
  // To the waypoint (2000, 0) lead a short way (y = 0) and a longer one (y = 800). The way on starts at the short one:
  // taking it first would mean going back over it
  const g = network([[path, [0, 0], [1000, 0], [2000, 0]], [path, [0, 0], [0, 800], [2000, 800], [2000, 0]], [path, [1000, 0], [1000, -1500]]]);
  const [r] = await search(g, { ...base, start: at(0, 0), finish: at(1000, -1500), waypoints: [at(0, 400), at(2000, 0)] });
  near(r.repeatM, 0, 1);
  const [other] = await search(g, { ...base, start: at(0, 0), finish: at(1000, -1500), waypoints: [at(2000, 0)] }, findInOrder);
  near(other.repeatM, 0, 1);
  near(other.km, 6.1, 0.05);
});

test('a loop comes home another way', async () => {
  const [r] = await search(network(turn), { ...base, type: 'loop', finish: null, start: at(1000, 0), waypoints: [at(2000, 0), at(4000, 0)] });
  near(r.repeatM, 0, 1);
  near(r.km, 12, 0.05);
});

test('a short bridge that both ways need is walked twice rather than a very long way round', async () => {
  const g = network([[path, [0, 0], [1000, 0]], [path, [1000, 0], [1040, 0]], [path, [1040, 0], [2000, 500], [3000, 0]], [path, [1040, 0], [2000, -500], [3000, 0]], [path, [1000, 0], [1000, -1000]],
    [path, [3000, 0], [9000, 0], [9000, -9000], [1000, -9000], [1000, -1000]]]);
  const [r] = await search(g, { ...base, start: at(0, 0), finish: at(1000, -1000), waypoints: [at(500, 0), at(3000, 0)] });
  near(r.repeatM, 40, 2);
  assert.ok(r.km < 8);
});
