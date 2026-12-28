// Finds hiking routes on the network of router.js (#107, #110): from A to B, or loops that use up a wanted
// length or the time available. Pure calculation, so it can be tested without a browser.

import {
  DIFFICULTIES, SURFACES, edgeCosts, measure, metres, route, routeLine, routeNotes, sharedLength, snap, trimSpurs, vertexPlace,
} from './router.js';
import { profile, samplePlaces } from './elevation.js';

export const ROUTES_SHOWN = 3;
const LOOP_SEARCH_MS = 25000;
const LOOP_ENOUGH = 120; // good loops found: stop searching
const LOOP_FEW = 15;
const BEARINGS = 18;
const LOOP_SHAPES = [1.05, 0.7, 1.5]; // angle (rad) between the loop's two far corners, seen from the start

// limit: { km } or { hours } (or {}). Share of the limit a route uses (1 = all of it), 0 without a limit
const used = (r, limit) => (limit.hours ? r.hours / limit.hours : limit.km ? r.km / limit.km : 0);

function options(req, road, big) {
  return { ...SURFACES[req.surface], easy: DIFFICULTIES[req.difficulty], road, big };
}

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

// A to B. ctx: { heightAt, pace, tick (async, lets a cancel through), onProgress }
export async function findDirect(g, req, ctx) {
  const at = snap(g, [req.start, req.finish]);
  if (!at) throw new PlanError('noRoute');
  const [s, t] = at.places;
  const all = [];
  const add = (pieces) => {
    const r = pieces?.length && finish(g, pieces, ctx);
    if (r && !all.some((x) => Math.abs(x.length - r.length) < 20 && Math.abs(x.road - r.road) < 20)) all.push(r);
  };
  const roadCosts = req.roads === null ? [1, 1.5, 2.5, 5] : [1.5, 2.5, 4, 7, 12, 25, 60];
  for (const road of roadCosts) {
    await ctx.tick();
    const costs = edgeCosts(g, options(req, road, Math.max(road * 2, req.roads === null ? 4 : 12)));
    const r = route(g, s, t, costs);
    if (!r) throw new PlanError('noRoute');
    add(r);
    // A second way that keeps off the first one where it can
    const avoid = new Uint8Array(g.nE);
    r.forEach((x) => { avoid[x.e] = 1; });
    await ctx.tick();
    add(route(g, s, t, costs, avoid, 1.6));
    ctx.onProgress({ stage: 'search', found: all.length });
  }
  const size = (r) => (req.limit.hours ? r.hours : r.km);
  const over = (r) => Math.max(0, used(r, req.limit) - 1);
  all.sort((a, b) => overRoad(a, req) - overRoad(b, req) || over(a) - over(b) || size(a) - size(b));
  return { routes: distinct(g, all, [{ share: 0.85 }]), places: at.places };
}

// Loops from the start, up to the length or time given. Corners are tried in every direction, and
// moved nearer or farther until the loop's length or time fits.
export async function findLoops(g, req, ctx) {
  const target = req.limit.km ? req.limit.km * 1000 : req.maxKm * 1000; // metres; by time only a first guess
  const at = snap(g, [req.start], target / 2);
  if (!at) throw new PlanError('noPaths');
  const start = at.places[0];
  const [lat0, lon0] = req.start;
  // Corners: junctions on trails that can be reached from the start
  const corners = [];
  for (let v = 0; v < g.nV; v++) {
    if (g.part[v] !== at.part) continue;
    let trail = false;
    for (let k = g.first[v]; k < g.first[v + 1] && !trail; k++) {
      const e = g.adj[k] >> 1;
      trail = !g.eShut[e] && g.ways[g.eWay[e]].c === 'T';
    }
    const i = g.vNode[v];
    if (trail && metres(g.lat[i], g.lon[i], lat0, lon0) < target / 2) corners.push(v);
  }
  if (corners.length < 2) throw new PlanError('noLoop');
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

  const roadCosts = (req.roads === null ? [2, 1.2] : req.roads >= 300 ? [8, 30] : [30, 80])
    .map((road) => edgeCosts(g, options(req, road, road * 2)));
  const all = [];
  const until = Date.now() + (ctx.searchMs ?? LOOP_SEARCH_MS);
  const avoid = new Uint8Array(g.nE);
  let reach = 0.25; // distance to the corners as a share of the loop's length; learned on the way
  let good = 0;
  search:
  for (const [shape, turn] of [...LOOP_SHAPES.map((x) => [x, 0]), ...LOOP_SHAPES.map((x) => [x, 0.5])]) {
    if (turn && good >= LOOP_FEW) break; // a second round, with bearings in between, only when little was found
    for (const costs of roadCosts) {
      for (let i = 0; i < BEARINGS; i++) {
        const bearing = ((((i * 7) % BEARINGS) + turn) * 2 * Math.PI) / BEARINGS;
        let d = reach;
        for (let tries = 0; tries < 4; tries++) {
          if (Date.now() > until || good >= LOOP_ENOUGH) break search;
          await ctx.tick();
          const a = cornerAt(bearing, target * d);
          const b = cornerAt(bearing + shape, target * d);
          let pieces = [];
          let from = start;
          avoid.fill(0);
          for (const to of [vertexPlace(g, a), vertexPlace(g, b), start]) {
            const leg = to && route(g, from, to, costs, avoid);
            if (!leg) { pieces = null; break; }
            leg.forEach((x) => { avoid[x.e] = 1; });
            pieces.push(...leg);
            from = to;
          }
          if (!pieces) break;
          pieces = trimSpurs(pieces);
          const r = pieces.length ? finish(g, pieces, ctx) : null;
          const u = r ? used(r, req.limit) : 0;
          if (r && u <= 1 && u > 0.4) {
            const over = overRoad(r, req);
            r.score = (1 - u) * 1.2 + (r.repeat / r.length) * 2 + over / 150;
            all.push(r);
            if (u > 0.85 && over === 0 && r.repeat < 0.15 * r.length) good++;
          }
          if (u > 0.85 && u <= 1) { reach += (d - reach) * 0.3; break; }
          d = Math.min(0.5, d * (u ? Math.max(0.5, Math.min(1.7, 0.94 / u)) : 1.7));
        }
        ctx.onProgress({ stage: 'search', found: all.length });
      }
    }
  }
  if (!all.length) throw new PlanError('noLoop');
  all.sort((a, b) => a.score - b.score);
  // Rather a second loop that shares more of the first one than one much shorter than wanted
  // and at least one that keeps the road limit, if there is any
  const full = (r) => used(r, req.limit) > 0.8;
  const fits = (r) => overRoad(r, req) === 0;
  const routes = distinct(g, all, [
    { share: 0.6, only: (r) => full(r) && fits(r) }, { share: 0.75, only: (r) => full(r) && fits(r) },
    { share: 0.6, only: (r, out) => fits(r) && !out.length }, { share: 0.6, only: full }, { share: 0.6 },
  ]);
  return { routes, places: at.places };
}

// What the planner screen needs of a route
export function describe(g, r, req) {
  const { notes, trails } = routeNotes(g, r.pieces);
  return {
    points: r.points, km: r.km, up: r.up, down: r.down, hours: r.hours,
    roadM: r.road, crossingM: r.crossing, bigRoadM: r.big, pathM: r.path, markedM: r.marked, unknownM: r.unknown, repeatM: r.repeat,
    overRoadM: overRoad(r, req), overLimit: used(r, req.limit) > 1.0001, notes, trails,
  };
}
