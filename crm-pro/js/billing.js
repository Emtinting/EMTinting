// Quotes (multi-option builder, send, follow-up) and invoices (line items, tax, payments, Stripe link, email, print).
import { db, SUPABASE_URL, SUPABASE_KEY, store, byId, esc, icon, money, ago, fullName, customerOf, vehicleOf, sheet, toast, busy, insert, update, remove, rpc, invoke, refetch,
  dateLabel, timeLabel, bookingTotals, servicesFor, paymentsFor, invoiceNo, quoteNo, QUOTE_STATUS, badge, settings, formData, nul, logActivity, ymd, addDays,
  onChange, confirmBox, apptStatus, phoneFmt } from './core.js';
import { customerPicker, vehicleFields, serviceNames, FILMS } from './forms.js';
import { newAppointmentSheet, openAppointment } from './appointment.js';
import { isArch, archDetails, archQuoteSheet, scheduleArchJob, printProposal } from './arch.js';
import { preloadPdf, buildInvoicePdf, sharePdf, pdfName } from './pdf.js';
import { proposalSheet, proposalPreview, proposalFor } from './proposal.js';
import { refFromUrl } from './growth.js';

const r2 = n => Math.round(n * 100) / 100;
const qBadge = q => { const [l, t] = QUOTE_STATUS[q.status] || [q.status, 'muted']; return badge(l, t); };
const COVERAGE = { 'Full Vehicle': /full|all/i, 'Front 2 Doors': /front two|front 2|fronts/i, 'Windshield Only': /windshield/i, 'Tint Removal': /removal/i };
function suggestPrice(service, film, type) {
  const cov = Object.keys(COVERAGE).find(k => COVERAGE[k].test(service || '')); if (!cov || !type) return null;
  const row = store.tint_pricing.find(p => p.active !== false && p.vehicle_type === type && p.coverage === cov && (cov === 'Tint Removal' || p.film_package === film));
  return row ? Number(row.price) : null;
}

// ================================================================= QUOTES
export const quotesView = {
  render(el) {
    const ui = { f: 'open' };
    const draw = () => {
      const groups = { open: q => ['draft', 'pending_review', 'sent'].includes(q.status), accepted: q => q.status === 'accepted', declined: q => q.status === 'declined', all: () => true };
      const list = store.quotes.filter(groups[ui.f]).sort((a, b) => String(b.created_at).localeCompare(a.created_at));
      const sent = store.quotes.filter(q => q.sent_at), won = store.quotes.filter(q => q.status === 'accepted');
      el.innerHTML = `<div class="page">
        <div class="stat-row">
          <div><small>Open pipeline</small><b>${money(store.quotes.filter(groups.open).reduce((s, q) => s + Number(q.amount || 0), 0))}</b></div>
          <div><small>Win rate</small><b>${sent.length ? Math.round(won.length / sent.length * 100) : 0}%</b></div>
          <div><small>Accepted value</small><b>${money(won.reduce((s, q) => s + Number(q.accepted_amount || q.amount || 0), 0))}</b></div>
          <div><small>Need follow-up</small><b>${store.quotes.filter(q => q.status === 'sent' && !q.accepted_at && q.sent_at && Date.now() - new Date(q.last_follow_up_at || q.sent_at) > 3 * 86400000).length}</b></div>
        </div>
        <div class="list-tools"><div class="seg">${[['open', 'Open'], ['accepted', 'Accepted'], ['declined', 'Declined'], ['all', 'All']].map(([k, l]) => `<button data-f="${k}" class="${ui.f === k ? 'on' : ''}">${l}</button>`).join('')}</div>
          <span class="row-actions"><button class="btn ghost sm" data-arch>${icon('plus')}Architectural</button><button class="btn ghost sm" data-quick>${icon('plus')}Quick quote</button><button class="btn primary sm" data-new>${icon('plus')}New proposal</button></span></div>
        <div class="table-card"><table class="tbl"><thead><tr><th>Quote</th><th class="hide-sm">Vehicle</th><th>Status</th><th class="num">Amount</th></tr></thead><tbody>
        ${list.map(q => `<tr data-id="${q.id}" tabindex="0"><td><div class="who"><span><b>${esc(fullName(customerOf(q)))}</b><small>${isArch(q) ? '<span class="tag tag-q">Architectural</span> ' : ''}${quoteNo(q)} · ${esc(q.service)} · ${ago(q.created_at)}</small></span></div></td>
          <td class="hide-sm">${esc(vehicleOf(q)) || '<span class="muted">—</span>'}</td><td>${qBadge(q)}${q.view_count ? ` <small class="muted">${q.view_count} view${q.view_count > 1 ? 's' : ''}</small>` : ''}</td><td class="num">${money(q.accepted_amount || q.amount)}</td></tr>`).join('')
          || '<tr><td colspan="4"><div class="empty sm">No quotes here.</div></td></tr>'}</tbody></table></div></div>`;
      el.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { ui.f = b.dataset.f; draw(); });
      el.querySelector('[data-new]').onclick = () => newQuoteSheet();
      el.querySelector('[data-quick]').onclick = () => quickQuoteSheet();
      el.querySelector('[data-arch]').onclick = () => archQuoteSheet();
      el.querySelectorAll('tr[data-id]').forEach(r => r.onclick = () => openQuote(r.dataset.id));
    };
    draw(); return onChange(draw);
  }
};

