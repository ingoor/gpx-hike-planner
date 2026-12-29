// Vite plugin (#55): makes the build an installable, offline app.
// Emits sw.js (with the list of built files), manifest.webmanifest and the app icons, and links them in index.html.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';

const THEME = '#059669';

// PNG app icon drawn in code: white mountains on green; `pad` keeps a safe zone for maskable icons
function iconPng(size, pad = 0) {
  const inside = (x, y, [ax, ay], [bx, by], [cx, cy]) => {
    const s = (px, py, qx, qy, rx, ry) => (px - rx) * (qy - ry) - (qx - rx) * (py - ry);
    const d1 = s(x, y, ax, ay, bx, by); const d2 = s(x, y, bx, by, cx, cy); const d3 = s(x, y, cx, cy, ax, ay);
    return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
  };
  const k = (v) => pad + v * (1 - 2 * pad); // 0..1 inside the safe zone
  const big = [[k(0.12), k(0.8)], [k(0.45), k(0.22)], [k(0.78), k(0.8)]];
  const small = [[k(0.5), k(0.8)], [k(0.69), k(0.45)], [k(0.9), k(0.8)]];
  const snow = [[k(0.37), k(0.36)], [k(0.45), k(0.22)], [k(0.53), k(0.36)]];
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size; const v = (y + 0.5) / size;
      let c = [5, 150, 105];
      if (inside(u, v, ...small)) c = [167, 243, 208];
      if (inside(u, v, ...big)) c = [255, 255, 255];
      if (inside(u, v, ...snow)) c = [209, 250, 229];
      raw.set([...c, 255], y * (size * 4 + 1) + 1 + x * 4);
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

export default function pwa() {
  let base = '/';
  return {
    name: 'hike-planner-pwa',
    apply: 'build',
    configResolved(config) { base = config.base; },
    transformIndexHtml() {
      const href = (f) => `${base}${f}`;
      return [
        { tag: 'link', attrs: { rel: 'manifest', href: href('manifest.webmanifest') }, injectTo: 'head' },
        { tag: 'link', attrs: { rel: 'icon', type: 'image/png', href: href('icon-192.png') }, injectTo: 'head' },
        { tag: 'link', attrs: { rel: 'apple-touch-icon', href: href('icon-180.png') }, injectTo: 'head' },
        { tag: 'meta', attrs: { name: 'theme-color', content: THEME }, injectTo: 'head' },
        { tag: 'meta', attrs: { name: 'apple-mobile-web-app-capable', content: 'yes' }, injectTo: 'head' },
      ];
    },
    generateBundle(_options, bundle) {
      const icons = { 'icon-192.png': iconPng(192), 'icon-512.png': iconPng(512), 'icon-maskable-512.png': iconPng(512, 0.12), 'icon-180.png': iconPng(180, 0.06) };
      for (const [fileName, source] of Object.entries(icons)) this.emitFile({ type: 'asset', fileName, source });
      this.emitFile({
        type: 'asset',
        fileName: 'manifest.webmanifest',
        source: JSON.stringify({
          name: 'Hike Planner (one screen, test)',
          short_name: 'Hike test',
          description: 'Plan hikes on the map or from a GPX file, and follow the plan on the trail, also offline.',
          start_url: './',
          scope: './',
          display: 'standalone',
          background_color: '#ffffff',
          theme_color: THEME,
          icons: [
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        }, null, 2),
      });
      const assets = [...Object.keys(bundle).filter((f) => f !== 'index.html' && !f.endsWith('.map')), ...Object.keys(icons), 'manifest.webmanifest'];
      const code = readFileSync(new URL('./sw.js', import.meta.url), 'utf8');
      const version = createHash('sha256').update(assets.join('|') + code).digest('hex').slice(0, 12);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: `const VERSION = '${version}';\nconst ASSETS = ${JSON.stringify(assets)};\n${code}` });
    },
  };
}
