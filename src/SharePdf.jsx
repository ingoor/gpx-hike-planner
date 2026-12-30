// "Share as PDF" on the Compare screen: an optional comment, a preview of the pages, and sending or downloading the file.
// The file is made before the button is pressed: a phone opens its sharing menu only directly after a tap.
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { COMMENT_MAX, prepareReport } from './compareReport.js';
import { buildPdf } from './pdfFile.js';
import { downloadBlob } from './gpxExport.js';
import { safeFileName } from './planShare.js';
import { BTN_PRIMARY, BTN_SECONDARY, HINT, INPUT, LABEL } from './ui.jsx';

const canSend = (file) => { try { return Boolean(navigator.canShare?.({ files: [file] })); } catch { return false; } };
const TOUCH = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches);

async function toPage(canvas) {
  const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', 0.88); });
  if (!blob) throw new Error('The page could not be drawn');
  const page = { blob, jpeg: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
  canvas.width = 0; // phones have little memory for pictures
  return page;
}

// data: see prepareReport; it stays as it was when the dialog opened
function Maker({ data: given, layer, onClose }) {
  const [data] = useState(given);
  const [title, setTitle] = useState(() => Object.values(data.names).join(', '));
  const [comment, setComment] = useState('');
  const [turn, setTurn] = useState(0); // counts "Try again"
  const [report, setReport] = useState(null); // { first, rest: pages, missing, total }
  const [out, setOut] = useState(null); // { file, urls, title, comment }
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      const r = await prepareReport(data, layer, controller.signal);
      const rest = [];
      for (const canvas of r.rest()) rest.push(await toPage(canvas));
      if (!controller.signal.aborted) { setReport({ ...r, rest }); setFailed(false); }
    })().catch((e) => { if (!controller.signal.aborted) { console.error(e); setFailed(true); } });
    return () => controller.abort();
  }, [data, layer, turn]);

  useEffect(() => {
    if (!report) return undefined;
    let stopped = false;
    const timer = setTimeout(async () => {
      try {
        const heading = title.trim() || 'Route comparison';
        const pages = [await toPage(report.first({ title: heading, comment })), ...report.rest];
        if (stopped) return;
        const file = new File([buildPdf(pages, { title: heading, made: data.made })], `${safeFileName(heading).slice(0, 80)} - comparison.pdf`, { type: 'application/pdf' });
        setOut({ file, urls: pages.map((p) => URL.createObjectURL(p.blob)), title, comment });
        setFailed(false);
      } catch (e) { if (!stopped) { console.error(e); setFailed(true); } }
    }, 400);
    return () => { stopped = true; clearTimeout(timer); };
  }, [report, title, comment, data]);
  useEffect(() => () => out?.urls.forEach((url) => URL.revokeObjectURL(url)), [out]);

  const ready = out && out.title === title && out.comment === comment;
  const download = () => downloadBlob(out.file, out.file.name);
  const send = () => navigator.share({ files: [out.file], title: out.file.name }).catch((e) => { if (e.name !== 'AbortError') download(); });
  const sends = Boolean(out && canSend(out.file));
  const shareFirst = sends && TOUCH;
  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 sm:px-6">
        <label className={LABEL} htmlFor="pdfTitle">Title</label>
        <input id="pdfTitle" className={INPUT} value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
        <label className={`${LABEL} mt-3`} htmlFor="pdfComment">Your comment (optional)</label>
        <textarea id="pdfComment" data-help="pdf-comment" dir="auto" className={INPUT} rows={2} maxLength={COMMENT_MAX} value={comment} onChange={(e) => setComment(e.target.value)}
          placeholder="For example: I prefer Route 2, because it has more shade" />
        <p className={HINT}>It stands at the top of the first page.{layer.note && ` ${layer.note}`}</p>
        {failed && <p role="alert" className="mt-3 text-sm text-red-700">The PDF could not be made. <button type="button" className="underline" onClick={() => { setFailed(false); setReport(null); setTurn(turn + 1); }}>Try again</button></p>}
        {report?.missing > 0 && (
          <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {report.missing === report.total ? 'The map pictures could not be loaded, so the maps show only the routes.' : 'Part of the map pictures could not be loaded.'}{' '}
            <button type="button" className="underline" onClick={() => { setReport(null); setTurn(turn + 1); }}>Try again</button>
          </p>
        )}
        <h3 className="mt-4 text-sm font-medium text-slate-700">Preview{out && `: ${out.urls.length} pages, ${(out.file.size / 1e6).toFixed(1)} MB`}</h3>
        {!out && !failed && <p role="status" className="mt-2 flex items-center gap-3 text-sm text-slate-600"><span className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-emerald-600 border-r-transparent" />Drawing the maps and pages…</p>}
        {out && (
          <div className={`mt-2 grid gap-3 sm:grid-cols-2 ${ready ? '' : 'opacity-60'}`}>
            {out.urls.map((url, i) => <img key={url} src={url} alt={`Page ${i + 1}`} className="w-full rounded border border-slate-300 bg-white" style={{ aspectRatio: '1654 / 2339' }} />)}
          </div>
        )}
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-4 py-3 sm:px-6">
        <button type="button" className={BTN_SECONDARY} onClick={onClose}>Cancel</button>
        {sends && !shareFirst && <button type="button" className={BTN_SECONDARY} disabled={!ready} onClick={send}>Share</button>}
        <button type="button" className={shareFirst ? BTN_SECONDARY : BTN_PRIMARY} disabled={!ready} onClick={download}>Download</button>
        {shareFirst && <button type="button" className={BTN_PRIMARY} disabled={!ready} onClick={send}>Share</button>}
      </div>
    </>
  );
}

// loading: weather, water or shops are still on their way
export default function SharePdf({ data, layer, loading, onClose }) {
  const [now, setNow] = useState(!loading); // once true it stays: what loads later does not change the pages
  if (!now && !loading) setNow(true);
  const dialog = (
    <div className="fixed inset-0 z-[3000] flex items-end justify-center bg-black/40 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="pdfDialogTitle" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
        className="flex max-h-[92%] w-full flex-col rounded-t-2xl bg-white shadow-xl sm:max-w-3xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <h2 id="pdfDialogTitle" className="px-4 pb-3 pt-4 text-lg font-semibold sm:px-6 sm:pt-6">Share the comparison as PDF</h2>
        {now ? <Maker data={data} layer={layer} onClose={onClose} /> : (
          <div className="px-4 pb-4 sm:px-6">
            <p role="status" className="flex items-center gap-3 text-sm text-slate-600"><span className="inline-block h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-emerald-600 border-r-transparent" />Weather, water or shops are still loading. The PDF is made when they are there.</p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className={BTN_SECONDARY} onClick={onClose}>Cancel</button>
              <button type="button" className={BTN_SECONDARY} onClick={() => setNow(true)}>Do not wait</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
  // Above the top bar, which lies over the Compare screen, and turned with the app in landscape view
  return createPortal(dialog, document.querySelector('.one-screen') ?? document.body);
}
