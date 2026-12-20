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
      if (kmh >= RECORDED_MOVING_KMH) movingS += dt;
    }
  });
  if (timed === 0) return null;
  const movingHours = movingS / 3600;
  const totalHours = totalS / 3600;
  return { movingHours, breakHours: totalHours - movingHours, totalHours };
}
