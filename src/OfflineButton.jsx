// "Make available offline" for one plan, with its progress and outcome. offline: from useOfflinePlans; onUpdate: the
// open plan has to load its own online data again too, or it would be saved over the new data. menuRow: the look of a line
// in a menu, with an icon, instead of a button
import React, { useState } from 'react';
import { AREA_KM } from './offlineArea.js';

const LINK = 'underline font-medium text-sky-700 hover:text-sky-900 disabled:opacity-50 disabled:no-underline';
const PILL = 'px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40';
const size = (bytes) => (bytes < 1e6 ? 'under 1 MB' : `${Math.round(bytes / 1e6)} MB`);
const day = (at) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export default function OfflineButton({ plan, offline, online, onDrop, onUpdate, menuRow, icon, className = '' }) {
  const [asking, setAsking] = useState(false);
  const { areas, job, start, stop } = offline;
  const area = areas[plan.id];
  const name = plan.trailName || plan.fileName;
  const busy = Boolean(job && !job.error);
  if (job?.id === plan.id && !job.error) {
    return (
      <p className={`text-xs text-slate-600 ${className}`} role="status">
        <span className="mr-2 inline-block h-3 w-3 align-[-2px] animate-spin rounded-full border-2 border-emerald-600 border-r-transparent" />
        {job.text}{' '}
        <button type="button" className={LINK} onClick={stop}>Stop</button>
      </p>
    );
  }
  if (asking) {
    return (
      <p className={`text-xs text-slate-700 ${className}`}>
        Remove the offline data? The plan stays.{' '}
        <button type="button" className={LINK} onClick={() => { setAsking(false); onDrop(plan); }}>Remove</button>{' · '}
        <button type="button" className={LINK} onClick={() => setAsking(false)}>Cancel</button>
      </p>
    );
  }
  if (menuRow && !area?.done) {
    return (
      <>
        <button type="button" role="menuitem" className={menuRow} disabled={!online || busy} onClick={() => start(plan)}
          title={`Saves paths and heights up to ${AREA_KM} km from the trail, water points, weather and the map, so the route can be changed without a connection`}>
          {icon}<span className="flex-1">{area ? 'Go on making it available offline' : 'Make available offline'}{!online && ' (needs internet)'}</span>
        </button>
        {job?.id === plan.id && job.error && <p className="px-3 pb-2 text-xs text-red-600" role="status">{job.error}</p>}
      </>
    );
  }
  return (
    <div className={`text-xs ${className}`}>
      {area?.done ? (
        <p className="text-slate-600">
          <span className="font-medium text-emerald-700" title={`The route can be changed without a connection, up to ${AREA_KM} km from the trail`}>✓ Available offline</span>
          {` · ${day(area.at)} · ${size(area.bytes)} · `}
          <button type="button" className={LINK} disabled={!online || busy} onClick={() => { onUpdate?.(); start(plan, true); }} aria-label={`Update the offline data of ${name}`}>Update</button>{' · '}
          <button type="button" className={LINK} disabled={busy} onClick={() => setAsking(true)} aria-label={`Remove the offline data of ${name}`}>Remove</button>
        </p>
      ) : (
        <p>
          <button type="button" className={PILL} disabled={!online || busy} onClick={() => start(plan)} aria-label={`Make ${name} available offline`}
            title={`Saves paths and heights up to ${AREA_KM} km from the trail, water points, weather and the map, so the route can be changed without a connection`}>
            {area ? 'Go on making it available offline' : 'Make available offline'}
          </button>
          {!online && <span className="text-slate-500"> (needs an internet connection)</span>}
        </p>
      )}
      {area?.done && area.missing?.length > 0 && <p className="text-amber-700">Not saved: {area.missing.join(', ')}.{' '}
          <button type="button" className={LINK} disabled={!online || busy} onClick={() => { onUpdate?.(); start(plan); }}>Load only what is missing</button></p>}
      {job?.id === plan.id && job.error && <p className="text-red-600" role="status">{job.error}</p>}
    </div>
  );
}
