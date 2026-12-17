/* EM Tinting — site shell behaviour (multi-page).
 * Header state, desktop dropdowns, mobile menu, reveals, page transitions, gallery lightbox,
 * the film picker, and EMBooking: a hand-off that carries a request from any page (3D
 * configurator, tint simulator, photo preview, film cards) into the existing booking wizard on
 * /booking. It only fills in the existing wizard/form fields; submission is unchanged. */
(function () {
  'use strict';
  var doc = document, root = doc.documentElement, body = doc.body;
  root.classList.remove('emx-no-js');
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $ = function (s, c) { return (c || doc).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || doc).querySelectorAll(s)); };

  // ------------------------------------------------------------------ referral links (emtinting.com/?ref=code)
  // Remember the code for 30 days; the quote form, booking form and AI chat add it to the lead they record so the CRM can credit the referrer.
  try {
    var refM = /[?&]ref=([a-z0-9-]{3,48})(?=[&#]|$)/i.exec(location.search);
    if (refM) localStorage.setItem('em_ref', JSON.stringify({ c: refM[1].toLowerCase(), t: Date.now() }));
  } catch (e) { /* storage blocked: the code still rides along in this page's URL */ }

  // ------------------------------------------------------------------ header
  var header = $('.emx-header');
  if (header) {
    var onScroll = function () { header.classList.toggle('is-scrolled', scrollY > 8); };
    addEventListener('scroll', onScroll, { passive: true }); onScroll();
    var setHead = function () { root.style.setProperty('--emx-head', header.offsetHeight + 'px'); };
    addEventListener('resize', setHead); setHead();
  }

  // desktop dropdowns: hover on mouse, click/keyboard everywhere
  var drops = $$('.emx-nav li.has-menu');
  function closeDrops(except) { drops.forEach(function (li) { if (li !== except) { li.classList.remove('is-open'); $('.emx-drop', li).setAttribute('aria-expanded', 'false'); } }); }
  drops.forEach(function (li) {
    var btn = $('.emx-drop', li), timer;
    var open = function () { clearTimeout(timer); closeDrops(li); li.classList.add('is-open'); btn.setAttribute('aria-expanded', 'true'); };
    var close = function () { li.classList.remove('is-open'); btn.setAttribute('aria-expanded', 'false'); };
    btn.addEventListener('click', function () { li.classList.contains('is-open') ? close() : open(); });
    li.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') open(); });
    li.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') timer = setTimeout(close, 160); });
    li.addEventListener('focusout', function (e) { if (!li.contains(e.relatedTarget)) close(); });
  });
  doc.addEventListener('click', function (e) { if (!e.target.closest('.emx-nav li.has-menu')) closeDrops(); });
  doc.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var openLi = $('.emx-nav li.is-open');
    if (openLi) { closeDrops(); $('.emx-drop', openLi).focus(); }
    if (body.classList.contains('emx-menu-open')) toggleMenu(false);
  });

  // mobile menu
  var burger = $('.emx-burger'), mobile = $('.emx-mobile');
  function toggleMenu(force) {
    var on = typeof force === 'boolean' ? force : !body.classList.contains('emx-menu-open');
    body.classList.toggle('emx-menu-open', on);
    if (burger) { burger.setAttribute('aria-expanded', String(on)); burger.setAttribute('aria-label', on ? 'Close menu' : 'Open menu'); }
    if (mobile) { mobile.toggleAttribute('inert', !on); mobile.setAttribute('aria-hidden', String(!on)); }
  }
  if (burger && mobile) {
    toggleMenu(false);
    burger.addEventListener('click', function () { toggleMenu(); });
    $$('.emx-macc', mobile).forEach(function (b) {
      b.addEventListener('click', function () { b.setAttribute('aria-expanded', String(b.getAttribute('aria-expanded') !== 'true')); });
    });
    mobile.addEventListener('click', function (e) { if (e.target.closest('a')) toggleMenu(false); });
    addEventListener('resize', function () { if (innerWidth > 1080 && body.classList.contains('emx-menu-open')) toggleMenu(false); });
  }

  // ------------------------------------------------------------------ reveals
  var revealEls = $$('[data-reveal]');
  if ('IntersectionObserver' in window && !reduce) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    revealEls.forEach(function (el) { io.observe(el); });
  } else revealEls.forEach(function (el) { el.classList.add('is-in'); });

  // ------------------------------------------------------------------ page transitions
  // Browsers with cross-document view transitions use the CSS @view-transition rule; others get a short fade.
  var nativeVT = 'onpagereveal' in window;
  if (!nativeVT && !reduce) {
    doc.addEventListener('click', function (e) {
      var a = e.target.closest('a[href]');
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (a.target && a.target !== '_self') return;
      if (a.hasAttribute('download')) return;
      var url = new URL(a.href, location.href);
      if (url.origin !== location.origin || (url.pathname === location.pathname && url.search === location.search)) return;
      if (/\.(jpe?g|png|webp|pdf|zip)$/i.test(url.pathname)) return;
      e.preventDefault();
      body.classList.add('emx-leaving');
      setTimeout(function () { location.href = url.href; }, 180);
    });
    addEventListener('pageshow', function (e) { if (e.persisted) body.classList.remove('emx-leaving'); });
  }

  // ------------------------------------------------------------------ EMBooking hand-off
  var KEY = 'emBookingHandoff';
  function fire(el, type) { el.dispatchEvent(new Event(type, { bubbles: true })); }
  function setSelect(id, val) {
    var el = doc.getElementById(id);
    if (!el || val == null || !Array.prototype.some.call(el.options, function (o) { return o.value === val; })) return false;
    el.value = val; fire(el, 'change'); return true;
  }
  function apply(p) {
    var form = doc.getElementById('bookingForm');
    var wizard = doc.getElementById('emWizard');
    if (p.service) {
      var svc = wizard && wizard.querySelector('[data-key="service"] [data-value="' + p.service + '"], .ew-service button[data-value="' + p.service + '"]');
      if (svc) svc.click();
      else if (form && form.elements.service) { form.elements.service.value = p.service; fire(form.elements.service, 'change'); }
    }
    var w = p.wizard || {}, usedWizard = false;
    if (w.ewFront != null) usedWizard = setSelect('ewFront', w.ewFront);
    Object.keys(w).forEach(function (id) { if (id !== 'ewFront' && (usedWizard || id === 'ewFilm')) setSelect(id, w[id]); });
    if (!usedWizard && form && p.form) {
      var f = p.form;
      if (f.preferred_shade != null) setSelect('preferredShade', f.preferred_shade);
      if (f.windshield != null && form.elements.windshield) form.elements.windshield.checked = !!f.windshield;
      if (f.tint_package != null && form.elements.tint_package) { form.elements.tint_package.value = f.tint_package; fire(form.elements.tint_package, 'change'); }
    }
    // contact + vehicle details from the instant quote: fill only empty fields
    var c = p.contact || {};
    Object.keys(c).forEach(function (id) {
      var el = doc.getElementById(id);
      if (!el || !c[id] || el.value) return;
      if (el.tagName === 'SELECT') setSelect(id, c[id]); else { el.value = c[id]; fire(el, 'input'); fire(el, 'change'); }
    });
    if (p.notes) {
      var notes = doc.getElementById('ewNotes') || (form && form.elements.notes);
      if (notes) {
        var rest = notes.value;
        if (p.notesStrip) { try { rest = rest.replace(new RegExp(p.notesStrip), ''); } catch (e) { /* keep */ } }
        rest = rest.trim();
        notes.value = p.notes + (rest ? '\n\n' + rest : '');
        fire(notes, 'input');
      }
    }
    // same step behaviour as the original film/quote links: tint requests land on the film step,
    // other services skip ahead to the date step
    if (wizard && p.focus) {
      var step = function () { var s = wizard.querySelector('.ew-step:not([hidden])'); return s ? s.dataset.step : ''; };
      var next = doc.getElementById('ewNext'), back = doc.getElementById('ewBackBtn');
      if (step() === '0' && next) next.click();
      if (p.focus === 'date') { if (step() !== '2' && next) next.click(); var d = doc.getElementById('ewDate'); if (d) d.focus({ preventScroll: true }); }
      else { if (step() === '2' && back) back.click(); var fl = doc.getElementById('ewFilm'); if (fl) fl.focus({ preventScroll: true }); }
    }
    var book = doc.getElementById('book');
    if (book) book.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }
  function whenWizard(cb) {
    var t0 = Date.now();
    (function wait() {
      if (doc.getElementById('emWizard') || Date.now() - t0 > 6000) cb(); else setTimeout(wait, 100);
    })();
  }
  window.EMBooking = {
    /** payload: {service, wizard:{ewFilm,ewFront,...}, form:{preferred_shade,windshield,tint_package}, notes, notesStrip, focus:'film'|'date'} */
    send: function (p) {
      if (doc.getElementById('book')) { whenWizard(function () { apply(p); }); return; }
      try { sessionStorage.setItem(KEY, JSON.stringify(p)); } catch (e) { /* private mode: notes are lost but booking still opens */ }
      location.href = '/booking#book';
    },
    apply: apply
  };
  if (doc.getElementById('book')) {
    var pending = null;
    try { pending = JSON.parse(sessionStorage.getItem(KEY) || 'null'); sessionStorage.removeItem(KEY); } catch (e) { /* ignore */ }
    if (pending) whenWizard(function () { apply(pending); });
  }

  // film cards, windshield and service quote links on pages without the booking form
  doc.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target.closest('[data-request-film],[data-tint-request],[data-request-note],[data-service-quote],.em-black-cta');
    if (!a) {
      // plain "#book" links inside sections moved off the booking page
      var bk = e.target.closest('a[href="#book"]');
      if (bk && !doc.getElementById('book')) { e.preventDefault(); location.href = '/booking#book'; }
      return;
    }
    if (doc.getElementById('book') && !a.classList.contains('em-black-cta')) return; // the booking page keeps its own handler
    var film = a.dataset.requestFilm, request = a.dataset.tintRequest || a.dataset.requestNote, service = a.dataset.serviceQuote || 'Window Tint';
    if (a.classList.contains('em-black-cta')) { var t = $('#em-black-film-title'); film = t ? 'HITEK ' + t.textContent.trim() : ''; }
    e.preventDefault();
    window.EMBooking.send({
      service: service,
      wizard: film ? { ewFilm: film } : {},
      form: { tint_package: film || '' },
      notes: request ? 'Requested service: ' + request : '',
      notesStrip: 'Requested service: [^\\n]*\\n?',
      focus: service === 'Window Tint' ? 'film' : 'date'
    });
  }, true);

  // ------------------------------------------------------------------ film picker (window tint page)
  var picker = doc.getElementById('emFilmPicker');
  if (picker) {
    var profiles = $$('[data-film-name]', picker.parentNode);
    var buttons = profiles.map(function (profile) {
      var b = doc.createElement('button');
      b.type = 'button'; b.textContent = profile.dataset.filmName; b.setAttribute('aria-controls', profile.id);
      picker.appendChild(b); return b;
    });
    var select = function (i) { profiles.forEach(function (p, k) { p.hidden = k !== i; buttons[k].setAttribute('aria-pressed', String(k === i)); }); };
    buttons.forEach(function (b, i) { b.addEventListener('click', function () { select(i); }); });
    select(0); picker.hidden = false;
  }
  var comparison = doc.getElementById('compare');
  if (comparison && comparison.tagName === 'DETAILS') {
    if (location.hash === '#compare') comparison.open = true;
    doc.addEventListener('click', function (e) {
      var a = e.target.closest('a[href="#compare"]');
      if (a) { comparison.open = true; comparison.querySelector('summary').focus({ preventScroll: true }); }
    });
  }

  // ------------------------------------------------------------------ gallery: filters + lightbox
  var gallery = $('.emx-gallery');
  if (gallery) {
    var items = $$('a', gallery);
    $$('.emx-filters button').forEach(function (b, _, all) {
      b.addEventListener('click', function () {
        all.forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        var f = b.dataset.filter;
        items.forEach(function (a) { a.hidden = f !== 'all' && (a.dataset.tags || '').split(' ').indexOf(f) < 0; });
      });
    });
    var lb = doc.createElement('div');
    lb.className = 'emx-lightbox'; lb.setAttribute('role', 'dialog'); lb.setAttribute('aria-modal', 'true'); lb.setAttribute('aria-label', 'Photo viewer');
    lb.innerHTML = '<figure style="margin:0;text-align:center"><img alt=""><p></p></figure><button type="button" class="emx-lb-close" aria-label="Close">&times;</button><button type="button" class="emx-lb-prev" aria-label="Previous photo">&#8249;</button><button type="button" class="emx-lb-next" aria-label="Next photo">&#8250;</button>';
    body.appendChild(lb);
    var cur = 0, last = null;
    var visible = function () { return items.filter(function (a) { return !a.hidden; }); };
    var show = function (a) {
      var img = $('img', a);
      $('img', lb).src = a.getAttribute('href'); $('img', lb).alt = img ? img.alt : '';
      $('p', lb).textContent = a.dataset.caption || (img ? img.alt : '');
    };
    var openLb = function (a) { last = a; cur = visible().indexOf(a); show(a); lb.classList.add('is-open'); $('.emx-lb-close', lb).focus(); };
    var closeLb = function () { lb.classList.remove('is-open'); if (last) last.focus(); };
    var step = function (d) { var v = visible(); if (!v.length) return; cur = (cur + d + v.length) % v.length; show(v[cur]); };
    items.forEach(function (a) { a.addEventListener('click', function (e) { e.preventDefault(); openLb(a); }); });
    $('.emx-lb-close', lb).addEventListener('click', closeLb);
    $('.emx-lb-prev', lb).addEventListener('click', function () { step(-1); });
    $('.emx-lb-next', lb).addEventListener('click', function () { step(1); });
    lb.addEventListener('click', function (e) { if (e.target === lb) closeLb(); });
    doc.addEventListener('keydown', function (e) {
      if (!lb.classList.contains('is-open')) return;
      if (e.key === 'Escape') closeLb(); else if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'ArrowRight') step(1);
    });
  }

  // ------------------------------------------------------------------ reviews (only real ones, from media/reviews.json)
  var reviewsBox = $('[data-emx-reviews]');
  if (reviewsBox && window.fetch) {
    fetch(reviewsBox.dataset.emxReviews, { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : []; }).then(function (list) {
      if (!Array.isArray(list) || !list.length) return;
      reviewsBox.innerHTML = list.slice(0, 6).map(function (r) {
        var esc = function (s) { return String(s || '').replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
        var n = Math.max(1, Math.min(5, Math.round(r.rating || 5)));
        return '<figure class="emx-review"><div class="emx-stars" aria-label="' + n + ' out of 5 stars">' + '★★★★★'.slice(0, n) + '</div><blockquote>' + esc(r.text) + '</blockquote><cite>' + esc(r.name) + (r.vehicle ? ' &middot; ' + esc(r.vehicle) : '') + (r.source ? ' &middot; ' + esc(r.source) : '') + '</cite></figure>';
      }).join('');
      reviewsBox.hidden = false;
    }).catch(function () { /* keep the Google review call-to-action */ });
  }
})();
