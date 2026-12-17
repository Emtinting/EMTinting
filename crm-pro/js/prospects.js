// Find customers: finds local businesses that could send EM Tinting work (dealers, body shops, detailers…) on
// OpenStreetMap, reads their websites, scores the fit and drafts a personal first email with the shop's free
// Workers AI (em-tinting-ai Worker, /outreach/*, owner sign-in required). Nothing is sent from here: "Send" opens the
// owner's own email (mail app, Gmail or Yahoo Mail) with the message filled in, and the list tracks what happens next.
// Auto-find (Setup): the Worker searches the owner's areas and reads/drafts on its own schedule; if the map service
// turns the Worker away, this screen runs that search from the browser the next time it's open.
import { db, esc, icon, toast, sheet, busy, ago, phoneFmt, telHref, confirmBox, insert, todayYmd, dateLabel, timeLabel } from './core.js';

const API = 'https://em-tinting-ai.marianoemmanuel76.workers.dev/outreach/';
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const GEOCODE = 'https://nominatim.openstreetmap.org/search?';
export const CENTERS = {
  richmond: ['Richmond', 29.5822, -95.7608], sugarland: ['Sugar Land', 29.6197, -95.6349], katy: ['Katy', 29.7858, -95.8245],
  houston: ['Houston', 29.7604, -95.3698], rosenberg: ['Rosenberg', 29.5572, -95.8086], fulshear: ['Fulshear', 29.6930, -95.8994]
};
const MAX_AREAS = 8;
// OpenStreetMap searches per customer type (the Worker has the same list for Auto-find: keep them in step)
const Q = {
  dealer: ['nwr["shop"="car"]'],
  body: ['nwr["shop"="car_repair"]["name"~"collision|body|paint|glass|restoration|dent",i]', 'nwr["craft"="car_painter"]',
    'nwr["shop"="car_repair"]["service:vehicle:body_repair"="yes"]', 'nwr["shop"="car_repair"]["service:vehicle:glass"="yes"]'],
  detail: ['nwr["amenity"="car_wash"]', 'nwr["service:vehicle:detailing"="yes"]', 'nwr["shop"="car_repair"]["name"~"detail",i]', 'nwr["shop"="car"]["name"~"detail",i]'],
  repair: ['nwr["shop"="car_repair"]', 'nwr["shop"="tyres"]'],
  fleet: ['nwr["amenity"="car_rental"]', 'nwr["amenity"="truck_rental"]', 'nwr["name"~"limo|limousine",i]["office"]', 'nwr["name"~"limo|limousine",i]["shop"]'],
  moto: ['nwr["shop"="motorcycle"]', 'nwr["shop"="atv"]']
};
const FILTERS = [['waiting', 'Waiting on you'], ['new', 'Not read yet'], ['sent', 'Sent'], ['talking', 'Talking'], ['won', 'Won'], ['other', 'Not a fit / skipped']];
const PER_RUN = 10, FOLLOW_DAYS = 5, NEURONS_PER_DRAFT = 35;

const S = { loaded: false, loading: null, at: 0, error: '', settings: null, saved: false, prospects: [], cats: {}, budget: null, auto: null };
let filter = localStorage.getItem('emx_out_f') || 'waiting';
let run = null, root = null;
const redraw = () => { if (root && root.isConnected) draw(root); };
const get = id => S.prospects.find(p => p.id === id) || null;
const put = p => { const i = S.prospects.findIndex(x => x.id === p.id); if (i >= 0) S.prospects[i] = p; else S.prospects.push(p); };
const cat = p => (S.cats[p.cat] || {}).label || 'Business';

// ------------------------------------------------------------------ API
async function api(path, body) {
  const { data } = await db.auth.getSession();
  const token = data && data.session && data.session.access_token;
  if (!token) { const e = new Error('Please sign in again.'); e.status = 401; throw e; }
  let r;
  try {
    r = await fetch(API + path, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch (e) { throw new Error('Could not reach the outreach service. Check your connection.'); }
  let j = {}; try { j = await r.json(); } catch (e) { /* empty */ }
  if (!r.ok) { const e = new Error(j.error || `The outreach service did not answer (${r.status}).`); e.status = r.status; throw e; }
  return j;
}
function load() {
  if (S.loading) return S.loading;
  S.loading = api('state').then(j => { Object.assign(S, j, { loaded: true, error: '', at: Date.now() }); })
    .catch(e => { S.error = e.message; }).finally(() => { S.loading = null; redraw(); setTimeout(autoFallback, 0); });
  return S.loading;
}

// search areas: presets or any town / ZIP ({ key, name, lat, lon })
const presetArea = k => CENTERS[k] ? { key: k, name: CENTERS[k][0], lat: CENTERS[k][1], lon: CENTERS[k][2] } : null;
export function areasOf(st = S.settings) {
  const list = st && Array.isArray(st.areas) && st.areas.length ? st.areas : [presetArea(st && st.center) || presetArea('richmond')];
  return list.filter(a => a && Number.isFinite(a.lat) && Number.isFinite(a.lon));
}
const areaKey = (lat, lon) => `g:${Math.round(lat * 1e4) / 1e4},${Math.round(lon * 1e4) / 1e4}`;
const joinNames = names => names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
const areaNames = () => joinNames(areasOf().map(a => a.name));

// ------------------------------------------------------------------ finding businesses (OpenStreetMap, from this browser)
const miles = (a1, o1, a2, o2) => { const r = Math.PI / 180, x = (o2 - o1) * r * Math.cos((a1 + a2) / 2 * r), y = (a2 - a1) * r; return Math.sqrt(x * x + y * y) * 3958.8; };
function catOf(t, wanted) {
  const n = `${t.name || ''} ${t.brand || ''}`;
  let c = '';
  if (t.amenity === 'car_wash' || t['service:vehicle:detailing'] === 'yes' || (/detail/i.test(n) && (t.shop === 'car_repair' || t.shop === 'car'))) c = 'detail';
  else if (t.craft === 'car_painter' || (t.shop === 'car_repair' && (/collision|body|paint|glass|restoration|dent/i.test(n) || t['service:vehicle:body_repair'] === 'yes' || t['service:vehicle:glass'] === 'yes'))) c = 'body';
  else if (t.shop === 'motorcycle' || t.shop === 'atv') c = 'moto';
  else if (t.amenity === 'car_rental' || t.amenity === 'truck_rental' || /limo|limousine/i.test(n)) c = 'fleet';
  else if (t.shop === 'car') c = 'dealer';
  else if (t.shop === 'car_repair' || t.shop === 'tyres') c = 'repair';
  if (c && !wanted.includes(c) && c === 'body' && wanted.includes('repair')) c = 'repair';
  return wanted.includes(c) ? c : '';
}
export function overpassQuery(cats, lat, lon, radiusMi) {
  const around = `(around:${Math.round(radiusMi * 1609.34)},${lat},${lon});`;
  return `[out:json][timeout:30];(${[...new Set(cats.flatMap(c => Q[c] || []))].map(q => q + around).join('')});out center tags 600;`;
}
export function toPlaces(elements, wanted, lat0, lon0) {
  const out = [], seen = new Set();
  for (const e of elements || []) {
    const t = e.tags || {}, name = String(t.name || t.brand || '').trim();
    if (!name || Object.keys(t).some(k => /^(disused|abandoned|was):/.test(k))) continue;
    const c = catOf(t, wanted); if (!c) continue;
    const lat = e.lat ?? (e.center && e.center.lat), lon = e.lon ?? (e.center && e.center.lon);
    if (lat == null || lon == null) continue;
    const id = `osm:${e.type}/${e.id}`; if (seen.has(id)) continue; seen.add(id);
    out.push({ id, name, cat: c, brand: t.brand || '', addr: [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' '), city: t['addr:city'] || '',
      phone: t.phone || t['contact:phone'] || '', website: t.website || t['contact:website'] || t.url || '', email: t.email || t['contact:email'] || '',
      lat, lon, dist: Math.round(miles(lat0, lon0, lat, lon) * 10) / 10 });
  }
  return out.sort((a, b) => a.dist - b.dist);
}
async function overpass(q) {
  let last = null;
  for (const url of OVERPASS) {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) });
      if (r.ok) return await r.json();
      last = new Error(`The map service is busy right now (${r.status}). Try again in a minute.`);
    } catch (e) { last = new Error('Could not reach the map service. Check your connection and try again.'); }
  }
  throw last;
}
async function searchArea(area) {
  const st = S.settings;
  const data = await overpass(overpassQuery(st.cats, area.lat, area.lon, st.radius));
  const places = toPlaces(data.elements, st.cats, area.lat, area.lon).slice(0, 400).map(p => ({ ...p, area: area.key }));
  const j = await api('add', { places, area: area.key });   // also tells Auto-find this area was just searched
  j.added.forEach(put);
  return { found: places.length, added: j.added.length };
}
async function find() {
  const st = S.settings, areas = areasOf();
  run = { kind: 'find', label: '' };
  let found = 0, added = 0, lastErr = null; const failed = [];
  try {
    for (const [i, a] of areas.entries()) {
      run.label = `Searching within ${st.radius} miles of ${a.name}${areas.length > 1 ? ` (${i + 1} of ${areas.length})` : ''}…`; redraw();
      try { const r = await searchArea(a); found += r.found; added += r.added; }
      catch (e) { if (e.status === 401) throw e; failed.push(a.name); lastErr = e; }
    }
    if (failed.length === areas.length) throw lastErr;
    const missed = failed.length ? ` Couldn't search ${joinNames(failed)} right now.` : '';
    if (!found) { toast('No businesses of those types found there. Try a bigger distance or more customer types in Setup.' + missed, 'err'); return; }
    toast(`Found ${found} business${found === 1 ? '' : 'es'} around ${areaNames()}. ${added ? added + ' new.' : 'All already in your list.'}${missed}`);
    if (added) setFilter('new', false);
  } finally { run = null; redraw(); }
}