export function openQuote(id) {
  const q = byId('quotes', id); if (!q) return toast('Quote not found', 'err');
  const c = customerOf(q), opts = store.quote_options.filter(o => o.quote_id === q.id).sort((a, b) => a.sort_order - b.sort_order);
  const booking = q.booking_id && byId('bookings', q.booking_id);
  const hasProp = !!proposalFor(q.id);
  const events = [[q.created_at, 'Created'], [q.sent_at, 'Sent to ' + (c?.email || 'customer')], [q.viewed_at, `Viewed by customer${q.view_count > 1 ? ` (${q.view_count} times)` : ''}`],
    [q.last_follow_up_at, `Follow-up sent${q.follow_up_count > 1 ? ` (${q.follow_up_count} total)` : ''}`], [q.accepted_at, `Accepted${q.accepted_film_package ? ': ' + q.accepted_film_package : ''}${q.accepted_amount ? ' · ' + money(q.accepted_amount) : ''}`],
    [q.declined_at, 'Declined'], [q.booked_at, 'Booked']].filter(e => e[0]).sort((a, b) => String(b[0]).localeCompare(a[0]));
  const s = sheet({ title: `${quoteNo(q)} · ${fullName(c)}`, sub: `${qBadge(q)} <span class="muted">${esc(vehicleOf(q))}</span>`, body: `
    ${q.send_error ? `<p class="warn">Last send failed: ${esc(q.send_error)}</p>` : ''}
    <div class="opt-list">${(opts.length ? opts : [{ title: 'Quote', service: q.service, film_package: q.film_package, shade: q.preferred_shade, amount: q.amount }]).map(o => `
      <div class="opt${o.recommended ? ' rec' : ''}${q.accepted_film_package && q.accepted_film_package === o.film_package ? ' won' : ''}"><div><b>${esc(o.title || 'Option')}${o.recommended ? ' <span class="badge t-red">Recommended</span>' : ''}</b>
      <small>${esc([o.film_package, o.service, o.shade && o.shade + ' shade'].filter(Boolean).join(' · '))}</small></div><strong>${money(o.amount)}</strong></div>`).join('')}</div>
    ${isArch(q) ? archDetails(q) : ''}
    ${q.notes ? `<p class="pre note-box">${esc(q.notes)}</p>` : ''}
    <div class="action-grid">
      ${hasProp ? `<button class="act primary" data-a="prop">${icon('quote')}<span>${q.sent_at ? 'View / resend proposal' : 'Preview & send proposal'}</span></button>` : ['draft', 'pending_review', 'sent'].includes(q.status) ? `<button class="act primary" data-a="send">${icon('send')}<span>${q.sent_at ? 'Resend quote' : 'Send to customer'}</span></button>` : ''}
      ${!hasProp && !isArch(q) && q.status !== 'declined' ? `<button class="act" data-a="mkprop">${icon('quote')}<span>Turn into proposal</span></button>` : ''}
      ${q.status === 'sent' ? `<button class="act" data-a="follow">${icon('zap')}<span>Send follow-up</span></button>` : ''}
      ${booking ? `<button class="act" data-a="appt">${icon('calendar')}<span>Open appointment</span></button>` : q.status !== 'declined' && isArch(q) ? `<button class="act" data-a="archjob">${icon('dollar')}<span>Schedule job & deposit</span></button>` : q.status !== 'declined' ? `<button class="act" data-a="book">${icon('calendar')}<span>Book appointment</span></button>` : ''}
      ${q.status !== 'declined' && q.status !== 'accepted' ? `<button class="act" data-a="decline">${icon('x')}<span>Mark declined</span></button>` : ''}
      ${['draft', 'pending_review', 'sent'].includes(q.status) ? `<button class="act" data-a="edit">${icon('edit')}<span>${isArch(q) ? 'Edit takeoff' : hasProp ? 'Edit proposal' : 'Edit prices'}</span></button>` : ''}
      ${isArch(q) ? `<button class="act" data-a="proposal">${icon('printer')}<span>Proposal PDF</span></button>` : ''}
      ${c?.phone ? `<a class="act" href="sms:+1${String(c.phone).replace(/\D/g, '').slice(-10)}">${icon('message')}<span>Text customer</span></a>` : ''}
    </div>
    <h3 class="sec-title">Timeline</h3><ol class="timeline">${events.map(([at, t]) => `<li><time>${ago(at)}</time><span>${esc(t)}</span></li>`).join('')}</ol>` });
  const on = (a, fn) => { const b = s.$(`[data-a=${a}]`); if (b) b.onclick = () => fn(b); };
  on('send', () => { s.close(); sendQuoteSheet(q); });
  on('follow', b => busy(b, async () => { await invoke('send-quote-follow-up', { quote_id: q.id }); await refetch('quotes', q.id); s.close(); }, 'Follow-up sent'));
  on('book', () => { s.close(); newAppointmentSheet({ quote: q }); });
  on('appt', () => { s.close(); openAppointment(booking.id); });
  on('decline', async b => { if (!await confirmBox('Mark this quote as declined?', { ok: 'Mark declined', danger: true })) return; busy(b, async () => { await rpc('owner_decline_quote', { p_quote_id: q.id }); await refetch('quotes', q.id); s.close(); }, 'Quote declined'); });
  on('edit', () => { s.close(); if (isArch(q)) setTimeout(() => archQuoteSheet({ quoteId: q.id }), 270); else if (hasProp) setTimeout(() => proposalSheet({ quoteId: q.id }), 270); else editQuotePrices(q, opts); });
  on('prop', () => { s.close(); setTimeout(() => proposalPreview(q.id), 270); });
  on('mkprop', () => { s.close(); setTimeout(() => proposalSheet({ quoteId: q.id }), 270); });
  on('archjob', () => { s.close(); setTimeout(() => scheduleArchJob(q), 270); });
  on('proposal', () => printProposal(q));
}

function editQuotePrices(q, opts) {
  const s = sheet({ title: 'Edit quote prices', body: `<form id="ep" class="stack">${opts.map(o => `<div class="grid-2"><label class="field"><span>${esc(o.title)} · ${esc(o.film_package)}</span><input name="${o.id}" type="number" min="1" step="1" value="${o.amount}"></label>
    <label class="field"><span>Shade</span><input name="shade_${o.id}" value="${esc(o.shade || '')}"></label></div>`).join('')}</form>`, foot: '<button class="btn ghost" data-x>Cancel</button><button class="btn primary" data-save>Save</button>' });
  s.$('[data-x]').onclick = () => s.close();
  s.$('[data-save]').onclick = e => busy(e.currentTarget, async () => {
    const f = formData(s.$('#ep'));
    for (const o of opts) await update('quote_options', o.id, { amount: Number(f[o.id]) || o.amount, shade: nul(f['shade_' + o.id]) });
    const first = store.quote_options.filter(o => o.quote_id === q.id).sort((a, b) => a.sort_order - b.sort_order)[0];
    await update('quotes', q.id, { amount: first ? first.amount : q.amount, updated_at: new Date().toISOString() });
    s.close(); setTimeout(() => openQuote(q.id), 270);
  }, 'Quote updated');
}

export const newQuoteSheet = (opts = {}) => proposalSheet(opts);

