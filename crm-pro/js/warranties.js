// Digital warranty certificates: list, create from a completed job, printable certificate, email via send-warranty.
import { store, byId, esc, icon, ago, fullName, customerOf, sheet, toast, busy, insert, update, invoke, refetch, dateLabel, badge, settings, formData, nul,
  logActivity, todayYmd, onChange, phoneFmt, confirmBox } from './core.js';

const vehicle = w => [w.vehicle_year, w.vehicle_make, w.vehicle_model].filter(Boolean).join(' ');
const certNo = w => 'W-' + w.id.slice(0, 8).toUpperCase();
const STATUS_TONE = { active: 'green', void: 'muted', claimed: 'amber' };

export default {
  render(el) {
    const ui = { q: '' };
    const draw = () => {
      const q = ui.q.toLowerCase();
      const list = store.warranties.filter(w => !q || `${fullName(customerOf(w))} ${vehicle(w)} ${w.vin || ''} ${certNo(w)}`.toLowerCase().includes(q))
        .sort((a, b) => String(b.installation_date).localeCompare(a.installation_date));
      const pending = store.bookings.filter(b => b.status === 'completed' && !store.warranties.some(w => w.booking_id === b.id));
      el.innerHTML = `<div class="page">
        <div class="stat-row"><div><small>Active warranties</small><b>${store.warranties.filter(w => w.warranty_status === 'active').length}</b></div>
          <div><small>Emailed</small><b>${store.warranties.filter(w => w.warranty_emailed_at).length}</b></div>
          <div><small>Completed jobs without one</small><b class="${pending.length ? 'hot' : ''}">${pending.length}</b></div></div>
        ${pending.length ? `<div class="callout"><b>${pending.length} completed job${pending.length > 1 ? 's' : ''} without a warranty</b><div class="chips">${pending.slice(0, 6).map(b => `<button class="chip" data-new="${b.id}">${icon('plus')}${esc(fullName(customerOf(b)))} · ${dateLabel(b.appointment_date, { month: 'short', day: 'numeric' })}</button>`).join('')}</div></div>` : ''}
        <div class="list-tools"><label class="search-in">${icon('search')}<input type="search" placeholder="Search name, vehicle, VIN…" value="${esc(ui.q)}"></label></div>
        <div class="table-card"><table class="tbl"><thead><tr><th>Certificate</th><th class="hide-sm">Film</th><th>Status</th></tr></thead><tbody>
        ${list.map(w => `<tr data-id="${w.id}" tabindex="0"><td><div class="who"><span><b>${esc(fullName(customerOf(w)))}</b><small>${certNo(w)} · ${esc(vehicle(w))} · ${dateLabel(w.installation_date, { month: 'short', day: 'numeric', year: 'numeric' })}</small></span></div></td>
          <td class="hide-sm">${esc([w.film_brand, w.film_package, w.shade].filter(Boolean).join(' · '))}</td>
          <td>${badge(w.warranty_status, STATUS_TONE[w.warranty_status] || 'muted')}${w.warranty_emailed_at ? ` <small class="muted">emailed</small>` : ''}</td></tr>`).join('')
          || '<tr><td colspan="3"><div class="empty sm">No warranties found.</div></td></tr>'}</tbody></table></div></div>`;
      const inp = el.querySelector('.search-in input');
      inp.oninput = () => { ui.q = inp.value; const pos = inp.selectionStart; draw(); const n = el.querySelector('.search-in input'); n.focus(); n.setSelectionRange(pos, pos); };
      el.querySelectorAll('[data-new]').forEach(b => b.onclick = () => newWarrantySheet(b.dataset.new));
      el.querySelectorAll('tr[data-id]').forEach(r => r.onclick = () => openWarranty(r.dataset.id));
    };
    draw(); return onChange(draw);
  }
};

