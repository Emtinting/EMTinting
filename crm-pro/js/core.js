// EM Tinting CRM Pro - core: Supabase client, data store, formatting and UI primitives.
export const SUPABASE_URL = 'https://neuginokjfvnkmlzhwoa.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_T-XFCPWnkn_meQPK0AKA6A_hRvfRXGk';
export const OWNER_EMAIL = 'emtinting@yahoo.com';
export const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// ---------------------------------------------------------------- data store
const TABLES = {
  customers: 'created_at', bookings: 'appointment_date', booking_services: 'sort_order', quotes: 'created_at',
  quote_options: 'sort_order', jobs: 'created_at', payments: 'created_at', warranties: 'created_at',
  booking_attempts: 'last_seen_at', crm_activity: 'created_at', service_catalog: 'sort_order',
  tint_pricing: 'sort_order', crm_settings: 'id', blocked_dates: 'appointment_date',
  stripe_checkout_invoices: 'created_at', crm_email_history: 'sent_at'
};
export const store = Object.fromEntries(Object.keys(TABLES).map(t => [t, []]));
store.loaded = false;
const listeners = new Set();
export const onChange = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => listeners.forEach(fn => { try { fn(); } catch (e) { console.error(e); } });

export async function loadAll() {
  const results = await Promise.all(Object.entries(TABLES).map(([t, order]) =>
    db.from(t).select('*').order(order, { ascending: true }).then(r => [t, r])));
  const failed = [];
  for (const [t, r] of results) {
    if (r.error) { failed.push(t); console.warn('load', t, r.error.message); continue; }
    store[t] = r.data || [];
  }
  store.loaded = true;
  emit();
  if (failed.length === Object.keys(TABLES).length) throw new Error('Could not load CRM data. Check your connection and sign in again.');
  return failed;
}

function upsertLocal(table, row) {
  const list = store[table]; const i = list.findIndex(x => x.id === row.id);
  if (i >= 0) list[i] = row; else list.push(row);
}
export async function update(table, id, patch) {
  const { data, error } = await db.from(table).update(patch).eq('id', id).select().single();
  if (error) throw new Error(error.message);
  upsertLocal(table, data); emit(); return data;
}
export async function refetch(table, id) {
  const { data, error } = await db.from(table).select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  if (data) upsertLocal(table, data); else store[table] = store[table].filter(x => x.id !== id);
  emit(); return data;
}
export async function insert(table, row) {
  const { data, error } = await db.from(table).insert(row).select().single();
  if (error) throw new Error(error.message);
  upsertLocal(table, data); emit(); return data;
}
export async function remove(table, id) {
  const { error } = await db.from(table).delete().eq('id', id);
  if (error) throw new Error(error.message);
  store[table] = store[table].filter(x => x.id !== id); emit();
}
export async function rpc(name, args) {
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}
export async function invoke(name, body) {
  const { data, error } = await db.functions.invoke(name, { body });
  if (error || (data && data.error)) {
    let msg = data && data.error;
    if (!msg && error && error.context && typeof error.context.json === 'function') { try { msg = (await error.context.json()).error; } catch (e) { /* ignore */ } }
    throw new Error(msg || (error && error.message) || 'Request failed');
  }
  return data;
}
export async function logActivity(activity_type, description, refs = {}) {
  try { return await insert('crm_activity', { activity_type, description: String(description).slice(0, 2000), ...refs }); } catch (e) { console.warn('activity', e.message); }
}

// ---------------------------------------------------------------- lookups
export const byId = (table, id) => store[table].find(x => x.id === id) || null;
export const customerOf = r => r && byId('customers', r.customer_id);
export const fullName = c => c ? [c.first_name, c.last_name].filter(Boolean).join(' ').trim() || 'Unnamed' : 'Unknown customer';
export const vehicleOf = r => r ? [r.vehicle_year, r.vehicle_make, r.vehicle_model].filter(Boolean).join(' ') : '';
export const settings = () => store.crm_settings[0] || { business_name: 'EM Tinting', business_phone: '346-804-9135', business_email: OWNER_EMAIL, appointment_time: '18:00:00', timezone: 'America/Chicago', booking_days: [1, 2, 3, 4, 5, 6] };
export const servicesFor = bookingId => store.booking_services.filter(s => s.booking_id === bookingId).sort((a, b) => a.sort_order - b.sort_order);
export const paymentsFor = bookingId => store.payments.filter(p => p.booking_id === bookingId && p.status !== 'void');
export const invoiceNo = b => 'EM-' + String(b.id || '').replace(/-/g, '').slice(0, 8).toUpperCase();
export const quoteNo = q => 'Q-' + String(q.id || '').replace(/-/g, '').slice(0, 6).toUpperCase();