export function quickQuoteSheet({ customerId = null, lead = null, onSaved } = {}) {
  const pre = lead ? { first_name: lead.first_name, last_name: lead.last_name, phone: lead.phone, email: lead.email } : {};
  const veh = lead ? { vehicle_year: lead.vehicle_year, vehicle_make: lead.vehicle_make, vehicle_model: lead.vehicle_model, vehicle_type: lead.vehicle_type } : {};
  const svcs = serviceNames();
  const optRow = (i, o = {}) => `<div class="qopt" data-i="${i}">
    <div class="qopt-head"><b>Option ${i + 1}</b><label class="check sm"><input type="radio" name="rec" value="${i}" ${o.recommended ? 'checked' : ''}><span>Recommended</span></label>${i ? `<button type="button" class="icon-btn sm" data-rm aria-label="Remove option">${icon('x')}</button>` : ''}</div>
    <div class="grid-4">
      <label class="field"><span>Service</span><input data-k="service" list="emx-qsvc" value="${esc(o.service || 'Full Vehicle Tint')}"></label>
      <label class="field"><span>Film</span><select data-k="film_package">${FILMS.map(f => `<option${o.film_package === f ? ' selected' : ''}>${f}</option>`).join('')}<option>PPF</option><option>Other</option></select></label>
      <label class="field"><span>Shade</span><input data-k="shade" value="${esc(o.shade || '')}" placeholder="20%"></label>
      <label class="field"><span>Price *</span><input data-k="amount" type="number" min="1" step="1" inputmode="decimal" value="${esc(o.amount || '')}"></label>
    </div></div>`;
  const firstFilm = lead?.tint_package && FILMS.includes(lead.tint_package) ? lead.tint_package : 'Carbon';
  const s = sheet({ title: 'New quote', wide: true, body: `<form id="qf" class="stack">
      <div id="qcp"></div>
      <h3 class="sec-title">Vehicle</h3>${vehicleFields(veh, { vin: false })}
      <h3 class="sec-title">Options <small class="muted">— give the customer up to 10 choices</small></h3>
      <datalist id="emx-qsvc">${['Full Vehicle Tint', 'Front Two Windows', 'Windshield', 'Windshield Strip', 'Tint Removal', ...svcs].map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      <div id="opts">${optRow(0, { film_package: firstFilm, shade: lead?.preferred_shade, recommended: true })}</div>
      <button type="button" class="btn ghost sm" data-add>${icon('plus')}Add option</button>
      <div class="grid-2"><label class="field"><span>Valid until</span><input name="valid_until" type="date" value="${ymd(addDays(new Date(), 14))}"></label>
      <label class="field"><span>Lead source</span><input name="lead_source" value="${esc(lead ? (refFromUrl(lead.page_url) ? 'Referral' : /AI chat/.test(lead.notes || '') ? 'AI chat' : 'Website') : '')}" list="emx-src2"><datalist id="emx-src2">${['Website', 'AI chat', 'Google', 'Instagram', 'Facebook', 'Referral', 'Repeat customer', 'Walk-in'].map(x => `<option value="${x}">`).join('')}</datalist></label></div>
      <label class="field"><span>Notes for the customer</span><textarea name="notes" rows="3">${esc(lead?.notes && !/AI chat/.test(lead.notes) ? lead.notes : '')}</textarea></label>
    </form>`,
    foot: '<button class="btn ghost" data-x>Cancel</button><button class="btn ghost" data-save>Save draft</button><button class="btn primary" data-send>Save & send</button>' });
  const picker = customerPicker(s.$('#qcp'), { selected: customerId, prefill: pre });
  const optsEl = s.$('#opts'), form = s.$('#qf');
  const autoPrice = row => { const svc = row.querySelector('[data-k=service]').value, film = row.querySelector('[data-k=film_package]').value, amt = row.querySelector('[data-k=amount]');
    if (amt.dataset.touched) return; const p = suggestPrice(svc, film, form.vehicle_type.value); if (p) { amt.value = p; amt.placeholder = ''; } };
  optsEl.addEventListener('input', e => { const row = e.target.closest('.qopt'); if (e.target.dataset.k === 'amount') e.target.dataset.touched = 1; else autoPrice(row); });
  optsEl.addEventListener('change', e => { const row = e.target.closest('.qopt'); if (row && e.target.dataset.k !== 'amount') autoPrice(row); });
  form.vehicle_type.addEventListener('change', () => optsEl.querySelectorAll('.qopt').forEach(autoPrice));
  optsEl.addEventListener('click', e => { if (e.target.closest('[data-rm]')) { e.target.closest('.qopt').remove(); renumber(); } });
  const renumber = () => { optsEl.querySelectorAll('.qopt').forEach((r, i) => { r.dataset.i = i; r.querySelector('.qopt-head b').textContent = 'Option ' + (i + 1); r.querySelector('[name=rec]').value = i; }); s.$('[data-add]').hidden = optsEl.children.length >= 10; };
  s.$('[data-add]').onclick = () => { const next = ['Carbon', 'Ceramic IR', 'Ceramic Plus'][optsEl.children.length] || 'Ceramic IR'; const prev = optsEl.lastElementChild;
    optsEl.insertAdjacentHTML('beforeend', optRow(optsEl.children.length, { film_package: next, service: prev.querySelector('[data-k=service]').value, shade: prev.querySelector('[data-k=shade]').value })); renumber(); autoPrice(optsEl.lastElementChild); };
  optsEl.querySelectorAll('.qopt').forEach(autoPrice); renumber();
  s.$('[data-x]').onclick = () => s.close();
  const save = async () => {
    const f = formData(form);
    const opts = [...optsEl.querySelectorAll('.qopt')].map((r, i) => ({ sort_order: i, title: `Option ${i + 1}`, service: r.querySelector('[data-k=service]').value.trim(), film_package: r.querySelector('[data-k=film_package]').value,
      shade: r.querySelector('[data-k=shade]').value.trim() || null, amount: Number(r.querySelector('[data-k=amount]').value || 0), recommended: r.querySelector('[name=rec]').checked }));
    if (opts.some(o => !o.service || o.amount <= 0)) throw new Error('Enter a service and price for every option.');
    if (opts.length > 1 && !opts.some(o => o.recommended)) opts[0].recommended = true;
    const customer_id = await picker.resolve();
    const id = await rpc('save_multi_option_quote', { p_customer_id: customer_id, p_notes: f.notes || null, p_options: opts.slice(0, 3) });
    for (let i = 3; i < opts.length; i++) await insert('quote_options', { quote_id: id, ...opts[i] }); // options past 3 are added one by one
    await refetch('quotes', id);
    for (const o of (await db.from('quote_options').select('*').eq('quote_id', id)).data || []) { const i = store.quote_options.findIndex(x => x.id === o.id); if (i < 0) store.quote_options.push(o); }
    await update('quotes', id, { vehicle_year: nul(f.vehicle_year), vehicle_make: nul(f.vehicle_make), vehicle_model: nul(f.vehicle_model), vehicle_type: nul(f.vehicle_type),
      valid_until: nul(f.valid_until), preferred_shade: opts[0].shade, status: 'pending_review', ...(opts.length > 3 ? (o => ({ amount: o.amount, service: o.service, film_package: o.film_package }))(opts.find(o => o.recommended) || opts[0]) : {}), quote_type: /ppf|paint/i.test(opts[0].service + opts[0].film_package) ? 'PPF' : 'Window Tint' });
    if (f.lead_source) await rpc('owner_set_quote_lead_source', { p_quote_id: id, p_source: f.lead_source }).catch(() => {});
    await logActivity('quote', `Quote ${quoteNo({ id })} created (${opts.length} option${opts.length > 1 ? 's' : ''})`, { customer_id });
    if (onSaved) onSaved(id);
    return byId('quotes', id);
  };
  s.$('[data-save]').onclick = e => busy(e.currentTarget, async () => { const q = await save(); s.close(); toast('Quote saved'); setTimeout(() => openQuote(q.id), 270); });
  s.$('[data-send]').onclick = e => busy(e.currentTarget, async () => { const q = await save(); s.close(); setTimeout(() => sendQuoteSheet(q), 270); });
}

export function sendQuoteSheet(q) {
  const c = customerOf(q), st = settings();
  if (!c?.email) return toast('Add an email address to this customer first.', 'err');
  const opts = store.quote_options.filter(o => o.quote_id === q.id);
  const s = sheet({ title: 'Send quote', sub: `To ${esc(c.email)}`, body: `<form id="sq" class="stack">
    <label class="field"><span>Subject</span><input name="subject" value="${esc(q.email_subject || (isArch(q) ? `${st.business_name} window film proposal ${quoteNo(q)}` : `Your ${st.business_name} quote${vehicleOf(q) ? ' for your ' + vehicleOf(q) : ''}`))}"></label>
    <label class="field"><span>Message</span><textarea name="body" rows="7">${esc(q.email_body || (isArch(q) ? `Hi ${c.first_name},\n\nThank you for the opportunity to quote your window film project. ${opts.length > 1 ? `You'll find ${opts.length} film options` : 'You will find the pricing'} for ${q.coverage || 'the measured glass'} at the link below, and you can accept online. A detailed proposal with the full glass takeoff is available on request.\n\nQuestions? Call or text ${st.business_phone}.\n\n${st.business_name}` : null) || `Hi ${c.first_name},\n\nThanks for reaching out! ${opts.length > 1 ? `Here are ${opts.length} options` : 'Here is your quote'} for ${vehicleOf(q) ? 'your ' + vehicleOf(q) : 'your vehicle'}. You can review and accept online with the button below, then pick a time that works for you.\n\nAny questions, just text or call ${st.business_phone}.\n\n${st.business_name}`)}</textarea></label>
    <p class="hint">The email includes a secure link where the customer can view the options and accept.</p></form>`,
    foot: '<button class="btn ghost" data-x>Cancel</button><button class="btn primary" data-go>' + icon('send') + 'Send quote</button>' });
  s.$('[data-x]').onclick = () => s.close();
  s.$('[data-go]').onclick = e => busy(e.currentTarget, async () => {
    const f = formData(s.$('#sq'));
    await update('quotes', q.id, { email_subject: f.subject, email_body: f.body });
    const { data: { session } } = await db.auth.getSession();
    if (!session) throw new Error('Your session expired. Sign in again.');
    const body = { quote_id: q.id, email_subject: f.subject, email_body: f.body };
    if (!opts.length) body.amount = Number(q.amount || 0);
    const resp = await fetch(SUPABASE_URL + '/functions/v1/send-quote', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token, apikey: SUPABASE_KEY }, body: JSON.stringify(body) });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || data.error) throw new Error(data.error || 'Send failed (' + resp.status + ')');
    await refetch('quotes', q.id);
    s.close(); setTimeout(() => openQuote(q.id), 270);
  }, `Quote sent to ${c.email}`);
}