// ------------------------------------------------------------------ Auto-find
// The map service sometimes turns the Worker away. The Worker marks that area and this screen searches it instead.
let fallbackTried = '';
async function autoFallback() {
  const a = S.auto, err = a && a.searchError;
  if (!S.loaded || !S.settings || !S.settings.auto || !err || run || !root || !root.isConnected) return;
  const area = areasOf().find(x => x.key === err.key);
  const tag = err.key + '@' + err.at;
  if (!area || fallbackTried === tag) return;
  fallbackTried = tag;
  run = { kind: 'find', label: `Auto-find: searching ${area.name} from this screen…` }; redraw();
  let r = null;
  try { r = await searchArea(area); } catch (e) { /* stays marked: the Worker tries again later */ }
  finally { run = null; }
  if (r) toast(`Auto-find searched ${area.name}: ${r.found} business${r.found === 1 ? '' : 'es'}${r.added ? `, ${r.added} new` : ''}.`);
  redraw(); load();
}
async function autorunNow() {
  if (run) return;
  run = { kind: 'find', label: 'Auto-find is working…' }; redraw();
  try {
    const j = await api('autorun', {});
    const handOff = j.auto && j.auto.searchError && areasOf().some(x => x.key === j.auto.searchError.key);   // this screen searches it next
    if (j.busy) toast('Auto-find is already working. Check back in a minute.');
    else if (j.auto && j.auto.last && !handOff) toast(j.auto.last.what, j.auto.last.bad ? 'err' : 'ok');
  } finally { run = null; redraw(); }
  await load();
}
const inTime = iso => {
  const m = (new Date(iso).getTime() - Date.now()) / 60000;
  if (!(m > 1)) return 'in a moment';
  if (m < 60) return `in ${Math.round(m)} min`;
  const d = new Date(iso), t = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? `at ${t}` : d.toDateString() === new Date(Date.now() + 864e5).toDateString() ? `tomorrow at ${t}` : `on ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
};
function autoStrip() {
  const st = S.settings, a = S.auto || {};
  if (!st.auto) return `<div class="out-auto"><span class="out-dot"></span><div class="out-auto-t"><b>Auto-find is off</b><small>Turn it on and it searches ${esc(areaNames())} and writes the emails by itself, so they're waiting here when you open this page.</small></div>
    <button class="btn sm" type="button" data-auto-on>${icon('zap')}Turn on</button></div>`;
  const reads = a.day === new Date().toISOString().slice(0, 10) ? a.reads || 0 : 0;
  const last = a.last ? `Last run ${ago(a.last.at)}: ${a.last.what}` : 'Starting shortly.';
  const err = a.searchError && areasOf().some(x => x.key === a.searchError.key) ? ` The map service turned the server away for ${a.searchError.name}, so this screen searches it while it's open.` : '';
  return `<div class="out-auto on"><span class="out-dot"></span><div class="out-auto-t"><b>Auto-find is on</b>
    <small>Looks in ${esc(areaNames())} and reads up to ${st.perDay} websites a day (${reads} today).${esc(err)}</small>
    <small class="${a.last && a.last.bad ? 'hot' : ''}">${esc(last)}${a.next ? ` Next run ${esc(inTime(a.next))}.` : ''}</small></div>
    <button class="btn sm ghost" type="button" data-autorun ${run ? 'disabled' : ''}>${icon('refresh')}Run now</button></div>`;
}

