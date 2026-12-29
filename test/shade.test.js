import test from 'node:test';
import assert from 'node:assert/strict';
import { sunPosition } from '../src/daylight.js';
import { isShaded, placesInTime, stretches } from '../src/shade.js';

const close = (a, b, by) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
const HERE = { lat: 31.77, lon: 35.21 };
// A ridge `high` metres above the plain, 1 km to the east, running north to south
const ridge = (high) => (lat, lon) => { const m = (lon - HERE.lon) * 111195 * Math.cos(lat * Math.PI / 180); return m > 950 && m < 1050 ? high : 0; };

test('the sun at noon on the longest day, and at both ends of an equinox day', () => {
  const noon = sunPosition(new Date('2026-06-21T09:41:00Z'), 31.77, 35.21);
  close(noon.altitude, 90 - 31.77 + 23.44, 0.1);
  const rise = sunPosition(new Date('2026-03-20T03:44:00Z'), 31.77, 35.21);
  close(rise.azimuth, 90, 1); close(rise.altitude, 0, 1);
  const set = sunPosition(new Date('2026-03-20T15:48:00Z'), 31.77, 35.21);
  close(set.azimuth, 270, 1);
  // South of the equator the noon sun stands in the north
  const south = sunPosition(new Date('2026-06-21T12:00:00Z'), -30, 0);
  close(((south.azimuth + 180) % 360) - 180, 0, 3); close(south.altitude, 36.6, 0.3);
});

test('a ridge hides a low sun behind it, not a high one and not one on the other side', () => {
  const heights = ridge(300); // seen under about 16.6°
  assert.equal(isShaded(HERE, { altitude: 14, azimuth: 90 }, heights), true);
  assert.equal(isShaded(HERE, { altitude: 19, azimuth: 90 }, heights), false);
  assert.equal(isShaded(HERE, { altitude: 14, azimuth: 270 }, heights), false);
  assert.equal(isShaded(HERE, { altitude: 14, azimuth: 90 }, () => null), null);
});

test('stretches follow the clock: dark, then shade, then sun, and none across a gap', () => {
  const at = (i, segment = 0) => ({ lat: HERE.lat + i * 0.001, lon: HERE.lon, distance: i * 0.1112, segment });
  const points = [...Array.from({ length: 41 }, (_, i) => at(i)), ...Array.from({ length: 5 }, (_, i) => at(41 + i, 1))];
  const t = points.map((_, i) => i * 0.1); // 4.5 hours
  const legs = [{ day: 1, start: new Date('2026-03-20T03:00:00Z'), fromIndex: 0, toIndex: 45 }];
  const parts = stretches(placesInTime(points, t, legs), points, ridge(300));
  assert.deepEqual(parts.map((x) => x.state), ['dark', 'shade', 'sun', 'sun']);
  assert.deepEqual([parts[2].to, parts[3].from], [40, 41]);
  close(parts[0].hours, 0.7, 0.15);
  close(parts.reduce((sum, x) => sum + x.hours, 0), 4.4, 1e-6);
});
