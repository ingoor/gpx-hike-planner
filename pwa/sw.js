// Service worker of Hike Planner (#55): the app works offline and keeps map tiles for the trail.
// The build puts `const VERSION = ...` and `const ASSETS = [...]` (paths relative to this file) above this code.
/* global VERSION, ASSETS */
const APP_CACHE = `one-screen-app-${VERSION}`;
const TILE_CACHE = 'one-screen-tiles-v1';
const TILE_MAX = 20000;
const BASE = new URL('./', self.location).pathname;
const TILE_HOSTS = /(^|\.)tile\.openstreetmap\.org$|(^|\.)tile\.opentopomap\.org$/;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(APP_CACHE).then((c) => c.addAll(['./', ...ASSETS])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.startsWith('one-screen-app-') && n !== APP_CACHE).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

let trimming = null;
async function trimTiles() {
  const cache = await caches.open(TILE_CACHE);
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - TILE_MAX))) await cache.delete(k);
}

async function tile(request) {
  const cache = await caches.open(TILE_CACHE);
  const hit = await cache.match(request.url, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok || res.type === 'opaque') {
    await cache.put(request.url, res.clone());
    if (!trimming) trimming = trimTiles().finally(() => { trimming = null; });
  }
  return res;
}

// The app page: the newest from the network, else the saved one (no signal, or a server error)
async function page(request) {
  const cache = await caches.open(APP_CACHE);
  try {
    const res = await fetch(request);
    if (res.ok) { await cache.put('./', res.clone()); return res; }
    return (await cache.match('./', { ignoreVary: true })) || res;
  } catch {
    return (await cache.match('./', { ignoreVary: true })) || Response.error();
  }
}

// Built files have their hash in the name, so a saved copy is always right
async function asset(request) {
  const cache = await caches.open(APP_CACHE);
  const hit = await cache.match(request, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) await cache.put(request, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (TILE_HOSTS.test(url.hostname)) { event.respondWith(tile(request)); return; }
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return;
  // Pull request previews live under the app's path and have their own service worker
  if (/^pr-\d+\//.test(url.pathname.slice(BASE.length))) return;
  if (request.mode === 'navigate') { event.respondWith(page(request)); return; }
  event.respondWith(asset(request));
});
