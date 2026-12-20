// Minimal Garmin FIT decoder: reads the "record" messages (position, altitude, time) of FIT course
// and activity files, in the browser, with no library. Spec: https://developer.garmin.com/fit/protocol/

const MESG_RECORD = 20;
const MESG_SESSION = 18;
const FIELD_TOTAL_ASCENT = 22; // uint16, m
const FIELD_TOTAL_DESCENT = 23; // uint16, m
const FIELD_LAT = 0; // sint32, semicircles
const FIELD_LON = 1; // sint32, semicircles
const FIELD_ALTITUDE = 2; // uint16, scale 5, offset 500 (m)
const FIELD_ENHANCED_ALTITUDE = 78; // uint32, scale 5, offset 500 (m)
const FIELD_TIMESTAMP = 253; // uint32, seconds since 1989-12-31 00:00 UTC
const FIT_EPOCH_MS = 631065600000;
const SEMICIRCLE_TO_DEG = 180 / 2 ** 31;

// Reads one field value. Returns null for the FIT "invalid" value or an unsupported size.
function readValue(view, pos, size, baseType, little) {
  switch (baseType & 0x1f) {
    case 0x05: { // sint32 (0x85)
      if (size !== 4) return null;
      const v = view.getInt32(pos, little);
      return v === 0x7fffffff ? null : v;
    }
    case 0x04: { // uint16 (0x84)
      if (size !== 2) return null;
      const v = view.getUint16(pos, little);
      return v === 0xffff ? null : v;
    }
    case 0x06: // uint32 (0x86)
    case 0x0c: { // uint32z (0x8C)
      if (size !== 4) return null;
      const v = view.getUint32(pos, little);
      return v === 0xffffffff || ((baseType & 0x1f) === 0x0c && v === 0) ? null : v;
    }
    default:
      return null;
  }
}

// True if the bytes look like a FIT file (".FIT" at offset 8)
export function isFitFile(buffer) {
  const b = new Uint8Array(buffer, 0, Math.min(12, buffer.byteLength));
  return b.length >= 12 && String.fromCharCode(b[8], b[9], b[10], b[11]) === '.FIT';
}

// ArrayBuffer -> [{ lat, lon, elevation, time }] in file order. Points without a position are left out.
// elevation is the device altitude (barometric when the device has a barometer, else GPS), null if missing.
// time is a Date or null. Chained FIT files (several files back to back) are read one after another.
export function parseFitRecords(buffer) {
  return readFit(buffer).points;
}

// Total ascent and descent the watch recorded (FIT session messages, summed over chained files),
// or null when the file has none (e.g. a course file).
export function parseFitTotals(buffer) {
  return readFit(buffer).totals;
}

function readFit(buffer) {
  const view = new DataView(buffer);
  const points = [];
  let totals = null;
  let fileStart = 0;
  while (fileStart + 12 <= buffer.byteLength) {
    const headerSize = view.getUint8(fileStart);
    const dataSize = view.getUint32(fileStart + 4, true);
    const sig = String.fromCharCode(...new Uint8Array(buffer, fileStart + 8, 4));
    if (sig !== '.FIT' || headerSize < 12) throw new Error('Not a FIT file');
    const end = fileStart + headerSize + dataSize;
    if (end > buffer.byteLength) throw new Error('FIT file is cut off');
    const defs = new Map(); // local message type -> definition
    let lastTimestamp = null; // for compressed timestamp headers
    let pos = fileStart + headerSize;
    while (pos < end) {
      const header = view.getUint8(pos++);
      let local;
      let timeOffset = null;
      if (header & 0x80) { // compressed timestamp header: always a data message
        local = (header >> 5) & 0x03;
        timeOffset = header & 0x1f;
      } else {
        local = header & 0x0f;
        if (header & 0x40) { // definition message
          const little = view.getUint8(pos + 1) === 0;
          const global = view.getUint16(pos + 2, little);
          const count = view.getUint8(pos + 4);
          pos += 5;
          const fields = [];
          for (let i = 0; i < count; i++, pos += 3) {
            fields.push({ num: view.getUint8(pos), size: view.getUint8(pos + 1), type: view.getUint8(pos + 2) });
          }
          let devSize = 0;
          if (header & 0x20) { // developer fields: skip their bytes
            const devCount = view.getUint8(pos++);
            for (let i = 0; i < devCount; i++, pos += 3) devSize += view.getUint8(pos + 1);
          }
          const size = fields.reduce((sum, f) => sum + f.size, 0) + devSize;
          defs.set(local, { little, global, fields, size });
          continue;
        }
      }
      const def = defs.get(local);
      if (!def) throw new Error('FIT data message without definition');
      if (def.global === MESG_SESSION) {
        const values = {};
        let p = pos;
        def.fields.forEach((f) => {
          values[f.num] = readValue(view, p, f.size, f.type, def.little);
          p += f.size;
        });
        const up = values[FIELD_TOTAL_ASCENT];
        const down = values[FIELD_TOTAL_DESCENT];
        if (up != null || down != null) {
          totals = totals ?? { ascent: 0, descent: 0 };
          totals.ascent += up ?? 0;
          totals.descent += down ?? 0;
        }
      }
      if (def.global === MESG_RECORD || def.fields.some((f) => f.num === FIELD_TIMESTAMP)) {
        const values = {};
        let p = pos;
        def.fields.forEach((f) => {
          values[f.num] = readValue(view, p, f.size, f.type, def.little);
          p += f.size;
        });
        let ts = values[FIELD_TIMESTAMP] ?? null;
        if (ts !== null) lastTimestamp = ts;
        else if (timeOffset !== null && lastTimestamp !== null) {
          // 5-bit rolling offset from the last full timestamp
          ts = lastTimestamp + ((timeOffset - (lastTimestamp & 0x1f)) & 0x1f);
          lastTimestamp = ts;
        }
        if (def.global === MESG_RECORD) {
          const lat = values[FIELD_LAT];
          const lon = values[FIELD_LON];
          if (lat != null && lon != null) {
            const raw = values[FIELD_ENHANCED_ALTITUDE] ?? values[FIELD_ALTITUDE] ?? null;
            points.push({
              lat: lat * SEMICIRCLE_TO_DEG,
              lon: lon * SEMICIRCLE_TO_DEG,
              elevation: raw === null ? null : raw / 5 - 500,
              time: ts === null ? null : new Date(FIT_EPOCH_MS + ts * 1000),
            });
          }
        }
      }
      pos += def.size;
    }
    fileStart = end + 2; // skip the file CRC
  }
  return { points, totals };
}
