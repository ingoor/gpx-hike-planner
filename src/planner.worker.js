// Background worker of the hike planner (#107): loads the map data, builds the network and searches routes,
// so the screen stays usable. Messages in: { type: 'plan', id, req },
// with `edit` to change one route by hand (#108; `edit.draw`: a line drawn by hand becomes part of it; without `edit.track` it is the trail of a loaded file), or `seen` (tracks) to get other routes than those, { type: 'cancel' }, and { type: 'connection', state } (see connection.js).
// Messages out: { id, type: 'progress' | 'result' | 'error', ... }.

import { addElements, buildGraph, createStore, fromTrack, inMilitaryArea, withDrawn } from './router.js';
import { CELL, boxesOf, cellsAlong, cellsFor, loadCells, loadParking, withinReach } from './routeData.js';
import { heightAt, loadHeights, onlineHeights, profile, samplePlaces } from './elevation.js';
import { OfflineError, isOnline, reachable, setConnection } from './connection.js';
import { editStretch, trackPoint, trackSpots } from './trackEdit.js';
import { withoutLoud } from './wild.js';
import { PlanError, changeRoute, changeTrack, describe, drawOnRoute, figures, goAround, findDirect, findInOrder, findLoops } from './routeSearch.js';

const AROUND_M = 4500; // for a way around a town, the map this far around it is needed
const KEEP_NODES = 1500000; // with more map points than this in memory, a new area starts with an empty map

let store = createStore();
let have = new Map();
let surveyed = new Set(); // cells whose towns, industry and power lines are known
let graph = null;
let unfinished = false; // loading stopped halfway: the parts that came in are kept for the next try
let current = null; // { id, stop: AbortController }

const pause = () => new Promise((resolve) => { setTimeout(resolve, 0); });

// Loads what is missing of the map and heights for these cells, and gets the network ready
async function prepare(cells, req, signal, onProgress, survey = false) {
  const tick = async () => { await pause(); signal.throwIfAborted(); };
  if (!unfinished && store.lat.length > KEEP_NODES && [...cells.keys()].some((k) => !have.has(k))) { store = createStore(); have = new Map(); surveyed = new Set(); graph = null; }
  unfinished = true;
  await loadCells(cells, have, (els) => { addElements(store, els); graph = null; }, signal, onProgress, surveyed, survey);
  unfinished = false;
  onProgress({ stage: 'heights' });
  const heights = await loadHeights(boxesOf(cells), signal);
  // Without a connection the route would silently have no heights
  if (!heights && !(isOnline() && await reachable())) throw new OfflineError();
  if (!graph) { onProgress({ stage: 'network' }); await tick(); graph = buildGraph(store); }
  if (graph.nE === 0) throw new PlanError('noPaths');
  return { heightAt: heights ? heightAt : null, pace: req.pace, tick, onProgress };
}

// A route on a map without its towns, industry and power lines must not look quiet
const cellOf = (p) => `${Math.floor(p.lat / CELL)}/${Math.floor(p.lon / CELL)}`;
const told = (route) => (route.points.every((p) => surveyed.has(cellOf(p))) ? route : withoutLoud(route));

// Without height tiles the climb comes from Open-Meteo, for finished routes only
async function addClimb(routes, req, signal, onProgress) {
  onProgress({ stage: 'heights' });
  for (const r of routes) {
    const places = samplePlaces(r.line, 100);
    const h = await onlineHeights(places, signal).catch((e) => { if (signal.aborted) throw e; return null; });
    Object.assign(r, profile(r.line, places, h, req.pace, r.ways));
  }
}

// The map for a change by hand: along the route, and around the points that move
const cellsToChange = (points, around, margin) => withinReach(cellsAlong(points, around, have, margin), cellsAlong([...points, ...around], [], have), have);

// Of a drawn line some points are enough to know the map around it
const someOf = (line, n = 12) => line.filter((_, i) => i % Math.ceil(line.length / n) === 0 || i === line.length - 1);

async function change(id, req, edit, signal) {
  const onProgress = (p) => postMessage({ id, type: 'progress', ...p });
  if (edit.around) return around(req, edit, signal, onProgress);
  const ctx = await prepare(await cellsToChange(edit.points, edit.draw ? someOf(edit.draw) : [edit.to, edit.hold].filter(Boolean)), req, signal, onProgress);
  let g = withDrawn(graph, edit.drawn ?? {});
  let r;
  if (edit.draw) ({ g, r } = drawOnRoute(graph, req, edit, ctx)); else r = changeRoute(g, req, edit, ctx);
  if (!ctx.heightAt) await addClimb([r], req, signal, onProgress);
  return { route: told(describe(g, r, req)) };
}

