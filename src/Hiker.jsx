// A walking hiker: the sign that the planner is working (see .hiker in index.css)
export function Hiker({ className = 'h-14 w-14' }) {
  return (
    <svg viewBox="0 0 48 48" className={`hiker shrink-0 text-emerald-700 ${className}`} fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path className="hiker-ground" d="M2 45.5h48" strokeWidth="2" strokeDasharray="6 4" />
      <g className="hiker-body">
        <path className="hiker-leg hiker-far" d="M23 28v8l-1 8" opacity=".55" />
        <path className="hiker-leg" d="M23 28v8l-1 8" />
        <path d="M26 15l-3 13" strokeWidth="5" />
        <rect x="14" y="14" width="7.5" height="12" rx="3" fill="currentColor" stroke="none" transform="rotate(12 18 20)" />
        <circle cx="28" cy="8" r="4.2" fill="currentColor" stroke="none" />
        <path d="M22.5 5.6h11" strokeWidth="2.5" />
        <g className="hiker-arm"><path d="M25.5 17l3.5 7 5-2" /><path d="M34 17v26" strokeWidth="2" /></g>
      </g>
    </svg>
  );
}
