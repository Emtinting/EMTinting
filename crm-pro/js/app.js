// EM Tinting CRM Pro - shell: auth, navigation, routing, global search, PWA.
import { db, OWNER_EMAIL, store, loadAll, onChange, icon, esc, toast, sheet, closeTopSheet, fullName, vehicleOf, customerOf,
  invoiceNo, quoteNo, dateLabel, timeLabel, phoneFmt, money, bookingValue, debounce, busy } from './core.js';
import calendar from './calendar.js';
import pipeline, { openLeadCount } from './pipeline.js';
import customers, { openCustomer, newCustomerSheet } from './customers.js';
import dashboard from './dashboard.js';
import { quotesView, invoicesView, openQuote, openInvoice, newQuoteSheet } from './billing.js';
import warranties, { openWarranty } from './warranties.js';
import settingsView from './settings.js';
import prospects from './prospects.js';
import { followupsView, referralsView, followUpCount } from './growth.js';
import { openAppointment, newAppointmentSheet } from './appointment.js';

const VIEWS = [
  { id: 'calendar', label: 'Calendar', icon: 'calendar', view: calendar, tab: true },
  { id: 'pipeline', label: 'Leads', icon: 'pipeline', view: pipeline, tab: true },
  { id: 'customers', label: 'Customers', icon: 'users', view: customers, tab: true },
  { id: 'dashboard', label: 'Insights', icon: 'chart', view: dashboard, tab: true },
  { id: 'prospects', label: 'Find customers', icon: 'radar', view: prospects },
  { id: 'followups', label: 'Follow-ups', icon: 'bell', view: followupsView },
  { id: 'referrals', label: 'Referrals', icon: 'gift', view: referralsView },
  { id: 'quotes', label: 'Quotes', icon: 'quote', view: quotesView },
  { id: 'invoices', label: 'Invoices', icon: 'receipt', view: invoicesView },
  { id: 'warranties', label: 'Warranties', icon: 'shield', view: warranties },
  { id: 'settings', label: 'Settings', icon: 'settings', view: settingsView }
];
const app = document.getElementById('app');
let current = null, cleanup = null;

// ------------------------------------------------------------------ auth
async function boot() {
  const { data: { session } } = await db.auth.getSession();
  if (isOwner(session)) start(); else showLogin();
  db.auth.onAuthStateChange((event, s) => {
    if (event === 'PASSWORD_RECOVERY') showLogin('recover');
    else if (event === 'SIGNED_OUT') showLogin();
    else if (event === 'SIGNED_IN' && isOwner(s) && !app.classList.contains('ready')) start();
  });
}
const isOwner = s => (s?.user?.email || '').toLowerCase() === OWNER_EMAIL;

function showLogin(mode = 'login') {
  app.className = 'auth-mode';
  app.innerHTML = `<main class="auth">
    <div class="auth-card">
      <img src="../media/em-logo-white.webp" width="594" height="400" alt="EM Tinting" class="auth-logo">
      <h1>${mode === 'recover' ? 'Set a new password' : 'Shop manager'}</h1>
      <p class="muted">${mode === 'recover' ? 'Choose a new password for your CRM.' : 'Sign in with your EM Tinting owner account.'}</p>
      <form id="authForm" class="stack">
        ${mode === 'recover' ? `<label class="field"><span>New password</span><input name="password" type="password" minlength="8" autocomplete="new-password" required></label>`
        : `<label class="field"><span>Email</span><input name="email" type="email" autocomplete="username" required value="${esc(OWNER_EMAIL)}"></label>
           <label class="field"><span>Password</span><input name="password" type="password" autocomplete="current-password" required></label>`}
        <button class="btn primary block" type="submit">${mode === 'recover' ? 'Save password' : 'Sign in'}</button>
        ${mode === 'recover' ? '' : '<button class="btn link" type="button" id="forgot">Forgot password?</button>'}
        <p class="auth-msg" role="status"></p>
      </form>
    </div></main>`;
  const form = app.querySelector('#authForm'), msg = app.querySelector('.auth-msg');
  form.onsubmit = async e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    const btn = form.querySelector('[type=submit]');
    await busy(btn, async () => {
      msg.textContent = '';
      if (mode === 'recover') {
        const { error } = await db.auth.updateUser({ password: f.password }); if (error) throw error;
        msg.textContent = 'Password saved.'; return start();
      }
      if (f.email.toLowerCase() !== OWNER_EMAIL) { msg.textContent = 'This CRM is only for the EM Tinting owner account.'; return; }
      const { data, error } = await db.auth.signInWithPassword({ email: f.email, password: f.password });
      if (error) { msg.textContent = error.message === 'Invalid login credentials' ? 'Wrong email or password.' : error.message; return; }
      if (isOwner(data.session)) start();
    });
  };
  const forgot = app.querySelector('#forgot');
  if (forgot) forgot.onclick = async () => {
    const email = form.email.value.trim();
    await busy(forgot, async () => {
      const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
      if (error) throw error; msg.textContent = 'Check your email for a reset link.';
    });
  };
}

