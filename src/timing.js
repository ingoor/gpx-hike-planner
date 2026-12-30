// Hiking time: moving time, break time and total time.
// Moving time depends on steepness, up and down (gradeSpeedFactor). Breaks grow with distance and ascent,
// and are shorter per km on short hikes (breakScale).
// The defaults are fitted on 58 hikes that Ingo recorded and picked himself (Dec 2026, tools/path-speed.mjs): speed by
// slope within each hike, breaks as standing still (recordedKinds). He carried about 13 kg on them; the speed is
// what it would be without the pack (3.96 km/h with it).

export const MOVING_SPEED_DEFAULT = 4.3; // km/h while moving on flat ground
export const MOVING_SPEED_MIN = 2;
export const MOVING_SPEED_MAX = 8;
export const BREAK_MIN_PER_KM_DEFAULT = 1.1; // break minutes per km
export const BREAK_MIN_PER_100M_DEFAULT = 14; // break minutes per 100 m of ascent
export const BREAK_INPUT_MAX = 60;

// Slopes up to FLAT_GRADE % are walked at the flat speed. Beyond it, each further % (up or down) makes
// walking GRADE_SLOW_PER_PCT slower: 10 % -> 0.89, 20 % -> 0.57, 30 % -> 0.36, 40 % -> 0.23 of the flat speed.
// Going down slows as much as going up.
export const FLAT_GRADE = 7.5;
export const GRADE_SLOW_PER_PCT = 0.045;
export function gradeSpeedFactor(gradePct) {
  return Math.exp(-GRADE_SLOW_PER_PCT * Math.max(0, Math.abs(gradePct) - FLAT_GRADE));
}

// On a short hike you rest less per km than on a full day: the break minutes count in full from
// BREAK_FULL_HOURS of moving time, and fall quickly below that (2 hours: a quarter).
export const BREAK_FULL_HOURS = 4;
export const breakScale = (movingHours) => Math.min(1, (Math.max(0, movingHours) / BREAK_FULL_HOURS) ** 2);

// Planned timing, in hours. movingHours: from movingProfile (steepness and pack included).
// packBreakHours: breaks for the pack on a full day. scaleHours: moving hours of the whole trail, when
// this is only a part of it.
export function estimateTiming(movingHours, distanceKm, ascentM, {
  breakMinPerKm = BREAK_MIN_PER_KM_DEFAULT,
  breakMinPer100m = BREAK_MIN_PER_100M_DEFAULT,
  packBreakHours = 0,
  scaleHours = movingHours,
} = {}) {
  const scale = breakScale(scaleHours);
  const distanceBreakHours = (scale * distanceKm * breakMinPerKm) / 60;
  const climbBreakHours = (scale * (ascentM / 100) * breakMinPer100m) / 60;
  const packBreaks = scale * packBreakHours;
  const breakHours = distanceBreakHours + climbBreakHours + packBreaks;
  return { movingHours, distanceBreakHours, climbBreakHours, packBreakHours: packBreaks, breakHours, totalHours: movingHours + breakHours };
}

// Recorded files: a break is standing still, not walking slowly, so a slow steep climb, descent or
// scramble counts as moving. Standing still = at least STOP_MIN_S within STOP_RADIUS_M and STOP_HEIGHT_M.
export const STOP_MIN_S = 60;
export const STOP_RADIUS_M = 15;
export const STOP_HEIGHT_M = 4;
// One gap between two points (paused watch) is a break when hardly any distance was covered in it
const GAP_STILL_KMH = 1;
// A longer gap in which distance was covered is an unrecorded piece of the walk: it counts as nothing
export const RECORDED_MAX_GAP_S = 600;
// A stop longer than this is a camp or a night: it counts as nothing
export const MAX_BREAK_S = 3 * 3600;
const CAMP_JOIN_S = 300;
const CAMP_RADIUS_M = 50;

export const SKIPPED = 0;
export const MOVING = 1;
export const BREAK = 2;

