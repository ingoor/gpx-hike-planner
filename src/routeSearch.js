// Finds hiking routes on the network of router.js (#107, #110): from A to B, or loops that use up a wanted
// length or the time available. Pure calculation, so it can be tested without a browser.

import {
  DIFFICULTIES, besideItself, createWalked, edgesBeside, closedAlong, closedAt, cutTurnBack, drawRoute, edgeClimbs, edgeCosts, editRoute, fromTrack, isFootpath, isTooHard, isWanted, loopParts, marksOf, measure, metres, pieceLength, placeAt, placeOnLoops, placesNear, pointAt, realLoops, reversePieces, roundTrips, route, routeLine, routeNotes, sharedLength, simplify, snap, splitAt, tidyLoop, toTrack, trailheads, trimSpurs, vertexPlace, viaEnd, viaMover, viaStart, wayToLoops, waysOfRoute, withDrawn,
} from './router.js';
import { profile, samplePlaces } from './elevation.js';
import { drawTrack, editTrack, trackRoute } from './trackEdit.js';
import { LOUD_RATE, TOWN, TOWN_RATE, longestShare, loudAlong, loudEdges, loudMetres, townAt, townStretches, wildFigures, wildLevel } from './wild.js';

export const ROUTES_SHOWN = 3;
const LOOP_SEARCH_MS = 25000;
const LOOP_ENOUGH = 120; // good loops found: stop searching
const LOOP_FEW = 15;
const LOOP_SHOW = 6; // clean rounds through the waypoints that are enough when no length is given
const BEARINGS = 18;
const LOOP_FULL = 0.8; // a loop shorter than this share of the wanted length or time is only a stopgap
const TWICE_M = 50; // a loop walks no more than this twice
const TWICE_FACTOR = 30; // how much dearer a way is when the loop has it already
const STEM_MAX = 0.15; // the way from the start to the loop may be at most this share of the route's length
const CORNERS_MIN = 30;
const TRIPS_MAX = 600;
const LOOP_SHAPES = [1.05, 0.7, 1.5]; // angle (rad) between the loop's two far corners, seen from the start

// limit: { km, hours, up (metres of climb) }, each of them optional. Loops use up the length or the time as far as
// they can; the climb is only a maximum. Share of the limit reached first (1 = all of it), 0 without limits.
const used = (r, { km, hours, up }) => Math.max(km ? r.km / km : 0, hours ? r.hours / hours : 0, up && r.up !== null ? r.up / up : 0);
// With footpaths preferred, a route on footpaths may be up to this much longer than one on dirt tracks
const FOOTPATH_GAIN = 0.5;
const comfort = (r, req) => (req.footpaths ? 1 - FOOTPATH_GAIN * (r.path / r.length) : 1);
const hasAim = (req) => Boolean(req.limit.km || req.limit.hours);

// Costs of all ways. road: how much dearer a road is than a trail. With a maximum climb, going up costs extra;
// ways of routes the person has seen already cost more, when they ask for others.
// wild: how strongly loud places are avoided with "Wild route" on, 0 = not at all
function costsOf(g, req, ctx, road, big = road * 2, hilly = 1, wild = 1) {
  const costs = edgeCosts(g, { kinds: req.kinds, hardest: DIFFICULTIES[req.difficulty], footpaths: req.footpaths, road, big });
  if (req.limit.up && ctx.heightAt) {
    ctx.climbs ??= edgeClimbs(g, ctx.heightAt);
    for (let e = 0; e < g.nE; e++) costs.cost[e] += ctx.climbs[e] * CLIMB_COST * hilly;
  }
  return (ctx.seen ?? []).reduce((c, pieces) => dearer(c, pieces, 2.5), wilder(g, req, costs, wild));
}
// The same costs, with a price on every metre in loud places: so many metres of detour is it worth to go around them
function wilder(g, req, costs, share = 1) {
  const level = wildLevel(req);
  return level && share ? pricier(g, costs, level.mask, share) : costs;
}
function pricier(g, { cost, min }, mask, share = 1) {
  const town = loudEdges(g, TOWN);
  const other = mask & ~TOWN ? loudEdges(g, mask & ~TOWN) : null;
  return { cost: cost.map((c, e) => c + share * (TOWN_RATE * (town[e] ?? 0) + (other ? LOUD_RATE * (other[e] ?? 0) : 0))), min };
}
// How strictly the search tries to avoid loud places. The strictest way is often too long; the best one that is not wins
const STRICT = [1, 0.4, 0.15, 0.05, 0.02];
// What the places that "Wild route" avoids count on a route, in metres of detour; 0 when it is off
const avoided = (r, req) => { const level = wildLevel(req); return level ? TOWN_RATE * loudMetres(r.loud, TOWN) + LOUD_RATE * loudMetres(r.loud, level.mask & ~TOWN) : 0; };
// Smaller is better. roadRate: how many metres of detour a metre of road above the limit is worth
const wildValue = (r, req, roadRate) => r.length * comfort(r, req) + avoided(r, req) + roadRate * (overRoad(r, req) + r.tooHard);
const MORE_TOWN_M = 500;
const notTooLong = (r, base, req) => r === base || r.length <= base.length * longestShare(req) + 1;
// Of the routes found with "Wild route", those within the accepted detour, the best first. base: the route the search
// takes without it
function wildest(list, base, req, roadRate) {
  const over = (r) => Math.max(0, used(r, req.limit) - 1);
  const sorted = list.filter((r) => notTooLong(r, base, req)).sort((a, b) => over(a) - over(b) || wildValue(a, req, roadRate) - wildValue(b, req, roadRate));
  // Another one with clearly more town is only worth a look when it is clearly shorter
  const [best] = sorted;
  const town = (r) => loudMetres(r.loud, TOWN);
  return sorted.filter((r) => r === best || town(r) < town(best) + MORE_TOWN_M || r.length < 0.95 * best.length);
}

// ---------- Around one town ----------
const REACHES = [500, 2000, Infinity]; // how far before and behind the town the route may leave its way
const ownPoints = (req) => [req.start, ...req.waypoints, req.finish].filter(Boolean);
// The pieces and vias that belong together: of an out and back route only the way out
const halfOf = (r) => r.half ?? r.pieces;
const stretches = (g, r, req) => townStretches(g, r.half ? routeLine(g, r.half) : r.line, ownPoints(req), metres);
const townM = (g, pieces) => loudMetres(loudAlong(g, routeLine(g, pieces)), TOWN);
const LOOP_PART = 0.4; // a way around may replace at most this share of a loop
const MOSTLY = 0.7; // a way around has to save at least this share of the town