// ------------------------------------------------------------------ reading websites + drafting (Worker)
const toRead = () => S.prospects.filter(p => p.status === 'found' && !p.site && p.website).sort((a, b) => (a.dist ?? 99) - (b.dist ?? 99));
async function readNext() {
  const list = toRead().slice(0, PER_RUN);
  if (!list.length) return toast('Nothing new to read. Find more businesses first.');
  run = { kind: 'read', total: list.length, done: 0, label: '', stop: false, ready: 0, poor: 0, err: 0 }; redraw();
  let stopped = '';
  for (const p of list) {
    if (run.stop) break;
    run.label = p.name; redraw();
    try {
      const j = await api('read', { id: p.id });
      put(j.prospect); S.budget = j.budget;
      if (j.prospect.status === 'ready') run.ready++; else if (j.prospect.status === 'poor') run.poor++; else run.err++;
    } catch (e) {
      if (e.status === 429 || e.status === 401 || e.status === 503) { stopped = e.message; break; }
      run.err++;
    }
    run.done++; redraw();
  }
  const r = run; run = null;
  if (stopped) toast(stopped, 'err');
  if (r.done) toast(`Read ${r.done} site${r.done === 1 ? '' : 's'}: ${r.ready} ready to send, ${r.poor} not a fit${r.err ? `, ${r.err} couldn't be read` : ''}.`);
  setFilter('waiting', false);
  redraw();
}

// ------------------------------------------------------------------ buckets
const lastLog = (p, kinds) => [...(p.log || [])].reverse().find(l => kinds.includes(l.kind));
const daysSince = iso => iso ? (Date.now() - new Date(iso).getTime()) / 86400000 : 0;
function needsYou(p) {
  if (p.status === 'ready') return p.draft && p.draft.to ? 'Email ready. Review it and send.' : 'Message ready. No email on their site: use their contact form or call.';
  if (p.status === 'talking') { const l = lastLog(p, ['reply_in', 'reply_out']); if (l && l.kind === 'reply_in') return p.draft && p.draft.kind === 'reply' ? 'They replied. Your answer is ready.' : 'They replied. Answer them.'; }
  if (p.status === 'sent' && daysSince(p.lastSentAt || p.sentAt) >= FOLLOW_DAYS && (p.log || []).filter(l => l.kind === 'sent').length < 2)
    return p.draft && p.draft.kind === 'followup' ? 'Follow-up ready to send.' : `No reply in ${Math.floor(daysSince(p.lastSentAt || p.sentAt))} days. Send one follow-up.`;
  if (p.status === 'meeting' && p.meeting && p.meeting.date <= todayYmd()) return `Meeting ${p.meeting.date === todayYmd() ? 'today' : dateLabel(p.meeting.date)}. How did it go?`;
  return '';
}
function bucket(p) {
  if (needsYou(p)) return 'waiting';
  if (p.status === 'found') return 'new';
  if (p.status === 'sent') return 'sent';
  if (p.status === 'talking' || p.status === 'meeting') return 'talking';
  if (p.status === 'won') return 'won';
  return 'other';
}
function statusLine(p) {
  if (p.status === 'found') return p.site && p.site.error ? `Couldn't read their site: ${p.site.error}` : p.website ? 'Not read yet' : 'No website listed. Call them or skip.';
  if (p.status === 'poor') return p.competitor ? 'Installs film themselves (competitor)' : p.why || 'Not a strong fit';
  if (p.status === 'sent') return `Emailed ${ago(p.lastSentAt || p.sentAt)}`;
  if (p.status === 'talking') return `Last reply ${ago(p.lastReplyAt)}`;
  if (p.status === 'meeting') return p.meeting ? `Meeting ${dateLabel(p.meeting.date)}${p.meeting.time ? ' ' + timeLabel(p.meeting.time) : ''}` : 'Meeting booked';
  if (p.status === 'won') return 'Customer';
  if (p.status === 'closed') return 'Not interested';
  if (p.status === 'skipped') return 'Skipped';
  return '';
}
const SORT = {
  waiting: (a, b) => (b.status === 'talking') - (a.status === 'talking') || (b.fit ?? 0) - (a.fit ?? 0),
  new: (a, b) => (!!b.website - !!a.website) || (a.dist ?? 99) - (b.dist ?? 99),
  sent: (a, b) => String(b.lastSentAt).localeCompare(String(a.lastSentAt)),
  talking: (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)),
  won: (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)),
  other: (a, b) => (b.fit ?? -1) - (a.fit ?? -1)
};
function setFilter(f, paint = true) { filter = f; try { localStorage.setItem('emx_out_f', f); } catch (e) { /* private mode */ } if (paint) redraw(); }

// ------------------------------------------------------------------ view
const kpi = (label, value, sub, hot) => `<div class="kpi"><small>${label}</small><b class="${hot ? 'hot' : ''}">${value}</b><span>${sub}</span></div>`;
const fitTone = f => f == null ? 'none' : f >= 70 ? 'hi' : f >= 50 ? 'mid' : 'lo';
const fitBadge = (p, big) => `<span class="fit fit-${fitTone(p.fit)}${big ? ' big' : ''}" title="Fit score">${p.fit ?? '–'}</span>`;
const dotTone = p => ({ found: 'new', ready: 'ready', sent: 'sent', talking: 'talk', meeting: 'talk', won: 'won' }[p.status] || 'off');

function radar(P) {
  const st = S.settings, areas = areasOf(), R0 = st.radius;
  const lat0 = areas.reduce((t, a) => t + a.lat, 0) / areas.length, lon0 = areas.reduce((t, a) => t + a.lon, 0) / areas.length;
  const kx = 69.17 * Math.cos(lat0 * Math.PI / 180), ky = 69.0;
  const off = (lat, lon) => [(lon - lon0) * kx, (lat - lat0) * ky];
  const centers = areas.map(a => off(a.lat, a.lon));
  const R = Math.max(...centers.map(([x, y]) => Math.hypot(x, y) + R0));
  const px = (dx, dy) => [(100 + dx / R * 90).toFixed(1), (100 - dy / R * 90).toFixed(1)];
  const dots = P.filter(p => p.lat != null && p.lon != null).map(p => {
    const [dx, dy] = off(p.lat, p.lon);
    if (!centers.some(([x, y]) => Math.hypot(dx - x, dy - y) <= R0 * 1.04)) return '';
    const [cx, cy] = px(dx, dy);
    return `<circle cx="${cx}" cy="${cy}" r="2.7" class="rd-${dotTone(p)}"><title>${esc(p.name)}</title></circle>`;
  }).join('');
  const label = areaNames();
  const homes = areas.length > 1 ? centers.map(([x, y], i) => { const [cx, cy] = px(x, y); return `<circle cx="${cx}" cy="${cy}" r="${(R0 / R * 90).toFixed(1)}" class="rd-area"/><circle cx="${cx}" cy="${cy}" r="3.2" class="rd-home"><title>${esc(areas[i].name)}</title></circle>`; }).join('') : '';
  return `<svg viewBox="0 0 200 200" class="radar${run ? ' hunting' : ''}" role="img" aria-label="${P.length} businesses within ${R0} miles of ${esc(label)}">
    <defs><linearGradient id="rdg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#d92332" stop-opacity="0"/><stop offset="1" stop-color="#d92332" stop-opacity=".45"/></linearGradient></defs>
    <circle cx="100" cy="100" r="90" class="rd-ring"/><circle cx="100" cy="100" r="60" class="rd-ring"/><circle cx="100" cy="100" r="30" class="rd-ring"/>
    <path d="M100 10v180M10 100h180" class="rd-ring"/>
    <g class="rd-sweep"><path d="M100 100 L100 10 A90 90 0 0 1 163.6 36.4 Z" fill="url(#rdg)"/></g>
    ${homes}${dots}${areas.length > 1 ? '' : '<circle cx="100" cy="100" r="4.5" class="rd-home"/>'}</svg>
    <div class="rd-legend"><span><i class="rd-new"></i>Found</span><span><i class="rd-ready"></i>Ready</span><span><i class="rd-sent"></i>Sent</span><span><i class="rd-talk"></i>Talking</span><span><i class="rd-won"></i>Won</span></div>
    <p class="small muted">${R0} miles around ${esc(label)}</p>`;
}

