// "Make available offline" for a plan: its paths and heights (offline.worker.js), water and resupply points, weather
// and the map along the trail are stored on this device together. One plan at a time.
import { useCallback, useEffect, useRef, useState } from 'react';
import { listPlans, savePlan, setPlanSaved } from './savedPlans.js';
import { connectionState, isOnline, onConnection } from './connection.js';
import { cellsAlong } from './routeData.js';
import { AREA_KM, dropArea, listAreas, storeArea } from './offlineArea.js';
import { downloadTiles, tilesAlongTrail } from './onTrail.js';
import { loadPlanWeather, netKey, planRoute, pruneCache } from './routePlan.js';
import { fetchWaterPoints, WATER_LIST_VERSION } from './water.js';
import { fetchResupply, RESUPPLY_LIST_VERSION } from './resupply.js';
import { fetchCountries } from './countries.js';
import { trailInIsrael } from './israelWater.js';

const MAX_TILES = 1500;

export const areaCells = (points) => [...cellsAlong([], points.map((p) => [p.lat, p.lon]), new Map(), AREA_KM * 1000).keys()];

function storePaths(cells, again, signal, onProgress) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./offline.worker.js', import.meta.url), { type: 'module' });
    // The worker cannot see for itself whether the connection works
    const tell = () => worker.postMessage({ connection: connectionState() });
    const forget = onConnection(tell);
    const end = (fn, x) => { forget(); worker.terminate(); fn(x); };
    tell();
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') onProgress(data);
      else if (data.type === 'done') end(resolve, data);
      else end(reject, Object.assign(new Error(data.detail), { code: data.code }));
    };
    worker.onerror = (e) => end(reject, Object.assign(new Error(e.message), { code: 'load' }));
    signal.addEventListener('abort', () => end(reject, new DOMException('Aborted', 'AbortError')), { once: true });
    worker.postMessage({ cells, again });
  });
}

// The online data a plan is saved with, as the Results load it. Returns { changes to the plan, missing: [what could not be loaded] }
async function loadOnlineData(plan, item, again, signal, onWait) {
  const missing = [];
  const changes = {};
  const part = async (name, load) => {
    try { await load(); } catch (e) { if (signal.aborted) throw e; missing.push(name); }
  };
  const { analysis } = item;
  const inIsrael = trailInIsrael(analysis.points); // the app has lists of its own for Israel
  if (again || !item.water || item.water.version !== WATER_LIST_VERSION) {
    await part(inIsrael || (item.water && !again) ? null : 'water points', async () => { changes.water = { fetchedAt: Date.now(), version: WATER_LIST_VERSION, points: await fetchWaterPoints(analysis.points, signal) }; });
  }
  if (again || !item.resupply || item.resupply.version !== RESUPPLY_LIST_VERSION) {
    await part(inIsrael || (item.resupply && !again) ? null : 'resupply points', async () => { changes.resupply = { fetchedAt: Date.now(), version: RESUPPLY_LIST_VERSION, points: await fetchResupply(analysis.points, signal) }; });
  }
  const net = { current: { weather: again ? {} : { ...plan.net?.weather }, countries: { ...plan.net?.countries } } };
  const { legs } = planRoute(analysis, { pace: item.rules.pace, dayRules: item.rules.dayRules, dayEnds: item.dayEnds }).dayPlan;
  let days = await loadPlanWeather(legs, net, 0, signal);
  // The weather service counts requests by the minute: the days that failed are asked for again after a while
  for (const seconds of [20, 45]) {
    if (!days.some((d) => d.error) || !isOnline()) break;
    onWait();
    await new Promise((resolve) => { setTimeout(resolve, seconds * 1000); });
    signal.throwIfAborted();
    days = await loadPlanWeather(legs, net, 0, signal);
  }
  if (days.some((d) => d.error)) {
    const failed = days.filter((d) => d.error).map((d) => d.day);
    missing.push(failed.length === days.length ? 'weather' : `weather of day ${failed.join(', ')}`);
    net.current.weather = { ...plan.net?.weather, ...net.current.weather };
  }
  const { points } = analysis;
  const [first, last] = [points[0], points[points.length - 1]];
  const key = netKey(first.lat, first.lon, last.lat, last.lon, points.length);
  if (!net.current.countries[key]) {
    await part(null, async () => { net.current.countries = pruneCache({ ...net.current.countries, [key]: { list: await fetchCountries(points, signal), gen: 0 } }, 4); });
  }
  changes.net = { ...net.current, savedAt: Date.now() };
  return { changes, missing: missing.filter(Boolean) };
}

