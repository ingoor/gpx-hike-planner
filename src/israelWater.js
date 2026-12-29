// Fixed water dataset for Israel (#93), used when the online water search fails.
// israelWaterData.json: { date, categories, hours, points: [[lat, lon, category index, OSM id, hours index, name]] },
// derived from OpenStreetMap (© OpenStreetMap contributors, ODbL). Loaded only when needed; also kept for offline use.

// category -> [label, confidence, note]
export const CATEGORIES = {
  water_point: ['Drinking water or tap', 'confirmed', 'Mapped drinking water or tap'],
  toilets: ['Public toilets', 'likely', 'Toilets usually have a tap'],
  synagogue: ['Synagogue', 'likely', 'Outdoor hand-washing sink'],
  mosque: ['Mosque', 'likely', 'Outdoor ablution tap'],
  fuel: ['Fuel station', 'likely', 'Shop and toilets'],
  shower: ['Beach or park shower', 'likely', 'Beach or park shower'],
  rest_area: ['Rest area', 'likely', 'Motorway services'],
  rail_station: ['Railway station', 'likely', 'Station fountains'],
  fire_station: ['Fire station', 'likely', 'Staffed around the clock'],
  hospital: ['Hospital', 'likely', 'Fountains in public areas'],
  cemetery: ['Cemetery', 'possible', 'Washing tap near the gate; the point is the middle of the cemetery'],
  place_of_worship: ['Other place of worship', 'possible', 'Tap not certain'],
  clinic: ['Clinic', 'possible', 'Public tap not guaranteed'],
  tap_nonpotable: ['Tap, not drinking water', 'possible', 'Marked as NOT drinking water'],
};
export const ISRAEL_WATER_TYPES = Object.values(CATEGORIES).map(([label]) => label);
export const CONFIDENCE = [['confirmed', 'Confirmed'], ['likely', 'Likely'], ['possible', 'Possible']];
export const CONFIDENCE_LABEL = Object.fromEntries(CONFIDENCE);

// Rough outline [lat, lon] of the area the dataset covers, about 1 to 2 km accurate at the borders
const OUTLINE = [
  [33.09, 34.95], [33.095, 35.105], [33.105, 35.23], [33.105, 35.30], [33.09, 35.33], [33.07, 35.36], [33.085, 35.43], [33.10, 35.48],
  [33.12, 35.51], [33.25, 35.545], [33.295, 35.57], [33.29, 35.63], [33.33, 35.74], [33.33, 35.83], [33.10, 35.86],
  [32.93, 35.89], [32.74, 35.80], [32.70, 35.69], [32.675, 35.66], [32.66, 35.61], [32.64, 35.575], [32.50, 35.58],
  [32.38, 35.565], [32.10, 35.535], [31.85, 35.545], [31.76, 35.55], [31.5, 35.49], [31.0, 35.45], [30.93, 35.40],
  [30.6, 35.24], [30.4, 35.17], [30.1, 35.18], [29.9, 35.085], [29.55, 34.985], [29.48, 34.93], [29.485, 34.895],
  [30.0, 34.70], [30.5, 34.52], [31.22, 34.26], [31.33, 34.18], [31.8, 34.45], [32.8, 34.85],
];
export function inIsrael(lat, lon) {
  let inside = false;
  OUTLINE.forEach(([y2, x2], i) => {
    const [y1, x1] = OUTLINE.at(i - 1);
    if ((y1 > lat) !== (y2 > lat) && lon < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1) inside = !inside;
  });
  return inside;
}
// Whether any part of the trail is in Israel
export const trailInIsrael = (points) => points.some((p) => inIsrael(p.lat, p.lon));

// Dataset points in a box [[south, west], [north, east]] padded by padDeg, in the shape of parseWaterPoints
// plus { confidence, note, hours }
export function pointsInBox(data, [[s, w], [n, e]], padDeg = 0.025) {
  const osmType = { n: 'node', w: 'way', r: 'relation' };
  return data.points
    .filter(([lat, lon]) => lat >= s - padDeg && lat <= n + padDeg && lon >= w - padDeg && lon <= e + padDeg)
    .map(([lat, lon, c, id, h, name]) => {
      const category = data.categories[c];
      const [type, confidence, note] = CATEGORIES[category];
      return {
        id: `${osmType[id[0]]}/${id.slice(1)}`, lat, lon, type, name, confidence, note, hours: data.hours[h],
        drinkable: category === 'tap_nonpotable' ? false : null,
      };
    });
}

export async function loadIsraelWater(bounds) {
  const { default: data } = await import('./israelWaterData.json');
  return { date: data.date, points: pointsInBox(data, bounds) };
}
