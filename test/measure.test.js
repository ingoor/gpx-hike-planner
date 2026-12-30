import test from 'node:test';
import assert from 'node:assert/strict';
import { climbBetween, lengthText, measure, placeLabels, spotsNear, steepness } from '../src/measure.js';
import { analyzePointGroups } from '../src/trail.js';

const trail = (...groups) => analyzePointGroups(groups.map((g) => g.map(([lat, lon, elevation]) => ({ lat, lon, elevation })))).points;
const at = (lat, lon, m = 100) => ({ lat, lon, m });
const near = (got, want, by) => assert.ok(Math.abs(got - want) <= by, `${got} is not ${want}`);
const KM = 1 / 111.195; // one km in degrees of latitude

test('both on the trail: the way along it, its climb, and the straight line', () => {
  // 1 km north climbing 100 m, 1 km back down beside it 300 m to the east
  const points = trail([[0, 0, 0], [KM, 0, 100], [KM, 0.3 * KM, 100], [0, 0.3 * KM, 40]]);
  const r = measure(points, at(0.5 * KM, 0.02 * KM), at(0.5 * KM, 0.31 * KM));
  near(r.trail.km, 1.3, 0.01); near(r.trail.up, 50, 0.5); near(r.trail.down, 30, 0.5);
  near(r.straightKm, 0.3, 0.001);
  near(r.ends[0].elevation, 50, 0.5); near(r.ends[1].elevation, 70, 0.5);
  assert.equal(r.ends[0].lon, 0); // moved onto the trail
});

test('off the trail there is only the straight line', () => {
  const points = trail([[0, 0, 0], [KM, 0, 100]]);
  const r = measure(points, at(0.5 * KM, 0), at(0.5 * KM, 2 * KM));
  assert.equal(r.trail, null);
  assert.equal(r.ends[1].km, undefined);
  near(r.ends[0].km, 0.5, 0.001); near(r.straightKm, 2, 0.01);
  assert.equal(measure([], at(0, 0), at(0, KM)).trail, null);
});

test('there and back: the passes nearest to each other, or those the graph shows', () => {
  const points = trail([[0, 0, 0], [5 * KM, 0, 100], [0, 0, 0]]);
  assert.equal(spotsNear(points, at(2 * KM, 0)).length, 2);
  const [a, b] = [at(2 * KM, 0), at(3 * KM, 0)];
  near(measure(points, a, b).trail.km, 1, 0.01);
  const back = measure(points, a, b, [6, 10]);
  near(back.ends[0].km, 8, 0.01); near(back.ends[1].km, 7, 0.01); near(back.trail.km, 1, 0.01);
});

test('a gap in the trail adds no climb and is not a place on it', () => {
  const points = trail([[0, 0, 0], [KM, 0, 10]], [[3 * KM, 0, 500], [4 * KM, 0, 510]]);
  assert.deepEqual(spotsNear(points, at(2 * KM, 0)), []);
  near(climbBetween(points, 0, 2).up, 20, 0.01);
});

test('lengths in words', () => {
  assert.equal(lengthText(0.4321), '432 m');
  assert.equal(lengthText(0.9996), '1.00 km');
  assert.equal(lengthText(12.345), '12.35 km');
});

test('labels stay on the map and off each other', () => {
  const size = { w: 390, h: 500 }; const end = { w: 62, h: 24 }; const mid = { w: 236, h: 95 };
  const hit = (p, a, q, b) => Math.abs(p.x - q.x) < (a.w + b.w) / 2 - 0.01 && Math.abs(p.y - q.y) < (a.h + b.h) / 2 - 0.01;
  for (const touch of [true, false]) for (const [a, b] of [[[100, 250], [300, 260]], [[190, 200], [200, 220]], [[195, 80], [195, 420]], [[5, 10], [385, 15]], [[60, 480], [330, 470]], [[195, 150], [195, 350]]]) {
    const r = placeLabels({ x: a[0], y: a[1] }, { x: b[0], y: b[1] }, size, end, mid, touch);
    const name = `${a} ${b} ${touch}`;
    assert.ok(!hit(r.ends[0], end, r.ends[1], end), `heights ${name}`);
    r.ends.forEach((e) => assert.ok(!hit(e, end, r.mid, mid), `figures ${name}`));
    r.ends.forEach((e) => assert.ok(e.x >= 31 && e.x <= 359 && e.y >= 12 && e.y <= 488, `inside ${name}`));
    assert.ok(r.mid.y >= 97 && r.mid.y <= 429, `figures inside ${name}`);
  }
});

test('on a low map the figures go beside the ends', () => {
  const r = placeLabels({ x: 360, y: 130 }, { x: 410, y: 100 }, { w: 800, h: 208 }, { w: 62, h: 24 }, { w: 196, h: 78 }, true);
  assert.ok(r.mid.x - 98 >= 441 || r.mid.x + 98 <= 329, `${r.mid.x}`);
  assert.ok(r.mid.y >= 89 && r.mid.y <= 145);
});

test('steepness of the way: average, steepest and the class of the map legend', () => {
  // 1 km at 10 %, 1 km down at 40 %, 1 km flat
  const points = trail([[0, 0, 500], [KM / 2, 0, 550], [KM, 0, 600], [1.5 * KM, 0, 400], [2 * KM, 0, 200], [3 * KM, 0, 200]]);
  const of = (from, to) => steepness(points, from, to, climbBetween(points, from, to));
  near(of(0.1, 0.9).average, 10, 0.1); near(of(0.1, 0.9).steepest, 10, 0.1);
  assert.equal(of(0.1, 0.9).level, 'Moderate');
  assert.equal(of(1.1, 1.9).level, 'Difficult'); // descents count too
  near(of(0, 3).average, 16.7, 0.1); near(of(0, 3).steepest, 40, 0.1);
  assert.equal(of(0, 3).level, 'Challenging');
  assert.equal(of(2.1, 2.9).level, 'Easy');
  assert.equal(of(1, 1), null);
});