// What happens between point i - 1 and point i of one recorded segment: SKIPPED, MOVING or BREAK (index 0: SKIPPED).
export function recordedKinds(pts, distanceKm) {
  const n = pts.length;
  const kinds = new Array(n).fill(SKIPPED);
  const seconds = (a, b) => (pts[a].time && pts[b].time ? (pts[b].time.getTime() - pts[a].time.getTime()) / 1000 : 0);
  const still = new Array(n).fill(false);
  for (let i = 1; i < n; i++) {
    const dt = seconds(i - 1, i);
    if (!(dt > 0)) continue;
    const kmh = distanceKm(pts[i - 1], pts[i]) / (dt / 3600);
    if (dt >= STOP_MIN_S && kmh < GAP_STILL_KMH) still[i] = true;
    else if (dt <= RECORDED_MAX_GAP_S) kinds[i] = MOVING;
  }
  for (let i = 0; i < n - 1;) {
    let j = i;
    while (j + 1 < n && distanceKm(pts[i], pts[j + 1]) * 1000 <= STOP_RADIUS_M
      && Math.abs((pts[j + 1].elevation ?? 0) - (pts[i].elevation ?? 0)) <= STOP_HEIGHT_M) j++;
    if (j > i && seconds(i, j) >= STOP_MIN_S) {
      for (let k = i + 1; k <= j; k++) still[k] = true;
      i = j;
    } else i++;
  }
  // Join neighbouring still pieces into stops
  const stops = [];
  for (let i = 1; i < n; i++) {
    if (!still[i]) continue;
    let j = i;
    while (j + 1 < n && still[j + 1]) j++;
    stops.push([i, j]);
    i = j;
  }
  stops.forEach(([a, b]) => kinds.fill(BREAK, a, b + 1));
  // Camps and nights: GPS drift splits a long stop, so stops at the same place shortly after each other count as one
  for (let s = 0; s < stops.length;) {
    const [a] = stops[s];
    let e = s;
    while (e + 1 < stops.length && seconds(stops[e][1], stops[e + 1][0] - 1) <= CAMP_JOIN_S
      && distanceKm(pts[a - 1], pts[stops[e + 1][0] - 1]) * 1000 <= CAMP_RADIUS_M) e++;
    if (seconds(a - 1, stops[e][1]) > MAX_BREAK_S) kinds.fill(SKIPPED, a, stops[e][1] + 1);
    s = e + 1;
  }
  return kinds;
}

// Actual timing of a recorded track. groups: [[{ lat, lon, elevation, time (Date | null) }]] in file order.
// distanceKm(a, b) gives the distance between two points. The gaps between segments count as nothing.
// kinds: what each interval was, in the order of all points. Returns null without timed points.
export function recordedTiming(groups, distanceKm) {
  let breakS = 0;
  let movingS = 0;
  let movingKm = 0;
  const kinds = [];
  groups.forEach((pts) => {
    recordedKinds(pts, distanceKm).forEach((kind, i) => {
      kinds.push(kind);
      if (kind === SKIPPED) return;
      const dt = (pts[i].time.getTime() - pts[i - 1].time.getTime()) / 1000;
      // Two points with the same time add nothing
      if (!(dt > 0)) return;
      if (kind === BREAK) breakS += dt;
      else {
        movingS += dt;
        movingKm += distanceKm(pts[i - 1], pts[i]);
      }
    });
  });
  if (movingS + breakS === 0) return null;
  const movingHours = movingS / 3600;
  const breakHours = breakS / 3600;
  return { movingHours, breakHours, totalHours: movingHours + breakHours, movingKm, kinds };
}

// Grade bands (%) for actual moving speed by grade
export const GRADE_BANDS = [
  { label: 'Steep down (< -15 %)', min: -Infinity, max: -15 },
  { label: 'Down (-15 to -5 %)', min: -15, max: -5 },
  { label: 'Flat (-5 to 5 %)', min: -5, max: 5 },
  { label: 'Up (5 to 15 %)', min: 5, max: 15 },
  { label: 'Steep up (> 15 %)', min: 15, max: Infinity },
];

const bandOf = (slope) => GRADE_BANDS.findIndex((g) => slope >= g.min && slope < g.max);

// Speed in each grade band. points: [{ distance (km, cumulative) }]; slopes[i]: slope (%) from point i to i + 1.
// hoursOf(i): moving hours from point i - 1 to i, or null to leave that piece out.
// Returns [{ label, km, hours, kmh }] (kmh null when the band has under 0.2 km).
function speedByGrade(points, slopes, hoursOf) {
  const acc = GRADE_BANDS.map(() => ({ km: 0, h: 0 }));
  for (let i = 1; i < points.length; i++) {
    const slope = slopes[i - 1];
    if (slope === null || slope === undefined) continue;
    const h = hoursOf(i);
    if (!(h > 0)) continue;
    const k = bandOf(slope);
    acc[k].km += points[i].distance - points[i - 1].distance;
    acc[k].h += h;
  }
  return GRADE_BANDS.map((g, k) => ({
    label: g.label, km: acc[k].km, hours: acc[k].h, kmh: acc[k].km >= 0.2 ? acc[k].km / acc[k].h : null,
  }));
}

// Actual moving speed by grade of a recorded track; kinds from recordedTiming
export const recordedSpeedByGrade = (points, slopes, kinds) => speedByGrade(points, slopes,
  (i) => (kinds[i] === MOVING ? (points[i].time.getTime() - points[i - 1].time.getTime()) / 3600000 : null));

// Planned moving speed by grade; movingAt: hours at each point, from movingProfile
export const plannedSpeedByGrade = (points, slopes, movingAt) => speedByGrade(points, slopes, (i) => movingAt[i] - movingAt[i - 1]);
