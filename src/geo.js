// Distance and slope of trail points, used by the analysis and by the route planner's worker.

export const SLOPE_WINDOW_M = 50; // slopes are measured over at least this distance

// Haversine distance in km
export function calculateDistance(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Slope (%) for every segment i -> i+1, measured over a window of at least `windowM` metres
// centred on the segment midpoint. Avoids Infinity and spikes from points that are very close.
// points: [{ distance (km), elevation (m) }]
export function computeSegmentSlopes(points, windowM = SLOPE_WINDOW_M) {
  const n = points.length;
  const slopes = [];
  if (n < 2) return slopes;
  const d = points.map((p) => p.distance * 1000);
  const half = windowM / 2;
  let a = 0;
  let b = 1;
  for (let i = 0; i < n - 1; i++) {
    const mid = (d[i] + d[i + 1]) / 2;
    // a: last point at or before mid - half
    while (a + 1 < n && d[a + 1] <= mid - half) a++;
    // b: first point at or after mid + half
    if (b < a + 1) b = a + 1;
    while (b < n - 1 && d[b] < mid + half) b++;
    let lo = a;
    let hi = b;
    // Near the ends the window is shifted inward to keep its full length
    while (d[hi] - d[lo] < windowM && (lo > 0 || hi < n - 1)) {
      if (hi < n - 1) hi++;
      else lo--;
    }
    const span = d[hi] - d[lo];
    slopes.push(span > 0 ? ((points[hi].elevation - points[lo].elevation) / span) * 100 : 0);
  }
  return slopes;
}
