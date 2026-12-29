// Finds hiking routes on the network of router.js (#107, #110): from A to B, or loops that use up a wanted
// length or the time available. Pure calculation, so it can be tested without a browser.

import {
  DIFFICULTIES, besideItself, edgeCosts, editRoute, fromTrack, isWanted, measure, metres, pieceLength, realLoops, reversePieces, route, routeLine, routeNotes, sharedLength, snap, toTrack, trailheads, trimSpurs, vertexPlace,
} from './router.js';
import { profile, samplePlaces } from './elevation.js';

export const ROUTES_SHOWN = 3;
const LOOP_SEARCH_MS = 25000;
const LOOP_ENOUGH = 120; // good loops found: stop searching
const LOOP_FEW = 15;
const BEARINGS = 18;
const LOOP_FULL = 0.8; // a loop shorter than this share of the wanted length or time is only a stopgap
const STEM_M = 50; // up to here the way from the start to the loop does not count as walked twice
const STEM_MAX = 0.1; // the way from the start to the loop may be at most this share of the route's length
const CORNERS_MIN = 30;
const LOOP_SHAPES = [1.05, 0.7, 1.5]; // angle (rad) between the loop's two far corners, seen from the start

// limit: { km } or { hours } (or {}). Share of the limit a route uses (1 = all of it), 0 without a limit
const used = (r, limit) => (limit.hours ? r.hours / limit.hours : limit.km ? r.km / limit.km : 0);

function options(req, road, big) {
  return { kinds: req.kinds, easy: DIFFICULTIES[req.difficulty], road, big };
}

// How much dearer a road is than a trail, by how much road the person allows: first try, second try
const roadFactors = (req) => (req.roads === null ? [2, 1.2] : req.roads >= 300 ? [8, 30] : [30, 80]);

const finish = (g, pieces, ctx) => {
  const line = routeLine(g, pieces);
  if (line.length < 2) return null;
  const places = samplePlaces(line);
  const heights = ctx.heightAt ? places.map((p) => ctx.heightAt(p.lat, p.lon)) : null;
  return { pieces, line, ...measure(g, pieces), ...profile(line, places, heights?.includes(null) ? null : heights, ctx.pace) };
};

// Metres on roads above what the person allows (roads: metres, or null = roads do not matter)
const overRoad = (r, req) => (req.roads === null ? 0 : Math.max(0, r.road - req.roads));

// Up to ROUTES_SHOWN of the best routes that differ enough. steps: [{ share, only }], tried in turn until
// there are enough routes: no more than `share` of a route is also part of a better one; `only(route, chosen so far)` limits the choice.
function distinct(g, list, steps) {
  const out = [];
  for (const { share, only = () => true } of steps) {
    for (const r of list) {
      if (out.length === ROUTES_SHOWN) return out;
      if (!out.includes(r) && only(r, out)
        && out.every((x) => sharedLength(g, r.pieces, x.pieces) < share * Math.min(r.length, x.length))) out.push(r);
    }
  }
  return out;
}

export class PlanError extends Error {
  constructor(code) { super(code); this.code = code; }
}

// Where the walk may start: the place nearest to the pin, or with a flexible start (#109) trailheads around it.
// Returns [{ place, lat, lon, part, parkingM }]
function startsFor(g, req, ctx, minLen) {
  if (req.startWithin > 0) {
    const list = trailheads(g, req.start, req.startWithin * 1000, ctx.parking ?? [], minLen);
    if (list.length) return list;
  }
  const at = snap(g, [req.start], minLen);
  return at ? [{ place: at.places[0], lat: req.start[0], lon: req.start[1], part: at.part, parkingM: null }] : [];
}

// A to B, or out and back to B (type 'back': the same way both times).
// ctx: { heightAt, pace, parking, tick (async, lets a cancel through), onProgress }
export async function findDirect(g, req, ctx) {
  const all = [];
  let finishPlace = null;
  const flexible = req.startWithin > 0;
  const roadCosts = req.roads === null ? [1, 1.5, 2.5, 5] : flexible ? [2.5, 7, 25] : [1.5, 2.5, 4, 7, 12, 25, 60];
  for (const from of flexible ? startsFor(g, req, ctx, 0) : [{ lat: req.start[0], lon: req.start[1] }]) {
    const at = snap(g, [[from.lat, from.lon], req.finish]);
    if (!at) continue;
    const [s, t] = at.places;
    const mine = [];
    const add = (way) => {
      if (!way?.length) return;
      const r = finish(g, req.type === 'back' ? [...way, ...reversePieces(way)] : way, ctx);
      if (r && !mine.some((x) => Math.abs(x.length - r.length) < 20 && Math.abs(x.road - r.road) < 20)) mine.push({ ...r, half: way, from });
    };
    for (const road of roadCosts) {
      await ctx.tick();
      const costs = edgeCosts(g, options(req, road, Math.max(road * 2, req.roads === null ? 4 : 12)));
      const r = route(g, s, t, costs);
      if (!r) break;
      add(r);
      // A second way that keeps off the first one where it can
      const avoid = new Uint8Array(g.nE);
      r.forEach((x) => { avoid[x.e] = 1; });
      await ctx.tick();
      add(route(g, s, t, costs, avoid, 1.6));
      ctx.onProgress({ stage: 'search', found: all.length + mine.length });
    }
    if (mine.length) finishPlace ??= at.places;
    all.push(...mine);
  }
  if (!all.length) throw new PlanError('noRoute');
  const size = (r) => (req.limit.hours ? r.hours : r.km);
  const over = (r) => Math.max(0, used(r, req.limit) - 1);
  all.sort((a, b) => overRoad(a, req) - overRoad(b, req) || over(a) - over(b) || size(a) - size(b));
  // Also show a clearly shorter way that goes over the road limit, so the person can weigh it
  const shortest = Math.min(...all.map(size));
  const routes = distinct(g, all, [
    { share: 0.85, only: (r, out) => out.length < 2 },
    { share: 0.85, only: (r, out) => size(r) === shortest && shortest < 0.85 * Math.min(...out.map(size)) },
    { share: 0.85 },
  ]);
  return { routes, places: finishPlace };
}