// The shortest way around one town on a route that keeps all points set and does not go back over its own way:
// { pieces, vias, extra (metres longer) } or null. town: { lo, hi, m } from townStretches; costs: with towns made dear
function aroundTown(g, r, town, costs) {
  const pieces = halfOf(r);
  const vias = r.vias ?? [];
  const total = piecesLength(g, pieces);
  if (vias.some((v) => viaEnd(v) > town.lo && viaStart(v) < town.hi)) return null;
  const prev = vias.filter((v) => viaEnd(v) <= town.lo).reduce((m, v) => Math.max(m, viaEnd(v)), 0);
  const next = vias.filter((v) => viaStart(v) >= town.hi).reduce((m, v) => Math.min(m, viaStart(v)), total);
  const [first, end] = [pieces[0], pieces[pieces.length - 1]];
  const loop = metres(...pointAt(g, first.e, first.from), ...pointAt(g, end.e, end.to)) < 50;
  const before = { town: townM(g, pieces), again: again(g, pieces) };
  let best = null;
  let last = null;
  for (const reach of REACHES) {
    const lo = Math.max(prev, town.lo - reach); const hi = Math.min(next, town.hi + reach);
    if (last && last[0] === lo && last[1] === hi) break;
    // Between two places close together on a loop the shortest way would cut the loop off
    if (loop && hi - lo > LOOP_PART * total) break;
    last = [lo, hi];
    const head = [...splitAt(g, pieces, lo)[0]];
    const tail = [...splitAt(g, pieces, hi)[1]];
    const [from, until] = [placeAt(g, pieces, lo), placeAt(g, pieces, hi)];
    if (!from || !until) continue;
    const mid = route(g, from, until, costs, walkedOver(g, [head, tail]), AGAIN)?.filter((x) => x.from !== x.to);
    if (!mid) continue;
    // Not at a point set by the person: the route has to touch it
    if (lo > prev) cutTurnBack(head, mid);
    if (hi < next) cutTurnBack(mid, tail);
    const out = [...head, ...mid, ...tail];
    const length = piecesLength(g, out);
    if (!out.length || (best && length >= best.length) || townM(g, out) > before.town - MOSTLY * town.m || again(g, out) > before.again + 30) continue;
    const move = viaMover(length - total);
    best = { length, pieces: out, vias: vias.map((v) => (viaStart(v) >= town.hi ? move(v) : v)) };
  }
  return best && { pieces: best.pieces, vias: best.vias, extra: best.length - total };
}
const put = (g, r, { pieces, vias }, req, ctx) => {
  const done = finish(g, req.type === 'back' ? [...pieces, ...reversePieces(pieces)] : pieces, ctx);
  return done && { ...r, ...done, ...(r.half && { half: pieces }), vias, plain: false, beside: Math.max(0, besideItself(done.line) - 2 * done.repeat) };
};
// What a way around a town costs is found with the person's settings, but with every town avoided
const aroundCosts = (g, req, ctx) => pricier(g, req.inOrder ? directCosts(g, ctx) : costsOf(g, { ...req, wild: 0 }, ctx, roadFactors(req)[0]), TOWN | (wildLevel(req)?.mask ?? 0));

// Leads a route around one town after the other, first where a metre of town costs the least detour, as long as the
// route stays within the accepted detour (`fits`). A search with one strictness for all towns can miss this.
async function aroundTowns(g, r, req, ctx, costs, roadRate, fits) {
  let now = r;
  for (let step = 0; step < 8; step++) {
    let best = null;
    for (const town of stretches(g, now, req)) {
      if (town.own || town.m < 30) continue;
      await ctx.tick();
      const way = aroundTown(g, now, town, costs);
      if (!way) continue;
      const price = way.extra / town.m;
      if (best && price >= best.price) continue;
      const next = put(g, now, way, req, ctx);
      if (next && fits(next) && wildValue(next, req, roadRate) < wildValue(now, req, roadRate) - 1) best = { price, next };
    }
    if (!best) break;
    now = best.next;
  }
  return now;
}
const IMPROVED = 3; // the best routes that are looked at again this way
async function improve(g, list, base, req, ctx, roadRate) {
  const costs = aroundCosts(g, req, ctx);
  const over = (r) => Math.max(1, used(r, req.limit));
  const better = new Map(); // route → the better one made of it
  for (const r of list.slice(0, IMPROVED)) {
    // A loop that uses up the wanted length has to go on doing so
    const least = hasAim(req) && req.type === 'loop' ? Math.min(used(r, req.limit), LOOP_FULL) : 0;
    const x = await aroundTowns(g, r, req, ctx, costs, roadRate, (y) => (!base || notTooLong(y, base, req)) && used(y, req.limit) <= over(r) + 1e-6 && used(y, req.limit) >= least);
    if (x !== r) better.set(r, x);
  }
  return better;
}

// Whether the route found without "Wild route" is worth showing beside the others: clearly shorter
const worthBase = (base, out) => out.length > 0 && !out.includes(base) && base.length < 0.95 * Math.min(...out.map((r) => r.length));
const CLIMB_COST = 12; // metres of detour for each metre of climb saved

// The same costs, but higher on the ways of one route
function dearer({ cost, min }, pieces, factor) {
  const out = cost.slice();
  for (const e of new Set(pieces.map((x) => x.e))) out[e] *= factor;
  return { cost: out, min };
}

// How much dearer a road is than a trail, by how much road the person allows: first try, second try
const roadFactors = (req) => (req.roads === null ? [2, 1.2] : req.roads >= 300 ? [8, 30] : [30, 80]);

// The best orders in which to pass the stops on the way from a to b (all [lat, lon]): lists of indexes.
// far(i, j): metres between two stops, -1 = the ends; by default in a straight line
const ORDER_ALL = 6; // up to this many stops every order is tried
export function bestOrders(a, stops, b, count, far = null) {
  const n = stops.length;
  const between = far ?? ((i, j) => metres(...(i < 0 ? a : stops[i]), ...(j < 0 ? b : stops[j])));
  const len = (order) => {
    let at = -1; let sum = 0;
    for (const i of order) { sum += between(at, i); at = i; }
    return sum + between(at, -1);
  };
  let list = [];
  if (n <= ORDER_ALL) {
    const grow = (order, left) => { if (!left.length) list.push(order); left.forEach((i, k) => grow([...order, i], left.filter((_, q) => q !== k))); };
    grow([], stops.map((_, i) => i));
  } else {
    let order = [];
    stops.forEach((_, i) => {
      const tries = Array.from({ length: order.length + 1 }, (__, k) => [...order.slice(0, k), i, ...order.slice(k)]);
      order = tries.reduce((x, y) => (len(y) < len(x) ? y : x));
    });
    // Turn round stretches as long as that makes it shorter; the last tries are the other candidates
    for (let better = true; better;) {
      better = false;
      list = [order];
      for (let i = 0; i < n; i++) for (let k = i + 1; k < n; k++) {
        const y = [...order.slice(0, i), ...order.slice(i, k + 1).reverse(), ...order.slice(k + 1)];
        list.push(y);
        if (len(y) < len(order) - 1) { order = y; better = true; }
      }
    }
  }
  const rated = list.map((order) => ({ order, l: len(order) })).sort((x, y) => x.l - y.l);
  // The same round the other way counts once for a loop
  const names = new Set();
  const out = [];
  for (const { order } of rated) {
    const name = a === b && order.length && order[0] > order[order.length - 1] ? [...order].reverse().join() : order.join();
    if (names.has(name)) continue;
    names.add(name);
    out.push(order);
    if (out.length === count) break;
  }
  return out;
}

const finish = (g, pieces, ctx) => {
  const line = routeLine(g, pieces);
  if (line.length < 2) return null;
  const ways = waysOfRoute(g, pieces);
  const places = samplePlaces(line);
  const heights = ctx.heightAt ? places.map((p) => ctx.heightAt(p.lat, p.lon)) : null;
  const tooHard = pieces.reduce((m, x) => m + (isTooHard(g.ways[g.eWay[x.e]], ctx.hardest) ? pieceLength(g, x) : 0), 0);
  return { pieces, line, tooHard, loud: loudAlong(g, line), ...measure(g, pieces), ways, ...profile(line, places, heights?.includes(null) ? null : heights, ctx.pace, ways) };
};

