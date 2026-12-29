// Changing a route by hand: onto roads, whatever the settings say, and over lines drawn where the map has no path.
import assert from 'node:assert/strict';
import test from 'node:test';
import { addElements, buildGraph, createStore, fromTrack, metres, withDrawn } from '../src/router.js';
import { changeRoute, changeTrack, describe, drawOnRoute, findDirect } from '../src/routeSearch.js';
import { analyzePointGroups } from '../src/trail.js';
import { turnRoute } from '../src/trackEdit.js';

// Metres east and north of a point -> [lat, lon]
const at = (x, y) => [32 + y / 111195, 35 + x / (111195 * Math.cos((32 * Math.PI) / 180))];

// A trail from west to east (y = 0), a road south of it (y = -600), tracks between them at x = -1000 and 1000, a private
// track north of it (y = 300), a motorway (y = 900) and a military area (y = 1200 to 1600)
function map() {
  const nodes = new Map();
  const elements = [];
  const node = ([x, y]) => {
    const key = `${x}/${y}`;
    if (!nodes.has(key)) { nodes.set(key, nodes.size + 1); const [lat, lon] = at(x, y); elements.push({ type: 'node', id: nodes.size, lat, lon }); }
    return nodes.get(key);
  };
  const ways = [];
  const way = (tags, ...points) => ways.push({ type: 'way', id: ways.length + 100, tags, nodes: points.map(node) });
  way({ highway: 'path' }, [-3000, 0], [-2000, 0], [-1000, 0], [0, 0], [1000, 0], [2000, 0], [3000, 0]);
  way({ highway: 'secondary' }, [-3000, -600], [-1000, -600], [0, -600], [1000, -600], [3000, -600]);
  way({ highway: 'track' }, [-1000, 0], [-1000, -600]);
  way({ highway: 'track' }, [1000, 0], [1000, -600]);
  way({ highway: 'track', access: 'private' }, [-500, 0], [-500, 300], [500, 300], [500, 0]);
  const line = (...points) => points.map((p) => { const [lat, lon] = at(...p); return { lat, lon }; });
  elements.push(...ways, { type: 'way', id: 900, tags: { highway: 'motorway' }, nodes: [9001, 9002], geometry: line([-3000, 900], [3000, 900]) },
    { type: 'way', id: 901, tags: { landuse: 'military' }, nodes: [9003], geometry: line([-1000, 1200], [1000, 1200], [1000, 1600], [-1000, 1600], [-1000, 1200]) });
  const store = createStore();
  addElements(store, elements);
  return buildGraph(store);
}
const pace = { movingSpeed: 4, packWeight: 5, bodyWeight: 75, packSlowdown: null, breakPerKm: 0, breakPer100m: 0, packBreakRate: 0 };
const req = { type: 'direct', start: at(-3000, 0), finish: at(3000, 0), waypoints: [], limit: {}, startWithin: 0, maxKm: null, inOrder: false, roads: 'min', kinds: ['track', 'path', 'marked'], footpaths: true, difficulty: 'easy', pace };
const ctx = () => ({ heightAt: () => 100, pace, tick: async () => {}, onProgress: () => {} });
const near = (a, b, by = 15) => assert.ok(Math.abs(a - b) <= by, `${a} is not near ${b}`);
const passes = (points, [lat, lon], by = 5) => points.some((p) => metres(p.lat, p.lon, lat, lon) <= by);

const g = map();
const { routes: [first] } = await findDirect(g, req, ctx());
const found = describe(g, first, req);
const editOf = (r, more) => ({ track: r.track, vias: r.vias, drawn: r.drawn, at: null, index: null, ...more });
const change = (r, more, wish = req) => { const n = withDrawn(g, r.drawn); return describe(n, changeRoute(n, wish, editOf(r, more), ctx()), wish); };
const draw = (r, line, wish = req) => { const x = drawOnRoute(g, wish, editOf(r, { draw: line.map((p) => at(...p)), ends: 30 }), ctx()); return describe(x.g, x.r, wish); };

test('the search itself still keeps to the settings', () => {
  near(found.km, 6, 0.02);
  assert.equal(found.roadM, 0);
  assert.deepEqual(found.marks, { road: [], drawn: [] });
});

test('a point dropped on a road leads the route along it, with the road part marked', () => {
  const r = change(found, { at: 3000, to: at(0, -600) });
  near(r.km, 7.2, 0.02);
  near(r.roadM, 2000);
  assert.equal(r.marks.road.length, 1);
  near(r.marks.road[0][0], 2600);
  near(r.marks.road[0][1], 4600);
  // Letting go of the point brings the route of the settings back
  const back = change(r, { index: 0, to: null });
  near(back.km, 6, 0.02);
  assert.deepEqual(back.marks.road, []);
});

test('closed ways stay closed, and the error says why', () => {
  const why = (to) => { try { change(found, { at: 3000, to, exact: 15 }); } catch (e) { return `${e.code} ${e.why}`; } return 'open'; };
  assert.equal(why(at(0, 300)), 'closed private');
  assert.equal(why(at(0, 895)), 'closed motorway');
  assert.equal(why(at(0, 1400)), 'closed military');
  assert.equal(why(at(200, 4)), 'open');
  const line = (...points) => { try { draw(found, points); } catch (e) { return `${e.code} ${e.why ?? ''}`.trim(); } return 'open'; };
  assert.equal(line([0, 0], [0, 1000], [400, 0]), 'closed motorway');
  assert.equal(line([-600, 0], [-400, 303], [400, 303], [600, 0]), 'closed private');
  assert.equal(line([0, 100], [0, 200]), 'drawEnds');
});

