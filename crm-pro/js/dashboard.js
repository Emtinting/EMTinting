// Insights: revenue, pipeline conversion, service mix, lead sources — all computed live from the CRM tables.
import { store, esc, money, customerOf, fullName, bookingTotals, bookingValue, ymd, parseYmd, addDays, todayYmd, dateLabel, timeLabel, onChange, icon, apptStatus } from './core.js';
import { openAppointment } from './appointment.js';

const RANGES = { '30': 'Last 30 days', '90': 'Last 90 days', ytd: 'Year to date', '365': 'Last 12 months', all: 'All time' };
const CATS = [['PPF', /ppf|paint protection/i], ['Windshield', /windshield/i], ['Removal', /removal/i], ['Ceramic', /ceramic/i], ['Carbon', /carbon/i], ['Commercial / flat', /window(s)? \d|in x|commercial|residential/i], ['Window tint', /tint|window/i]];
const category = s => (CATS.find(([, re]) => re.test(s || '')) || ['Other'])[0];
const sourceOf = b => { const n = (b.notes || '') + ' ' + (b.source || ''); if (/AI chat/i.test(n)) return 'AI chat'; if (b.quote_id) return 'Quote'; if (/website/i.test(b.source)) return 'Website'; if (/crm/i.test(b.source)) return 'Phone / walk-in'; return b.source || 'Other'; };

function rangeStart(r) {
  const now = new Date();
  if (r === 'all') return '0000-01-01';
  if (r === 'ytd') return `${now.getFullYear()}-01-01`;
  return ymd(addDays(now, -Number(r)));
}

// earned revenue items: completed bookings + completed jobs that never had a booking (legacy CRM)
function earned() {
  const out = [];
  for (const b of store.bookings) if (b.status === 'completed') out.push({ date: (b.checked_out_at || '').slice(0, 10) || b.appointment_date, amount: bookingValue(b), service: b.service, src: sourceOf(b), id: b.id, kind: 'booking' });
  for (const j of store.jobs) if (j.status === 'completed' && !j.booking_id) out.push({ date: (j.completed_at || j.created_at || '').slice(0, 10), amount: Number(j.total_amount) || 0, service: j.service, src: j.quote_id ? 'Quote' : 'Other', id: j.id, kind: 'job' });
  return out;
}

