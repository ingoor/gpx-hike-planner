// The part of the route the map was last made to show, so that it still shows it after the map gets another size.
// Forgotten as soon as the person moves the map. graphSet: the elevation profile already shows that part.
const last = new WeakMap();

export function fitMap(map, bounds, options, graphSet = false) {
  last.set(map, { bounds, options: { ...options, animate: false }, graphSet });
  map.fitBounds(bounds, options);
}
export const fitAgain = (map) => { const fit = last.get(map); if (fit) map.fitBounds(fit.bounds, fit.options); };
export const forgetFit = (map) => { last.delete(map); };
export const graphIsSet = (map) => Boolean(last.get(map)?.graphSet);
