// The screens of "Send to my Garmin" (garmin.js): sending the plan, connecting this device, and the part in "Your data"
import { useEffect, useRef, useState } from 'react';
import QrCode from './QrCode.jsx';
import { connectGarmin, coursesOf, disconnectGarmin, garminLink, readKey, sendCourse, useGarminKey } from './garmin.js';
import { offlineText } from './connection.js';
import { useConnection } from './useConnection.js';
import { BTN_PRIMARY, BTN_SECONDARY, HINT, INPUT, LABEL } from './ui.jsx';

const errorText = (kind, connection) => ({
  unreachable: connection === 'online' ? 'The service that sends to Garmin did not answer. Please try again.' : `${offlineText(connection)} Try again when you are connected.`,
  key: 'This device is not connected to your Garmin any more. Open the connecting link again.',
  signin: 'Garmin wants you to sign in again. Start “start-garmin-signin” on your PC, then try again.',
  busy: 'Garmin has too many requests now. Please try again in some minutes.',
  request: 'The service refused this trail.',
}[kind] ?? 'Garmin did not accept the trail. Garmin may have changed something, or it has a problem now.');

function Dialog({ title, onClose, children }) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });
  useEffect(() => {
    if (!ref.current.contains(document.activeElement)) ref.current.focus();
    const onKey = (e) => { if (e.key === 'Escape') closeRef.current?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="fixed inset-0 z-[3000] bg-black/40 flex items-end sm:items-center justify-center" onClick={() => onClose?.()}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="garminTitle" onClick={(e) => e.stopPropagation()}
        className="bg-white w-full sm:max-w-md max-h-[92%] overflow-y-auto rounded-t-2xl sm:rounded-2xl shadow-xl p-4 sm:p-6 outline-none">
        <h2 id="garminTitle" className="text-lg font-semibold mb-3">{title}</h2>
        {children}
      </div>
    </div>
  );
}

// points, days, water and resupply: see coursesOf. loading: the water or resupply points are still being loaded. onGpx: opens "Share as GPX", for when sending does not work
export function SendToGarmin({ trailName, points, days, water, resupply, loading, onGpx, onClose }) {
  const key = useGarminKey();
  const connection = useConnection();
  const [id] = useState(() => crypto.randomUUID());
  const [name, setName] = useState(trailName);
  const [perDay, setPerDay] = useState(false);
  const [state, setState] = useState({ step: 'ask' }); // 'ask' | 'sending' | 'done' | 'failed'
  const { step, at = 0, of = 1 } = state;
  const failed = step === 'failed';
  const drinkable = water.filter((p) => p.drinkable !== false).length;

  const send = async () => {
    const courses = coursesOf({ id, name, points, days, perDay, water, resupply });
    const sent = [];
    try {
      for (const course of courses) {
        setState({ step: 'sending', at: sent.length, of: courses.length });
        sent.push(await sendCourse(key, course));
      }
      setState({ step: 'done', sent, noStops: courses.some((c, i) => c.stops.length > 0 && !sent[i].stops) });
    } catch (e) {
      setState({ step: 'failed', at: sent.length, of: courses.length, kind: e.kind });
    }
  };
  // While it is sending the outcome would be lost, so the dialog stays
  const close = step === 'sending' ? undefined : onClose;

  return (
    <Dialog title="Send to my Garmin" onClose={close}>
      {step === 'done' ? (
        <div role="status">
          <p className="text-emerald-700 font-medium">{state.sent.length > 1 ? `${state.sent.length} courses are in Garmin.` : 'The course is in Garmin.'}</p>
          <ul className="mt-2 space-y-1 text-sm">
            {state.sent.map((c) => (
              <li key={c.id} className="break-words">
                <a className="text-emerald-700 underline" href={`https://connect.garmin.com/modern/course/${c.id}`} target="_blank" rel="noreferrer">{c.name}</a> · {c.km} km
              </li>
            ))}
          </ul>
          {state.sent.every((c) => c.watch)
            ? <p className="mt-2 text-sm text-slate-700">{state.sent[0].watch} gets {state.sent.length > 1 ? 'them' : 'it'} at its next sync.</p>
            : <p className="mt-2 text-sm text-amber-800">Garmin could not send {state.sent.length > 1 ? 'every course' : 'it'} to your watch. Open the course in Garmin Connect and choose “Send to Device”.</p>}
          {state.noStops && <p className="mt-2 text-sm text-amber-800">Garmin did not accept the water and resupply points, so {state.sent.length > 1 ? 'some courses have' : 'the course has'} only the trail.</p>}
          <div className="mt-4 flex justify-end"><button type="button" className={BTN_PRIMARY} onClick={onClose}>Close</button></div>
        </div>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); send(); }}>
          {/* After a part was sent, or may have been, sending again must mean the same courses */}
          <fieldset disabled={step === 'sending' || at > 0 || state.kind === 'unreachable'} className="min-w-0">
            <label className={LABEL} htmlFor="garminName">Course name</label>
            <input id="garminName" className={INPUT} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
            {days.length > 1 && (
              <div className="mt-3 space-y-1.5 text-sm">
                {[[false, 'One course for the whole trail'], [true, `One course for each day (${days.length})`]].map(([value, text]) => (
                  <label key={text} className="flex items-center gap-2"><input type="radio" name="garminDays" checked={perDay === value} onChange={() => setPerDay(value)} />{text}</label>
                ))}
              </div>
            )}
          </fieldset>
          <p className={HINT + ' mt-2'}>It becomes a private hiking course in your Garmin account, and your main watch gets it at its next sync.</p>
          <p className="mt-2 text-sm text-slate-700">
            {drinkable + resupply.length > 0 ? `With the points switched on in the legend: ${drinkable} water, ${resupply.length} resupply. “?” marks a place where water or food is not certain.` : 'Without water or resupply points: none are shown on the map.'}
            {loading && ' Some points are still loading.'}
          </p>
          {step === 'sending' && <p role="status" className="mt-3 text-sm text-slate-700">{of > 1 ? `Sending course ${at + 1} of ${of}…` : 'Sending…'} Please keep the app open.</p>}
          {failed && (
            <p role="alert" className="mt-3 text-sm text-red-700">
              {at > 0 && `${at} of ${of} courses are in Garmin. `}{errorText(state.kind, connection)}
            </p>
          )}
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button type="button" className={BTN_SECONDARY} disabled={step === 'sending'} onClick={onClose}>Cancel</button>
            {failed && <button type="button" className={BTN_SECONDARY} onClick={onGpx}>GPX file instead</button>}
            <button type="submit" className={BTN_PRIMARY} disabled={step === 'sending' || !name.trim() || !key}>{failed ? 'Try again' : 'Send'}</button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function CopyLink({ link, className }) {
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard.writeText(link).then(() => setCopied(true)).catch(() => {});
  return <button type="button" className={className} onClick={copy}>{copied ? 'Copied' : 'Copy the link'}</button>;
}

// text: the link the app was opened with, or that was entered in "Your data"
export function ConnectGarmin({ text, onClose }) {
  const connection = useConnection();
  const [state, setState] = useState({ busy: true });
  const connect = async () => {
    setState({ busy: true });
    const key = readKey(text);
    if (!key) { setState({ error: 'This link is incomplete. Open it or scan it again.' }); return; }
    try { await connectGarmin(key); setState({ done: true }); } catch (e) {
      setState({ error: e.kind === 'key' ? 'The service does not know this link.' : errorText(e.kind, connection), again: e.kind !== 'key' });
    }
  };
  useEffect(() => { connect(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Dialog title="Connect to my Garmin" onClose={onClose}>
      {state.busy && <p role="status" className="text-sm text-slate-700">Connecting this device…</p>}
      {state.done && <p role="status" className="text-sm text-emerald-700">This device is connected. Open a plan and choose Share, then “Send to my Garmin”. To connect another device, open “Your data” in the menu.</p>}
      {state.done && <p className="mt-2 text-sm text-slate-700">Only this browser is connected. If your plans are not here, you use Hike Planner in another browser: copy the link, open Hike Planner there, choose “Your data” in the menu, press “Enter a code” and paste it.</p>}
      {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      <div className="mt-4 flex justify-end gap-2">
        {state.done && <CopyLink link={garminLink(readKey(text))} className={BTN_SECONDARY} />}
        {state.again && <button type="button" className={BTN_SECONDARY} onClick={connect}>Try again</button>}
        <button type="button" className={BTN_PRIMARY} onClick={onClose}>Close</button>
      </div>
    </Dialog>
  );
}

// In "Your data", only on a connected device
export function GarminCard({ garminKey, button }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <p className="text-xs text-slate-500 mt-0.5">This device can send trails to your Garmin account.</p>
      {open && (
        <div className="mt-3 rounded-xl bg-slate-50 p-3">
          <p className="text-sm text-slate-700">Scan this with the camera of your other device. Do not share it: whoever has it can add courses to your Garmin account.</p>
          <div className="mt-2 flex justify-center"><QrCode text={garminLink(garminKey)} label="QR code for connecting to Garmin" /></div>
          <p className="mt-2 text-sm text-slate-700">Does the camera open another browser than the one with your plans? Copy the link there, open Hike Planner where your plans are, choose “Your data”, press “Enter a code” and paste it.</p>
          <div className="mt-2"><CopyLink link={garminLink(garminKey)} className={button} /></div>
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={button} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide the code' : 'Connect another device'}</button>
        <button type="button" className={button} onClick={disconnectGarmin}>Disconnect this device</button>
      </div>
    </div>
  );
}