function row(p) {
  const areas = areasOf(), from = areas.length > 1 && p.area ? (areas.find(a => a.key === p.area) || {}).name : '';
  const sub = [cat(p), p.city, p.dist != null ? p.dist + ' mi' + (from ? ' from ' + from : '') : ''].filter(Boolean).join(' · ');
  const need = needsYou(p);
  return `<div class="row-item"><button type="button" data-p="${esc(p.id)}">${fitBadge(p)}
    <span class="row-main"><b>${esc(p.name)}</b><small>${esc(sub)}</small><small class="out-line${need ? ' need' : ''}">${esc(need || statusLine(p))}</small></span>${icon('right')}</button></div>`;
}

function draw(el) {
  if (!S.loaded) {
    el.innerHTML = S.error ? `<div class="empty">${icon('inbox')}<h3>Couldn't open Find customers</h3><p>${esc(S.error)}</p><button class="btn primary" type="button" data-retry>Try again</button></div>`
      : `<div class="loading-screen"><span class="spinner"></span>Loading your prospects…</div>`;
    const b = el.querySelector('[data-retry]'); if (b) b.onclick = () => { S.error = ''; draw(el); load(); };
    return;
  }
  const P = S.prospects, today = todayYmd();
  const groups = Object.fromEntries(FILTERS.map(([k]) => [k, []]));
  for (const p of P) groups[bucket(p)].push(p);
  if (!FILTERS.some(([k]) => k === filter)) filter = 'waiting';
  const week = P.filter(p => daysSince(p.createdAt) <= 7).length;
  const sentLogs = P.flatMap(p => (p.log || []).filter(l => l.kind === 'sent'));
  const sent14 = sentLogs.filter(l => daysSince(l.at) <= 14).length, sentToday = sentLogs.filter(l => String(l.at).slice(0, 10) === new Date().toISOString().slice(0, 10)).length;
  const talking = P.filter(p => ['talking', 'meeting', 'won'].includes(p.status)).length, meetings = P.filter(p => p.status === 'meeting' && p.meeting && p.meeting.date >= today).length;
  const waiting = groups.waiting.length, unread = toRead().length;
  const left = S.budget ? Math.floor(S.budget.left / NEURONS_PER_DRAFT) : null;
  const list = groups[filter].slice().sort(SORT[filter]);
  el.innerHTML = `<div class="page out">
    ${!S.saved ? `<div class="callout"><b>Your customer-finding agent</b><p class="muted">Tell it what you sell and who your dream customers are. It finds those businesses around the shop, reads their websites, picks the ones that need you most and writes each one a personal email about something real it found. Nothing is sent until you press Send in your own email.</p><div><button class="btn primary sm" type="button" data-setup>${icon('settings')}Set it up</button></div></div>` : ''}
    <div class="out-top">
      <div class="kpis out-kpis">
        ${kpi('Businesses found', P.length, `+${week} this week`)}
        ${kpi('Emails sent', sent14, `last 14 days · ${sentToday} today`)}
        ${kpi('Conversations', talking, `${meetings} meeting${meetings === 1 ? '' : 's'} coming up`)}
        ${kpi('Waiting on you', waiting, waiting ? 'drafts & replies to review' : 'all caught up', waiting > 0)}
      </div>
      <section class="panel out-radar">${radar(P)}</section>
    </div>
    <div class="out-bar">
      <button class="btn primary" type="button" data-find ${run ? 'disabled' : ''}>${icon('search')}Find businesses</button>
      <button class="btn" type="button" data-read ${run || !unread ? 'disabled' : ''}>${icon('zap')}Read &amp; pick ${unread ? 'next ' + Math.min(PER_RUN, unread) : ''}</button>
      <button class="btn ghost" type="button" data-setup>${icon('settings')}Setup</button>
      <span class="out-meta">${left != null ? `Free AI drafts left today: about ${left}` : ''}</span>
    </div>
    ${S.saved || S.settings.auto ? autoStrip() : ''}
    ${run ? `<div class="out-run"><span class="spinner"></span><span>${run.kind === 'read' ? `Reading ${Math.min(run.done + 1, run.total)} of ${run.total}: <b>${esc(run.label)}</b>` : esc(run.label)}</span>
      ${run.kind === 'read' ? `<div class="out-prog"><i style="width:${Math.round(run.done / run.total * 100)}%"></i></div><button class="btn sm ghost" type="button" data-stop>Stop</button>` : ''}</div>` : ''}
    ${P.length ? `<div class="list-tools"><div class="seg" role="tablist">${FILTERS.map(([k, l]) => `<button type="button" data-f="${k}" class="${k === filter ? 'on' : ''}">${l} <em>${groups[k].length}</em></button>`).join('')}</div></div>
    ${filter === 'waiting' && waiting ? `<p class="small muted">Tip: send 10 to 20 a day from your own email so it reads like one person writing, not bulk mail.</p>` : ''}
    <div class="rows out-list">${list.map(row).join('') || `<p class="empty sm">${filter === 'waiting' ? (unread ? 'Nothing waiting. Press “Read & pick” to read the next websites.' : 'Nothing waiting on you.') : 'Nothing here yet.'}</p>`}</div>`
    : `<div class="empty">${icon('search')}<h3>Find businesses that could send you work</h3><p>Dealerships, body shops, detailers and more around ${esc(areaNames())}. ${S.settings.auto ? 'Auto-find is on, so they show up here by themselves, or press “Find businesses” to search now.' : 'Press “Find businesses” to start.'}</p></div>`}
    <p class="small muted out-credit">Business listings and place search © OpenStreetMap contributors. Websites are read by Auto-find when it's on, or when you press “Read &amp; pick”. Emails are only sent by you, from your own email.</p>
  </div>`;
  el.querySelectorAll('[data-setup]').forEach(b => b.onclick = openSetup);
  const f = el.querySelector('[data-find]'); if (f) f.onclick = () => busy(null, find);
  const r = el.querySelector('[data-read]'); if (r) r.onclick = () => busy(null, readNext);
  const st = el.querySelector('[data-stop]'); if (st) st.onclick = () => { if (run) { run.stop = true; st.disabled = true; st.textContent = 'Stopping…'; } };
  const ar = el.querySelector('[data-autorun]'); if (ar) ar.onclick = () => busy(null, autorunNow);
  const ao = el.querySelector('[data-auto-on]'); if (ao) ao.onclick = () => busy(ao, async () => {
    const j = await api('settings', { settings: { auto: true } });
    S.settings = j.settings; S.saved = true; redraw();
    toast('Auto-find is on. Starting the first search…');
    await autorunNow();
  });
  el.querySelectorAll('[data-f]').forEach(b => b.onclick = () => setFilter(b.dataset.f));
  el.querySelectorAll('[data-p]').forEach(b => b.onclick = () => openProspect(b.dataset.p));
}

export default {
  render(el) {
    root = el;
    if (!S.loaded) { draw(el); load(); }
    else { draw(el); if (Date.now() - S.at > 60000 && !run) load(); }
    return () => { if (root === el) root = null; };
  }
};

