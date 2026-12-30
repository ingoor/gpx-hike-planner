// A PDF file made of pages that are pictures. Drawn by the browser, so names in every script (Hebrew, Arabic, …) come out
// right without fonts in the app. No React, so it can be tested on its own.

const A4 = [595.28, 841.89]; // points
const hexText = (text) => `<FEFF${Array.from(String(text), (ch) => (ch.length > 1 ? [ch.charCodeAt(0), ch.charCodeAt(1)] : [ch.charCodeAt(0)])
  .map((c) => c.toString(16).padStart(4, '0')).join('')).join('').toUpperCase()}>`;
const pad = (n) => String(n).padStart(2, '0');

// pages: [{ jpeg: Uint8Array, width, height (px) }], shown as A4 upright. Returns the bytes of the file
export function buildPdf(pages, { title = '', made = new Date() } = {}) {
  const encoder = new TextEncoder();
  const chunks = [];
  const offsets = [];
  let length = 0;
  const put = (x) => { const bytes = typeof x === 'string' ? encoder.encode(x) : x; chunks.push(bytes); length += bytes.length; };
  const object = (n, ...parts) => { offsets[n] = length; put(`${n} 0 obj\n`); parts.forEach(put); put('\nendobj\n'); };
  const stream = (dict, data) => [`<< ${dict} /Length ${data.length} >>\nstream\n`, data, '\nendstream'];

  put('%PDF-1.4\n');
  put(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // tells other programs that this is not a text file
  const first = 4; // three objects for each page follow
  object(1, '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /DisplayDocTitle true >> >>');
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${first + i * 3} 0 R`).join(' ')}] >>`);
  const date = `${made.getUTCFullYear()}${pad(made.getUTCMonth() + 1)}${pad(made.getUTCDate())}${pad(made.getUTCHours())}${pad(made.getUTCMinutes())}${pad(made.getUTCSeconds())}Z`;
  object(3, `<< /Title ${hexText(title)} /Creator (Hike Planner) /CreationDate (D:${date}) >>`);
  pages.forEach(({ jpeg, width, height }, i) => {
    const n = first + i * 3;
    object(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4[0]} ${A4[1]}] /Resources << /XObject << /P ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    object(n + 1, ...stream('', encoder.encode(`q ${A4[0]} 0 0 ${A4[1]} 0 0 cm /P Do Q`)));
    object(n + 2, ...stream(`/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, jpeg));
  });
  const xref = length;
  put(`xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  put(`trailer\n<< /Size ${offsets.length} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let at = 0;
  chunks.forEach((c) => { out.set(c, at); at += c.length; });
  return out;
}
