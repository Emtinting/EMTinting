/* EM Tinting AI assistant chat widget.
 * Talks to the Cloudflare Worker at window.EM_ASSISTANT_URL. Leads the assistant collects are sent to the
 * CRM Web Leads list through the existing track-booking-attempt intake (same as the instant quote). */
(function () {
  'use strict';
  var URL_ = window.EM_ASSISTANT_URL;
  if (!URL_ || document.getElementById('emx-chat')) return;
  var CRM = 'https://neuginokjfvnkmlzhwoa.supabase.co/functions/v1/track-booking-attempt';
  var KEY = 'em_chat_v1', SID = 'em_chat_session';
  var doc = document;
  var track = function (n, p) { if (window.emTrack) window.emTrack(n, p || {}); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  function fmt(t) {
    var h = esc(t);
    h = h.replace(/(https:\/\/(?:www\.)?emtinting\.com[^\s<),]*)/g, function (u) { return '<a href="' + u + '">' + u.replace(/^https:\/\/(www\.)?/, '') + '</a>'; });
    h = h.replace(/(https:\/\/[^\s<),]+)/g, function (u, x, i, s) { return s.slice(Math.max(0, i - 6), i) === 'href="' || /emtinting\.com/.test(u) ? u : '<a href="' + u + '" target="_blank" rel="noopener">' + u + '</a>'; });
    h = h.replace(/\b(\(?346\)?[-.\s]?804[-.\s]?9135)\b/g, '<a href="tel:+13468049135">$1</a>');
    return h.replace(/\n/g, '<br>');
  }
  var state = { open: false, msgs: [] };
  try { var saved = JSON.parse(sessionStorage.getItem(KEY) || 'null'); if (saved && Array.isArray(saved.msgs)) state = saved; } catch (e) { /* ignore */ }
  function save() { try { sessionStorage.setItem(KEY, JSON.stringify({ open: state.open, msgs: state.msgs.slice(-30) })); } catch (e) { /* ignore */ } }
  function sid() {
    var v = null; try { v = sessionStorage.getItem(SID); } catch (e) { /* ignore */ }
    if (!v) { v = crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2); try { sessionStorage.setItem(SID, v); } catch (e) { /* ignore */ } }
    return v;
  }

  // only show the chat once the Worker reports it is configured (cached per visit)
  var READY = 'em_chat_ready', cached = null;
  try { cached = sessionStorage.getItem(READY); } catch (e) { /* ignore */ }
  if (cached === '1') build();
  else if (cached !== '0') {
    fetch(URL_.replace(/\/$/, '') + '/health').then(function (r) { return r.json(); }).then(function (d) {
      try { sessionStorage.setItem(READY, d && d.ready ? '1' : '0'); } catch (e) { /* ignore */ }
      if (d && d.ready) build();
    }).catch(function () { /* stay hidden */ });
  }

  function build() {
  var root = doc.createElement('div');
  root.id = 'emx-chat';
  root.innerHTML =
    '<button type="button" class="emc-fab" aria-expanded="false" aria-controls="emc-panel"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.2 3.6c-.5.4-1.3.1-1.3-.6V16A2.5 2.5 0 0 1 4 13.5z" fill="currentColor"/></svg><span>Ask EM</span></button>' +
    '<section class="emc-panel" id="emc-panel" role="dialog" aria-label="EM Tinting assistant" hidden>' +
    '<header class="emc-head"><img src="media/em-logo-white.webp" width="594" height="400" alt=""><div><b>EM Tinting assistant</b><small>AI &middot; answers about films, prices &amp; tint law</small></div><button type="button" class="emc-x" aria-label="Close chat">&times;</button></header>' +
    '<div class="emc-log" aria-live="polite"></div>' +
    '<div class="emc-chips"></div>' +
    '<form class="emc-form"><textarea rows="1" maxlength="1500" placeholder="Ask about tint, PPF, prices&hellip;" aria-label="Your message"></textarea><button type="submit" aria-label="Send"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.4 20.4 21 12 3.4 3.6 3.3 10l12.4 2-12.4 2z" fill="currentColor"/></svg></button></form>' +
    '<p class="emc-fine">AI assistant. We confirm every price before you book. Prefer a person? <a href="sms:+13468049135">Text us</a>.</p>' +
    '</section>';
  doc.body.appendChild(root);
  var fab = root.querySelector('.emc-fab'), panel = root.querySelector('.emc-panel'), log = root.querySelector('.emc-log');
  var form = root.querySelector('.emc-form'), input = form.querySelector('textarea'), chips = root.querySelector('.emc-chips');
  var busy = false;
  var GREETING = 'Hi! I can help you choose a window tint or PPF package, explain Texas tint law, or get you a quote. What are you driving?';
  var SUGGEST = ['Which tint blocks the most heat?', 'How much is ceramic tint?', 'Is 20% legal on my front windows?', 'What does Full Front PPF cover?'];

  function bubble(role, html, cls) {
    var d = doc.createElement('div'); d.className = 'emc-msg emc-' + role + (cls ? ' ' + cls : ''); d.innerHTML = html; log.appendChild(d); log.scrollTop = log.scrollHeight; return d;
  }
  function render() {
    log.innerHTML = '';
    bubble('assistant', fmt(GREETING));
    state.msgs.forEach(function (m) { bubble(m.role, fmt(m.content), m.note ? 'emc-note' : ''); });
    chips.innerHTML = state.msgs.length ? '' : SUGGEST.map(function (s) { return '<button type="button">' + esc(s) + '</button>'; }).join('');
  }
  function setOpen(v) {
    state.open = v; panel.hidden = !v; fab.setAttribute('aria-expanded', String(v)); root.classList.toggle('is-open', v); save();
    if (v) { render(); setTimeout(function () { input.focus({ preventScroll: true }); }, 50); track('chat_open', { page: location.pathname }); }
  }
  fab.addEventListener('click', function () { setOpen(!state.open); });
  root.querySelector('.emc-x').addEventListener('click', function () { setOpen(false); fab.focus(); });
  doc.addEventListener('keydown', function (e) { if (e.key === 'Escape' && state.open) { setOpen(false); fab.focus(); } });
  chips.addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) send(b.textContent); });
  input.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit ? form.requestSubmit() : send(input.value); } });
  input.addEventListener('input', function () { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 120) + 'px'; });
  form.addEventListener('submit', function (e) { e.preventDefault(); send(input.value); });

  // referral code remembered by em-site.js (emtinting.com/?ref=code)
  function withRef(u) { try { var r = JSON.parse(localStorage.getItem('em_ref') || 'null'); if (r && /^[a-z0-9-]{3,48}$/.test(r.c) && Date.now() - r.t < 2592e6 && !/[?&]ref=/.test(u)) { u = u.split('#')[0]; return u + (u.indexOf('?') < 0 ? '?' : '&') + 'ref=' + r.c; } } catch (e) { /* ignore */ } return u; }
  function sendLead(l) {
    var notes = ['AI chat lead from ' + location.pathname, 'Request: ' + (l.details || ''), 'Follow-up consent: ' + (l.consent_to_follow_up ? 'YES - OK to text/email' : 'NO - reply to this request only')].join('\n');
    var p = { session_id: sid(), last_event: 'submit_clicked', page_url: withRef(location.href).slice(0, 500), referrer: doc.referrer.slice(0, 500) || null, user_agent: navigator.userAgent.slice(0, 500),
      first_name: l.first_name || null, last_name: l.last_name || null, phone: l.phone || null, email: l.email || null,
      vehicle_year: l.vehicle_year || null, vehicle_make: l.vehicle_make || null, vehicle_model: l.vehicle_model || null, vehicle_type: null,
      service: l.service === 'Colored PPF' ? 'Paint Protection Film (PPF)' : l.service, tint_coverage: null, tint_package: l.service === 'Colored PPF' ? 'Colored PPF' : null, preferred_shade: null,
      appointment_date: null, appointment_time: null, windshield: false, eyebrow: false, notes: notes.slice(0, 1000), completed: false };
    return fetch(CRM, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ p: p }), keepalive: true })
      .then(function (r) { if (!r.ok) throw 0; track('generate_lead', { source: 'chat', service: l.service }); return true; });
  }

  function send(text) {
    text = String(text || '').trim();
    if (!text || busy) return;
    busy = true; input.value = ''; input.style.height = '';
    chips.innerHTML = '';
    state.msgs.push({ role: 'user', content: text.slice(0, 1500) }); save();
    bubble('user', fmt(text));
    var typing = bubble('assistant', '<i></i><i></i><i></i>', 'emc-typing');
    track('chat_message', {});
    var history = state.msgs.filter(function (m) { return !m.note; }).map(function (m) { return { role: m.role, content: m.content }; });
    fetch(URL_.replace(/\/$/, '') + '/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: history, page: location.pathname }) })
      .then(function (r) { return r.json().then(function (d) { if (!r.ok || !d.reply) throw new Error(d.error || 'error'); return d; }); })
      .then(function (d) {
        typing.remove();
        state.msgs.push({ role: 'assistant', content: d.reply }); save();
        bubble('assistant', fmt(d.reply));
        if (d.lead) {
          sendLead(d.lead).then(function () {
            var n = { role: 'assistant', note: true, content: 'Sent to the EM Tinting team. Want to pick a time now? https://emtinting.com/booking' };
            state.msgs.push(n); save(); bubble('assistant', fmt(n.content), 'emc-note');
          }).catch(function () {
            var n = { role: 'assistant', note: true, content: 'Our system didn\'t receive that. Please text 346-804-9135 so we don\'t miss you.' };
            state.msgs.push(n); save(); bubble('assistant', fmt(n.content), 'emc-note');
          });
        }
      })
      .catch(function (e) {
        typing.remove();
        var m = e && e.message && e.message !== 'error' && e.message !== 'Failed to fetch' ? e.message : 'I can\'t connect right now.';
        bubble('assistant', fmt(/346/.test(m) ? m : m + ' You can call or text us at 346-804-9135.'), 'emc-note');
      })
      .then(function () { busy = false; });
  }

  // on phones, keep the button out of the way of the instant-quote price bar
  var quote = doc.getElementById('em-quote');
  if (quote && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (es) { root.classList.toggle('is-quote', es[0].isIntersecting); }).observe(quote);
  }
  if (state.open) setOpen(true);
  }
})();
