import { useEffect, useState } from 'react';

// Black on white in dark mode too, or cameras cannot read it
export default function QrCode({ text, label }) {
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
    <svg viewBox={`0 0 ${path.size} ${path.size}`} className="h-56 w-56 rounded-lg border border-slate-200" role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width="100%" height="100%" fill="#fff" /><path d={path.d} fill="#000" />
    </svg>
  );
}