// Metres on roads above what the person allows (roads: metres, 'min' = as little as possible, or null = roads do not matter)
const overRoad = (r, req) => (req.roads === null ? 0 : Math.max(0, r.road - (leastRoad(req) ? 0 : req.roads)));
// "Keep it to the minimum": there is no limit to go over, but every metre counts
const leastRoad = (req) => req.roads === 'min';
const roadLimitKept = (r, req) => leastRoad(req) || overRoad(r, req) === 0;
const overClimb = (r, req) => (req.limit.up && r.up !== null ? Math.max(0, r.up - req.limit.up) : 0);

// Routes the person has seen already are not shown again
function unseen(g, all, ctx) {
  const list = all.filter((r) => (ctx.seen ?? []).every((pieces) => sharedLength(g, r.pieces, pieces) < 0.7 * r.length));
  if (all.length && !list.length) throw new PlanError('noOther');
  return list;
}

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

// ---------- Never the same way twice ----------
// Going back the way one came is only for places that have no other way out. So a metre walked again, or right beside the
// way before, counts as much as this many metres of detour: enough to rule it out, but not for a bridge both ways need
const AGAIN = 30;
const AGAIN_PASSES = 4;

// What the route has walked on these parts of it, and what lies right beside them
function walkedOver(g, parts) {
  const walked = createWalked(g);
  for (const part of parts) if (part?.length) { walked.add(part); for (const e of edgesBeside(g, part)) { walked.edges[e] = 1; walked.parts.delete(e); } }
  return walked;
}

// The ways from each place to the next as pieces, one list per leg, or null when a place cannot be reached
function legsThrough(g, places, costs) {
  const ends = places.slice(1).map((b, i) => [places[i], b]);
  const alone = ends.map(([a, b]) => route(g, a, b, costs)?.filter((x) => x.from !== x.to));
  if (alone.some((x) => !x)) return null;
  if (alone.length < 2 || again(g, alone.flat()) < 1) return alone;
  const off = (i, others) => {
    return route(g, ...ends[i], costs, walkedOver(g, others), AGAIN).filter((x) => x.from !== x.to);
  };
  const value = (legs) => legs.flat().reduce((sum, x) => sum + (pieceLength(g, x) / (g.eLen[x.e] || 1)) * costs.cost[x.e], 0) + AGAIN * again(g, legs.flat());
  const same = (a, b) => a.length === b.length && a.every((x, i) => x.e === b[i].e && x.from === b[i].from && x.to === b[i].to);
  let best = null;
  // One leg after the other keeps off those before it, from the start and from the end; then each one is looked at again
  // with all others known, because an early leg can take the only way that a later one needs
  const forward = ends.map((_, i) => i);
  for (const order of [forward, [...forward].reverse()]) {
    const legs = ends.map(() => null);
    for (const i of order) legs[i] = off(i, legs);
    for (let pass = 0, changed = true; changed && pass < AGAIN_PASSES; pass++) {
      changed = false;
      for (const i of order) {
        const leg = off(i, legs.filter((_, k) => k !== i));
        if (!same(leg, legs[i])) { legs[i] = leg; changed = true; }
      }
    }
    const v = value(legs);
    if (!best || v < best.v) best = { v, legs };
  }
  return best.legs;
}
// Metres of a route that go back over its own way, or right beside it
function again(g, pieces) {
  if (!pieces.length) return 0;
  const { repeat } = measure(g, pieces);
  return repeat + Math.max(0, besideItself(routeLine(g, pieces)) / 2 - repeat);
}
// Without the routes that go back over their own way more than the best one has to. Out and back: only the way out counts
function onceOnly(g, list) {
  const rated = list.map((r) => ({ r, twice: again(g, r.half) }));
  const best = rated.reduce((x, y) => (y.r.length + AGAIN * y.twice < x.r.length + AGAIN * x.twice ? y : x), rated[0]);
  return rated.filter((x) => x.twice <= best.twice + 30).map((x) => x.r);
}

export class PlanError extends Error {
  constructor(code, n, why) { super(code); this.code = code; this.n = n; this.why = why; }
}

// Where the walk may start: the place nearest to the pin, or with a flexible start (#109) trailheads around it.
// Returns [{ place, lat, lon, part, parkingM }]
function startsFor(g, req, ctx, minLen) {
  if (req.startWithin > 0) {
    const list = trailheads(g, req.start, req.startWithin * 1000, ctx.parking ?? [], minLen, req.type === 'loop');
    if (list.length) return list;
  }
  const at = snap(g, [req.start], minLen);
  return at ? [{ place: at.places[0], lat: req.start[0], lon: req.start[1], part: at.part, parkingM: null }] : [];
}

// A to B, or out and back to B (type 'back': the same way both times), through all waypoints.
// ctx: { heightAt, pace, parking, seen (routes not to show again), tick (async, lets a cancel through), onProgress }
export async function findDirect(g, req, ctx) {
  ctx.hardest = DIFFICULTIES[req.difficulty];
  const all = [];
  let ends = null;
  const flexible = req.startWithin > 0;
  const { waypoints } = req;
  const wild = wildLevel(req);
  const roadCosts = req.roads === null ? [1, 1.5, 2.5, 5] : flexible ? [2.5, 7, 25] : [1.5, 2.5, 4, 7, 12, 25, 60];
  for (const from of flexible ? startsFor(g, req, ctx, 0) : [{ lat: req.start[0], lon: req.start[1] }]) {
    const at = snap(g, [[from.lat, from.lon], ...waypoints, req.finish]);
    if (!at) continue;
    const s = at.places[0];
    const t = at.places[at.places.length - 1];
    const mine = [];
    const add = (way, plain) => {
      if (!way) return;
      const { pieces, marks } = way;
      const r = pieces.length ? finish(g, req.type === 'back' ? [...pieces, ...reversePieces(pieces)] : pieces, ctx) : null;
      if (r && !mine.some((x) => Math.abs(x.length - r.length) < 20 && Math.abs(x.road - r.road) < 20)) mine.push({ ...r, half: pieces, vias: marks, from, plain });
    };
    const orders = bestOrders([from.lat, from.lon], waypoints, req.finish, waypoints.length > 1 ? 2 : 1);
    // With "Wild route" the plain search comes first, to know how long the way is without it
    const tries = [...roadCosts.map((road) => [road, 0]), ...(wild ? roadCosts.filter((_, i) => i % 2 === 0).flatMap((road, i) => STRICT.filter((_, k) => !i || k % 2 === 0).map((x) => [road, x])) : [])];
    for (const [road, wildness] of tries) {
      const costs = costsOf(g, req, ctx, road, Math.max(road * 2, req.roads === null ? 4 : 12), road / 5, wildness);
      for (const order of orders) {
        await ctx.tick();
        const through = (c) => {
          const legs = legsThrough(g, [s, ...order.map((i) => at.places[1 + i]), t], c);
          if (!legs) return null;
          let m = 0;
          const marks = legs.slice(0, -1).map((leg) => { m += piecesLength(g, leg); return { m, lo: m, hi: m, fixed: true }; });
          return { pieces: legs.flat(), marks };
        };
        const way = through(costs);
        if (!way) break;
        add(way, !wildness);
        if (wildness && wildness < 1) continue;
        // A second way that keeps off the first one where it can
        await ctx.tick();
        add(through(dearer(costs, way.pieces, 1.6)), !wildness);
      }
      ctx.onProgress({ stage: 'search', found: all.length + mine.length });
    }
    if (mine.length) ends ??= at.places;
    all.push(...mine);
  }
  if (!all.length) throw new PlanError('noRoute');
  const size = (r) => (req.limit.hours ? r.hours : r.km) * comfort(r, req);
  const over = (r) => Math.max(0, used(r, req.limit) - 1);
  const plainly = (a, b) => (leastRoad(req) ? over(a) - over(b) : 0) || overRoad(a, req) + a.tooHard - overRoad(b, req) - b.tooHard || over(a) - over(b) || size(a) - size(b);
  const fresh = unseen(g, onceOnly(g, all), ctx);
  if (wild) {
    const [base] = onceOnly(g, all.filter((r) => r.plain)).sort(plainly);
    const found = wildest(fresh, base, req, TOWN_RATE);
    const best = wildest([...found, ...(await improve(g, found, base, req, ctx, TOWN_RATE)).values()], base, req, TOWN_RATE);
    if (!best.length) throw new PlanError('noOther');
    // The way without "Wild route" is shown too when it is clearly shorter, so the person can weigh them
    const routes = distinct(g, best, [
      { share: 0.85, only: (r, out) => out.length < 2 && (r !== base || r === best[0]) }, { share: 0.97, only: (r, out) => r === base && worthBase(base, out) }, { share: 0.85 },
    ]);
    return { routes, base, moved: movedPoints(req, ends) };
  }
  const list = fresh.sort(plainly);
  // Also show a clearly shorter way that goes over the road limit, so the person can weigh it
  const shortest = Math.min(...list.map(size));
  const routes = distinct(g, list, [
    { share: 0.85, only: (r, out) => out.length < 2 },
    { share: 0.85, only: (r, out) => size(r) === shortest && shortest < 0.85 * Math.min(...out.map(size)) },
    { share: 0.85 },
  ]);
  return { routes, moved: movedPoints(req, ends) };
}

