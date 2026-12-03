// Calendar: month / week / day with pointer-based drag & drop (mouse + touch). Default screen.
import { store, customerOf, fullName, vehicleOf, esc, icon, ymd, parseYmd, addDays, todayYmd, timeLabel, pad, apptStatus, STATUS,
  update, logActivity, toast, money, bookingValue, onChange } from './core.js';
import { openAppointment, newAppointmentSheet } from './appointment.js';

const START_H = 8, END_H = 22, HOUR_PX = 56;
const state = { mode: null, cursor: new Date() };
const mobile = () => matchMedia('(max-width: 760px)').matches;

const durationH = b => {
  const s = (b.service + ' ' + (b.tint_package || '')).toLowerCase();
  if (/full body|colored ppf|color change/.test(s)) return 8;
  if (/ppf|paint protection|coating|correction/.test(s)) return 5;
  if (/windshield|strip|removal|front two/.test(s) && !/full/.test(s)) return 1.5;
  return 2.5;
};
// invoice-only records (no shop visit) stay off the calendar
const visible = () => store.bookings.filter(b => (b.status !== 'cancelled' || state.showCancelled) && !String(b.notes || '').startsWith('Invoice only'));

export default {
  render(el) {
    if (!state.mode) state.mode = mobile() ? 'day' : (localStorage.getItem('emx_cal') || 'week');
    draw(el);
    const off = onChange(() => draw(el));
    const onResize = () => { if (mobile() && state.mode === 'week') { state.mode = 'day'; draw(el); } };
    addEventListener('resize', onResize);
    return () => { off(); removeEventListener('resize', onResize); };
  }
};