export function openWarranty(id) {
  const w = byId('warranties', id); if (!w) return toast('Warranty not found', 'err');
  const c = customerOf(w);
  const row = (k, v) => v ? `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>` : '';
  const s = sheet({ title: certNo(w), sub: `${badge(w.warranty_status, STATUS_TONE[w.warranty_status] || 'muted')} <span class="muted">${esc(fullName(c))}</span>`, body: `
    ${w.warranty_email_error ? `<p class="warn">Last email failed: ${esc(w.warranty_email_error)}</p>` : ''}
    <dl class="kv">${row('Customer', fullName(c))}${row('Phone', phoneFmt(c?.phone))}${row('Email', c?.email)}
      ${row('Vehicle', vehicle(w))}${row('VIN', w.vin)}${row('Film', [w.film_brand, w.film_package].filter(Boolean).join(' '))}${row('Shade', w.shade)}${row('Coverage', w.coverage)}
      ${row('Installed', dateLabel(w.installation_date, { month: 'long', day: 'numeric', year: 'numeric' }))}${row('Warranty', w.warranty_type)}${row('Roll #', w.film_roll_number)}
      ${row('Emailed', w.warranty_emailed_at ? ago(w.warranty_emailed_at) : '')}${row('Notes', w.notes)}</dl>
    <div class="action-grid">
      ${c?.email ? `<button class="act primary" data-a="send">${icon('send')}<span>${w.warranty_emailed_at ? 'Resend to customer' : 'Email to customer'}</span></button>` : ''}
      <button class="act" data-a="print">${icon('printer')}<span>Print certificate</span></button>
      <button class="act" data-a="edit">${icon('edit')}<span>Edit</span></button>
      ${w.warranty_status === 'active' ? `<button class="act" data-a="void">${icon('x')}<span>Void</span></button>` : `<button class="act" data-a="activate">${icon('check')}<span>Reactivate</span></button>`}
      ${w.booking_id ? `<button class="act" data-a="appt">${icon('calendar')}<span>Open job</span></button>` : ''}
    </div>` });
  const on = (a, fn) => { const b = s.$(`[data-a=${a}]`); if (b) b.onclick = () => fn(b); };
  on('send', b => busy(b, async () => { await invoke('send-warranty', { warranty_id: w.id }); await refetch('warranties', w.id); s.close(); setTimeout(() => openWarranty(w.id), 270); }, `Warranty emailed to ${c?.email}`));
  on('print', () => printCertificate(w));
  on('edit', () => { s.close(); setTimeout(() => warrantyForm({ warranty: w }), 270); });
  on('void', async b => { if (!await confirmBox('Void this warranty certificate?', { ok: 'Void', danger: true })) return;
    busy(b, async () => { await update('warranties', w.id, { warranty_status: 'void', updated_at: new Date().toISOString() }); s.close(); }, 'Warranty voided'); });
  on('activate', b => busy(b, async () => { await update('warranties', w.id, { warranty_status: 'active', updated_at: new Date().toISOString() }); s.close(); }, 'Warranty reactivated'));
  on('appt', async () => { s.close(); const { openAppointment } = await import('./appointment.js'); openAppointment(w.booking_id); });
}

export function newWarrantySheet(bookingId) {
  const b = byId('bookings', bookingId);
  const existing = b && store.warranties.find(w => w.booking_id === b.id);
  if (existing) return openWarranty(existing.id);
  warrantyForm({ booking: b });
}

function warrantyForm({ warranty = null, booking = null }) {
  const w = warranty || {}, b = booking || {};
  const c = customerOf(warranty || booking);
  if (!c) return toast('This job has no customer attached.', 'err');
  const v = k => esc(w[k] ?? '');
  const st = settings();
  const s = sheet({ title: warranty ? 'Edit warranty' : 'New warranty certificate', sub: esc(fullName(c)), body: `<form id="wf" class="stack">
    <div class="grid-3"><label class="field"><span>Year</span><input name="vehicle_year" value="${esc(w.vehicle_year ?? b.vehicle_year ?? '')}"></label>
      <label class="field"><span>Make</span><input name="vehicle_make" value="${esc(w.vehicle_make ?? b.vehicle_make ?? '')}"></label>
      <label class="field"><span>Model</span><input name="vehicle_model" value="${esc(w.vehicle_model ?? b.vehicle_model ?? '')}"></label></div>
    <label class="field"><span>VIN</span><input name="vin" value="${esc(w.vin ?? b.vin ?? '')}" autocapitalize="characters"></label>
    <div class="grid-3"><label class="field"><span>Film brand</span><input name="film_brand" value="${esc(w.film_brand ?? 'HITEK')}"></label>
      <label class="field"><span>Film</span><input name="film_package" list="emx-wfilm" value="${esc(w.film_package ?? b.tint_package ?? '')}"><datalist id="emx-wfilm"><option value="Carbon"><option value="Ceramic IR"><option value="Ceramic Plus"><option value="PPF"></datalist></label>
      <label class="field"><span>Shade</span><input name="shade" value="${esc(w.shade ?? b.preferred_shade ?? '')}"></label></div>
    <div class="grid-2"><label class="field"><span>Coverage</span><input name="coverage" value="${esc(w.coverage ?? b.service ?? '')}"></label>
      <label class="field"><span>Install date *</span><input name="installation_date" type="date" required value="${esc(w.installation_date ?? b.appointment_date ?? todayYmd())}"></label></div>
    <div class="grid-2"><label class="field"><span>Warranty type</span><input name="warranty_type" value="${esc(w.warranty_type ?? 'Manufacturer / installation warranty')}"></label>
      <label class="field"><span>Film roll #</span><input name="film_roll_number" value="${v('film_roll_number')}"></label></div>
    <div class="grid-3"><label class="field"><span>City</span><input name="customer_city" value="${esc(w.customer_city ?? 'Houston')}"></label>
      <label class="field"><span>State</span><input name="customer_state" value="${esc(w.customer_state ?? 'TX')}"></label>
      <label class="field"><span>ZIP</span><input name="customer_zip" value="${v('customer_zip')}" inputmode="numeric"></label></div>
    <label class="field"><span>Notes</span><textarea name="notes" rows="2">${v('notes')}</textarea></label>
    ${!warranty && c.email ? `<label class="check"><input type="checkbox" name="send" checked><span>Email the certificate to ${esc(c.email)}</span></label>` : ''}
  </form>`, foot: `<button class="btn ghost" data-x>Cancel</button><button class="btn primary" data-save>${warranty ? 'Save' : 'Create warranty'}</button>` });
  s.$('[data-x]').onclick = () => s.close();
  s.$('[data-save]').onclick = e => busy(e.currentTarget, async () => {
    const form = s.$('#wf'); if (!form.reportValidity()) return;
    const f = formData(form); const send = !!f.send; delete f.send;
    for (const k of Object.keys(f)) f[k] = nul(f[k]);
    let row;
    if (warranty) row = await update('warranties', warranty.id, { ...f, updated_at: new Date().toISOString() });
    else {
      row = await insert('warranties', { ...f, customer_id: c.id, booking_id: booking?.id || null, job_id: store.jobs.find(j => j.booking_id === booking?.id)?.id || null,
        dealer_name: st.business_name, dealer_email: st.business_email, dealer_phone: st.business_phone, warranty_status: 'active' });
      const job = store.jobs.find(j => j.booking_id === booking?.id);
      if (job) await update('jobs', job.id, { warranty_created_at: new Date().toISOString() }).catch(() => {});
      await logActivity('warranty', `Warranty ${certNo(row)} created`, { customer_id: c.id, booking_id: booking?.id || null });
      if (send) { try { await invoke('send-warranty', { warranty_id: row.id }); await refetch('warranties', row.id); toast('Warranty emailed to ' + c.email); } catch (err) { toast('Saved, but the email failed: ' + err.message, 'err'); } }
    }
    s.close(); setTimeout(() => openWarranty(row.id), 270);
  }, warranty ? 'Warranty updated' : 'Warranty created');
}

