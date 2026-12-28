// Background worker of the hike planner (#107): loads the map data, builds the network and searches routes,
// so the screen stays usable. Messages in: { type: 'plan', id, req } and { type: 'cancel' }.
// Messages out: { id, type: 'progress' | 'result' | 'error', ... }.

import { addElements, buildGraph, createStore, inMilitaryArea } from './router.js';
import { boxesOf, cellsFor, loadCells } from './routeData.js';
import { heightAt, loadHeights, onlineHeights, profile, samplePlaces } from './elevation.js';
import { PlanError, describe, findDirect, findLoops } from './routeSearch.js';

const KEEP_NODES = 1500000; // with more map points than this in memory, a new area starts with an empty map

let store = createStore();
let have = new Map();
let graph = null;
let current = null; // { id, stop: AbortController }

const pause = () => new Promise((resolve) => { setTimeout(resolve, 0); });

async function plan(id, req, signal) {
  const onProgress = (p) => postMessage({ id, type: 'progress', ...p });
  const tick = async () => { await pause(); signal.throwIfAborted(); };
  const search = async (widen) => {
    const cells = cellsFor(req, widen);
    if (store.lat.length > KEEP_NODES && [...cells.keys()].some((k) => !have.has(k))) { store = createStore(); have = new Map(); graph = null; }
    const added = await loadCells(cells, have, (els) => { addElements(store, els); graph = null; }, signal, onProgress);
    onProgress({ stage: 'heights' });
    const heights = await loadHeights(boxesOf(cells), signal);
    if (added || !graph) { onProgress({ stage: 'network' }); await tick(); graph = buildGraph(store); }
    if (graph.nE === 0) throw new PlanError('noPaths');
    const ctx = { heightAt: heights ? heightAt : null, pace: req.pace, tick, onProgress };
    onProgress({ stage: 'search', found: 0 });
    const find = req.type === 'loop' ? findLoops : findDirect;
    let found = await find(graph, req, ctx);
    if (!heights) {
      // Without height tiles the climb comes from Open-Meteo, for the routes found only
      const addClimb = async () => {
        onProgress({ stage: 'heights' });
        for (const r of found.routes) {
          const places = samplePlaces(r.line, 100);
          const h = await onlineHeights(places, signal).catch((e) => { if (signal.aborted) throw e; return null; });
          Object.assign(r, profile(r.line, places, h, req.pace));
        }
      };
      await addClimb();
      // The search counted flat ground only: when the climbs make every loop too long for the time, search shorter ones
      const fastest = Math.min(...found.routes.map((r) => r.hours));
      if (req.type === 'loop' && req.limit.hours && fastest > req.limit.hours) {
        const less = (0.95 * req.limit.hours) / fastest;
        found = await find(graph, { ...req, limit: { hours: req.limit.hours * less }, maxKm: req.maxKm * less }, ctx);
        await addClimb();
      }
    }
    return found;
  };
  let found;
  try {
    found = await search(1);
  } catch (e) {
    // Perhaps the way round needs a wider area
    if (!(e instanceof PlanError) || e.code !== 'noRoute') throw e;
    found = await search(2);
  }
  return {
    routes: found.routes.map((r) => describe(graph, r, req)),
    // How far start and finish were moved to reach a path that may be walked, and whether that is because of a military area
    moved: found.places.map((p, i) => ({ m: p.m, military: inMilitaryArea(store, ...(i ? req.finish : req.start)) })),
  };
}

onmessage = async ({ data }) => {
  if (data.type === 'cancel') { current?.stop.abort(); return; }
  current?.stop.abort();
  const stop = new AbortController();
  const { id, req } = data;
  current = { id, stop };
  try {
    postMessage({ id, type: 'result', ...await plan(id, req, stop.signal) });
  } catch (e) {
    if (stop.signal.aborted) return;
    let code = e instanceof PlanError ? e.code : 'load';
    if (e instanceof PlanError && [req.start, req.finish].some((p) => p && inMilitaryArea(store, ...p))) code = 'military';
    postMessage({ id, type: 'error', code, detail: e.message });
  } finally {
    if (current?.id === id) current = null;
  }
};
