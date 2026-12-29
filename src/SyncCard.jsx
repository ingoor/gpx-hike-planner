// "Sync between devices" in Start: pair two devices with a QR code or a typed code, and see how the sync is doing
import { useEffect, useRef, useState } from 'react';
import { PAIR_PREFIX, pairLink, readCode, showCode } from './syncCode.js';
import { endPairing, joinPairing, leavePairing, renewPairing, startPairing, syncNow, useSync } from './syncControl.js';
import { useConnection } from './useConnection.js';
import { formatDateTime } from './trail.js';

const BUTTON = 'px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40';
const MAIN = 'px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 disabled:opacity-40';
const RED = 'px-3 py-1.5 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-40';

const plansText = (n) => `${n} saved ${n === 1 ? 'plan' : 'plans'}`;
const SAFE = 'Your plans are safe on this device and are sent later.';
const errorText = (kind, online) => ({
  unreachable: online ? `The online storage cannot be reached. Its free allowance for today may be used up. ${SAFE}` : `Waiting for an internet connection. ${SAFE}`,
  busy: `The online storage has too many requests now. ${SAFE}`,
  unknown: 'This code is not in use any more. Show the code on the other device again.',
  ended: 'This code was replaced or ended on another device. Show the present code there.',
  refused: 'The online storage refused this app.',
  newer: 'Another device has a newer version of the app. Reload the app here, then sync again.',
  failed: 'The plans could not be read or stored on this device. The storage of this browser may be full.',
}[kind] ?? 'The sync did not work.');

// Black on white in dark mode too, or cameras cannot read it
function QrCode({ text }) {
  const [path, setPath] = useState(null);
  useEffect(() => {
    let on = true;
    import('qrcode-generator').then(({ default: qrcode }) => {
      const qr = qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      const n = qr.getModuleCount();
      let d = '';
      for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) if (qr.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
      if (on) setPath({ d, size: n + 8 });
    }).catch(() => {}); // the code can be typed
    return () => { on = false; };
  }, [text]);
  if (!path) return <div className="h-56 w-56" />;
  return (
    <svg viewBox={`0 0 ${path.size} ${path.size}`} className="h-56 w-56 rounded-lg border border-slate-200" role="img" aria-label="QR code for pairing" shapeRendering="crispEdges">
      <rect width="100%" height="100%" fill="#fff" /><path d={path.d} fill="#000" />
    </svg>
  );
}

