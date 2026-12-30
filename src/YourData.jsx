// "Your data", opened from the menu at the top right on any step: the sync between devices, the backup, and deleting
import { useEffect, useRef, useState } from 'react';
import { BIN_DAYS, emptyBin, listBin, storageProtected } from './savedPlans.js';
import { backupFileName, buildBackup } from './planBackup.js';
import { downloadBlob } from './gpxExport.js';
import SyncCard from './SyncCard.jsx';
import { GarminCard } from './Garmin.jsx';
import { useGarminKey } from './garmin.js';
import { SYNC_ADDRESS, forgetEnded, useSync } from './syncControl.js';

const BUTTON = 'px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40';
const RED = 'px-3 py-1.5 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-40';
const RED_LINE = 'w-full px-3 py-2 rounded-lg border border-red-300 bg-white text-left text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-40 disabled:hover:bg-white';
const HINT = 'text-xs text-slate-500';

const counted = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const nameOf = (p) => p.trailName || p.fileName;

function Section({ title, danger = false, children }) {
  return (
    <section className={`rounded-2xl border px-4 py-3 ${danger ? 'border-red-200' : 'border-slate-200'}`}>
      <h3 data-help={`data-${title}`} className={`font-semibold ${danger ? 'text-red-700' : 'text-slate-900'}`}>{title}</h3>
      {children}
    </section>
  );
}

// The question before deleting. It scrolls into view: on a phone it can be below the edge
function Question({ text, children }) {
  const ref = useRef(null);
  useEffect(() => { ref.current.scrollIntoView({ block: 'nearest' }); }, []);
  return (
    <div ref={ref} role="group" aria-label={text} className="scroll-my-3 rounded-xl bg-slate-50 p-3">
      <p className="text-sm font-medium text-slate-900 break-words">{text}</p>
      {children}
    </div>
  );
}