export default {
  render(el) {
    let range = localStorage.getItem('emx_range') || '90';
    if (!RANGES[range]) range = '90';
    let hoverBar = null;
    const draw = () => {
      const from = rangeStart(range), today = todayYmd();
      const rev = earned().filter(x => x.date >= from && x.date <= today);
      const revenue = rev.reduce((s, x) => s + x.amount, 0);
      const jobs = rev.length, avg = jobs ? revenue / jobs : 0;
      const active = store.bookings.filter(b => b.status !== 'cancelled');
      const upcoming = active.filter(b => b.status !== 'completed' && b.appointment_date >= today).sort((a, b) => (a.appointment_date + a.appointment_time).localeCompare(b.appointment_date + b.appointment_time));
      const booked = upcoming.reduce((s, b) => s + bookingValue(b), 0);
      const unclosed = active.filter(b => b.status !== 'completed' && b.appointment_date < today);
      const outstanding = store.bookings.filter(b => b.status === 'completed').reduce((s, b) => s + bookingTotals(b).balance, 0);
      // conversion inside range
      const inR = iso => iso && String(iso).slice(0, 10) >= from;
      const leads = store.booking_attempts.filter(a => (a.phone || a.email) && inR(a.first_seen_at)).length;
      const quotes = store.quotes.filter(q => inR(q.created_at));
      const sentQ = quotes.filter(q => q.sent_at || ['accepted', 'declined'].includes(q.status)), wonQ = quotes.filter(q => q.status === 'accepted');
      const newBookings = store.bookings.filter(b => inR(b.created_at));
      const cancelled = newBookings.filter(b => b.status === 'cancelled').length;
      const completedN = newBookings.filter(b => b.status === 'completed').length;
      // monthly series (last 12 months, or range months)
      const months = []; const end = new Date(); end.setDate(1);
      const nMonths = range === '30' ? 3 : range === '90' ? 6 : 12;
      for (let i = nMonths - 1; i >= 0; i--) { const d = new Date(end.getFullYear(), end.getMonth() - i, 1); months.push({ key: ymd(d).slice(0, 7), label: d.toLocaleDateString('en-US', { month: 'short' }), earned: 0, booked: 0 }); }
      for (const x of earned()) { const m = months.find(m => m.key === String(x.date).slice(0, 7)); if (m) m.earned += x.amount; }
      for (const b of active) if (b.status !== 'completed') { const m = months.find(m => m.key === b.appointment_date.slice(0, 7)); if (m) m.booked += bookingValue(b); }
      const mix = {}; for (const x of rev) mix[category(x.service)] = (mix[category(x.service)] || 0) + x.amount;
      const bookMix = {}; for (const b of newBookings.filter(b => b.status !== 'cancelled')) bookMix[category(b.service)] = (bookMix[category(b.service)] || 0) + 1;
      const src = {}; for (const b of newBookings) src[sourceOf(b)] = (src[sourceOf(b)] || 0) + 1;
      for (const a of store.booking_attempts.filter(a => (a.phone || a.email) && !a.completed && inR(a.first_seen_at))) { const k = /AI chat/.test(a.notes || '') ? 'AI chat' : 'Website'; src[k + ' (unbooked)'] = (src[k + ' (unbooked)'] || 0) + 1; }

      el.innerHTML = `<div class="page dash">
        <div class="list-tools"><div class="seg" role="tablist">${Object.entries(RANGES).map(([k, l]) => `<button data-r="${k}" class="${k === range ? 'on' : ''}">${l}</button>`).join('')}</div></div>
        <div class="kpis">
          ${kpi('Earned revenue', money(revenue), `${jobs} completed job${jobs === 1 ? '' : 's'}`)}
          ${kpi('Booked ahead', money(booked), `${upcoming.length} upcoming appointment${upcoming.length === 1 ? '' : 's'}`)}
          ${kpi('Average ticket', money(avg), 'Completed work')}
          ${kpi('Quote win rate', sentQ.length ? Math.round(wonQ.length / sentQ.length * 100) + '%' : '—', `${wonQ.length} of ${sentQ.length} sent`)}
          ${kpi('Outstanding', money(outstanding), 'Unpaid balances', outstanding > 0)}
        </div>
        ${unclosed.length ? `<div class="callout"><b>${unclosed.length} past appointment${unclosed.length > 1 ? 's are' : ' is'} still open</b><p class="muted">Mark them completed (or cancelled / no-show) so revenue and reminders stay accurate.</p>
          <div class="chips">${unclosed.slice(-8).reverse().map(b => `<button class="chip" data-appt="${b.id}">${esc(fullName(customerOf(b)))} · ${dateLabel(b.appointment_date, { month: 'short', day: 'numeric' })}</button>`).join('')}</div></div>` : ''}
        <div class="dash-grid">
          <section class="panel span-2"><header><h3>Revenue by month</h3><div class="legend"><span><i class="sw sw-a"></i>Earned</span><span><i class="sw sw-b"></i>Booked</span></div></header>${barChart(months)}</section>
          <section class="panel"><header><h3>Funnel</h3><small class="muted">${RANGES[range]}</small></header>
            ${funnel([['Website leads', leads], ['Quotes created', quotes.length], ['Appointments booked', newBookings.length - cancelled], ['Completed', completedN]])}
            <p class="muted small">${cancelled} cancelled in this period.</p></section>
          <section class="panel"><header><h3>Revenue by service</h3></header>${hbars(mix, money) || '<p class="empty sm">No completed work in this period.</p>'}</section>
          <section class="panel"><header><h3>Bookings by service</h3></header>${hbars(bookMix, n => n) || '<p class="empty sm">No bookings in this period.</p>'}</section>
          <section class="panel"><header><h3>Lead sources</h3></header>${hbars(src, n => n) || '<p class="empty sm">No leads in this period.</p>'}</section>
          <section class="panel span-2"><header><h3>Next up</h3></header>
            <div class="rows">${upcoming.slice(0, 6).map(b => `<button class="row-item" data-appt="${b.id}"><span class="row-date"><b>${parseYmd(b.appointment_date).getDate()}</b><small>${dateLabel(b.appointment_date, { month: 'short' })}</small></span>
              <span class="row-main"><b>${esc(fullName(customerOf(b)))}</b><small>${esc(b.service)} · ${timeLabel(b.appointment_time)}</small></span><span class="row-amt">${bookingValue(b) ? money(bookingValue(b)) : ''}</span></button>`).join('') || '<p class="empty sm">No upcoming appointments.</p>'}</div></section>
        </div></div>`;
      el.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { range = b.dataset.r; try { localStorage.setItem('emx_range', range); } catch (e) { /* ignore */ } draw(); });
      el.querySelectorAll('[data-appt]').forEach(b => b.onclick = () => openAppointment(b.dataset.appt));
      // chart hover / tap
      const tip = el.querySelector('.chart-tip');
      el.querySelectorAll('.bar-hit').forEach(h => {
        const show = () => { const m = months[+h.dataset.i]; el.querySelectorAll('.bar-hit').forEach(x => x.classList.toggle('on', x === h));
          tip.innerHTML = `<b>${m.label} ${m.key.slice(0, 4)}</b><span>Earned ${money(m.earned)}</span><span>Booked ${money(m.booked)}</span>`; tip.hidden = false;
          const r = h.getBoundingClientRect(), p = tip.parentElement.getBoundingClientRect(); tip.style.left = Math.min(p.width - 150, Math.max(0, r.left - p.left + r.width / 2 - 70)) + 'px'; hoverBar = +h.dataset.i; };
        h.addEventListener('pointerenter', show); h.addEventListener('click', show); h.addEventListener('focus', show);
      });
      el.querySelector('.chart')?.addEventListener('pointerleave', () => { tip.hidden = true; el.querySelectorAll('.bar-hit').forEach(x => x.classList.remove('on')); hoverBar = null; });
      if (hoverBar != null) el.querySelector(`.bar-hit[data-i="${hoverBar}"]`)?.dispatchEvent(new Event('pointerenter'));
    };
    draw(); return onChange(draw);
  }
};

