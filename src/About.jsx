// "About", opened from the menu at the top right: the version, what the app is for, and the latest changes
import { useEffect, useRef } from 'react';
import { VERSION_TEXT, changes, preview } from './version.js';

const BOX = 'rounded-2xl border border-slate-200 px-4 py-3';
const TITLE = 'font-semibold text-slate-900';
const LINK = 'font-medium text-emerald-700 underline';
const dateText = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export default function About({ onClose }) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });
  useEffect(() => {
    ref.current.focus();
    const onKey = (e) => { if (e.key === 'Escape') closeRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="fixed inset-0 z-[3000] bg-black/40 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="aboutTitle"
        className="bg-white w-full sm:max-w-lg max-h-[92%] flex flex-col rounded-t-2xl sm:rounded-2xl shadow-xl outline-none" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 sm:px-6 py-3 border-b">
          <h2 id="aboutTitle" className="text-lg font-semibold">About</h2>
          <button type="button" className="-my-2 -mr-2 flex h-11 w-11 shrink-0 items-center justify-center text-3xl leading-none text-slate-700" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 sm:px-6 py-4 space-y-4 text-sm text-slate-700">
          <div className="flex items-center gap-3 px-1">
            <img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" className="h-12 w-12 rounded-xl" />
            <div>
              <p className="text-base font-semibold text-slate-900">Hike Planner</p>
              <p>{VERSION_TEXT}</p>
              {preview && <p className="text-xs text-amber-800">Preview of change {preview}, not the live app</p>}
            </div>
          </div>
          <section className={BOX}>
            <h3 className={TITLE}>What it is for</h3>
            <p className="mt-1">Plan a hike on the map, or open a GPX file. The app works out the walking time, breaks, days, climbs and the water you need, and shows the weather and the water and resupply points along the route.</p>
            <p className="mt-2">On the trail it compares your position with the plan, also without internet if you made the plan available offline.</p>
          </section>
          <section className={BOX}>
            <h3 className={TITLE}>Who made it</h3>
            <p className="mt-1">Created by Ingo, <a className={LINK} href="https://github.com/ingoor" target="_blank" rel="noreferrer">github.com/ingoor</a></p>
            <p className="mt-2"><a className={LINK} href="https://github.com/ingoor/hike-planner/issues/new" target="_blank" rel="noreferrer">Report a problem or idea</a>
              <span className="block text-xs text-slate-500">Opens GitHub. You need a GitHub account, and everyone can read what you write there.</span></p>
          </section>
          {changes.length > 0 && (
            <details className={`${BOX} group`}>
              <summary className="flex cursor-pointer select-none list-none items-center gap-2 hover:text-emerald-700 [&::-webkit-details-marker]:hidden">
                <h3 className={`${TITLE} flex-1`}>What has changed <span className="font-normal text-slate-600">last {changes.length} changes</span></h3>
                <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0 -rotate-90 text-slate-500 transition-transform group-open:rotate-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
              </summary>
              <ol className="mt-2 divide-y divide-slate-200">
                {changes.map((c) => (
                  <li key={c.version} className="flex gap-3 py-2">
                    <span className="w-10 shrink-0 font-semibold tabular-nums text-slate-900">{c.version}</span>
                    <span className="min-w-0 flex-1 break-words">{c.title}<span className="block text-xs text-slate-500">{dateText(c.date)}</span></span>
                  </li>
                ))}
              </ol>
            </details>
          )}
        </div>
      </div>
    </div>
  );
}