// ---------- Waypoints in the order the person set them ----------
// The route goes from one to the next by the shortest way, whatever kind it is, but never back over the way it came when there
// is another one. Limits are only checked, they do not lead to detours.
const DIRECT = { road: 1.2, big: 2 }; // hardly any preference: a path instead of a street next to it
const SET_BESIDE_M = 25; // a waypoint may be meant for a way this much farther away than the nearest one
const SET_WAYS = 4;
const SET_WEIGHT = 3; // a metre between waypoint and way counts as much as this many metres of detour
const TURN_CUT_M = 40; // a waypoint this little off the route is not worth walking in and out
const directCosts = (g, ctx) => edgeCosts(g, { kinds: [], hardest: ctx.hardest, ...DIRECT });
const piecesLength = (g, pieces) => pieces.reduce((m, x) => m + pieceLength(g, x), 0);

export async function findInOrder(g, req, ctx) {
  ctx.hardest = DIFFICULTIES[req.difficulty];
  const loop = req.type === 'loop';
  const direct = directCosts(g, ctx);
  const goals = [...req.waypoints, loop ? null : req.finish]; // null: back at the start
  const [first] = req.waypoints;
  const last = goals.at(-1) ?? req.waypoints.at(-1);
  const around = (s) => metres(s.lat, s.lon, ...first) + (loop ? metres(s.lat, s.lon, ...last) : 0);
  // With a flexible start: the pin or one of the trailheads around it, whichever makes the route shortest
  const pin = { lat: req.start[0], lon: req.start[1], parkingM: null };
  const starts = req.startWithin > 0 ? [pin, ...startsFor(g, req, ctx, 0).sort((a, b) => around(a) - around(b)).slice(0, 3)] : [pin];

  // Which of the ways beside it each point is meant for: those that make the whole route the most direct
  const places = async (from) => {
    const points = [[from.lat, from.lon], ...goals.filter(Boolean)];
    const at = snap(g, points);
    if (!at) return null;
    const ways = points.map((p) => placesNear(g, p, at.part, SET_BESIDE_M, SET_WAYS));
    let best = null;
    // A loop ends on the way it started on
    for (const home of loop ? ways[0] : [null]) {
      let row = (home ? [home] : ways[0]).map((place) => ({ place, cost: place.m * SET_WEIGHT, before: null }));
      for (const next of [...ways.slice(1), ...(home ? [[home]] : [])]) {
        await ctx.tick();
        row = next.map((place) => {
          let to = null;
          for (const x of row) {
            const key = `${x.place.e} ${x.place.p} ${place.e} ${place.p}`;
            if (!legs.has(key)) {
              const leg = route(g, x.place, place, direct);
              legs.set(key, leg ? leg.reduce((sum, y) => sum + (pieceLength(g, y) / (g.eLen[y.e] || 1)) * direct.cost[y.e], 0) : Infinity);
            }
            const cost = x.cost + legs.get(key) + place.m * SET_WEIGHT;
            if (!to || cost < to.cost) to = { place, cost, before: x };
          }
          return to;
        });
      }
      const end = row.reduce((x, y) => (y.cost < x.cost ? y : x));
      if (!best || end.cost < best.cost) best = end;
    }
    const out = [];
    for (let x = best; x; x = x.before) out.unshift(x.place);
    return Number.isFinite(best.cost) ? { cost: best.cost, places: out, from } : null;
  };
  const legs = new Map(); // costs of the ways between two places
  let set = null;
  for (const from of starts) {
    const x = await places(from);
    ctx.onProgress({ stage: 'search', found: x ? 1 : 0 });
    if (x && (!set || x.cost < set.cost)) set = x;
  }
  if (!set) throw new PlanError('noRoute');

  // The route through the chosen places: the shortest way to the next one that does not go back over the way before it
  const through = (costs) => {
    const parts = legsThrough(g, set.places, costs)?.map((x) => [...x]);
    if (!parts) return null;
    for (let i = 1; i < parts.length; i++) {
      const [a, b] = [[...parts[i - 1]], [...parts[i]]];
      const before = piecesLength(g, a) + piecesLength(g, b);
      cutTurnBack(a, b);
      if (a.length && b.length && before - piecesLength(g, a) - piecesLength(g, b) <= TURN_CUT_M) { parts[i - 1] = a; parts[i] = b; }
    }
    const pieces = parts.flat();
    let m = 0;
    const vias = parts.slice(0, -1).map((x) => { m += piecesLength(g, x); return { m, lo: m, hi: m, fixed: true }; });
    const r = pieces.length ? finish(g, req.type === 'back' ? [...pieces, ...reversePieces(pieces)] : pieces, ctx) : null;
    return r && { ...r, half: pieces, vias, from: set.from, legs: parts.map((x) => piecesLength(g, x)) };
  };
  const list = [];
  const add = async (costs) => { await ctx.tick(); list.push(through(costs)); };
  // "Show other routes" keeps off those shown before
  const straight = (ctx.seen ?? []).reduce((c, pieces) => dearer(c, pieces, 2.5), direct);
  await add(straight);
  const [base] = list; // the shortest way
  const wild = wildLevel(req);
  // "Wild route" is the one setting that leads the route off the shortest way between the waypoints
  if (wild) for (const share of STRICT) await add(wilder(g, req, straight, share));
  for (const road of roadFactors(req)) await add(costsOf(g, req, ctx, road));
  const fresh = unseen(g, onceOnly(g, list.filter(Boolean)), ctx);
  const near = wild ? wildest(fresh, base, req, 0.5) : fresh;
  const all = wild ? wildest([...near, ...(await improve(g, near, base, req, ctx, 0.5)).values()], base, req, 0.5) : near;
  if (!all.length) throw new PlanError('noOther');
  const [main] = all;
  // Another one only if it has clearly less road, or more of the footpaths wanted, and is no long way round
  const worth = (r, out) => !out.length || (r === base && wild && worthBase(base, out)) || (r.length < 1.5 * main.length
    && (overRoad(r, req) < overRoad(main, req) - 100 || r.tooHard < main.tooHard - 50 || (req.footpaths && r.path / r.length > main.path / main.length + 0.1)));
  const routes = distinct(g, all, [{ share: 0.9, only: worth }]);
  // Where the map has no direct way from one point to the next
  const points = [[set.from.lat, set.from.lon], ...goals.map((p) => p ?? [set.from.lat, set.from.lon])];
  const legLengths = set.places.slice(1).map((b, i) => piecesLength(g, route(g, set.places[i], b, direct)));
  const detours = legLengths.flatMap((m, i) => {
    const line = metres(...points[i], ...points[i + 1]);
    return m > 3 * line && m > line + 300 ? [{ from: i, to: i + 1 === legLengths.length ? null : i + 1, m, line }] : [];
  });
  return {
    routes, detours, base: wild ? base : null, shortest: { km: Math.min(...routes.map((r) => r.km)), hours: Math.min(...routes.map((r) => r.hours)) },
    moved: movedPoints(req, loop ? set.places.slice(0, -1) : set.places),
  };
}