// actions: see YourData. backUp: makes a backup, returns whether it worked
function DeleteSection({ plans, ownSets, busy, paired, actions, backUp }) {
  const [asking, setAsking] = useState(null); // 'recent' | 'saved' | 'sets' | 'bin'
  const [backed, setBacked] = useState(null); // null, or whether the backup made here worked
  const [working, setWorking] = useState(false);
  const [done, setDone] = useState(null); // { text, undo } or { error }
  const [bin, setBin] = useState([]);
  const readBin = async () => {
    const entries = await listBin();
    setBin(entries.map((x) => ({ ...x, days: Math.max(1, Math.ceil(BIN_DAYS - (Date.now() - x.deletedAt) / 86400000)) })));
  };
  useEffect(() => { readBin(); }, [plans]);
  const doneRef = useRef(null);
  useEffect(() => { if (done) doneRef.current?.scrollIntoView({ block: 'nearest' }); }, [done]);

  const saved = plans.filter((p) => p.saved);
  const recent = plans.filter((p) => !p.saved);
  const off = busy || working;
  const ask = (what) => { setAsking(what); setBacked(null); setDone(null); };
  // fn returns { text, undo } or { error }
  const act = async (fn) => {
    setWorking(true);
    setDone(null);
    const result = await fn();
    await readBin();
    setWorking(false);
    setAsking(null);
    setDone(result);
  };
  const cancel = <button type="button" className={BUTTON} disabled={off} onClick={() => setAsking(null)}>Cancel</button>;
  const backupFirst = (
    <button type="button" className={BUTTON} disabled={off || backed} onClick={async () => { setWorking(true); setBacked(await backUp()); setWorking(false); }}>
      {backed ? 'Backup downloaded' : 'Download backup first'}
    </button>
  );
  const failed = backed === false && <p role="alert" className="mt-2 text-sm text-red-600">The backup could not be made, because a plan could not be read.</p>;

  return (
    <Section title="Delete from this app" danger>
      <div className="mt-2 space-y-2">
        {asking === 'recent' ? (
          <Question text={`Delete ${counted(recent.length, 'recent plan')} for good?`}>
            <p className="mt-1 text-sm text-slate-600">Recent plans are only on this device and do not go to the bin. Saved plans stay.</p>
            <div className="mt-2 flex flex-wrap gap-2">{cancel}{backupFirst}
              <button type="button" className={RED} disabled={off} onClick={() => act(() => actions.deletePlans(recent))}>Delete {counted(recent.length, 'recent plan')}</button>
            </div>
            {failed}
          </Question>
        ) : <button type="button" className={RED_LINE} disabled={off || !recent.length} onClick={() => ask('recent')}>Delete recent plans ({recent.length})</button>}

        {asking === 'saved' ? (
          <Question text={paired ? `Where shall ${counted(saved.length, 'saved plan')} be deleted?` : `Delete ${counted(saved.length, 'saved plan')}?`}>
            <p className="mt-1 text-sm text-slate-600">{paired ? 'Each device where they are deleted keeps them' : 'They stay'} in the bin below for {BIN_DAYS} days, where you can restore them.</p>
            {paired ? (
              <>
                <div className="mt-2 flex flex-wrap gap-2">{cancel}{backupFirst}</div>
                <button type="button" className={RED + ' mt-3 w-full'} disabled={off} onClick={() => act(() => actions.deletePlans(saved, true))}>Only on this device</button>
                <p className={HINT + ' mt-1'}>This device then stops syncing. Your other devices keep the plans and go on syncing.</p>
                <button type="button" className={RED + ' mt-3 w-full'} disabled={off} onClick={() => act(() => actions.deletePlans(saved))}>On all paired devices</button>
                <p className={HINT + ' mt-1'}>The other devices delete them at their next sync.</p>
              </>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2">{cancel}{backupFirst}
                <button type="button" className={RED} disabled={off} onClick={() => act(() => actions.deletePlans(saved))}>Delete {counted(saved.length, 'saved plan')}</button>
              </div>
            )}
            {failed}
          </Question>
        ) : <button type="button" className={RED_LINE} disabled={off || !saved.length} onClick={() => ask('saved')}>Delete saved plans ({saved.length})</button>}

        {asking === 'sets' ? (
          <Question text={`Delete ${counted(ownSets.length, 'parameter set')} for good?`}>
            <p className="mt-1 text-sm text-slate-600 break-words">{ownSets.join(', ')}. The set “Default” gets the original values of the app. Your plans keep the values they were made with. A backup does not contain parameter sets.</p>
            <div className="mt-2 flex flex-wrap gap-2">{cancel}
              <button type="button" className={RED} disabled={off} onClick={() => act(actions.deleteSets)}>Delete {counted(ownSets.length, 'parameter set')}</button>
            </div>
          </Question>
        ) : <button type="button" className={RED_LINE} disabled={off || !ownSets.length} onClick={() => ask('sets')}>Delete parameter sets ({ownSets.length})</button>}
      </div>

      {done && (
        <p ref={doneRef} role="status" className={`mt-3 flex flex-wrap items-center gap-2 text-sm ${done.error ? 'text-red-600' : 'text-emerald-700'}`}>
          <span>{done.error ?? done.text}</span>
          {done.undo && <button type="button" className={BUTTON} disabled={off} onClick={() => act(done.undo)}>Undo</button>}
        </p>
      )}

      {bin.length > 0 && (
        <div className="mt-4 border-t border-slate-200 pt-3">
          <h4 className="text-sm font-semibold text-slate-900">Bin: deleted saved plans ({bin.length})</h4>
          <p className={HINT}>Kept on this device for {BIN_DAYS} days, then deleted for good.{paired && ' Restoring a plan brings it back on all paired devices.'}</p>
          <ul className="mt-2 divide-y divide-slate-200">
            {bin.map(({ id, plan, days }) => (
              <li key={id} className="flex items-center gap-2 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-slate-900">{nameOf(plan)}</span>
                  <span className={HINT}>{plan.distanceKm.toFixed(1)} km · {counted(days, 'day')} left</span>
                </span>
                <button type="button" className={BUTTON} disabled={off} aria-label={`Restore ${nameOf(plan)}`} onClick={() => act(() => actions.restorePlan(id, plan))}>Restore</button>
              </li>
            ))}
          </ul>
          {asking === 'bin' ? (
            <Question text={`Delete ${counted(bin.length, 'plan')} in the bin for good?`}>
              <p className="mt-1 text-sm text-slate-600">This cannot be undone.{paired && ' The bins of your other devices stay as they are.'}</p>
              <div className="mt-2 flex flex-wrap gap-2">{cancel}
                <button type="button" className={RED} disabled={off} onClick={() => act(async () => { await emptyBin(); return { text: 'The bin is empty.' }; })}>Empty the bin</button>
              </div>
            </Question>
          ) : <button type="button" className="text-sm text-red-600 underline disabled:opacity-40" disabled={off} onClick={() => ask('bin')}>Empty the bin</button>}
        </div>
      )}
    </Section>
  );
}