// ------------------------------------------------------------------ shell
function start() {
  app.className = 'ready' + (localStorage.getItem('emx_side') === 'mini' ? ' side-mini' : '');
  app.innerHTML = `
  <aside class="side" aria-label="Main">
    <div class="side-brand"><img src="../media/em-logo-white.webp" width="594" height="400" alt="EM Tinting"><span>Shop manager</span></div>
    <button class="side-search" type="button" data-search>${icon('search')}<span>Search</span><kbd>⌘K</kbd></button>
    <nav class="side-nav">${VIEWS.map(v => `<a href="#/${v.id}" data-view="${v.id}" title="${v.label}">${icon(v.icon)}<span>${v.label}</span><i class="count" data-count="${v.id}"></i></a>`).join('')}</nav>
    <div class="side-foot">
      <button class="side-item" type="button" data-collapse title="Collapse sidebar">${icon('sidebar')}<span>Collapse</span></button>
      <button class="side-item" type="button" data-logout title="Sign out">${icon('logout')}<span>Sign out</span></button>
    </div>
  </aside>
  <div class="main">
    <header class="top">
      <h1 class="top-title" id="topTitle"></h1>
      <div class="top-actions">
        <button class="icon-btn" type="button" data-search aria-label="Search">${icon('search')}</button>
        <button class="icon-btn" type="button" data-refresh aria-label="Refresh">${icon('refresh')}</button>
        <button class="btn primary" type="button" data-new>${icon('plus')}<span>New</span></button>
      </div>
    </header>
    <div id="view" class="view"><div class="loading-screen"><span class="spinner"></span>Loading your shop…</div></div>
  </div>
  <nav class="tabbar" aria-label="Main">
    ${VIEWS.filter(v => v.tab).map(v => `<a href="#/${v.id}" data-view="${v.id}">${icon(v.icon)}<span>${v.label}</span><i class="count" data-count="${v.id}"></i></a>`).join('')}
    <button type="button" data-more>${icon('more')}<span>More</span></button>
  </nav>`;
  app.querySelectorAll('[data-search]').forEach(b => b.onclick = openSearch);
  app.querySelector('[data-refresh]').onclick = e => busy(e.currentTarget, refresh, 'Up to date');
  app.querySelector('[data-new]').onclick = openNewMenu;
  app.querySelector('[data-more]').onclick = openMore;
  app.querySelector('[data-collapse]').onclick = () => { app.classList.toggle('side-mini'); localStorage.setItem('emx_side', app.classList.contains('side-mini') ? 'mini' : ''); };
  app.querySelector('[data-logout]').onclick = async () => { await db.auth.signOut(); location.reload(); };
  window.addEventListener('hashchange', route);
  onChange(updateCounts);
  refresh().then(() => { route(); handleDeepLink(); }).catch(e => {
    app.querySelector('#view').innerHTML = `<div class="empty">${icon('inbox')}<h3>Couldn't load your data</h3><p>${esc(e.message)}</p><button class="btn primary" onclick="location.reload()">Try again</button></div>`;
  });
  // stay fresh when coming back to the app
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - lastLoad > 60000) refresh().catch(() => {}); });
}
let lastLoad = 0;
async function refresh() { const failed = await loadAll(); lastLoad = Date.now(); if (failed.length) toast('Some data could not load: ' + failed.join(', '), 'err'); rerender(); }
export function rerender() { if (current && current.view.render && store.loaded) mount(current); }