const kpi = (label, value, sub, hot) => `<div class="kpi"><small>${label}</small><b class="${hot ? 'hot' : ''}">${value}</b><span>${sub}</span></div>`;

function barChart(months) {
  const max = Math.max(1, ...months.map(m => m.earned + m.booked));
  const nice = (() => { const p = Math.pow(10, Math.floor(Math.log10(max))); return Math.ceil(max / p) * p; })();
  const W = 600, H = 220, padL = 44, padB = 26, cw = (W - padL) / months.length, bw = Math.min(42, cw * .56);
  const y = v => H - padB - (v / nice) * (H - padB - 12);
  const ticks = [0, .5, 1].map(f => nice * f);
  return `<div class="chart"><div class="chart-tip" hidden></div><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Revenue by month">
    ${ticks.map(t => `<line x1="${padL}" x2="${W}" y1="${y(t)}" y2="${y(t)}" class="grid-l"/><text x="${padL - 8}" y="${y(t) + 4}" text-anchor="end" class="ax">${t >= 1000 ? '$' + (t / 1000).toFixed(t % 1000 ? 1 : 0) + 'k' : '$' + t}</text>`).join('')}
    ${months.map((m, i) => { const x = padL + i * cw + (cw - bw) / 2, e = y(m.earned), bk = y(m.earned + m.booked);
      return `<g><rect x="${x}" y="${bk}" width="${bw}" height="${Math.max(0, e - bk)}" rx="3" class="bar-b"/><rect x="${x}" y="${e}" width="${bw}" height="${Math.max(0, H - padB - e)}" rx="3" class="bar-a"/>
      <text x="${x + bw / 2}" y="${H - 8}" text-anchor="middle" class="ax">${m.label}</text><rect class="bar-hit" data-i="${i}" tabindex="0" x="${padL + i * cw}" y="0" width="${cw}" height="${H - padB}"/></g>`; }).join('')}
  </svg></div>`;
}
function funnel(steps) {
  const max = Math.max(1, steps[0][1], ...steps.map(s => s[1]));
  return `<div class="funnel">${steps.map(([l, n], i) => `<div class="fn-row"><span>${l}</span><div class="fn-bar"><i style="width:${Math.max(2, n / max * 100)}%"></i></div><b>${n}</b><small>${i && steps[i - 1][1] && n <= steps[i - 1][1] ? Math.round(n / steps[i - 1][1] * 100) + '%' : ''}</small></div>`).join('')}</div>`;
}
function hbars(obj, fmt) {
  const rows = Object.entries(obj).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]); if (!rows.length) return '';
  const max = rows[0][1];
  return `<div class="hbars">${rows.map(([k, v]) => `<div class="hb"><span>${esc(k)}</span><div><i style="width:${v / max * 100}%"></i></div><b>${fmt(v)}</b></div>`).join('')}</div>`;
}