// How far each point of the plan was moved to reach a way that may be walked. places: start, waypoints, finish
function movedPoints(req, places) {
  const points = [['start', req.start], ...req.waypoints.map((p) => ['waypoint', p]), ...(req.finish ? [['finish', req.finish]] : [])];
  return places.map((p, i) => ({ what: points[i][0], n: i, at: points[i][1], m: p.m }));
}

// Loops from the start through all waypoints. With a length or time they come close to it, without they are
// as short as the waypoints allow.
export async function findLoops(g, req, ctx) {
  ctx.hardest = DIFFICULTIES[req.difficulty];
  const aim = hasAim(req);
  // Metres to aim for; by time only a first guess. Without an aim: the straight lines between the points
  const round = [req.start, ...bestOrders(req.start, req.waypoints, req.start, 1)[0].map((i) => req.waypoints[i]), req.start];
  const direct = round.reduce((sum, p, i) => (i ? sum + metres(...round[i - 1], ...p) : 0), 0);
  const target = aim ? req.maxKm * 1000 : Math.max(1000, direct * 1.3);
  const starts = startsFor(g, req, ctx, target / 2);
  if (!starts.length) throw new PlanError('noPaths');
  const time = ctx.searchMs ?? LOOP_SEARCH_MS;
  const all = [];
  const search = (from, ms, enough) => loopsFrom(g, req, ctx, from, target, ms, enough, all);
  if (starts.length === 1) await search(starts[0], time, LOOP_ENOUGH);
  else {
    // A short look at every start, then a long one at the best
    for (const from of starts) await search(from, time / 2 / starts.length, LOOP_FEW);
    rate(all, req);
    if (all.length) await search(all[0].from, time / 2, LOOP_ENOUGH);
  }
  if (!all.length) {
    throw new PlanError(g.militaryShare > 0.3 ? 'noLoopMilitary' : ctx.deadEnd ? 'deadEnd' : ctx.lost !== undefined ? 'waypoint' : 'noLoop', ctx.lost);
  }
  let base = null; // without "Wild route"
  const answer = async (found) => {
    const routes = wildLevel(req) ? await wilderLoops(found) : found;
    return { routes, base, shortest: { km: Math.min(...list.map((r) => r.km)), hours: Math.min(...list.map((r) => r.hours)) }, // to tell when a limit cannot be kept
    moved: movedPoints(req, [starts[0].place, ...routes[0].touched]) };
  };
  const wilderLoops = async (found) => {
    const better = await improve(g, found, base, req, ctx, TOWN_RATE);
    return better.size ? distinct(g, found.map((r) => better.get(r) ?? r), [{ share: 0.85 }]) : found;
  };
  let list = unseen(g, all, ctx);
  // Without a length to use up, "Wild route" may make the loop only so much longer
  if (wildLevel(req) && !aim) {
    const plain = { ...req, wild: 0 };
    const clean = all.filter((r) => r.repeat - r.stems <= TWICE_M);
    [base] = rate([...(clean.length ? clean : all)], plain);
    const near = list.filter((r) => notTooLong(r, base, req));
    if (near.length) list = near;
  }
  // Loops that go a stretch both ways only if there is no other
  const least = Math.min(...list.map((r) => r.repeat - r.stems));
  if (req.waypoints.length) list = list.filter((r) => r.repeat - r.stems <= Math.max(TWICE_M, least * 1.3));
  // With waypoints there may be no loop that keeps every limit
  const within = list.filter((r) => used(r, req.limit) <= 1);
  const keeps = (r) => used(r, req.limit) <= 1 && roadLimitKept(r, req) && r.tooHard === 0;
  if (within.some(keeps)) list = within;
  if (req.waypoints.length && (!list.some(keeps) || (leastRoad(req) && !aim))) return answer(nearest(g, list, req));
  rate(list, req);
  const fits = (r) => roadLimitKept(r, req) && overClimb(r, req) === 0 && r.tooHard === 0;
  const full = (r) => !aim || used(r, req.limit) > LOOP_FULL;
  // Close to the wanted length first. One shorter loop only if it alone keeps the road limit, more only if there is nothing else
  let routes = distinct(g, list, [
    { share: 0.6, only: (r) => full(r) && fits(r) }, { share: 0.75, only: (r) => full(r) && fits(r) },
    { share: 0.6, only: (r, out) => fits(r) && !out.length },
    { share: 0.6, only: full }, { share: 0.75, only: full }, { share: 0.85, only: full },
  ]);
  if (!routes.some(full)) routes = distinct(g, list.sort((a, b) => used(b, req.limit) - used(a, req.limit)), [{ share: 0.6 }]);
  return answer(routes);
}

