// Heights for a trail whose file has none, looked up along it (same sources as for planned routes, see elevation.js).

import { heightAt, loadHeights, onlineHeights, profile, samplePlaces } from './elevation.js';
import { analyzePointGroups } from './trail.js';

const WAIT_MS = 12000;
const ONLINE_MAX = 1000; // places asked for when only the slower service answers

export const hasHeights = (analysis) => analysis.stats.elevationRange > 0;

const groupsOf = (points) => {
  const groups = [];
  points.forEach((p, i) => { if (i === 0 || p.segment !== points[i - 1].segment) groups.push([]); groups[groups.length - 1].push(p); });
  return groups;
};

// The analysis with these heights (metres, one for each point)
export function putHeights(analysis, heights) {
  if (heights?.length !== analysis.points.length) return analysis;
  let i = 0;
  const groups = groupsOf(analysis.points).map((g) => g.map(({ lat, lon, time }) => ({ lat, lon, time, elevation: heights[i++] })));
  const out = analyzePointGroups(groups);
  if (analysis.stats.watchTotals) out.stats.watchTotals = analysis.stats.watchTotals;
  return out;
}

// One height for each point of the trail, or null when they cannot be loaded
export async function findHeights(analysis) {
  const signal = AbortSignal.timeout(WAIT_MS);
  const lines = groupsOf(analysis.points).map((g) => g.map((p) => ({ lat: p.lat, lon: p.lon, m: (p.distance - g[0].distance) * 1000 })));
  try {
    let step = 50;
    let samples = lines.map((line) => samplePlaces(line, step));
    let known = null;
    if (await loadHeights(samples.flat().map((p) => [p.lat, p.lon, p.lat, p.lon]), signal).catch(() => false)) {
      known = samples.map((s) => s.map((p) => heightAt(p.lat, p.lon)));
    } else {
      step = Math.max(100, (analysis.stats.totalDistance * 1000) / ONLINE_MAX);
      samples = lines.map((line) => samplePlaces(line, step));
      const all = await onlineHeights(samples.flat(), signal);
      let i = 0;
      known = samples.map((s) => s.map(() => all[i++]));
    }
    if (known.flat().some((h) => !Number.isFinite(h))) return null;
    const pace = { movingSpeed: 4, packWeight: 0, bodyWeight: 80, breakPerKm: 0, breakPer100m: 0, packBreakRate: 0 }; // the time is not used
    return lines.flatMap((line, k) => (line.length > 1 ? profile(line, samples[k], known[k], pace).points.map((p) => p.elevation) : [known[k][0]]));
  } catch {
    return null;
  }
}
