// Architectural / commercial flat-glass quoting: window takeoff -> square footage -> up to 3 film options -> proposal, send, schedule, deposit link.
// Stored on existing tables only: the quote + quote_options (via save_multi_option_quote), the full takeoff as a crm_activity row ("arch_takeoff"),
// film $/sq ft rates as service_catalog rows named "Architectural · <film>".
import { db, store, byId, esc, icon, money, fullName, customerOf, sheet, toast, busy, insert, update, rpc, refetch, settings, nul, logActivity,
  ymd, addDays, todayYmd, dateLabel, phoneFmt, quoteNo } from './core.js';
import { customerPicker } from './forms.js';

export const ARCH = 'Architectural';
export const isArch = q => q && q.quote_type === ARCH;
const RATE_PREFIX = 'Architectural · ';
const FILM_SUGGEST = ['Solar control – neutral', 'Solar control – dual reflective', 'Solar control – silver reflective', 'Low-E / insulating', 'Safety & security 4 mil',
  'Safety & security 8 mil', 'Decorative frost', 'Privacy – blackout', 'Anti-graffiti', 'UV / fade control'];
const TERMS_KEY = 'emx_arch_terms';
const DEFAULT_TERMS = 'Price includes materials, labor and cleanup. Measurements are field-verified before install; final invoice reflects actual square footage installed.\nA deposit is due to schedule; the balance is due on completion.\nQuote valid until the date shown.';
const lsGet = (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } };

const rateRows = () => store.service_catalog.filter(s => String(s.name).startsWith(RATE_PREFIX));
const rateFor = film => { const r = rateRows().find(s => s.name === RATE_PREFIX + film); return r ? Number(r.default_price) || 0 : 0; };
const r2 = n => Math.round(n * 100) / 100;
export const sqftOf = row => (Number(row.w) || 0) * (Number(row.h) || 0) / 144 * (Number(row.qty) || 0);

export function computeTakeoff(t) {
  const glass = t.rows.reduce((s, r) => s + sqftOf(r), 0);
  const billable = glass * (1 + (Number(t.waste) || 0) / 100);
  const removalSq = t.rows.filter(r => r.remove).reduce((s, r) => s + sqftOf(r), 0);
  const removal = removalSq * (Number(t.removalRate) || 0);
  const extras = t.extras.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const options = t.options.map(o => {
    const filmCost = Math.max(billable * (Number(o.rate) || 0), Number(t.minimum) || 0);
    const sub = filmCost + removal + extras, disc = Number(t.discount) || 0, tax = r2((sub - disc) * (Number(t.taxRate) || 0) / 100);
    return { ...o, filmCost: r2(filmCost), sub: r2(sub), discount: disc, tax, total: r2(Math.max(0, sub - disc + tax)) };
  });
  return { glass: r2(glass), billable: r2(billable), removalSq: r2(removalSq), removal: r2(removal), extras: r2(extras), options };
}

export function takeoffFor(quoteId) {
  const row = store.crm_activity.filter(a => a.activity_type === 'arch_takeoff' && String(a.description).startsWith('quote:' + quoteId + ' '))
    .sort((a, b) => String(b.created_at).localeCompare(a.created_at))[0];
  if (!row) return null;
  try { return JSON.parse(row.description.slice(row.description.indexOf(' ') + 1)); } catch (e) { return null; }
}

const blank = () => ({ project: '', site: '', po: '', contact: '', company: '', rows: [{ label: '', w: '', h: '', qty: 1, remove: false }], waste: 0, removalRate: '', minimum: '',
  extras: [], discount: 0, taxRate: 0, depositPct: 50, options: [{ film: '', rate: '', recommended: true }], notes: '', terms: lsGet(TERMS_KEY, DEFAULT_TERMS), valid_until: ymd(addDays(new Date(), 30)) });

