// Calibrate pace from past hikes (#56): moving speed and break minutes from recorded hikes.
// The planner's model: total time = km / speed (slowed by steepness and pack) + breakScale x (km x break min
// per km + ascent / 100 x break min per 100 m + pack breaks). Calibration fits these numbers to the recordings.
import { gradeSpeeds, packBreakHours } from './pack.js';
import { MOVING_SPEED_MIN, MOVING_SPEED_MAX, BREAK_INPUT_MAX, breakScale } from './timing.js';

// Hikes measured before breaks meant standing still are under the old key; they need to be added again
const OLD_KEY = 'calibrationHikes';
const KEY = 'calibrationHikes2';

// Km walked per grade (rounded to 0.5 %), so the pack's effect can be worked out again later
// without keeping the whole track. points: [{ distance (km) }]; slopes[i]: grade (%) from i to i + 1
export function gradeHistogram(points, slopes) {
  const h = {};
  for (let i = 0; i < points.length - 1; i++) {
    const g = slopes[i];
    if (g === null || g === undefined) continue;
    const d = points[i + 1].distance - points[i].distance;
    if (!(d > 0)) continue;
    const key = Math.round(Math.max(-60, Math.min(60, g)) * 2) / 2;
    h[key] = (h[key] || 0) + d;
  }
  return h;
}

// Factor (>= 1) by which steepness and pack make moving time longer, from a grade histogram (as movingProfile)
export function slowFactorFromHistogram(hist, speedKmh, packKg, bodyKg) {
  const speeds = gradeSpeeds(speedKmh, packKg, bodyKg);
  let flat = 0;
  let loaded = 0;
  for (const [g, km] of Object.entries(hist)) {
    flat += km / speedKmh;
    loaded += km / speeds(Number(g)).loaded;
  }
  return flat > 0 ? loaded / flat : 1;
}

// A recorded hike, as kept for calibration. analysis: from analyzeGpx / analyzeFit (with stats.recorded).
// packKg: null until the user has entered the pack for this hike; it is not used before that.
// Returns null for a file without times.
export function hikeFromAnalysis(analysis, name, packKg = null) {
  const r = analysis?.stats?.recorded;
  if (!r || !(r.movingHours > 0.2) || !(r.movingKm > 0.5)) return null;
  const first = analysis.points.find((p) => p.time);
  return {
    id: `${name}|${Math.round(analysis.stats.totalDistance * 1000)}|${first?.time?.getTime() ?? ''}`,
    name,
    date: first?.time ? first.time.toISOString() : null,
    km: analysis.stats.totalDistance,
    ascent: analysis.stats.totalAscent,
    movingKm: r.movingKm,
    movingH: r.movingHours,
    totalH: r.totalHours,
    hist: gradeHistogram(analysis.points, analysis.slopes),
    packKg,
    use: true,
  };
}

// Hikes that count: ticked, and with a pack weight (0 is a weight)
export const usableHikes = (hikes) => hikes.filter((h) => h.use && Number.isFinite(h.packKg));

// What one hike says: speed on flat ground without the pack, and break minutes besides the pack breaks.
export function hikeFigures(h, bodyKg, packBreakRate) {
  const vRec = h.movingKm / h.movingH;
  let speed = vRec;
  for (let k = 0; k < 5; k++) speed = vRec * slowFactorFromHistogram(h.hist, speed, h.packKg ?? 0, bodyKg);
  const scale = breakScale(h.movingH);
  const recordedBreakMin = Math.max(0, h.totalH - h.movingH) * 60;
  const packBreakMin = Math.min(recordedBreakMin, scale * packBreakHours(h.packKg ?? 0, packBreakRate, h.movingH) * 60);
  return { recordedKmh: vRec, speed, scale, recordedBreakMin, breakMin: recordedBreakMin - packBreakMin };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// How different the climbing per km of the hikes must be to split breaks into per km and per 100 m (0 = all alike)
const MIN_SPREAD = 0.02;

// Personal values from the hikes in use.
// current: { breakPerKm, breakPer100m } — kept in proportion when there is only one hike (or the hikes
// cannot tell distance breaks from climb breaks). Returns null without usable hikes.
export function calibrate(hikes, { bodyKg, packBreakRate, breakPerKm, breakPer100m }) {
  const used = usableHikes(hikes);
  if (!used.length) return null;
  const figs = used.map((h) => ({ h, ...hikeFigures(h, bodyKg, packBreakRate) }));
  const hours = figs.reduce((t, f) => t + f.h.movingH, 0);
  const speed = clamp(figs.reduce((t, f) => t + f.speed * f.h.movingH, 0) / hours, MOVING_SPEED_MIN, MOVING_SPEED_MAX);

  // Break minutes = a x km + b x ascent / 100, least squares with a, b >= 0; km and ascent count by the hike's break scale
  const x1 = figs.map((f) => f.scale * f.h.km);
  const x2 = figs.map((f) => (f.scale * f.h.ascent) / 100);
  const y = figs.map((f) => f.breakMin);
  const sum = (arr) => arr.reduce((t, v) => t + v, 0);
  const s11 = sum(x1.map((v) => v * v));
  const s22 = sum(x2.map((v) => v * v));
  const s12 = sum(x1.map((v, i) => v * x2[i]));
  const s1y = sum(x1.map((v, i) => v * y[i]));
  const s2y = sum(x2.map((v, i) => v * y[i]));
  const det = s11 * s22 - s12 * s12;
  let a;
  let b;
  let proportional = false;
  // Hikes too alike (or just one) cannot separate the two: scale the current values instead
  if (used.length < 2 || det < MIN_SPREAD * s11 * s22) {
    const now = breakPerKm * sum(x1) + breakPer100m * sum(x2);
    const f = now > 0 ? sum(y) / now : 1;
    a = breakPerKm * f;
    b = breakPer100m * f;
    proportional = true;
  } else {
    a = (s1y * s22 - s2y * s12) / det;
    b = (s2y * s11 - s1y * s12) / det;
    if (a < 0) { a = 0; b = s22 > 0 ? Math.max(0, s2y / s22) : 0; }
    if (b < 0) { b = 0; a = s11 > 0 ? Math.max(0, s1y / s11) : 0; }
  }
  const result = {
    movingSpeed: Math.round(speed * 10) / 10,
    breakPerKm: Math.round(clamp(a, 0, BREAK_INPUT_MAX) * 10) / 10,
    breakPer100m: Math.round(clamp(b, 0, BREAK_INPUT_MAX)),
    proportional,
  };
  // Check: each hike's recorded time against the time these values plan for it
  result.check = figs.map((f) => {
    const movingH = (f.h.km / result.movingSpeed) * slowFactorFromHistogram(f.h.hist, result.movingSpeed, f.h.packKg, bodyKg);
    const breakMin = f.h.km * result.breakPerKm + (f.h.ascent / 100) * result.breakPer100m
      + packBreakHours(f.h.packKg, packBreakRate, movingH) * 60;
    const planned = movingH + (breakScale(movingH) * breakMin) / 60;
    return { id: f.h.id, recordedH: f.h.totalH, plannedH: planned };
  });
  return result;
}

export function loadHikes() {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]') || []; } catch { return []; }
}
// How many hikes from before are waiting to be added again
export function oldHikeCount() {
  try { return JSON.parse(localStorage.getItem(OLD_KEY) || '[]')?.length || 0; } catch { return 0; }
}
export function storeHikes(hikes) {
  try { localStorage.setItem(KEY, JSON.stringify(hikes)); } catch { /* storage full or off */ }
}
