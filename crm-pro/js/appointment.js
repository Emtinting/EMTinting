// Appointment drawer (details + every action) and the new/edit appointment form.
import { store, byId, customerOf, fullName, vehicleOf, esc, icon, sheet, toast, busy, update, insert, remove, invoke, logActivity,
  dateLabel, timeLabel, money, phoneFmt, telHref, smsHref, apptStatus, STATUS, badge, bookingTotals, settings, formData, nul,
  todayYmd, confirmBox, ago } from './core.js';
import { customerPicker, vehicleFields, serviceNames, FILMS } from './forms.js';
import { openInvoice } from './billing.js';
import { newWarrantySheet } from './warranties.js';
import { openCustomer } from './customers.js';

const REVIEW_KEY = 'emx_review_url';
export const reviewUrl = () => { try { return localStorage.getItem(REVIEW_KEY) || ''; } catch (e) { return ''; } };

export function openAppointment(id) {
  const b = byId('bookings', id);
  if (!b) return toast('That appointment no longer exists.', 'err');
  const c = customerOf(b), st = apptStatus(b), t = bookingTotals(b);
  const warranty = store.warranties.find(w => w.booking_id === b.id);
  const acts = store.crm_activity.filter(a => a.booking_id === b.id).map(a => ({ at: a.created_at, text: a.description }))
    .concat(store.crm_email_history.filter(e => e.booking_id === b.id).map(e => ({ at: e.sent_at, text: `Email: ${e.subject} (${e.delivery_status})` })))
    .sort((x, y) => String(y.at).localeCompare(String(x.at)));
  const row = (k, v) => v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : '';
  const s = sheet({
    title: fullName(c),
    sub: `${badge(STATUS[st].label, STATUS[st].tone)} <span class="muted">${esc(b.service)}</span>`,
    body: `
    <div class="quick">
      ${c?.phone ? `<a class="quick-btn" href="${telHref(c.phone)}">${icon('phone')}Call</a><a class="quick-btn" href="${smsHref(c.phone)}">${icon('message')}Text</a>` : ''}
      ${c?.email ? `<a class="quick-btn" href="mailto:${esc(c.email)}">${icon('mail')}Email</a>` : ''}
      <button class="quick-btn" data-a="profile">${icon('users')}Profile</button>
    </div>
    <dl class="kv">
      ${row('When', `${dateLabel(b.appointment_date, { weekday: 'long', month: 'long', day: 'numeric' })} · ${timeLabel(b.appointment_time)}`)}
      ${row('Vehicle', esc([vehicleOf(b), b.vehicle_color].filter(Boolean).join(' · ')) + (b.vin ? `<small class="mono">VIN ${esc(b.vin)}</small>` : ''))}
      ${row('Service', esc([b.service, b.tint_package, b.preferred_shade && b.preferred_shade + ' shade', b.windshield && 'windshield'].filter(Boolean).join(' · ')))}
      ${row('Phone', c?.phone ? esc(phoneFmt(c.phone)) : '')}
      ${row('Technician', esc([b.technician_1, b.technician_2].filter(Boolean).join(', ')))}
      ${row('Source', esc(b.source))}
      ${row('Notes', b.notes ? `<span class="pre">${esc(String(b.notes).replace(/\\n/g, '\n'))}</span>` : '')}
    </dl>
    <div class="money-strip">
      <div><small>Total</small><b>${money(t.total || b.quoted_price, true)}</b></div>
      <div><small>Paid</small><b>${money(t.paid, true)}</b></div>
      <div><small>Balance</small><b class="${t.balance > 0 ? 'hot' : ''}">${money(t.balance, true)}</b></div>
    </div>
    <h3 class="sec-title">Workflow</h3>
    <div class="action-grid">
      ${st === 'booked' ? `<button class="act" data-a="confirm">${icon('check')}<span>Mark confirmed</span></button>` : ''}
      ${['booked', 'confirmed'].includes(st) ? `<button class="act" data-a="checkin">${icon('car')}<span>Check in vehicle</span></button>` : ''}
      ${['booked', 'confirmed', 'in_progress'].includes(st) ? `<button class="act primary" data-a="complete">${icon('check')}<span>Complete job</span></button>` : ''}
      <button class="act" data-a="invoice">${icon('receipt')}<span>Invoice & payment</span></button>
      ${st === 'completed' ? (warranty ? `<button class="act" data-a="warranty-open">${icon('shield')}<span>View warranty</span></button>` : `<button class="act" data-a="warranty">${icon('shield')}<span>Create warranty</span></button>`) : ''}
      ${st === 'completed' && c?.phone ? `<button class="act" data-a="review">${icon('star')}<span>${b.review_requested_at ? 'Review requested ' + ago(b.review_requested_at) : 'Request Google review'}</span></button>` : ''}
      <button class="act" data-a="edit">${icon('edit')}<span>Edit details</span></button>
    </div>
    ${c?.email && st !== 'cancelled' ? `<h3 class="sec-title">Email customer</h3><div class="chips">
      <button class="chip" data-mail="confirmation">Confirmation</button><button class="chip" data-mail="reminder">24h reminder</button>
      <button class="chip" data-mail="reschedule">Rescheduled</button></div>` : ''}
    <h3 class="sec-title">Activity</h3>
    <ol class="timeline">${[
      b.created_at && { at: b.created_at, text: `Booked via ${b.source || 'CRM'}` }, b.reminder_sent_at && { at: b.reminder_sent_at, text: 'Automatic reminder sent' },
      b.checked_in_at && { at: b.checked_in_at, text: 'Vehicle checked in' }, b.checked_out_at && { at: b.checked_out_at, text: 'Vehicle checked out' },
      ...acts].filter(Boolean).sort((x, y) => String(y.at).localeCompare(String(x.at))).map(a => `<li><time>${ago(a.at)}</time><span>${esc(a.text)}</span></li>`).join('') || '<li><span class="muted">No activity yet.</span></li>'}</ol>
    <div class="danger-zone">
      ${st === 'cancelled' ? `<button class="btn ghost sm" data-a="restore">Restore appointment</button>`
      : `<button class="btn ghost sm" data-a="noshow">Mark no-show</button><button class="btn ghost sm" data-a="cancel">Cancel appointment</button>`}
      <button class="btn ghost sm danger-text" data-a="delete">Delete</button>
    </div>`
  });
  const reopen = () => { s.close(); setTimeout(() => openAppointment(id), 270); };
  const act = (sel, fn) => { const el = s.$(sel); if (el) el.onclick = e => fn(e.currentTarget); };
  act('[data-a=profile]', () => { s.close(); openCustomer(b.customer_id); });
  act('[data-a=confirm]', btn => busy(btn, async () => { await update('bookings', b.id, { appointment_confirmed: true, updated_at: new Date().toISOString() }); await logActivity('appointment', 'Appointment confirmed', { booking_id: b.id, customer_id: b.customer_id }); reopen(); }, 'Marked confirmed'));
  act('[data-a=checkin]', btn => busy(btn, async () => { await update('bookings', b.id, { checked_in_at: new Date().toISOString(), updated_at: new Date().toISOString() }); reopen(); }, 'Vehicle checked in'));
  act('[data-a=complete]', btn => busy(btn, async () => {
    const now = new Date().toISOString(), total = bookingTotals(b).total || Number(b.quoted_price) || 0;
    await update('bookings', b.id, { status: 'completed', checked_out_at: now, checked_in_at: b.checked_in_at || now, total_amount: total, updated_at: now });
    const job = store.jobs.find(j => j.booking_id === b.id);
    if (job) await update('jobs', job.id, { status: 'completed', completed_at: now, total_amount: total, updated_at: now });
    else await insert('jobs', { customer_id: b.customer_id, booking_id: b.id, quote_id: b.quote_id, service: b.service, scheduled_date: b.appointment_date, scheduled_time: b.appointment_time, status: 'completed', completed_at: now, total_amount: total });
    await logActivity('appointment', 'Job completed', { booking_id: b.id, customer_id: b.customer_id });
    reopen();
  }, 'Job completed'));
  act('[data-a=invoice]', () => { s.close(); openInvoice(b.id); });
  act('[data-a=warranty]', () => { s.close(); newWarrantySheet(b.id); });
  act('[data-a=warranty-open]', () => { s.close(); import('./warranties.js').then(m => m.openWarranty(warranty.id)); });
  act('[data-a=review]', () => requestReview(b, reopen));
  act('[data-a=edit]', () => { s.close(); newAppointmentSheet({ booking: b }); });
  act('[data-a=noshow]', btn => busy(btn, async () => { await update('bookings', b.id, { no_show_at: new Date().toISOString() }); await logActivity('appointment', 'Marked no-show', { booking_id: b.id, customer_id: b.customer_id }); reopen(); }, 'Marked no-show'));
  act('[data-a=restore]', btn => busy(btn, async () => { await update('bookings', b.id, { status: 'booked', cancelled_at: null, cancellation_reason: null, no_show_at: null }); reopen(); }, 'Appointment restored'));
  act('[data-a=cancel]', () => cancelFlow(b, reopen));
  act('[data-a=delete]', async () => {
    if (!await confirmBox('Delete this appointment permanently? Cancelling keeps the history instead.', { ok: 'Delete', danger: true })) return;
    await busy(null, async () => { for (const l of store.booking_services.filter(x => x.booking_id === b.id)) await remove('booking_services', l.id); await remove('bookings', b.id); s.close(); }, 'Appointment deleted');
  });
  s.$$('[data-mail]').forEach(btn => btn.onclick = () => busy(btn, async () => {
    await invoke('send-crm-email', { mode: 'appointment', booking_id: b.id, type: btn.dataset.mail });
    btn.textContent = 'Sent ✓';
  }, `Email sent to ${c.email}`));
}

