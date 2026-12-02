/* EM Tinting cinematic hero + Tint Studio (2026-12)
   - Hero: scroll-controlled sequence (GSAP ScrollTrigger) over real EM Tinting install photos.
     The studio M3's side glass steps through real shade layers as you scroll.
   - Tint Studio: choose front / rear / windshield shades on the same car, check Texas
     front-side limits, then carry the choice into the booking wizard.
   Glass layers are built from the car's own photographed glass (lightened or darkened per VLT). */
(function () {
  'use strict';

  var CANVAS = [2200, 1240];
  var ZONES = { windshield: [833, 95, 636, 249], front: [1436, 111, 186, 220], rear: [1615, 110, 182, 194] };
  var SHADES = [70, 50, 35, 20, 15, 5];
  var TX_FRONT_MIN = 25; // Texas DPS: front side windows must transmit at least 25% (glass + film)
  var BASE = 'media/cinema/tint/';
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function pct(v, of) { return (v / of * 100).toFixed(4) + '%'; }

  // Build registered glass layers inside a 2200x1240 car frame.
  function buildGlass(frame, lazy) {
    var wrap = document.createElement('div');
    wrap.className = 'em-glass';
    wrap.setAttribute('aria-hidden', 'true');
    var layers = {};
    Object.keys(ZONES).forEach(function (zone) {
      var z = ZONES[zone];
      var list = zone === 'windshield' ? [70] : SHADES;
      layers[zone] = {};
      list.forEach(function (vlt) {
        var img = new Image();
        img.alt = '';
        img.decoding = 'async';
        if (lazy) img.loading = 'lazy';
        img.src = BASE + zone + '-' + vlt + '.webp';
        img.style.left = pct(z[0], CANVAS[0]);
        img.style.top = pct(z[1], CANVAS[1]);
        img.style.width = pct(z[2], CANVAS[0]);
        wrap.appendChild(img);
        layers[zone][vlt] = img;
      });
    });
    frame.appendChild(wrap);
    return layers;
  }

  function showShade(layers, zone, vlt) {
    var set = layers[zone];
    Object.keys(set).forEach(function (k) { set[k].classList.toggle('on', String(k) === String(vlt)); });
  }

  // Continuous position along SHADES (0 = 70%, 5 = 5%): crossfade neighbouring layers.
  function blendShade(layers, zone, f) {
    var set = layers[zone];
    var i = Math.floor(f), frac = f - i;
    SHADES.forEach(function (vlt, k) {
      var img = set[vlt];
      img.classList.remove('on');
      img.style.opacity = k === i ? 1 : (k === i + 1 ? frac : 0);
    });
    var a = SHADES[Math.min(i, SHADES.length - 1)], b = SHADES[Math.min(i + 1, SHADES.length - 1)];
    return Math.round(a + (b - a) * frac);
  }

  function headerHeight() {
    var h = document.querySelector('.site-header');
    var v = h ? Math.round(h.getBoundingClientRect().height) : 0;
    document.documentElement.style.setProperty('--em-head', v + 'px');
    return v;
  }

  /* ---------------- Hero ---------------- */
  function initHero() {
    var root = document.getElementById('em-cine');
    if (!root) return;
    var car = root.querySelector('.em-cine-car');
    var hud = root.querySelector('.em-cine-hud b');
    var layers = buildGlass(car, false);
    showShade(layers, 'windshield', 'none');
    var head = headerHeight();

    var canAnimate = !reduced && window.gsap && window.ScrollTrigger;
    if (!canAnimate) {
      root.classList.add('is-static');
      showShade(layers, 'front', 35); showShade(layers, 'rear', 35);
      if (hud) hud.textContent = '35%';
      return;
    }

    var gsap = window.gsap;
    gsap.registerPlugin(window.ScrollTrigger);
    window.ScrollTrigger.config({ ignoreMobileResize: true });

    var shots = root.querySelectorAll('.em-cine-shot');
    var copies = root.querySelectorAll('.em-cine-copy');
    var steps = root.querySelectorAll('.em-cine-steps li');
    var bar = root.querySelector('.em-cine-progress');
    var tint = { f: 0 };
    var renderTint = function () {
      var v = blendShade(layers, 'front', tint.f);
      blendShade(layers, 'rear', tint.f);
      if (hud) hud.textContent = v + '%';
    };
    renderTint();

    var tl = gsap.timeline({
      defaults: { ease: 'power2.out' },
      scrollTrigger: {
        trigger: root,
        start: function () { return 'top ' + headerHeight(); },
        end: function () { return '+=' + Math.round(window.innerHeight * 3.4); },
        pin: true,
        scrub: 0.6,
        anticipatePin: 1,
        invalidateOnRefresh: true,
        onUpdate: function (self) {
          var idx = Math.min(3, Math.floor(self.progress * tl.duration() / 1.05));
          steps.forEach(function (li, k) { li.classList.toggle('on', k === idx); });
        }
      }
    });

    // Beat 0: studio M3, side glass from 70% to limo
    tl.to(tint, { f: SHADES.length - 1, duration: 1, ease: 'none', onUpdate: renderTint }, 0)
      .fromTo(car, { scale: 1 }, { scale: 1.07, duration: 1.2, ease: 'none' }, 0)
      .to(copies[0], { autoAlpha: 0, y: -24, duration: 0.2, ease: 'power1.in' }, 0.82)
      .to(root.querySelector('.em-cine-hud'), { autoAlpha: 0, duration: 0.15 }, 0.9)
      .to(root.querySelector('.em-cine-scroll'), { autoAlpha: 0, duration: 0.08 }, 0.04);

    // Beats 1-3: real install photography
    [1, 2, 3].forEach(function (n) {
      var at = n * 1.05;
      var shot = shots[n], img = shot.querySelector('img'), copy = copies[n];
      tl.fromTo(shot, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.28, ease: 'none' }, at - 0.08)
        .fromTo(img, { scale: 1.16, xPercent: n === 2 ? 2 : -1.5 }, { scale: 1.0, xPercent: 0, duration: 1.25, ease: 'none' }, at - 0.08)
        .fromTo(copy, { autoAlpha: 0, y: 28 }, { autoAlpha: 1, y: 0, duration: 0.22 }, at + 0.08);
      if (n < 3) tl.to(copy, { autoAlpha: 0, y: -24, duration: 0.2, ease: 'power1.in' }, at + 0.8);
    });
    tl.fromTo(bar, { scaleX: 0 }, { scaleX: 1, duration: tl.duration(), ease: 'none' }, 0);

    window.addEventListener('load', function () { window.ScrollTrigger.refresh(); });
  }

  /* ---------------- Tint Studio ---------------- */
  function initStudio() {
    var root = document.getElementById('tint-studio');
    if (!root) return;
    var frame = root.querySelector('.em-ts-car');
    var layers = buildGlass(frame, true);
    var law = root.querySelector('.em-ts-law');
    var tagF = root.querySelector('[data-tag="front"]');
    var tagR = root.querySelector('[data-tag="rear"]');
    var tagW = root.querySelector('[data-tag="windshield"]');
    var status = root.querySelector('.em-ts-status');

    function val(name) { var el = root.querySelector('input[name="' + name + '"]:checked'); return el ? el.value : null; }

    function update() {
      var f = +val('ts-front'), r = +val('ts-rear'), w = val('ts-wind');
      showShade(layers, 'front', f);
      showShade(layers, 'rear', r);
      showShade(layers, 'windshield', w === '70' ? 70 : 'none');
      tagF.textContent = 'Front doors ' + f + '%';
      tagR.textContent = 'Rear ' + r + '%';
      tagW.textContent = w === '70' ? 'Windshield 70%' : 'Windshield: none';
      if (f < TX_FRONT_MIN) {
        law.className = 'em-ts-law warn';
        law.textContent = f + '% is darker than Texas allows on the front side windows. They must let in at least 25% of light (glass and film together), so choose 35% or lighter up front.';
      } else {
        law.className = 'em-ts-law';
        law.textContent = 'Front sides at ' + f + '% meet the Texas 25% minimum on most factory glass. Rear side and back glass can be any shade when the vehicle has both outside mirrors.';
      }
    }
    root.addEventListener('change', update);
    update();

    root.querySelector('.em-ts-apply').addEventListener('click', function () {
      var f = val('ts-front') + '%', r = val('ts-rear') + '%', w = val('ts-wind') === '70' ? '70%' : 'Not requested';
      var setSel = function (id, v) {
        var el = document.getElementById(id);
        if (!el) return false;
        for (var i = 0; i < el.options.length; i++) {
          if (el.options[i].value === v) { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); return true; }
        }
        return false;
      };
      var wizard = document.getElementById('emWizard');
      if (wizard) {
        var tintBtn = wizard.querySelector('[data-key="service"] [data-value="Window Tint"]');
        if (tintBtn && !tintBtn.classList.contains('chosen')) tintBtn.click();
        setSel('ewFront', f); setSel('ewRear', r); setSel('ewBack', r); setSel('ewWind', w);
      } else {
        var form = document.getElementById('bookingForm');
        if (form) {
          if (form.elements.service) form.elements.service.value = 'Window Tint';
          if (form.elements.preferred_shade) form.elements.preferred_shade.value = 'Custom / different shades';
          if (form.elements.notes) form.elements.notes.value = ('Tint Studio: front doors ' + f + ', rear ' + r + ', windshield ' + w + '\n' + form.elements.notes.value).trim();
        }
      }
      if (status) status.textContent = 'Added to your booking: front doors ' + f + ', rear ' + r + ', windshield ' + (w === '70%' ? '70%' : 'not requested') + '.';
      var book = document.getElementById('book');
      if (book) book.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    });
  }

  function init() { initHero(); initStudio(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
