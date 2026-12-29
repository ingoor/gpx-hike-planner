// Fixed resupply dataset for Israel (#97), used when the online resupply search fails, like the water dataset (#93).
// israelResupplyData.json: { date, categories, hours, points: [[lat, lon, category index, OSM id, hours index, name, saturday]] }
// with saturday 0 = unknown, 1 = open, 2 = closed; derived from OpenStreetMap (© OpenStreetMap contributors, ODbL).
// Loaded only when needed; also kept for offline use.

import { saturdayOf } from './places.js';

// category -> [type label, group (for the day table and the map legend), confidence, note]
export const CATEGORIES = {
  supermarket: ['Supermarket', 'Shop', 'confirmed', 'Full food resupply; most close Friday afternoon to Saturday night'],
  supermarket_ampm: ['Supermarket', 'Shop', 'confirmed', 'AM:PM chain, usually 24/7 including Saturday'],
  convenience: ['Convenience store', 'Shop', 'confirmed', 'Basic food and drinks; some open late or 24/7'],
  convenience_ampm: ['Convenience store', 'Shop', 'confirmed', 'AM:PM chain, usually 24/7 including Saturday'],
  grocery: ['Village grocery', 'Shop', 'confirmed', 'Small village store; limited range, daytime hours'],
  bakery: ['Bakery', 'Shop', 'likely', 'Bread and pastries; early morning opening, closed Saturday'],
  kiosk: ['Kiosk', 'Shop', 'likely', 'Drinks and snacks only; not a full resupply'],
  kiosk_icecream: ['Kiosk', 'Shop', 'likely', 'Ice cream kiosk'],
  fuel_shop: ['Fuel station', 'Fuel station', 'likely', 'Most Israeli stations have a shop (Yellow, Alonit, Menta); highway ones often 24/7'],
  fuel_noshop: ['Fuel station, no shop', 'Fuel station', 'possible', 'Mapped as having no shop: fuel only'],
  farm: ['Farm shop', 'Shop', 'possible', 'Seasonal produce; hours irregular'],
  pharmacy_market: ['Pharmacy with snacks', 'Shop', 'possible', 'Super-Pharm style; snacks and drinks, mostly urban'],
};
export const ISRAEL_RESUPPLY_TYPES = [...new Set(Object.values(CATEGORIES).map(([label]) => label))];
const SATURDAY = ['', 'open', 'closed'];

// Dataset points in a box [[south, west], [north, east]] padded by padDeg, in the shape of parseResupply
// plus { confidence, note, saturday }
export function resupplyInBox(data, [[s, w], [n, e]], padDeg = 0.025) {
  const osmType = { n: 'node', w: 'way', r: 'relation' };
  return data.points
    .filter(([lat, lon]) => lat >= s - padDeg && lat <= n + padDeg && lon >= w - padDeg && lon <= e + padDeg)
    .map(([lat, lon, c, id, h, name, sat]) => {
      const [kind, group, confidence, note] = CATEGORIES[data.categories[c]];
      const hours = data.hours[h];
      return {
        id: `${osmType[id[0]]}/${id.slice(1)}`, lat, lon, group, kind, name, confidence, note,
        hours: hours === 'varies' ? '' : hours, saturday: saturdayOf(hours) || (SATURDAY[sat] ?? ''),
      };
    });
}

// [[south, west], [north, east]] of trail points
export function trailBounds(points) {
  let s = Infinity; let w = Infinity; let n = -Infinity; let e = -Infinity;
  points.forEach(({ lat, lon }) => { s = Math.min(s, lat); n = Math.max(n, lat); w = Math.min(w, lon); e = Math.max(e, lon); });
  return [[s, w], [n, e]];
}

export async function loadIsraelResupply(points) {
  const { default: data } = await import('./israelResupplyData.json');
  return { date: data.date, points: resupplyInBox(data, trailBounds(points)) };
}