function cancelFlow(b, reopen) {
  const c = customerOf(b);
  const s = sheet({ title: 'Cancel appointment', body: `<form class="stack" id="cf">
    <label class="field"><span>Reason (optional)</span><input name="reason" placeholder="Customer rescheduling, weather…"></label>
    ${c?.email ? '<label class="check"><input type="checkbox" name="email" checked><span>Email the customer a cancellation notice</span></label>' : ''}</form>`,
    foot: '<button class="btn ghost" data-x>Back</button><button class="btn danger" data-go>Cancel appointment</button>' });
  s.$('[data-x]').onclick = () => s.close();
  s.$('[data-go]').onclick = e => busy(e.currentTarget, async () => {
    const f = formData(s.$('#cf'));
    await update('bookings', b.id, { status: 'cancelled', cancelled_at: new Date().toISOString(), cancellation_reason: nul(f.reason) });
    await logActivity('appointment', 'Cancelled' + (f.reason ? ': ' + f.reason : ''), { booking_id: b.id, customer_id: b.customer_id });
    if (f.email) await invoke('send-crm-email', { mode: 'appointment', booking_id: b.id, type: 'cancellation' }).catch(err => toast('Cancelled, but the email failed: ' + err.message, 'err'));
    s.close(); reopen();
  }, 'Appointment cancelled');
}