// ------------------------------------------------------------------ builder
export function archQuoteSheet({ quoteId = null, customerId = null } = {}) {
  const existing = quoteId && byId('quotes', quoteId);
  const t = (existing && takeoffFor(quoteId)) || blank();
  if (existing && !takeoffFor(quoteId)) toast('No saved takeoff for this quote — starting a new one.', 'err');
  const filmList = [...new Set([...rateRows().map(r => r.name.slice(RATE_PREFIX.length)), ...FILM_SUGGEST])];
  const s = sheet({ title: existing ? `Edit ${quoteNo(existing)} · architectural` : 'Architectural quote', wide: true, sub: '<span class="muted">Commercial & residential flat glass — measured in inches, priced per sq ft</span>', body: `
    <form id="af" class="stack" autocomplete="off">
      <div id="acp"></div>
      <div class="grid-2"><label class="field"><span>Company</span><input name="company" value="${esc(t.company)}" placeholder="Costco Wholesale"></label>
        <label class="field"><span>Project name</span><input name="project" value="${esc(t.project)}" placeholder="Storefront & office glass"></label></div>
      <div class="grid-2"><label class="field"><span>Job site address</span><input name="site" value="${esc(t.site)}" placeholder="Street, city"></label>
        <label class="field"><span>PO / reference #</span><input name="po" value="${esc(t.po)}"></label></div>

      <h3 class="sec-title">Window takeoff <small class="muted">— width × height in inches</small></h3>
      <div class="takeoff" id="rows"></div>
      <div class="row-actions"><button type="button" class="btn ghost sm" data-addrow>${icon('plus')}Add window</button><button type="button" class="btn ghost sm" data-duprow>Duplicate last</button></div>
      <div class="grid-4">
        <label class="field"><span>Waste / overage %</span><input name="waste" type="number" min="0" step="1" inputmode="decimal" value="${esc(t.waste)}"></label>
        <label class="field"><span>Film removal $/sq ft</span><input name="removalRate" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(t.removalRate)}" placeholder="0.00"></label>
        <label class="field"><span>Job minimum $</span><input name="minimum" type="number" min="0" step="1" inputmode="decimal" value="${esc(t.minimum)}" placeholder="Optional"></label>
        <div class="field"><span>Glass area</span><div class="sq-total" id="sqTotal">0 sq ft</div></div>
      </div>

      <h3 class="sec-title">Film options <small class="muted">— up to 10 choices for the customer</small></h3>
      <datalist id="arch-films">${filmList.map(f => `<option value="${esc(f)}">`).join('')}</datalist>
      <div id="opts" class="stack"></div>
      <button type="button" class="btn ghost sm" data-addopt>${icon('plus')}Add film option</button>

      <h3 class="sec-title">Other charges</h3>
      <div id="extras" class="stack"></div>
      <div class="chips">${['Lift / equipment rental', 'Mobilization / travel', 'After-hours install', 'Glass cleaning & prep'].map(x => `<button type="button" class="chip" data-extra="${esc(x)}">${icon('plus')}${esc(x)}</button>`).join('')}<button type="button" class="chip" data-extra="">${icon('plus')}Custom</button></div>
      <div class="grid-4">
        <label class="field"><span>Discount $</span><input name="discount" type="number" min="0" step="1" value="${esc(t.discount)}"></label>
        <label class="field"><span>Tax rate %</span><input name="taxRate" type="number" min="0" step="0.01" value="${esc(t.taxRate)}"></label>
        <label class="field"><span>Deposit %</span><input name="depositPct" type="number" min="0" max="100" step="5" value="${esc(t.depositPct)}"></label>
        <label class="field"><span>Valid until</span><input name="valid_until" type="date" value="${esc(t.valid_until)}"></label>
      </div>
      <div class="arch-sum" id="sum"></div>
      <label class="field"><span>Scope / notes for the customer</span><textarea name="notes" rows="3" placeholder="e.g. Exterior-applied on storefront, interior on offices. Work after store hours.">${esc(t.notes)}</textarea></label>
      <label class="field"><span>Terms</span><textarea name="terms" rows="4">${esc(t.terms)}</textarea></label>
    </form>`,
    foot: '<button class="btn ghost" data-x>Cancel</button><button class="btn ghost" data-save>Save quote</button><button class="btn primary" data-saveprint>Save & preview proposal</button>' });
  const picker = customerPicker(s.$('#acp'), { selected: existing ? existing.customer_id : customerId });
  const rowsEl = s.$('#rows'), optsEl = s.$('#opts'), extrasEl = s.$('#extras'), form = s.$('#af');
  const rowHtml = r => `<div class="to-row"><input data-k="label" placeholder="Location (e.g. Front entry)" value="${esc(r.label)}" aria-label="Location">
    <input data-k="w" type="number" min="0" step="0.125" inputmode="decimal" placeholder="W in" value="${esc(r.w)}" aria-label="Width inches"><span class="x-sym">×</span>
    <input data-k="h" type="number" min="0" step="0.125" inputmode="decimal" placeholder="H in" value="${esc(r.h)}" aria-label="Height inches">
    <input data-k="qty" type="number" min="1" step="1" inputmode="numeric" value="${esc(r.qty)}" aria-label="Quantity" title="Quantity">
    <label class="check sm" title="Remove existing film"><input type="checkbox" data-k="remove" ${r.remove ? 'checked' : ''}><span>Removal</span></label>
    <b class="to-sq">0</b><button type="button" class="icon-btn sm" data-rm aria-label="Remove window">${icon('x')}</button></div>`;
  const optHtml = (o, i) => `<div class="arch-opt"><b>Option ${i + 1}</b><input data-k="film" list="arch-films" placeholder="Film (e.g. Solar control – neutral)" value="${esc(o.film)}" aria-label="Film">
    <label class="rate-in"><i>$</i><input data-k="rate" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" value="${esc(o.rate)}" aria-label="Price per sq ft"><i>/sq ft</i></label>
    <label class="check sm"><input type="radio" name="rec" ${o.recommended ? 'checked' : ''}><span>Recommended</span></label><strong class="opt-total">$0</strong>
    ${i ? `<button type="button" class="icon-btn sm" data-rmopt aria-label="Remove option">${icon('x')}</button>` : '<span></span>'}</div>`;
  const extraHtml = x => `<div class="extra-row"><input data-k="label" placeholder="Description" value="${esc(x.label)}"><label class="rate-in"><i>$</i><input data-k="amount" type="number" min="0" step="1" inputmode="decimal" value="${esc(x.amount)}"></label><button type="button" class="icon-btn sm" data-rmx aria-label="Remove charge">${icon('x')}</button></div>`;
  rowsEl.innerHTML = t.rows.map(rowHtml).join(''); optsEl.innerHTML = t.options.map(optHtml).join(''); extrasEl.innerHTML = t.extras.map(extraHtml).join('');

  const read = () => {
    const f = Object.fromEntries(new FormData(form));
    return { ...t, company: f.company.trim(), project: f.project.trim(), site: f.site.trim(), po: f.po.trim(), waste: f.waste, removalRate: f.removalRate, minimum: f.minimum,
      discount: f.discount, taxRate: f.taxRate, depositPct: f.depositPct, valid_until: f.valid_until, notes: f.notes.trim(), terms: f.terms.trim(),
      rows: [...rowsEl.children].map(r => ({ label: r.querySelector('[data-k=label]').value.trim(), w: r.querySelector('[data-k=w]').value, h: r.querySelector('[data-k=h]').value,
        qty: r.querySelector('[data-k=qty]').value || 1, remove: r.querySelector('[data-k=remove]').checked })),
      options: [...optsEl.children].map(o => ({ film: o.querySelector('[data-k=film]').value.trim(), rate: o.querySelector('[data-k=rate]').value, recommended: o.querySelector('[name=rec]').checked })),
      extras: [...extrasEl.children].map(x => ({ label: x.querySelector('[data-k=label]').value.trim(), amount: x.querySelector('[data-k=amount]').value })) };
  };
  const calc = () => {
    const v = read(), c = computeTakeoff(v);
    [...rowsEl.children].forEach((r, i) => { r.querySelector('.to-sq').textContent = sqftOf(v.rows[i]).toFixed(1) + ' ft²'; });
    [...optsEl.children].forEach((o, i) => { o.querySelector('.opt-total').textContent = money(c.options[i].total); });
    s.$('#sqTotal').textContent = `${c.glass.toLocaleString('en-US', { maximumFractionDigits: 1 })} sq ft${Number(v.waste) ? ` (${c.billable.toLocaleString('en-US', { maximumFractionDigits: 1 })} billable)` : ''}`;
    s.$('[data-addopt]').hidden = optsEl.children.length >= 10;
    const best = c.options.find(o => o.recommended) || c.options[0];
    s.$('#sum').innerHTML = `<div><span>Glass</span><b>${c.glass.toLocaleString('en-US', { maximumFractionDigits: 1 })} sq ft · ${v.rows.reduce((n, r) => n + (Number(r.qty) || 0), 0)} panes</b></div>
      ${c.removal ? `<div><span>Film removal (${c.removalSq.toFixed(1)} sq ft)</span><b>${money(c.removal, true)}</b></div>` : ''}${c.extras ? `<div><span>Other charges</span><b>${money(c.extras, true)}</b></div>` : ''}
      ${best ? `<div class="grand"><span>${esc(best.film || 'Option 1')} total</span><b>${money(best.total, true)}</b></div><div><span>Deposit (${Number(v.depositPct) || 0}%)</span><b>${money(best.total * (Number(v.depositPct) || 0) / 100, true)}</b></div>` : ''}`;
    return { v, c };
  };
  // fill $/sq ft from saved rate when a known film is picked
  optsEl.addEventListener('change', e => { if (e.target.dataset.k === 'film') { const rate = e.target.closest('.arch-opt').querySelector('[data-k=rate]'); if (!rate.value && rateFor(e.target.value)) rate.value = rateFor(e.target.value); calc(); } });
  s.body.addEventListener('input', calc);
  s.body.addEventListener('click', e => {
    if (e.target.closest('[data-rm]')) { if (rowsEl.children.length > 1) e.target.closest('.to-row').remove(); calc(); }
    if (e.target.closest('[data-rmopt]')) { e.target.closest('.arch-opt').remove(); [...optsEl.children].forEach((o, i) => o.querySelector('b').textContent = 'Option ' + (i + 1)); calc(); }
    if (e.target.closest('[data-rmx]')) { e.target.closest('.extra-row').remove(); calc(); }
    const ex = e.target.closest('[data-extra]'); if (ex) { extrasEl.insertAdjacentHTML('beforeend', extraHtml({ label: ex.dataset.extra, amount: '' })); extrasEl.lastElementChild.querySelector(ex.dataset.extra ? '[data-k=amount]' : 'input').focus(); }
  });
  s.$('[data-addrow]').onclick = () => { rowsEl.insertAdjacentHTML('beforeend', rowHtml({ label: '', w: '', h: '', qty: 1 })); rowsEl.lastElementChild.querySelector('input').focus(); calc(); };
  s.$('[data-duprow]').onclick = () => { const last = read().rows.at(-1); rowsEl.insertAdjacentHTML('beforeend', rowHtml(last)); rowsEl.lastElementChild.querySelector('[data-k=label]').select(); calc(); };
  s.$('[data-addopt]').onclick = () => { optsEl.insertAdjacentHTML('beforeend', optHtml({ film: '', rate: '' }, optsEl.children.length)); optsEl.lastElementChild.querySelector('input').focus(); calc(); };
  s.$('[data-x]').onclick = () => s.close();
  calc();

  const save = async () => {
    const { v, c } = calc();
    v.rows = v.rows.filter(r => Number(r.w) > 0 && Number(r.h) > 0);
    if (!v.rows.length) throw new Error('Add at least one window with width and height.');
    if (v.options.some(o => !o.film || !(Number(o.rate) > 0))) throw new Error('Every film option needs a film name and a $/sq ft price.');
    if (!v.options.some(o => o.recommended)) v.options[0].recommended = true;
    const cc = computeTakeoff(v);
    const customer_id = await picker.resolve();
    if (v.company) { const cust = byId('customers', customer_id); if (cust && cust.company !== v.company) await update('customers', customer_id, { company: v.company }).catch(() => {}); }
    const sqLabel = `${cc.glass.toLocaleString('en-US', { maximumFractionDigits: 1 })} sq ft`;
    const options = cc.options.map((o, i) => ({ sort_order: i, title: `Option ${i + 1} · ${o.film}`, service: `Architectural window film – ${sqLabel}`, film_package: o.film,
      shade: null, amount: o.total, recommended: !!o.recommended }));
    const summary = [v.project && `Project: ${v.project}`, v.site && `Site: ${v.site}`, v.po && `PO/Ref: ${v.po}`, `Glass: ${sqLabel} across ${v.rows.reduce((n, r) => n + Number(r.qty || 0), 0)} panes`,
      cc.removal ? `Includes film removal (${cc.removalSq.toFixed(1)} sq ft)` : '', ...v.extras.filter(x => Number(x.amount)).map(x => `${x.label || 'Additional'}: ${money(x.amount)}`), v.notes].filter(Boolean).join('\n');
    let id;
    if (existing) {
      // re-price an existing quote in place: update options, keep its id/link
      id = existing.id;
      const old = store.quote_options.filter(o => o.quote_id === id).sort((a, b) => a.sort_order - b.sort_order);
      for (let i = 0; i < Math.max(old.length, options.length); i++) {
        if (old[i] && options[i]) await update('quote_options', old[i].id, options[i]);
        else if (options[i]) await insert('quote_options', { quote_id: id, ...options[i] });
        else { const { error } = await db.from('quote_options').delete().eq('id', old[i].id); if (error) throw new Error(error.message); store.quote_options = store.quote_options.filter(o => o.id !== old[i].id); }
      }
    } else {
      id = await rpc('save_multi_option_quote', { p_customer_id: customer_id, p_notes: summary, p_options: options.slice(0, 3) });
      for (let i = 3; i < options.length; i++) await insert('quote_options', { quote_id: id, ...options[i] }); // options past 3 are added one by one
      await refetch('quotes', id);
      const { data } = await db.from('quote_options').select('*').eq('quote_id', id);
      for (const o of data || []) if (!store.quote_options.some(x => x.id === o.id)) store.quote_options.push(o);
    }
    const rec = cc.options.find(o => o.recommended) || cc.options[0];
    await update('quotes', id, { customer_id, notes: summary, quote_type: ARCH, service: `Architectural window film – ${sqLabel}`, film_package: rec.film, amount: rec.total, coverage: sqLabel,
      valid_until: nul(v.valid_until), status: existing && existing.status !== 'draft' ? existing.status : 'pending_review', lead_source: existing?.lead_source || 'Commercial', updated_at: new Date().toISOString() });
    await insert('crm_activity', { activity_type: 'arch_takeoff', customer_id, description: `quote:${id} ` + JSON.stringify({ ...v, savedAt: new Date().toISOString() }) });
    if (v.terms && v.terms !== DEFAULT_TERMS) lsSet(TERMS_KEY, v.terms);
    await saveRates(v.options);
    return byId('quotes', id);
  };
  const after = (q, print) => { s.close(); toast('Architectural quote saved'); setTimeout(async () => { const { openQuote } = await import('./billing.js'); openQuote(q.id); if (print) printProposal(q); }, 270); };
  s.$('[data-save]').onclick = e => busy(e.currentTarget, async () => after(await save(), false));
  s.$('[data-saveprint]').onclick = e => busy(e.currentTarget, async () => after(await save(), true));
}

