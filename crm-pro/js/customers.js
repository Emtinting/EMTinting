// Customers: searchable list + full profile (vehicles, service history, quotes, invoices, warranties, activity).
import { store, byId, esc, icon, money, ago, phoneFmt, telHref, smsHref, fullName, vehicleOf, sheet, toast, busy, insert, update, rpc, invoke, refetch,
  dateLabel, timeLabel, apptStatus, STATUS, badge, bookingValue, bookingTotals, invoiceNo, quoteNo, QUOTE_STATUS, initials, formData, nul, loadAll,
  onChange, confirmBox } from './core.js';
import { openAppointment, newAppointmentSheet } from './appointment.js';
import { openQuote, openInvoice, newQuoteSheet } from './billing.js';
import { openWarranty } from './warranties.js';
import { shareReferral, referredBy, isPartner } from './growth.js';

const ui = { q: '', sort: 'recent' };

function stats(c) {
  const bookings = store.bookings.filter(b => b.customer_id === c.id);
  const done = bookings.filter(b => b.status === 'completed');
  const ltv = done.reduce((s, b) => s + bookingValue(b), 0);
  const last = bookings.filter(b => b.status !== 'cancelled').map(b => b.appointment_date).sort().pop();
  return { bookings, done, ltv, last };
}
export function vehiclesOf(c) {
  const map = new Map();
  const add = (r, from) => { const v = vehicleOf(r); if (!v && !r.vin) return; const k = (r.vin || v).toLowerCase(); const cur = map.get(k) || { name: v || 'Vehicle', vin: r.vin, color: r.vehicle_color, type: r.vehicle_type, services: [] };
    cur.vin ||= r.vin; cur.color ||= r.vehicle_color; cur.type ||= r.vehicle_type; if (from) cur.services.push(from); map.set(k, cur); };
  store.bookings.filter(b => b.customer_id === c.id && b.status !== 'cancelled').forEach(b => add(b, { date: b.appointment_date, text: [b.service, b.tint_package, b.preferred_shade].filter(Boolean).join(' · '), done: b.status === 'completed' }));
  store.quotes.filter(q => q.customer_id === c.id).forEach(q => add(q, null));
  store.warranties.filter(w => w.customer_id === c.id).forEach(w => add(w, null));
  return [...map.values()];
}

export default {
  render(el) {
    const draw = () => {
      const t = ui.q.toLowerCase(), d = t.replace(/\D/g, '');
      let list = store.customers.map(c => ({ c, ...stats(c) }))
        .filter(({ c }) => !t || (fullName(c) + ' ' + (c.email || '') + ' ' + (c.company || '')).toLowerCase().includes(t) || (d.length >= 3 && String(c.phone).replace(/\D/g, '').includes(d))
          || vehiclesOf(c).some(v => (v.name + ' ' + (v.vin || '')).toLowerCase().includes(t)));
      list.sort(ui.sort === 'value' ? (a, b) => b.ltv - a.ltv : ui.sort === 'name' ? (a, b) => fullName(a.c).localeCompare(fullName(b.c)) : (a, b) => String(b.last || b.c.created_at).localeCompare(String(a.last || a.c.created_at)));
      el.innerHTML = `<div class="page">
        <div class="list-tools">
          <label class="search-field">${icon('search')}<input type="search" placeholder="Search ${store.customers.length} customers…" value="${esc(ui.q)}" data-q></label>
          <div class="seg">${[['recent', 'Recent'], ['value', 'Top spend'], ['name', 'A–Z']].map(([k, l]) => `<button data-sort="${k}" class="${ui.sort === k ? 'on' : ''}">${l}</button>`).join('')}</div>
          <button class="btn primary sm" data-new>${icon('plus')}Customer</button>
        </div>
        <div class="table-card"><table class="tbl">
          <thead><tr><th>Customer</th><th class="hide-sm">Vehicles</th><th class="hide-sm">Last visit</th><th class="num">Jobs</th><th class="num">Lifetime</th></tr></thead>
          <tbody>${list.map(({ c, bookings, done, ltv, last }) => `<tr data-id="${c.id}" tabindex="0">
            <td><div class="who"><span class="avatar">${esc(initials(c))}</span><span><b>${esc(fullName(c))}</b><small>${esc(phoneFmt(c.phone))}${c.lead_source ? ' · ' + esc(c.lead_source) : ''}</small></span></div></td>
            <td class="hide-sm">${esc(vehiclesOf(c).map(v => v.name).slice(0, 2).join(', ')) || '<span class="muted">—</span>'}</td>
            <td class="hide-sm">${last ? dateLabel(last, { month: 'short', day: 'numeric', year: 'numeric' }) : '<span class="muted">—</span>'}</td>
            <td class="num">${done.length}<span class="muted">/${bookings.length}</span></td><td class="num">${ltv ? money(ltv) : '<span class="muted">—</span>'}</td></tr>`).join('')
            || `<tr><td colspan="5"><div class="empty sm">No customers match “${esc(ui.q)}”.</div></td></tr>`}</tbody></table></div></div>`;
      const q = el.querySelector('[data-q]');
      q.addEventListener('input', () => { ui.q = q.value; const pos = q.selectionStart; draw(); const n = el.querySelector('[data-q]'); n.focus(); n.setSelectionRange(pos, pos); });
      el.querySelectorAll('[data-sort]').forEach(b => b.onclick = () => { ui.sort = b.dataset.sort; draw(); });
      el.querySelector('[data-new]').onclick = () => newCustomerSheet();
      el.querySelectorAll('tr[data-id]').forEach(r => { r.onclick = () => openCustomer(r.dataset.id); r.onkeydown = e => { if (e.key === 'Enter') openCustomer(r.dataset.id); }; });
    };
    draw();
    return onChange(() => { if (!document.activeElement?.matches('[data-q]')) draw(); });
  }
};

