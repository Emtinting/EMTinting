/* EM Tinting instant quote calculator.
 * Prices: window tint comes from the live pricing table (the same public-pricing function the booking page uses);
 * PPF uses the published starting prices; colored PPF, ceramic coating and paint correction are quoted per vehicle.
 * Leads go to the CRM "Web Leads" list through the existing track-booking-attempt intake (same payload as the booking form).
 * Partial quotes are only saved when the visitor ticks the follow-up consent box. */
(function () {
  'use strict';
  var root = document.getElementById('em-quote');
  if (!root) return;
  var API = 'https://neuginokjfvnkmlzhwoa.supabase.co/functions/v1/';
  var SKEY = 'em_quote_session';
  var doc = document;
  var money = function (n) { return '$' + Math.round(n).toLocaleString('en-US'); };
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var track = function (n, p) { if (window.emTrack) window.emTrack(n, p || {}); };

  var SERVICES = [
    { id: 'tint', name: 'Window Tint', crm: 'Window Tint', sub: 'HITEK Carbon & ceramic' },
    { id: 'ppf', name: 'Paint Protection Film', crm: 'Paint Protection Film (PPF)', sub: 'Clear rock-chip protection' },
    { id: 'color', name: 'Colored PPF', crm: 'Paint Protection Film (PPF)', sub: 'Gloss, satin or matte color' },
    { id: 'coating', name: 'Ceramic Coating', crm: 'Ceramic Coating', sub: 'Gloss & easier washing' },
    { id: 'correction', name: 'Paint Correction', crm: 'Paint Correction', sub: 'Swirl & scratch removal' }
  ];
  var TYPES = ['Sedan', 'Coupe', 'SUV', 'Pickup Truck'];
  var TYPE_ALIAS = { Sedan: ['Sedan', 'Car'], Coupe: ['Coupe', 'Car'], SUV: ['SUV', 'Small SUV', 'Large SUV'], 'Pickup Truck': ['Pickup Truck', 'Truck'] };
  var FILMS = [{ id: 'Carbon', from: 160 }, { id: 'Ceramic IR', from: 300, tag: 'Most popular' }, { id: 'Ceramic Plus', from: 450 }];
  var COVER = ['Full Vehicle', 'Front 2 Doors', 'Windshield Only', 'Tint Removal'];
  var PPF = [{ id: 'Partial Front', from: 0 }, { id: 'Full Front', from: 1600 }, { id: 'Track Package', from: 1900 }, { id: 'Full Body', from: 6000 }];
  var FINISH = ['Gloss', 'Satin', 'Matte'];
  var COLOR_COVER = ['Full color change', 'Accents (roof, mirrors, trim)'];
  var COND = { coating: ['New or like-new paint', 'Daily driver, light swirls', 'Not sure'], correction: ['Light swirls & haze', 'Swirls & light scratches', 'Heavy defects / neglected paint'] };
  var MAKES = ['Acura', 'Audi', 'BMW', 'Buick', 'Cadillac', 'Chevrolet', 'Chrysler', 'Dodge', 'Ford', 'Genesis', 'GMC', 'Honda', 'Hyundai', 'Infiniti', 'Jaguar', 'Jeep', 'Kia', 'Land Rover', 'Lexus', 'Lincoln', 'Lucid', 'Maserati', 'Mazda', 'Mercedes-Benz', 'Mini', 'Mitsubishi', 'Nissan', 'Porsche', 'Ram', 'Rivian', 'Subaru', 'Tesla', 'Toyota', 'Volkswagen', 'Volvo'];

  var preset = root.dataset.service;
  var s = { svc: SERVICES.some(function (x) { return x.id === preset; }) ? preset : '', type: '', year: '', make: '', model: '',
    film: 'Ceramic IR', cover: 'Full Vehicle', eyebrow: false, ppf: 'Full Front', finish: 'Gloss', ccover: COLOR_COVER[0], cond: '' };
  var pricing = null, addon = 40, pricingState = 'idle', started = false, sent = false, timer = null;

  function sid(reset) {
    var v = null;
    try { v = reset ? null : sessionStorage.getItem(SKEY); } catch (e) { /* private mode */ }
    if (!v) {
      v = (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2));
      try { sessionStorage.setItem(SKEY, v); } catch (e) { /* ignore */ }
    }
    return v;
  }

  function loadPricing() {
    if (pricingState !== 'idle') return;
    pricingState = 'loading';
    fetch(API + 'public-pricing', { cache: 'no-store' }).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (d) {
      pricing = d.pricing || []; addon = Number(d.eyebrow_addon || 40); pricingState = 'ok'; renderPrice();
    }).catch(function () { pricingState = 'fail'; renderPrice(); });
  }

  function tintRow(film) {
    if (!pricing) return null;
    var types = TYPE_ALIAS[s.type] || [s.type];
    var rows = pricing.filter(function (x) { return types.indexOf(x.vehicle_type) > -1 && x.coverage === s.cover; });
    if (s.cover === 'Tint Removal') return rows[0] || null;
    return rows.filter(function (x) { return x.film_package === film; })[0] || null;
  }

  // -> {big, small, value, exact}
  function quote() {
    var svc = s.svc;
    if (!svc) return { big: '&mdash;', small: 'Choose a service to start' };
    if (svc === 'tint') {
      var f = FILMS.filter(function (x) { return x.id === s.film; })[0];
      if (!s.type) return { big: 'From ' + money(f.from), small: 'Pick your vehicle type for your price' };
      if (pricingState === 'loading' || pricingState === 'idle') return { big: '&hellip;', small: 'Loading your price' };
      var row = tintRow(s.film);
      var extra = s.eyebrow && s.cover !== 'Tint Removal' ? addon : 0;
      if (row && (s.film === 'Carbon' || s.cover === 'Tint Removal')) {
        return { big: money(Number(row.price) + extra), small: 'Starting price for your ' + s.type.toLowerCase() + (extra ? ', incl. windshield eyebrow' : ''), value: Number(row.price) + extra, exact: true };
      }
      if (s.cover === 'Tint Removal') return { big: 'By quote', small: 'Removal is priced by how much film is on the glass' };
      return { big: 'From ' + money(f.from + extra), small: 'HITEK ' + s.film + ' is priced for your exact vehicle; we confirm it before you book', value: f.from + extra };
    }
    if (svc === 'ppf') {
      var p = PPF.filter(function (x) { return x.id === s.ppf; })[0];
      return p.from ? { big: 'From ' + money(p.from), small: p.id + ' starting price; final price depends on your vehicle', value: p.from } : { big: 'By quote', small: 'Partial front is sized to your vehicle' };
    }
    if (svc === 'color') return { big: 'By quote', small: 'Priced by vehicle size, color and finish' };
    return { big: 'By quote', small: 'Priced after we see the paint; send your details for a quick estimate' };
  }

  function summary() {
    var svc = SERVICES.filter(function (x) { return x.id === s.svc; })[0];
    var veh = [s.year, s.make, s.model].filter(Boolean).join(' ');
    var parts = [svc ? svc.name : ''];
    if (s.svc === 'tint') parts.push(s.cover === 'Tint Removal' ? 'Tint removal' : 'HITEK ' + s.film + ' · ' + s.cover + (s.eyebrow ? ' + windshield eyebrow' : ''));
    if (s.svc === 'ppf') parts.push(s.ppf);
    if (s.svc === 'color') parts.push(s.finish + ' · ' + s.ccover);
    if ((s.svc === 'coating' || s.svc === 'correction') && s.cond) parts.push(s.cond);
    if (veh || s.type) parts.push([veh, s.type ? '(' + s.type + ')' : ''].filter(Boolean).join(' '));
    return parts.filter(Boolean).join(' · ');
  }

  function chips(name, list, cur, labels) {
    return '<div class="eq-chips" role="radiogroup">' + list.map(function (v, i) {
      var lab = labels ? labels[i] : esc(v);
      return '<button type="button" role="radio" class="eq-chip" data-k="' + name + '" data-v="' + esc(v) + '" aria-checked="' + (v === cur) + '">' + lab + '</button>';
    }).join('') + '</div>';
  }

  function optionsHTML() {
    if (s.svc === 'tint') {
      var films = FILMS.map(function (f) { return '<b>' + f.id + '</b><small>' + (f.tag || 'From ' + money(f.from)) + '</small>'; });
      return '<p class="eq-q">Coverage</p>' + chips('cover', COVER, s.cover) +
        (s.cover === 'Tint Removal' ? '' : '<p class="eq-q">HITEK film</p>' + chips('film', FILMS.map(function (f) { return f.id; }), s.film, films).replace('eq-chips', 'eq-chips eq-films') +
        '<label class="eq-check"><input type="checkbox" data-k="eyebrow"' + (s.eyebrow ? ' checked' : '') + '><span>Add a windshield eyebrow strip (+' + money(addon) + ')</span></label>');
    }
    if (s.svc === 'ppf') return '<p class="eq-q">Coverage</p>' + chips('ppf', PPF.map(function (p) { return p.id; }), s.ppf, PPF.map(function (p) { return '<b>' + p.id + '</b><small>' + (p.from ? 'From ' + money(p.from) : 'By quote') + '</small>'; })).replace('eq-chips', 'eq-chips eq-films');
    if (s.svc === 'color') return '<p class="eq-q">Finish</p>' + chips('finish', FINISH, s.finish) + '<p class="eq-q">Coverage</p>' + chips('ccover', COLOR_COVER, s.ccover) +
      '<p class="eq-hint"><a href="/colored-ppf#ppf-3d">Try colors on a 3D car &rarr;</a></p>';
    if (s.svc === 'coating' || s.svc === 'correction') return '<p class="eq-q">Paint condition</p>' + chips('cond', COND[s.svc], s.cond);
    return '';
  }

  var years = [];
  for (var y = new Date().getFullYear() + 1; y >= 1990; y--) years.push(y);

  root.innerHTML =
    '<form class="eq-card" novalidate autocomplete="on">' +
    '<div class="eq-main">' +
    '<fieldset class="eq-step" data-step="1"><legend><i>1</i>What are we doing?</legend><div class="eq-chips eq-svcs" role="radiogroup">' +
    SERVICES.map(function (x) { return '<button type="button" role="radio" class="eq-chip" data-k="svc" data-v="' + x.id + '" aria-checked="' + (x.id === s.svc) + '"><b>' + x.name + '</b><small>' + x.sub + '</small></button>'; }).join('') + '</div></fieldset>' +
    '<fieldset class="eq-step" data-step="2"><legend><i>2</i>Your vehicle</legend>' + chips('type', TYPES, s.type) +
    '<div class="eq-row3"><label><span>Year</span><select name="vehicle_year" autocomplete="off"><option value="">Year</option>' + years.map(function (v) { return '<option>' + v + '</option>'; }).join('') + '</select></label>' +
    '<label><span>Make</span><input name="vehicle_make" list="eq-makes" placeholder="e.g. Tesla" autocomplete="off"></label>' +
    '<label><span>Model</span><input name="vehicle_model" placeholder="e.g. Model Y" autocomplete="off"></label></div>' +
    '<datalist id="eq-makes">' + MAKES.map(function (m) { return '<option value="' + m + '">'; }).join('') + '</datalist></fieldset>' +
    '<fieldset class="eq-step" data-step="3"><legend><i>3</i>Options</legend><div class="eq-opts"></div></fieldset>' +
    '<fieldset class="eq-step eq-contact" data-step="4"><legend><i>4</i>Where should we send your quote?</legend>' +
    '<div class="eq-row2"><label><span>First name</span><input name="first_name" autocomplete="given-name" required></label><label><span>Last name</span><input name="last_name" autocomplete="family-name"></label></div>' +
    '<div class="eq-row2"><label><span>Mobile phone</span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" required placeholder="(346) 555-0123"></label><label><span>Email</span><input name="email" type="email" autocomplete="email" placeholder="you@email.com"></label></div>' +
    '<label class="eq-check eq-consent"><input type="checkbox" name="consent"><span>Save my quote and let EM Tinting text or email me about it, even if I don&rsquo;t finish. Reply STOP to opt out. Msg &amp; data rates may apply.</span></label>' +
    '<p class="eq-err" role="alert" hidden></p>' +
    '<div class="eq-actions"><button type="submit" class="emx-btn eq-send">Send my quote</button><button type="button" class="emx-btn-ghost eq-book">Book this now</button></div>' +
    '<p class="eq-fine">We only use your details to answer this quote. No spam, no sharing.</p></fieldset>' +
    '</div>' +
    '<aside class="eq-side" aria-live="polite"><p class="eq-side-k">Your instant quote</p><p class="eq-price"></p><p class="eq-price-sub"></p><p class="eq-sum"></p>' +
    '<ul class="eq-incl"><li>Professional installation</li><li>HITEK films</li><li>Ask about our lifetime warranty</li></ul>' +
    '<a class="eq-side-go" href="#em-quote-contact">Send me this quote</a></aside>' +
    '</form>' +
    '<div class="eq-done" hidden></div>';

  var form = root.querySelector('form');
  var $ = function (sel) { return root.querySelector(sel); };
  $('.eq-contact').id = 'em-quote-contact';

  function renderOpts() {
    $('.eq-opts').innerHTML = s.svc ? optionsHTML() : '<p class="eq-hint">Choose a service first.</p>';
  }
  function renderPrice() {
    var q = quote();
    $('.eq-price').innerHTML = q.big; $('.eq-price-sub').textContent = q.small;
    $('.eq-sum').textContent = summary();
    root.classList.toggle('has-svc', !!s.svc);
  }
  function syncChips() {
    root.querySelectorAll('.eq-chip').forEach(function (b) { b.setAttribute('aria-checked', String(s[b.dataset.k] === b.dataset.v)); b.tabIndex = s[b.dataset.k] === b.dataset.v || (!s[b.dataset.k] && b === b.parentNode.firstElementChild) ? 0 : -1; });
  }
  function update() { syncChips(); renderPrice(); queueSave(); }

  root.addEventListener('click', function (e) {
    var b = e.target.closest('.eq-chip'); if (!b) return;
    var k = b.dataset.k, prev = s[k]; s[k] = b.dataset.v;
    if (!started) { started = true; track('quote_start', { service: s.svc }); }
    if (k === 'svc' && prev !== s.svc) { renderOpts(); if (s.svc === 'tint') loadPricing(); track('quote_service', { service: s.svc }); }
    if (k === 'cover') renderOpts();
    if (k === 'type' && s.svc === 'tint') loadPricing();
    update();
  });
  root.addEventListener('keydown', function (e) {
    var b = e.target.closest('.eq-chip'); if (!b) return;
    var d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return;
    e.preventDefault();
    var all = [].slice.call(b.parentNode.querySelectorAll('.eq-chip')), n = all[(all.indexOf(b) + d + all.length) % all.length];
    n.click(); n.focus();
  });
  form.addEventListener('change', function (e) {
    var t = e.target;
    if (t.dataset.k === 'eyebrow') { s.eyebrow = t.checked; return update(); }
    if (t.name === 'vehicle_year') s.year = t.value;
    if (t.name === 'consent' && t.checked) track('quote_consent', {});
    update();
  });
  form.addEventListener('input', function (e) {
    var t = e.target;
    if (!$('.eq-err').hidden && !check()) err('');
    if (t.name === 'vehicle_make') s.make = t.value.trim();
    if (t.name === 'vehicle_model') s.model = t.value.trim();
    if (t.name === 'vehicle_make' || t.name === 'vehicle_model') renderPrice();
    queueSave();
  });

  var val = function (n) { return String(form.elements[n].value || '').trim(); };
  var digits = function (v) { return v.replace(/\D/g, ''); };
  function validPhone(v) { var d = digits(v); return d.length === 10 || (d.length === 11 && d[0] === '1'); }
  function validEmail(v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v); }

  // referral code remembered by em-site.js (emtinting.com/?ref=code)
  function withRef(u) { try { var r = JSON.parse(localStorage.getItem('em_ref') || 'null'); if (r && /^[a-z0-9-]{3,48}$/.test(r.c) && Date.now() - r.t < 2592e6 && !/[?&]ref=/.test(u)) { u = u.split('#')[0]; return u + (u.indexOf('?') < 0 ? '?' : '&') + 'ref=' + r.c; } } catch (e) { /* ignore */ } return u; }
  function payload(event) {
    var svc = SERVICES.filter(function (x) { return x.id === s.svc; })[0] || { crm: 'Multiple Services', name: 'Not chosen' };
    var q = quote(), consent = form.elements.consent.checked;
    var pkg = s.svc === 'tint' ? (s.cover === 'Tint Removal' ? null : 'HITEK ' + s.film) : s.svc === 'ppf' ? 'PPF ' + s.ppf : s.svc === 'color' ? 'Colored PPF (' + s.finish + ')' : null;
    var notes = [
      (event === 'submit_clicked' ? 'Instant quote SENT' : 'UNFINISHED instant quote (customer has not pressed Send yet)') + ' from ' + location.pathname,
      'Selection: ' + summary(),
      'Price shown: ' + String(q.big).replace(/&mdash;|&hellip;/g, '-') + (q.exact ? ' (from pricing table)' : '') + ' - ' + q.small,
      'Follow-up consent: ' + (consent ? 'YES - OK to text/email about this quote' : 'NO - reply to this request only')
    ].join('\n');
    var clip = function (v, n) { v = String(v || '').slice(0, n); return v || null; };
    return {
      session_id: sid(), last_event: event, page_url: clip(withRef(location.href), 500), referrer: clip(doc.referrer, 500), user_agent: clip(navigator.userAgent, 500),
      first_name: clip(val('first_name'), 80), last_name: clip(val('last_name'), 80), phone: clip(val('phone'), 40), email: clip(val('email'), 160),
      vehicle_year: clip(s.year, 10), vehicle_make: clip(s.make, 80), vehicle_model: clip(s.model, 80), vehicle_type: clip(s.type, 60),
      service: svc.crm, tint_coverage: s.svc === 'tint' ? s.cover : null, tint_package: pkg, preferred_shade: null,
      appointment_date: null, appointment_time: null, windshield: false, eyebrow: s.svc === 'tint' && s.eyebrow, notes: clip(notes, 1000),
      completed: false
    };
  }
  function post(event) {
    return fetch(API + 'track-booking-attempt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ p: payload(event) }), keepalive: true });
  }
  // consent-based recovery: only save an unfinished quote when the box is ticked and we have a way to reach them
  function queueSave() {
    clearTimeout(timer);
    if (sent || !form.elements.consent.checked) return;
    if (!validPhone(val('phone')) && !validEmail(val('email'))) return;
    timer = setTimeout(function () { post('editing').catch(function () { /* retried on next change */ }); }, 1200);
  }

  function err(msg) { var e = $('.eq-err'); e.innerHTML = msg; e.hidden = !msg; }
  function check() {
    if (!s.svc) return 'Choose a service at the top.';
    if (!s.type) return 'Choose your vehicle type.';
    if (!val('first_name')) return 'Add your first name.';
    if (!validPhone(val('phone'))) return 'Add a 10-digit mobile number so we can text your quote.';
    if (val('email') && !validEmail(val('email'))) return 'That email doesn&rsquo;t look right.';
    return '';
  }
  function bookingPayload() {
    var svc = SERVICES.filter(function (x) { return x.id === s.svc; })[0] || SERVICES[0];
    var typeMap = { Sedan: 'Car', Coupe: 'Car', 'Pickup Truck': 'Truck' };
    var c = { ewFirst: val('first_name'), ewLast: val('last_name'), ewPhone: val('phone'), ewEmail: val('email'), ewYear: s.year, ewMake: s.make, ewModel: s.model, ewVehicleType: typeMap[s.type] || '' };
    return { service: svc.crm, wizard: s.svc === 'tint' && s.cover !== 'Tint Removal' ? { ewFilm: 'HITEK ' + s.film } : {}, form: { tint_package: s.svc === 'tint' ? 'HITEK ' + s.film : '' },
      contact: c, notes: 'Requested service: ' + summary() + ' (instant quote: ' + String(quote().big).replace(/&mdash;|&hellip;/g, '') + ')',
      notesStrip: 'Requested service: [^\\n]*\\n?', focus: s.svc === 'tint' ? 'film' : 'date' };
  }

  $('.eq-book').addEventListener('click', function () {
    if (!s.svc) { err('Choose a service at the top.'); return; }
    track('quote_book_click', { service: s.svc, value: quote().value || 0 });
    window.EMBooking ? window.EMBooking.send(bookingPayload()) : (location.href = '/booking#book');
  });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var m = check(); err(m);
    if (m) { var bad = !s.svc ? $('[data-step="1"]') : !s.type ? $('[data-step="2"]') : null; (bad || $('.eq-err')).scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    clearTimeout(timer);
    var btn = $('.eq-send'); btn.disabled = true; btn.textContent = 'Sending…';
    var q = quote();
    post('submit_clicked').then(function (r) {
      if (!r.ok) throw new Error('status ' + r.status);
      sent = true;
      track('generate_lead', { service: s.svc, value: q.value || 0, currency: 'USD' });
      var first = esc(val('first_name'));
      $('.eq-done').innerHTML = '<p class="emx-eyebrow">Quote received</p><h3>Thanks, ' + first + '. Your quote is in.</h3>' +
        '<p>' + esc(summary()) + '<br><b>' + q.big + '</b> &middot; ' + esc(q.small) + '</p>' +
        '<p>We&rsquo;ll text you at ' + esc(val('phone')) + ' to confirm your price and a time. Want to lock in a date now?</p>' +
        '<div class="eq-actions"><button type="button" class="emx-btn eq-book2">Pick a date</button><a class="emx-btn-ghost" href="tel:+13468049135">Call 346-804-9135</a></div>';
      form.hidden = true; $('.eq-done').hidden = false;
      $('.eq-book2').addEventListener('click', function () { window.EMBooking ? window.EMBooking.send(bookingPayload()) : (location.href = '/booking#book'); });
      root.scrollIntoView({ block: 'start', behavior: 'smooth' });
      try { sessionStorage.removeItem(SKEY); } catch (x) { /* ignore */ }
    }).catch(function () {
      btn.disabled = false; btn.textContent = 'Send my quote';
      err('We couldn&rsquo;t send that just now. Please <a href="sms:+13468049135">text us</a> or <a href="tel:+13468049135">call 346-804-9135</a>, or use <b>Book this now</b>.');
    });
  });

  renderOpts(); update();
  if (s.svc === 'tint') {
    // load prices only when the calculator comes near the screen
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (es) { if (es[0].isIntersecting) { io.disconnect(); loadPricing(); } }, { rootMargin: '400px' });
      io.observe(root);
    } else loadPricing();
  }
})();