// No loop keeps all limits: the best compromise, the one nearest to the length, time and climb allowed, and the
// one with the least road, so the person can weigh them.
function nearest(g, list, req) {
  const shortest = Math.min(...list.map((r) => r.length * comfort(r, req)));
  const aim = hasAim(req) || Boolean(req.limit.up);
  const over = (r) => (aim ? Math.max(0, used(r, req.limit) - 1) : (r.length * comfort(r, req)) / shortest - 1);
  const road = (r) => (overRoad(r, req) + r.tooHard * 2 + (req.roads === null ? 0 : r.big)) / (leastRoad(req) ? ROAD_WEIGHT / 3 : ROAD_WEIGHT) + loudShare(r, req);
  const twice = (r) => ((r.repeat + 2 * r.beside) / r.length) * 2;
  const by = (value) => [...list].sort((a, b) => value(a) - value(b));
  const tracks = (r) => (aim ? comfort(r, req) : 0);
  const score = (weight) => (r) => over(r) * weight + road(r) + twice(r) + tracks(r);
  const best = by(score(2));
  const total = (r) => r.length * comfort(r, req);
  // Not worth showing beside x: longer without less road, or much longer for little less
  const poorer = (r, x) => total(r) > 1.05 * total(x) && road(x) - road(r) < 2 * (total(r) / total(x) - 1);
  const picks = [best[0], by(score(20))[0], by(score(0.2))[0]];
  return distinct(g, [...picks, ...best], [
    { share: 0.85, only: (r) => picks.includes(r) }, { share: 0.6 }, { share: 0.75 }, { share: 0.85 },
  ].map(({ share, only = () => true }) => ({ share, only: (r, out) => only(r) && !out.some((x) => poorer(r, x)) })));
}
const ROAD_WEIGHT = 1500; // this many metres on roads too many count as much as a loop half as long again as allowed

// What the loud places on a loop count, as a share of its length
const loudShare = (r, req) => avoided(r, req) / r.length;

// Best loops first
function rate(list, req) {
  const shortest = Math.min(...list.map((r) => r.length * comfort(r, req)));
  for (const r of list) {
    const over = overRoad(r, req) + r.tooHard + (req.roads === null ? 0 : r.big);
    const size = hasAim(req) ? Math.abs(1 - used(r, req.limit)) + comfort(r, req) : (r.length * comfort(r, req)) / shortest - 1;
    r.score = size * 1.2 + ((r.repeat + 2 * r.beside) / r.length) * 2 + over / 150 + overClimb(r, req) / 40 + 1.2 * loudShare(r, req);
  }
  return list.sort((a, b) => a.score - b.score);
}

// Loops from one start, added to `all`. First the shortest rounds through the waypoints, then rounds with extra
// corners in every direction, moved nearer or farther until the length or time fits. Ends after `ms`, or with
// `enough` good loops.
async function loopsFrom(g, req, ctx, from, target, ms, enough, all) {
  const aim = hasAim(req);
  const roadCosts = roadFactors(req).map((road, i) => costsOf(g, req, ctx, road, road * 2, i ? 2.5 : 1, i ? 0.05 : 0.4));
  // Among waypoints the only short round may be along roads: that one is looked for as well
  const stopCosts = !req.waypoints.length || req.roads === null ? [...roadCosts] : [...roadCosts, costsOf(g, req, ctx, 2, 12)];
  // And the really shortest one, whatever kind of path it is on: it tells whether the length or time can be kept at all
  const plain = edgeCosts(g, { kinds: [], hardest: ctx.hardest, road: 1, big: 2 });
  if (req.waypoints.length) stopCosts.unshift(plain);
  // And the one without "Wild route", to know how much longer it makes the loop
  const wild = wildLevel(req);
  if (req.waypoints.length && wild) stopCosts.push(costsOf(g, req, ctx, roadFactors(req)[0], undefined, 1, 0));
  // From a dead end, the way to the nearest loops is walked both ways. All corners must lie on those loops
  const entry = wayToLoops(g, from.place, target / 2, roadCosts[0]);
  if (!entry) return;
  const { place: start, stem, core } = entry;
  const lengthOf = (pieces) => pieces.reduce((m, x) => m + pieceLength(g, x), 0);
  const stemLen = lengthOf(stem);
  if (!req.waypoints.length && stemLen > STEM_MAX * target) { ctx.deadEnd = true; return; }
  // Waypoints: { place, stem (the way there and back when it is on a dead end), m, point }
  const stops = [];
  for (const [i, point] of req.waypoints.entries()) {
    const stop = placeOnLoops(g, point, from.place, core, roadCosts[0]);
    if (!stop) { ctx.lost = i + 1; return; }
    stops.push({ ...stop, point: pointAt(g, stop.place.e, stop.place.p) });
  }
  const stems = stemLen + stops.reduce((m, x) => m + lengthOf(x.stem), 0);
  const [lat0, lon0] = pointAt(g, start.e, start.p);
  const home = [lat0, lon0];
  const cores = loopParts(g).core;
  // Corners: junctions on trails that can be reached from the start, of the wanted kinds if there are enough
  let corners = [];
  const wanted = [];
  const area = [home, ...stops.map((x) => x.point)];
  for (let v = 0; v < g.nV; v++) {
    if (cores[v] !== core) continue;
    let trail = false; let chosen = false;
    for (let k = g.first[v]; k < g.first[v + 1]; k++) {
      const e = g.adj[k] >> 1;
      if (g.eShut[e]) continue;
      const w = g.ways[g.eWay[e]];
      if (w.c === 'T') trail = true;
      if (isWanted(w, req.kinds) && (!req.footpaths || isFootpath(w))) chosen = true;
    }
    const i = g.vNode[v];
    // A corner in a loud place would lead the loop there
    if (wild && g.loudAt(g.lat[i], g.lon[i]) & wild.mask) continue;
    if (!trail || area.every((p) => metres(g.lat[i], g.lon[i], ...p) >= target / 2)) continue;
    corners.push(v);
    if (chosen) wanted.push(v);
  }
  if (wanted.length >= CORNERS_MIN) corners = wanted;
  const cornerAt = ([lat1, lon1], bearing, d) => {
    const lat = lat1 + (d * Math.cos(bearing)) / 111195;
    const lon = lon1 + (d * Math.sin(bearing)) / 111195 / g.cosLat;
    let best = -1; let bestD = Infinity;
    for (const v of corners) {
      const i = g.vNode[v];
      const x = (g.lon[i] - lon) * g.cosLat; const y = g.lat[i] - lat;
      const dd = x * x + y * y;
      if (dd < bestD) { bestD = dd; best = v; }
    }
    return best;
  };

  let good = 0;
  const known = new Set();
  // Adds a loop (without the stem of the start). Returns how much of the limits it uses
  const addLoop = (loop, marks) => {
    const r = finish(g, [...stem, ...loop, ...reversePieces(stem)], ctx);
    if (!r) return 0;
    const share = used(r, req.limit);
    const key = `${Math.round(r.length)} ${Math.round(r.road)}`;
    const twice = r.repeat - stems;
    // Without waypoints only clean loops within the limits. With them, others are kept in case there is nothing better
    if (known.has(key) || (!stops.length && (share > 1 || (aim && share <= 0.4) || twice > TWICE_M || r.repeat > STEM_MAX * r.length + TWICE_M))) return share;
    known.add(key);
    r.beside = Math.max(0, besideItself(r.line) - 2 * r.repeat);
    if (!stops.length && r.beside > Math.max(100, 0.02 * r.length)) return share;
    Object.assign(r, { from, stems, vias: marks.map((m) => ({ m: m + stemLen, lo: m + stemLen, hi: m + stemLen, fixed: true })), touched: stops.map((x) => ({ m: x.m })) });
    all.push(r);
    if (share <= 1 && (!aim || share > 0.85) && twice <= TWICE_M && r.tooHard === 0 && overRoad(r, req) + (req.roads === null ? 0 : r.big) === 0) good++;
    return share;
  };
  // Adds the loops in a walk with corners only. Returns how much of the limits the longest one uses
  const consider = (walk) => {
    const pieces = trimSpurs(walk);
    let longest = 0;
    for (const loop of pieces.length ? realLoops(g, pieces) : []) {
      if (lengthOf(loop.stem) <= TWICE_M) longest = Math.max(longest, addLoop(loop.pieces, []));
    }
    return longest;
  };
  // The round start -> goals -> start, that keeps off its own way where it can. goals: [{ place, stop (index) or null }]
  const round = (goals, costs) => {
    const walked = createWalked(g);
    const legs = [];
    let here = start;
    for (const goal of [...goals, { place: start, stop: null }]) {
      const leg = route(g, here, goal.place, costs, walked, TWICE_FACTOR);
      if (!leg) return null;
      walked.add(leg);
      legs.push({ pieces: leg, stop: goal.stop });
      here = goal.place;
    }
    return legs;
  };
  // Adds the round through all stops, and through corners if given. Returns { share, loop } or null
  const roundTrip = (order, costs, extra = []) => {
    const goals = [...stops.map((x, i) => ({ place: x.place, stop: i })), ...extra.map((v) => ({ place: vertexPlace(g, v), stop: null }))];
    const legs = round(order.map((i) => goals[i]), costs);
    if (!legs) return null;
    if (!stops.length) return { share: consider(legs.flatMap((x) => x.pieces)) };
    const loop = [];
    const marks = stops.map(() => 0);
    let m = 0;
    for (const { x, stops: here } of tidyLoop(g, legs)) {
      loop.push(x);
      m += pieceLength(g, x);
      for (const i of here) {
        const way = stops[i].stem;
        loop.push(...way, ...reversePieces(way));
        marks[i] = m + lengthOf(way);
        m += 2 * lengthOf(way);
      }
    }
    if (!loop.length) return null;
    return { share: addLoop(loop, marks.sort((a, b) => a - b)), loop };
  };
  const pause = async () => { await ctx.tick(); ctx.onProgress({ stage: 'search', found: all.length }); };

  const begin = Date.now();
  if (stops.length) {
    // The shortest rounds; each time again with the ways found before made dearer, so the next ones differ
    // In which order: by the length of the ways between the points, not by straight lines
    const nodes = [start, ...stops.map((x) => x.place)];
    const far = nodes.map(() => []);
    for (let i = 0; i < nodes.length; i++) {
      for (let k = i + 1; k < nodes.length; k++) {
        const way = route(g, nodes[i], nodes[k], plain, null, 1);
        far[i][k] = way ? lengthOf(way) : Infinity;
        far[k][i] = far[i][k];
      }
      await ctx.tick();
    }
    for (const order of bestOrders(home, stops.map((x) => x.point), home, 4, (i, k) => far[i + 1][k + 1])) {
      for (const first of stopCosts) {
        let costs = first;
        for (let k = 0; k < 4; k++) {
          if (Date.now() > begin + ms * 0.5) break;
          await pause();
          const trip = roundTrip(order, costs) ?? {};
          // The other way round, other ways can be free at the end
          roundTrip([...order].reverse(), costs);
          if (!trip.loop) break;
          costs = dearer(costs, trip.loop, 1.7);
        }
      }
    }
    if (!aim && good >= LOOP_SHOW) return;
    // Room for a detour?
    if (aim && all.length && all.every((r) => used(r, req.limit) > 0.95)) return;
  }
  if (corners.length < 2) return;
  const until = begin + ms * (stops.length ? 1 : 0.6);
  let reach = stops.length ? 0.12 : 0.25; // distance to the corners as a share of the loop's length; learned on the way
  const shapes = stops.length ? [null, 1.05, 2.1] : LOOP_SHAPES; // null: one extra corner
  search:
  for (const [shape, turn] of [...shapes.map((x) => [x, 0]), ...shapes.map((x) => [x, 0.5])]) {
    if (turn && good >= LOOP_FEW) break; // a second round, with bearings in between, only when little was found
    for (const costs of roadCosts) {
      for (let i = 0; i < BEARINGS; i++) {
        const bearing = ((((i * 7) % BEARINGS) + turn) * 2 * Math.PI) / BEARINGS;
        const centre = area[i % area.length];
        let d = reach;
        for (let tries = 0; tries < 4; tries++) {
          if (Date.now() > until || good >= enough) break search;
          await ctx.tick();
          const extra = [cornerAt(centre, bearing, target * d), ...(shape === null ? [] : [cornerAt(centre, bearing + shape, target * d)])];
          const points = [...stops.map((x) => x.point), ...extra.map((v) => [g.lat[g.vNode[v]], g.lon[g.vNode[v]]])];
          const trip = roundTrip(stops.length ? bestOrders(home, points, home, 1)[0] : [0, 1], costs, extra);
          if (!trip) break;
          if (!aim) break; // any detour will do
          const u = trip.share;
          if (u > 0.85 && u <= 1) { reach += (d - reach) * 0.3; break; }
          d = Math.min(0.5, d * (u ? Math.max(0.5, Math.min(1.7, 0.94 / u)) : 1.7));
        }
        ctx.onProgress({ stage: 'search', found: all.length });
      }
    }
  }
  if (good >= LOOP_FEW || stops.length) return;
  // Few loops: the paths around here have many dead ends. Look for round trips through one corner after another,
  // spread over the area
  const step = corners.length % 7 ? 7 : 11;
  for (const costs of roadCosts) {
    const trip = roundTrips(g, start, costs);
    for (let i = 0; i < Math.min(corners.length, TRIPS_MAX); i++) {
      if (Date.now() > begin + ms || good >= enough) return;
      if (i % 10 === 0) await pause();
      const pieces = trip(corners[(i * step) % corners.length]);
      if (pieces?.length) consider(pieces);
    }
  }
}