// money for a booking: line items win, then saved totals, then the quoted price
export function bookingTotals(b) {
  const lines = servicesFor(b.id);
  const sub = lines.length ? lines.reduce((s, l) => s + Number(l.line_total ?? l.quantity * l.unit_price), 0)
    : Number(b.subtotal_amount) || Number(b.quoted_price) || 0;
  const discount = Number(b.discount_amount) || 0;
  const taxRate = b.tax_exempt ? 0 : Number(b.tax_rate) || 0;
  const tax = Math.round((sub - discount) * taxRate) / 100;
  const total = Math.max(0, sub - discount + tax);
  const paid = paymentsFor(b.id).filter(p => p.status === 'paid').reduce((s, p) => s + Number(p.amount) * (p.payment_type === 'refund' ? -1 : 1), 0)
    + store.stripe_checkout_invoices.filter(s => s.booking_id === b.id && s.status === 'paid').reduce((s, x) => s + x.amount_cents / 100, 0);
  return { lines, sub, discount, taxRate, tax, total, paid, balance: Math.max(0, Math.round((total - paid) * 100) / 100) };
}
export const bookingValue = b => { const t = bookingTotals(b); return t.total || Number(b.total_amount) || Number(b.quoted_price) || 0; };

// ---------------------------------------------------------------- formatting
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const money = (n, cents = false) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 }).format(Number(n) || 0);
export const pad = n => String(n).padStart(2, '0');
export const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseYmd = s => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
export const todayYmd = () => ymd(new Date());
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const timeLabel = t => { if (!t) return ''; const [h, m] = String(t).split(':').map(Number); return `${h % 12 || 12}:${pad(m || 0)} ${h >= 12 ? 'PM' : 'AM'}`; };
export const dateLabel = (s, opts = { weekday: 'short', month: 'short', day: 'numeric' }) => s ? parseYmd(s).toLocaleDateString('en-US', opts) : '';
export const ago = iso => {
  if (!iso) return ''; const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + 'm ago'; if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  if (s < 86400 * 30) return Math.floor(s / 86400) + 'd ago'; return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};
