// Comparing plans ticked in Start (planItems.js): the tick box of a plan, the hint above the lists, and the card on the
// Compare page that shows the settings of each plan
import { CARD } from './ui.jsx';
import { RouteBadge } from './compareParts.jsx';
import { MAX_TICKED, settingRows } from './planItems.js';

export const CompareIcon = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 5.5h11M10 2.5l3 3-3 3M14 10.5H3M6 7.5l-3 3 3 3" /></svg>
);

// count: how many plans are ticked
export function PlanTick({ name, on, count, onToggle }) {
  const full = !on && count >= MAX_TICKED;
  return (
    <label data-help="plan-tick" className={`self-stretch shrink-0 flex items-center pl-4 pr-2 ${full ? 'cursor-not-allowed' : 'cursor-pointer hover:bg-emerald-50'}`} title={full ? `Up to ${MAX_TICKED} plans can be compared` : 'Tick to compare'}>
      <input type="checkbox" className="w-5 h-5 accent-emerald-600" checked={on} disabled={full} onChange={onToggle} aria-label={`Compare ${name}`} />
    </label>
  );
}

export function TickHint({ count, onClear }) {
  const button = <span className="inline-flex items-center gap-1 align-bottom font-medium text-slate-900 whitespace-nowrap"><CompareIcon className="w-4 h-4" />Compare{count > 1 && ` (${count})`}</span>;
  return (
    <p className="mt-6 -mb-3 text-sm text-slate-600" aria-live="polite">
      {count === 0 && <>To compare plans, tick 2 or {MAX_TICKED} of them and press {button} at the top.</>}
      {count === 1 && 'Tick one or two more plans to compare.'}
      {count > 1 && <>Press {button} at the top{count < MAX_TICKED && ', or tick one more plan'}.</>}
      {count > 0 && <button type="button" className="ml-2 text-emerald-700 underline" onClick={onClear}>Clear ticks</button>}
    </p>
  );
}

const joined = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);

// sides: [{ side, name, item }]
export function PlanSettings({ sides }) {
  const rows = settingRows(sides.map((x) => x.item));
  const differ = [...new Set(rows.filter((r) => r.differ).map((r) => r.name))];
  return (
    <div className={CARD}>
      <h3 className="font-semibold text-slate-900">Settings of each plan</h3>
      {differ.length > 0
        ? <p className="mt-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm px-3 py-2">These plans differ in {joined(differ)}. Part of the differences below comes from that, not from the trails.</p>
        : <p className="mt-1 text-sm text-slate-600">All settings are the same, so every difference below comes from the trails.</p>}
      <table className={`mt-3 w-full table-fixed ${sides.length > 2 ? 'text-xs sm:text-sm' : 'text-sm'}`}>
        <colgroup><col className="w-[28%]" />{sides.map(({ side }) => <col key={side} />)}</colgroup>
        <thead>
          <tr className="text-left">
            <th aria-label="Setting" />
            {sides.map(({ side, name }) => <th key={side} className="px-1 sm:px-2 py-1 font-semibold align-bottom"><span className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-1.5"><RouteBadge side={side} /><span className="min-w-0 break-words">{name}</span></span></th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-t border-slate-200 align-top">
              <th scope="row" className="py-1.5 pr-1 text-left font-normal text-slate-600">{r.label}{r.differ && <span className="block text-xs font-medium text-amber-800">Different</span>}</th>
              {r.values.map((v, i) => <td key={sides[i].side} className={`px-1 sm:px-2 py-1.5 break-words ${r.differ ? 'bg-amber-50 font-medium text-amber-900' : 'text-slate-700'}`}>{v}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