// readPoints(plan): all points of its file; readItem(plan): the plan worked out, see planItems.js; layer: { name, url,
// maxZoom } of the map shown; onPlans(): the lists of plans have changed.
// Returns { areas: { [plan id]: what is stored }, job: null or { id, text, error }, start(plan, again), stop(), drop(id) }
export function useOfflinePlans({ readPoints, readItem, layer, canKeepMap, onPlans }) {
  const [areas, setAreas] = useState({});
  const [job, setJob] = useState(null);
  const running = useRef(null);
  const refresh = useCallback(async () => setAreas(Object.fromEntries((await listAreas()).map((a) => [a.id, a]))), []);
  useEffect(() => { refresh(); return () => running.current?.abort(); }, [refresh]);

  const start = async (plan, again = false) => {
    if (running.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    running.current = controller;
    const { id } = plan;
    const say = (text) => { if (!signal.aborted) setJob({ id, text }); };
    say('Getting ready…');
    try {
      // Recent plans are replaced by newer ones, so the plan moves to Saved
      if (!plan.saved) { await setPlanSaved(id, true); await onPlans(); }
      const points = await readPoints(plan);
      if (points.length < 2) throw Object.assign(new Error('No trail'), { code: 'plan' });
      const cells = areaCells(points);
      const before = (await listAreas()).find((a) => a.id === id);
      // Noted first, so that parts stored before a stop are deleted with the plan
      if (!before) await storeArea({ id, at: Date.now(), done: false, cells, heights: [], bytes: 0 });
      const paths = await storePaths(cells, again, signal, (p) => say({
        paths: `Saving paths, part ${p.done + 1} of ${p.total}…${p.mb ? ` ${p.mb.toFixed(1)} MB` : ''}`,
        wait: `The map servers are busy. Trying again in ${p.seconds} s… (part ${p.done + 1} of ${p.total})`,
        heights: `Saving heights… ${p.done} / ${p.total}`,
      }[p.stage]));
      // From here on the route can be changed offline, also when the rest is stopped
      await storeArea({ ...before, id, at: before?.at ?? Date.now(), done: Boolean(before?.done), paths: true, cells: paths.cells, heights: paths.heights, bytes: paths.bytes });
      say('Saving water points and weather…');
      const { changes, missing } = await loadOnlineData(plan, await readItem(plan), again, signal, () => say('The weather service is busy. Trying again in a moment…'));
      signal.throwIfAborted();
      const now = (await listPlans()).find((p) => p.id === id);
      if (!now) throw Object.assign(new Error('Plan deleted'), { code: 'plan' });
      if (!await savePlan({ ...now, ...changes })) throw Object.assign(new Error('Not stored'), { code: 'full' });
      if (canKeepMap) {
        const tiles = tilesAlongTrail(points, 12, layer.maxZoom, MAX_TILES);
        const r = await downloadTiles(tiles, layer.url, (done, total) => say(`Saving the map… ${done} / ${total}`), signal);
        signal.throwIfAborted();
        const left = tiles.length - r.done + r.failed;
        if (left) missing.push(left === tiles.length ? 'the map' : `${left} of ${tiles.length} map tiles`);
      } else missing.push('the map');
      await storeArea({ id, at: Date.now(), done: true, paths: true, cells: paths.cells, heights: paths.heights, bytes: paths.bytes, layer: layer.name, missing });
      setJob(null);
    } catch (e) {
      setJob(signal.aborted ? null : { id, error: {
        full: 'The storage of this browser is full. Remove the offline data of another plan, then try again.',
        plan: 'This plan could not be read.',
        offline: 'The connection was lost. What was loaded is kept: press the button again when you are connected.',
      }[e?.code ?? (e?.name === 'QuotaExceededError' ? 'full' : '')] ?? 'The map servers did not answer. What was loaded is kept: try again in a few minutes to go on from there.' });
    } finally {
      if (running.current === controller) running.current = null;
      await refresh();
      await onPlans();
    }
  };
  const stop = () => running.current?.abort();
  // keepCells: cells that other plans use without being available offline themselves
  const drop = async (id, keepCells) => {
    if (job?.id === id) { stop(); setJob(null); }
    await dropArea(id, keepCells).catch(() => {});
    await refresh();
  };
  return { areas, job, start, stop, drop };
}
