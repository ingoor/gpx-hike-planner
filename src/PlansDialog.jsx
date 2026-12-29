// "Sync between devices" and "Backup Saved & Recents", opened from the menu at the top right on any step
import { useEffect, useRef, useState } from 'react';
import { storageProtected } from './savedPlans.js';
import { backupFileName, buildBackup } from './planBackup.js';
import { downloadBlob } from './gpxExport.js';
import SyncCard from './SyncCard.jsx';
import { forgetEnded, useSync } from './syncControl.js';

export const SYNC_TITLE = 'Sync between devices';
export const BACKUP_TITLE = 'Backup Saved & Recents';
const BUTTON = 'px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40';

function Dialog({ title, onClose, children }) {
  const ref = useRef(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    ref.current.focus();
    const onKey = (e) => { if (e.key === 'Escape') close.current(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="fixed inset-0 z-[3000] bg-black/40 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="plansDialogTitle"
        className="bg-white w-full sm:max-w-lg max-h-[92vh] max-h-[92dvh] flex flex-col rounded-t-2xl sm:rounded-2xl shadow-xl outline-none" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 sm:px-6 py-3 border-b">
          <h2 id="plansDialogTitle" className="text-lg font-semibold">{title}</h2>
          <button type="button" className="text-2xl leading-none px-2 text-slate-500" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 py-4">{children}</div>
      </div>
    </div>
  );
}

export function SyncDialog({ onClose, ...card }) {
  // Told once: closing it takes the mark off the menu
  const close = () => { forgetEnded(); onClose(); };
  return <Dialog title={SYNC_TITLE} onClose={close}><SyncCard {...card} /></Dialog>;
}

export function BackupDialog({ plans, busy, note, setNote, onRestore, onClose }) {
  const paired = Boolean(useSync().code);
  const [making, setMaking] = useState(false);
  const [safe, setSafe] = useState(null); // whether the browser promised to keep the plans; null: not known
  useEffect(() => {
    let on = true;
    storageProtected().then((x) => { if (on) setSafe(x); });
    return () => { on = false; };
  }, [plans]);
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
  return (
    <Dialog title={BACKUP_TITLE} onClose={onClose}>
      <p className="text-sm text-slate-600">
        {plans.length > 0
          ? `${paired ? 'Recent plans are' : 'Your plans are'} only in this browser on this device. ${safe ? 'The browser has agreed to keep them when storage runs low, but clearing the browser data deletes them.' : 'Clearing the browser data deletes them, and the browser may remove them when storage runs low.'} One backup file holds all Saved and Recent plans, also for another device.`
          : 'Open a backup file to bring your plans from another device.'}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {plans.length > 0 && <button type="button" className={BUTTON} onClick={makeBackup} disabled={busy || making}>{making ? 'Making the backup…' : 'Download backup'}</button>}
        <label className={`${BUTTON} cursor-pointer focus-within:ring-2 focus-within:ring-emerald-500`}>
          Open a backup
          <input type="file" className="sr-only" accept=".json,application/json" disabled={busy}
            onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onRestore(file); }} />
        </label>
      </div>
      {note && <p role="status" className={`mt-3 text-sm break-words ${note.error ? 'text-red-600' : 'text-emerald-700'}`}>{note.error ?? note.text}</p>}
    </Dialog>
  );
}
