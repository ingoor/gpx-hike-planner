// Layout building blocks shared by the screens (#28)
import React, { useState } from 'react';
import { useSectionOpen, setSectionOpen } from './viewState.js';

export const INPUT = 'border border-slate-300 rounded-lg w-full py-2 px-3 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:bg-slate-100';
export const LABEL = 'block text-sm font-medium text-slate-700 mb-1';
export const HINT = 'text-xs text-slate-500 mt-1';
export const BTN_PRIMARY = 'px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-semibold hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed';
export const BTN_SECONDARY = 'px-5 py-2.5 rounded-xl border border-slate-300 bg-white font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed';

// A titled part of a tab that collapses with the arrow next to its title (#85). The state is kept in this
// browser under `id`. `force` shows the content without the title (the maximised map).
export function Section({ title, id = title, className = '', titleClass = 'font-semibold text-slate-900', gap = 'mb-3', actions = null, force = false, children }) {
  const open = useSectionOpen(id);
  return (
    <div className={`${className} ${open || force ? '' : 'self-start'}`}>
      {!force && (
        <div className={`flex flex-wrap items-baseline justify-between gap-2 ${open ? gap : ''}`}>
          <h3 className={titleClass}>
            <button type="button" className="inline-flex items-center gap-1.5 text-left hover:text-emerald-700" data-help={id} aria-expanded={open}
              title={open ? 'Collapse this section' : 'Open this section'} onClick={() => setSectionOpen(id, !open)}>
              {title}
              <svg viewBox="0 0 16 16" className={`w-4 h-4 shrink-0 text-slate-500 transition-transform ${open ? '' : '-rotate-90'}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
            </button>
          </h3>
          {open && actions}
        </div>
      )}
      {open || force ? children : null}
    </div>
  );
}

export const CARD = 'bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5';

export function Card({ title, className = '', children }) {
  return (
    <Section title={title} className={`${CARD} plan-card mb-4 md:mb-0 ${className}`}>
      {children}
    </Section>
  );
}

// Explanations, folded away: they are read once, and would push the results down
export function Note({ children, className = '' }) {
  return (
    <details className={`mt-2 text-xs text-slate-600 ${className}`}>
      <summary className="cursor-pointer select-none font-medium text-slate-500 hover:text-emerald-700">About these numbers</summary>
      <p className="mt-1">{children}</p>
    </details>
  );
}

// Settings in a panel: always folded at first, whatever was open before. now: what is set, shown beside the title
export function SettingsFold({ title, now, children }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
      <h3>
        <button type="button" className="flex w-full items-center gap-2 text-left hover:text-emerald-700" data-help={title} aria-expanded={open} title={open ? 'Fold these settings' : 'Change these settings'} onClick={() => setOpen(!open)}>
          <span className="min-w-0 flex-1 font-semibold">{title} {now && <span className="font-normal text-slate-600">{now}</span>}</span>
          <svg viewBox="0 0 16 16" className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${open ? '' : '-rotate-90'}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
        </button>
      </h3>
      {open && <div className="mt-3">{children}</div>}
    </div>
  );
}

export function Stat({ label, value, note }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="font-semibold text-slate-900 break-words">{value}</dd>
      {note && <dd className="text-xs text-slate-500">{note}</dd>}
    </div>
  );
}

export const DIFFICULTY_STYLE = { Hard: 'bg-red-100 text-red-800', Moderate: 'bg-amber-100 text-amber-800', Easy: 'bg-emerald-100 text-emerald-800' };
export function DifficultyBadge({ level }) {
  if (!level) return '–';
  return <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${DIFFICULTY_STYLE[level] ?? 'bg-slate-100'}`}>{level}</span>;
}
