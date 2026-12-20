// Key climbs and descents (issue #21): the longest continuous steep sections of a trail.
// slopes[i] is the slope (%) of the line from point i to i + 1, measured over >= 50 m; null across a gap.

export const STEEP_PCT = 10; // a section is steep when its slope is at least this (up or down)
export const MAX_BREAK_M = 100; // flatter pieces shorter than this do not end a section
export const MIN_HEIGHT_M = 20; // sections with less height change are left out
export const TOP_N = 3;

// Returns { climbs: [...], descents: [...] }, each item
// { id, kind: 'climb' | 'descent', fromIndex, toIndex, fromKm, toKm, lengthKm, heightM, avgSlope, maxSlope },
// sorted by height gained or lost, largest first.
export function findKeySections(points, slopes) {
  const find = (sign) => {
    const sections = [];
    let cur = null; // { from, to, lastSteep }
    const close = () => {
      if (cur) sections.push({ from: cur.from, to: cur.lastSteep + 1 });
      cur = null;
    };
    for (let i = 0; i < slopes.length; i++) {
      const v = slopes[i];
      if (v === null || v === undefined) { close(); continue; }
      const steep = sign * v >= STEEP_PCT;
      if (steep) {
        if (!cur) cur = { from: i, lastSteep: i };
        else cur.lastSteep = i;
      } else if (cur && (points[i + 1].distance - points[cur.lastSteep + 1].distance) * 1000 > MAX_BREAK_M) {
        close();
      }
    }
    close();
    return sections.map(({ from, to }) => {
      const lengthKm = points[to].distance - points[from].distance;
      const heightM = points[to].elevation - points[from].elevation;
      let maxSlope = 0;
      for (let i = from; i < to; i++) maxSlope = Math.max(maxSlope, sign * (slopes[i] ?? 0));
      return {
        kind: sign > 0 ? 'climb' : 'descent',
        fromIndex: from,
        toIndex: to,
        fromKm: points[from].distance,
        toKm: points[to].distance,
        lengthKm,
        heightM,
        avgSlope: lengthKm > 0 ? (heightM / (lengthKm * 1000)) * 100 : 0,
        maxSlope: sign * maxSlope,
      };
    })
      .filter((x) => sign * x.heightM >= MIN_HEIGHT_M)
      .sort((a, b) => sign * (b.heightM - a.heightM))
      .slice(0, TOP_N)
      .map((x, k) => ({ ...x, id: `${sign > 0 ? 'C' : 'D'}${k + 1}` }));
  };
  return { climbs: find(1), descents: find(-1) };
}