// ------------------------------------------------------------------ setup
// a town or ZIP code -> places to pick from (OpenStreetMap Nominatim, from this browser, only when the owner adds one)
export async function geocode(q) {
  const zip = /^\d{5}$/.test(q);
  const params = zip ? { postalcode: q, country: 'United States' } : { q, countrycodes: 'us' };
  let r;
  try { r = await fetch(GEOCODE + new URLSearchParams({ ...params, format: 'jsonv2', addressdetails: '1', limit: '6' }), { headers: { Accept: 'application/json' } }); }
  catch (e) { throw new Error('Could not look that place up. Check your connection.'); }
  if (!r.ok) throw new Error('The place search is busy right now. Try again in a minute.');
  const seen = new Set(), out = [];
  for (const x of await r.json()) {
    const ad = x.address || {}, lat = Number(x.lat), lon = Number(x.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const town = ad.city || ad.town || ad.village || ad.hamlet || ad.suburb || ad.municipality || ad.county || x.name || '';
    const state = ad.state && ad.state !== 'Texas' ? ad.state : '';
    const name = (zip ? `${q}${town ? ' (' + town + ')' : ''}` : [town || q, state].filter(Boolean).join(', ')).slice(0, 60);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push({ key: areaKey(lat, lon), name, lat: Math.round(lat * 1e4) / 1e4, lon: Math.round(lon * 1e4) / 1e4, label: String(x.display_name || name).replace(/, United States$/, '') });
  }
  return out;
}

function openSetup() {
  const st = S.settings;
  let areas = areasOf().map(a => ({ ...a }));
  const opt = (v, cur, label) => `<option value="${v}"${String(v) === String(cur) ? ' selected' : ''}>${label}</option>`;
  const s = sheet({ title: 'Setup', sub: 'What you sell and who your dream customers are', body: `<form id="osf" class="stack">
    <label class="field"><span>What you sell</span><textarea name="sell" rows="4" maxlength="1500">${esc(st.sell)}</textarea><small class="hint">The AI only says what's written here about EM Tinting. Keep it true.</small></label>
    <label class="field"><span>What you're offering these businesses</span><textarea name="offer" rows="3" maxlength="800">${esc(st.offer)}</textarea><small class="hint">Only promise what you'll really do, e.g. “dealer pricing on ceramic tint” if you offer it.</small></label>
    <div class="field"><span>Dream customers</span><div class="chips">${Object.entries(S.cats).map(([k, c]) => `<label class="chip-check"><input type="checkbox" name="cats" value="${k}"${st.cats.includes(k) ? ' checked' : ''}><span>${esc(c.label)}</span></label>`).join('')}</div></div>
    <div class="field"><span>Where to look</span>
      <div class="area-list" data-areas></div>
      <div class="area-add"><input name="areaq" maxlength="80" placeholder="Add a town or ZIP code" autocomplete="off" enterkeyhint="search" aria-label="Add a town or ZIP code"><button class="btn sm" type="button" data-area-add>${icon('plus')}Add</button></div>
      <div class="area-hits" data-area-hits></div>
      <div class="area-quick" data-area-quick></div></div>
    <label class="field"><span>Within</span><select name="radius">${[5, 10, 15, 25, 40].map(n => opt(n, st.radius, n + ' miles of each place')).join('')}</select></label>
    <label class="field"><span>Write emails when the fit score is at least</span><select name="minFit">${[30, 40, 50, 60, 70, 80].map(n => opt(n, st.minFit, n + ' out of 100')).join('')}</select></label>
    <h3 class="sec-title">Auto-find</h3>
    <label class="out-switch"><input type="checkbox" name="auto"${st.auto ? ' checked' : ''}><i aria-hidden="true"></i><span><b>Search and write emails by itself</b><small>About every 15 minutes it reads the next website and writes the email, and it looks for new businesses in each place every 2 weeks. Nothing is sent: the emails wait here for you to review.</small></span></label>
    <label class="field"><span>Websites to read a day</span><select name="perDay">${[5, 10, 15, 20, 30, 40].map(n => opt(n, st.perDay || 15, n + ' a day')).join('')}</select><small class="hint">Each one uses one of your free AI drafts (about 70 a day). Auto-find always leaves about 20 for you.</small></label>
    <h3 class="sec-title">Your emails</h3>
    <div class="grid-2"><label class="field"><span>Your name (signature)</span><input name="sigName" maxlength="80" value="${esc(st.sigName)}" autocomplete="name"></label>
      <label class="field"><span>Phone (signature)</span><input name="sigPhone" maxlength="40" value="${esc(st.sigPhone)}" inputmode="tel"></label></div>
    <label class="field"><span>Mailing address (needed to send)</span><input name="address" maxlength="200" value="${esc(st.address)}" placeholder="Street or P.O. box, city, state ZIP"><small class="hint">U.S. law (CAN-SPAM) requires a postal address in sales emails. A P.O. box works.</small></label>
    <label class="field"><span>Send emails with</span><select name="sendWith">${opt('app', st.sendWith, 'My phone or computer’s mail app')}${opt('gmail', st.sendWith, 'Gmail (website)')}${opt('yahoo', st.sendWith, 'Yahoo Mail (website)')}</select></label>
  </form>`, foot: `<button class="btn ghost" type="button" data-x>Cancel</button><button class="btn primary" type="button" data-save>Save</button>` });
  const box = s.$('[data-areas]'), hits = s.$('[data-area-hits]'), quick = s.$('[data-area-quick]'), q = s.$('[name=areaq]'), addBtn = s.$('[data-area-add]');
  const paintAreas = () => {
    box.innerHTML = areas.map((a, i) => `<span class="area-chip">${icon('pin')}<b>${esc(a.name)}</b><button type="button" data-rm="${i}" aria-label="Remove ${esc(a.name)}">${icon('x')}</button></span>`).join('');
    const free = Object.keys(CENTERS).filter(k => !areas.some(a => a.key === k));
    quick.innerHTML = areas.length < MAX_AREAS && free.length ? free.map(k => `<button type="button" class="area-pre" data-pre="${k}">+ ${esc(CENTERS[k][0])}</button>`).join('') : '';
    box.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { if (areas.length < 2) return toast('Keep at least one place to look.', 'err'); areas.splice(Number(b.dataset.rm), 1); paintAreas(); });
    quick.querySelectorAll('[data-pre]').forEach(b => b.onclick = () => addArea(presetArea(b.dataset.pre)));
  };
  const addArea = a => {
    if (!a) return;
    if (areas.some(x => x.key === a.key || x.name.toLowerCase() === a.name.toLowerCase())) { toast(`${a.name} is already in the list.`); return; }
    if (areas.length >= MAX_AREAS) { toast(`Up to ${MAX_AREAS} places. Remove one first.`, 'err'); return; }
    areas.push({ key: a.key, name: a.name, lat: a.lat, lon: a.lon }); hits.innerHTML = ''; q.value = ''; paintAreas();
  };
  const lookUp = () => busy(addBtn, async () => {
    const text = q.value.trim().replace(/\s+/g, ' ');
    if (text.length < 2) throw new Error('Type a town name or a 5-digit ZIP code.');
    const pre = Object.keys(CENTERS).find(k => CENTERS[k][0].toLowerCase() === text.toLowerCase().replace(/,?\s*(tx|texas)$/, ''));
    if (pre) return addArea(presetArea(pre));
    const found = await geocode(text);
    if (!found.length) { hits.innerHTML = `<p class="hint">Couldn't find “${esc(text)}”. Try the town and state, like “Cypress, TX”, or a ZIP code.</p>`; return; }
    if (found.length === 1) return addArea(found[0]);
    hits.innerHTML = `<p class="hint">Which one?</p>` + found.map((a, i) => `<button type="button" class="area-hit" data-hit="${i}"><b>${esc(a.name)}</b><small>${esc(a.label)}</small></button>`).join('');
    hits.querySelectorAll('[data-hit]').forEach(b => b.onclick = () => addArea(found[Number(b.dataset.hit)]));
  });
  addBtn.onclick = lookUp;
  q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); lookUp(); } });
  paintAreas();

  s.$('[data-x]').onclick = () => s.close();
  s.$('[data-save]').onclick = e => busy(e.currentTarget, async () => {
    const f = s.$('#osf'), v = n => f.elements[n].value.trim();
    const cats = [...f.querySelectorAll('[name=cats]:checked')].map(i => i.value);
    if (!cats.length) throw new Error('Pick at least one kind of dream customer.');
    if (q.value.trim() && !areas.some(a => a.name.toLowerCase() === q.value.trim().toLowerCase())) throw new Error(`Press “Add” to add ${q.value.trim()}, or clear that box.`);
    const wasAuto = !!st.auto, auto = f.elements.auto.checked;
    const j = await api('settings', { settings: { sell: v('sell'), offer: v('offer'), cats, areas, center: areas[0].key in CENTERS ? areas[0].key : st.center, radius: Number(v('radius')), minFit: Number(v('minFit')),
      sigName: v('sigName'), sigPhone: v('sigPhone'), address: v('address'), sendWith: v('sendWith'), auto, perDay: Number(v('perDay')) } });
    S.settings = j.settings; S.saved = true; s.close(); redraw();
    if (auto && !wasAuto) setTimeout(() => autorunNow().catch(err => toast(err.message, 'err')), 400);
  }, 'Setup saved');
}