// remember each film's $/sq ft in the service catalog (shared across devices)
async function saveRates(options) {
  for (const o of options) {
    const name = RATE_PREFIX + o.film, rate = Number(o.rate), row = store.service_catalog.find(x => x.name === name);
    try {
      if (!row) await insert('service_catalog', { name, film_package: o.film, default_price: rate, active: true, sort_order: 900 });
      else if (Number(row.default_price) !== rate) await update('service_catalog', row.id, { default_price: rate, updated_at: new Date().toISOString() });
    } catch (e) { console.warn('rate', e.message); }
  }
}

// ------------------------------------------------------------------ quote drawer section
export function archDetails(q) {
  const t = takeoffFor(q.id); if (!t) return '';
  const c = computeTakeoff(t);
  return `<div class="arch-box"><div class="arch-head"><b>${esc(t.project || 'Architectural project')}</b><span class="muted">${esc([t.company, t.site, t.po && 'PO ' + t.po].filter(Boolean).join(' · '))}</span></div>
    <div class="arch-stats"><div><small>Glass</small><b>${c.glass.toLocaleString('en-US', { maximumFractionDigits: 1 })} sq ft</b></div><div><small>Panes</small><b>${t.rows.reduce((n, r) => n + Number(r.qty || 0), 0)}</b></div><div><small>Deposit</small><b>${Number(t.depositPct) || 0}%</b></div></div></div>`;
}