export function openCustomer(id) {
  const c = byId('customers', id); if (!c) return toast('Customer not found', 'err');
  const { bookings, done, ltv } = stats(c);
  const quotes = store.quotes.filter(q => q.customer_id === c.id).sort((a, b) => String(b.created_at).localeCompare(a.created_at));
  const warranties = store.warranties.filter(w => w.customer_id === c.id);
  const owed = bookings.filter(b => b.status === 'completed').reduce((s, b) => s + bookingTotals(b).balance, 0);
  const vehicles = vehiclesOf(c);
  const by = referredBy(c);
  const s = sheet({ title: fullName(c), wide: true, sub: `<span class="muted">Customer since ${new Date(c.created_at).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}${c.lead_source ? ' · ' + esc(c.lead_source) : ''}${by ? ' · referred by ' + esc(fullName(by)) : ''}</span>`, body: `
    <div class="quick">
      ${c.phone ? `<a class="quick-btn" href="${telHref(c.phone)}">${icon('phone')}Call</a><a class="quick-btn" href="${smsHref(c.phone)}">${icon('message')}Text</a>` : ''}
      ${c.email ? `<a class="quick-btn" href="mailto:${esc(c.email)}">${icon('mail')}Email</a>` : ''}
      <button class="quick-btn" data-a="book">${icon('calendar')}Book</button><button class="quick-btn" data-a="quote">${icon('quote')}Quote</button>
      <button class="quick-btn" data-a="ref">${icon('gift')}${isPartner(c) ? 'Partner link' : 'Referral link'}</button>
    </div>
    <div class="stat-row">
      <div><small>Lifetime value</small><b>${money(ltv)}</b></div><div><small>Jobs</small><b>${done.length}</b></div>
      <div><small>Open balance</small><b class="${owed > 0 ? 'hot' : ''}">${money(owed, true)}</b></div><div><small>Warranties</small><b>${warranties.length}</b></div>
    </div>
    <dl class="kv"><div><dt>Phone</dt><dd>${esc(phoneFmt(c.phone))}</dd></div><div><dt>Email</dt><dd>${esc(c.email || '—')}</dd></div>${c.company ? `<div><dt>Company</dt><dd>${esc(c.company)}</dd></div>` : ''}</dl>
    <h3 class="sec-title">Vehicles</h3>
    ${vehicles.length ? `<div class="veh-list">${vehicles.map(v => `<div class="veh">${icon('car')}<div><b>${esc(v.name)}</b><small>${esc([v.color, v.type, v.vin && 'VIN ' + v.vin].filter(Boolean).join(' · ')) || '&nbsp;'}</small>
      ${v.services.length ? `<ul>${v.services.sort((a, b) => b.date.localeCompare(a.date)).map(x => `<li>${dateLabel(x.date, { month: 'short', day: 'numeric', year: 'numeric' })} · ${esc(x.text)}${x.done ? '' : ' <em>(scheduled)</em>'}</li>`).join('')}</ul>` : ''}</div></div>`).join('')}</div>` : '<p class="muted">No vehicles on file yet.</p>'}
    <h3 class="sec-title">Appointments & invoices</h3>
    ${bookings.length ? `<div class="rows">${bookings.sort((a, b) => b.appointment_date.localeCompare(a.appointment_date)).map(b => { const st = apptStatus(b), t = bookingTotals(b); return `<div class="row-item">
      <button data-appt="${b.id}"><span><b>${esc(b.service)}</b><small>${dateLabel(b.appointment_date, { month: 'short', day: 'numeric', year: 'numeric' })} ${timeLabel(b.appointment_time)} · ${esc(vehicleOf(b))}</small></span>${badge(STATUS[st].label, STATUS[st].tone)}</button>
      ${st !== 'cancelled' ? `<button class="row-sub" data-inv="${b.id}">${icon('receipt')}${invoiceNo(b)} · ${money(t.total || b.quoted_price)}${t.balance > 0 && st === 'completed' ? ` · <span class="hot">${money(t.balance)} due</span>` : ''}</button>` : ''}</div>`; }).join('')}</div>` : '<p class="muted">No appointments yet.</p>'}
    ${quotes.length ? `<h3 class="sec-title">Quotes</h3><div class="rows">${quotes.map(q => `<div class="row-item"><button data-quote="${q.id}"><span><b>${quoteNo(q)} · ${esc(q.service)}</b><small>${ago(q.created_at)} · ${money(q.accepted_amount || q.amount)}</small></span>${badge(...(QUOTE_STATUS[q.status] ? [QUOTE_STATUS[q.status][0], QUOTE_STATUS[q.status][1]] : [q.status]))}</button></div>`).join('')}</div>` : ''}
    ${warranties.length ? `<h3 class="sec-title">Warranties</h3><div class="rows">${warranties.map(w => `<div class="row-item"><button data-war="${w.id}"><span><b>${esc([w.film_brand, w.film_package, w.shade].filter(Boolean).join(' '))}</b><small>${esc(vehicleOf(w))} · installed ${dateLabel(w.installation_date, { month: 'short', day: 'numeric', year: 'numeric' })}</small></span>${badge(w.warranty_status || 'active', 'green')}</button></div>`).join('')}</div>` : ''}
    <div class="danger-zone"><button class="btn ghost sm" data-a="edit">${icon('edit')}Edit contact</button><button class="btn ghost sm" data-a="merge">Merge duplicate…</button></div>` });
  s.$('[data-a=book]').onclick = () => { s.close(); newAppointmentSheet({ prefill: { first_name: c.first_name, last_name: c.last_name, phone: c.phone, email: c.email, ...(bookings[0] ? { vehicle_year: bookings[0].vehicle_year, vehicle_make: bookings[0].vehicle_make, vehicle_model: bookings[0].vehicle_model, vehicle_type: bookings[0].vehicle_type, vehicle_color: bookings[0].vehicle_color, vin: bookings[0].vin } : {}) } }); };
  s.$('[data-a=quote]').onclick = () => { s.close(); newQuoteSheet({ customerId: c.id }); };
  s.$('[data-a=ref]').onclick = () => { s.close(); setTimeout(() => shareReferral(c.id), 270); };
  s.$('[data-a=edit]').onclick = () => { s.close(); editCustomerSheet(c); };
  s.$('[data-a=merge]').onclick = () => { s.close(); mergeSheet(c); };
  s.$$('[data-appt]').forEach(b => b.onclick = () => { s.close(); openAppointment(b.dataset.appt); });
  s.$$('[data-inv]').forEach(b => b.onclick = () => { s.close(); openInvoice(b.dataset.inv); });
  s.$$('[data-quote]').forEach(b => b.onclick = () => { s.close(); openQuote(b.dataset.quote); });
  s.$$('[data-war]').forEach(b => b.onclick = () => { s.close(); openWarranty(b.dataset.war); });
}

