// How this person likes the screens (#85), kept in this browser between sessions:
// which sections are collapsed, and the filters (water, resupply, map layers).
import { useSyncExternalStore } from 'react';

const read = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};
const write = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
};

// ---------- Collapsed sections ----------
// Someone who opens the app for the first time sees every section collapsed (#103), so the screens are
// not overwhelming; the sections they open are kept under OPEN_KEY. Browsers that already kept a list of
// collapsed sections (SECTIONS_KEY) keep everything else open, as before.
const SECTIONS_KEY = 'collapsedSections';
const OPEN_KEY = 'openSections';
const hasKey = (key) => { try { return localStorage.getItem(key) !== null; } catch { return false; } };
const legacy = hasKey(SECTIONS_KEY);
// One screen: the main part of every panel starts open, the rest folded
const OPEN_AT_FIRST = ['On trail', 'Trail Difficulty', 'Duration', 'Key Climbs and Descents', 'Day by Day Plan', 'Heat & Sun', 'Weather Forecast', 'Water Needed', 'Water Points Along the Trail', 'Planned vs Actual'];
const storedIds = read(legacy ? SECTIONS_KEY : OPEN_KEY, OPEN_AT_FIRST);
// ids collapsed (legacy) or ids open (new)
let ids = new Set(Array.isArray(storedIds) ? storedIds : []);
const isOpen = (id) => (legacy ? !ids.has(id) : ids.has(id));
const listeners = new Set();
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

export function setSectionOpen(id, open) {
  if (open === isOpen(id)) return; // already so
  const next = new Set(ids);
  if (open === legacy) next.delete(id); else next.add(id);
  ids = next;
  write(legacy ? SECTIONS_KEY : OPEN_KEY, [...next]);
  listeners.forEach((fn) => fn());
}
export const useSectionOpen = (id) => useSyncExternalStore(subscribe, () => isOpen(id));

// ---------- Filters ----------
const FILTERS_KEY = 'filters';
// { wpHiddenTypes, wpHiddenConfidence, wpHiddenQuality, wpMaxM, rsHiddenGroups, hideSprings, baseLayer, hiddenOverlays }: only those ever changed
export const loadFilters = () => read(FILTERS_KEY, {});
export const saveFilter = (key, value) => write(FILTERS_KEY, { ...loadFilters(), [key]: value });
