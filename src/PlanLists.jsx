// The plans in Start: Saved (kept until the person deletes them) and Recent (filled automatically), with the backup
import React, { useEffect, useRef, useState } from 'react';
import { MAX_RECENT_PLANS, storageProtected } from './savedPlans.js';
import { backupFileName, buildBackup } from './planBackup.js';
import { downloadBlob } from './gpxExport.js';
import { formatDateTime } from './trail.js';
import { PlanTick, TickHint } from './ComparePlans.jsx';
import SyncCard from './SyncCard.jsx';
import { SYNC_ADDRESS, useSync } from './syncControl.js';
import OfflineButton from './OfflineButton.jsx';

const ICON = { viewBox: '0 0 24 24', className: 'w-5 h-5', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
export const Bookmark = ({ filled }) => <svg {...ICON} fill={filled ? 'currentColor' : 'none'}><path d="M6 4h12v16l-6-4-6 4z" /></svg>;
const SMALL = 'px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40';

// ticked: ids of the plans to compare, or null when there is nothing to compare with
function PlanRow({ plan: p, busy, ticked, onTick, onOpen, onKeep, onDelete, offline, online, onDropOffline }) {
  const [asking, setAsking] = useState(false);
  const name = p.trailName || p.fileName;
  if (asking) {
    return (
      <li className="flex flex-wrap items-center gap-2 px-4 py-3">
        <span className="flex-1 min-w-40 text-sm text-slate-700 break-words">Delete “{name}” from Saved?</span>
        <button type="button" className={SMALL} onClick={() => setAsking(false)}>Cancel</button>
        <button type="button" className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700" onClick={() => onDelete(p.id)}>Delete</button>
      </li>
    );
  }
  return (
    <li>
      <div className="flex items-center">
        {ticked && <PlanTick name={name} on={ticked.includes(p.id)} count={ticked.length} onToggle={() => onTick(p.id)} />}
        <button type="button" className={`flex-1 min-w-0 text-left ${ticked ? 'pl-2 pr-4' : 'px-4'} py-3 hover:bg-emerald-50`} onClick={() => onOpen(p)} disabled={busy}>
          <span className="block font-medium text-slate-900 truncate">{name}</span>
          <span className="block text-xs text-slate-500">
            {p.distanceKm.toFixed(1)} km · {p.days} {p.days === 1 ? 'day' : 'days'}
            {p.settings?.startDateTime && ` · start ${formatDateTime(new Date(p.settings.startDateTime))}`}
          </span>
          {p.readOnly && <span className="mt-1 inline-block text-xs rounded-full bg-sky-100 text-sky-900 px-2 py-0.5">Shared with you · read only</span>}
        </button>
        <button type="button" className={`px-3 py-3 hover:text-emerald-700 ${p.saved ? 'text-emerald-600' : 'text-slate-400'}`} disabled={busy}
          onClick={() => onKeep(p.id, !p.saved)} aria-label={p.saved ? `Move ${name} back to Recent` : `Keep ${name} in Saved`} title={p.saved ? 'Move back to Recent' : 'Keep in Saved'}>
          <Bookmark filled={p.saved} />
        </button>
        <button type="button" className="pl-2 pr-4 py-3 text-slate-400 hover:text-red-600" disabled={busy}
          onClick={() => (p.saved ? setAsking(true) : onDelete(p.id))} aria-label={`Delete ${name}`} title="Delete">
          <svg {...ICON} fill="none"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
        </button>
      </div>
      <OfflineButton plan={p} offline={offline} online={online} onDrop={onDropOffline} className={`${ticked ? 'pl-11' : 'pl-4'} pr-4 pb-3 -mt-1`} />
    </li>
  );
}

function PlanList({ title, hint, plans, ...actions }) {
  return (
    <div className="mt-6">
      <h3 className="font-semibold text-slate-900">{title}</h3>
      <p className="text-xs text-slate-500 mt-0.5">{hint}</p>
      {plans.length > 0 && (
        <ul className="mt-2 divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white overflow-hidden">
          {plans.map((p) => <PlanRow key={p.id} plan={p} {...actions} />)}
        </ul>
      )}
    </div>
  );
}

export default function PlanLists({ plans, busy, note, setNote, onOpen, onKeep, onDelete, onRestore, ticked, onTick, onClearTicks, offline, online, onDropOffline, pairText, onPairDone }) {
  const paired = Boolean(useSync().code);
  const [making, setMaking] = useState(false);
  const [safe, setSafe] = useState(null); // whether the browser promised to keep the plans; null: not known
  useEffect(() => {
    let on = true;
    storageProtected().then((x) => { if (on) setSafe(x); });
    return () => { on = false; };
  }, [plans]);
  // The outcome can be below the fold: a backup can also be opened with the file field at the top
  const noteRef = useRef(null);
  useEffect(() => { if (note) noteRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [note]);
  const makeBackup = async () => {
    setMaking(true);
    setNote(null);
    try {
      const name = backupFileName();
      downloadBlob(await buildBackup(plans), name);
      setNote({ text: `Backup with ${plans.length} ${plans.length === 1 ? 'plan' : 'plans'} downloaded: ${name}` });
    } catch {
      setNote({ error: 'The backup could not be made, because a plan could not be read.' });
    } finally {
      setMaking(false);
    }
  };
  const saved = plans.filter((p) => p.saved);
  const recent = plans.filter((p) => !p.saved);
  const comparable = plans.length > 1;
  const actions = { offline, online, onDropOffline, busy, onOpen, onKeep, onDelete, onTick, ticked: comparable ? ticked : null };
  return (
    <>
      {plans.length > 0 && (
        <>
          {comparable && <TickHint count={ticked.length} onClear={onClearTicks} />}
          <PlanList title="Saved" plans={saved} {...actions}
            hint={saved.length ? 'Kept until you delete them.' : 'Press the bookmark beside a recent plan to keep it here.'} />
          {recent.length > 0 && (
            <PlanList title="Recent" plans={recent} {...actions}
              hint={`Added automatically. Only the newest ${MAX_RECENT_PLANS} stay.`} />
          )}
        </>
      )}
      {SYNC_ADDRESS && <SyncCard savedCount={saved.length} pairText={pairText} onPairDone={onPairDone} />}
      <div className="mt-6 rounded-2xl border border-slate-200 bg-white px-4 py-3">
        <h3 className="font-semibold text-slate-900">Backup</h3>
        <p className="text-xs text-slate-500 mt-0.5">
          {plans.length > 0
            ? `${paired ? 'Recent plans are' : 'Your plans are'} only in this browser on this device. ${safe ? 'The browser has agreed to keep them when storage runs low, but clearing the browser data deletes them.' : 'Clearing the browser data deletes them, and the browser may remove them when storage runs low.'} One backup file holds them all, also for another device.`
            : 'Open a backup file to bring your plans from another device.'}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {plans.length > 0 && <button type="button" className={SMALL} onClick={makeBackup} disabled={busy || making}>{making ? 'Making the backup…' : 'Download backup'}</button>}
          <label className={`${SMALL} cursor-pointer focus-within:ring-2 focus-within:ring-emerald-500`}>
            Open a backup
            <input type="file" className="sr-only" accept=".json,application/json" disabled={busy}
              onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onRestore(file); }} />
          </label>
        </div>
        {note && <p ref={noteRef} role="status" className={`mt-2 text-sm break-words scroll-my-24 ${note.error ? 'text-red-600' : 'text-emerald-700'}`}>{note.error ?? note.text}</p>}
      </div>
    </>
  );
}
