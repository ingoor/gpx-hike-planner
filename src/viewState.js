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
const SECTIONS_KEY = 'collapsedSections';
const stored = read(SECTIONS_KEY, []);
let collapsed = new Set(Array.isArray(stored) ? stored : []);
const listeners = new Set();
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

export function setSectionOpen(id, open) {
  if (open !== collapsed.has(id)) return; // already so
  const next = new Set(collapsed);
  if (open) next.delete(id); else next.add(id);
  collapsed = next;
  write(SECTIONS_KEY, [...next]);
  listeners.forEach((fn) => fn());
}
export const useSectionOpen = (id) => useSyncExternalStore(subscribe, () => !collapsed.has(id));

// ---------- Filters ----------
const FILTERS_KEY = 'filters';
// { wpHiddenTypes, wpHiddenConfidence, wpMaxM, rsHiddenGroups, hideSprings, baseLayer, hiddenOverlays }: only those ever changed
export const loadFilters = () => read(FILTERS_KEY, {});
export const saveFilter = (key, value) => write(FILTERS_KEY, { ...loadFilters(), [key]: value });