function title() {
  const d = state.cursor;
  if (state.mode === 'month') return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  if (state.mode === 'day') return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const s = weekStart(d), e = addDays(s, 6);
  return s.getMonth() === e.getMonth() ? `${s.toLocaleDateString('en-US', { month: 'long' })} ${s.getDate()} – ${e.getDate()}` : `${s.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${e.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
}
const weekStart = d => addDays(d, -d.getDay());

function draw(el) {
  const today = todayYmd();
  const upcoming = visible().filter(b => b.appointment_date >= today && b.status !== 'completed' && b.status !== 'cancelled');
  const weekEnd = ymd(addDays(new Date(), 7));
  const thisWeek = upcoming.filter(b => b.appointment_date < weekEnd);
  el.innerHTML = `
  <div class="cal">
    <div class="cal-bar">
      <div class="cal-nav">
        <button class="btn ghost sm" data-go="today">Today</button>
        <button class="icon-btn" data-go="-1" aria-label="Previous">${icon('left')}</button>
        <button class="icon-btn" data-go="1" aria-label="Next">${icon('right')}</button>
        <h2 class="cal-title">${title()}</h2>
      </div>
      <div class="cal-tools">
        <span class="cal-stat">${thisWeek.length} left this week · ${money(thisWeek.reduce((s, b) => s + bookingValue(b), 0))}</span>
        <div class="seg" role="tablist">${['month', 'week', 'day'].map(m => `<button role="tab" data-mode="${m}" class="${state.mode === m ? 'on' : ''}"${m === 'week' ? ' data-desk' : ''}>${m[0].toUpperCase() + m.slice(1)}</button>`).join('')}</div>
      </div>
    </div>
    <div class="cal-body cal-${state.mode}">${state.mode === 'month' ? monthGrid() : state.mode === 'week' ? timeGrid(7) : timeGrid(1)}</div>
    ${state.mode === 'day' ? dayAgenda() : ''}
  </div>`;
  el.querySelectorAll('[data-go]').forEach(b => b.onclick = () => {
    const g = b.dataset.go, d = state.cursor;
    if (g === 'today') state.cursor = new Date();
    else if (state.mode === 'month') state.cursor = new Date(d.getFullYear(), d.getMonth() + Number(g), 1);
    else state.cursor = addDays(d, Number(g) * (state.mode === 'week' ? 7 : 1));
    draw(el);
  });
  el.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { state.mode = b.dataset.mode; if (!mobile()) localStorage.setItem('emx_cal', state.mode); draw(el); });
  el.querySelectorAll('[data-appt]').forEach(a => a.addEventListener('click', e => { if (a.dataset.dragged) { delete a.dataset.dragged; return; } e.stopPropagation(); openAppointment(a.dataset.appt); }));
  el.querySelectorAll('[data-slot]').forEach(s => s.addEventListener('click', e => { if (e.target.closest('[data-appt]')) return; const [d, t] = s.dataset.slot.split('|'); newAppointmentSheet({ date: d, time: t }); }));
  el.querySelectorAll('[data-day]').forEach(s => s.addEventListener('click', e => {
    if (e.target.closest('[data-appt]')) return;
    if (e.target.closest('.m-num')) { state.cursor = parseYmd(s.dataset.day); state.mode = 'day'; return draw(el); }
    newAppointmentSheet({ date: s.dataset.day });
  }));
  // swipe between days/weeks on phones
  const body = el.querySelector('.cal-body'); let sx = null, sy = null;
  body.addEventListener('touchstart', e => { if (e.target.closest('[data-appt]')) return; sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  body.addEventListener('touchend', e => { if (sx === null) return; const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; sx = null;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) el.querySelector(`[data-go="${dx < 0 ? 1 : -1}"]`).click(); });
  const dn = el.querySelector('[data-day-new]'); if (dn) dn.onclick = () => newAppointmentSheet({ date: ymd(state.cursor) });
  enableDrag(el);
  const now = el.querySelector('.now-line'); if (now && state.scrolled !== ymd(state.cursor) + state.mode) { state.scrolled = ymd(state.cursor) + state.mode; const sc = el.querySelector('.tg-scroll'); if (sc) sc.scrollTop = Math.max(0, now.offsetTop - 160); }
  else { const sc = el.querySelector('.tg-scroll'); if (sc && !now) sc.scrollTop = (17 - START_H) * HOUR_PX - 120; }
}

function chip(b, extra = '') {
  const c = customerOf(b), st = apptStatus(b);
  return `<button class="ev s-${STATUS[st].tone}${extra}" data-appt="${b.id}" title="${esc(fullName(c))} · ${esc(b.service)}">
    <b>${timeLabel(b.appointment_time).replace(':00', '')} ${esc(fullName(c))}</b><small>${esc(vehicleOf(b) || b.service)}</small></button>`;
}

function monthGrid() {
  const first = new Date(state.cursor.getFullYear(), state.cursor.getMonth(), 1), start = addDays(first, -first.getDay()), today = todayYmd();
  const byDay = {}; for (const b of visible()) (byDay[b.appointment_date] ||= []).push(b);
  let html = `<div class="m-head">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => `<span>${d}</span>`).join('')}</div><div class="m-grid">`;
  for (let i = 0; i < 42; i++) {
    const d = addDays(start, i), k = ymd(d), list = (byDay[k] || []).sort((a, b) => String(a.appointment_time).localeCompare(b.appointment_time));
    const blocked = store.blocked_dates.some(x => x.appointment_date === k);
    html += `<div class="m-cell${d.getMonth() !== first.getMonth() ? ' out' : ''}${k === today ? ' today' : ''}${blocked ? ' blocked' : ''}" data-day="${k}" data-drop="${k}">
      <span class="m-num">${d.getDate()}</span>${list.slice(0, 3).map(b => chip(b)).join('')}${list.length > 3 ? `<span class="m-more">+${list.length - 3} more</span>` : ''}
      ${list.length ? `<span class="m-dots">${list.map(b => `<i class="s-${STATUS[apptStatus(b)].tone}"></i>`).join('')}</span>` : ''}</div>`;
  }
  return html + '</div>';
}

function timeGrid(days) {
  const start = days === 7 ? weekStart(state.cursor) : new Date(state.cursor), today = todayYmd(), now = new Date();
  const cols = Array.from({ length: days }, (_, i) => addDays(start, i));
  const hours = Array.from({ length: END_H - START_H }, (_, i) => START_H + i);
  const head = `<div class="tg-head" style="--cols:${days}"><span></span>${cols.map(d => { const k = ymd(d); return `<span class="${k === today ? 'today' : ''}"><small>${d.toLocaleDateString('en-US', { weekday: 'short' })}</small><b>${d.getDate()}</b></span>`; }).join('')}</div>`;
  const body = cols.map(d => {
    const k = ymd(d), list = visible().filter(b => b.appointment_date === k);
    const blocked = store.blocked_dates.find(x => x.appointment_date === k);
    // lay out overlapping appointments side by side
    const evs = list.map(b => { const [h, m] = String(b.appointment_time || '18:00').split(':').map(Number); const top = Math.max(0, (h + m / 60 - START_H)) * HOUR_PX; return { b, top, h: Math.max(40, Math.min(durationH(b), END_H - h - m / 60) * HOUR_PX - 4) }; })
      .sort((a, b) => a.top - b.top);
    const lanes = []; evs.forEach(e => { let l = lanes.findIndex(end => end <= e.top); if (l < 0) { l = lanes.length; lanes.push(0); } lanes[l] = e.top + e.h; e.lane = l; });
    const n = Math.max(1, lanes.length);
    const slots = hours.flatMap(h => [0, 30].map(m => `<div class="tg-slot" data-slot="${k}|${pad(h)}:${pad(m)}" data-drop="${k}|${pad(h)}:${pad(m)}"></div>`)).join('');
    const nowLine = k === today && now.getHours() >= START_H && now.getHours() < END_H ? `<div class="now-line" style="top:${(now.getHours() + now.getMinutes() / 60 - START_H) * HOUR_PX}px"></div>` : '';
    return `<div class="tg-col${k === today ? ' today' : ''}${blocked ? ' blocked' : ''}">${slots}${nowLine}${blocked ? `<div class="tg-blocked">Blocked${blocked.reason ? ' · ' + esc(blocked.reason) : ''}</div>` : ''}
      ${evs.map(e => { const c = customerOf(e.b), st = apptStatus(e.b); return `<button class="tg-ev s-${STATUS[st].tone}" data-appt="${e.b.id}" style="top:${e.top}px;height:${e.h}px;left:calc(${e.lane / n * 100}% + 2px);width:calc(${100 / n}% - 4px)">
        <b>${esc(fullName(c))}</b><small>${timeLabel(e.b.appointment_time)} · ${esc(e.b.service)}</small>${e.h > 70 ? `<small>${esc(vehicleOf(e.b))}</small>` : ''}</button>`; }).join('')}</div>`;
  }).join('');
  return `${head}<div class="tg-scroll"><div class="tg" style="--cols:${days};--hour:${HOUR_PX}px"><div class="tg-hours">${hours.map(h => `<span>${h % 12 || 12} ${h >= 12 ? 'PM' : 'AM'}</span>`).join('')}</div>${body}</div></div>`;
}

function dayAgenda() {
  const k = ymd(state.cursor), list = visible().filter(b => b.appointment_date === k).sort((a, b) => String(a.appointment_time).localeCompare(b.appointment_time));
  if (!list.length) return `<div class="agenda empty-day"><p>No appointments ${k === todayYmd() ? 'today' : 'this day'}.</p><button class="btn ghost sm" data-day-new>${icon('plus')}Book one</button></div>`;
  return `<div class="agenda">${list.map(b => { const c = customerOf(b), st = apptStatus(b); return `<button class="agenda-row" data-appt="${b.id}"><time>${timeLabel(b.appointment_time)}</time><span><b>${esc(fullName(c))}</b><small>${esc(b.service)} · ${esc(vehicleOf(b))}</small></span><span class="badge t-${STATUS[st].tone}">${STATUS[st].label}</span></button>`; }).join('')}</div>`;
}

// ------------------------------------------------------------------ drag & drop
function enableDrag(root) {
  root.querySelectorAll('[data-appt]').forEach(evEl => {
    if (evEl.closest('.agenda')) return;
    let timer = null, start = null, drag = null;
    const begin = e => {
      const b = store.bookings.find(x => x.id === evEl.dataset.appt); if (!b) return;
      drag = { b, ghost: evEl.cloneNode(true), over: null };
      const r = evEl.getBoundingClientRect();
      drag.dx = start.x - r.left; drag.dy = start.y - r.top;
      Object.assign(drag.ghost.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', zIndex: 90, pointerEvents: 'none' });
      drag.ghost.classList.add('drag-ghost'); document.body.appendChild(drag.ghost);
      evEl.classList.add('drag-src'); root.classList.add('dragging');
      if (navigator.vibrate) navigator.vibrate(12);
    };
    evEl.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      start = { x: e.clientX, y: e.clientY, id: e.pointerId, touch: e.pointerType !== 'mouse' };
      if (start.touch) timer = setTimeout(() => { begin(e); evEl.setPointerCapture(start.id); }, 320);
    });
    evEl.addEventListener('pointermove', e => {
      if (!start) return;
      if (!drag) {
        if (start.touch) { if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) { clearTimeout(timer); start = null; } return; }
        if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 6) return;
        begin(e); evEl.setPointerCapture(start.id);
      }
      e.preventDefault();
      drag.ghost.style.left = (e.clientX - drag.dx) + 'px'; drag.ghost.style.top = (e.clientY - drag.dy) + 'px';
      const t = document.elementsFromPoint(e.clientX, e.clientY - drag.dy + 6).find(x => x.dataset && x.dataset.drop);
      if (drag.over !== t) { drag.over?.classList.remove('drop-on'); drag.over = t; t?.classList.add('drop-on'); }
    });
    const end = async () => {
      clearTimeout(timer);
      if (!drag) { start = null; return; }
      const { b, ghost, over } = drag; drag = null; start = null;
      ghost.remove(); evEl.classList.remove('drag-src'); root.classList.remove('dragging'); over?.classList.remove('drop-on');
      evEl.dataset.dragged = '1'; setTimeout(() => delete evEl.dataset.dragged, 50);
      if (!over) return;
      const [date, hm] = over.dataset.drop.split('|');
      const time = hm ? hm + ':00' : b.appointment_time;
      if (date === b.appointment_date && String(time).slice(0, 5) === String(b.appointment_time).slice(0, 5)) return;
      await moveAppointment(b, date, time);
    };
    evEl.addEventListener('pointerup', end); evEl.addEventListener('pointercancel', end);
    evEl.addEventListener('contextmenu', e => { if (drag || timer) e.preventDefault(); });
  });
}

async function moveAppointment(b, date, time) {
  const before = { appointment_date: b.appointment_date, appointment_time: b.appointment_time };
  try {
    await update('bookings', b.id, { appointment_date: date, appointment_time: time, updated_at: new Date().toISOString() });
    logActivity('appointment', `Rescheduled to ${parseYmd(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} ${timeLabel(time)}`, { booking_id: b.id, customer_id: b.customer_id });
    const t = document.querySelector('#toasts .toast:last-child');
    toast(`Moved ${fullName(customerOf(b))} to ${parseYmd(date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} ${timeLabel(time)}`);
    offerUndo(b, before); void t;
  } catch (e) { toast('Could not move appointment: ' + e.message, 'err'); }
}
function offerUndo(b, before) {
  const host = document.getElementById('toasts'); const last = host && host.lastElementChild; if (!last) return;
  const btn = document.createElement('button'); btn.className = 'toast-act'; btn.textContent = 'Undo';
  btn.onclick = async () => { btn.disabled = true; try { await update('bookings', b.id, before); toast('Move undone'); } catch (e) { toast(e.message, 'err'); } };
  last.appendChild(btn);
}
