// Hiking time: moving time, break time and total time.
// Defaults are fitted on 107 recorded Garmin hikes (Dec 2026, issue #8): moving speed hardly changes
// with climbing, but climbing adds breaks.

export const MOVING_SPEED_DEFAULT = 5.3; // km/h while moving
export const MOVING_SPEED_MIN = 2;
export const MOVING_SPEED_MAX = 8;
export const BREAK_MIN_PER_KM_DEFAULT = 0.9; // break minutes per km
export const BREAK_MIN_PER_100M_DEFAULT = 21; // break minutes per 100 m of ascent
export const BREAK_INPUT_MAX = 60;

// Recorded files: a point counts as moving when the speed to it is at least this
export const RECORDED_MOVING_KMH = 3;
// A gap longer than this between two recorded points is a paused or stopped watch: it counts as nothing
export const RECORDED_MAX_GAP_S = 600;

// Planned timing for a trail. Returns hours.
export function estimateTiming(distanceKm, ascentM, {
  movingSpeed = MOVING_SPEED_DEFAULT,
  breakMinPerKm = BREAK_MIN_PER_KM_DEFAULT,
  breakMinPer100m = BREAK_MIN_PER_100M_DEFAULT,
} = {}) {
  const movingHours = movingSpeed > 0 ? distanceKm / movingSpeed : 0;
  const distanceBreakHours = (distanceKm * breakMinPerKm) / 60;
  const climbBreakHours = ((ascentM / 100) * breakMinPer100m) / 60;
  const breakHours = distanceBreakHours + climbBreakHours;
  return { movingHours, distanceBreakHours, climbBreakHours, breakHours, totalHours: movingHours + breakHours };
}

// Actual timing of a recorded track. groups: [[{ lat, lon, time (Date | null) }]] in file order.
// distanceKm(a, b) gives the distance between two points.
// Total = time between points, leaving out gaps over RECORDED_MAX_GAP_S and the gaps between segments.
// Moving = the part of that time where the speed was at least RECORDED_MOVING_KMH.
// Returns null when the file has fewer than two timed points.
export function recordedTiming(groups, distanceKm) {
  let totalS = 0;
  let movingS = 0;
  let movingKm = 0;
  let timed = 0;
  groups.forEach((pts) => {
    for (let i = 1; i < pts.length; i++) {
      const t0 = pts[i - 1].time;
      const t1 = pts[i].time;
      if (!t0 || !t1) continue;
      const dt = (t1.getTime() - t0.getTime()) / 1000;
      if (!(dt > 0) || dt > RECORDED_MAX_GAP_S) continue;
      timed++;
      totalS += dt;
      const kmh = distanceKm(pts[i - 1], pts[i]) / (dt / 3600);
      if (kmh >= RECORDED_MOVING_KMH) {
        movingS += dt;
        movingKm += distanceKm(pts[i - 1], pts[i]);
      }
    }
  });
  if (timed === 0) return null;
  const movingHours = movingS / 3600;
  const totalHours = totalS / 3600;
  return { movingHours, breakHours: totalHours - movingHours, totalHours, movingKm };
}

// Grade bands (%) for actual moving speed by grade
export const GRADE_BANDS = [
  { label: 'Steep down (< -15 %)', min: -Infinity, max: -15 },
  { label: 'Down (-15 to -5 %)', min: -15, max: -5 },
  { label: 'Flat (-5 to 5 %)', min: -5, max: 5 },
  { label: 'Up (5 to 15 %)', min: 5, max: 15 },
  { label: 'Steep up (> 15 %)', min: 15, max: Infinity },
];

// Actual moving speed in each grade band of a recorded track.
// points: [{ time (Date | null), distance (km, cumulative), segment }]; slopes[i]: slope (%) from point i to i + 1.
// Counts only moving pieces (>= RECORDED_MOVING_KMH, gaps <= RECORDED_MAX_GAP_S), like recordedTiming.
// Returns [{ label, km, hours, kmh }] (kmh null when the band has under 0.2 km).
export function recordedSpeedByGrade(points, slopes) {
  const acc = GRADE_BANDS.map(() => ({ km: 0, s: 0 }));
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const slope = slopes[i - 1];
    if (!a.time || !b.time || slope === null || slope === undefined || a.segment !== b.segment) continue;
    const dt = (b.time.getTime() - a.time.getTime()) / 1000;
    if (!(dt > 0) || dt > RECORDED_MAX_GAP_S) continue;
    const km = b.distance - a.distance;
    if (km / (dt / 3600) < RECORDED_MOVING_KMH) continue;
    const k = GRADE_BANDS.findIndex((g) => slope >= g.min && slope < g.max);
    acc[k].km += km;
    acc[k].s += dt;
  }
  return GRADE_BANDS.map((g, k) => ({
    label: g.label,
    km: acc[k].km,
    hours: acc[k].s / 3600,
    kmh: acc[k].km >= 0.2 ? acc[k].km / (acc[k].s / 3600) : null,
  }));
}
