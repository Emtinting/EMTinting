// Customer invoice PDF, built in the browser (jsPDF, vendored) and handed to the phone's share sheet.
// The PDF is generated synchronously at tap time so iOS keeps the tap "gesture" needed to open the share sheet.
import { settings, money, invoiceNo, fullName, phoneFmt, dateLabel } from './core.js';

let loading = null, ready = null;
// load jsPDF + the logo once; call early (when an invoice opens) so the tap can build the PDF instantly
export function preloadPdf() {
  if (ready) return Promise.resolve(ready);
  if (!loading) loading = Promise.all([
    new Promise((res, rej) => {
      if (window.jspdf) return res(window.jspdf);
      const s = document.createElement('script'); s.src = new URL('../vendor/jspdf-2.5.1.umd.min.js', import.meta.url).href;
      s.onload = () => window.jspdf ? res(window.jspdf) : rej(new Error('PDF tool failed to load.'));
      s.onerror = () => rej(new Error('Could not load the PDF tool. Check your connection and try again.'));
      document.head.appendChild(s);
    }),
    new Promise(res => {
      const img = new Image();
      img.onload = () => { try { // small JPEG on the header's black keeps the PDF light enough to text
        const w = 360, h = Math.round(w * img.naturalHeight / img.naturalWidth), c = document.createElement('canvas'); c.width = w; c.height = h;
        const x = c.getContext('2d'); x.fillStyle = '#0b0b0d'; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0, w, h);
        res({ url: c.toDataURL('image/jpeg', 0.9), w, h }); } catch (e) { res(null); } };
      img.onerror = () => res(null);
      img.src = new URL('../../media/em-logo-white.webp', import.meta.url).href;
    })
  ]).then(([lib, logo]) => (ready = { lib, logo })).catch(e => { loading = null; throw e; });
  return loading;
}
export const pdfReady = () => !!ready;

// standard PDF fonts only cover Latin-1: swap the common typographic characters, drop the rest
const clean = v => String(v ?? '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—−]/g, '-').replace(/×/g, 'x').replace(/·|•/g, '-').replace(/…/g, '...')
  .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '');