// Loops from the start, up to the length or time given.
export async function findLoops(g, req, ctx) {
  const target = req.limit.km ? req.limit.km * 1000 : req.maxKm * 1000; // metres; by time only a first guess
  const starts = startsFor(g, req, ctx, target / 2);
  if (!starts.length) throw new PlanError('noPaths');
  const time = ctx.searchMs ?? LOOP_SEARCH_MS;
  const all = [];
  if (starts.length === 1) await loopsFrom(g, req, ctx, starts[0], target, time, LOOP_ENOUGH, all);
  else {
    // A short look at every start, then a long one at the best
    for (const from of starts) await loopsFrom(g, req, ctx, from, target, time / 2 / starts.length, LOOP_FEW, all);
    const best = all.reduce((b, r) => (!b || r.score < b.score ? r : b), null);
    if (best) await loopsFrom(g, req, ctx, best.from, target, time / 2, LOOP_ENOUGH, all);
  }
  if (!all.length) throw new PlanError(g.militaryShare > 0.3 ? 'noLoopMilitary' : 'noLoop');
  // A loop the start is not on begins and ends with the same way. Such loops only when there is no other,
  // or no other that keeps the road limit
  const fits = (r) => overRoad(r, req) === 0;
  const full = (r) => used(r, req.limit) > LOOP_FULL;
  const proper = all.filter((r) => r.repeat <= STEM_M);
  const goal = (list) => list.some((r) => full(r) && fits(r));
  let from = proper;
  if (!proper.length || (!goal(proper) && goal(all))) {
    const least = Math.min(...(goal(all) ? all.filter((r) => full(r) && fits(r)) : all).map((r) => r.repeat));
    from = all.filter((r) => r.repeat <= least + STEM_M);
  }
  from.sort((a, b) => a.score - b.score);
  // Close to the wanted length first. One shorter loop only if it alone keeps the road limit, more only if there is nothing else
  let routes = distinct(g, from, [
    { share: 0.6, only: (r) => full(r) && fits(r) }, { share: 0.75, only: (r) => full(r) && fits(r) },
    { share: 0.6, only: (r, out) => fits(r) && !out.length },
    { share: 0.6, only: full }, { share: 0.75, only: full },
  ]);
  if (!routes.some(full)) routes = distinct(g, from.sort((a, b) => used(b, req.limit) - used(a, req.limit)), [{ share: 0.6 }]);
  return { routes, places: [starts[0].place] };
}