// ================================================================= INVOICES
export const invoicesView = {
  render(el) {
    const ui = { f: 'due' };
    const draw = () => {
      const rows = store.bookings.filter(b => b.status !== 'cancelled').map(b => ({ b, t: bookingTotals(b) })).filter(r => r.t.total > 0 || Number(r.b.quoted_price) > 0);
      const filt = { due: r => r.b.status === 'completed' && r.t.balance > 0, upcoming: r => r.b.status !== 'completed', paid: r => r.b.status === 'completed' && r.t.balance <= 0, all: () => true };
      const list = rows.filter(filt[ui.f]).sort((a, b) => b.b.appointment_date.localeCompare(a.b.appointment_date));
      const due = rows.filter(filt.due).reduce((s, r) => s + r.t.balance, 0);
      const month = ymd(new Date()).slice(0, 7);
      const collected = store.payments.filter(p => p.status === 'paid' && String(p.paid_at || p.created_at).slice(0, 7) === month).reduce((s, p) => s + Number(p.amount) * (p.payment_type === 'refund' ? -1 : 1), 0)
        + store.stripe_checkout_invoices.filter(x => x.status === 'paid' && String(x.paid_at).slice(0, 7) === month).reduce((s, x) => s + x.amount_cents / 100, 0);
      el.innerHTML = `<div class="page">
        <div class="stat-row"><div><small>Outstanding</small><b class="${due ? 'hot' : ''}">${money(due, true)}</b></div><div><small>Collected this month</small><b>${money(collected, true)}</b></div>
          <div><small>Scheduled work</small><b>${money(rows.filter(filt.upcoming).reduce((s, r) => s + (r.t.total || Number(r.b.quoted_price) || 0), 0))}</b></div></div>
        <div class="list-tools"><div class="seg">${[['due', 'Balance due'], ['upcoming', 'Upcoming'], ['paid', 'Paid'], ['all', 'All']].map(([k, l]) => `<button data-f="${k}" class="${ui.f === k ? 'on' : ''}">${l}</button>`).join('')}</div>
          <span class="row-actions"><button class="btn primary sm" data-newinv>${icon('plus')}New invoice</button></span></div>
        <div class="table-card"><table class="tbl"><thead><tr><th>Invoice</th><th class="hide-sm">Date</th><th class="num">Total</th><th class="num">Balance</th></tr></thead><tbody>
        ${list.map(({ b, t }) => `<tr data-id="${b.id}" tabindex="0"><td><div class="who"><span><b>${esc(fullName(customerOf(b)))}</b><small>${invoiceNo(b)} · ${esc(b.service)}</small></span></div></td>
          <td class="hide-sm">${dateLabel(b.appointment_date, { month: 'short', day: 'numeric', year: 'numeric' })}</td><td class="num">${money(t.total || b.quoted_price, true)}</td>
          <td class="num">${b.status !== 'completed' ? '<span class="muted">Not invoiced</span>' : t.balance > 0 ? `<span class="hot">${money(t.balance, true)}</span>` : badge('Paid', 'green')}</td></tr>`).join('')
          || '<tr><td colspan="4"><div class="empty sm">Nothing here.</div></td></tr>'}</tbody></table></div></div>`;
      el.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { ui.f = b.dataset.f; draw(); });
      el.querySelectorAll('tr[data-id]').forEach(r => r.onclick = () => openInvoice(r.dataset.id));
      el.querySelector('[data-newinv]').onclick = () => newInvoiceSheet();
    };
    draw(); return onChange(draw);
  }
};

