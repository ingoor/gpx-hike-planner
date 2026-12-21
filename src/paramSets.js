// Parameter sets (#63): named sets of the Additional Parameters, kept in this browser.
// "Default" always exists; it starts as the app's original values and can be changed, not deleted.
export const DEFAULT_SET = 'Default';
const KEY = 'paramSets';

export function loadParamSets(factory) {
  let sets = {};
  try { sets = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { sets = {}; }
  return { ...sets, [DEFAULT_SET]: { ...factory, ...(sets[DEFAULT_SET] || {}) } };
}

export function storeParamSets(sets) {
  try { localStorage.setItem(KEY, JSON.stringify(sets)); } catch { /* storage full or blocked */ }
}

// Set names in display order: Default first, then the others by name
export const setNames = (sets) => [DEFAULT_SET, ...Object.keys(sets).filter((n) => n !== DEFAULT_SET).sort((a, b) => a.localeCompare(b))];
