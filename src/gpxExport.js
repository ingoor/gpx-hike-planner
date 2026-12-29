// GPX export of the plan (#44): the trail with one track segment per hiking day, and waypoints
// for each day's start and end, the key climbs and descents, and the water points shown.
// Garmin, Komoot and OsmAnd show the waypoints on the trail.

const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const coord = (p) => `lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}"`;
const ele = (p) => (Number.isFinite(p.elevation) ? `<ele>${p.elevation.toFixed(1)}</ele>` : '');

function wpt(p, name, desc, sym, type) {
  return `  <wpt ${coord(p)}>${ele(p)}<name>${esc(name)}</name>${desc ? `<desc>${esc(desc)}</desc>` : ''}`
    + `<sym>${esc(sym)}</sym>${type ? `<type>${esc(type)}</type>` : ''}</wpt>`;
}

// points: [{ lat, lon, elevation, distance }]
// days: [{ day, start (Date), finish (Date), fromIndex, toIndex, fromKm, toKm, distance, ascent, descent }]
// sections: [{ id, kind: 'climb' | 'descent', fromIndex, toIndex, fromKm, toKm, lengthKm, heightM, avgSlope, maxSlope }]
// water: [{ lat, lon, type, name, drinkable, atKm, offTrailM }]
// fmt: { dateTime(Date) -> string }
export function buildPlanGpx({ name, points, days, sections, water, fmt }) {
  const out = [];
  out.push('<?xml version="1.0" encoding="UTF-8"?>');
  out.push('<gpx version="1.1" creator="Hike Planner" xmlns="http://www.topografix.com/GPX/1/1">');
  out.push(`  <metadata><name>${esc(name)}</name><time>${new Date().toISOString()}</time></metadata>`);

  const legs = days.length > 0 ? days : [{ day: 1, fromIndex: 0, toIndex: points.length - 1, fromKm: 0, toKm: points[points.length - 1].distance }];
  const multi = legs.length > 1;
  legs.forEach((d, i) => {
    const a = points[d.fromIndex];
    const b = points[d.toIndex];
    const km = `km ${d.fromKm.toFixed(1)}–${d.toKm.toFixed(1)}`;
    const info = d.distance !== undefined ? `, ${d.distance.toFixed(1)} km, +${Math.round(d.ascent)} / −${Math.round(d.descent)} m` : '';
    if (a) {
      out.push(wpt(a, multi ? `Day ${d.day} start` : 'Start',
        `${d.start ? `${fmt.dateTime(d.start)}. ` : ''}${multi ? `Day ${d.day}: ${km}${info}` : ''}`.trim(), 'Flag, Green', 'Day'));
    }
    if (b && (i === legs.length - 1 || multi)) {
      const last = i === legs.length - 1;
      out.push(wpt(b, last ? 'Finish' : `Day ${d.day} end`,
        `${d.finish ? `${fmt.dateTime(d.finish)}. ` : ''}${last ? '' : 'Overnight'}`.trim(), last ? 'Flag, Red' : 'Campground', 'Day'));
    }
  });

  sections.forEach((x) => {
    const p = points[x.fromIndex];
    if (!p) return;
    const height = `${x.kind === 'climb' ? '+' : '−'}${Math.round(Math.abs(x.heightM))} m`;
    out.push(wpt(p, `${x.id} ${x.kind === 'climb' ? 'climb' : 'descent'}`,
      `km ${x.fromKm.toFixed(1)}–${x.toKm.toFixed(1)}: ${x.lengthKm.toFixed(1)} km, ${height}, average ${Math.abs(x.avgSlope).toFixed(0)} %, max ${Math.abs(x.maxSlope).toFixed(0)} %`,
      x.kind === 'climb' ? 'Summit' : 'Trail Head', 'Key section'));
  });

  water.forEach((w) => {
    const drink = w.confidence ? `Water ${w.confidence}: ${w.note}`
      : w.drinkable === true ? 'Drinking water' : w.drinkable === false ? 'Not drinking water' : 'Drinkable: unknown';
    out.push(wpt(w, w.name ? `${w.type}: ${w.name}` : w.type,
      `At km ${w.atKm.toFixed(1)}, ${Math.round(w.offTrailM)} m off the trail. ${drink}. Check locally that it flows.`,
      'Drinking Water', 'Water'));
  });

  out.push(`  <trk><name>${esc(name)}</name>`);
  legs.forEach((d) => {
    out.push(`    <trkseg>${multi ? `<!-- Day ${d.day} -->` : ''}`);
    for (let k = d.fromIndex; k <= d.toIndex; k++) {
      const p = points[k];
      if (p) out.push(`      <trkpt ${coord(p)}>${ele(p)}</trkpt>`);
    }
    out.push('    </trkseg>');
  });
  out.push('  </trk>');
  out.push('</gpx>');
  return out.join('\n');
}

// A planned route (#107) as a plain GPX track. points: [{ lat, lon, elevation }]
export function buildRouteGpx(name, points) {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Hike Planner" xmlns="http://www.topografix.com/GPX/1/1">',
    `  <metadata><name>${esc(name)}</name><copyright author="OpenStreetMap contributors"><license>https://www.openstreetmap.org/copyright</license></copyright><time>${new Date().toISOString()}</time></metadata>`,
    `  <trk><name>${esc(name)}</name>`,
    '    <trkseg>',
    // A gap in the trail stays a gap
    ...points.map((p, i) => `${i > 0 && p.segment !== points[i - 1].segment ? '    </trkseg>\n    <trkseg>\n' : ''}      <trkpt ${coord(p)}>${ele(p)}</trkpt>`),
    '    </trkseg>',
    '  </trk>',
    '</gpx>',
  ].join('\n');
}

export const downloadText = (text, fileName, type = 'application/gpx+xml') => downloadBlob(new Blob([text], { type }), fileName);

export function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
