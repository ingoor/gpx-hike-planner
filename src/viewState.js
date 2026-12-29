// How this person likes the screens (#85), kept in this browser between sessions:
// which sections are collapsed, and the filters (water, resupply, map layers).
import { useSyncExternalStore } from 'react';

const read = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};
const write = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
};

// ---------- Folded sections ----------
// The main part of every panel starts open, the rest folded; after that as the person leaves them. The layout with steps
// kept its choices under other names (openSections, collapsedSections); its sections were other ones, so they are not used.
const OPEN_KEY = 'openPanelSections';
const OPEN_AT_FIRST = ['On trail', 'Trail Difficulty', 'Duration', 'Key Climbs and Descents', 'Day by Day Plan', 'Heat & Sun', 'Weather Forecast', 'Water Needed', 'Water Points Along the Trail', 'Planned vs Actual'];
const storedIds = read(OPEN_KEY, OPEN_AT_FIRST);
let ids = new Set(Array.isArray(storedIds) ? storedIds : OPEN_AT_FIRST);
const isOpen = (id) => ids.has(id);
const listeners = new Set();
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

export function setSectionOpen(id, open) {
  if (open === isOpen(id)) return; // already so
  const next = new Set(ids);
  if (open) next.add(id); else next.delete(id);
  ids = next;
  write(OPEN_KEY, [...next]);
  listeners.forEach((fn) => fn());
}
export const useSectionOpen = (id) => useSyncExternalStore(subscribe, () => isOpen(id));

// ---------- Filters ----------
const FILTERS_KEY = 'filters';
// { wpHiddenTypes, wpHiddenConfidence, wpHiddenQuality, wpMaxM, rsHiddenGroups, hideSprings, baseLayer, hiddenOverlays }: only those ever changed
export const loadFilters = () => read(FILTERS_KEY, {});
export const saveFilter = (key, value) => write(FILTERS_KEY, { ...loadFilters(), [key]: value });