// ------------------------------------------------------------------ one business
function signature(sales) {
  const st = S.settings;
  const lines = [st.sigName, 'EM Tinting', [phoneFmt(st.sigPhone), 'emtinting.com'].filter(Boolean).join(' · ')];
  if (sales) { if (st.address) lines.push(st.address); lines.push('Not interested? Just reply “no thanks” and I won’t email you again.'); }
  return lines.filter(Boolean).join('\n');
}
export function composeUrl(to, subject, body, how) {
  const e = encodeURIComponent;
  if (how === 'gmail') return `https://mail.google.com/mail/?view=cm&fs=1&to=${e(to)}&su=${e(subject)}&body=${e(body)}`;
  if (how === 'yahoo') return `https://compose.mail.yahoo.com/?to=${e(to)}&subject=${e(subject)}&body=${e(body)}`;
  return `mailto:${to}?subject=${e(subject)}&body=${e(body)}`;
}
function openUrl(url) {
  if (url.startsWith('mailto:')) { const a = document.createElement('a'); a.href = url; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); }
  else window.open(url, '_blank', 'noopener');
}
function icsFor(p) {
  const m = p.meeting, d = m.date.replace(/-/g, ''), t = (m.time || '09:00').replace(':', '') + '00';
  const escI = v => String(v || '').replace(/[\\;,]/g, x => '\\' + x).replace(/\n/g, '\\n');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//EM Tinting//CRM//EN', 'BEGIN:VEVENT', `UID:${p.id.replace(/\W/g, '')}-${d}@emtinting.com`, `DTSTAMP:${stamp}`,
    `DTSTART;TZID=America/Chicago:${d}T${t}`, 'DURATION:PT30M', `SUMMARY:${escI('Meeting: ' + p.name)}`, `LOCATION:${escI([p.addr, p.city].filter(Boolean).join(', '))}`,
    `DESCRIPTION:${escI([m.note, p.phone ? 'Phone: ' + phoneFmt(p.phone) : '', p.website].filter(Boolean).join('\n'))}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
const KIND = { first: 'First email', followup: 'Follow-up', reply: 'Your answer' };
const LOGL = { sent: 'You emailed', reply_in: 'They replied', reply_out: 'You answered', note: 'Note', call: 'Call', meeting: 'Meeting', status: 'Update' };

export function openProspect(id) {
  const p0 = get(id); if (!p0) return;
  let panel = '';   // 'reply' | 'meeting' | 'rewrite' | ''
  const s = sheet({ title: p0.name, wide: true, sub: `<span class="muted">${esc([cat(p0), p0.city, p0.dist != null ? p0.dist + ' mi away' : ''].filter(Boolean).join(' · '))}</span>`, body: '' });
  const save = async (body) => { const j = await api('update', { id, ...body }); put(j.prospect); redraw(); return j.prospect; };
  const write = async (kind, note) => { const j = await api('write', { id, kind, note }); put(j.prospect); S.budget = j.budget; redraw(); return j.prospect; };

  const paint = () => {
    const p = get(id); if (!p) { s.close(); return; }
    const site = p.site && !p.site.error ? p.site : null, m = site ? site.mentions || {} : null;
    const d = p.draft, sales = d && (d.kind === 'first' || d.kind === 'followup') && !d.stop;
    const has = l => m && Object.entries(m).filter(([, v]) => v === l).map(([k]) => ({ tint: 'window tint', ppf: 'PPF', coating: 'ceramic coating', detailing: 'detailing', wrap: 'wraps' }[k]));
    const status = p.status;
    s.body.innerHTML = `
      <dl class="kv">
        ${p.addr || p.city ? `<div><dt>Address</dt><dd>${esc([p.addr, p.city].filter(Boolean).join(', '))}</dd></div>` : ''}
        <div><dt>Website</dt><dd>${p.website ? `<a href="${esc(p.website)}" target="_blank" rel="noopener" class="out-a">${esc(p.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))} ${icon('external')}</a>` : '<span class="muted">None listed</span>'}</dd></div>
        <div><dt>Phone</dt><dd>${p.phone ? `<a href="${telHref(p.phone)}" class="out-a">${esc(phoneFmt(p.phone))}</a>` : '<span class="muted">None listed</span>'}</dd></div>
        <div><dt>Email</dt><dd><input class="out-email" type="email" value="${esc(p.email || '')}" placeholder="Add an email" aria-label="Email address">
          ${!p.email && site && site.contact ? `<small class="hint">No email on their site. <a href="${esc(site.contact)}" target="_blank" rel="noopener" class="out-a">Open their contact page</a></small>` : ''}</dd></div>
      </dl>
      ${p.fit != null ? `<div class="out-fit">${fitBadge(p, true)}<div><b>${p.fit >= 70 ? 'Strong fit' : p.fit >= 50 ? 'Possible fit' : 'Weak fit'}</b><p class="muted">${esc(p.why || '')}</p></div></div>` : ''}
      ${p.competitor ? `<div class="warn">Their site says they install window tint and PPF themselves, so they're more likely a competitor than a customer.</div>` : ''}
      ${p.site && p.site.error ? `<div class="warn">Couldn't read their site: ${esc(p.site.error)}.</div>` : ''}
      ${site ? `<h3 class="sec-title">What it found on their site</h3><ul class="out-facts">
        ${p.detail ? `<li>${p.grounded === false ? '<b class="hot">Check this:</b> ' : ''}${esc(p.detail)}${p.grounded === false ? ' <span class="muted">(couldn’t match it to their site text, so check it before sending)</span>' : ''}</li>` : ''}
        ${site.title ? `<li>Site title: “${esc(site.title)}”</li>` : ''}
        ${has(true).length ? `<li>Mentions ${esc(has(true).join(', '))}</li>` : ''}${has(false).length ? `<li>Doesn't mention ${esc(has(false).join(', '))}</li>` : ''}
        ${site.newestYear ? `<li>Newest year on the site: ${site.newestYear}${site.copyright && site.copyright !== site.newestYear ? ` (copyright ${site.copyright})` : ''}</li>` : ''}
        <li>Pages read: ${site.pages.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener" class="out-a">${esc(u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') || u)}</a>`).join(', ')}</li></ul>` : ''}
      ${d ? `<h3 class="sec-title">${KIND[d.kind] || 'Email'}${d.stop ? ' <small>(they asked not to be emailed)</small>' : ''}</h3>
        ${d.stop ? `<div class="warn">They asked not to be contacted. Send this short note if you like, and they'll be marked Not interested.</div>` : ''}
        <div class="out-draft">
          <label class="field"><span>To</span><input name="to" type="email" value="${esc(d.to || p.email || '')}" placeholder="No email found. Use their contact form or call."></label>
          <label class="field"><span>Subject</span><input name="subject" value="${esc(d.subject || '')}" maxlength="200"></label>
          <label class="field"><span>Message</span><textarea name="body" rows="9" maxlength="4000">${esc(d.body || '')}</textarea></label>
          <pre class="out-sig" aria-label="Added below your message">${esc(signature(sales))}</pre>
          ${sales && !S.settings.address ? `<p class="hint hot">Add your mailing address in Setup before sending. U.S. law requires it in sales emails.</p>` : ''}
          <div class="out-btns">
            <button class="btn primary" type="button" data-a="send">${icon('send')}Send from my email</button>
            <button class="btn" type="button" data-a="copy">${icon('link')}Copy</button>
            <button class="btn ghost" type="button" data-a="rewrite-open">${icon('refresh')}Rewrite</button>
          </div>
          ${panel === 'rewrite' ? `<div class="out-inline"><label class="field"><span>Anything to change? (optional)</span><input name="note" maxlength="300" placeholder="e.g. shorter, mention ceramic tint, write it in Spanish"></label><button class="btn sm" type="button" data-a="rewrite">${icon('zap')}Rewrite it</button></div>` : ''}
        </div>` : ''}
      ${p.callNotes ? `<h3 class="sec-title">Call talking points</h3><p class="note-box pre">${esc(p.callNotes)}</p>` : ''}
      ${(p.log || []).length ? `<h3 class="sec-title">History</h3><div class="out-log">${p.log.slice().reverse().map(l => `<div class="out-ev out-${l.kind}"><b>${LOGL[l.kind] || l.kind}</b> <time>${new Date(l.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</time><p class="pre">${esc(l.text)}</p></div>`).join('')}</div>` : ''}
      ${status === 'meeting' && p.meeting ? `<div class="note-box"><b>Meeting ${esc(dateLabel(p.meeting.date))}${p.meeting.time ? ' at ' + esc(timeLabel(p.meeting.time)) : ''}</b>${p.meeting.note ? `<p>${esc(p.meeting.note)}</p>` : ''}</div>` : ''}
      ${panel === 'reply' ? `<div class="out-inline"><label class="field"><span>Paste their reply</span><textarea name="reply" rows="5" maxlength="4000" placeholder="Paste the email they sent you"></textarea></label><button class="btn primary sm" type="button" data-a="reply-save">${icon('zap')}Save and write my answer</button></div>` : ''}
      ${panel === 'meeting' ? `<div class="out-inline"><div class="grid-2"><label class="field"><span>Date</span><input name="mdate" type="date" value="${esc(p.meeting ? p.meeting.date : todayYmd())}"></label><label class="field"><span>Time</span><input name="mtime" type="time" value="${esc(p.meeting ? p.meeting.time : '10:00')}"></label></div>
        <label class="field"><span>Note</span><input name="mnote" maxlength="300" value="${esc(p.meeting ? p.meeting.note : '')}" placeholder="Who you're meeting, where"></label><button class="btn primary sm" type="button" data-a="meeting-save">${icon('calendar')}Save meeting</button></div>` : ''}
      <h3 class="sec-title">Next step</h3>
      <div class="action-grid">${actions(p).map(([a, label, ic, primary]) => `<button class="act${primary ? ' primary' : ''}" type="button" data-a="${a}">${icon(ic)}${label}</button>`).join('')}</div>
      <label class="field mt"><span>Notes</span><textarea name="notes" rows="2" maxlength="1500" placeholder="Contact person, what they said on the phone…">${esc(p.notes || '')}</textarea></label>
      <p class="mt"><button class="btn link" type="button" data-a="delete">${icon('trash')}Remove from list</button></p>`;
    bind(p);
  };

  function actions(p) {
    const A = [];
    const st = p.status;
    if (st === 'found') { if (p.website && !p.site) A.push(['read', 'Read their site & write email', 'zap', true]); A.push(['write-first', p.site && !p.site.error ? 'Write the email' : 'Write an email anyway', 'edit', !p.website || !!p.site]); }
    if (['poor', 'skipped', 'closed'].includes(st) && !p.draft) A.push(['write-first', 'Write an email anyway', 'edit']);
    if (['sent', 'talking', 'meeting'].includes(st)) A.push(['reply-open', 'They replied', 'inbox', st !== 'meeting']);
    if (st === 'sent') A.push(['write-followup', 'Write a follow-up', 'refresh']);
    if (['sent', 'talking', 'meeting'].includes(st)) A.push(['meeting-open', st === 'meeting' ? 'Change meeting' : 'Meeting booked', 'calendar']);
    if (st === 'meeting' && p.meeting) A.push(['ics', 'Add to my calendar', 'calendar']);
    if (['talking', 'meeting', 'sent'].includes(st)) A.push(['won', 'Won: add as customer', 'check']);
    if (st === 'won' && p.customerId) A.push(['open-customer', 'Open customer', 'users']);
    if (!['won', 'closed', 'skipped', 'poor'].includes(st) && p.phone) A.push(['call-notes', 'Call talking points', 'phone']);
    if (['sent', 'talking', 'meeting'].includes(st)) A.push(['closed', 'Not interested', 'x']);
    if (['found', 'ready'].includes(st)) A.push(['skip', 'Skip', 'x']);
    if (['poor', 'skipped', 'closed'].includes(st)) A.push(['restore', 'Move back to my list', 'refresh']);
    return A;
  }

  const form = () => { const f = n => { const x = s.body.querySelector(`[name=${n}]`); return x ? x.value.trim() : ''; }; return { to: f('to').toLowerCase(), subject: f('subject'), body: f('body') }; };
  const saveDraft = async () => { const p = get(id); if (!p || !p.draft) return; const v = form(); await save({ set: { draft: { ...p.draft, ...v }, ...(v.to && v.to !== p.email ? { email: v.to } : {}) } }); };

  function bind(p) {
    s.body.querySelectorAll('.out-draft input, .out-draft textarea').forEach(i => i.addEventListener('change', () => saveDraft().catch(e => toast(e.message, 'err'))));
    const em = s.body.querySelector('.out-email');
    em.addEventListener('change', () => busy(null, async () => { const v = em.value.trim().toLowerCase(); if (v && !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v)) throw new Error('That email address doesn’t look right.'); const set = { email: v }; if (p.draft && !p.draft.to) set.draft = { ...p.draft, to: v }; await save({ set }); paint(); }, 'Email saved'));
    const notes = s.body.querySelector('[name=notes]');
    notes.addEventListener('change', () => busy(null, () => save({ set: { notes: notes.value } }), 'Notes saved'));
    s.body.querySelectorAll('[data-a]').forEach(b => b.onclick = () => act(b.dataset.a, b));
  }

  async function act(a, btn) {
    const p = get(id); if (!p) return;
    if (a === 'send') return send(p, btn);
    if (a === 'copy') {
      const v = form(), sales = p.draft && (p.draft.kind === 'first' || p.draft.kind === 'followup') && !p.draft.stop;
      const text = `${v.subject}\n\n${v.body}\n\n${signature(sales)}`;
      try { await navigator.clipboard.writeText(text); toast('Copied. Paste it into their contact form or your email.'); } catch (e) { toast('Copy didn’t work on this device. Select the text and copy it.', 'err'); }
      return;
    }
    if (a === 'rewrite-open') { panel = panel === 'rewrite' ? '' : 'rewrite'; paint(); const n = s.body.querySelector('[name=note]'); if (n) n.focus(); return; }
    if (a === 'reply-open') { panel = panel === 'reply' ? '' : 'reply'; paint(); const n = s.body.querySelector('[name=reply]'); if (n) n.focus(); return; }
    if (a === 'meeting-open') { panel = panel === 'meeting' ? '' : 'meeting'; paint(); return; }
    return busy(btn, async () => {
      if (a === 'read') { const j = await api('read', { id }); put(j.prospect); S.budget = j.budget; redraw(); if (j.prospect.site && j.prospect.site.error) toast(`Couldn't read their site: ${j.prospect.site.error}`, 'err'); else toast(j.prospect.status === 'ready' ? 'Email written. Review it below.' : 'Read. Not a strong fit.'); }
      else if (a === 'write-first') { await write('first'); toast('Email written'); }
      else if (a === 'write-followup') { await write('followup'); toast('Follow-up written'); }
      else if (a === 'rewrite') { const n = s.body.querySelector('[name=note]'); await saveDraft(); await write((p.draft && p.draft.kind) || 'first', n ? n.value.trim() : ''); panel = ''; toast('Rewritten'); }
      else if (a === 'call-notes') { await write('call'); toast('Talking points ready'); }
      else if (a === 'reply-save') {
        const t = s.body.querySelector('[name=reply]').value.trim(); if (!t) throw new Error('Paste their reply first.');
        await save({ set: { status: p.status === 'meeting' ? 'meeting' : 'talking' }, log: { kind: 'reply_in', text: t } });
        panel = ''; paint();
        await write('reply'); toast('Their reply is saved and your answer is ready.');
      }
      else if (a === 'meeting-save') {
        const date = s.body.querySelector('[name=mdate]').value, time = s.body.querySelector('[name=mtime]').value, note = s.body.querySelector('[name=mnote]').value.trim();
        if (!date) throw new Error('Pick the meeting date.');
        await save({ set: { status: 'meeting', meeting: { date, time, note } }, log: { kind: 'meeting', text: `Meeting ${dateLabel(date)}${time ? ' at ' + timeLabel(time) : ''}${note ? ' · ' + note : ''}` } });
        panel = ''; toast('Meeting saved');
      }
      else if (a === 'ics') { download(`meeting-${p.name.replace(/[^\w]+/g, '-').toLowerCase()}.ics`, icsFor(p), 'text/calendar'); }
      else if (a === 'won') {
        if (!await confirmBox(`Add ${p.name} to your customers?`, { ok: 'Add customer' })) return;
        const c = await insert('customers', { first_name: p.contactName || p.name, last_name: '', phone: p.phone || '', email: p.email || null, company: p.name, lead_source: 'Outreach' });
        await save({ set: { status: 'won', customerId: c.id }, log: { kind: 'status', text: 'Became a customer' } });
        toast('Added to customers');
      }
      else if (a === 'open-customer') { s.close(); import('./customers.js').then(m => m.openCustomer(p.customerId)); return; }
      else if (a === 'closed') { await save({ set: { status: 'closed', draft: null }, log: { kind: 'status', text: 'Not interested' } }); }
      else if (a === 'skip') { await save({ set: { status: 'skipped' } }); toast('Skipped'); }
      else if (a === 'restore') { await save({ set: { status: p.log && p.log.some(l => l.kind === 'sent') ? 'sent' : p.draft ? 'ready' : 'found' } }); }
      else if (a === 'delete') {
        if (!await confirmBox(`Remove ${p.name} from your list? A new search can find it again.`, { ok: 'Remove', danger: true })) return;
        await api('delete', { id }); S.prospects = S.prospects.filter(x => x.id !== id); redraw(); s.close(); toast('Removed'); return;
      }
      paint();
    });
  }

  function send(p, btn) {
    const d = p.draft; if (!d) return;
    const v = form(), sales = (d.kind === 'first' || d.kind === 'followup') && !d.stop;
    if (!v.to) { toast('Add their email address first, or use Copy for their contact form.', 'err'); s.body.querySelector('[name=to]').focus(); return; }
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v.to)) { toast('That email address doesn’t look right.', 'err'); return; }
    if (!v.subject || !v.body) { toast('Add a subject and a message.', 'err'); return; }
    if (sales && !S.settings.address) { toast('Add your mailing address in Setup first. U.S. law (CAN-SPAM) requires it in sales emails; a P.O. box works.', 'err'); openSetup(); return; }
    // open the email first (pop-up blockers only allow it straight from the tap), then record it
    openUrl(composeUrl(v.to, v.subject, `${v.body}\n\n${signature(sales)}`, S.settings.sendWith));
    busy(btn, async () => {
      const status = d.stop ? 'closed' : d.kind === 'reply' ? (p.status === 'meeting' ? 'meeting' : 'talking') : 'sent';
      await save({ set: { status, draft: null, ...(v.to !== p.email ? { email: v.to } : {}) }, log: { kind: d.kind === 'reply' ? 'reply_out' : 'sent', text: `Subject: ${v.subject}\n\n${v.body}` } });
      paint();
      toast(d.stop ? 'Marked as not interested' : 'Marked as sent. Press Undo if you didn’t send it.');
      const host = document.getElementById('toasts'), last = host && host.lastElementChild;
      if (last) {
        const u = document.createElement('button'); u.className = 'toast-act'; u.type = 'button'; u.textContent = 'Undo';
        u.onclick = async () => { u.disabled = true; try { await save({ set: { undo: true } }); paint(); toast('Back to draft'); } catch (e) { toast(e.message, 'err'); } };
        last.appendChild(u);
      }
    });
  }

  paint();
  return s;
}