// "Go around": the way was found on the map loaded then, which mostly is still there. More of it is loaded only if not
async function around(req, edit, signal, onProgress) {
  const go = async (near, margin) => {
    const ctx = await prepare(await cellsToChange(edit.points, near, margin), req, signal, onProgress);
    const g = withDrawn(graph, edit.drawn ?? {});
    const r = goAround(g, req, edit, ctx);
    if (!ctx.heightAt) await addClimb([r], req, signal, onProgress);
    return { route: told(describe(g, r, req)) };
  };
  try {
    return await go([]);
  } catch (e) {
    if (!(e instanceof PlanError) || e.code !== 'noAround') throw e;
    return go([edit.around.at], AROUND_M);
  }
}

// The same for the trail of a loaded file: only the paths around the changed stretch are needed
async function changeLoaded(id, req, edit, signal) {
  const onProgress = (p) => postMessage({ id, type: 'progress', ...p });
  const { lo, hi, hold } = edit.draw ? trackSpots(edit.points, edit.draw) : editStretch(edit.points, edit.vias, edit);
  const near = edit.points.filter((p) => p.distance * 1000 > lo - 500 && p.distance * 1000 < hi + 500).map((p) => [p.lat, p.lon]);
  const at = trackPoint(edit.points, hold);
  const ctx = await prepare(await cellsToChange(near, [...(edit.draw ? someOf(edit.draw) : [edit.to]), [at.lat, at.lon]].filter(Boolean), 1000), req, signal, onProgress);
  const heightsAt = async (places) => {
    if (ctx.heightAt) return places.map((p) => ctx.heightAt(p.lat, p.lon));
    return onlineHeights(places, signal).catch((e) => { if (signal.aborted) throw e; return null; });
  };
  return { route: await changeTrack(graph, req, edit, ctx, heightsAt) };
}

async function plan(id, req, seen, signal) {
  const onProgress = (p) => postMessage({ id, type: 'progress', ...p });
  let parking = [];
  if (req.startWithin > 0) {
    onProgress({ stage: 'parking' });
    // Without them the starts are only less good
    parking = await loadParking(req.start, req.startWithin * 1000, signal).catch((e) => { if (signal.aborted) throw e; return []; });
  }
  const search = async (widen) => {
    const ctx = { ...await prepare(cellsFor(req, widen), req, signal, onProgress, true), parking };
    // Routes shown before that the person wants others than
    ctx.seen = seen.map((track) => fromTrack(graph, track)).filter((x) => x?.length);
    onProgress({ stage: 'search', found: 0 });
    const find = req.inOrder ? findInOrder : req.type === 'loop' ? findLoops : findDirect;
    let found = await find(graph, req, ctx);
    if (!ctx.heightAt) {
      await addClimb(found.routes, req, signal, onProgress);
      // The search counted flat ground only: when the climbs make every loop too long for the time, search shorter ones
      const fastest = Math.min(...found.routes.map((r) => r.hours));
      if (req.type === 'loop' && !req.inOrder && req.limit.hours && fastest > req.limit.hours) {
        const less = (0.95 * req.limit.hours) / fastest;
        found = await find(graph, { ...req, limit: { ...req.limit, hours: req.limit.hours * less }, maxKm: req.maxKm * less }, ctx);
        await addClimb(found.routes, req, signal, onProgress);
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
    // baseKm: how long the route is without "Wild route"
    routes: found.routes.map((r) => ({ ...told(describe(graph, r, req)), baseKm: found.base?.km ?? null })),
    base: found.base ? figures(graph, found.base, req) : null, // what the search finds without "Wild route"
    shortest: found.shortest ?? null, // { km, hours } of the shortest loop found
    detours: found.detours ?? [], // [{ from, to (points; to null = the end), m, line }] where the map has no direct way
    // How far the points were moved to reach a path that may be walked, and whether that is because of a military area
    moved: found.moved.map(({ what, n, at, m }) => ({ what, n, m, military: inMilitaryArea(store, ...at) })),
  };
}

onmessage = async ({ data }) => {
  if (data.type === 'connection') { setConnection(data.state); return; }
  if (data.type === 'cancel') { current?.stop.abort(); return; }
  current?.stop.abort();
  const stop = new AbortController();
  const { id, req, edit, seen } = data;
  current = { id, stop };
  try {
    postMessage({ id, type: 'result', ...await (edit ? (edit.track ? change : changeLoaded)(id, req, edit, stop.signal) : plan(id, req, seen ?? [], stop.signal)) });
  } catch (e) {
    if (stop.signal.aborted) return;
    let code = e instanceof PlanError ? e.code : e.name === 'OfflineError' ? 'offline' : 'load';
    if (e instanceof PlanError && !edit && [req.start, req.finish, ...req.waypoints].some((p) => p && inMilitaryArea(store, ...p))) code = 'military';
    postMessage({ id, type: 'error', code, n: e.n, why: e.why, detail: e.message, done: e.done, parts: e.parts });
  } finally {
    if (current?.id === id) current = null;
  }
};