const contactForm = (c = {}) => `<form class="stack" id="cf">
  <div class="grid-2"><label class="field"><span>First name *</span><input name="first_name" required value="${esc(c.first_name || '')}" autofocus></label>
  <label class="field"><span>Last name</span><input name="last_name" value="${esc(c.last_name || '')}"></label></div>
  <div class="grid-2"><label class="field"><span>Mobile *</span><input name="phone" type="tel" required value="${esc(c.phone || '')}"></label>
  <label class="field"><span>Email</span><input name="email" type="email" value="${esc(c.email || '')}"></label></div>
  <div class="grid-2"><label class="field"><span>Company</span><input name="company" value="${esc(c.company || '')}"></label>
  <label class="field"><span>Lead source</span><input name="lead_source" list="emx-src" value="${esc(c.lead_source || '')}"><datalist id="emx-src">${['Website', 'Google', 'Instagram', 'Facebook', 'TikTok', 'Referral', 'Repeat customer', 'Dealership', 'Walk-in'].map(x => `<option value="${x}">`).join('')}</datalist></label></div></form>`;
function validContact(f) {
  if (!f.first_name) throw new Error('First name is required.');
  if (String(f.phone).replace(/\D/g, '').length < 10) throw new Error('Enter a 10-digit mobile number.');
}
export function newCustomerSheet() {
  const s = sheet({ title: 'New customer', body: contactForm(), foot: '<button class="btn ghost" data-x>Cancel</button><button class="btn primary" data-save>Save customer</button>' });
  s.$('[data-x]').onclick = () => s.close();
  s.$('[data-save]').onclick = e => busy(e.currentTarget, async () => {
    const f = formData(s.$('#cf')); validContact(f);
    const dup = store.customers.find(c => String(c.phone).replace(/\D/g, '').slice(-10) === f.phone.replace(/\D/g, '').slice(-10));
    if (dup && !await confirmBox(`${fullName(dup)} already has this number. Create another customer anyway?`, { ok: 'Create anyway' })) { s.close(); return openCustomer(dup.id); }
    const c = await insert('customers', { first_name: f.first_name, last_name: f.last_name || '', phone: f.phone, email: nul(f.email), company: nul(f.company), lead_source: nul(f.lead_source) });
    s.close(); toast('Customer added'); setTimeout(() => openCustomer(c.id), 280);
  });
}
function editCustomerSheet(c) {
  const s = sheet({ title: 'Edit contact', body: contactForm(c), foot: '<button class="btn ghost" data-x>Cancel</button><button class="btn primary" data-save>Save</button>' });
  s.$('[data-x]').onclick = () => s.close();
  s.$('[data-save]').onclick = e => busy(e.currentTarget, async () => {
    const f = formData(s.$('#cf')); validContact(f);
    await update('customers', c.id, { first_name: f.first_name, last_name: f.last_name || '', phone: f.phone, company: nul(f.company), lead_source: nul(f.lead_source), updated_at: new Date().toISOString() });
    if ((f.email || '') !== (c.email || '')) { await rpc('owner_update_customer_email', { p_customer_id: c.id, p_email: f.email || null }); await refetch('customers', c.id); }
    s.close(); toast('Contact saved'); setTimeout(() => openCustomer(c.id), 280);
  });
}
function mergeSheet(keep) {
  const digits = v => String(v || '').replace(/\D/g, '');
  const likely = store.customers.filter(x => x.id !== keep.id && ((digits(x.phone).slice(-10) && digits(x.phone).slice(-10) === digits(keep.phone).slice(-10)) || (x.email && keep.email && x.email.toLowerCase() === keep.email.toLowerCase()) || fullName(x).toLowerCase() === fullName(keep).toLowerCase()));
  const others = store.customers.filter(x => x.id !== keep.id && !likely.includes(x)).sort((a, b) => fullName(a).localeCompare(fullName(b)));
  const opt = x => `<option value="${x.id}">${esc(fullName(x))} · ${esc(phoneFmt(x.phone))}</option>`;
  const s = sheet({ title: 'Merge duplicate', body: `<p class="lead-text">Move every appointment, quote, invoice and warranty from the duplicate into <b>${esc(fullName(keep))}</b>, then remove the duplicate.</p>
    <label class="field"><span>Duplicate customer</span><select id="dup">${likely.length ? `<optgroup label="Likely duplicates">${likely.map(opt).join('')}</optgroup>` : ''}<optgroup label="Everyone else">${others.map(opt).join('')}</optgroup></select></label>`,
    foot: '<button class="btn ghost" data-x>Cancel</button><button class="btn danger" data-go>Merge</button>' });
  s.$('[data-x]').onclick = () => s.close();
  s.$('[data-go]').onclick = e => busy(e.currentTarget, async () => {
    const dup = byId('customers', s.$('#dup').value);
    if (!dup || !await confirmBox(`Merge ${fullName(dup)} into ${fullName(keep)}? This can't be undone.`, { ok: 'Merge', danger: true })) return;
    await invoke('merge-customers', { keep_id: keep.id, merge_id: dup.id });
    await loadAll(); s.close(); toast('Customers merged'); setTimeout(() => openCustomer(keep.id), 280);
  });
}