// One change to a route made by hand (#108): a point dragged off the line, moved or removed.
// edit: { track, vias, at, index, to }, see editRoute
export function changeRoute(g, req, edit, ctx) {
  ctx.hardest = DIFFICULTIES[req.difficulty];
  const pieces = fromTrack(g, edit.track);
  if (!pieces?.length) throw new PlanError('noEdit');
  const [road] = roadFactors(req);
  // What is put somewhere by hand goes there, whatever the settings say; letting go of a point leaves the way to them
  const costs = edit.to ? handCosts(g, edit) : req.inOrder ? wilder(g, req, directCosts(g, ctx)) : costsOf(g, req, ctx, road);
  // Out and back: the way out is changed, and the way back follows it
  const back = req.type === 'back';
  const half = back ? pieces.reduce((m, x) => m + pieceLength(g, x), 0) : 0;
  const at = back && edit.at > half ? 2 * half - edit.at : edit.at;
  const changed = editRoute(g, pieces, edit.vias, { ...edit, at }, costs, req.inOrder ? 1 : 3);
  const r = changed && finish(g, back ? [...changed.pieces, ...reversePieces(changed.pieces)] : changed.pieces, ctx);
  if (!r) throw new PlanError(edit.to ? 'noEdit' : 'noOtherWay');
  return { ...r, half: changed.pieces, vias: changed.vias };
}

// Costs for a point put on the map by hand: the shortest way through it. A road counts like a path when the point is on
// one; otherwise a path is taken instead of the street next to it. Closed ways stay closed: then an error says why.
const POINTING_M = 15;
function handCosts(g, { to, exact = POINTING_M }) {
  const near = snap(g, [to])?.places[0];
  const why = closedAt(g, to, near?.m ?? Infinity, exact);
  if (why) throw new PlanError('closed', null, why);
  const onRoad = near && g.ways[g.eWay[near.e]].c !== 'T';
  return edgeCosts(g, { kinds: [], hardest: 0, ...(onRoad ? { road: 1, big: 1 } : DIRECT) });
}