export function openInvoice(bookingId) {
  const b = byId('bookings', bookingId); if (!b) return toast('Appointment not found', 'err');
  const c = customerOf(b), t = bookingTotals(b), pays = paymentsFor(b.id), stripe = store.stripe_checkout_invoices.filter(x => x.booking_id === b.id);
  const lines = t.lines.length ? t.lines : [];
  const s = sheet({ title: invoiceNo(b), wide: true, sub: esc([fullName(c), vehicleOf(b), dateLabel(b.appointment_date, { month: 'short', day: 'numeric', year: 'numeric' })].filter(Boolean).join(' · ')), body: `
    <h3 class="sec-title">Line items</h3>
    <div class="lines" id="lines">${(lines.length ? lines : [{ id: '', description: b.service + (b.tint_package ? ' – ' + b.tint_package : '') + (b.preferred_shade ? ' ' + b.preferred_shade : ''), quantity: 1, unit_price: Number(b.quoted_price) || 0 }])
      .map(l => lineRow(l)).join('')}</div>
    <button class="btn ghost sm" data-add>${icon('plus')}Add line</button>
    <div class="grid-3 mt">
      <label class="field"><span>Discount ($)</span><input id="disc" type="number" min="0" step="1" value="${Number(b.discount_amount) || 0}"></label>
      <label class="field"><span>Tax rate (%)</span><input id="tax" type="number" min="0" step="0.01" value="${Number(b.tax_rate) || 0}" ${b.tax_exempt ? 'disabled' : ''}></label>
      <label class="check pad-top"><input type="checkbox" id="exempt" ${b.tax_exempt ? 'checked' : ''}><span>Tax exempt</span></label>
    </div>
    <div class="totals" id="tot"></div>
    <div class="row-actions"><button class="btn primary" data-save>Save invoice</button></div>
    <h3 class="sec-title">Payments</h3>
    <div class="rows">${pays.map(p => `<div class="row-item"><div class="row-static"><span><b>${money(p.amount, true)} · ${esc(p.method || p.payment_type)}</b><small>${esc(p.payment_type)} · ${ago(p.paid_at || p.created_at)}${p.reference ? ' · ' + esc(p.reference) : ''}</small></span><button class="icon-btn sm" data-void="${p.id}" aria-label="Remove payment">${icon('trash')}</button></div></div>`).join('')}
      ${stripe.map(x => `<div class="row-item"><div class="row-static"><span><b>${money(x.amount_cents / 100, true)} · Stripe</b><small>${esc(x.status)} · ${ago(x.created_at)}</small></span>${x.status !== 'paid' && x.checkout_url ? `<button class="btn ghost sm" data-copy="${esc(x.checkout_url)}">${icon('link')}Copy link</button>` : badge('Paid', 'green')}</div></div>`).join('')
      || '<p class="muted">No payments recorded.</p>'}</div>
    <div class="action-grid mt">
      <button class="act" data-a="pay">${icon('dollar')}<span>Record payment</span></button>
      <button class="act" data-a="stripe">${icon('link')}<span>Stripe payment link</span></button>
      ${c?.email || c?.phone ? `<button class="act" data-a="send">${icon('send')}<span>Send invoice</span></button>` : ''}
      <button class="act" data-a="pdf">${icon('share')}<span>Share PDF</span></button>
      <button class="act" data-a="print">${icon('printer')}<span>Print</span></button>
    </div>
    <p class="stripe-out" id="stripeOut"></p>` });
  const linesEl = s.$('#lines');
  const read = () => [...linesEl.querySelectorAll('.line')].map((r, i) => ({ id: r.dataset.id, description: r.querySelector('[data-k=d]').value.trim(), quantity: Number(r.querySelector('[data-k=q]').value) || 1, unit_price: Number(r.querySelector('[data-k=p]').value) || 0, sort_order: i }));
  const calc = () => {
    const ls = read(), sub = ls.reduce((x, l) => x + l.quantity * l.unit_price, 0), disc = Number(s.$('#disc').value) || 0, exempt = s.$('#exempt').checked, rate = exempt ? 0 : Number(s.$('#tax').value) || 0;
    const tax = Math.round((sub - disc) * rate) / 100, total = Math.max(0, sub - disc + tax), bal = Math.max(0, total - t.paid);
    s.$('#tot').innerHTML = `<div><span>Subtotal</span><b>${money(sub, true)}</b></div>${disc ? `<div><span>Discount</span><b>−${money(disc, true)}</b></div>` : ''}${tax ? `<div><span>Tax (${rate}%)</span><b>${money(tax, true)}</b></div>` : ''}
      <div class="grand"><span>Total</span><b>${money(total, true)}</b></div><div><span>Paid</span><b>${money(t.paid, true)}</b></div><div class="grand"><span>Balance due</span><b class="${bal > 0 ? 'hot' : ''}">${money(bal, true)}</b></div>`;
    return { ls, sub, disc, rate, exempt, tax, total, bal };
  };
  s.body.addEventListener('input', calc); s.$('#exempt').onchange = () => { s.$('#tax').disabled = s.$('#exempt').checked; calc(); };
  s.$('[data-add]').onclick = () => { linesEl.insertAdjacentHTML('beforeend', lineRow({ id: '', description: '', quantity: 1, unit_price: 0 })); linesEl.lastElementChild.querySelector('input').focus(); };
  linesEl.addEventListener('click', e => { if (e.target.closest('[data-rm]')) { e.target.closest('.line').remove(); calc(); } });
  calc();
  const saveInvoice = async () => {
    const v = calc();
    if (v.ls.some(l => !l.description)) throw new Error('Every line needs a description.');
    const keep = new Set();
    for (const l of v.ls) {
      const row = { booking_id: b.id, description: l.description, quantity: l.quantity, unit_price: l.unit_price, sort_order: l.sort_order }; // line_total is computed by the database
      const saved = l.id ? await update('booking_services', l.id, row) : await insert('booking_services', row); keep.add(saved.id);
    }
    for (const old of servicesFor(b.id)) if (!keep.has(old.id)) await remove('booking_services', old.id);
    await update('bookings', b.id, { subtotal_amount: v.sub, discount_amount: v.disc, tax_rate: v.rate, tax_exempt: v.exempt, total_amount: v.total, updated_at: new Date().toISOString() });
    return v;
  };
  const reopen = () => { s.close(); setTimeout(() => openInvoice(b.id), 270); };
  s.$('[data-save]').onclick = e => busy(e.currentTarget, async () => { await saveInvoice(); reopen(); }, 'Invoice saved');
  s.$$('[data-void]').forEach(btn => btn.onclick = async () => { if (!await confirmBox('Remove this payment record?', { ok: 'Remove', danger: true })) return; busy(btn, async () => { await remove('payments', btn.dataset.void); reopen(); }, 'Payment removed'); });
  s.$$('[data-copy]').forEach(btn => btn.onclick = () => { navigator.clipboard?.writeText(btn.dataset.copy).then(() => toast('Payment link copied')); });
  s.$('[data-a=pay]').onclick = () => recordPayment(b, calc().bal, reopen);
  s.$('[data-a=stripe]').onclick = e => busy(e.currentTarget, async () => {
    const v = await saveInvoice();
    const amount = await chooseAmount(byId('bookings', b.id), v.bal, t.paid); if (amount == null) return;
    const cents = Math.round(amount * 100);
    if (cents < 50) throw new Error('Amount must be at least $0.50.');
    const data = await invoke('create-stripe-checkout', { booking_id: b.id, amount_cents: cents });
    if (!data?.url) throw new Error('Stripe did not return a link.');
    const out = s.$('#stripeOut');
    out.innerHTML = `<b>${money(cents / 100, true)} payment link ready:</b> <a href="${esc(data.url)}" target="_blank" rel="noopener">${esc(data.url.slice(0, 48))}…</a>
      <span class="row-actions"><button class="btn ghost sm" data-cp>${icon('link')}Copy</button>${c?.phone ? `<a class="btn ghost sm" href="sms:+1${String(c.phone).replace(/\D/g, '').slice(-10)}&body=${encodeURIComponent(`Hi ${c.first_name}, here's your secure payment link from ${settings().business_name}: ${data.url}`)}">${icon('message')}Text it</a>` : ''}</span>`;
    out.querySelector('[data-cp]').onclick = () => navigator.clipboard?.writeText(data.url).then(() => toast('Link copied'));
    await logActivity('invoice', `Stripe payment link created for ${money(cents / 100, true)}`, { booking_id: b.id, customer_id: b.customer_id });
    refetchStripe(b.id); toast('Payment link created');
  });
  const sendBtn = s.$('[data-a=send]'); if (sendBtn) sendBtn.onclick = e => busy(e.currentTarget, async () => { await saveInvoice(); s.close(); setTimeout(() => sendInvoiceSheet(b.id), 270); });
  preloadPdf().catch(() => {});
  s.$('[data-a=pdf]').onclick = e => busy(e.currentTarget, async () => { await saveInvoice(); s.close(); setTimeout(() => shareInvoiceSheet(b.id), 270); });
  s.$('[data-a=print]').onclick = e => busy(e.currentTarget, async () => { await saveInvoice(); printInvoice(byId('bookings', b.id)); });
}
async function refetchStripe(bookingId) {
  const { data } = await db.from('stripe_checkout_invoices').select('*').eq('booking_id', bookingId);
  if (data) { store.stripe_checkout_invoices = store.stripe_checkout_invoices.filter(x => x.booking_id !== bookingId).concat(data); }
}
const lineRow = l => `<div class="line" data-id="${l.id || ''}"><input data-k="d" placeholder="Description" value="${esc(l.description)}"><input data-k="q" type="number" min="1" step="1" value="${l.quantity}" aria-label="Quantity"><input data-k="p" type="number" min="0" step="0.01" value="${l.unit_price}" aria-label="Unit price"><button type="button" class="icon-btn sm" data-rm aria-label="Remove line">${icon('x')}</button></div>`;

function recordPayment(b, balance, after) {
  const s = sheet({ title: 'Record payment', body: `<form id="pf" class="stack">
    <div class="grid-2"><label class="field"><span>Amount *</span><input name="amount" type="number" min="0.01" step="0.01" value="${balance > 0 ? balance.toFixed(2) : ''}" autofocus></label>
    <label class="field"><span>Type</span><select name="payment_type"><option value="payment">Payment</option><option value="deposit">Deposit</option><option value="refund">Refund</option></select></label></div>
    <div class="chips" id="methods">${['Cash', 'Card', 'Zelle', 'Cash App', 'Venmo', 'Apple Pay', 'Check'].map((m, i) => `<label class="chip-radio"><input type="radio" name="method" value="${m}" ${i ? '' : 'checked'}><span>${m}</span></label>`).join('')}</div>
    <label class="field"><span>Reference / note</span><input name="reference" placeholder="Last 4, confirmation #…"></label></form>`,
    foot: '<button class="btn ghost" data-x>Cancel</button><button class="btn primary" data-go>Save payment</button>' });
  s.$('[data-x]').onclick = () => s.close();
  s.$('[data-go]').onclick = e => busy(e.currentTarget, async () => {
    const f = formData(s.$('#pf')); const amount = Number(f.amount);
    if (!(amount > 0)) throw new Error('Enter an amount.');
    await insert('payments', { customer_id: b.customer_id, booking_id: b.id, job_id: store.jobs.find(j => j.booking_id === b.id)?.id || null, amount, payment_type: f.payment_type, method: f.method, status: 'paid', reference: nul(f.reference), paid_at: new Date().toISOString() });
    await logActivity('payment', `${f.payment_type === 'refund' ? 'Refund' : 'Payment'} of ${money(amount, true)} (${f.method})`, { booking_id: b.id, customer_id: b.customer_id });
    s.close(); after();
  }, 'Payment recorded');
}