function ShowCode({ code, onClose }) {
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard.writeText(showCode(code)).then(() => setCopied(true)).catch(() => {});
  return (
    <div className="mt-3 rounded-xl bg-slate-50 p-3">
      <p className="text-sm text-slate-700">Scan this with the camera of the other device, then press Connect there.</p>
      <div className="mt-2 flex justify-center"><QrCode text={pairLink(code)} /></div>
      <p className="mt-2 text-sm text-slate-700">No camera, or the app is on the Home Screen of an iPhone? Open the app there, press “Enter a code” and type:</p>
      <p className="mt-1 select-all break-words text-center font-mono text-base font-semibold text-slate-900">{showCode(code)}</p>
      <p className="mt-2 text-xs text-slate-500">This code is the key to your saved plans. Do not share it, and keep a copy in a safe place: nobody can recover it.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={BUTTON} onClick={copy}>{copied ? 'Copied' : 'Copy the code'}</button>
        <button type="button" className={BUTTON} onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

// A question before something that cannot be undone
function Ask({ text, action, className = RED, busy, onYes, onNo }) {
  return (
    <div className="mt-3 rounded-xl bg-slate-50 p-3">
      <p className="text-sm text-slate-700">{text}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={BUTTON} disabled={busy} onClick={onNo}>Cancel</button>
        <button type="button" className={className} disabled={busy} onClick={onYes}>{action}</button>
      </div>
    </div>
  );
}

// pairText: the link the app was opened with, or null
export default function SyncCard({ savedCount, pairText, onPairDone }) {
  const sync = useSync();
  const online = useConnection() === 'online';
  const { code, busy } = sync;
  const [asked, setOpen] = useState(null); // 'code' | 'type' | 'renew' | 'leave' | 'end' | { join: code }
  const open = !code && ['code', 'renew', 'leave', 'end'].includes(asked) ? null : asked; // ended elsewhere meanwhile
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState(null);
  const ref = useRef(null);

  const check = async (text) => {
    const found = await readCode(text);
    setProblem(found ? null : text.includes(PAIR_PREFIX) ? 'This pairing link is incomplete. Scan the QR code again.' : 'This code is not complete, or it has a typing mistake.');
    if (found) setOpen({ join: found });
  };
  useEffect(() => {
    if (!pairText || !sync.ready) return;
    check(pairText);
    onPairDone();
  }, [pairText, sync.ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // The app was opened by scanning a code: the question is below the lists, which can still be loading
  const joining = Boolean(open?.join);
  useEffect(() => { if (joining) ref.current?.scrollIntoView({ block: 'center' }); }, [joining, savedCount]);

  // Does a pairing action. Its error is kept here, because a failed one changes nothing
  const act = async (fn, next = null) => {
    setProblem(null);
    const error = await fn();
    if (error) setProblem(errorText(error, online)); else { setOpen(next); setTyped(''); }
  };
  if (!sync.ready) return null;

  return (
    <div ref={ref} className="mt-6 rounded-2xl border border-slate-200 bg-white px-4 py-3">
      <h3 className="font-semibold text-slate-900">Sync between devices</h3>
      <p className="text-xs text-slate-500 mt-0.5">
        {code
          ? 'The Saved list is the same on all paired devices. Recent plans stay on this device.'
          : 'Pair your phone and computer once, and both keep the same Saved list. No account needed. Plans are encrypted on your device, so the online storage cannot read them.'}
      </p>
      {sync.ended && !code && !open && <p className="mt-2 text-sm text-amber-800">The sync was ended on another device. Your plans are still here. To go on, enter the new code.</p>}
      {code && (
        <p role="status" className="mt-2 text-sm text-slate-700">
          {busy ? 'Syncing…' : sync.error ? <span className="text-amber-800">{errorText(sync.error, online)}</span>
            : !sync.full && <span className="text-emerald-700">{plansText(savedCount - sync.tooLarge.length)} in sync</span>}
          {!busy && sync.syncedAt && <span className="text-slate-500">{sync.full ? 'Last' : ' · last'} synced {formatDateTime(new Date(sync.syncedAt))}</span>}
        </p>
      )}
      {code && sync.full && <p className="mt-1 text-sm text-amber-800">The online storage for your devices is full, so some plans are only on this device. Delete saved plans that you do not need.</p>}
      {code && sync.tooLarge.length > 0 && <p className="mt-1 text-sm text-amber-800 break-words">Too large to sync, so only on this device: {sync.tooLarge.join(', ')}</p>}

      {open === null && (
        <div className="mt-2 flex flex-wrap gap-2">
          {code ? (
            <>
              <button type="button" className={BUTTON} disabled={busy} onClick={() => { setProblem(null); syncNow(); }}>Sync now</button>
              <button type="button" className={BUTTON} onClick={() => setOpen('code')}>Add a device</button>
              <button type="button" className={BUTTON} disabled={busy} onClick={() => setOpen('renew')}>Lost a device</button>
              <button type="button" className={BUTTON} disabled={busy} onClick={() => setOpen('leave')}>Stop</button>
            </>
          ) : (
            <>
              <button type="button" className={MAIN} disabled={busy} onClick={() => act(startPairing, 'code')}>{busy ? 'One moment…' : 'Pair a device'}</button>
              <button type="button" className={BUTTON} disabled={busy} onClick={() => setOpen('type')}>Enter a code</button>
            </>
          )}
        </div>
      )}
      {open === 'code' && code && <ShowCode code={code} onClose={() => setOpen(null)} />}
      {open === 'type' && (
        <form className="mt-3 rounded-xl bg-slate-50 p-3" onSubmit={(e) => { e.preventDefault(); check(typed); }}>
          <label className="block text-sm text-slate-700">
            The code that the other device shows
            <input className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-slate-900" value={typed} onChange={(e) => setTyped(e.target.value)}
              autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} />
          </label>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={BUTTON} onClick={() => { setOpen(null); setProblem(null); }}>Cancel</button>
            <button type="submit" className={MAIN} disabled={!typed.trim()}>Continue</button>
          </div>
        </form>
      )}
      {open?.join && (
        <Ask busy={busy} className={MAIN} action={busy ? 'Connecting…' : 'Connect'} onNo={() => { setOpen(null); setProblem(null); }} onYes={() => act(() => joinPairing(open.join))}
          text={`Connect this device? Both devices then have the saved plans of both${savedCount ? `, including the ${plansText(savedCount)} on this one` : ''}. Continue only if the code comes from your own device.${code && code !== open.join ? ' This replaces the present pairing of this device.' : ''}`} />
      )}
      {open === 'renew' && (
        <Ask busy={busy} action="Make a new code" onNo={() => setOpen(null)} onYes={() => act(renewPairing, 'code')}
          text="This makes a new code and disconnects all other devices. A lost device gets no more changes, but the plans already on it stay there. Connect the devices you still have with the new code." />
      )}
      {open === 'leave' && (
        <>
          <Ask busy={busy} className={MAIN} action="Stop on this device" onNo={() => setOpen(null)} onYes={() => act(leavePairing)}
            text="Stop the sync on this device only? Its plans stay here, and the other devices go on." />
          <button type="button" className="mt-2 text-sm text-red-600 underline disabled:opacity-40" disabled={busy} onClick={() => setOpen('end')}>Stop on all devices and delete the online copy</button>
        </>
      )}
      {open === 'end' && (
        <Ask busy={busy} action="Stop everywhere" onNo={() => setOpen(null)} onYes={() => act(endPairing)}
          text="Stop the sync on all devices and delete the online copy? The plans stay on every device that has them." />
      )}
      {problem && <p role="alert" className="mt-2 text-sm text-red-600">{problem}</p>}
    </div>
  );
}
