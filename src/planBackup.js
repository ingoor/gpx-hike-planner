// A backup of all plans in one file, to keep somewhere else or to open on another device.
// It is a JSON file: { app, version, createdAt, plans }. Each plan is stored as it is in the browser, with its trail
// file compressed. It is read by this app only, through "Open a backup" or the normal file field.

const APP = 'Hike Planner backup'; // a fixed name: backups are recognised by it
const VERSION = 1;

const pipe = async (blob, transform) => new Uint8Array(await new Response(blob.stream().pipeThrough(transform)).arrayBuffer());

async function fileToText(file) {
  const bytes = await pipe(file, new CompressionStream('gzip'));
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
async function textToBytes(text) {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  return pipe(new Blob([bytes]), new DecompressionStream('gzip'));
}

// Values that JSON cannot hold are written as { $: kind, v: value }
const TYPED = { Float32Array, Float64Array, Int8Array, Uint8Array, Int16Array, Uint16Array, Int32Array, Uint32Array };
export function pack(x) {
  if (typeof x === 'number' && !Number.isFinite(x)) return { $: 'number', v: String(x) };
  if (x === null || typeof x !== 'object') return x;
  if (x instanceof Date) return { $: 'Date', v: x.getTime() };
  if (x instanceof Map) return { $: 'Map', v: [...x].map(pack) };
  if (x instanceof Set) return { $: 'Set', v: [...x].map(pack) };
  if (ArrayBuffer.isView(x) && TYPED[x.constructor.name]) return { $: x.constructor.name, v: Array.from(x, pack) };
  if (Array.isArray(x)) return Array.from(x, (y) => (y === undefined ? null : pack(y)));
  return Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined).map(([k, v]) => [k, pack(v)]));
}
export function unpack(x) {
  if (x === null || typeof x !== 'object') return x;
  if (Array.isArray(x)) return x.map(unpack);
  if (typeof x.$ === 'string' && 'v' in x) {
    if (x.$ === 'number') return Number(x.v);
    if (x.$ === 'Date') return new Date(x.v);
    if (x.$ === 'Map') return new Map(unpack(x.v));
    if (x.$ === 'Set') return new Set(unpack(x.v));
    if (Object.hasOwn(TYPED, x.$)) return TYPED[x.$].from(unpack(x.v));
  }
  return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, unpack(v)]));
}

// The backup as a Blob. A plan whose trail file cannot be read is an error: a backup must not leave one out silently.
export async function buildBackup(plans) {
  const parts = [`{"app":${JSON.stringify(APP)},"version":${VERSION},"createdAt":${JSON.stringify(new Date().toISOString())},"plans":[`];
  for (const [i, { file, ...plan }] of plans.entries()) {
    parts.push(`${i ? ',' : ''}\n${JSON.stringify({ ...pack(plan), file: await fileToText(new Blob([file])) })}`);
  }
  parts.push('\n]}\n');
  return new Blob(parts, { type: 'application/json' });
}

export const isBackupFile = (file) => /\.json$/i.test(file?.name ?? '');
export const backupFileName = (now = new Date()) => {
  const two = (n) => String(n).padStart(2, '0');
  return `hike-planner-backup-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}.json`;
};

// The plans of a backup file, and how many entries were damaged: { plans, damaged }. Throws an Error with a message
// for the person when the file is not a backup.
export async function readBackup(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { throw new Error('This file is not a Hike Planner backup, or it is damaged.'); }
  if (data?.app !== APP || !Array.isArray(data.plans)) throw new Error('This file is not a Hike Planner backup.');
  if (data.version > VERSION) throw new Error('This backup was made by a newer version of the app. Reload the app, then open it again.');
  const plans = [];
  for (const x of data.plans) {
    try {
      const { file: text, ...rest } = x;
      const plan = unpack(rest);
      const bytes = await textToBytes(text);
      if (typeof plan.id !== 'string' || typeof plan.fileName !== 'string' || !Number.isFinite(plan.savedAt) || !Number.isFinite(plan.distanceKm)
        || !Number.isFinite(plan.days) || !plan.settings || typeof plan.settings !== 'object') continue;
      plans.push({ ...plan, trailName: String(plan.trailName ?? ''), saved: plan.saved === true, file: new File([bytes], plan.fileName) });
    } catch {
      // damaged: counted below
    }
  }
  return { plans, damaged: data.plans.length - plans.length };
}