export function requestReview(b, after) {
  const c = customerOf(b);
  const s = sheet({ title: 'Request a Google review', body: `<form class="stack" id="rv">
    <label class="field"><span>Your Google review link</span><input name="url" type="url" required value="${esc(reviewUrl())}" placeholder="https://g.page/r/…/review">
      <small class="hint">Google Business Profile → Ask for reviews → copy link. Saved on this device.</small></label>
    <label class="field"><span>Message</span><textarea name="msg" rows="4">Hi ${esc(c?.first_name || '')}, thanks for choosing ${esc(settings().business_name)}! If you're happy with your ${esc(b.service)}, a quick Google review would mean a lot: </textarea></label>
    </form>`, foot: '<button class="btn primary block" data-go>' + icon('message') + 'Open text message</button>' });
  s.$('[data-go]').onclick = async e => {
    const f = formData(s.$('#rv'));
    if (!/^https:\/\//.test(f.url)) return toast('Paste your Google review link first.', 'err');
    try { localStorage.setItem(REVIEW_KEY, f.url); } catch (err) { /* ignore */ }
    window.location.href = smsHref(c.phone, f.msg + f.url);
    await busy(e.currentTarget, async () => {
      await update('bookings', b.id, { review_requested_at: new Date().toISOString() });
      const job = store.jobs.find(j => j.booking_id === b.id); if (job) await update('jobs', job.id, { review_requested_at: new Date().toISOString() });
      await logActivity('review_request', 'Google review requested by text', { booking_id: b.id, customer_id: b.customer_id });
    });
    s.close(); if (after) after();
  };
}

// ------------------------------------------------------------------ new / edit form
export function newAppointmentSheet({ booking = null, date = null, time = null, prefill = {}, quote = null, onSaved } = {}) {
  const b = booking || {}, st = settings();
  const src = { ...prefill, ...(quote ? { vehicle_year: quote.vehicle_year, vehicle_make: quote.vehicle_make, vehicle_model: quote.vehicle_model, vehicle_type: quote.vehicle_type, service: quote.service, tint_package: quote.accepted_film_package || quote.film_package, preferred_shade: quote.preferred_shade, quoted_price: quote.accepted_amount || quote.amount } : {}), ...b };
  const services = serviceNames();
  const s = sheet({
    title: booking ? 'Edit appointment' : 'New appointment', wide: true,
    body: `<form id="af" class="stack" novalidate>
      <div id="cp"></div>
      <div class="grid-2">
        <label class="field"><span>Date *</span><input name="appointment_date" type="date" required value="${esc(src.appointment_date || date || todayYmd())}"></label>
        <label class="field"><span>Time *</span><input name="appointment_time" type="time" step="900" required value="${esc(String(src.appointment_time || time || st.appointment_time || '18:00').slice(0, 5))}"></label>
      </div>
      <p class="warn" id="blocked" hidden></p>
      <label class="field"><span>Service *</span><input name="service" list="emx-svcs" required value="${esc(src.service || '')}" placeholder="Window Tint"><datalist id="emx-svcs">${services.map(n => `<option value="${esc(n)}">`).join('')}</datalist></label>
      <div class="grid-3">
        <label class="field"><span>Film</span><select name="tint_package"><option value="">—</option>${FILMS.concat(src.tint_package && !FILMS.includes(src.tint_package) ? [src.tint_package] : []).map(f => `<option${src.tint_package === f ? ' selected' : ''}>${esc(f)}</option>`).join('')}</select></label>
        <label class="field"><span>Shade</span><input name="preferred_shade" value="${esc(src.preferred_shade || '')}" placeholder="20%"></label>
        <label class="field"><span>Price</span><input name="quoted_price" type="number" min="0" step="1" inputmode="decimal" value="${esc(src.quoted_price ?? '')}"></label>
      </div>
      <label class="check"><input type="checkbox" name="windshield" ${src.windshield ? 'checked' : ''}><span>Includes windshield</span></label>
      <h3 class="sec-title">Vehicle</h3>
      ${vehicleFields(src)}
      <div class="grid-2">
        <label class="field"><span>Technician</span><input name="technician_1" value="${esc(src.technician_1 || '')}"></label>
        <label class="field"><span>Deposit</span><input name="deposit_amount" type="number" min="0" step="1" value="${esc(src.deposit_amount || '')}"></label>
      </div>
      <label class="field"><span>Notes</span><textarea name="notes" rows="3">${esc(src.notes || '')}</textarea></label>
      ${!booking ? '<label class="check"><input type="checkbox" name="confirmed" checked><span>Customer already confirmed this time</span></label>' : ''}
    </form>`,
    foot: `<button class="btn ghost" data-x>Cancel</button><button class="btn primary" data-save>${booking ? 'Save changes' : 'Book appointment'}</button>`
  });
  const picker = customerPicker(s.$('#cp'), { selected: b.customer_id || quote?.customer_id || null, prefill });
  const form = s.$('#af'), warn = s.$('#blocked');
  const checkDate = () => {
    const d = form.appointment_date.value, blocked = store.blocked_dates.find(x => x.appointment_date === d);
    const same = store.bookings.filter(x => x.appointment_date === d && x.status !== 'cancelled' && x.id !== b.id);
    const day = d ? new Date(d + 'T12:00').getDay() : null;
    const msgs = [];
    if (blocked) msgs.push(`This date is blocked${blocked.reason ? ' (' + blocked.reason + ')' : ''}.`);
    if (day !== null && Array.isArray(st.booking_days) && !st.booking_days.includes(day)) msgs.push('You normally don’t book on this day.');
    if (same.length) msgs.push(`${same.length} other appointment${same.length > 1 ? 's' : ''} that day.`);
    warn.hidden = !msgs.length; warn.textContent = msgs.join(' ');
  };
  form.appointment_date.addEventListener('change', checkDate); checkDate();
  s.$('[data-x]').onclick = () => s.close();
  s.$('[data-save]').onclick = e => busy(e.currentTarget, async () => {
    const f = formData(form);
    if (!f.appointment_date || !f.appointment_time) throw new Error('Pick a date and time.');
    if (!f.service) throw new Error('Enter the service.');
    const customer_id = await picker.resolve();
    const row = {
      customer_id, appointment_date: f.appointment_date, appointment_time: f.appointment_time.length === 5 ? f.appointment_time + ':00' : f.appointment_time,
      service: f.service, tint_package: nul(f.tint_package), preferred_shade: nul(f.preferred_shade), quoted_price: f.quoted_price === '' ? null : Number(f.quoted_price),
      windshield: !!f.windshield, vehicle_year: nul(f.vehicle_year), vehicle_make: nul(f.vehicle_make), vehicle_model: nul(f.vehicle_model), vehicle_type: nul(f.vehicle_type),
      vehicle_color: nul(f.vehicle_color), vin: nul(f.vin), technician_1: nul(f.technician_1), deposit_amount: Number(f.deposit_amount) || 0, notes: nul(f.notes), updated_at: new Date().toISOString()
    };
    let saved;
    if (booking) {
      saved = await update('bookings', booking.id, row);
      if (booking.appointment_date !== row.appointment_date || String(booking.appointment_time).slice(0, 5) !== f.appointment_time.slice(0, 5))
        await logActivity('appointment', `Rescheduled to ${dateLabel(row.appointment_date)} ${timeLabel(row.appointment_time)}`, { booking_id: booking.id, customer_id });
    } else {
      saved = await insert('bookings', { ...row, status: 'booked', source: 'crm', appointment_confirmed: !!f.confirmed, quote_id: quote?.id || null });
      await logActivity('appointment', `Appointment booked for ${dateLabel(row.appointment_date)} ${timeLabel(row.appointment_time)}`, { booking_id: saved.id, customer_id });
      if (quote) await update('quotes', quote.id, { status: 'accepted', booked_at: new Date().toISOString(), booking_id: saved.id, accepted_at: quote.accepted_at || new Date().toISOString() }).catch(() => {});
    }
    s.close();
    toast(booking ? 'Appointment updated' : 'Appointment booked');
    if (onSaved) onSaved(saved); else setTimeout(() => openAppointment(saved.id), 280);
  });
}