// A line drawn by hand becomes part of the route. edit: { track, vias, draw: [[lat, lon]], ends (metres) }; g has the
// lines drawn before. Returns { g, r }: the network with the new line too
const drawable = (g, edit) => {
  const line = simplify(edit.draw);
  const why = closedAlong(g, line);
  if (why) throw new PlanError('closed', null, why);
  return line;
};
const drawError = (why) => new PlanError({ ends: 'drawEnds', onDrawn: 'drawOnDrawn' }[why] ?? 'noEdit');
export function drawOnRoute(base, req, edit, ctx) {
  ctx.hardest = DIFFICULTIES[req.difficulty];
  const lines = edit.drawn ?? {};
  const g0 = withDrawn(base, lines);
  const pieces = fromTrack(g0, edit.track);
  if (!pieces?.length) throw new PlanError('noEdit');
  const id = Math.min(0, ...Object.keys(lines).map(Number)) - 1;
  const make = (line) => {
    const g = withDrawn(base, { ...lines, [id]: line });
    return { g, id, piece: { e: g.drawn.get(id), from: 0, to: line.length - 1 } };
  };
  const done = drawRoute(g0, pieces, edit.vias, drawable(base, edit), edit.ends, edgeCosts(base, { kinds: [], hardest: 0, ...DIRECT }), make);
  if (done.why) throw drawError(done.why);
  const { g } = done;
  const r = finish(g, req.type === 'back' ? [...done.pieces, ...reversePieces(done.pieces)] : done.pieces, ctx);
  return { g, r: { ...r, half: done.pieces, vias: done.vias } };
}

// One change by hand to the trail of a loaded file. edit: { points, vias, at, index, to }
export async function changeTrack(g, req, edit, ctx, heightsAt) {
  ctx.hardest = DIFFICULTIES[req.difficulty];
  if (edit.draw) {
    const drawn = await drawTrack(g, edit.points, edit.vias, edit.marks, { line: drawable(g, edit), ends: edit.ends }, edgeCosts(g, { kinds: [], hardest: 0, ...DIRECT }), heightsAt);
    if (drawn.why) throw drawError(drawn.why);
    return trackRoute(drawn.analysis, drawn.vias, drawn.marks);
  }
  const done = await editTrack(g, edit.points, edit.vias, edit.marks, edit, edit.to ? handCosts(g, edit) : directCosts(g, ctx), heightsAt);
  if (!done) throw new PlanError(edit.to ? 'noEdit' : 'noOtherWay');
  return trackRoute(done.analysis, done.vias, done.marks);
}

const linesOf = (g, pieces) => Object.fromEntries(pieces.map((x) => g.ways[g.eWay[x.e]]).filter((w) => w.c === 'H')
  .map((w) => [w.id, [...w.nodes].map((i) => [g.lat[i], g.lon[i]])]));

// The waypoints where the route turns back over the way it came: their numbers
function turningPoints(g, r) {
  const at = r.vias.map((v) => v.m);
  const before = new Map(); // edge -> [{ leg, lo, hi }] walked so far
  const out = new Map();
  let m = 0;
  for (const x of r.half) {
    const l = pieceLength(g, x);
    const leg = at.filter((v) => v <= m + l / 2).length;
    const [lo, hi] = [Math.min(x.from, x.to), Math.max(x.from, x.to)];
    const list = before.get(x.e) ?? [];
    for (const y of list) {
      const part = { e: x.e, from: Math.max(lo, y.lo), to: Math.min(hi, y.hi) };
      if (y.leg === leg - 1 && part.to > part.from) out.set(leg, (out.get(leg) ?? 0) + pieceLength(g, part));
    }
    before.set(x.e, [...list, { leg, lo, hi }]);
    m += l;
  }
  return [...out].filter(([, metresBack]) => metresBack > 50).map(([n]) => n).sort((a, b) => a - b);
}

// How quiet a route is
const wildOf = (g, r, req) => wildFigures(g, r.line, ownPoints(req), metres);
export const figures = (g, r, req) => ({ km: r.km, ...wildOf(g, r, req) });

// The towns on a route, for "Go around": [{ name (null = not known), m, lo, hi, own, extraM (how much longer the way around
// is; null when there is none) }]
const TOWN_MIN_M = 50;
function townsOf(g, r, req) {
  const list = stretches(g, r, req).filter((x) => x.m >= TOWN_MIN_M);
  if (!list.length) return list;
  const costs = aroundCosts(g, req, { hardest: DIFFICULTIES[req.difficulty] });
  return list.map((x) => {
    const way = x.own ? null : aroundTown(g, r, x, costs);
    return { ...x, name: townAt(g.store, x.at, metres), extraM: way ? way.extra * (req.type === 'back' ? 2 : 1) : null };
  });
}
// "Go around": edit: { track, vias, around: { lo, hi } }
export function goAround(g, req, edit, ctx) {
  ctx.hardest = DIFFICULTIES[req.difficulty];
  const pieces = fromTrack(g, edit.track);
  if (!pieces?.length) throw new PlanError('noEdit');
  const whole = req.type === 'back' ? [...pieces, ...reversePieces(pieces)] : pieces;
  const r = { ...finish(g, whole, ctx), half: pieces, vias: edit.vias };
  const { lo, hi } = edit.around;
  const town = stretches(g, r, req).find((x) => x.lo < hi && x.hi > lo);
  const way = town && aroundTown(g, r, town, aroundCosts(g, req, ctx));
  if (!way) throw new PlanError('noAround');
  return put(g, r, way, req, ctx);
}

// What the planner screen needs of a route
export function describe(g, r, req) {
  const { notes, trails } = routeNotes(g, r.pieces);
  return {
    ...wildOf(g, r, req), towns: townsOf(g, r, req),
    points: r.points, km: r.km, up: r.up, down: r.down, hours: r.hours, ways: r.ways,
    roadM: r.road, crossingM: r.crossing, bigRoadM: r.big, pathM: r.path, ungradedM: r.ungraded, hardest: r.hardest, markedM: r.marked, unknownM: r.unknown, repeatM: r.repeat,
    overRoadM: leastRoad(req) ? 0 : overRoad(r, req), overUpM: overClimb(r, req), tooHardM: r.tooHard,
    overKm: Boolean(req.limit.km && r.km > req.limit.km * 1.0001), overTime: Boolean(req.limit.hours && r.hours > req.limit.hours * 1.0001),
    short: req.type === 'loop' && !req.inOrder && hasAim(req) && used(r, req.limit) <= LOOP_FULL, stemM: r.stems ?? 0, backAt: req.inOrder ? turningPoints(g, r) : [], notes, trails,
    track: toTrack(g, r.half ?? r.pieces), vias: r.vias ?? [],
    // What the person did by hand: { road, drawn } as parts of the route, and the drawn lines of `track` by their id
    marks: marksOf(g, r.pieces), drawn: linesOf(g, r.half ?? r.pieces),
    // With a flexible start: where this route starts
    from: r.from && req.startWithin > 0 ? { m: metres(...req.start, r.points[0].lat, r.points[0].lon), parkingM: r.from.parkingM } : null,
  };
}