export function printCertificate(w) {
  const c = customerOf(w), st = settings();
  const win = window.open('', '_blank'); if (!win) return toast('Allow pop-ups to print the certificate.', 'err');
  const r = (k, v) => v ? `<tr><th>${k}</th><td>${esc(v)}</td></tr>` : '';
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${certNo(w)} Warranty</title><style>
    @page{size:letter;margin:.5in}body{font:14px/1.5 Georgia,'Times New Roman',serif;color:#111;margin:0}
    .cert{border:2px solid #111;outline:1px solid #c8102e;outline-offset:-10px;padding:48px 56px;min-height:9in;box-sizing:border-box;position:relative}
    .head{text-align:center;border-bottom:1px solid #ddd;padding-bottom:20px}.logo{background:#0b0b0d;display:inline-block;padding:12px 18px;border-radius:8px}
    h1{font-size:30px;letter-spacing:.08em;text-transform:uppercase;margin:18px 0 4px}h1+p{color:#c8102e;letter-spacing:.2em;font:600 12px Arial,sans-serif;text-transform:uppercase;margin:0}
    .who{text-align:center;margin:28px 0}.who small{font:12px Arial,sans-serif;color:#666;letter-spacing:.12em;text-transform:uppercase}.who b{display:block;font-size:26px;margin-top:4px}
    table{width:100%;border-collapse:collapse;font-family:Arial,sans-serif;font-size:13px}th,td{text-align:left;padding:9px 6px;border-bottom:1px solid #eee}th{color:#666;width:36%;font-weight:600}
    .foot{display:flex;justify-content:space-between;margin-top:48px;font-family:Arial,sans-serif;font-size:12px;color:#444}.sig{border-top:1px solid #111;width:220px;padding-top:6px}
    .no{position:absolute;top:18px;right:24px;font:600 11px Arial,sans-serif;color:#888}</style></head><body><div class="cert"><span class="no">${certNo(w)}</span>
    <div class="head"><span class="logo"><img src="${location.origin}/media/em-logo-white.webp" height="54" alt="${esc(st.business_name)}"></span><h1>Certificate of Warranty</h1><p>${esc(w.film_brand || '')} ${esc(w.film_package || 'Window Film')}</p></div>
    <div class="who"><small>Issued to</small><b>${esc(fullName(c))}</b></div>
    <table>${r('Vehicle', vehicle(w))}${r('VIN', w.vin)}${r('Film', [w.film_brand, w.film_package].filter(Boolean).join(' '))}${r('Shade', w.shade)}${r('Coverage', w.coverage)}
    ${r('Installation date', dateLabel(w.installation_date, { month: 'long', day: 'numeric', year: 'numeric' }))}${r('Warranty', w.warranty_type)}${r('Film roll #', w.film_roll_number)}
    ${r('Location', [w.customer_city, w.customer_state].filter(Boolean).join(', '))}${r('Status', w.warranty_status)}</table>
    <div class="foot"><div><b>${esc(w.dealer_name || st.business_name)}</b><br>${esc(w.dealer_phone || st.business_phone)}<br>${esc(w.dealer_email || st.business_email)}</div><div class="sig">Authorized installer</div></div>
    </div><script>window.onload=()=>setTimeout(()=>print(),300)<\/script></body></html>`);
  win.document.close();
}