// ------------------------------------------------------------------ accept + schedule + deposit
export function scheduleArchJob(q, onDone) {
  const t = takeoffFor(q.id); if (!t) return toast('No takeoff saved for this quote.', 'err');
  const c = computeTakeoff(t), st = settings();
  const s = sheet({ title: 'Schedule job & request deposit', sub: esc(fullName(customerOf(q))), body: `<form id="sj" class="stack">
    <div class="field"><span>Accepted option</span><div class="stack">${c.options.map((o, i) => `<label class="opt-pick"><input type="radio" name="opt" value="${i}" ${o.recommended ? 'checked' : ''}><span><b>${esc(o.film)}</b><small>${money(o.rate, true)}/sq ft</small></span><strong>${money(o.total, true)}</strong></label>`).join('')}</div></div>
    <div class="grid-2"><label class="field"><span>Install date *</span><input name="date" type="date" required min="${todayYmd()}" value="${ymd(addDays(new Date(), 7))}"></label>
      <label class="field"><span>Start time *</span><input name="time" type="time" required value="${String(st.appointment_time || '18:00').slice(0, 5)}"></label></div>
    <label class="field"><span>Deposit %</span><input name="pct" type="number" min="0" max="100" step="5" value="${Number(t.depositPct) || 0}"></label>
    <p class="hint">Creates the job on your calendar with every window as a line item, marks the quote accepted, then opens the invoice so you can send a Stripe payment link for the deposit.</p></form>`,
    foot: '<button class="btn ghost" data-x>Cancel</button><button class="btn primary" data-go>Schedule job</button>' });
  s.$('[data-x]').onclick = () => s.close();
  s.$('[data-go]').onclick = e => busy(e.currentTarget, async () => {
    const form = s.$('#sj'); if (!form.reportValidity()) return;
    const f = Object.fromEntries(new FormData(form)), o = c.options[Number(f.opt) || 0], pct = Number(f.pct) || 0;
    // line items: one per window group at the accepted $/sq ft, plus minimum adjustment, removal and extras
    const lines = t.rows.filter(r => sqftOf(r) > 0).map(r => ({ description: `${r.label || 'Window'} – ${r.w}" × ${r.h}"${Number(r.qty) > 1 ? ` (×${r.qty})` : ''} · ${o.film}`,
      quantity: 1, unit_price: r2(sqftOf(r) * (1 + (Number(t.waste) || 0) / 100) * o.rate) }));
    const filmLines = lines.reduce((s2, l) => s2 + l.unit_price, 0);
    if (o.filmCost > filmLines + 0.009) lines.push({ description: 'Job minimum adjustment', quantity: 1, unit_price: r2(o.filmCost - filmLines) });
    if (c.removal) lines.push({ description: `Existing film removal – ${c.removalSq.toFixed(1)} sq ft`, quantity: 1, unit_price: c.removal });
    for (const x of t.extras) if (Number(x.amount)) lines.push({ description: x.label || 'Additional charge', quantity: 1, unit_price: Number(x.amount) });
    // totals computed exactly the way invoices compute them, so quote, job and invoice agree to the cent
    const sub = r2(lines.reduce((s2, l) => s2 + l.unit_price, 0)), disc = Number(t.discount) || 0, rate = Number(t.taxRate) || 0;
    const total = r2(Math.max(0, sub - disc + Math.round((sub - disc) * rate) / 100)), deposit = r2(total * pct / 100);
    const b = await insert('bookings', { customer_id: q.customer_id, appointment_date: f.date, appointment_time: f.time + ':00', service: `Architectural window film – ${o.film}`,
      tint_package: o.film, quoted_price: total, subtotal_amount: sub, discount_amount: disc, tax_rate: rate, total_amount: total,
      deposit_amount: deposit, deposit_required: deposit > 0, deposit_status: deposit > 0 ? 'pending' : 'not_required', source: 'crm', quote_id: q.id,
      notes: [t.project && `Project: ${t.project}`, t.site && `Site: ${t.site}`, t.po && `PO/Ref: ${t.po}`, `${c.glass.toFixed(1)} sq ft · ${t.rows.reduce((n, r) => n + Number(r.qty || 0), 0)} panes`, t.notes].filter(Boolean).join('\n') });
    let i = 0; for (const l of lines) await insert('booking_services', { booking_id: b.id, ...l, sort_order: i++ });
    await update('quotes', q.id, { status: 'accepted', accepted_at: new Date().toISOString(), accepted_amount: total, accepted_film_package: o.film, booking_id: b.id, booked_at: new Date().toISOString(), updated_at: new Date().toISOString() });
    await logActivity('appointment', `Architectural job scheduled from ${quoteNo(q)} (${o.film}, ${money(total, true)})`, { customer_id: q.customer_id, booking_id: b.id });
    s.close(); toast('Job scheduled');
    setTimeout(async () => { const { openInvoice } = await import('./billing.js'); openInvoice(b.id); if (onDone) onDone(b); }, 270);
  });
}

