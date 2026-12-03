/* EM Tinting — UI for the cinematic PPF installation demo (#ppf-cinema). */
import { createCinema, DEMOS } from './cinema.js';

const PRICES = { partial: null, full: 1600, track: 1900, body: 6000 };
const BLURB = {
  partial: 'Front bumper, the leading edge of the hood and fenders, and mirror caps.',
  full: 'Entire hood, front bumper, full front fenders and mirror caps. No line across the hood.',
  track: 'Full Front plus rocker panels and the impact zones ahead of the rear wheels.',
  body: 'Every painted exterior panel, wrapped edge to edge.',
};
const usd = n => '$' + n.toLocaleString('en-US');

(async function () {
  const root = document.getElementById('ppf-cinema');
  if (!root || root.dataset.ready) return;
  root.dataset.ready = '1';
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = s => root.querySelector(s);
  const stage = $('.ppfc-stage'), view = $('.ppfc-view');
  const status = $('.ppfc-status'), bar = $('.ppfc-progress i');
  const pkgEl = $('.ppfc-pkg'), capEl = $('.ppfc-cap'), chapters = $('.ppfc-chapters');
  const endCard = $('.ppfc-end'), playBtn = $('.ppfc-play'), replayBtn = $('.ppfc-replay');
  const tabs = [...root.querySelectorAll('.ppfc-tabs [data-pkg]')];

  let cine;
  try {
    const configUrl = root.dataset.config;
    const config = await (await fetch(configUrl)).json();
    cine = await createCinema({ container: view, config, configUrl, reduceMotion, onProgress: p => { bar.style.width = Math.round(p * 100) + '%'; } });
  } catch (err) {
    console.error('[ppf-cinema]', err);
    stage.dataset.state = 'error';
    status.textContent = 'The 3D demonstration could not start on this device.';
    return;
  }
  bar.style.width = '100%';

  let current = root.dataset.start || 'full';
  // chapter markers on the progress track
  function buildChapters() {
    const tl = cine.timeline();
    chapters.innerHTML = tl.steps.map(s => `<span style="left:${(s.t0 / tl.end) * 100}%" title="${s.cap}"></span>`).join('') + '<b></b>';
  }
  const fill = () => chapters.querySelector('b');

  function select(id, { autoplay = true } = {}) {
    current = id;
    tabs.forEach(b => b.setAttribute('aria-selected', String(b.dataset.pkg === id)));
    pkgEl.textContent = DEMOS[id].name;
    endCard.hidden = true;
    stage.classList.remove('is-ended');
    cine.play(id);
    if (!autoplay) cine.pause();
    buildChapters();
    syncPlay();
    const p = PRICES[id];
    $('.ppfc-end-name').textContent = DEMOS[id].name + ' · protected';
    $('.ppfc-end-blurb').textContent = BLURB[id];
    $('.ppfc-end-price').innerHTML = p ? `From <b>${usd(p)}</b> <small>starting price</small>` : '<b>By quote</b> <small>vehicle specific</small>';
    $('.ppfc-book').textContent = 'Book ' + DEMOS[id].name;
  }
  function syncPlay() {
    const on = cine.playing;
    playBtn.setAttribute('aria-pressed', String(!on));
    playBtn.setAttribute('aria-label', on ? 'Pause demonstration' : 'Play demonstration');
    playBtn.classList.toggle('is-paused', !on);
    stage.classList.toggle('is-playing', on && cine.time < cine.duration);
  }

  cine.on('step', (i, cap, tl) => {
    capEl.classList.remove('is-in');
    void capEl.offsetWidth;
    capEl.textContent = i < 0 ? 'HiTEK clear film, ready to install' : cap === 'protected' ? 'Highlighting the protected panels' : cap;
    capEl.classList.add('is-in');
    stage.classList.toggle('is-glow', i >= tl.steps.length);
  });
  cine.on('time', (time, tl) => { const f = fill(); if (f) f.style.width = Math.min(100, (time / tl.end) * 100) + '%'; });
  cine.on('end', () => {
    capEl.textContent = 'Virtually invisible. Fully protected.';
    endCard.hidden = false;
    stage.classList.add('is-ended');
    stage.classList.remove('is-playing');
  });

  tabs.forEach(b => b.addEventListener('click', () => { select(b.dataset.pkg); cine.start(); }));
  // keyboard: arrows move between package tabs
  root.querySelector('.ppfc-tabs').addEventListener('keydown', e => {
    const i = tabs.indexOf(document.activeElement);
    if (i < 0 || !/Arrow(Left|Right)/.test(e.key)) return;
    const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    n.focus(); n.click(); e.preventDefault();
  });
  replayBtn.addEventListener('click', () => { select(current); cine.start(); });
  $('.ppfc-end-replay').addEventListener('click', () => { select(current); cine.start(); });
  playBtn.addEventListener('click', () => {
    if (cine.playing) cine.pause();
    else if (cine.time >= cine.duration) { select(current); }
    else cine.resume();
    syncPlay();
  });
  $('.ppfc-book').addEventListener('click', () => {
    const name = DEMOS[current].name, p = PRICES[current];
    const payload = {
      service: 'Paint Protection Film (PPF)', wizard: {}, form: {},
      notes: 'Requested service: PPF ' + name + (p ? ' (from ' + usd(p) + ')' : '') + ', after watching the installation demo',
      notesStrip: 'Requested service: [^\\n]*\\n?', focus: 'date',
    };
    if (window.EMBooking) window.EMBooking.send(payload);
    else location.href = '/booking#book';
  });
  // "Watch it go on" links elsewhere on the page
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-cinema-pkg]');
    if (!a || !DEMOS[a.dataset.cinemaPkg]) return;
    e.preventDefault();
    root.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    select(a.dataset.cinemaPkg); cine.start();
  });

  // only render while on screen (and the tab is visible); autoplay the first time it is seen
  let seen = false, onScreen = false;
  const sync = () => { if (onScreen && !document.hidden) cine.start(); else cine.stop(); };
  new IntersectionObserver(es => {
    onScreen = es[0].isIntersecting;
    if (onScreen && !seen) { seen = true; select(current); }
    sync();
  }, { threshold: 0.25 }).observe(stage);
  document.addEventListener('visibilitychange', sync);

  select(current, { autoplay: false });
  stage.dataset.state = 'ready';
  cine.renderAt(0);
  window.__ppfCinema = cine;   // used by the automated tests
})();