test('a drawn line takes the place of the route between its ends', () => {
  const r = draw(found, [[-800, 10], [-400, -300], [400, -300], [800, -10]]);
  const [a, b] = r.marks.drawn[0];
  near(a, 2200); near(b - a, 1820, 30);
  near(r.km * 1000, 6000 - 1600 + (b - a));
  assert.ok(passes(r.points, at(-400, -300)) && !passes(r.points, at(0, 0), 100));
  assert.equal(r.roadM, 0);
  // Drawn the other way round it is the same
  near(draw(found, [[800, -10], [400, -300], [-400, -300], [-800, 10]]).km, r.km, 0.001);
  // It stays when the route is changed next to it, and moves along with it
  const more = change(r, { at: 5200, to: at(2000, -600) });
  assert.equal(more.marks.drawn.length, 1);
  near(more.marks.drawn[0][0], a, 1); near(more.marks.drawn[0][1], b, 1);
  const before = change(r, { at: 800, to: at(-2000, -600) });
  assert.equal(before.marks.drawn.length, 1);
  near(before.marks.drawn[0][1] - before.marks.drawn[0][0], b - a, 1);
  near(before.vias.find((v) => v.drawn).lo, before.marks.drawn[0][0], 1);
  // Its dot takes it away again; dragging it leads the route over a mapped way instead
  near(change(r, { index: 0, to: null }).km, 6, 0.02);
  const road = change(r, { at: 3000, to: at(0, -600) });
  assert.deepEqual(road.marks.drawn, []);
  near(road.km, 7.2, 0.02);
});

test('a drawn line can end on another path, and the route goes on from there', () => {
  const r = draw(found, [[0, 0], [0, -598]]);
  assert.equal(r.marks.drawn.length, 1);
  near(r.marks.drawn[0][1] - r.marks.drawn[0][0], 600, 5);
  near(r.km, 3 + 0.6 + 1 + 0.6 + 2, 0.02);
  near(r.marks.road[0][1] - r.marks.road[0][0], 1000);
});

test('two drawn lines after each other, and none from the middle of another', () => {
  const one = draw(found, [[-800, 0], [-400, -200], [0, 0]]);
  const two = draw(one, [[0, 0], [400, -200], [800, 0]]);
  assert.equal(two.vias.filter((v) => v.drawn).length, 2);
  assert.equal(Object.keys(two.drawn).length, 2);
  const less = change(two, { index: 0, to: null });
  assert.equal(less.vias.filter((v) => v.drawn).length, 1);
  assert.equal(Object.keys(less.drawn).length, 1);
  near(less.km * 1000, 6000 + (two.km * 1000 - 6000) / 2, 20);
  assert.throws(() => draw(one, [[-400, -200], [-400, -500], [900, 0]]), { code: 'drawOnDrawn' });
});

test('out and back: a line on the way out is walked on the way back too', () => {
  const wish = { ...req, type: 'back' };
  const out = describe(g, { ...first, ...changeRoute(g, wish, { track: found.track, vias: [], at: 3000, index: null, to: at(0, 0) }, ctx()) }, wish);
  const r = draw(out, [[-800, 0], [0, -300], [800, 0]], wish);
  assert.equal(r.marks.drawn.length, 2);
  near(r.marks.drawn[0][0] + r.marks.drawn[1][1], r.km * 1000, 2);
});

test('turned round, the marks and the drawn line come along', () => {
  const r = draw(found, [[-800, 0], [0, -300], [600, 0]]);
  const t = turnRoute(r, pace);
  near(t.marks.drawn[0][0], r.km * 1000 - r.marks.drawn[0][1], 1);
  const again = change(t, { at: 5500, to: at(-2500, -600) });
  assert.equal(again.marks.drawn.length, 1);
  assert.ok(fromTrack(withDrawn(g, again.drawn), again.track).length > 2);
});

test('the same for the trail of a loaded file', async () => {
  const points = Array.from({ length: 61 }, (_, i) => { const [lat, lon] = at(-3000 + i * 100, 0); return { lat, lon, elevation: 100 + (i % 7), time: null }; });
  const trail = { points: analyzePointGroups([points]).points, vias: [], marks: null };
  const run = (r, more) => changeTrack(g, req, { points: r.points, vias: r.vias, marks: r.marks, at: null, index: null, ...more }, ctx(), async (places) => places.map(() => 100));
  const road = await run(trail, { at: 3000, to: at(0, -600) });
  near(road.km, 7.2, 0.02);
  near(road.marks.road[0][0], 2600); near(road.marks.road[0][1], 4600);
  const drawn = await run(trail, { draw: [at(-800, 5), at(0, -300), at(800, 0)], ends: 30 });
  near(drawn.marks.drawn[0][0], 2200); near(drawn.km * 1000, 6000 - 1600 + 2 * Math.hypot(800, 300));
  near(drawn.vias[0].hi, drawn.marks.drawn[0][1], 1);
  const both = await run(drawn, { at: 800, to: at(-2000, -600) });
  assert.equal(both.marks.drawn.length, 1);
  near(both.marks.drawn[0][0], both.vias.find((v) => v.drawn).lo, 1);
  near((await run(drawn, { index: 0, to: null })).km, 6, 0.02);
  const joined = await run(trail, { draw: [at(0, 0), at(0, -598)], ends: 30 });
  near(joined.km, 7.2, 0.02);
  near(joined.marks.road[0][1] - joined.marks.road[0][0], 1000);
  await assert.rejects(run(trail, { at: 3000, to: at(0, 300) }), { code: 'closed', why: 'private' });
});