// pairText, onPairDone, onGarmin: see SyncCard. note: { text } or { error }, the outcome of the backup. ownSets: the person's
// parameter sets, without Default. actions: { deletePlans(plans, onlyHere), deleteSets(), restorePlan(id in the
// bin, plan) }, each returns { text, undo } or { error }
export default function YourData({ plans, busy, note, setNote, onRestore, ownSets, actions, pairText, onPairDone, onGarmin, onClose }) {
  const paired = Boolean(useSync().code);
  const garminKey = useGarminKey();
  const [making, setMaking] = useState(false);
  const [safe, setSafe] = useState(null); // whether the browser promised to keep the plans; null: not known
  useEffect(() => {
    let on = true;
    storageProtected().then((x) => { if (on) setSafe(x); });
    return () => { on = false; };
  }, [plans]);
  const ref = useRef(null);
  // Closing it takes the mark off the menu when the sync was ended elsewhere: that is told once
  const close = () => { forgetEnded(); onClose(); };
  const closeRef = useRef(close);
  useEffect(() => { closeRef.current = close; });
  useEffect(() => {
    ref.current.focus();
    const onKey = (e) => { if (e.key === 'Escape') closeRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const backUp = async () => {
    const name = backupFileName();
    try { downloadBlob(await buildBackup(plans), name); return name; } catch { return null; }
  };
  const makeBackup = async () => {
    setMaking(true);
    setNote(null);
    const name = await backUp();
    setNote(name ? { text: `Backup with ${counted(plans.length, 'plan')} downloaded: ${name}` } : { error: 'The backup could not be made, because a plan could not be read.' });
    setMaking(false);
  };

  return (
    <div className="fixed inset-0 z-[3000] bg-black/40 flex items-end sm:items-center justify-center" onClick={close}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="yourDataTitle"
        className="bg-white w-full sm:max-w-lg max-h-[92%] flex flex-col rounded-t-2xl sm:rounded-2xl shadow-xl outline-none" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 sm:px-6 py-3 border-b">
          <h2 id="yourDataTitle" className="text-lg font-semibold">Your data</h2>
          <button type="button" className="-my-2 -mr-2 flex h-11 w-11 shrink-0 items-center justify-center text-3xl leading-none text-slate-700" aria-label="Close" onClick={close}>×</button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 sm:px-6 py-4 space-y-4">
          {SYNC_ADDRESS && (
            <Section title="Sync between devices">
              <SyncCard savedCount={plans.filter((p) => p.saved).length} pairText={pairText} onPairDone={onPairDone} onGarmin={onGarmin} />
            </Section>
          )}
          {garminKey && <Section title="My Garmin"><GarminCard garminKey={garminKey} button={BUTTON} /></Section>}
          <Section title="Backup Saved & Recents">
            <p className={HINT + ' mt-0.5'}>
              {plans.length > 0
                ? `${paired ? 'Recent plans are' : 'Your plans are'} only in this browser on this device. ${safe ? 'The browser has agreed to keep them when storage runs low, but clearing the browser data deletes them.' : 'Clearing the browser data deletes them, and the browser may remove them when storage runs low.'} One backup file holds all Saved and Recent plans, also for another device.`
                : 'Open a backup file to bring your plans from another device.'}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {plans.length > 0 && <button type="button" className={BUTTON} onClick={makeBackup} disabled={busy || making}>{making ? 'Making the backup…' : 'Download backup'}</button>}
              <BackupFile busy={busy} onRestore={onRestore} />
            </div>
            {note && <p role="status" className={`mt-2 text-sm break-words ${note.error ? 'text-red-600' : 'text-emerald-700'}`}>{note.error ?? note.text}</p>}
          </Section>
          <DeleteSection plans={plans} ownSets={ownSets} busy={busy} paired={paired} backUp={async () => Boolean(await backUp())} actions={actions} />
        </div>
      </div>
    </div>
  );
}

export function BackupFile({ busy, onRestore }) {
  return (
    <label className={`${BUTTON} cursor-pointer focus-within:ring-2 focus-within:ring-emerald-500`}>
      Open a backup
      <input type="file" className="sr-only" accept=".json,application/json" disabled={busy}
        onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onRestore(file); }} />
    </label>
  );
}
