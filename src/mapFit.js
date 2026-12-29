// The part of the route the map was last made to show, so that it still shows it after the map gets another size.
// Forgotten as soon as the person moves the map.
const last = new WeakMap();

export function fitMap(map, bounds, options) {
  last.set(map, { bounds, options: { ...options, animate: false } });
  map.fitBounds(bounds, options);
}
export const fitAgain = (map) => { const fit = last.get(map); if (fit) map.fitBounds(fit.bounds, fit.options); };
export const forgetFit = (map) => { last.delete(map); };