export function printInvoice(b) {
  const c = customerOf(b), t = bookingTotals(b), st = settings();
  const w = window.open('', '_blank'); if (!w) return toast('Allow pop-ups to print the invoice.', 'err');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${invoiceNo(b)}</title><style>
    body{font:14px/1.5 -apple-system,Segoe UI,Inter,sans-serif;color:#111;margin:40px;max-width:760px}h1{font-size:28px;margin:0}table{width:100%;border-collapse:collapse;margin:24px 0}
    th,td{text-align:left;padding:10px 8px;border-bottom:1px solid #e5e5e5}th{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:#666}.n{text-align:right}
    .top{display:flex;justify-content:space-between;gap:24px;border-bottom:3px solid #c8102e;padding-bottom:18px}.muted{color:#666}.tot{margin-left:auto;width:280px}
    .tot div{display:flex;justify-content:space-between;padding:4px 0}.g{font-weight:700;font-size:16px;border-top:1px solid #111;margin-top:6px;padding-top:8px!important}
    .logo{background:#0b0b0d;padding:10px 14px;border-radius:8px;display:inline-block}@media print{body{margin:16px}}</style></head><body>
    <div class="top"><div><span class="logo"><img src="${location.origin}/media/em-logo-white.webp" height="44" alt=""></span><p class="muted">${esc(st.business_name)}<br>${esc(st.business_phone)} · ${esc(st.business_email)}</p></div>
    <div style="text-align:right"><h1>Invoice</h1><p><b>${invoiceNo(b)}</b><br>${dateLabel(b.appointment_date, { month: 'long', day: 'numeric', year: 'numeric' })}</p></div></div>
    <p><b>Bill to</b><br>${esc(fullName(c))}<br>${esc(phoneFmt(c?.phone))}${c?.email ? '<br>' + esc(c.email) : ''}</p>
    ${vehicleOf(b) ? `<p><b>Vehicle</b><br>${esc([vehicleOf(b), b.vehicle_color].filter(Boolean).join(' · '))}${b.vin ? '<br>VIN ' + esc(b.vin) : ''}</p>` : b.notes && /^(Project|Site|For):/m.test(b.notes) ? `<p><b>Project</b><br>${esc(b.notes.split('\n').filter(l => /^(Project|Site|For|PO\/Ref):/.test(l)).join(' · '))}</p>` : ''}
    <table><thead><tr><th>Description</th><th class="n">Qty</th><th class="n">Price</th><th class="n">Amount</th></tr></thead><tbody>
    ${(t.lines.length ? t.lines : [{ description: b.service, quantity: 1, unit_price: t.sub }]).map(l => `<tr><td>${esc(l.description)}</td><td class="n">${l.quantity}</td><td class="n">${money(l.unit_price, true)}</td><td class="n">${money(l.quantity * l.unit_price, true)}</td></tr>`).join('')}</tbody></table>
    <div class="tot"><div><span>Subtotal</span><span>${money(t.sub, true)}</span></div>${t.discount ? `<div><span>Discount</span><span>−${money(t.discount, true)}</span></div>` : ''}${t.tax ? `<div><span>Tax (${t.taxRate}%)</span><span>${money(t.tax, true)}</span></div>` : ''}
    <div class="g"><span>Total</span><span>${money(t.total, true)}</span></div><div><span>Paid</span><span>${money(t.paid, true)}</span></div><div class="g"><span>Balance due</span><span>${money(t.balance, true)}</span></div></div>
    <p class="muted" style="margin-top:40px">Thank you for choosing ${esc(st.business_name)}.</p><script>window.onload=()=>setTimeout(()=>print(),300)<\/script></body></html>`);
  w.document.close();
}

// ================================================================= STANDALONE INVOICE + SEND
export const INVOICE_ONLY = 'Invoice only';
export const isInvoiceOnly = b => String(b?.notes || '').startsWith(INVOICE_ONLY);
const forLine = b => (String(b.notes || '').match(/^For: (.+)$/m) || [])[1] || '';

export function newInvoiceSheet({ customerId = null } = {}) {
  const quick = store.service_catalog.filter(x => x.active && !String(x.name).startsWith('Architectural · ')).slice(0, 12);
  const s = sheet({ title: 'New invoice', wide: true, body: `<form id="ni" class="stack" novalidate>
    <div id="pick"></div>
    <div class="grid-2"><label class="field"><span>Invoice date</span><input name="date" type="date" value="${ymd(new Date())}" required></label>
      <label class="field"><span>Vehicle or project</span><input name="what" placeholder="2023 Tesla Model Y · or · Costco #1234 storefront"></label></div>
    <h3 class="sec-title">Line items</h3>
    ${quick.length ? `<div class="chips" id="quick">${quick.map(x => `<button type="button" class="chip" data-q="${x.id}">${icon('plus')}${esc(x.name)}${Number(x.default_price) ? ' · ' + money(x.default_price) : ''}</button>`).join('')}</div>` : ''}
    <div class="lines" id="lines">${lineRow({ id: '', description: '', quantity: 1, unit_price: 0 })}</div>
    <button type="button" class="btn ghost sm" data-add>${icon('plus')}Add line</button>
    <div class="grid-3">
      <label class="field"><span>Discount ($)</span><input id="disc" type="number" min="0" step="1" value="0"></label>
      <label class="field"><span>Tax rate (%)</span><input id="tax" type="number" min="0" step="0.01" value="0"></label>
      <label class="check pad-top"><input type="checkbox" id="exempt"><span>Tax exempt</span></label>
    </div>
    <div class="totals" id="tot"></div>
    <label class="field"><span>Note on invoice (optional)</span><textarea name="note" rows="2" placeholder="PO number, warranty info, thank-you note…"></textarea></label>
  </form>`, foot: '<button class="btn ghost" data-x>Cancel</button><button class="btn ghost" data-save>Save</button><button class="btn primary" data-send>' + icon('send') + 'Save &amp; send</button>' });
  const picker = customerPicker(s.$('#pick'), { selected: customerId });
  const linesEl = s.$('#lines');
  const read = () => [...linesEl.querySelectorAll('.line')].map((r, i) => ({ description: r.querySelector('[data-k=d]').value.trim(), quantity: Number(r.querySelector('[data-k=q]').value) || 1, unit_price: Number(r.querySelector('[data-k=p]').value) || 0, sort_order: i }))
    .filter(l => l.description || l.unit_price);
  const calc = () => {
    const ls = read(), sub = r2(ls.reduce((x, l) => x + l.quantity * l.unit_price, 0)), disc = Number(s.$('#disc').value) || 0, exempt = s.$('#exempt').checked, rate = exempt ? 0 : Number(s.$('#tax').value) || 0;
    const tax = Math.round((sub - disc) * rate) / 100, total = r2(Math.max(0, sub - disc + tax));
    s.$('#tot').innerHTML = `<div><span>Subtotal</span><b>${money(sub, true)}</b></div>${disc ? `<div><span>Discount</span><b>−${money(disc, true)}</b></div>` : ''}${tax ? `<div><span>Tax (${rate}%)</span><b>${money(tax, true)}</b></div>` : ''}<div class="grand"><span>Total due</span><b>${money(total, true)}</b></div>`;
    return { ls, sub, disc, rate, exempt, total };
  };
  s.body.addEventListener('input', calc);
  s.$('#exempt').onchange = () => { s.$('#tax').disabled = s.$('#exempt').checked; calc(); };
  s.$('[data-add]').onclick = () => { linesEl.insertAdjacentHTML('beforeend', lineRow({ id: '', description: '', quantity: 1, unit_price: 0 })); linesEl.lastElementChild.querySelector('input').focus(); };
  linesEl.addEventListener('click', e => { if (e.target.closest('[data-rm]')) { if (linesEl.children.length > 1) e.target.closest('.line').remove(); else e.target.closest('.line').querySelectorAll('input').forEach(i => { i.value = i.dataset.k === 'q' ? 1 : i.dataset.k === 'p' ? 0 : ''; }); calc(); } });
  s.$$('[data-q]').forEach(btn => btn.onclick = () => {
    const x = store.service_catalog.find(y => y.id === btn.dataset.q); if (!x) return;
    let row = [...linesEl.querySelectorAll('.line')].find(r => !r.querySelector('[data-k=d]').value.trim() && !Number(r.querySelector('[data-k=p]').value));
    if (!row) { linesEl.insertAdjacentHTML('beforeend', lineRow({ id: '', description: '', quantity: 1, unit_price: 0 })); row = linesEl.lastElementChild; }
    row.querySelector('[data-k=d]').value = x.name + (x.film_package && !String(x.name).includes(x.film_package) ? ' – ' + x.film_package : ''); row.querySelector('[data-k=p]').value = Number(x.default_price) || 0; calc();
  });
  calc();
  s.$('[data-x]').onclick = () => s.close();
  const save = async () => {
    const f = formData(s.$('#ni')), v = calc();
    if (!v.ls.length) throw new Error('Add at least one line item.');
    if (v.ls.some(l => !l.description)) throw new Error('Every line needs a description.');
    if (!(v.total > 0)) throw new Error('The invoice total must be more than $0.');
    if (!f.date) throw new Error('Pick an invoice date.');
    const customer_id = await picker.resolve();
    const b = await insert('bookings', { customer_id, appointment_date: f.date, appointment_time: String(settings().appointment_time || '18:00:00').slice(0, 8), status: 'completed', source: 'crm',
      service: v.ls.map(l => l.description).join(', ').slice(0, 240), quoted_price: v.total, subtotal_amount: v.sub, discount_amount: v.disc, tax_rate: v.rate, tax_exempt: v.exempt, total_amount: v.total,
      notes: [INVOICE_ONLY, f.what && `For: ${f.what.trim()}`, f.note && f.note.trim()].filter(Boolean).join('\n') });
    for (const l of v.ls) await insert('booking_services', { booking_id: b.id, description: l.description, quantity: l.quantity, unit_price: l.unit_price, sort_order: l.sort_order });
    await logActivity('invoice', `Invoice ${invoiceNo(b)} created for ${money(v.total, true)}`, { booking_id: b.id, customer_id });
    return b;
  };
  s.$('[data-save]').onclick = e => busy(e.currentTarget, async () => { const b = await save(); s.close(); setTimeout(() => openInvoice(b.id), 270); }, 'Invoice saved');
  s.$('[data-send]').onclick = e => busy(e.currentTarget, async () => { const b = await save(); s.close(); setTimeout(() => sendInvoiceSheet(b.id), 270); });
}

export function sendInvoiceSheet(bookingId) {
  const b = byId('bookings', bookingId); if (!b) return toast('Invoice not found', 'err');
  const c = customerOf(b), t = bookingTotals(b), st = settings(), no = invoiceNo(b);
  const phone = String(c?.phone || '').replace(/\D/g, '').slice(-10), total = t.total, bal = t.balance;
  const canPay = bal >= 0.5;
  const s = sheet({ title: 'Send invoice', sub: `${no} · ${esc(fullName(c))} · ${canPay ? 'Balance ' + money(bal, true) : 'Paid in full'}`, body: `<form id="si" class="stack" novalidate>
    <label class="check"><input type="checkbox" name="by_email" ${c?.email ? 'checked' : ''}><span>Email it</span></label>
    <label class="field"><span>Email</span><input name="email" type="email" value="${esc(c?.email || '')}" placeholder="customer@email.com"></label>
    ${phone ? `<label class="check"><input type="checkbox" name="by_text" ${c?.email ? '' : 'checked'}><span>Text it to ${esc(phoneFmt(c.phone))}</span></label>` : ''}
    ${canPay ? `<label class="opt-pick"><input type="checkbox" name="pay" checked><span><b>Include a Stripe pay link</b><small>Customer pays by card or Apple Pay. It marks paid here automatically.</small></span>
      <input name="amount" type="number" min="0.5" step="0.01" value="${bal.toFixed(2)}" class="mini-in" aria-label="Amount to charge"></label>` : ''}
    <label class="field"><span>Message</span><textarea name="msg" rows="4">Hi ${esc(c?.first_name || 'there')}, thank you for choosing ${esc(st.business_name)}! Here is invoice ${no} for ${money(total, true)}.${canPay ? ' You can pay securely online with the link below.' : ' It is paid in full, thank you!'}</textarea></label>
  </form><div id="sent" hidden></div>`, foot: '<button class="btn ghost" data-x>Cancel</button><button class="btn primary" data-go>' + icon('send') + 'Send</button>' });
  s.$('[data-x]').onclick = () => s.close();
  const amt = s.$('[name=amount]'); if (amt) amt.addEventListener('focus', () => { s.$('[name=pay]').checked = true; });
  s.$('[data-go]').onclick = e => busy(e.currentTarget, async () => {
    const f = formData(s.$('#si')), byEmail = !!s.$('[name=by_email]').checked, byText = !!s.$('[name=by_text]')?.checked, pay = !!s.$('[name=pay]')?.checked;
    const email = String(f.email || '').trim();
    if (!byEmail && !byText) throw new Error('Choose email, text or both.');
    if (byEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Enter a valid email address.');
    let url = null, cents = 0;
    if (pay) {
      cents = Math.round(Number(f.amount) * 100);
      if (!(cents >= 50)) throw new Error('Pay link amount must be at least $0.50.');
      if (cents > Math.round(bal * 100)) throw new Error('That is more than the balance due.');
      const data = await invoke('create-stripe-checkout', { booking_id: b.id, amount_cents: cents });
      if (!data?.url) throw new Error('Stripe did not return a link.');
      url = data.url; refetchStripe(b.id);
    }
    const msg = String(f.msg || '').trim();
    if (byEmail) {
      const lines = (t.lines.length ? t.lines : [{ description: b.service, quantity: 1, unit_price: total }]).map(l => ({ description: l.description, quantity: Number(l.quantity), unit_price: Number(l.unit_price) }));
      const invoice = { customer: fullName(c), email, vehicle: vehicleOf(b) || forLine(b), date: b.appointment_date, service: lines.map(l => l.description).join(', '),
        price: t.sub || total, discount: t.discount, tax: t.tax, paid: t.paid, total, balance: bal, lines,
        notes: [msg, url && `Pay online (${money(cents / 100, true)}): ${url}`].filter(Boolean).join('\n\n'), payment_url: url || undefined };
      await invoke('send-crm-email', { mode: 'invoice', booking_id: b.id, email, subject: `${st.business_name} Invoice ${no}`, invoice });
      if (!c.email) await rpc('owner_update_customer_email', { p_customer_id: c.id, p_email: email }).then(() => refetch('customers', c.id)).catch(() => {});
    }
    await logActivity('invoice', `Invoice ${no} sent${byEmail ? ' by email to ' + email : ''}${byText ? (byEmail ? ' and' : '') + ' by text' : ''}${url ? ` with a ${money(cents / 100, true)} Stripe link` : ''}`, { booking_id: b.id, customer_id: b.customer_id });
    const sms = `${msg}\n\nInvoice ${no}: total ${money(total, true)}${t.paid ? `, paid ${money(t.paid, true)}` : ''}${canPay ? `, balance ${money(bal, true)}` : ''}.${url ? `\nPay securely: ${url}` : ''}\n\n${st.business_name} · ${st.business_phone}`;
    s.$('#si').hidden = true; const out = s.$('#sent'); out.hidden = false;
    out.innerHTML = `<div class="empty sm"><b>${byEmail ? `Invoice emailed to ${esc(email)}` : 'Invoice ready to text'}</b>
      ${url ? `<p class="muted">Pay link for ${money(cents / 100, true)}: <a href="${esc(url)}" target="_blank" rel="noopener">${esc(url.slice(0, 42))}…</a></p>` : ''}</div>
      <div class="row-actions">${phone ? `<a class="btn ${byText ? 'primary' : 'ghost'}" data-sms href="sms:+1${phone}&body=${encodeURIComponent(sms)}">${icon('message')}Text it${byText ? ' now' : ' too'}</a>` : ''}
      ${url ? `<button class="btn ghost" data-cp>${icon('link')}Copy pay link</button>` : ''}<button class="btn ghost" data-pdf>${icon('share')}Share PDF</button></div>`;
    s.foot.innerHTML = '<button class="btn primary" data-done>Done</button>';
    s.$('[data-done]').onclick = () => s.close();
    out.querySelector('[data-pdf]').onclick = () => shareInvoiceSheet(b.id, url ? { payUrl: url, payAmount: cents / 100 } : {});
    const cp = out.querySelector('[data-cp]'); if (cp) cp.onclick = () => navigator.clipboard?.writeText(url).then(() => toast('Pay link copied'));
  }, 'Invoice sent');
}

// ================================================================= INVOICE PDF (share sheet)
// Step 1 "Create PDF" does the slow parts (pay link, PDF build); step 2 "Share PDF" opens the share sheet straight from the tap,
// which iOS requires. Customers get a real PDF they can open, save or print; the pay button inside it is a live link.
export function shareInvoiceSheet(bookingId, { payUrl = null, payAmount = 0 } = {}) {
  const b = byId('bookings', bookingId); if (!b) return toast('Invoice not found', 'err');
  const c = customerOf(b), t = bookingTotals(b), no = invoiceNo(b);
  preloadPdf().catch(() => {});
  const fresh = !payUrl && store.stripe_checkout_invoices.filter(x => x.booking_id === b.id && x.status !== 'paid' && x.checkout_url && Date.now() - new Date(x.created_at) < 23 * 3600e3)
    .sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)))[0];
  if (fresh) { payUrl = fresh.checkout_url; payAmount = fresh.amount_cents / 100; }
  const canPay = t.balance >= 0.5;
  const s = sheet({ title: 'Share invoice PDF', sub: `${no} · ${esc(fullName(c))} · ${canPay ? 'Balance ' + money(t.balance, true) : 'Paid in full'}`, body: `<div class="stack">
    ${canPay && !payUrl ? `<label class="opt-pick"><input type="checkbox" name="pay" checked><span><b>Add a Stripe pay button</b><small>Tapping it in the PDF opens secure card / Apple Pay checkout. Links last 24 hours.</small></span><strong>${money(t.balance, true)}</strong></label>` : ''}
    ${canPay && payUrl ? `<p class="hint">${icon('link')} The PDF includes your ${money(payAmount, true)} Stripe pay button.</p>` : ''}
    <p class="hint">Then pick Messages, Mail, AirDrop or Save to Files. Your customer can open, save or print it. On a computer the PDF downloads instead.</p>
    <div id="pdfOut"></div></div>`,
    foot: '<button class="btn ghost" data-x>Cancel</button><button class="btn primary" data-make>' + icon('receipt') + 'Create PDF</button>' });
  s.$('[data-x]').onclick = () => s.close();
  s.$('[data-make]').onclick = e => busy(e.currentTarget, async () => {
    await preloadPdf();
    if (canPay && !payUrl && s.$('[name=pay]')?.checked) {
      const data = await invoke('create-stripe-checkout', { booking_id: b.id, amount_cents: Math.round(t.balance * 100) });
      if (!data?.url) throw new Error('Stripe did not return a link.');
      payUrl = data.url; payAmount = t.balance; refetchStripe(b.id);
      await logActivity('invoice', `Stripe payment link created for ${money(t.balance, true)} (invoice PDF)`, { booking_id: b.id, customer_id: b.customer_id });
    }
    const bb = byId('bookings', b.id), tt = bookingTotals(bb);
    const note = isInvoiceOnly(bb) ? String(bb.notes || '').split('\n').filter(l => l !== INVOICE_ONLY && !l.startsWith('For: ')).join('\n').trim() : '';
    const blob = buildInvoicePdf({ b: bb, c, lines: tt.lines.length ? tt.lines : [{ description: bb.service, quantity: 1, unit_price: tt.sub }], sub: tt.sub, discount: tt.discount, taxRate: tt.taxRate,
      tax: tt.tax, total: tt.total, paid: tt.paid, balance: tt.balance, payUrl, payAmount, note, forText: vehicleOf(bb) ? [vehicleOf(bb), bb.vehicle_color].filter(Boolean).join(' - ') : forLine(bb) });
    const name = pdfName(bb, c);
    s.$$('.opt-pick').forEach(x => { x.hidden = true; });
    s.$('#pdfOut').innerHTML = `<div class="empty sm"><b>${icon('receipt')} ${esc(name)}</b><small class="muted">${Math.max(1, Math.round(blob.size / 1024))} KB · ready to send</small></div>`;
    s.foot.innerHTML = `<button class="btn ghost" data-view>Preview</button><button class="btn primary" data-share>${icon('share')}Share PDF</button>`;
    s.$('[data-view]').onclick = () => { const u = URL.createObjectURL(blob); window.open(u, '_blank'); setTimeout(() => URL.revokeObjectURL(u), 60000); };
    s.$('[data-share]').onclick = async () => {
      const r = await sharePdf(blob, name);
      if (r === 'shared') { toast('Invoice PDF shared'); logActivity('invoice', `Invoice ${no} PDF shared`, { booking_id: b.id, customer_id: b.customer_id }).catch(() => {}); s.close(); }
      else if (r === 'downloaded') toast('PDF downloaded — attach it to a text or email');
    };
  });
}

// pick what the Stripe link charges: deposit, full balance or a custom amount
function chooseAmount(b, balance, paid) {
  const dep = Math.max(0, Math.round(((Number(b.deposit_amount) || 0) - paid) * 100) / 100);
  return new Promise(resolve => {
    let done = false; const fin = v => { if (!done) { done = true; resolve(v); } };
    const s = sheet({ title: 'Payment link amount', body: `<form id="ca" class="stack">
      ${dep > 0 ? `<label class="opt-pick"><input type="radio" name="k" value="${dep}" checked><span><b>Deposit</b><small>To lock in the job</small></span><strong>${money(dep, true)}</strong></label>` : ''}
      <label class="opt-pick"><input type="radio" name="k" value="${balance}" ${dep > 0 ? '' : 'checked'}><span><b>Full balance</b><small>Everything still owed</small></span><strong>${money(balance, true)}</strong></label>
      <label class="opt-pick"><input type="radio" name="k" value="custom"><span><b>Custom amount</b><small>Progress payment, partial</small></span><input name="custom" type="number" min="0.5" step="0.01" inputmode="decimal" placeholder="0.00" class="mini-in"></label>
      <p class="hint">Card payments go through your Stripe account. Large commercial payments by card carry Stripe's normal processing fee.</p></form>`,
      foot: '<button class="btn ghost" data-x>Cancel</button><button class="btn primary" data-go>Create link</button>', onClose: () => fin(null) });
    s.$('[name=custom]').addEventListener('focus', () => { s.$('[value=custom]').checked = true; });
    s.$('[data-x]').onclick = () => s.close();
    s.$('[data-go]').onclick = () => { const k = s.$('[name=k]:checked').value, v = k === 'custom' ? Number(s.$('[name=custom]').value) : Number(k);
      if (!(v > 0)) return toast('Enter an amount.', 'err'); if (v > balance + 0.001) return toast('That is more than the balance due.', 'err'); fin(v); s.close(); };
  });
}