// ------------------------------------------------------------------ printable proposal
export function printProposal(q) {
  const t = takeoffFor(q.id); if (!t) return toast('No takeoff saved for this quote.', 'err');
  const c = computeTakeoff(t), cust = customerOf(q), st = settings();
  const w = window.open('', '_blank'); if (!w) return toast('Allow pop-ups to view the proposal.', 'err');
  const fmt = n => n.toLocaleString('en-US', { maximumFractionDigits: 1 });
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${quoteNo(q)} Proposal${t.company ? ' – ' + esc(t.company) : ''}</title><style>
    @page{size:letter;margin:.55in}body{font:13px/1.5 -apple-system,Segoe UI,Inter,Arial,sans-serif;color:#111;margin:0}
    .top{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;border-bottom:3px solid #c8102e;padding-bottom:16px}.logo{background:#0b0b0d;padding:10px 14px;border-radius:8px;display:inline-block}
    h1{font-size:24px;margin:0 0 2px;letter-spacing:.02em}h2{font-size:13px;text-transform:uppercase;letter-spacing:.1em;color:#c8102e;margin:22px 0 8px}
    .muted{color:#666}.grid{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:16px}table{width:100%;border-collapse:collapse}th,td{padding:7px 8px;border-bottom:1px solid #e6e6e6;text-align:left}
    th{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#666;background:#f6f6f6}.n{text-align:right;white-space:nowrap}tfoot td{font-weight:700;border-top:2px solid #111}
    .opts{display:grid;grid-template-columns:repeat(${Math.min(c.options.length, 3)},1fr);gap:12px}.opt{border:1px solid #ddd;border-radius:10px;padding:14px}.opt.rec{border:2px solid #c8102e}
    .opt h3{margin:0 0 2px;font-size:15px}.opt .tot{font-size:22px;font-weight:800;margin:8px 0 2px}.opt div{display:flex;justify-content:space-between;font-size:12px;color:#444}
    .tag{display:inline-block;background:#c8102e;color:#fff;font-size:10px;font-weight:700;letter-spacing:.08em;padding:2px 7px;border-radius:4px;text-transform:uppercase}
    .terms{white-space:pre-wrap;font-size:12px;color:#333}.sign{display:grid;grid-template-columns:2fr 1fr;gap:24px;margin-top:34px}.sign div{border-top:1px solid #111;padding-top:5px;font-size:11px;color:#555}
    .avoid{break-inside:avoid}</style></head><body>
    <div class="top"><div><span class="logo"><img src="${location.origin}/media/em-logo-white.webp" height="46" alt=""></span><p class="muted" style="margin:8px 0 0">${esc(st.business_name)} · ${esc(st.business_phone)} · ${esc(st.business_email)}</p></div>
      <div style="text-align:right"><h1>Window Film Proposal</h1><div><b>${quoteNo(q)}</b></div><div class="muted">Date ${new Date(q.created_at || Date.now()).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</div>${t.valid_until ? `<div class="muted">Valid until ${dateLabel(t.valid_until, { month: 'long', day: 'numeric', year: 'numeric' })}</div>` : ''}</div></div>
    <div class="grid"><div><h2>Prepared for</h2><b>${esc(t.company || fullName(cust))}</b><br>${t.company ? esc(fullName(cust)) + '<br>' : ''}${esc(phoneFmt(cust?.phone))}${cust?.email ? '<br>' + esc(cust.email) : ''}</div>
      <div><h2>Project</h2>${t.project ? `<b>${esc(t.project)}</b><br>` : ''}${t.site ? esc(t.site) + '<br>' : ''}${t.po ? 'PO / Ref: ' + esc(t.po) : ''}</div></div>
    ${t.notes ? `<h2>Scope of work</h2><p class="terms">${esc(t.notes)}</p>` : ''}
    <h2>Glass takeoff</h2><table><thead><tr><th>Location</th><th class="n">Width</th><th class="n">Height</th><th class="n">Qty</th><th class="n">Sq ft</th>${t.rows.some(r => r.remove) ? '<th>Removal</th>' : ''}</tr></thead><tbody>
    ${t.rows.filter(r => sqftOf(r) > 0).map(r => `<tr><td>${esc(r.label || 'Window')}</td><td class="n">${esc(r.w)}"</td><td class="n">${esc(r.h)}"</td><td class="n">${esc(r.qty)}</td><td class="n">${fmt(sqftOf(r))}</td>${t.rows.some(x => x.remove) ? `<td>${r.remove ? 'Yes' : ''}</td>` : ''}</tr>`).join('')}</tbody>
    <tfoot><tr><td colspan="3">Total glass</td><td class="n">${t.rows.reduce((n, r) => n + Number(r.qty || 0), 0)}</td><td class="n">${fmt(c.glass)}</td>${t.rows.some(r => r.remove) ? '<td></td>' : ''}</tr></tfoot></table>
    <h2>Pricing options</h2><div class="opts avoid">${c.options.map((o, i) => `<div class="opt${o.recommended ? ' rec' : ''}">${o.recommended && c.options.length > 1 ? '<span class="tag">Recommended</span>' : ''}<h3>Option ${i + 1}: ${esc(o.film)}</h3>
      <div><span>Film (${fmt(c.billable)} sq ft @ ${money(o.rate, true)})</span><span>${money(o.filmCost, true)}</span></div>${c.removal ? `<div><span>Film removal</span><span>${money(c.removal, true)}</span></div>` : ''}
      ${t.extras.filter(x => Number(x.amount)).map(x => `<div><span>${esc(x.label || 'Additional')}</span><span>${money(x.amount, true)}</span></div>`).join('')}
      ${o.discount ? `<div><span>Discount</span><span>−${money(o.discount, true)}</span></div>` : ''}${o.tax ? `<div><span>Tax (${Number(t.taxRate)}%)</span><span>${money(o.tax, true)}</span></div>` : ''}
      <p class="tot">${money(o.total, true)}</p>${Number(t.depositPct) ? `<div><span>Deposit to schedule (${Number(t.depositPct)}%)</span><span>${money(o.total * Number(t.depositPct) / 100, true)}</span></div>` : ''}</div>`).join('')}</div>
    ${t.terms ? `<h2>Terms</h2><p class="terms avoid">${esc(t.terms)}</p>` : ''}
    <div class="sign avoid"><div>Accepted by (name, title & signature)</div><div>Date</div><div>Option selected</div><div>PO #</div></div>
    <script>window.onload=()=>setTimeout(()=>print(),350)<\/script></body></html>`);
  w.document.close();
}