export const phoneFmt = p => { const d = String(p || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : (p || ''); };
export const telHref = p => 'tel:+1' + String(p || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
export const smsHref = (p, body = '') => 'sms:+1' + String(p || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '') + (body ? '&body=' + encodeURIComponent(body) : '');
export const initials = c => (fullName(c).split(/\s+/).map(x => x[0]).join('').slice(0, 2) || '?').toUpperCase();
export const debounce = (fn, ms = 200) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

// ---------------------------------------------------------------- status vocab
export const STATUS = {
  booked: { label: 'Booked', tone: 'blue' }, confirmed: { label: 'Confirmed', tone: 'blue' },
  in_progress: { label: 'In progress', tone: 'amber' }, completed: { label: 'Completed', tone: 'green' },
  cancelled: { label: 'Cancelled', tone: 'muted' }, no_show: { label: 'No-show', tone: 'red' }
};
export function apptStatus(b) {
  if (b.status === 'cancelled') return 'cancelled';
  if (b.status === 'completed') return 'completed';
  if (b.no_show_at) return 'no_show';
  if (b.checked_in_at && !b.checked_out_at) return 'in_progress';
  if (b.appointment_confirmed) return 'confirmed';
  return 'booked';
}
export const QUOTE_STATUS = { draft: ['Draft', 'muted'], pending_review: ['Ready to send', 'amber'], sent: ['Sent', 'blue'], accepted: ['Accepted', 'green'], declined: ['Declined', 'red'], booked: ['Booked', 'green'] };
export const badge = (label, tone = 'muted') => `<span class="badge t-${tone}">${esc(label)}</span>`;

// ---------------------------------------------------------------- icons (stroke, 24px grid)
const P = {
  calendar: '<rect x="3" y="4.5" width="18" height="16" rx="2.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  pipeline: '<rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="11" rx="1.5"/><rect x="17" y="4" width="4" height="7" rx="1.5"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5M16 4.8a3.3 3.3 0 0 1 0 6.4M18.5 14.8c1.7.7 2.8 2.4 3 5.2"/>',
  quote: '<path d="M14 2.5H6.5A2.5 2.5 0 0 0 4 5v14a2.5 2.5 0 0 0 2.5 2.5h11A2.5 2.5 0 0 0 20 19V8.5z"/><path d="M14 2.5v6h6M8 13h8M8 17h5"/>',
  receipt: '<path d="M5 2.5h14v19l-3.5-2-3.5 2-3.5-2-3.5 2z"/><path d="M9 7.5h6M9 11.5h6M9 15.5h3"/>',
  shield: '<path d="M12 2.5 4 5.5v6c0 5 3.4 8.6 8 10 4.6-1.4 8-5 8-10v-6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20.5 20.5-4.5-4.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
  left: '<path d="m15 5-7 7 7 7"/>', right: '<path d="m9 5 7 7-7 7"/>', down: '<path d="m6 9 6 6 6-6"/>',
  phone: '<path d="M21 16.5v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 2.5 5.2 2 2 0 0 1 4.5 3h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.4 10.9a16 16 0 0 0 4.7 4.7l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
  mail: '<rect x="2.5" y="4.5" width="19" height="15" rx="2.5"/><path d="m3 6.5 9 6.5 9-6.5"/>',
  message: '<path d="M21 12a8.5 8.5 0 0 1-12.4 7.6L3 21l1.4-5.4A8.5 8.5 0 1 1 21 12z"/>',
  car: '<path d="M5 17h14M3.5 13.5 5.6 8a2 2 0 0 1 1.9-1.3h9a2 2 0 0 1 1.9 1.3l2.1 5.5V17a1 1 0 0 1-1 1h-1.5a1 1 0 0 1-1-1v-1h-10v1a1 1 0 0 1-1 1H4.5a1 1 0 0 1-1-1z"/><circle cx="7.5" cy="13.5" r="1"/><circle cx="16.5" cy="13.5" r="1"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', check: '<path d="m4.5 12.5 5 5 10-11"/>',
  dollar: '<path d="M12 2.5v19M17 6.5H9.8a3 3 0 0 0 0 6h4.4a3 3 0 0 1 0 6H6.5"/>',
  sidebar: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16"/>',
  logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10"/>',
  more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
  share: '<path d="M12 3v12M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
  printer: '<path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="7" rx="1"/>',
  link: '<path d="M10 13.5a4.5 4.5 0 0 0 6.4.4l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2M14 10.5a4.5 4.5 0 0 0-6.4-.4l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2"/>',
  send: '<path d="M21.5 2.5 10.5 13.5M21.5 2.5l-7 19-4-8-8-4z"/>', trash: '<path d="M3.5 6h17M9 6V3.5h6V6M5.5 6l1 14.5h11l1-14.5M10 10.5v6M14 10.5v6"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>', refresh: '<path d="M20 11a8 8 0 0 0-14.6-4.5L3 9M3 4v5h5M4 13a8 8 0 0 0 14.6 4.5L21 15M21 20v-5h-5"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>', zap: '<path d="M13 2.5 4 14h7l-1 7.5 9-11.5h-7z"/>',
  inbox: '<path d="M3 13.5 5.7 5.3A2 2 0 0 1 7.6 4h8.8a2 2 0 0 1 1.9 1.3L21 13.5V19a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 19z"/><path d="M3 13.5h5l1.5 2.5h5l1.5-2.5h5"/>',
  external: '<path d="M14 3.5h6.5V10M20.5 3.5 11 13M18 14v5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 19V7.5A1.5 1.5 0 0 1 5.5 6H10"/>',
  radar: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12l6.4-6.4"/><circle cx="15.5" cy="14.5" r="1"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  pin: '<path d="M12 21s-6.5-5.6-6.5-11A6.5 6.5 0 0 1 18.5 10c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>',
  gift: '<path d="M4.5 11.5h15v8a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1z"/><path d="M3.5 8h17v3.5h-17zM12 8v12.5"/><path d="M12 8C10.6 4.6 7.5 4.2 7.5 6.1 7.5 7.4 9.3 8 12 8zM12 8c1.4-3.4 4.5-3.8 4.5-1.9 0 1.3-1.8 1.9-4.5 1.9z"/>',
  grip: '<circle cx="9" cy="6" r="1.2"/><circle cx="15" cy="6" r="1.2"/><circle cx="9" cy="12" r="1.2"/><circle cx="15" cy="12" r="1.2"/><circle cx="9" cy="18" r="1.2"/><circle cx="15" cy="18" r="1.2"/>'
};
export const icon = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || ''}</svg>`;

// ---------------------------------------------------------------- toasts
export function toast(msg, tone = 'ok', ms = 0) {
  let host = document.getElementById('toasts');
  if (!host) { host = document.createElement('div'); host.id = 'toasts'; host.setAttribute('aria-live', 'polite'); document.body.appendChild(host); }
  const t = document.createElement('div'); t.className = 'toast t-' + tone; t.textContent = msg; host.appendChild(t);
  requestAnimationFrame(() => t.classList.add('in'));
  setTimeout(() => { t.classList.remove('in'); setTimeout(() => t.remove(), 300); }, ms || (tone === 'err' ? 6000 : 3200));
}

// ---------------------------------------------------------------- sheets (right drawer on desktop, bottom sheet on phone)
const stack = [];
export function sheet({ title, sub = '', body = '', foot = '', wide = false, onClose } = {}) {
  const el = document.createElement('div');
  el.className = 'sheet-wrap';
  el.innerHTML = `<div class="sheet-scrim"></div><section class="sheet${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <header class="sheet-head"><div class="sheet-grab"></div><div class="sheet-title"><h2>${esc(title)}</h2>${sub ? `<p>${sub}</p>` : ''}</div>
    <button class="icon-btn sheet-x" type="button" aria-label="Close">${icon('x')}</button></header>
    <div class="sheet-body">${body}</div>${foot ? `<footer class="sheet-foot">${foot}</footer>` : ''}</section>`;
  document.body.appendChild(el);
  document.body.classList.add('has-sheet');
  requestAnimationFrame(() => el.classList.add('open'));
  const close = () => {
    if (!el.isConnected) return;
    el.classList.remove('open'); stack.splice(stack.indexOf(api), 1);
    setTimeout(() => { el.remove(); if (!stack.length) document.body.classList.remove('has-sheet'); }, 260);
    if (onClose) onClose();
  };
  el.querySelector('.sheet-scrim').addEventListener('click', close);
  el.querySelector('.sheet-x').addEventListener('click', close);
  const api = { el, close, body: el.querySelector('.sheet-body'), foot: el.querySelector('.sheet-foot'), $: s => el.querySelector(s), $$: s => [...el.querySelectorAll(s)] };
  stack.push(api);
  setTimeout(() => { const f = el.querySelector('[autofocus]'); if (f && matchMedia('(pointer:fine)').matches) f.focus(); }, 280);
  return api;
}
export const closeTopSheet = () => { const s = stack[stack.length - 1]; if (s) { s.close(); return true; } return false; };

export function confirmBox(message, { ok = 'Confirm', danger = false } = {}) {
  return new Promise(resolve => {
    const s = sheet({ title: 'Please confirm', body: `<p class="lead-text">${esc(message)}</p>`,
      foot: `<button class="btn ghost" data-a="no">Keep it</button><button class="btn ${danger ? 'danger' : 'primary'}" data-a="yes">${esc(ok)}</button>`, onClose: () => resolve(false) });
    s.$('[data-a=no]').onclick = () => s.close();
    s.$('[data-a=yes]').onclick = () => { resolve(true); s.close(); };
  });
}

// run an async action with a busy button + error toast
export async function busy(btn, fn, doneText) {
  const label = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.classList.add('is-busy'); }
  try { const r = await fn(); if (doneText) toast(doneText); return r; }
  catch (e) { console.error(e); toast(e.message || 'Something went wrong', 'err'); return undefined; }
  finally { if (btn && btn.isConnected) { btn.disabled = false; btn.classList.remove('is-busy'); btn.innerHTML = label; } }
}

export const formData = form => Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));
export const nul = v => (v === '' || v === undefined ? null : v);