function route() {
  const id = (location.hash.match(/^#\/([\w-]+)/) || [])[1] || 'calendar';
  const v = VIEWS.find(x => x.id === id) || VIEWS[0];
  if (!store.loaded) return;
  if (current !== v) { current = v; mount(v, true); } else mount(v);
  if (location.hash.includes('?')) { handleDeepLink(); history.replaceState(null, '', '#/' + v.id); }
}
function mount(v, fresh) {
  const el = document.getElementById('view');
  if (cleanup) { try { cleanup(); } catch (e) { /* ignore */ } cleanup = null; }
  document.getElementById('topTitle').textContent = v.label;
  document.title = v.label + ' · EM Tinting CRM';
  app.querySelectorAll('[data-view]').forEach(a => a.classList.toggle('on', a.dataset.view === v.id));
  if (fresh) { el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter'); el.scrollTop = 0; }
  cleanup = v.view.render(el) || null;
}

function updateCounts() {
  const n = openLeadCount();
  app.querySelectorAll('[data-count="pipeline"]').forEach(c => { c.textContent = n || ''; c.hidden = !n; });
  const f = followUpCount();
  app.querySelectorAll('[data-count="followups"]').forEach(c => { c.textContent = f || ''; c.hidden = !f; });
}

// ------------------------------------------------------------------ menus
function openNewMenu() {
  const s = sheet({ title: 'Create', body: `<div class="menu-grid">
    <button data-k="appt">${icon('calendar')}<b>Appointment</b><small>Book a vehicle in</small></button>
    <button data-k="customer">${icon('users')}<b>Customer</b><small>Add a contact</small></button>
    <button data-k="quote">${icon('quote')}<b>Proposal</b><small>Options with prices &amp; specs</small></button>
    <button data-k="arch">${icon('quote')}<b>Architectural quote</b><small>Commercial glass by sq ft</small></button>
    <button data-k="invoice">${icon('dollar')}<b>Invoice</b><small>Bill a customer &amp; send a pay link</small></button>
  </div>` });
  s.$('[data-k=appt]').onclick = () => { s.close(); newAppointmentSheet(); };
  s.$('[data-k=customer]').onclick = () => { s.close(); newCustomerSheet(); };
  s.$('[data-k=quote]').onclick = () => { s.close(); newQuoteSheet(); };
  s.$('[data-k=invoice]').onclick = () => { s.close(); import('./billing.js').then(m => m.newInvoiceSheet()); };
  s.$('[data-k=arch]').onclick = () => { s.close(); import('./arch.js').then(m => m.archQuoteSheet()); };
}
function openMore() {
  const s = sheet({ title: 'More', body: `<div class="menu-list">${VIEWS.filter(v => !v.tab).map(v => `<a href="#/${v.id}">${icon(v.icon)}<span>${v.label}</span>${icon('right', 'chev')}</a>`).join('')}
    <button type="button" data-logout>${icon('logout')}<span>Sign out</span></button></div>` });
  s.$$('a').forEach(a => a.addEventListener('click', () => s.close()));
  s.$('[data-logout]').onclick = async () => { await db.auth.signOut(); location.reload(); };
}

// ------------------------------------------------------------------ global search (⌘K)
function searchIndex() {
  const out = [];
  for (const c of store.customers) out.push({ kind: 'Customer', icon: 'users', title: fullName(c), sub: [phoneFmt(c.phone), c.email].filter(Boolean).join(' · '),
    hay: [fullName(c), c.phone, String(c.phone || '').replace(/\D/g, ''), c.email, c.company].join(' '), open: () => openCustomer(c.id) });
  for (const b of store.bookings) {
    const c = customerOf(b);
    out.push({ kind: 'Appointment', icon: 'calendar', title: `${fullName(c)} · ${b.service}`, sub: `${dateLabel(b.appointment_date)} ${timeLabel(b.appointment_time)} · ${vehicleOf(b)}`,
      hay: [fullName(c), b.service, vehicleOf(b), b.vin, b.vehicle_color, b.appointment_date, c?.phone].join(' '), open: () => openAppointment(b.id) });
    if (b.status !== 'cancelled' && bookingValue(b) > 0) out.push({ kind: 'Invoice', icon: 'receipt', title: `${invoiceNo(b)} · ${fullName(c)}`, sub: `${money(bookingValue(b))} · ${dateLabel(b.appointment_date)}`,
      hay: [invoiceNo(b), fullName(c), vehicleOf(b)].join(' '), open: () => openInvoice(b.id) });
    if (vehicleOf(b) || b.vin) out.push({ kind: 'Vehicle', icon: 'car', title: vehicleOf(b) || b.vin, sub: `${fullName(c)}${b.vin ? ' · VIN ' + b.vin : ''}${b.vehicle_color ? ' · ' + b.vehicle_color : ''}`,
      hay: [vehicleOf(b), b.vin, b.vehicle_color, fullName(c)].join(' '), open: () => openCustomer(b.customer_id) });
  }
  for (const q of store.quotes) out.push({ kind: 'Quote', icon: 'quote', title: `${quoteNo(q)} · ${fullName(customerOf(q))}`, sub: `${q.service} · ${money(q.amount)}`,
    hay: [quoteNo(q), fullName(customerOf(q)), q.service, vehicleOf(q)].join(' '), open: () => openQuote(q.id) });
  for (const w of store.warranties) out.push({ kind: 'Warranty', icon: 'shield', title: `Warranty · ${fullName(customerOf(w))}`, sub: [vehicleOf(w), w.film_package, w.shade].filter(Boolean).join(' · '),
    hay: [fullName(customerOf(w)), vehicleOf(w), w.vin, w.film_roll_number].join(' '), open: () => openWarranty(w.id) });
  // de-duplicate vehicles
  const seen = new Set();
  return out.filter(r => r.kind !== 'Vehicle' || (!seen.has(r.title + r.sub) && seen.add(r.title + r.sub)));
}
function openSearch() {
  if (document.querySelector('.search-pop')) return;
  const idx = searchIndex();
  const el = document.createElement('div');
  el.className = 'search-pop';
  el.innerHTML = `<div class="search-scrim"></div><div class="search-box" role="dialog" aria-label="Search">
    <label class="search-input">${icon('search')}<input type="search" placeholder="Search customers, vehicles, VIN, invoices, quotes…" aria-label="Search" autocomplete="off"><kbd>esc</kbd></label>
    <div class="search-results" role="listbox"></div></div>`;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('open'));
  const input = el.querySelector('input'), list = el.querySelector('.search-results');
  let sel = 0, rows = [];
  const close = () => { el.classList.remove('open'); setTimeout(() => el.remove(), 180); };
  const draw = () => {
    const terms = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    rows = terms.length ? idx.filter(r => { const h = r.hay.toLowerCase(); return terms.every(t => h.includes(t)); }).slice(0, 40) : [];
    sel = Math.min(sel, Math.max(0, rows.length - 1));
    list.innerHTML = !terms.length ? `<p class="search-hint">Try a name, phone number, “Tesla”, a VIN, or an invoice number like EM-1A2B.</p>`
      : rows.length ? rows.map((r, i) => `<button class="search-row${i === sel ? ' on' : ''}" data-i="${i}" role="option">${icon(r.icon)}<span><b>${esc(r.title)}</b><small>${esc(r.sub)}</small></span><em>${r.kind}</em></button>`).join('')
      : `<p class="search-hint">No matches for “${esc(input.value)}”.</p>`;
  };
  const go = i => { const r = rows[i]; if (!r) return; close(); r.open(); };
  input.addEventListener('input', () => { sel = 0; draw(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { sel = Math.min(rows.length - 1, sel + 1); draw(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
    else if (e.key === 'Enter') go(sel);
    else if (e.key === 'Escape') close();
  });
  list.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) go(+b.dataset.i); });
  el.querySelector('.search-scrim').onclick = close;
  draw(); setTimeout(() => input.focus(), 30);
}
document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && app.classList.contains('ready')) { e.preventDefault(); openSearch(); }
  else if (e.key === 'Escape' && !document.querySelector('.search-pop')) closeTopSheet();
});

// deep links from emails/notifications: #/calendar?appt=<id>, #/customers?id=<id>
function handleDeepLink() {
  const p = new URLSearchParams((location.hash.split('?')[1] || ''));
  if (p.get('appt')) openAppointment(p.get('appt'));
  else if (p.get('customer')) openCustomer(p.get('customer'));
  else if (p.get('quote')) openQuote(p.get('quote'));
  else if (p.get('invoice')) openInvoice(p.get('invoice'));
}

// ------------------------------------------------------------------ Mac: Messages often ignores the prefilled text, so copy it first
if (/Macintosh/.test(navigator.userAgent) && !('ontouchend' in document)) document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('a[href^="sms:"]'); if (!a) return;
  const m = a.href.match(/[?&]body=([^&]*)/), body = m ? decodeURIComponent(m[1]) : '';
  if (body && navigator.clipboard) navigator.clipboard.writeText(body).then(() => toast('Message copied — paste it into Messages')).catch(() => {});
}, true);

// ------------------------------------------------------------------ PWA
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

boot();
