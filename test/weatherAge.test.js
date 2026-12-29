import test from 'node:test';
import assert from 'node:assert/strict';
import { weatherIsOld } from '../src/weather.js';
import { loadPlanWeather, savedPlanWeather } from '../src/routePlan.js';

const HOUR = 3600000;
const now = new Date(2026, 5, 10, 12).getTime();
const day = (n, h = 8) => new Date(2026, 5, 10 + n, h);
const old = (source, loadedHoursAgo, start) => weatherIsOld({ source, at: now - loadedHoursAgo * HOUR }, start, 6, now);

test('when saved weather is loaded again', () => {
  assert.equal(old('forecast', 1, day(2)), false);
  assert.equal(old('forecast', 4, day(2)), true);
  assert.equal(old('history', 24, day(60)), false);
  assert.equal(old('history', 24 * 40, day(60)), true);
  assert.equal(old('history', 24, day(10)), true); // there is a forecast for that day now
  assert.equal(old('archive', 24 * 400, day(-200)), false);
  assert.equal(old('forecast', 24, day(-5)), false); // loaded well after the hike
  assert.equal(old('forecast', 24 * 6, day(-5)), true); // loaded before it
  assert.equal(weatherIsOld({ source: 'forecast' }, day(2), 6, now), true); // of an older version of the app
});

test('old weather is renewed, and stays when the service does not answer', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const start = new Date(); start.setDate(start.getDate() + 2); start.setHours(8, 0, 0, 0);
  const legs = [{ day: 1, lat: 32.7, lon: 35, start, hours: 3 }];
  let temp = 20; let asked = 0; let works = true;
  globalThis.fetch = async (url) => {
    asked += 1;
    if (!works) return new Response('no', { status: 400 });
    const date = new URL(url).searchParams.get('start_date');
    const time = Array.from({ length: 24 }, (_, h) => `${date}T${String(h).padStart(2, '0')}:00`);
    return new Response(JSON.stringify({ elevation: 100, hourly: { time, temperature_2m: time.map(() => temp) } }));
  };
  const cache = { current: { weather: {} } };
  assert.equal(savedPlanWeather(legs, cache), null);
  const load = async (since = 0) => { const [d] = await loadPlanWeather(legs, cache, since); return [d.summary.maxTemp, d.old, asked]; };
  assert.deepEqual(await load(), [20, false, 1]);
  temp = 25;
  assert.deepEqual(await load(), [20, false, 1]); // still good
  assert.deepEqual(await load(Date.now() + 1), [25, false, 2]); // asked for by the user
  const [key] = Object.keys(cache.current.weather);
  cache.current.weather[key].at -= 5 * HOUR;
  assert.equal(savedPlanWeather(legs, cache)[0].old, true);
  works = false;
  assert.deepEqual(await load(), [25, true, 3]);
  works = true; temp = 30;
  assert.deepEqual(await load(), [30, false, 4]);
  assert.equal(Object.keys(cache.current.weather).length, 1);
});
