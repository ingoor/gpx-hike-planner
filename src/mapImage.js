// A piece of map as a picture, for the PDF: which map tiles it needs, and drawing them. No React.
import { tileUrl } from './onTrail.js';

const TILE = 256;
const MIN_SCALE = 1.4; // map tiles are enlarged at least this much, or their names are too small on paper
const MAX_SCALE = 2.8;
const WAIT_MS = 20000; // a tile that takes longer is left out

export function worldPx(lat, lon, z) {
  const size = TILE * 2 ** z;
  const sin = Math.min(0.9999, Math.max(-0.9999, Math.sin((lat * Math.PI) / 180)));
  return [((lon + 180) / 360) * size, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size];
}

// The view that shows all points in a picture of width x height px, with `room` px free around them.
// Returns { z, scale, left, top, width, height, at(lat, lon) -> [x, y] in the picture, metresPerPx }
export function fitView(points, width, height, { maxZoom = 16, room = 60 } = {}) {
  const lats = points.reduce(([lo, hi], p) => [Math.min(lo, p.lat), Math.max(hi, p.lat)], [90, -90]);
  const lons = points.reduce(([lo, hi], p) => [Math.min(lo, p.lon), Math.max(hi, p.lon)], [180, -180]);
  const at = (z) => {
    const [x0, y0] = worldPx(lats[1], lons[0], z);
    const [x1, y1] = worldPx(lats[0], lons[1], z);
    return { mid: [(x0 + x1) / 2, (y0 + y1) / 2], scale: Math.min((width - 2 * room) / Math.max(1e-6, x1 - x0), (height - 2 * room) / Math.max(1e-6, y1 - y0)) };
  };
  let z = maxZoom;
  while (z > 1 && at(z).scale < MIN_SCALE) z--;
  const { mid, scale: wanted } = at(z);
  const scale = Math.min(MAX_SCALE, wanted);
  const [left, top] = [mid[0] - width / scale / 2, mid[1] - height / scale / 2];
  return {
    z, scale, left, top, width, height,
    at: (lat, lon) => { const [x, y] = worldPx(lat, lon, z); return [(x - left) * scale, (y - top) * scale]; },
    metresPerPx: (Math.cos((((lats[0] + lats[1]) / 2) * Math.PI) / 180) * 40075016.7) / (TILE * 2 ** z) / scale,
  };
}

// The tiles of a view: [{ z, x, y, left, top, size }], the last three in px of the picture
export function tilesOfView({ z, scale, left, top, width, height }) {
  const n = 2 ** z;
  const out = [];
  for (let y = Math.max(0, Math.floor(top / TILE)); y <= Math.min(n - 1, Math.floor((top + height / scale) / TILE)); y++) {
    for (let x = Math.floor(left / TILE); x <= Math.floor((left + width / scale) / TILE); x++) {
      out.push({ z, x: ((x % n) + n) % n, y, left: (x * TILE - left) * scale, top: (y * TILE - top) * scale, size: TILE * scale });
    }
  }
  return out;
}

// Like the tiles of the map on the screen, so tiles saved for offline use are found too
const loadTile = (url, signal) => new Promise((resolve) => {
  const img = new Image();
  const end = (result) => { clearTimeout(timer); signal?.removeEventListener('abort', stop); img.onload = null; img.onerror = null; resolve(result); };
  const stop = () => { end(null); img.src = ''; };
  const timer = setTimeout(stop, WAIT_MS);
  img.crossOrigin = 'anonymous';
  img.onload = () => end(img);
  img.onerror = () => end(null);
  signal?.addEventListener('abort', stop);
  img.src = url;
});

// Draws the background map of a view. Returns { canvas, missing (tiles that did not load), total }
export async function drawMap(view, template, signal) {
  const canvas = document.createElement('canvas');
  canvas.width = view.width;
  canvas.height = view.height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#e8edf2';
  ctx.fillRect(0, 0, view.width, view.height);
  ctx.imageSmoothingQuality = 'high';
  const tiles = tilesOfView(view);
  let missing = 0;
  await Promise.all(tiles.map(async (t) => {
    const img = await loadTile(tileUrl(template, t), signal);
    if (!img) { missing++; return; }
    // Whole pixels, so that no light lines show between two tiles
    const [x, y] = [Math.round(t.left), Math.round(t.top)];
    ctx.drawImage(img, x, y, Math.round(t.left + t.size) - x, Math.round(t.top + t.size) - y);
  }));
  return { canvas, missing, total: tiles.length };
}

// Length of a scale bar: a round number of metres that is at most maxPx long. { metres, px, label }
export function scaleBar(metresPerPx, maxPx) {
  const most = maxPx * metresPerPx;
  const mag = 10 ** Math.floor(Math.log10(most));
  const metres = [5, 2, 1].map((k) => k * mag).find((m) => m <= most);
  return { metres, px: metres / metresPerPx, label: metres >= 1000 ? `${metres / 1000} km` : `${metres} m` };
}