/** d = { b, c, lines:[{description,quantity,unit_price}], sub, discount, taxRate, tax, total, paid, balance, payUrl, forText } */
export function buildInvoicePdf(d) {
  if (!ready) throw new Error('PDF tool is still loading. Try again in a second.');
  const { jsPDF } = ready.lib, st = settings(), doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const W = 612, M = 44, R = W - M, RED = [200, 16, 46], INK = [17, 17, 19], MUTED = [110, 110, 118], LINE = [228, 228, 232];
  const no = invoiceNo(d.b), date = dateLabel(d.b.appointment_date, { month: 'long', day: 'numeric', year: 'numeric' });
  const m = n => money(n, true);
  const txt = (s, x, y, o = {}) => doc.text(clean(s), x, y, o);
  const font = (size, style = 'normal', color = INK) => { doc.setFont('helvetica', style); doc.setFontSize(size); doc.setTextColor(...color); };

  // header band
  doc.setFillColor(11, 11, 13); doc.rect(0, 0, W, 104, 'F'); doc.setFillColor(...RED); doc.rect(0, 104, W, 4, 'F');
  if (ready.logo) { const h = 52, w = h * ready.logo.w / ready.logo.h; doc.addImage(ready.logo.url, 'JPEG', M, 26, w, h); }
  else { font(24, 'bold', [255, 255, 255]); txt(st.business_name, M, 62); }
  font(26, 'bold', [255, 255, 255]); txt('INVOICE', R, 50, { align: 'right' });
  font(10, 'normal', [190, 190, 198]); txt(`${no}  |  ${date}`, R, 70, { align: 'right' });
  txt([st.business_phone, st.business_email].filter(Boolean).join('  |  '), R, 86, { align: 'right' });

  // bill to / for / amount due
  let y = 144;
  font(8, 'bold', MUTED); txt('BILL TO', M, y); if (d.forText) txt('FOR', 250, y); txt(d.balance > 0 ? 'AMOUNT DUE' : 'STATUS', R, y, { align: 'right' });
  font(12, 'bold'); txt(fullName(d.c) || 'Customer', M, y + 17);
  font(10, 'normal', MUTED); let by = y + 32;
  for (const l of [d.c?.company, phoneFmt(d.c?.phone), d.c?.email].filter(Boolean)) { txt(l, M, by); by += 14; }
  if (d.forText) { font(10, 'normal'); doc.text(doc.splitTextToSize(clean(d.forText), 170), 250, y + 17); }
  if (d.balance > 0) { font(24, 'bold', RED); txt(m(d.balance), R, y + 22, { align: 'right' }); }
  else { font(18, 'bold', [22, 140, 78]); txt('PAID IN FULL', R, y + 20, { align: 'right' }); }
  y = Math.max(by, y + 60) + 18;

  // line items
  const cQ = 392, cP = 470;
  const head = () => { doc.setFillColor(244, 244, 246); doc.rect(M, y - 13, R - M, 22, 'F'); font(8, 'bold', MUTED);
    txt('DESCRIPTION', M + 8, y + 1); txt('QTY', cQ, y + 1, { align: 'right' }); txt('PRICE', cP, y + 1, { align: 'right' }); txt('AMOUNT', R - 8, y + 1, { align: 'right' }); y += 26; };
  const footer = () => { font(8, 'normal', MUTED); txt(`${st.business_name}  |  ${st.business_phone}  |  ${no}`, M, 770); txt(`Page ${doc.getNumberOfPages()}`, R, 770, { align: 'right' }); };
  head();
  for (const l of d.lines) {
    font(10, 'normal'); const desc = doc.splitTextToSize(clean(l.description), cQ - M - 50), h = desc.length * 13 + 9;
    if (y + h > 730) { footer(); doc.addPage(); y = 60; head(); font(10, 'normal'); }
    doc.text(desc, M + 8, y); txt(String(Number(l.quantity)), cQ, y, { align: 'right' }); txt(m(l.unit_price), cP, y, { align: 'right' });
    font(10, 'bold'); txt(m(Number(l.quantity) * Number(l.unit_price)), R - 8, y, { align: 'right' });
    y += h; doc.setDrawColor(...LINE); doc.setLineWidth(0.6); doc.line(M, y - 13, R, y - 13);
  }

  // totals
  const rows = [['Subtotal', m(d.sub)], d.discount ? ['Discount', '-' + m(d.discount)] : null, d.tax ? [`Tax (${d.taxRate}%)`, m(d.tax)] : null, ['Total', m(d.total), 1],
    d.paid ? ['Paid', '-' + m(d.paid)] : null, ['Balance due', m(d.balance), 2]].filter(Boolean);
  if (y + rows.length * 20 + 110 > 750) { footer(); doc.addPage(); y = 60; }
  y += 6; const tx = 360;
  for (const [k, v, em] of rows) {
    if (em) { y += 6; doc.setDrawColor(...INK); doc.setLineWidth(em === 2 ? 1.2 : 0.6); doc.line(tx, y - 13, R, y - 13); }
    font(em ? 12 : 10, em ? 'bold' : 'normal', em === 2 && d.balance > 0 ? RED : INK); txt(k, tx, y + 2); txt(v, R - 8, y + 2, { align: 'right' }); y += em ? 24 : 18;
  }

  // pay online
  y += 14;
  if (d.payUrl && d.balance > 0) {
    doc.setFillColor(...RED); doc.roundedRect(M, y, 190, 34, 6, 6, 'F'); font(12, 'bold', [255, 255, 255]); txt(`Pay ${m(Math.min(d.payAmount || d.balance, d.balance))} online`, M + 95, y + 22, { align: 'center' });
    doc.link(M, y, 190, 34, { url: d.payUrl });
    font(8, 'normal', MUTED); doc.text(doc.splitTextToSize(clean('Secure card / Apple Pay checkout by Stripe: ' + d.payUrl), R - M - 210), M + 206, y + 14);
    y += 52;
  }
  if (d.note) { font(9, 'normal', MUTED); const n = doc.splitTextToSize(clean(d.note), R - M); doc.text(n, M, y); y += n.length * 12 + 10; }
  font(11, 'bold'); txt(`Thank you for choosing ${st.business_name}!`, M, Math.max(y + 6, 700));
  font(9, 'normal', MUTED); txt(`Questions about this invoice? Call or text ${st.business_phone}.`, M, Math.max(y + 22, 716));
  footer();
  return doc.output('blob');
}

// iPhone / iPad / Mac Safari: open the share sheet with the PDF attached (Messages, Mail, AirDrop, Save to Files, Print).
// Anywhere sharing files isn't supported (most desktop browsers): download the PDF instead.
export async function sharePdf(blob, name) {
  const file = new File([blob], name, { type: 'application/pdf' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return 'shared'; }
    catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000); return 'downloaded';
}
export const pdfName = (b, c) => clean(`${settings().business_name || 'Invoice'} Invoice ${invoiceNo(b)}${c?.last_name ? ' - ' + c.last_name : ''}.pdf`).replace(/[\/\\:*?"<>|]/g, '');
