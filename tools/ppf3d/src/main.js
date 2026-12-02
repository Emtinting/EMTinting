/* UI for the HiTEK PPF 3D configurator (#ppf-3d). Loaded by em-ppf-3d-boot.js. */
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

async function boot() {
  const root = document.getElementById('ppf-3d');
  if (!root) return;
  const stage = root.querySelector('.ppf3d-stage');
  const view = root.querySelector('.ppf3d-view');
  const bar = root.querySelector('.ppf3d-progress i');
  const status = root.querySelector('.ppf3d-status');
  const pkgWrap = root.querySelector('.ppf3d-packages');
  const colorWrap = root.querySelector('.ppf3d-colors');
  const finishWrap = root.querySelector('.ppf3d-finishes');
  const modeBtns = [...root.querySelectorAll('.ppf3d-mode button')];
  const panes = [...root.querySelectorAll('[data-pane]')];
  const hudName = root.querySelector('.ppf3d-hud-name');
  const hudSub = root.querySelector('.ppf3d-hud-sub');
  const rotBtn = root.querySelector('.ppf3d-rotate');
  const resetBtn = root.querySelector('.ppf3d-reset');
  const quoteBtn = root.querySelector('.ppf3d-quote');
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
  root.querySelector('.ppf3d-vehicle').textContent = config.name || '';
  if (config.credit && config.credit.text) {
    // license attribution for the 3D model (e.g. CC BY 4.0)
    const p = document.createElement('p');
    p.className = 'ppf3d-credit';
    p.append(config.credit.text + ' ');
    [['Source', config.credit.url], ['License', config.credit.license]].forEach(([label, href]) => {
      if (!/^https:\/\//.test(href || '')) return;
      const a = document.createElement('a');
      a.href = href; a.textContent = label; a.target = '_blank'; a.rel = 'noopener license';
      p.append(a, ' ');
    });
    (root.querySelector('.ppf3d-foot') || stage).after(p);
  }

  const state = { mode: 'coverage', pkg: 'full', color: 'racing', finish: 'gloss' };
  let cfg;
  try {
    cfg = await createConfigurator({
      container: view, config, configUrl, reduceMotion,
      onProgress: p => (bar.style.transform = `scaleX(${Math.max(0.04, Math.min(1, p))})`),
    });
  } catch (err) {
    // Model host unreachable, blocked or the device can't render it: remove the section
    // entirely rather than show customers a broken stage.
    console.error('[ppf-3d]', err);
    root.hidden = true;
    return;
  }
  window.__ppf3d = cfg;
  stage.dataset.state = 'ready';

  // ---- UI
  pkgWrap.innerHTML = Object.entries(PACKAGES).map(([id, p], i) =>
    `<button type="button" role="radio" data-pkg="${id}"><span class="ppf3d-num">0${i + 1}</span><b>${p.name}</b><small>${p.blurb}</small></button>`).join('');
  colorWrap.innerHTML = COLORS.map(c =>
    `<button type="button" role="radio" data-color="${c.id}" title="${c.name}" aria-label="${c.name}"><span style="--c:${c.hex || 'conic-gradient(#b5121b,#2c2d30,#b5121b)'}"${c.hex ? '' : ' class="is-factory"'}></span><small>${c.name}</small></button>`).join('');
  finishWrap.innerHTML = Object.keys(FINISHES).map(f => `<button type="button" role="radio" data-finish="${f}">${f[0].toUpperCase() + f.slice(1)}</button>`).join('');

  function render() {
    modeBtns.forEach(b => { const on = b.dataset.mode === state.mode; b.classList.toggle('is-active', on); b.setAttribute('aria-selected', String(on)); });
    panes.forEach(p => (p.hidden = p.dataset.pane !== 'coverage' && p.dataset.pane !== state.mode));
    pkgWrap.querySelectorAll('button').forEach(b => { const on = b.dataset.pkg === state.pkg; b.classList.toggle('is-active', on); b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
    colorWrap.querySelectorAll('button').forEach(b => { const on = b.dataset.color === state.color; b.classList.toggle('is-active', on); b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
    finishWrap.querySelectorAll('button').forEach(b => { const on = b.dataset.finish === state.finish; b.classList.toggle('is-active', on); b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; b.disabled = state.color === 'factory'; });
    if (state.mode === 'coverage') {
      hudName.textContent = PACKAGES[state.pkg].name;
      hudSub.textContent = 'HiTEK clear PPF · coverage shown in blue';
      quoteBtn.textContent = `Quote ${PACKAGES[state.pkg].name}`;
    } else {
      const c = COLORS.find(x => x.id === state.color);
      hudName.textContent = state.color === 'factory' ? 'Factory paint' : `${c.name}`;
      hudSub.textContent = state.color === 'factory' ? 'Choose a color film' : `HiTEK color PPF · ${state.finish} · ${PACKAGES[state.pkg].name}`;
      quoteBtn.textContent = 'Quote color PPF';
    }
  }

  function applyMode() {
    if (state.mode === 'coverage') {
      cfg.setColorFilm(null, null, state.pkg);
      cfg.setFilmVisible(true);
      cfg.setPackage(state.pkg);
    } else {
      cfg.setFilmVisible(false);
      cfg.setColorFilm(colorHex(), state.finish, state.pkg, { fly: true });
    }
  }
  const colorHex = () => (COLORS.find(c => c.id === state.color) || {}).hex || null;

  root.querySelector('.ppf3d-mode').addEventListener('click', e => {
    const b = e.target.closest('button[data-mode]');
    if (!b || b.dataset.mode === state.mode) return;
    state.mode = b.dataset.mode;
    applyMode();
    render();
  });
  pkgWrap.addEventListener('click', e => {
    const b = e.target.closest('button[data-pkg]');
    if (!b) return;
    state.pkg = b.dataset.pkg;
    cfg.setPackage(state.pkg, { fly: state.mode === 'coverage' });
    if (state.mode === 'color') cfg.setColorFilm(colorHex(), state.finish, state.pkg, { fly: true });
    render();
  });
  colorWrap.addEventListener('click', e => {
    const b = e.target.closest('button[data-color]');
    if (!b) return;
    state.color = b.dataset.color;
    cfg.setColorFilm(colorHex(), state.finish, state.pkg);
    render();
  });
  finishWrap.addEventListener('click', e => {
    const b = e.target.closest('button[data-finish]');
    if (!b || b.disabled) return;
    state.finish = b.dataset.finish;
    cfg.setColorFilm(colorHex(), state.finish, state.pkg);
    render();
  });
  [pkgWrap, colorWrap, finishWrap].forEach(g => g.addEventListener('keydown', e => {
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
  rotBtn.addEventListener('click', () => { auto = !auto; cfg.setAutoRotate(auto); rotBtn.setAttribute('aria-pressed', String(auto)); });
  if (reduceMotion) rotBtn.hidden = true;
  resetBtn.addEventListener('click', () => cfg.resetView());

  quoteBtn.addEventListener('click', () => {
    const label = state.mode === 'coverage'
      ? `PPF package: ${PACKAGES[state.pkg].name} (HiTEK)`
      : `Color PPF: ${(COLORS.find(c => c.id === state.color) || {}).name}, ${state.finish} finish, ${PACKAGES[state.pkg].name} (HiTEK)`;
    const svc = document.querySelector('#emWizard button[data-value="Paint Protection Film (PPF)"], .ew-service button[data-value="Paint Protection Film (PPF)"]');
    if (svc) svc.click();
    const notes = document.getElementById('ewNotes');
    if (notes && !notes.value.trim()) { notes.value = label; notes.dispatchEvent(new Event('input', { bubbles: true })); }
    const sel = document.querySelector('#bookingForm select[name="service"]');
    if (sel && !svc) { sel.value = 'Paint Protection Film (PPF)'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    const plainNotes = document.querySelector('#bookingForm textarea[name="notes"]');
    if (plainNotes && !notes && !plainNotes.value.trim()) plainNotes.value = label;
    document.getElementById('book')?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
  });

  render();
  cfg.setPackage(state.pkg, { fly: false });

  // render only while visible
  let started = false;
  new IntersectionObserver(([en]) => {
    if (en.isIntersecting) {
      cfg.start();
      if (!started) { started = true; cfg.intro(); }
    } else cfg.stop();
  }, { rootMargin: '100px 0px' }).observe(stage);
  document.addEventListener('visibilitychange', () => (document.hidden ? cfg.stop() : started && cfg.start()));
}

boot();
