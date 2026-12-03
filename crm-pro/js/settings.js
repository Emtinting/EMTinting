// Settings: business profile, booking days, live price list (feeds the website instant quote), service catalog, blocked dates, review link, data export.
import { db, store, esc, icon, money, settings, update, insert, remove, toast, busy, formData, confirmBox, onChange, dateLabel, todayYmd, customerOf, fullName, bookingValue } from './core.js';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const REVIEW_KEY = 'emx_review_url';
const getReview = () => { try { return localStorage.getItem(REVIEW_KEY) || ''; } catch (e) { return ''; } };

export default {
  render(el) {
    let dirty = false;
    const draw = () => {
      if (dirty) return; // don't wipe unsaved edits when data refreshes
      const st = settings(), days = (st.booking_days || []).map(Number);
      const types = [...new Set(store.tint_pricing.map(p => p.vehicle_type))], covs = [...new Set(store.tint_pricing.map(p => p.coverage))], films = [...new Set(store.tint_pricing.map(p => p.film_package))];
      const price = (t, c, f) => store.tint_pricing.find(p => p.vehicle_type === t && p.coverage === c && p.film_package === f);
      el.innerHTML = `<div class="page settings">
        <section class="panel"><header><h3>Business</h3></header><form id="biz" class="stack">
          <div class="grid-3"><label class="field"><span>Business name</span><input name="business_name" value="${esc(st.business_name)}" required></label>
          <label class="field"><span>Phone</span><input name="business_phone" value="${esc(st.business_phone)}" required></label>
          <label class="field"><span>Email</span><input name="business_email" type="email" value="${esc(st.business_email)}" required></label></div>
          <div class="grid-2"><label class="field"><span>Default appointment time</span><input name="appointment_time" type="time" value="${esc(String(st.appointment_time).slice(0, 5))}"></label>
          <label class="field"><span>Time zone</span><input name="timezone" value="${esc(st.timezone)}"></label></div>
          <div class="field"><span>Days customers can book online</span><div class="chips">${DAYS.map((d, i) => `<label class="chip-check"><input type="checkbox" name="day" value="${i}" ${days.includes(i) ? 'checked' : ''}><span>${d}</span></label>`).join('')}</div></div>
          <div class="row-actions"><button class="btn primary" data-save-biz>Save business settings</button></div></form></section>

        <section class="panel"><header><h3>Price list</h3><small class="muted">Feeds the website instant quote, the AI assistant and lead values</small></header>
          ${covs.map(c => `<h4 class="sub-h">${esc(c)}</h4><div class="price-grid" style="--cols:${films.length}"><span></span>${films.map(f => `<b>${esc(f)}</b>`).join('')}
            ${types.map(t => `<span>${esc(t)}</span>${films.map(f => { const p = price(t, c, f); return p ? `<label class="price-cell${p.active === false ? ' off' : ''}"><i>$</i><input type="number" min="0" step="1" data-price="${p.id}" value="${Number(p.price)}" aria-label="${esc(`${t} ${c} ${f}`)}"></label>` : '<span class="muted">—</span>'; }).join('')}`).join('')}</div>`).join('')
          || '<p class="empty sm">No prices yet.</p>'}
          <div class="row-actions"><button class="btn primary" data-save-prices disabled>Save prices</button></div></section>

        <section class="panel"><header><h3>Service catalog</h3><small class="muted">Quick-pick services for appointments and invoices</small></header>
          <div class="rows">${store.service_catalog.map(s => `<div class="row-item svc${s.active ? '' : ' off'}"><div class="row-static">
            <span><b>${esc(s.name)}</b><small>${esc(s.film_package || 'Any film')}${Number(s.default_price) ? ' · ' + money(s.default_price, Number(s.default_price) % 1 !== 0) + (String(s.name).startsWith('Architectural · ') ? '/sq ft' : '') : ''}</small></span>
            <span class="row-actions"><button class="btn ghost sm" data-toggle="${s.id}">${s.active ? 'Hide' : 'Show'}</button><button class="icon-btn sm" data-del-svc="${s.id}" aria-label="Delete ${esc(s.name)}">${icon('trash')}</button></span></div></div>`).join('')}</div>
          <form id="svc" class="grid-4 mt"><label class="field"><span>New service</span><input name="name" required placeholder="Sunroof tint"></label>
            <label class="field"><span>Film</span><input name="film_package" placeholder="Optional"></label>
            <label class="field"><span>Default price</span><input name="default_price" type="number" min="0" step="1" value="0"></label>
            <button class="btn ghost self-end" data-add-svc>${icon('plus')}Add</button></form></section>

        <section class="panel"><header><h3>Blocked dates</h3><small class="muted">Customers can't book these days online</small></header>
          <div class="chips">${store.blocked_dates.filter(d => d.appointment_date >= todayYmd()).map(d => `<span class="chip">${dateLabel(d.appointment_date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}${d.reason ? ' · ' + esc(d.reason) : ''}<button data-unblock="${d.appointment_date}" aria-label="Unblock">${icon('x')}</button></span>`).join('') || '<p class="muted">No upcoming blocked dates.</p>'}</div>
          <form id="blk" class="grid-3 mt"><label class="field"><span>Date</span><input name="appointment_date" type="date" min="${todayYmd()}" required></label>
            <label class="field"><span>Reason</span><input name="reason" placeholder="Holiday, vacation…"></label><button class="btn ghost self-end" data-block>${icon('plus')}Block date</button></form></section>

        <section class="panel"><header><h3>Reviews</h3></header><form id="rev" class="grid-3">
          <label class="field span-2"><span>Google review link</span><input name="url" type="url" value="${esc(getReview())}" placeholder="https://g.page/r/…/review"></label>
          <button class="btn ghost self-end" data-save-rev>Save link</button></form>
          <p class="hint">Used by "Request review" on completed appointments. Find it in Google Business Profile → Ask for reviews.</p></section>

        <section class="panel"><header><h3>Your data</h3></header>
          <p class="muted">Download a spreadsheet copy any time.</p>
          <div class="row-actions"><button class="btn ghost" data-export="customers">${icon('users')}Customers CSV</button><button class="btn ghost" data-export="bookings">${icon('calendar')}Appointments CSV</button><a class="btn ghost" href="/crm-classic.html">${icon('external')}Open classic CRM</a></div></section>
      </div>`;
      wire();
    };
    const wire = () => {
      const q = s => el.querySelector(s);
      q('[data-save-biz]').onclick = e => { e.preventDefault(); const form = q('#biz'); if (!form.reportValidity()) return;
        busy(e.currentTarget, async () => { const f = formData(form); const days = [...form.querySelectorAll('[name=day]:checked')].map(x => Number(x.value));
          if (!days.length) throw new Error('Pick at least one booking day.');
          await update('crm_settings', settings().id ?? 1, { business_name: f.business_name, business_phone: f.business_phone, business_email: f.business_email,
            appointment_time: f.appointment_time + ':00', timezone: f.timezone || 'America/Chicago', booking_days: days, updated_at: new Date().toISOString() }); }, 'Settings saved'); };
      const saveP = q('[data-save-prices]');
      el.querySelectorAll('[data-price]').forEach(i => i.oninput = () => { dirty = true; saveP.disabled = false; i.closest('.price-cell').classList.add('changed'); });
      saveP.onclick = () => busy(saveP, async () => {
        const changed = [...el.querySelectorAll('.price-cell.changed input')];
        for (const i of changed) { const v = Number(i.value); if (!(v >= 0)) throw new Error('Prices must be numbers.'); }
        for (const i of changed) await update('tint_pricing', i.dataset.price, { price: Number(i.value), updated_at: new Date().toISOString() });
        dirty = false; draw();
      }, 'Prices saved — the website quote uses them now');
      el.querySelectorAll('[data-toggle]').forEach(b => b.onclick = () => busy(b, async () => { const s = store.service_catalog.find(x => x.id === b.dataset.toggle); await update('service_catalog', s.id, { active: !s.active, updated_at: new Date().toISOString() }); }));
      el.querySelectorAll('[data-del-svc]').forEach(b => b.onclick = async () => { if (!await confirmBox('Delete this service from the catalog? Past appointments are not affected.', { ok: 'Delete', danger: true })) return; busy(b, () => remove('service_catalog', b.dataset.delSvc), 'Service deleted'); });
      q('[data-add-svc]').onclick = e => { e.preventDefault(); const form = q('#svc'); if (!form.reportValidity()) return;
        busy(e.currentTarget, async () => { const f = formData(form); await insert('service_catalog', { name: f.name, film_package: f.film_package || null, default_price: Number(f.default_price) || 0, active: true,
          sort_order: Math.max(0, ...store.service_catalog.map(s => s.sort_order || 0)) + 10 }); }, 'Service added'); };
      q('[data-block]').onclick = e => { e.preventDefault(); const form = q('#blk'); if (!form.reportValidity()) return;
        busy(e.currentTarget, async () => { const f = formData(form);
          if (store.bookings.some(b => b.appointment_date === f.appointment_date && b.status === 'booked') && !await confirmBox('You already have appointments that day. Block new online bookings anyway?', { ok: 'Block date' })) return;
          const { data, error } = await db.from('blocked_dates').insert({ appointment_date: f.appointment_date, reason: f.reason || null }).select().single();
          if (error) throw new Error(/duplicate/i.test(error.message) ? 'That date is already blocked.' : error.message);
          store.blocked_dates.push(data); draw(); toast('Date blocked'); }); };
      el.querySelectorAll('[data-unblock]').forEach(b => b.onclick = () => busy(b, async () => {
        const { error } = await db.from('blocked_dates').delete().eq('appointment_date', b.dataset.unblock); if (error) throw new Error(error.message);
        store.blocked_dates = store.blocked_dates.filter(d => d.appointment_date !== b.dataset.unblock); draw(); }, 'Date unblocked'));
      q('[data-save-rev]').onclick = e => { e.preventDefault(); const form = q('#rev'); if (!form.reportValidity()) return;
        try { localStorage.setItem(REVIEW_KEY, formData(form).url); toast('Review link saved'); } catch (err) { toast('Could not save on this device', 'err'); } };
      el.querySelectorAll('[data-export]').forEach(b => b.onclick = () => exportCsv(b.dataset.export));
    };
    draw();
    return onChange(draw);
  }
};

function exportCsv(kind) {
  const rows = kind === 'customers'
    ? [['First name', 'Last name', 'Phone', 'Email', 'Vehicle', 'Customer since'], ...store.customers.map(c => [c.first_name, c.last_name, c.phone, c.email, [c.vehicle_year, c.vehicle_make, c.vehicle_model].filter(Boolean).join(' '), String(c.created_at).slice(0, 10)])]
    : [['Date', 'Time', 'Customer', 'Phone', 'Service', 'Vehicle', 'Status', 'Total'], ...store.bookings.map(b => { const c = customerOf(b); return [b.appointment_date, b.appointment_time, fullName(c), c?.phone, b.service, [b.vehicle_year, b.vehicle_make, b.vehicle_model].filter(Boolean).join(' '), b.status, bookingValue(b)]; })];
  const csv = rows.map(r => r.map(v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `em-tinting-${kind}-${todayYmd()}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
