/* EM Tinting — "Try it on your car" photo preview (#photo-preview).
 * The customer loads a photo of their own vehicle, outlines windows and painted panels by
 * tapping around them, and previews window tint shades and color PPF (gloss / satin / matte)
 * on the photo. Everything runs in the browser: the photo is never uploaded anywhere. */
(function () {
  'use strict';
  var root = document.getElementById('photo-preview');
  if (!root || !window.HTMLCanvasElement) return;
  var $ = function (s) { return root.querySelector(s); };
  var SHADES = [70, 50, 35, 20, 15, 5];
  var COLORS = [
    ['Obsidian Black', '#0b0c0e'], ['Cement Gray', '#8d9093'], ['Arctic White', '#e9eaea'], ['Racing Red', '#b5121b'],
    ['Voltage Blue', '#1d5fd6'], ['British Green', '#1f3b2c'], ['Ember Orange', '#e2561d'],
  ];
  var FINISH = {   // contrast kept from the original shading, specular kept, matte lift
    gloss: { k: 1.0, spec: 0.95, lift: 0 },
    satin: { k: 0.72, spec: 0.35, lift: 0.03 },
    matte: { k: 0.5, spec: 0.06, lift: 0.06 },
  };
  var MAX_SIDE = 1600;

  var stage = $('.pp-stage'), canvas = $('.pp-canvas'), ctx = canvas.getContext('2d');
  var input = $('.pp-file'), empty = $('.pp-empty'), tools = $('.pp-tools'), hint = $('.pp-hint');
  var shapesWrap = $('.pp-shapes'), opts = $('.pp-options');
  var img = null, base = null, baseData = null;           // original pixels
  var shapes = [], draft = null, selected = -1, compare = false, cache = null;

  // ---------------------------------------------------------------- loading
  function load(src, revoke) {
    var im = new Image();
    im.onload = function () {
      var s = Math.min(1, MAX_SIDE / Math.max(im.naturalWidth, im.naturalHeight));
      var w = Math.round(im.naturalWidth * s), h = Math.round(im.naturalHeight * s);
      base = document.createElement('canvas'); base.width = w; base.height = h;
      var bc = base.getContext('2d');
      bc.drawImage(im, 0, 0, w, h);
      try { baseData = bc.getImageData(0, 0, w, h); } catch (e) { baseData = null; }
      if (revoke) URL.revokeObjectURL(src);
      canvas.width = w; canvas.height = h;
      img = im; shapes = []; draft = null; selected = -1; cache = null;
      root.classList.add('has-photo');
      empty.hidden = true; tools.hidden = false;
      start('window');
      render();
    };
    im.onerror = function () { setHint('That file could not be opened. Try a JPG or PNG photo.'); };
    im.src = src;
  }
  input.addEventListener('change', function () {
    var f = input.files && input.files[0];
    if (!f) return;
    if (!/^image\//.test(f.type) && !/\.(jpe?g|png|webp|heic|heif)$/i.test(f.name)) { setHint('Please choose a photo.'); return; }
    load(URL.createObjectURL(f), true);
    input.value = '';
  });
  root.querySelectorAll('[data-pp-upload]').forEach(function (b) { b.addEventListener('click', function () { input.click(); }); });
  var sample = $('[data-pp-sample]');
  if (sample) sample.addEventListener('click', function () { load(sample.getAttribute('data-pp-sample'), false); });
  ['dragover', 'drop'].forEach(function (t) {
    stage.addEventListener(t, function (e) {
      e.preventDefault();
      if (t === 'drop' && e.dataTransfer.files[0]) load(URL.createObjectURL(e.dataTransfer.files[0]), true);
    });
  });

  // ---------------------------------------------------------------- drawing shapes
  function start(type) {
    draft = { type: type, pts: [] };
    selected = -1;
    setHint(type === 'window'
      ? 'Tap around the edge of a window, point by point. Tap the first point (or Done) to close it.'
      : 'Tap around a painted panel (hood, bumper, door…). Tap the first point (or Done) to close it.');
    renderUI(); render();
  }
  function setHint(t) { hint.textContent = t; }
  function toImage(e) {
    var r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * canvas.width / r.width, y: (e.clientY - r.top) * canvas.height / r.height, s: canvas.width / r.width };
  }
  function inside(pts, x, y) {
    var c = false;
    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      if ((pts[i].y > y) !== (pts[j].y > y) && x < (pts[j].x - pts[i].x) * (y - pts[i].y) / (pts[j].y - pts[i].y) + pts[i].x) c = !c;
    }
    return c;
  }
  function closeDraft() {
    if (!draft || draft.pts.length < 3) { setHint('Add at least 3 points around the area first.'); return; }
    var sh = draft.type === 'window' ? { type: 'window', pts: draft.pts, shade: 20 } : { type: 'panel', pts: draft.pts, color: COLORS[4][1], name: COLORS[4][0], finish: 'gloss' };
    // reuse the settings of the previous shape of the same type
    for (var i = shapes.length - 1; i >= 0; i--) if (shapes[i].type === sh.type) {
      if (sh.type === 'window') sh.shade = shapes[i].shade; else { sh.color = shapes[i].color; sh.name = shapes[i].name; sh.finish = shapes[i].finish; }
      break;
    }
    shapes.push(sh);
    selected = shapes.length - 1;
    draft = null; cache = null;
    setHint(sh.type === 'window' ? 'Choose a shade below. Add more windows, or tap a shape to edit it.' : 'Choose a film color and finish below. Add more panels, or tap a shape to edit it.');
    renderUI(); render();
  }
  var down = null;
  canvas.addEventListener('pointerdown', function (e) { down = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', function (e) {
    if (!img || !down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 10) { down = null; return; }
    down = null;
    var p = toImage(e);
    if (draft) {
      var f = draft.pts[0];
      if (draft.pts.length >= 3 && Math.hypot(p.x - f.x, p.y - f.y) < 16 * p.s) { closeDraft(); return; }
      draft.pts.push({ x: p.x, y: p.y });
      renderUI(); render();
      return;
    }
    selected = -1;
    for (var i = shapes.length - 1; i >= 0; i--) if (inside(shapes[i].pts, p.x, p.y)) { selected = i; break; }
    renderUI(); render();
  });

  // ---------------------------------------------------------------- rendering
  function hex2rgb(h) { var n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; }
  function maskFor(sh) {
    var m = document.createElement('canvas'); m.width = canvas.width; m.height = canvas.height;
    var c = m.getContext('2d');
    c.fillStyle = '#fff'; c.beginPath();
    sh.pts.forEach(function (p, i) { if (i) c.lineTo(p.x, p.y); else c.moveTo(p.x, p.y); });
    c.closePath(); c.fill();
    return c.getImageData(0, 0, m.width, m.height).data;
  }
  // Composite every shape onto a copy of the photo. Panels: the film color replaces the paint
  // while the photo's own light and shadow drive the shading (so curves, reflections and
  // body lines survive). Windows: glass darkens by the film's VLT, outer-surface glare stays.
  function composite() {
    if (cache) return cache;
    var out = new ImageData(new Uint8ClampedArray(baseData.data), baseData.width, baseData.height);
    var d = out.data, src = baseData.data, n = d.length;
    shapes.forEach(function (sh) {
      var m = maskFor(sh), i, a, L;
      if (sh.type === 'panel') {
        var sum = 0, cnt = 0;
        for (i = 0; i < n; i += 4) if (m[i + 3] > 127) { sum += (0.2126 * src[i] + 0.7152 * src[i + 1] + 0.0722 * src[i + 2]) / 255; cnt++; }
        var M = Math.max(0.04, cnt ? sum / cnt : 0.5), c = hex2rgb(sh.color), F = FINISH[sh.finish] || FINISH.gloss;
        for (i = 0; i < n; i += 4) {
          a = m[i + 3] / 255; if (!a) continue;
          L = (0.2126 * src[i] + 0.7152 * src[i + 1] + 0.0722 * src[i + 2]) / 255;
          var s = 1 + (Math.min(2.4, L / M) - 1) * F.k;                     // relative shading
          var spec = Math.max(0, (L - 0.72) / 0.28); spec = spec * spec * F.spec;
          for (var k = 0; k < 3; k++) {
            var v = Math.min(1, c[k] * s + F.lift + spec * (1 - c[k] * s));
            d[i + k] = src[i + k] * (1 - a) + v * 255 * a;
          }
        }
      } else {
        var g = 0.08 + (sh.shade / 100) * 0.92;                                // light let through
        for (i = 0; i < n; i += 4) {
          a = m[i + 3] / 255; if (!a) continue;
          L = (0.2126 * src[i] + 0.7152 * src[i + 1] + 0.0722 * src[i + 2]) / 255;
          var glare = Math.max(0, (L - 0.6) / 0.4); glare *= glare * 0.55;       // reflections on the outside of the glass
          for (var k2 = 0; k2 < 3; k2++) {
            var t = src[i + k2] / 255, v2 = t * g * (k2 === 2 ? 1.04 : 0.98) + glare * (1 - t * g);
            d[i + k2] = src[i + k2] * (1 - a) + Math.min(1, v2) * 255 * a;
          }
        }
      }
    });
    cache = out;
    return out;
  }
  function render() {
    if (!img) return;
    if (compare || !shapes.length || !baseData) ctx.drawImage(base, 0, 0);
    else ctx.putImageData(composite(), 0, 0);
    var lw = Math.max(2, canvas.width / 500);
    if (!compare) {
      shapes.forEach(function (sh, i) {
        if (i !== selected) return;
        path(sh.pts, true); ctx.lineWidth = lw * 1.4; ctx.strokeStyle = '#ff3b44'; ctx.setLineDash([lw * 4, lw * 3]); ctx.stroke(); ctx.setLineDash([]);
      });
      if (draft && draft.pts.length) {
        path(draft.pts, false); ctx.lineWidth = lw; ctx.strokeStyle = '#ff3b44'; ctx.stroke();
        draft.pts.forEach(function (p, i) {
          ctx.beginPath(); ctx.arc(p.x, p.y, lw * (i ? 2.2 : 3.6), 0, Math.PI * 2);
          ctx.fillStyle = i ? '#fff' : '#ff3b44'; ctx.fill();
        });
      }
    }
  }
  function path(pts, close) {
    ctx.beginPath();
    pts.forEach(function (p, i) { if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); });
    if (close) ctx.closePath();
  }

  // ---------------------------------------------------------------- UI
  function label(sh, i) {
    var nth = shapes.slice(0, i + 1).filter(function (s) { return s.type === sh.type; }).length;
    return (sh.type === 'window' ? 'Window ' + nth + ' · ' + sh.shade + '%' : 'Panel ' + nth + ' · ' + sh.name + ' ' + sh.finish);
  }
  function renderUI() {
    $('.pp-done').hidden = !draft;
    $('.pp-undo').hidden = !draft;
    $('.pp-add-window').classList.toggle('is-active', !!draft && draft.type === 'window');
    $('.pp-add-panel').classList.toggle('is-active', !!draft && draft.type === 'panel');
    shapesWrap.innerHTML = shapes.map(function (sh, i) {
      return '<button type="button" data-i="' + i + '" aria-pressed="' + (i === selected) + '">' + label(sh, i) + '</button>';
    }).join('');
    var sh = shapes[selected];
    if (!sh) { opts.innerHTML = ''; opts.hidden = true; }
    else if (sh.type === 'window') {
      opts.hidden = false;
      opts.innerHTML = '<span class="pp-label">Tint shade</span><div class="pp-shades">' + SHADES.map(function (v) {
        return '<button type="button" data-shade="' + v + '" aria-pressed="' + (sh.shade === v) + '"><b>' + v + '%</b></button>';
      }).join('') + '</div><button type="button" class="pp-del">Remove this window</button>';
    } else {
      opts.hidden = false;
      opts.innerHTML = '<span class="pp-label">Film color</span><div class="pp-colors">' + COLORS.map(function (c) {
        return '<button type="button" data-color="' + c[1] + '" data-name="' + c[0] + '" aria-pressed="' + (sh.color === c[1]) + '" title="' + c[0] + '"><span style="background:' + c[1] + '"></span><small>' + c[0] + '</small></button>';
      }).join('') + '</div><span class="pp-label">Finish</span><div class="pp-finishes">' + ['gloss', 'satin', 'matte'].map(function (f) {
        return '<button type="button" data-finish="' + f + '" aria-pressed="' + (sh.finish === f) + '">' + f[0].toUpperCase() + f.slice(1) + '</button>';
      }).join('') + '</div><button type="button" class="pp-del">Remove this panel</button>';
    }
    $('.pp-book').disabled = !shapes.length;
    $('.pp-save').disabled = !shapes.length;
    $('.pp-compare').disabled = !shapes.length;
  }
  $('.pp-add-window').addEventListener('click', function () { if (img) start('window'); });
  $('.pp-add-panel').addEventListener('click', function () { if (img) start('panel'); });
  $('.pp-done').addEventListener('click', closeDraft);
  $('.pp-undo').addEventListener('click', function () {
    if (!draft) return;
    draft.pts.pop(); renderUI(); render();
  });
  $('.pp-clear').addEventListener('click', function () {
    shapes = []; draft = null; selected = -1; cache = null;
    setHint('Cleared. Tap Add window or Add panel to start again.');
    renderUI(); render();
  });
  shapesWrap.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-i]'); if (!b) return;
    draft = null; selected = +b.dataset.i; renderUI(); render();
  });
  opts.addEventListener('click', function (e) {
    var sh = shapes[selected]; if (!sh) return;
    var b = e.target.closest('button'); if (!b) return;
    if (b.classList.contains('pp-del')) { shapes.splice(selected, 1); selected = -1; }
    else if (b.dataset.shade) sh.shade = +b.dataset.shade;
    else if (b.dataset.color) { sh.color = b.dataset.color; sh.name = b.dataset.name; }
    else if (b.dataset.finish) sh.finish = b.dataset.finish;
    else return;
    cache = null; renderUI(); render();
  });
  // zoom for precise outlining on small screens: the photo gets bigger, drag to pan, tap to place points
  var zoomBtn = $('.pp-zoom');
  zoomBtn.addEventListener('click', function () {
    var on = !stage.classList.contains('is-zoomed');
    var fx = (stage.scrollLeft + stage.clientWidth / 2) / (stage.scrollWidth || 1);
    stage.classList.toggle('is-zoomed', on);
    zoomBtn.setAttribute('aria-pressed', String(on));
    zoomBtn.textContent = on ? 'Zoom out' : 'Zoom in';
    if (on) stage.scrollLeft = fx * stage.scrollWidth - stage.clientWidth / 2;
  });
  var cmp = $('.pp-compare');
  function hold(on) { if (!shapes.length) return; compare = on; cmp.setAttribute('aria-pressed', String(on)); render(); }
  cmp.addEventListener('pointerdown', function (e) { e.preventDefault(); hold(true); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (t) { cmp.addEventListener(t, function () { if (compare) hold(false); }); });
  cmp.addEventListener('keydown', function (e) { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); hold(true); } });
  cmp.addEventListener('keyup', function () { hold(false); });

  $('.pp-save').addEventListener('click', function () {
    var was = selected; selected = -1; render();
    canvas.toBlob(function (blob) {
      selected = was; render();
      if (!blob) return;
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = 'em-tinting-preview.jpg';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    }, 'image/jpeg', 0.9);
  });

  // hand the previewed look to the existing booking wizard (notes + service), nothing else
  $('.pp-book').addEventListener('click', function () {
    var wins = shapes.filter(function (s) { return s.type === 'window'; });
    var pans = shapes.filter(function (s) { return s.type === 'panel'; });
    var lines = ['Photo preview (customer’s own photo, kept on their device):'];
    if (wins.length) lines.push('- Window tint shades previewed: ' + wins.map(function (s) { return s.shade + '%'; }).join(', '));
    if (pans.length) lines.push('- Color PPF previewed: ' + pans.map(function (s) { return s.name + ' ' + s.finish; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(', ') + ' (' + pans.length + ' panel' + (pans.length > 1 ? 's' : '') + ')');
    var service = wins.length ? 'Window Tint' : 'Paint Protection Film (PPF)';
    if (window.EMBooking) {
      var front = wins.length ? Math.min.apply(null, wins.map(function (s) { return s.shade; })) + '%' : null;
      window.EMBooking.send({ service: service, wizard: front ? { ewFront: front } : {}, form: {}, notes: lines.join('\n'), notesStrip: 'Photo preview \\(customer[\\s\\S]*?(?:\\n\\n|$)' });
      return;
    }
    var svc = document.querySelector('#emWizard button[data-value="' + service + '"], .ew-service button[data-value="' + service + '"]');
    if (svc) svc.click();
    else {
      var sel = document.querySelector('#bookingForm select[name="service"]');
      if (sel) { sel.value = service; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    }
    if (wins.length) {
      var v = Math.min.apply(null, wins.map(function (s) { return s.shade; })) + '%';
      var f = document.getElementById('ewFront');
      if (f && [].some.call(f.options, function (o) { return o.value === v; })) { f.value = v; f.dispatchEvent(new Event('change', { bubbles: true })); }
    }
    var notes = document.getElementById('ewNotes') || document.querySelector('#bookingForm textarea[name="notes"]');
    if (notes) {
      var rest = notes.value.replace(/Photo preview \(customer[\s\S]*?(?:\n\n|$)/, '').trim();
      notes.value = lines.join('\n') + (rest ? '\n\n' + rest : '');
      notes.dispatchEvent(new Event('input', { bubbles: true }));
    }
    var book = document.getElementById('book');
    if (book) book.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  renderUI();
})();
