// Removing routes found (the bin, and "Continue with this one"). A route keeps its number and colour when others go:
// result.nos holds the numbers of those left, and is missing while none was removed.

import { DETOUR } from './wild.js';

export const noOf = (result, i) => result.nos?.[i] ?? i;

// What is left when only the routes with these positions stay: the parts of the state of PlanHike.jsx that change.
// result.gone: the tracks of those removed, so that "Show other routes" does not bring them back
export function keepRoutes({ result, chosen, ticks, names }, keep) {
  const { routes } = result;
  const at = (i) => keep.indexOf(i);
  // The chosen route went: the next one is chosen, or the last
  const next = keep.find((i) => i >= chosen) ?? keep[keep.length - 1];
  return {
    result: {
      ...result, routes: keep.map((i) => routes[i]), nos: keep.map((i) => noOf(result, i)),
      gone: [...(result.gone ?? []), ...routes.filter((_, i) => !keep.includes(i)).map((r) => r.track).filter(Boolean)],
    },
    chosen: at(next),
    ticks: ticks.filter((i) => keep.includes(i)).map(at),
    names: Object.fromEntries(keep.flatMap((i, k) => (names[i] === undefined ? [] : [[k, names[i]]]))),
  };
}

// "Continue with this one": earlier searches go too, only the trail of an opened file stays, to go back to
export function keepOnly(state, i) {
  const left = keepRoutes(state, [i]);
  const tracks = [];
  let before = state.result.before;
  for (; before && !before.loaded; before = before.before) tracks.push(...before.routes.map((r) => r.track).filter(Boolean), ...(before.gone ?? []));
  return { ...left, result: { ...left.result, before: before ?? null, gone: [...left.result.gone, ...tracks] } };
}

// Which routes Compare shows after some were removed. picks: { a, b, c } as positions in its list of n (b null: another
// file or plan; c null: only two); isGone(i). Returns { a, b, c }, or null when there is nothing left to compare
export function picksLeft({ a, b, c }, n, isGone) {
  const there = [a, b, c].filter((i) => i !== null && !isGone(i));
  const free = Array.from({ length: n }, (_, i) => i).filter((i) => !isGone(i) && !there.includes(i));
  if (b === null) {
    const [first, third = null] = there.length ? there : free.slice(0, 1);
    return first === undefined ? null : { a: first, b: null, c: third };
  }
  const [first, other, third = null] = there.length < 2 ? [...there, ...free].slice(0, 2) : there;
  return other === undefined ? null : { a: first, b: other, c: third };
}

// Two searches with the same key find the same routes. The pace counts only when the time is limited: otherwise it changes
// how long a route takes, not which routes there are. Fields that a plan of an older version does not have count as not set
export function searchKey({ pace, limit, inOrder, footpaths, startWithin, waypoints, wild, detour, ...rest }) {
  return JSON.stringify([
    Object.entries(rest).sort(([a], [b]) => (a < b ? -1 : 1)), limit?.km ?? null, limit?.hours ?? null, limit?.up ?? null,
    Boolean(inOrder), Boolean(footpaths), wild || 0, wild ? detour ?? DETOUR : null, startWithin || 0, waypoints ?? [], limit?.hours ? Object.entries(pace ?? {}).filter(([, v]) => v != null).sort(([a], [b]) => (a < b ? -1 : 1)) : null,
  ]);
}