// Loops from one start, added to `all`. Corners are tried in every direction, and moved nearer or farther
// until the loop's length or time fits. Ends after `ms`, or with `enough` good loops.
async function loopsFrom(g, req, ctx, from, target, ms, enough, all) {
  const { place: start, lat: lat0, lon: lon0 } = from;
  // Corners: junctions on trails that can be reached from the start, of the wanted kinds if there are enough
  let corners = [];
  const wanted = [];
  for (let v = 0; v < g.nV; v++) {
    if (g.part[v] !== from.part) continue;
    let trail = false; let chosen = false;
    for (let k = g.first[v]; k < g.first[v + 1]; k++) {
      const e = g.adj[k] >> 1;
      if (g.eShut[e]) continue;
      const w = g.ways[g.eWay[e]];
      if (w.c === 'T') trail = true;
      if (isWanted(w, req.kinds)) chosen = true;
    }
    const i = g.vNode[v];
    if (!trail || metres(g.lat[i], g.lon[i], lat0, lon0) >= target / 2) continue;
    corners.push(v);
    if (chosen) wanted.push(v);
  }
  if (wanted.length >= CORNERS_MIN) corners = wanted;
  if (corners.length < 2) return;
  const cornerAt = (bearing, d) => {
    const lat = lat0 + (d * Math.cos(bearing)) / 111195;
    const lon = lon0 + (d * Math.sin(bearing)) / 111195 / g.cosLat;
    let best = -1; let bestD = Infinity;
    for (const v of corners) {
      const i = g.vNode[v];
      const x = (g.lon[i] - lon) * g.cosLat; const y = g.lat[i] - lat;
      const dd = x * x + y * y;
      if (dd < bestD) { bestD = dd; best = v; }
    }
    return best;
  };

  const roadCosts = roadFactors(req).map((road) => edgeCosts(g, options(req, road, road * 2)));
  const until = Date.now() + ms;
  const avoid = new Uint8Array(g.nE);
  let reach = 0.25; // distance to the corners as a share of the loop's length; learned on the way
  let good = 0;
  const known = new Set();
  search:
  for (const [shape, turn] of [...LOOP_SHAPES.map((x) => [x, 0]), ...LOOP_SHAPES.map((x) => [x, 0.5])]) {
    if (turn && good >= LOOP_FEW) break; // a second round, with bearings in between, only when little was found
    for (const costs of roadCosts) {
      for (let i = 0; i < BEARINGS; i++) {
        const bearing = ((((i * 7) % BEARINGS) + turn) * 2 * Math.PI) / BEARINGS;
        let d = reach;
        for (let tries = 0; tries < 4; tries++) {
          if (Date.now() > until || good >= enough) break search;
          await ctx.tick();
          const a = cornerAt(bearing, target * d);
          const b = cornerAt(bearing + shape, target * d);
          let pieces = [];
          let here = start;
          avoid.fill(0);
          for (const to of [vertexPlace(g, a), vertexPlace(g, b), start]) {
            const leg = to && route(g, here, to, costs, avoid);
            if (!leg) { pieces = null; break; }
            leg.forEach((x) => { avoid[x.e] = 1; });
            pieces.push(...leg);
            here = to;
          }
          if (!pieces) break;
          pieces = trimSpurs(pieces);
          let u = 0; // of the longest loop in this walk
          for (const loop of pieces.length ? realLoops(g, pieces) : []) {
            const r = finish(g, loop.pieces, ctx);
            const share = r ? used(r, req.limit) : 0;
            u = Math.max(u, share);
            const key = r && `${Math.round(r.length)} ${Math.round(r.road)}`;
            if (share > 1 || share <= 0.4 || r.repeat > STEM_MAX * r.length || known.has(key)) continue;
            known.add(key);
            const beside = Math.max(0, besideItself(r.line) - 2 * r.repeat);
            if (beside > Math.max(200, 0.05 * r.length)) continue;
            const over = overRoad(r, req) + (req.roads === null ? 0 : r.big);
            r.score = (1 - share) * 1.2 + ((r.repeat + beside) / r.length) * 2 + over / 150;
            r.from = from;
            all.push(r);
            if (share > 0.85 && over === 0 && r.repeat <= STEM_M) good++;
          }
          if (u > 0.85 && u <= 1) { reach += (d - reach) * 0.3; break; }
          d = Math.min(0.5, d * (u ? Math.max(0.5, Math.min(1.7, 0.94 / u)) : 1.7));
        }
        ctx.onProgress({ stage: 'search', found: all.length });
      }
    }
  }
}

// One change to a route made by hand (#108): a point dragged off the line, moved or removed.
// edit: { track, vias, at, index, to }, see editRoute
export function changeRoute(g, req, edit, ctx) {
  const pieces = fromTrack(g, edit.track);
  if (!pieces?.length) throw new PlanError('noEdit');
  const [road] = roadFactors(req);
  // Out and back: the way out is changed, and the way back follows it
  const back = req.type === 'back';
  const half = back ? pieces.reduce((m, x) => m + pieceLength(g, x), 0) : 0;
  const at = back && edit.at > half ? 2 * half - edit.at : edit.at;
  const changed = editRoute(g, pieces, edit.vias, { ...edit, at }, edgeCosts(g, options(req, road, road * 2)));
  const r = changed && finish(g, back ? [...changed.pieces, ...reversePieces(changed.pieces)] : changed.pieces, ctx);
  if (!r) throw new PlanError('noEdit');
  return { ...r, half: changed.pieces, vias: changed.vias };
}

// What the planner screen needs of a route
export function describe(g, r, req) {
  const { notes, trails } = routeNotes(g, r.pieces);
  return {
    points: r.points, km: r.km, up: r.up, down: r.down, hours: r.hours,
    roadM: r.road, crossingM: r.crossing, bigRoadM: r.big, pathM: r.path, markedM: r.marked, unknownM: r.unknown, repeatM: r.repeat,
    overRoadM: overRoad(r, req), overLimit: used(r, req.limit) > 1.0001, short: req.type === 'loop' && used(r, req.limit) <= LOOP_FULL, notes, trails,
    track: toTrack(g, r.half ?? r.pieces), vias: r.vias ?? [],
    // With a flexible start: where this route starts
    from: r.from && req.startWithin > 0 ? { m: metres(...req.start, r.points[0].lat, r.points[0].lon), parkingM: r.from.parkingM } : null,
  };
}
