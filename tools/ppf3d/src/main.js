/* UI for the EM Tinting 3D configurator (#ppf-3d). Loaded by em-ppf-3d-boot.js.
 * Clear PPF coverage, color PPF (gloss / satin / matte / metallic), per-window tint with film
 * tiers, heat rejection comparison, build summary with published starting prices, hand-off to
 * the existing booking wizard and a shareable build link. */
import { createConfigurator, PACKAGES, FINISHES } from './ppf3d.js';

const COLORS = [
  { id: 'factory', name: 'Factory paint', hex: null },
  { id: 'obsidian', name: 'Obsidian Black', hex: '#0b0c0e' },
  { id: 'cement', name: 'Cement Gray', hex: '#8d9093' },
  { id: 'arctic', name: 'Arctic White', hex: '#e9eaea' },
  { id: 'racing', name: 'Racing Red', hex: '#b5121b' },
  { id: 'voltage', name: 'Voltage Blue', hex: '#1d5fd6' },
  { id: 'emerald', name: 'British Green', hex: '#1f3b2c' },
  { id: 'ember', name: 'Ember Orange', hex: '#e2561d' },
];
// Window film tiers: names, starting prices and IR figures exactly as published on emtinting.com.
// Starting prices are for a full vehicle (side and rear windows). ir: null = not published.
const FILMS = [
  { id: 'carbon', name: 'HITEK Carbon', short: 'Carbon', from: 160, ir: null, uv: null, tag: 'Classic look · value' },
  { id: 'ir', name: 'HITEK Ceramic IR', short: 'Ceramic IR', from: 300, ir: 75, uv: 99.9, tag: 'Ceramic heat control' },
  { id: 'plus', name: 'HITEK Ceramic Plus', short: 'Ceramic Plus', from: 450, ir: 92, uv: 99.9, tag: 'Maximum comfort' },
];
// Clear HiTEK PPF starting prices provided by EM Tinting (packages not listed are quoted).
const PPF_FROM = { full: 1600, track: 1900, body: 6000 };
const usd = n => '$' + n.toLocaleString('en-US');
const SHADES = [70, 50, 35, 20, 15, 5];
const shadeWord = v => (v <= 5 ? 'Limo' : v <= 15 ? 'Very dark' : v <= 20 ? 'Dark' : v <= 35 ? 'Medium' : v <= 50 ? 'Light' : 'Very light');
const WINDOWS = {
  windshield: 'Windshield',
  driverFront: 'Driver front',
  passengerFront: 'Passenger front',
  driverRear: 'Driver rear',
  passengerRear: 'Passenger rear',
  driverQuarter: 'Driver quarter',
  passengerQuarter: 'Passenger quarter',
  backGlass: 'Back glass',
  sunroof: 'Sunroof',
};
// side + rear glass = what the published full-vehicle starting price covers
const BODY_GLASS = ['driverFront', 'passengerFront', 'driverRear', 'passengerRear', 'driverQuarter', 'passengerQuarter', 'backGlass'];
const GROUPS = [
  { id: 'all', label: 'All sides & rear', zones: BODY_GLASS },
  { id: 'front', label: 'Front doors', zones: ['driverFront', 'passengerFront'] },
  { id: 'rear', label: 'Rear doors & back', zones: ['driverRear', 'passengerRear', 'driverQuarter', 'passengerQuarter', 'backGlass'] },
];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function boot() {
  const root = document.getElementById('ppf-3d');
  if (!root) return;
  const $ = s => root.querySelector(s);
  const stage = $('.ppf3d-stage');
  const view = $('.ppf3d-view');
  const bar = $('.ppf3d-progress i');
  const pkgWrap = $('.ppf3d-packages');
  const colorWrap = $('.ppf3d-colors');
  const finishWrap = $('.ppf3d-finishes');
  const modeBtns = [...root.querySelectorAll('.ppf3d-mode button')];
  const panes = [...root.querySelectorAll('[data-pane]')];
  const hudName = $('.ppf3d-hud-name');
  const hudSub = $('.ppf3d-hud-sub');
  const brand = $('.ppf3d-brand');
  brand.innerHTML = '<b>HiTEK</b> <span>PPF</span>';
  const rotBtn = $('.ppf3d-rotate');
  const resetBtn = $('.ppf3d-reset');
  const quoteBtn = $('.ppf3d-quote');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const configUrl = root.dataset.config;
  let config;
  try {
    const r = await fetch(configUrl, { cache: 'no-cache' });
    if (!r.ok) throw new Error('vehicle config ' + r.status);
    config = await r.json();
  } catch (err) {
    console.warn('[ppf-3d] not enabled:', err.message);
    return;
  }
  root.hidden = false;
  $('.ppf3d-vehicle').textContent = config.name || '';
  if (config.credit && config.credit.text) {
    const p = document.createElement('p');
    p.className = 'ppf3d-credit';
    p.append(config.credit.text + ' ');
    [['Source', config.credit.url], ['License', config.credit.license]].forEach(([label, href]) => {
      if (!/^https:\/\//.test(href || '')) return;
      const a = document.createElement('a');
      a.href = href; a.textContent = label; a.target = '_blank'; a.rel = 'noopener license';
      p.append(a, ' ');
    });
    ($('.ppf3d-build') || $('.ppf3d-foot') || stage).after(p);
  }

  const state = {
    mode: 'coverage', pkg: 'full', color: 'racing', finish: 'gloss', ppfType: 'clear',
    film: 'ir', tint: {}, sel: 'all',
    incPpf: true, incTint: false,
  };
  // default tint layout once the customer opens the tint tab: 20% on all side and rear glass
  BODY_GLASS.forEach(z => (state.tint[z] = 20));
  // each page opens the configurator on its own tab: data-mode="tint" | "coverage" | "color"
  const pageMode = root.dataset.mode;
  if (pageMode === 'tint') { state.mode = 'tint'; state.incTint = true; state.incPpf = false; }
  else if (pageMode === 'color') { state.mode = 'color'; state.ppfType = 'color'; }
  readShared();

  let cfg;
  try {
    cfg = await createConfigurator({
      container: view, config, configUrl, reduceMotion,
      onProgress: p => (bar.style.transform = `scaleX(${Math.max(0.04, Math.min(1, p))})`),
    });
  } catch (err) {
    console.error('[ppf-3d]', err);
    root.hidden = true;
    return;
  }
  window.__ppf3d = cfg;
  stage.dataset.state = 'ready';
  const zonesOnCar = cfg.tintZones || [];
  Object.keys(state.tint).forEach(z => { if (!zonesOnCar.includes(z)) delete state.tint[z]; });

  // ------------------------------------------------------------------ static UI
  pkgWrap.innerHTML = Object.entries(PACKAGES).map(([id, p], i) =>
    `<button type="button" role="radio" data-pkg="${id}"><span class="ppf3d-num">0${i + 1}</span><b>${p.name}</b><small>${p.blurb}</small><span class="ppf3d-from">${PPF_FROM[id] ? 'Clear PPF from ' + usd(PPF_FROM[id]) : 'Quoted for your vehicle'}</span></button>`).join('');
  colorWrap.innerHTML = COLORS.map(c =>
    `<button type="button" role="radio" data-color="${c.id}" title="${c.name}" aria-label="${c.name}"><span style="--c:${c.hex || 'conic-gradient(#b5121b,#2c2d30,#b5121b)'}"${c.hex ? '' : ' class="is-factory"'}></span><small>${c.name}</small></button>`).join('');
  finishWrap.innerHTML = Object.keys(FINISHES).map(f => `<button type="button" role="radio" data-finish="${f}">${f[0].toUpperCase() + f.slice(1)}</button>`).join('');

  const tintPane = $('[data-pane=tint]');
  const tintTab = $('.ppf3d-mode button[data-mode=tint]');
  if (tintTab && !zonesOnCar.length) tintTab.hidden = true;
  tintPane.innerHTML = `
    <div class="ppf3d-tint-grid">
      <div class="ppf3d-tint-col">
        <span class="ppf3d-label">Film</span>
        <div class="ppf3d-films" role="radiogroup" aria-label="Window film">${FILMS.map(f =>
          `<button type="button" role="radio" data-film="${f.id}"><b>${f.short}</b><small>${f.tag}</small><span class="ppf3d-from">From $${f.from}</span></button>`).join('')}</div>
        <span class="ppf3d-label">Windows <em class="ppf3d-label-hint">Tap a window here or on the car</em></span>
        <div class="ppf3d-groups" role="group" aria-label="Select a group of windows">${GROUPS.map(g =>
          `<button type="button" data-group="${g.id}">${g.label}</button>`).join('')}</div>
        <div class="ppf3d-windows" role="group" aria-label="Windows">${Object.entries(WINDOWS).filter(([z]) => zonesOnCar.includes(z)).map(([z, label]) =>
          `<button type="button" data-win="${z}"><span>${label}</span><b data-shade-of="${z}"></b></button>`).join('')}</div>
      </div>
      <div class="ppf3d-tint-col">
        <span class="ppf3d-label">Shade for <b class="ppf3d-sel-name"></b></span>
        <div class="ppf3d-shades" role="radiogroup" aria-label="Tint shade">${SHADES.map(v =>
          `<button type="button" role="radio" data-shade="${v}"><b>${v}%</b><small>${shadeWord(v)}</small></button>`).join('')}<button type="button" role="radio" data-shade="none"><b>None</b><small>No film</small></button></div>
        <p class="ppf3d-tint-note">Lower % = darker. Check your state&rsquo;s legal limits; front side windows and the windshield are usually restricted. Windshield and sunroof films are quoted separately.</p>
        <div class="ppf3d-heat" aria-label="Heat rejection comparison">
          <div class="ppf3d-heat-head"><span class="ppf3d-label">Heat rejection</span><span class="ppf3d-heat-read" aria-live="polite"></span></div>
          <canvas class="ppf3d-heat-canvas" height="190" aria-hidden="true"></canvas>
          <div class="ppf3d-heat-bars"></div>
          <p class="ppf3d-heat-note">Infrared (heat) rejection as published for each HiTEK film, &ldquo;up to&rdquo; values that vary by shade. Carbon is chosen for looks and privacy; ask us for its shade-specific heat data.</p>
        </div>
      </div>
    </div>`;
  const filmWrap = tintPane.querySelector('.ppf3d-films');
  const winWrap = tintPane.querySelector('.ppf3d-windows');
  const groupWrap = tintPane.querySelector('.ppf3d-groups');
  const shadeWrap = tintPane.querySelector('.ppf3d-shades');

  // build summary
  const build = document.createElement('div');
  build.className = 'ppf3d-build p3-reveal';
  build.innerHTML = `
    <div class="ppf3d-build-head"><p class="ppf3d-eyebrow">Your build</p><span class="ppf3d-build-veh"></span></div>
    <div class="ppf3d-build-lines">
      <label class="ppf3d-line"><input type="checkbox" data-inc="ppf"><span><b>Paint protection film</b><small class="ppf3d-line-ppf"></small></span><em class="ppf3d-line-price-ppf">Quoted for your vehicle</em></label>
      <label class="ppf3d-line"><input type="checkbox" data-inc="tint"><span><b>Window tint</b><small class="ppf3d-line-tint"></small></span><em class="ppf3d-line-price-tint"></em></label>
    </div>
    <div class="ppf3d-build-total"><span>Estimated starting price</span><strong class="ppf3d-total"></strong></div>
    <p class="ppf3d-build-note"></p>
    <div class="ppf3d-build-actions"><button type="button" class="ppf3d-book">Book this build</button><button type="button" class="ppf3d-share">Copy build link</button></div>`;
  $('.ppf3d-foot').after(build);
  if (quoteBtn) quoteBtn.hidden = true;            // replaced by "Book this build"

  // configurator layout: car stays pinned (sticky) while the options scroll beside / under it
  const layout = document.createElement('div');
  layout.className = 'ppf3d-layout';
  const panel = document.createElement('div');
  panel.className = 'ppf3d-panel';
  stage.before(layout);
  layout.append(stage, panel);
  panel.append(...[...root.querySelectorAll('.ppf3d-inner > .ppf3d-mode, .ppf3d-inner > [data-pane], .ppf3d-inner > .ppf3d-foot, .ppf3d-inner > .ppf3d-build, .ppf3d-inner > .ppf3d-credit')]);
  const header = document.querySelector('header.site-header, .em26-header, header');
  const setTop = () => {
    const h = header ? Math.max(0, Math.round(header.getBoundingClientRect().height)) : 0;
    root.style.setProperty('--p3-top', (getComputedStyle(header || document.body).position === 'fixed' || getComputedStyle(header || document.body).position === 'sticky' ? h : 0) + 'px');
  };
  setTop();
  window.addEventListener('resize', setTop);

  // ------------------------------------------------------------------ helpers
  const film = () => FILMS.find(f => f.id === state.film) || FILMS[1];
  const colorHex = () => (COLORS.find(c => c.id === state.color) || {}).hex || null;
  const selZones = () => {
    const g = GROUPS.find(x => x.id === state.sel);
    return (g ? g.zones : [state.sel]).filter(z => zonesOnCar.includes(z));
  };
  const tinted = () => Object.keys(WINDOWS).filter(z => state.tint[z] != null && zonesOnCar.includes(z));
  function ppfText() {
    const pk = PACKAGES[state.pkg].name;
    if (state.ppfType === 'clear' || state.color === 'factory') return `HiTEK clear PPF · ${pk}`;
    const c = COLORS.find(x => x.id === state.color);
    return `HiTEK color PPF · ${c.name} · ${state.finish} · ${pk}`;
  }
  function tintText() {
    const t = tinted();
    if (!t.length) return 'No windows selected';
    const shades = [...new Set(t.map(z => state.tint[z]))];
    const all = BODY_GLASS.filter(z => zonesOnCar.includes(z)).every(z => t.includes(z));
    const extras = t.filter(z => !BODY_GLASS.includes(z)).map(z => WINDOWS[z].toLowerCase());
    const where = all ? 'all sides & rear' + (extras.length ? ' + ' + extras.join(' + ') : '')
      : t.length > 3 ? `${t.length} windows` : t.map(z => WINDOWS[z]).join(', ');
    return `${film().name} · ${shades.length === 1 ? shades[0] + '% ' : 'mixed shades, '}${where}`;
  }
  function ppfPrice() {
    if (state.ppfType === 'color' && state.color !== 'factory') return { amount: 0, label: 'Quoted for your vehicle' };
    const v = PPF_FROM[state.pkg];
    return v ? { amount: v, label: `From ${usd(v)}` } : { amount: 0, label: 'Quoted for your vehicle' };
  }
  function tintPrice() {
    const t = tinted();
    if (!t.length) return { amount: 0, label: '—', note: '' };
    const full = BODY_GLASS.filter(z => zonesOnCar.includes(z)).every(z => t.includes(z));
    const extras = t.filter(z => !BODY_GLASS.includes(z)).map(z => WINDOWS[z].toLowerCase());
    if (full) return { amount: film().from, label: `From $${film().from}`, note: extras.length ? `${extras.join(' and ')} quoted separately` : '' };
    return { amount: 0, label: 'Quoted per window', note: '' };
  }

  // ------------------------------------------------------------------ render
  function render() {
    modeBtns.forEach(b => { const on = b.dataset.mode === state.mode; b.classList.toggle('is-active', on); b.setAttribute('aria-selected', String(on)); });
    panes.forEach(p => (p.hidden = p.dataset.pane === 'coverage' ? state.mode === 'tint' : p.dataset.pane !== state.mode));
    const radio = (wrap, attr, cur) => wrap.querySelectorAll(`button[${attr}]`).forEach(b => {
      const on = b.getAttribute(attr) === String(cur);
      b.classList.toggle('is-active', on); b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1;
    });
    radio(pkgWrap, 'data-pkg', state.pkg);
    radio(colorWrap, 'data-color', state.color);
    radio(finishWrap, 'data-finish', state.finish);
    finishWrap.querySelectorAll('button').forEach(b => (b.disabled = state.color === 'factory'));
    radio(filmWrap, 'data-film', state.film);

    // windows + shades
    const sel = selZones();
    groupWrap.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.group === state.sel)));
    winWrap.querySelectorAll('button[data-win]').forEach(b => {
      const z = b.dataset.win, v = state.tint[z];
      b.classList.toggle('is-sel', sel.includes(z));
      b.classList.toggle('is-tinted', v != null);
      b.setAttribute('aria-pressed', String(sel.includes(z)));
      b.querySelector('b').textContent = v == null ? 'None' : v + '%';
    });
    const selShades = [...new Set(sel.map(z => (state.tint[z] == null ? 'none' : String(state.tint[z]))))];
    radio(shadeWrap, 'data-shade', selShades.length === 1 ? selShades[0] : '');
    const g = GROUPS.find(x => x.id === state.sel);
    tintPane.querySelector('.ppf3d-sel-name').textContent = g ? g.label.toLowerCase() : (WINDOWS[state.sel] || '').toLowerCase();

    // HUD
    brand.lastChild.textContent = state.mode === 'tint' ? 'Window film' : 'PPF';
    if (state.mode === 'tint') {
      const t = tinted();
      hudName.textContent = t.length ? `${film().short} window tint` : 'No tint';
      hudSub.textContent = t.length ? tintText().replace(film().name + ' · ', '') : 'Choose windows to tint';
    } else if (state.mode === 'coverage') {
      hudName.textContent = PACKAGES[state.pkg].name;
      hudSub.textContent = 'HiTEK clear PPF · coverage shown in blue';
    } else {
      const c = COLORS.find(x => x.id === state.color);
      hudName.textContent = state.color === 'factory' ? 'Factory paint' : c.name;
      hudSub.textContent = state.color === 'factory' ? 'Choose a color film' : `HiTEK color PPF · ${state.finish} · ${PACKAGES[state.pkg].name}`;
    }

    // build summary
    build.querySelector('.ppf3d-build-veh').textContent = `Shown on a ${config.name || 'preview vehicle'}`;
    build.querySelector('[data-inc=ppf]').checked = state.incPpf;
    build.querySelector('[data-inc=tint]').checked = state.incTint;
    build.querySelector('.ppf3d-line-ppf').textContent = ppfText();
    build.querySelector('.ppf3d-line-tint').textContent = tintText();
    const tp = tintPrice();
    build.querySelector('.ppf3d-line-price-tint').textContent = tp.label;
    build.querySelectorAll('.ppf3d-line').forEach(l => l.classList.toggle('is-off', !l.querySelector('input').checked));
    const pp = ppfPrice();
    build.querySelector('.ppf3d-line-price-ppf').textContent = pp.label;
    let total, note = [];
    const sum = (state.incPpf ? pp.amount : 0) + (state.incTint ? tp.amount : 0);
    const quoted = (state.incPpf && !pp.amount) || (state.incTint && !tp.amount);
    if (sum) total = `${usd(sum)}+`;
    else if (state.incTint || state.incPpf) total = 'Custom quote';
    else total = '—';
    if (sum && quoted) note.push(state.incPpf && !pp.amount ? 'plus PPF, quoted for your vehicle' : 'plus window tint, quoted per window');
    else if (!sum && state.incPpf && !pp.amount) note.push(state.ppfType === 'color' ? 'Color PPF is quoted for your exact vehicle' : 'PPF is quoted for your exact vehicle');
    if (state.incTint && tp.note) note.push(tp.note);
    if (sum) note.push('Starting prices; your final price depends on your vehicle');
    build.querySelector('.ppf3d-total').textContent = total;
    build.querySelector('.ppf3d-build-note').textContent = note.join(' · ');
    build.querySelector('.ppf3d-book').disabled = !state.incPpf && !state.incTint;
    heat.update();
  }

  // ------------------------------------------------------------------ 3D sync
  const tintSpec = () => Object.fromEntries(zonesOnCar.map(z => [z, state.tint[z] == null ? null : state.tint[z]]));
  function applyMode(fly = true) {
    if (state.mode === 'tint') {
      cfg.setTint(tintSpec(), { fly });
      cfg.setFilmVisible(false);
      // keep the customer's color PPF on the car while they choose tint: the whole build at once
      cfg.setColorFilm(state.incPpf && state.ppfType === 'color' ? colorHex() : null, state.finish, state.pkg);
    } else {
      cfg.setTint(state.incTint ? tintSpec() : {});
      if (state.mode === 'coverage') {
        cfg.setColorFilm(null, null, state.pkg);
        cfg.setFilmVisible(true);
        cfg.setPackage(state.pkg, { fly });
      } else {
        cfg.setFilmVisible(false);
        cfg.setColorFilm(colorHex(), state.finish, state.pkg, { fly });
      }
    }
  }
  const touch = () => endScrollCamera();

  // ------------------------------------------------------------------ events
  $('.ppf3d-mode').addEventListener('click', e => {
    const b = e.target.closest('button[data-mode]');
    if (!b || b.dataset.mode === state.mode) return;
    touch();
    state.mode = b.dataset.mode;
    if (state.mode === 'tint') state.incTint = true;
    else { state.incPpf = true; state.ppfType = state.mode === 'color' ? 'color' : 'clear'; }
    applyMode();
    render();
  });
  pkgWrap.addEventListener('click', e => {
    const b = e.target.closest('button[data-pkg]');
    if (!b) return;
    touch();
    state.pkg = b.dataset.pkg; state.incPpf = true;
    cfg.setPackage(state.pkg, { fly: state.mode === 'coverage' });
    if (state.mode === 'color') cfg.setColorFilm(colorHex(), state.finish, state.pkg, { fly: true });
    render();
  });
  colorWrap.addEventListener('click', e => {
    const b = e.target.closest('button[data-color]');
    if (!b) return;
    touch();
    state.color = b.dataset.color; state.incPpf = true; state.ppfType = 'color';
    cfg.setColorFilm(colorHex(), state.finish, state.pkg);
    render();
  });
  finishWrap.addEventListener('click', e => {
    const b = e.target.closest('button[data-finish]');
    if (!b || b.disabled) return;
    touch();
    state.finish = b.dataset.finish;
    cfg.setColorFilm(colorHex(), state.finish, state.pkg);
    render();
  });
  filmWrap.addEventListener('click', e => {
    const b = e.target.closest('button[data-film]');
    if (!b) return;
    state.film = b.dataset.film; state.incTint = true;
    render();
  });
  function select(sel, fly = true) {
    touch();
    state.sel = sel;
    if (fly) {
      if (WINDOWS[sel]) cfg.focusTint(sel);
      else cfg.flyTo(sel === 'rear' ? { az: 150, polar: 74 } : sel === 'front' ? { az: 70, polar: 76 } : { az: 62, polar: 76 });
    }
    render();
  }
  groupWrap.addEventListener('click', e => { const b = e.target.closest('button[data-group]'); if (b) select(b.dataset.group); });
  winWrap.addEventListener('click', e => { const b = e.target.closest('button[data-win]'); if (b) select(b.dataset.win); });
  shadeWrap.addEventListener('click', e => {
    const b = e.target.closest('button[data-shade]');
    if (!b) return;
    touch();
    const v = b.dataset.shade === 'none' ? null : +b.dataset.shade;
    selZones().forEach(z => { if (v == null) delete state.tint[z]; else state.tint[z] = v; });
    state.incTint = tinted().length > 0;
    cfg.setTint(tintSpec());
    render();
  });
  // tap a window on the car (a tap, not a drag) to select it
  let down = null;
  view.addEventListener('pointerdown', e => (down = { x: e.clientX, y: e.clientY, t: performance.now() }));
  view.addEventListener('pointerup', e => {
    if (!down || state.mode !== 'tint') return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), dt = performance.now() - down.t;
    down = null;
    if (moved > 8 || dt > 500) return;
    const z = cfg.pickTint(e.clientX, e.clientY);
    if (z) select(z, false);
  });
  build.addEventListener('change', e => {
    const k = e.target.dataset.inc;
    if (!k) return;
    if (k === 'ppf') state.incPpf = e.target.checked;
    else state.incTint = e.target.checked;
    if (state.mode !== 'tint') cfg.setTint(state.incTint ? tintSpec() : {});
    render();
  });
  [pkgWrap, colorWrap, finishWrap, shadeWrap, filmWrap].forEach(g => g.addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    const btns = [...g.querySelectorAll('button:not([disabled])')];
    const i = btns.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    const n = btns[(i + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1) + btns.length) % btns.length];
    n.focus(); n.click();
  }));

  let auto = !reduceMotion;
  rotBtn.setAttribute('aria-pressed', String(auto));
  rotBtn.addEventListener('click', () => { touch(); auto = !auto; cfg.setAutoRotate(auto); rotBtn.setAttribute('aria-pressed', String(auto)); });
  if (reduceMotion) rotBtn.hidden = true;
  resetBtn.addEventListener('click', () => { touch(); cfg.resetView(); });

  // ------------------------------------------------------------------ heat comparison
  const heat = (() => {
    const wrap = tintPane.querySelector('.ppf3d-heat');
    const cv = wrap.querySelector('canvas');
    const read = wrap.querySelector('.ppf3d-heat-read');
    const bars = wrap.querySelector('.ppf3d-heat-bars');
    const lanes = [{ id: 'none', short: 'No film', ir: 0 }, ...FILMS];
    bars.innerHTML = lanes.map(l => `<div class="ppf3d-hbar" data-lane="${l.id}"><span>${l.short}</span><i><s style="width:${l.ir || 0}%"></s></i><b>${l.ir == null ? 'Ask us' : l.id === 'none' ? '0%' : 'Up to ' + l.ir + '%'}</b></div>`).join('');
    const ctx = cv.getContext('2d');
    let parts = [], raf = 0, visible = false, last = 0;
    function update() {
      const f = film();
      read.textContent = f.ir == null ? `${f.short}: ask for heat data` : `${f.short}: up to ${f.ir}% IR rejected`;
      bars.querySelectorAll('.ppf3d-hbar').forEach(b => b.classList.toggle('is-active', b.dataset.lane === f.id));
      if (reduceMotion || !visible) draw(0);
    }
    function size() {
      const w = cv.clientWidth || 300, dpr = Math.min(2, window.devicePixelRatio || 1);
      if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(190 * dpr); }
      return { w, h: 190, dpr };
    }
    function draw(dt) {
      const { w, h, dpr } = size();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const n = lanes.length, lw = w / n, glassY = h * 0.42;
      const sel = film().id;
      // spawn
      if (!reduceMotion) {
        lanes.forEach((l, i) => {
          if (l.ir != null && Math.random() < dt * 0.012) {
            const blocked = l.ir == null ? null : Math.random() * 100 < l.ir;
            parts.push({ lane: i, x: i * lw + lw * (0.2 + Math.random() * 0.6), y: -6, v: 70 + Math.random() * 40, blocked, life: 1 });
          }
        });
      }
      lanes.forEach((l, i) => {
        const x0 = i * lw, on = l.id === sel;
        ctx.fillStyle = on ? 'rgba(226,26,34,.10)' : 'rgba(255,255,255,.025)';
        ctx.fillRect(x0 + 3, 0, lw - 6, h);
        // glass + film
        ctx.fillStyle = 'rgba(160,200,230,.35)';
        ctx.fillRect(x0 + 8, glassY, lw - 16, 4);
        if (l.id !== 'none') { ctx.fillStyle = l.ir == null ? 'rgba(120,120,128,.8)' : `rgba(20,22,26,.95)`; ctx.fillRect(x0 + 8, glassY + 4, lw - 16, 3); }
        // cabin
        ctx.fillStyle = 'rgba(255,255,255,.04)';
        ctx.fillRect(x0 + 8, glassY + 12, lw - 16, h - glassY - 20);
        ctx.font = '600 10px Inter, system-ui, sans-serif';
        ctx.fillStyle = on ? '#fff' : '#8b8d93';
        ctx.textAlign = 'center';
        ctx.fillText(l.short.toUpperCase(), x0 + lw / 2, h - 8);
        if (l.ir == null) { ctx.fillStyle = '#6b6d73'; ctx.fillText('NO PUBLISHED IR DATA', x0 + lw / 2, glassY + 40); }
      });
      // particles
      parts.forEach(p => {
        p.y += p.v * dt / 1000;
        if (p.blocked && p.y >= glassY - 2) { p.y = glassY - 2; p.life -= dt / 380; }
        if (p.blocked == null && p.y >= glassY - 2) { p.y = glassY - 2; p.life -= dt / 600; }
        const inside = p.y > glassY;
        ctx.globalAlpha = Math.max(0, p.life) * (inside ? 0.9 : 0.75);
        ctx.fillStyle = inside ? '#ff5a1f' : '#ffb347';
        ctx.beginPath(); ctx.arc(p.x, p.y, p.blocked && p.y >= glassY - 2 ? 2.6 : 2, 0, Math.PI * 2); ctx.fill();
      });
      ctx.globalAlpha = 1;
      parts = parts.filter(p => p.life > 0 && p.y < h - 18);
    }
    function loop(t) {
      if (!visible) return;
      raf = requestAnimationFrame(loop);
      const dt = Math.min(64, t - (last || t)); last = t;
      draw(dt);
    }
    new IntersectionObserver(([en]) => {
      visible = en.isIntersecting && !reduceMotion;
      cancelAnimationFrame(raf); last = 0;
      if (visible) raf = requestAnimationFrame(loop); else draw(0);
    }).observe(cv);
    return { update };
  })();

  // ------------------------------------------------------------------ booking hand-off
  const buildLines = () => {
    const out = ['3D build (from the EM Tinting configurator):'];
    if (state.incPpf) out.push('- PPF: ' + ppfText() + ' (estimate shown: ' + ppfPrice().label + ')');
    if (state.incTint) {
      out.push(`- Window tint: ${film().name}`);
      tinted().forEach(z => out.push(`  ${WINDOWS[z]}: ${state.tint[z]}%`));
      const tp = tintPrice();
      out.push(`  Estimate shown: ${tp.label}${tp.note ? ' (' + tp.note + ')' : ''}`);
    }
    out.push('- Build link: ' + shareUrl());
    return out.join('\n');
  };
  function setSelect(id, val) {
    const el = document.getElementById(id);
    if (!el || ![...el.options].some(o => o.value === val)) return false;
    el.value = val;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  build.querySelector('.ppf3d-book').addEventListener('click', () => {
    const service = state.incTint ? 'Window Tint' : 'Paint Protection Film (PPF)';
    if (window.EMBooking) {
      // multi-page site: hand the build to the booking wizard (on this page or on /booking)
      const p = { service, wizard: {}, form: {}, notes: buildLines(), notesStrip: '3D build \\(from the EM Tinting configurator\\):[\\s\\S]*?- Build link: \\S+\\n?' };
      if (state.incTint) {
        const pct = z => (state.tint[z] == null ? 'None' : state.tint[z] + '%');
        const pick = zs => { const v = zs.map(z => state.tint[z]).filter(x => x != null); return v.length ? Math.max(...v) + '%' : 'None'; };
        p.wizard = { ewFilm: film().name, ewFront: pick(['driverFront', 'passengerFront']), ewRear: pick(['driverRear', 'passengerRear']), ewBack: pct('backGlass'), ewWind: state.tint.windshield != null ? state.tint.windshield + '%' : 'Not requested' };
        const v = tinted().map(z => state.tint[z]);
        p.form = { tint_package: film().name, windshield: state.tint.windshield != null };
        if (v.length) p.form.preferred_shade = Math.max(...v) + '%';
      }
      window.EMBooking.send(p);
      return;
    }
    const svc = document.querySelector(`#emWizard button[data-value="${service}"], .ew-service button[data-value="${service}"]`);
    if (svc) svc.click();
    else {
      const sel = document.querySelector('#bookingForm select[name="service"]');
      if (sel) { sel.value = service; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    }
    if (state.incTint) {
      const pct = z => (state.tint[z] == null ? 'None' : state.tint[z] + '%');
      const pick = zs => { const v = zs.map(z => state.tint[z]).filter(x => x != null); return v.length ? Math.max(...v) + '%' : 'None'; };
      setSelect('ewFilm', film().name);
      if (setSelect('ewFront', pick(['driverFront', 'passengerFront']))) {
        setSelect('ewRear', pick(['driverRear', 'passengerRear']));
        setSelect('ewBack', pct('backGlass'));
        setSelect('ewWind', state.tint.windshield != null ? state.tint.windshield + '%' : 'Not requested');
      } else {
        const v = tinted().map(z => state.tint[z]);
        if (v.length) setSelect('preferredShade', Math.max(...v) + '%');
        const form = document.getElementById('bookingForm');
        if (form && form.elements.windshield) form.elements.windshield.checked = state.tint.windshield != null;
        if (form && form.elements.tint_package) { form.elements.tint_package.value = film().name; form.elements.tint_package.dispatchEvent(new Event('change', { bubbles: true })); }
      }
    }
    const text = buildLines();
    const notes = document.getElementById('ewNotes') || document.querySelector('#bookingForm textarea[name="notes"]');
    if (notes) {
      const rest = notes.value.replace(/3D build \(from the EM Tinting configurator\):[\s\S]*?- Build link: \S+\n?/, '').trim();
      notes.value = text + (rest ? '\n\n' + rest : '');
      notes.dispatchEvent(new Event('input', { bubbles: true }));
    }
    document.getElementById('book')?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  });

  // ------------------------------------------------------------------ share link
  function shareUrl() {
    const t = zonesOnCar.map(z => (state.tint[z] == null ? '' : state.tint[z])).join('.');
    const q = [{ coverage: 'c', color: 'o', tint: 't' }[state.mode], state.pkg, state.color, state.finish, state.film, t, (state.incPpf ? 1 : 0) + '' + (state.incTint ? 1 : 0) + (state.ppfType === 'color' ? 'l' : 'c')].join('~');
    return `${location.origin}${location.pathname}?build=${encodeURIComponent(q)}#ppf-3d`;
  }
  function readShared() {
    const q = new URLSearchParams(location.search).get('build');
    if (!q) return;
    const [m, pkg, color, finish, filmId, t, inc] = q.split('~');
    state.mode = { c: 'coverage', o: 'color', t: 'tint' }[m] || state.mode;
    if (PACKAGES[pkg]) state.pkg = pkg;
    if (COLORS.some(c => c.id === color)) state.color = color;
    if (FINISHES[finish]) state.finish = finish;
    if (FILMS.some(f => f.id === filmId)) state.film = filmId;
    if (typeof t === 'string') {
      state._sharedTint = t.split('.');
    }
    if (/^[01]{2}[cl]$/.test(inc || '')) {
      state.incPpf = inc[0] === '1'; state.incTint = inc[1] === '1'; state.ppfType = inc[2] === 'l' ? 'color' : 'clear';
    }
  }
  if (state._sharedTint) {
    state.tint = {};
    zonesOnCar.forEach((z, i) => { const v = +state._sharedTint[i]; if (state._sharedTint[i] && SHADES.includes(v)) state.tint[z] = v; });
    delete state._sharedTint;
  }
  const shareBtn = build.querySelector('.ppf3d-share');
  shareBtn.addEventListener('click', async () => {
    const url = shareUrl();
    let ok = false;
    try { await navigator.clipboard.writeText(url); ok = true; } catch (e) { /* clipboard blocked */ }
    if (!ok && navigator.share) { try { await navigator.share({ title: 'My EM Tinting build', url }); ok = true; } catch (e) { /* cancelled */ } }
    if (!ok) window.prompt('Copy your build link:', url);
    shareBtn.textContent = ok ? 'Link copied' : 'Copy build link';
    setTimeout(() => (shareBtn.textContent = 'Copy build link'), 2200);
  });

  // ------------------------------------------------------------------ scroll-driven camera + reveals
  let scrollCam = !reduceMotion && !new URLSearchParams(location.search).get('build');
  function endScrollCamera() {
    if (!scrollCam) return;
    scrollCam = false;
    root.classList.remove('is-scroll-cam');
    cfg.setAutoRotate(auto);
  }
  cfg.controls.addEventListener('start', endScrollCamera);
  let ticking = false;
  function onScroll() {
    if (ticking || !scrollCam) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      if (!scrollCam) return;
      const r = stage.getBoundingClientRect(), vh = window.innerHeight;
      // 0 when the stage's top enters the bottom of the screen, 1 when its centre reaches 40% height
      const p = (vh - r.top) / (vh - vh * 0.4 + r.height / 2);
      cfg.scrollOrbit(p);
      if (p > 1.6 || r.bottom < 0) endScrollCamera();      // scrolled well past: hand back to auto-rotate
    });
  }
  if (scrollCam) {
    root.classList.add('is-scroll-cam');
    cfg.setAutoRotate(false);
    window.addEventListener('scroll', onScroll, { passive: true });
  }
  const io = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); } }), { threshold: 0.15 });
  root.querySelectorAll('.ppf3d-head, .ppf3d-stage, .ppf3d-mode, .p3-reveal').forEach(el => { el.classList.add('p3-reveal'); io.observe(el); });

  render();
  applyMode(false);

  let started = false;
  new IntersectionObserver(([en]) => {
    if (en.isIntersecting) {
      cfg.start();
      if (!started) {
        started = true;
        if (scrollCam) onScroll();
        else cfg.intro();
      }
    } else cfg.stop();
  }, { rootMargin: '100px 0px' }).observe(stage);
  document.addEventListener('visibilitychange', () => (document.hidden ? cfg.stop() : started && cfg.start()));
  if (new URLSearchParams(location.search).get('build')) root.scrollIntoView({ behavior: 'auto', block: 'start' });
}

boot();
