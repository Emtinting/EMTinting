/**
 * EM Tinting "Find customers" (outreach) endpoints for the CRM. Same Worker as the website assistant.
 *
 * Owner only: every request needs the CRM sign-in token (Supabase access token of emtinting@yahoo.com).
 * Nothing is ever emailed from here. The CRM shows each draft and the owner sends it from their own mail app.
 *
 * GET  /outreach/state                         -> { settings, prospects, cats, budget, auto }
 * POST /outreach/settings { settings }         -> { settings }   (fields left out keep their saved value)
 * POST /outreach/add      { places, area? }    -> { added: [prospect], skipped }   area = the search area key it came from
 * POST /outreach/autorun  {}                   -> { auto }   runs one Auto-find step now (Auto-find must be on)
 * POST /outreach/read     { id }               -> { prospect, budget }   reads their website, scores fit, drafts the first email
 * POST /outreach/write    { id, kind, note? }  -> { prospect, budget }   kind: first | followup | reply | call
 * POST /outreach/update   { id, set?, log? }   -> { prospect }
 * POST /outreach/delete   { id }               -> { ok }
 *
 * Storage: Durable Object OutreachBook (one instance, "owner"). AI: Workers AI, counted against its own daily cap
 * (OUTREACH_NEURON_CAP, default 2500) so it never eats into the website chat's budget or the free allowance.
 *
 * Auto-find (settings.auto): the Durable Object wakes itself with an alarm about every 15 minutes. Each wake does one
 * step: search an area that is due on OpenStreetMap (each area every 14 days), or read the next website and write its
 * first email, up to settings.perDay a day and never below AUTO_RESERVE of the day's AI allowance. If the map service
 * refuses the Worker, the area is marked (auto.searchError) and the CRM runs that search from the owner's browser.
 * Still nothing is emailed: the drafts wait in the CRM for the owner to review and send.
 */
import { DurableObject } from 'cloudflare:workers';

const SB_URL = 'https://neuginokjfvnkmlzhwoa.supabase.co';
const SB_KEY = 'sb_publishable_T-XFCPWnkn_meQPK0AKA6A_hRvfRXGk';   // public key (same one the website uses)
const OWNER = 'emtinting@yahoo.com';
const MODEL = '@cf/google/gemma-4-26b-a4b-it';
const NEURONS_IN = 9091 / 1e6, NEURONS_OUT = 27273 / 1e6;
const DEFAULT_CAP = 2500;
const MAX_OUT = 650;
const UA = 'Mozilla/5.0 (compatible; EMTintingOutreach/1.0; +https://emtinting.com)';
const MAX_HTML = 450 * 1024;

export const CATS = {
  dealer: { label: 'Car dealerships', angle: 'Dealerships sell vehicles that buyers often want tinted or protected, and they prep inventory. If they do not install film in-house, EM Tinting could be the shop they send those vehicles to.' },
  body: { label: 'Body & collision shops', angle: 'Body and glass shops replace windows and repaint panels, so customers often need tint redone or PPF reinstalled after a repair. They usually do not install film themselves and need a shop to send that work to.' },
  detail: { label: 'Detailers & car washes', angle: 'Detailers and car washes see car owners every day who ask about tint and PPF. If they do not install film themselves, they could refer that work to EM Tinting.' },
  repair: { label: 'Mechanics & tire shops', angle: 'Mechanics and tire shops have repeat customers who trust their recommendations; they could refer tint and paint protection work.' },
  fleet: { label: 'Rental, limo & fleet', angle: 'Companies that run vehicles (rentals, limos, service fleets) need tint for heat, privacy and a consistent look across many vehicles.' },
  moto: { label: 'Motorcycle & powersports', angle: 'Powersports dealers sell bikes and side-by-sides whose paint and windshields benefit from protection film.' }
};

export const DEFAULTS = {
  sell: 'EM Tinting is an automotive film shop in Richmond, Texas. We install HITEK window tint (carbon and ceramic films), clear and colored paint protection film (PPF), ceramic coating and paint correction. All work is done by appointment at our shop. Call or text 346-804-9135, emtinting.com.',
  offer: 'Be the shop they send vehicles to for window tint, PPF and ceramic coating, for their inventory or their customers, and talk through how working together would work.',
  cats: ['dealer', 'body', 'detail'], center: 'richmond', radius: 15, minFit: 50,
  sigName: '', sigPhone: '346-804-9135', sigEmail: OWNER, address: '', sendWith: 'app', auto: false, perDay: 15
};
// preset search areas (same as the CRM); any other town or ZIP is stored as g:<lat>,<lon> with its name
export const PRESETS = {
  richmond: ['Richmond', 29.5822, -95.7608], sugarland: ['Sugar Land', 29.6197, -95.6349], katy: ['Katy', 29.7858, -95.8245],
  houston: ['Houston', 29.7604, -95.3698], rosenberg: ['Rosenberg', 29.5572, -95.8086], fulshear: ['Fulshear', 29.6930, -95.8994]
};
const MAX_AREAS = 8;
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const AUTO_EVERY = 15 * MIN;          // time between Auto-find steps while there is work
const AUTO_IDLE = 6 * HOUR;           // longest sleep when there is nothing to do
const SEARCH_AGAIN = 14 * DAY;        // each area is searched again after this
const SEARCH_RETRY = HOUR;            // wait after a failed search of an area
const SEARCHES_PER_DAY = 6;
const AUTO_RESERVE = 700;             // neurons Auto-find always leaves for the owner's own drafts (about 20)
const QUEUE_FULL = 250;               // no new searches while this many websites are still waiting to be read
const STATUSES = ['found', 'ready', 'poor', 'sent', 'talking', 'meeting', 'won', 'closed', 'skipped'];
const LOG_KINDS = ['sent', 'reply_in', 'reply_out', 'note', 'call', 'meeting', 'status'];

// ------------------------------------------------------------------ storage
export class OutreachBook extends DurableObject {
  async settings() { return (await this.ctx.storage.get('settings')) || null; }
  async saveSettings(s) { await this.ctx.storage.put('settings', s); return s; }
  async all() { return [...(await this.ctx.storage.list({ prefix: 'p:' })).values()]; }
  async get(id) { return (await this.ctx.storage.get('p:' + id)) || null; }
  async put(p) { await this.ctx.storage.put('p:' + p.id, p); return p; }
  async putMany(list) {
    for (let i = 0; i < list.length; i += 100) {
      const chunk = {}; for (const p of list.slice(i, i + 100)) chunk['p:' + p.id] = p;
      await this.ctx.storage.put(chunk);
    }
    return list.length;
  }
  async remove(id) { return this.ctx.storage.delete('p:' + id); }

  async saveSettings(s) {
    await this.ctx.storage.put('settings', s);
    const at = await this.ctx.storage.getAlarm();
    if (!s.auto) { if (at) await this.ctx.storage.deleteAlarm(); }
    else if (!at || at - Date.now() > AUTO_EVERY + MIN) await this.ctx.storage.setAlarm(Date.now() + 30000);
    return s;
  }

  // the whole CRM state as JSON text (built here so the Worker itself does almost no work)
  async stateJson() {
    const [saved, list, a] = await Promise.all([this.settings(), this.all(), this.autoState()]);
    const s = cleanSettings(saved || DEFAULTS);
    const at = await this.ensureAlarm(s);
    return JSON.stringify({ settings: s, saved: !!saved, prospects: list.map(light), cats: CATS, budget: await budget(this.env), auto: autoView(a, at) });
  }

  async addPlaces(places, areaKey) {
    const added = newPlaces(await this.all(), areaKey ? places.map(p => ({ ...p, area: p.area || areaKey })) : places);
    if (added.length) await this.putMany(added);
    if (areaKey) {
      const a = await this.autoState();
      a.searched[areaKey] = nowIso();
      if (a.searchError && a.searchError.key === areaKey) a.searchError = null;
      await this.ctx.storage.put('auto', a);
    }
    return { added, skipped: places.length - added.length };
  }

  async autoState() {
    const a = (await this.ctx.storage.get('auto')) || {};
    if (a.day !== today()) { a.day = today(); a.reads = 0; a.searches = 0; }
    a.searched = a.searched || {};
    return a;
  }

  // keeps the alarm in step with the setting (also called by the hourly cron as a safety net)
  async ensureAlarm(s) {
    s = s || cleanSettings((await this.settings()) || DEFAULTS);
    const at = await this.ctx.storage.getAlarm();
    if (!s.auto) { if (at) await this.ctx.storage.deleteAlarm(); return null; }
    if (at) return at;
    await this.ctx.storage.setAlarm(Date.now() + MIN);
    return Date.now() + MIN;
  }

  async alarm() {
    const r = await this.autoStep();
    if (r && r.busy) await this.ctx.storage.setAlarm(Date.now() + AUTO_EVERY);
  }

  // one Auto-find step: search an area that is due, or read the next website and write its email
  async autoStep() {
    if (this.running) return { busy: true };
    this.running = true;
    let s = null, next = AUTO_EVERY, a = null;
    try {
      s = cleanSettings((await this.settings()) || DEFAULTS);
      if (!s.auto) { await this.ctx.storage.deleteAlarm(); return { off: true }; }
      a = await this.autoState();
      const list = await this.all();
      const queue = list.filter(p => p.status === 'found' && p.website && !p.site && (p.autoFail || 0) < 2).sort((x, y) => (x.dist ?? 99) - (y.dist ?? 99));
      const due = s.areas.find(ar => areaDue(a, ar, Date.now()));
      let what = '', bad = false;
      if (due && a.searches < SEARCHES_PER_DAY && queue.length < QUEUE_FULL) {
        a.searches++;
        try {
          const found = await searchArea(s, due);
          const added = newPlaces(list, found);
          if (added.length) await this.putMany(added);
          a.searched[due.key] = nowIso();
          if (a.searchError && a.searchError.key === due.key) a.searchError = null;
          what = `Searched ${due.name}: ${found.length} business${found.length === 1 ? '' : 'es'}, ${added.length} new.`;
          if (added.length) next = 2 * MIN;
        } catch (e) {
          const m = String(e && e.message || e).slice(0, 120);
          a.searchError = { key: due.key, name: due.name, at: nowIso(), msg: m };
          what = `Couldn't search ${due.name}: ${m}.`; bad = true;
        }
      } else if (queue.length && a.reads < s.perDay) {
        const bud = await budget(this.env);
        if (bud.left < AUTO_RESERVE + 100) { what = 'Paused until tomorrow so you keep some free AI drafts for yourself.'; next = untilTomorrow(); }
        else {
          let dead = 0;
          for (const p of queue.slice(0, 4)) {   // websites that can't be opened don't count toward the daily number
            const before = JSON.parse(JSON.stringify(p));
            try { await doRead(this.env, s, p, false); }
            catch (e) {
              if (e && e.status === 429) { what = 'Today\'s free AI allowance for outreach is used up. It continues tomorrow.'; next = untilTomorrow(); break; }
              await this.put({ ...before, autoFail: (before.autoFail || 0) + 1, updatedAt: nowIso() });
              what = `Couldn't write the email for ${p.name}. It tries again later.`; bad = true; break;
            }
            p.updatedAt = nowIso();
            await this.put(p);
            if (p.site && p.site.error) { dead++; what = `Couldn't open ${p.name}'s website (${p.site.error}).`; continue; }
            a.reads++;
            what = p.status === 'ready' ? `Wrote an email to ${p.name}.` : `Read ${p.name}'s website: not a strong fit.`;
            dead = 0; break;
          }
          if (dead) next = 2 * MIN;
        }
      } else if (queue.length) { what = `Read ${a.reads} website${a.reads === 1 ? '' : 's'} today, your daily number. More tomorrow.`; next = untilTomorrow(); }
      else if (due && a.searches >= SEARCHES_PER_DAY) { what = 'Done searching for today. More tomorrow.'; next = untilTomorrow(); }
      else {
        what = 'All caught up. New businesses are looked for again every 2 weeks.';
        next = Math.max(2 * MIN, Math.min(AUTO_IDLE, nextDue(a, s.areas) - Date.now()));
      }
      a.last = { at: nowIso(), what, bad };
      await this.ctx.storage.put('auto', a);
      return { auto: autoView(a, Date.now() + next) };
    } catch (e) {
      console.log(String(e && e.stack || e));
      next = HOUR;
      if (a) { a.last = { at: nowIso(), what: 'Something went wrong. It tries again in an hour.', bad: true }; await this.ctx.storage.put('auto', a).catch(() => {}); }
      return { auto: a ? autoView(a, Date.now() + next) : null };
    } finally {
      this.running = false;
      if (s && s.auto) await this.ctx.storage.setAlarm(Date.now() + next).catch(() => {});
    }
  }
}
const book = env => env.BOOK.get(env.BOOK.idFromName('owner'));
export async function ensureAuto(env) { if (env.BOOK) await book(env).ensureAlarm(); }

// ------------------------------------------------------------------ Auto-find helpers
function untilTomorrow() { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 5) - Date.now(); }
function areaDue(a, ar, now) {
  const err = a.searchError && a.searchError.key === ar.key ? Date.parse(a.searchError.at) : 0;
  if (err && now - err < SEARCH_RETRY) return false;
  const at = a.searched[ar.key] ? Date.parse(a.searched[ar.key]) : 0;
  return !at || now - at >= SEARCH_AGAIN;
}
function nextDue(a, areas) {
  return Math.min(...areas.map(ar => {
    const err = a.searchError && a.searchError.key === ar.key ? Date.parse(a.searchError.at) + SEARCH_RETRY : 0;
    const at = a.searched[ar.key] ? Date.parse(a.searched[ar.key]) + SEARCH_AGAIN : 0;
    return Math.max(err, at);
  }));
}
function autoView(a, at) {
  return { day: a.day, reads: a.reads || 0, searches: a.searches || 0, searched: a.searched || {}, searchError: a.searchError || null, last: a.last || null, next: at ? new Date(at).toISOString() : null };
}
// the list the CRM loads leaves out the long website text (only the Worker uses it, to write emails)
const LIGHT_SITE = ['url', 'pages', 'title', 'emails', 'contact', 'newestYear', 'copyright', 'mobile', 'platform', 'mentions', 'error', 'blocked'];
function light(p) {
  if (!p.site) return p;
  const site = {}; for (const k of LIGHT_SITE) if (k in p.site) site[k] = p.site[k];
  return { ...p, site };
}

// ------------------------------------------------------------------ helpers
const str = (v, n) => (typeof v === 'string' ? v : v == null ? '' : String(v)).replace(/\u0000/g, '').trim().slice(0, n);
const num = (v, lo, hi, d) => { const x = Number(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
const nowIso = () => new Date().toISOString();
const EMAIL_RE = /^[^\s@<>()"',;:]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const validEmail = e => EMAIL_RE.test(e) && e.length <= 160;

export function cleanArea(a) {
  if (typeof a === 'string') a = { key: a };
  if (!a || typeof a !== 'object') return null;
  const key = str(a.key, 60);
  if (PRESETS[key]) { const [name, lat, lon] = PRESETS[key]; return { key, name, lat, lon }; }
  const lat = Number(a.lat), lon = Number(a.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < 17 || lat > 72 || lon < -180 || lon > -64) return null;   // United States
  const name = str(a.name, 60).replace(/[<>"]/g, '');
  if (!name) return null;
  const la = Math.round(lat * 1e4) / 1e4, lo = Math.round(lon * 1e4) / 1e4;
  return { key: `g:${la},${lo}`, name, lat: la, lon: lo };
}

export function cleanSettings(s) {
  s = s && typeof s === 'object' ? s : {};
  const cats = Array.isArray(s.cats) ? s.cats.filter(k => CATS[k]) : DEFAULTS.cats;
  const areas = [];
  for (const a of (Array.isArray(s.areas) && s.areas.length ? s.areas : [s.center || DEFAULTS.center]).map(cleanArea)) {
    if (a && !areas.some(x => x.key === a.key) && areas.length < MAX_AREAS) areas.push(a);
  }
  if (!areas.length) areas.push(cleanArea(DEFAULTS.center));
  return {
    sell: str(s.sell, 1500) || DEFAULTS.sell, offer: str(s.offer, 800) || DEFAULTS.offer,
    cats: cats.length ? [...new Set(cats)] : DEFAULTS.cats,
    areas, center: PRESETS[areas[0].key] ? areas[0].key : PRESETS[s.center] ? s.center : DEFAULTS.center,
    radius: num(s.radius, 1, 40, DEFAULTS.radius), minFit: num(s.minFit, 0, 100, DEFAULTS.minFit),
    sigName: str(s.sigName, 80), sigPhone: str(s.sigPhone, 40), sigEmail: validEmail(str(s.sigEmail, 160)) ? str(s.sigEmail, 160) : DEFAULTS.sigEmail,
    address: str(s.address, 200), sendWith: ['app', 'gmail', 'yahoo'].includes(s.sendWith) ? s.sendWith : 'app',
    auto: s.auto === true, perDay: Math.round(num(s.perDay, 1, 40, DEFAULTS.perDay))
  };
}

function normUrl(u) {
  u = str(u, 500);
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u.replace(/^\/+/, '');
  try {
    const x = new URL(u);
    if (!/^https?:$/.test(x.protocol) || !x.hostname.includes('.')) return '';
    if (/^(localhost|.*\.local|.*\.internal|.*\.workers\.dev)$/i.test(x.hostname) || /^[\d.]+$/.test(x.hostname) || x.hostname.includes(':')) return '';
    x.hash = '';
    return x.toString();
  } catch (e) { return ''; }
}

function cleanPlace(p) {
  if (!p || typeof p !== 'object') return null;
  const id = str(p.id, 80);
  const name = str(p.name, 120);
  if (!/^(osm:(node|way|relation)\/\d+|m:[a-z0-9]{6,20})$/.test(id) || !name) return null;
  const email = str(p.email, 160).toLowerCase();
  return {
    id, name, cat: CATS[p.cat] ? p.cat : 'dealer', addr: str(p.addr, 200), city: str(p.city, 60), phone: str(p.phone, 40),
    website: normUrl(p.website), email: validEmail(email) ? email : '', brand: str(p.brand, 80),
    lat: num(p.lat, -90, 90, null), lon: num(p.lon, -180, 180, null), dist: num(p.dist, 0, 500, null), area: str(p.area, 60)
  };
}

// new businesses only: skips ones already in the list (same map id, phone number or website)
function newPlaces(existing, places) {
  const ids = new Set(existing.map(p => p.id));
  const phones = new Set(existing.map(p => dig(p.phone)).filter(x => x.length === 10));
  const hosts = new Set(existing.map(p => host(p.website)).filter(Boolean));
  const added = [];
  for (const p of places) {
    const ph = dig(p.phone), hs = host(p.website);
    if (ids.has(p.id) || (ph.length === 10 && phones.has(ph)) || (hs && hosts.has(hs))) continue;
    ids.add(p.id); if (ph.length === 10) phones.add(ph); if (hs) hosts.add(hs);
    added.push({ ...p, status: 'found', fit: null, log: [], createdAt: nowIso(), updatedAt: nowIso() });
  }
  return added;
}

const dig = v => String(v || '').replace(/\D/g, '').slice(-10);
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };

// ------------------------------------------------------------------ auth (CRM owner only)
const authCache = new Map();
async function isOwner(req) {
  const h = req.headers.get('Authorization') || '';
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  if (!token || token.length > 4096) return false;
  const hit = authCache.get(token);
  if (hit && hit.until > Date.now()) return hit.ok;
  let ok = false;
  try {
    const r = await fetch(SB_URL + '/auth/v1/user', { headers: { apikey: SB_KEY, Authorization: 'Bearer ' + token } });
    if (r.ok) { const u = await r.json(); ok = String(u && u.email || '').toLowerCase() === OWNER; }
    else if (r.status >= 500) return false;   // don't cache outages
  } catch (e) { return false; }
  if (authCache.size > 200) authCache.clear();
  authCache.set(token, { ok, until: Date.now() + (ok ? 5 : 1) * 60000 });
  return ok;
}

// ------------------------------------------------------------------ AI budget (separate counter instance from the chat)
const today = () => new Date().toISOString().slice(0, 10);
const capOf = env => Math.max(0, Number(env.OUTREACH_NEURON_CAP) || DEFAULT_CAP);
const counter = env => env.COUNTER.get(env.COUNTER.idFromName('outreach'));
async function budget(env) {
  try { const used = await counter(env).used(today()); return { used: Math.round(used), cap: capOf(env), left: Math.max(0, Math.round(capOf(env) - used)) }; }
  catch (e) { return { used: 0, cap: capOf(env), left: 0 }; }
}
const estTokens = messages => Math.ceil(JSON.stringify(messages).length / 3.5);

async function ai(env, messages) {
  if (!env.AI || !env.COUNTER) throw httpError(503, 'AI is not set up on this Worker.');
  const day = today();
  const reserved = Math.ceil(estTokens(messages) * NEURONS_IN * 1.3 + MAX_OUT * NEURONS_OUT);
  if (!(await counter(env).reserve(day, reserved, capOf(env)))) throw httpError(429, 'Today\'s free AI allowance for outreach is used up. It resets at 7 PM Houston time (midnight UTC).');
  let res;
  try {
    res = await env.AI.run(MODEL, { messages, max_tokens: MAX_OUT, temperature: 0.5, chat_template_kwargs: { enable_thinking: false } });
  } catch (e) {
    const msg = String(e && e.message || e);
    await counter(env).adjust(day, /3036|daily free allocation/i.test(msg) ? capOf(env) : -reserved).catch(() => {});
    throw httpError(502, /3036|daily free allocation/i.test(msg) ? 'Cloudflare\'s free AI allowance is used up for today.' : 'The AI did not answer. Try again in a minute.');
  }
  const m = res && res.choices && res.choices[0] ? res.choices[0].message || {} : null;
  const text = String((m ? m.content : res && res.response) || '').replace(/<\/?(think|thinking)>[\s\S]*?(<\/(think|thinking)>|$)/gi, '').trim();
  const u = res && res.usage || {};
  const spent = Number(u.neurons) > 0 ? Number(u.neurons)
    : (Number(u.prompt_tokens) || estTokens(messages)) * NEURONS_IN + (Number(u.completion_tokens) || MAX_OUT) * NEURONS_OUT;
  await counter(env).adjust(day, Math.ceil(spent) - reserved).catch(() => {});
  return text;
}

export function parseJson(text) {
  const s = String(text || '').replace(/```(?:json)?/gi, '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch (e) {
    try { return JSON.parse(s.slice(a, b + 1).replace(/[\u201c\u201d]/g, '"').replace(/,\s*([}\]])/g, '$1')); } catch (e2) { return null; }
  }
}
async function aiJson(env, messages, check) {
  let text = await ai(env, messages);
  let out = parseJson(text);
  if (!out || !check(out)) {
    text = await ai(env, messages.concat([{ role: 'assistant', content: text.slice(0, 1500) }, { role: 'user', content: 'That was not valid. Reply with only the JSON object, nothing else.' }]));
    out = parseJson(text);
  }
  if (!out || !check(out)) throw httpError(502, 'The AI answer could not be read. Try again.');
  return out;
}

// ------------------------------------------------------------------ reading a business website
function timeoutSignal(ms) { return typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined; }

async function robotsAllow(url) {
  try {
    const r = await fetch(new URL('/robots.txt', url).toString(), { headers: { 'User-Agent': UA }, signal: timeoutSignal(4000), redirect: 'follow' });
    if (!r.ok) return true;
    const txt = (await r.text()).slice(0, 20000);
    let applies = false, inGroup = false, blocked = false;
    for (const raw of txt.split(/\r?\n/)) {
      const line = raw.replace(/#.*/, '').trim(); if (!line) continue;
      const [k, ...rest] = line.split(':'); const key = k.trim().toLowerCase(), val = rest.join(':').trim();
      if (key === 'user-agent') { if (!inGroup) applies = false; inGroup = true; if (val === '*' || /emtinting/i.test(val)) applies = true; }
      else { inGroup = false; if (applies && key === 'disallow' && val === '/') blocked = true; if (applies && key === 'allow' && val === '/') blocked = false; }
    }
    return !blocked;
  } catch (e) { return true; }
}

async function fetchHtml(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' }, redirect: 'follow', signal: timeoutSignal(9000) });
  if (!r.ok) throw new Error('their site answered ' + r.status);
  const type = r.headers.get('content-type') || '';
  if (!/html/i.test(type)) throw new Error('their site did not return a web page');
  const reader = r.body.getReader(); const parts = []; let size = 0;
  while (size < MAX_HTML) { const { done, value } = await reader.read(); if (done) break; parts.push(value); size += value.byteLength; }
  try { reader.cancel(); } catch (e) { /* ignore */ }
  const bytes = new Uint8Array(Math.min(size, MAX_HTML)); let o = 0;
  for (const p of parts) { const take = Math.min(p.byteLength, bytes.length - o); bytes.set(p.subarray(0, take), o); o += take; if (o >= bytes.length) break; }
  return { finalUrl: r.url || url, res: new Response(bytes, { headers: { 'content-type': type } }), lastModified: r.headers.get('last-modified') || '' };
}

function decodeCf(hex) {
  try { const k = parseInt(hex.slice(0, 2), 16); let s = ''; for (let i = 2; i < hex.length; i += 2) s += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ k); return s; } catch (e) { return ''; }
}
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©', reg: '®', trade: '™', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…' };
const decodeEnt = s => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(parseInt(e[1].toLowerCase() === 'x' ? e.slice(2) : e.slice(1), e[1].toLowerCase() === 'x' ? 16 : 10) || 32) : (ENT[e.toLowerCase()] ?? m));

export async function extractPage(res) {
  const out = { title: '', desc: '', gen: '', viewport: false, heads: [], links: [], mails: new Set(), tels: new Set(), cf: [], text: [] };
  let skip = 0, head = null, link = null, tlen = 0;
  const endTag = (e, fn) => { try { e.onEndTag(fn); return true; } catch (x) { return false; } };
  const rw = new HTMLRewriter()
    .on('title', { text(t) { if (out.title.length < 200) out.title += t.text; } })
    .on('meta', { element(e) {
      const n = (e.getAttribute('name') || e.getAttribute('property') || '').toLowerCase(), c = e.getAttribute('content') || '';
      if ((n === 'description' || n === 'og:description') && !out.desc) out.desc = c.slice(0, 400);
      if (n === 'generator' && !out.gen) out.gen = c.slice(0, 80);
      if (n === 'viewport') out.viewport = true;
    } })
    .on('script,style,noscript,svg,template,iframe,select', { element(e) { if (endTag(e, () => { skip--; })) skip++; } })
    .on('h1,h2,h3', { element(e) { const h = { t: '' }; if (out.heads.length < 40) { out.heads.push(h); head = h; endTag(e, () => { head = null; }); } }, text(t) { if (head && head.t.length < 140) head.t += t.text; } })
    .on('a[href]', { element(e) {
      const href = e.getAttribute('href') || '';
      if (/^mailto:/i.test(href)) out.mails.add(decodeURIComponent(href.slice(7).split('?')[0]).trim().toLowerCase());
      else if (/^tel:/i.test(href)) out.tels.add(href.slice(4));
      else if (/email-protection#/i.test(href)) out.cf.push(href.split('#')[1]);
      else if (out.links.length < 400) { const l = { href, t: '' }; out.links.push(l); link = l; endTag(e, () => { link = null; }); }
    }, text(t) { if (link && link.t.length < 80) link.t += t.text; } })
    .on('[data-cfemail]', { element(e) { out.cf.push(e.getAttribute('data-cfemail') || ''); } })
    .onDocument({ text(t) { if (!skip && tlen < 80000) { out.text.push(t.text); tlen += t.text.length; } } });
  await rw.transform(res).arrayBuffer();
  for (const h of out.cf) { const m = decodeCf(h); if (m.includes('@')) out.mails.add(m.toLowerCase()); }
  const text = decodeEnt(out.text.join(' ')).replace(/\s+/g, ' ').trim();
  return { title: decodeEnt(out.title).replace(/\s+/g, ' ').trim(), desc: decodeEnt(out.desc).trim(), gen: out.gen, viewport: out.viewport,
    heads: out.heads.map(h => decodeEnt(h.t).replace(/\s+/g, ' ').trim()).filter(Boolean),
    links: out.links.map(l => ({ href: l.href, t: decodeEnt(l.t).replace(/\s+/g, ' ').trim() })), mails: [...out.mails], tels: [...out.tels], text };
}

const JUNK_MAIL = /(example|domain|email|yourname|sentry|wixpress|godaddy|squarespace|cloudflare|\.png|\.jpe?g|\.gif|\.webp|@2x|noreply|no-reply)/i;
function pickEmails(found, siteHost) {
  const ok = [...new Set(found.map(e => e.replace(/^mailto:/, '').trim().toLowerCase()))].filter(e => validEmail(e) && !JUNK_MAIL.test(e));
  return ok.sort((a, b) => (b.endsWith('@' + siteHost) - a.endsWith('@' + siteHost)) || (/^(info|sales|contact|hello|service|office)@/.test(b) - /^(info|sales|contact|hello|service|office)@/.test(a))).slice(0, 5);
}

const KW = {
  tint: /window tint|tinting|tint shop|ceramic tint|tint package|window film|auto tint/i,
  ppf: /paint protection film|\bppf\b|clear bra|xpel|suntek|stek|3m pro series|llumar ppf/i,
  coating: /ceramic coating|ceramic pro|gtechniq|gyeon|nano coating|paint coating/i,
  detailing: /detailing|auto detail|car detail|interior detail/i,
  wrap: /vinyl wrap|car wrap|vehicle wrap|wraps\b/i
};

export async function readSite(url) {
  const start = normUrl(url);
  if (!start) return { error: 'no usable website address' };
  if (!(await robotsAllow(start))) return { error: 'their site asks automated readers not to visit', blocked: true };
  let first;
  try { first = await fetchHtml(start); } catch (e) { return { error: String(e && e.message || e).slice(0, 120) || 'could not open their site' }; }
  const pages = [{ url: first.finalUrl, ...(await extractPage(first.res)) }];
  const siteHost = host(first.finalUrl);
  // one more page: contact page when no email was found, otherwise services / about
  const sameSite = l => { try { const u = new URL(l.href, first.finalUrl); return /^https?:$/.test(u.protocol) && host(u.toString()) === siteHost ? u.toString().split('#')[0] : ''; } catch (e) { return ''; } };
  const want = pickEmails(pages[0].mails.concat((pages[0].text.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) || [])), siteHost).length ? /service|about|detail|protect|accessor|tint|ppf|coating/i : /contact/i;
  const next = pages[0].links.map(l => ({ u: sameSite(l), t: l.t + ' ' + l.href })).find(l => l.u && l.u !== first.finalUrl && want.test(l.t));
  if (next) { try { const p = await fetchHtml(next.u); pages.push({ url: p.finalUrl, ...(await extractPage(p.res)) }); } catch (e) { /* first page is enough */ } }

  const allText = pages.map(p => p.text).join(' ');
  const emails = pickEmails(pages.flatMap(p => p.mails).concat(allText.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) || []), siteHost);
  const yearNow = new Date().getUTCFullYear();
  const years = (allText.match(/\b(20[0-3]\d)\b/g) || []).map(Number).filter(y => y >= 2000 && y <= yearNow + 1);
  const copy = (allText.match(/(?:©|copyright)\s*(?:\d{4}\s*[-–]\s*)?(20\d\d)/i) || [])[1];
  const mentions = Object.fromEntries(Object.entries(KW).map(([k, re]) => [k, re.test(allText) || pages.some(p => re.test(p.heads.join(' ')))]));
  const contact = pages[0].links.map(l => sameSite(l)).find((u, i) => u && /contact/i.test(pages[0].links[i].t + ' ' + pages[0].links[i].href)) || '';
  return {
    url: first.finalUrl, pages: pages.map(p => p.url), title: pages[0].title.slice(0, 160), desc: (pages[0].desc || '').slice(0, 300),
    heads: [...new Set(pages.flatMap(p => p.heads))].slice(0, 18), emails, contact,
    newestYear: years.length ? Math.max(...years) : null, copyright: copy ? Number(copy) : null, lastModified: first.lastModified || '',
    mobile: pages[0].viewport, platform: pages[0].gen, mentions,
    excerpt: pages.map(p => p.text.slice(0, p === pages[0] ? 2200 : 1200)).join(' … ').slice(0, 3200)
  };
}

// does the "real detail" the AI used actually appear on their site? (guards against made-up details)
export function detailGrounded(detail, site) {
  if (!detail) return true;
  const hay = [site.title, site.desc, site.heads.join(' '), site.excerpt, site.newestYear, site.copyright].join(' ').toLowerCase();
  const stop = new Set('the and for with your their our you they this that from are was have has not but all can will just like more most also into over than then them its it\'s site website page pages home'.split(' '));
  const words = String(detail).toLowerCase().match(/[a-z0-9][a-z0-9'-]{2,}/g) || [];
  const keys = words.filter(w => !stop.has(w));
  if (!keys.length) return true;
  const hits = keys.filter(w => hay.includes(w)).length;
  return hits / keys.length >= 0.5;
}

// ------------------------------------------------------------------ finding businesses on OpenStreetMap (Auto-find)
// Same searches as the CRM's "Find businesses" button (crm-pro/js/prospects.js): keep the two in step.
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const Q = {
  dealer: ['nwr["shop"="car"]'],
  body: ['nwr["shop"="car_repair"]["name"~"collision|body|paint|glass|restoration|dent",i]', 'nwr["craft"="car_painter"]',
    'nwr["shop"="car_repair"]["service:vehicle:body_repair"="yes"]', 'nwr["shop"="car_repair"]["service:vehicle:glass"="yes"]'],
  detail: ['nwr["amenity"="car_wash"]', 'nwr["service:vehicle:detailing"="yes"]', 'nwr["shop"="car_repair"]["name"~"detail",i]', 'nwr["shop"="car"]["name"~"detail",i]'],
  repair: ['nwr["shop"="car_repair"]', 'nwr["shop"="tyres"]'],
  fleet: ['nwr["amenity"="car_rental"]', 'nwr["amenity"="truck_rental"]', 'nwr["name"~"limo|limousine",i]["office"]', 'nwr["name"~"limo|limousine",i]["shop"]'],
  moto: ['nwr["shop"="motorcycle"]', 'nwr["shop"="atv"]']
};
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
  let last = 'could not reach the map service';
  for (const url of OVERPASS) {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'User-Agent': UA, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q), signal: timeoutSignal(45000) });
      if (!r.ok) { last = r.status === 429 || r.status >= 500 ? `the map service was too busy (${r.status})` : `the map service answered ${r.status}`; continue; }
      if (!/json/i.test(r.headers.get('content-type') || '')) { last = 'the map service sent an unexpected answer'; continue; }
      const data = await r.json();
      if (data && /error/i.test(String(data.remark || '')) && !(data.elements || []).length) { last = 'the map service was too busy'; continue; }
      return data;
    } catch (e) { last = e && e.name === 'TimeoutError' ? 'the map service took too long' : 'could not reach the map service'; }
  }
  throw new Error(last);
}
export async function searchArea(s, area) {
  const data = await overpass(overpassQuery(s.cats, area.lat, area.lon, s.radius));
  return toPlaces(data.elements, s.cats, area.lat, area.lon).slice(0, 400).map(p => cleanPlace({ ...p, area: area.key })).filter(Boolean);
}

// ------------------------------------------------------------------ prompts
function senderBlock(s) {
  return `EM TINTING (the sender)\nWhat they sell: ${s.sell}\nWhat they are offering this business: ${s.offer}`;
}
const RULES = `Rules:
- For EM Tinting, use only the facts under EM TINTING. Never invent prices, discounts, free work, turnaround times, pickup, warranties, awards, reviews, customer counts or partnerships.
- For the business, use only facts from THEIR WEBSITE. Never guess a person's name; greet with "Hi there," or "Hi <business name> team,".
- Plain text. No links, no signature, no emojis, no exclamation marks, no hype words (amazing, game-changer, revolutionary, skyrocket).
- Sound like a local shop owner writing one real email, not a marketing blast.
- Write in Spanish only if their website is in Spanish; otherwise English.`;

function siteBlock(p, site) {
  if (!site || site.error) return `THEIR WEBSITE: not available${site && site.error ? ' (' + site.error + ')' : ''}.`;
  const m = site.mentions || {};
  const yn = v => (v ? 'yes' : 'no');
  return `THEIR WEBSITE (${site.url})
Title: ${site.title}
Description: ${site.desc}
Headings: ${site.heads.join(' | ')}
Mentions on the site: window tint ${yn(m.tint)}, paint protection film ${yn(m.ppf)}, ceramic coating ${yn(m.coating)}, detailing ${yn(m.detailing)}, wraps ${yn(m.wrap)}
Newest year mentioned on the site: ${site.newestYear || 'none'}${site.copyright ? ' (copyright ' + site.copyright + ')' : ''}
Text from the site: ${site.excerpt}`;
}
function bizLine(p) {
  return `BUSINESS: ${p.name}${p.brand && p.brand !== p.name ? ' (' + p.brand + ')' : ''}, ${CATS[p.cat].label.toLowerCase()}${p.city ? ', ' + p.city : ''}${p.dist != null ? ', about ' + Math.round(p.dist) + ' miles from EM Tinting' : ''}.
Why this kind of business might need EM Tinting: ${CATS[p.cat].angle}`;
}

const isStr = (o, k, max) => typeof o[k] === 'string' && o[k].trim().length > 0 && o[k].length <= max;
async function firstEmail(env, p, site, s) {
  const messages = [
    { role: 'system', content: `You help EM Tinting, a local auto film shop, find business customers. You judge how good a fit a business is and write the first email to it.\n\n${senderBlock(s)}\n\n${RULES}\n- The email is 60 to 110 words, mentions one specific real detail from their website, explains in one or two sentences why EM Tinting is useful to them, and ends with one easy question (for example a 10-minute call or stopping by the shop).\n- fit is 0 to 100: how likely this business is to send EM Tinting work. Under 25 if they already install window tint or PPF themselves (a competitor), look closed, or do not work with vehicles.\n\nReply with only this JSON:\n{"fit": number, "why": "one short sentence on the fit", "detail": "the one real detail from their website you used, closely paraphrased", "subject": "4 to 7 words, sentence case", "body": "the email"}` },
    { role: 'user', content: `${bizLine(p)}\n\n${siteBlock(p, site)}` }
  ];
  const out = await aiJson(env, messages, o => Number.isFinite(Number(o.fit)) && isStr(o, 'subject', 160) && isStr(o, 'body', 2500));
  return { fit: Math.round(num(out.fit, 0, 100, 0)), why: str(out.why, 240), detail: str(out.detail, 240), subject: str(out.subject, 140), body: str(out.body, 2000) };
}

const lastOf = (p, kind) => [...(p.log || [])].reverse().find(l => l.kind === kind);
async function otherDraft(env, p, s, kind, note) {
  const site = p.site || null;
  const sent = lastOf(p, 'sent'), reply = lastOf(p, 'reply_in');
  const thread = (p.log || []).filter(l => ['sent', 'reply_in', 'reply_out'].includes(l.kind)).slice(-6)
    .map(l => `${l.kind === 'reply_in' ? 'THEM' : 'EM TINTING'} (${String(l.at).slice(0, 10)}): ${l.text}`).join('\n\n');
  let task, check = o => isStr(o, 'body', 2500), shape;
  if (kind === 'followup') {
    if (!sent) throw httpError(400, 'Send the first email before writing a follow-up.');
    task = 'Write one short follow-up (40 to 70 words) to the email below, which got no reply. Add one new, useful point; do not repeat the first email or guilt-trip. End with an easy question.';
    shape = '{"subject": "Re: + the original subject", "body": "the follow-up"}';
  } else if (kind === 'reply') {
    if (!reply) throw httpError(400, 'Paste their reply first.');
    task = 'They replied. Write EM Tinting\'s answer (at most 120 words). Answer what they asked using only the facts you have; if they ask something you cannot answer from the facts (exact prices, dates, volumes), say the owner will confirm it and suggest a quick call or a visit to the shop. Move toward a call, a visit or a first vehicle. If they said no, asked to stop, or asked to be removed, write a polite two-line answer that confirms they will not be emailed again and set stop to true.';
    shape = '{"subject": "Re: + the subject", "body": "the answer", "stop": true or false}';
  } else if (kind === 'call') {
    task = 'Write short talking points for a phone call to this business (at most 90 words): one line to open, the reason for calling that uses one real detail from their website if there is one, one question to ask, and what to offer next. Plain lines, no bullet symbols.';
    shape = '{"body": "the talking points"}';
  } else {
    task = 'Write the first email to this business (60 to 110 words) with one specific real detail from their website if there is one, why EM Tinting is useful to them, and one easy closing question.';
    shape = '{"subject": "4 to 7 words, sentence case", "body": "the email", "detail": "the real detail you used, or empty"}';
  }
  if (kind !== 'call') check = o => isStr(o, 'subject', 160) && isStr(o, 'body', 2500);
  const messages = [
    { role: 'system', content: `You write emails for EM Tinting, a local auto film shop, to a business it wants to work with.\n\n${senderBlock(s)}\n\n${RULES}\n\nReply with only this JSON:\n${shape}` },
    { role: 'user', content: `${bizLine(p)}\n\n${siteBlock(p, site)}${thread ? '\n\nEMAILS SO FAR:\n' + thread : ''}\n\nTASK: ${task}${note ? '\nThe owner adds: ' + str(note, 400) : ''}` }
  ];
  const out = await aiJson(env, messages, check);
  return { subject: str(out.subject, 140), body: str(out.body, 2000), detail: str(out.detail, 240), stop: out.stop === true };
}

// ------------------------------------------------------------------ prospect updates
function addLog(p, kind, text) {
  p.log = (p.log || []).concat([{ at: nowIso(), kind, text: str(text, 4000) }]).slice(-40);
}

async function doRead(env, s, p, refresh) {
  const reuse = !refresh && p.site && !p.site.error;
  const site = reuse ? p.site : p.website ? await readSite(p.website) : { error: 'no website listed' };
  if (!reuse) p.readAt = nowIso();
  if (site.error) {
    p.site = { error: site.error, blocked: !!site.blocked };
    p.status = 'found';
    return p;
  }
  p.site = site;
  if (!p.email && site.emails && site.emails.length) p.email = site.emails[0];
  if (site.mentions.tint && site.mentions.ppf && p.cat === 'detail') p.competitor = true;
  const d = await firstEmail(env, p, site, s);
  p.fit = d.fit; p.why = d.why; p.detail = d.detail; p.grounded = detailGrounded(d.detail, site);
  p.draft = { kind: 'first', to: p.email || '', subject: d.subject, body: d.body, at: nowIso() };
  p.status = d.fit >= s.minFit ? 'ready' : 'poor';
  return p;
}

function applyUpdate(p, set, log) {
  set = set && typeof set === 'object' ? set : {};
  // undo the last "sent" (the owner opened their mail app but didn't send)
  if (set.undo === true) {
    if (p.undo) { const u = p.undo; p.status = u.status; p.draft = u.draft; p.sentAt = u.sentAt; p.lastSentAt = u.lastSentAt; p.log = (p.log || []).slice(0, u.logLen); }
    delete p.undo; p.updatedAt = nowIso();
    return p;
  }
  const prev = { status: p.status, draft: p.draft || null, sentAt: p.sentAt || null, lastSentAt: p.lastSentAt || null, logLen: (p.log || []).length };
  delete p.undo;
  if (set.status && STATUSES.includes(set.status)) { p.status = set.status; if (set.status === 'sent' && !p.sentAt) p.sentAt = nowIso(); }
  if (set.draft && typeof set.draft === 'object') {
    const to = str(set.draft.to, 160).toLowerCase();
    p.draft = { ...(p.draft || {}), kind: ['first', 'followup', 'reply', 'call'].includes(set.draft.kind) ? set.draft.kind : (p.draft && p.draft.kind) || 'first',
      to: validEmail(to) ? to : '', subject: str(set.draft.subject, 200), body: str(set.draft.body, 4000), at: nowIso() };
  }
  if ('draft' in set && set.draft === null) p.draft = null;
  if (set.meeting && typeof set.meeting === 'object') {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(set.meeting.date) ? set.meeting.date : '', time = /^\d{2}:\d{2}$/.test(set.meeting.time) ? set.meeting.time : '';
    p.meeting = date ? { date, time, note: str(set.meeting.note, 300) } : null;
  }
  if (typeof set.email === 'string') { const e = str(set.email, 160).toLowerCase(); p.email = validEmail(e) ? e : ''; }
  if (typeof set.phone === 'string') p.phone = str(set.phone, 40);
  if (typeof set.contactName === 'string') p.contactName = str(set.contactName, 80);
  if (typeof set.notes === 'string') p.notes = str(set.notes, 1500);
  if (typeof set.customerId === 'string') p.customerId = str(set.customerId, 60);
  if (log && LOG_KINDS.includes(log.kind) && str(log.text, 4000)) addLog(p, log.kind, log.text);
  if (log && log.kind === 'sent') { p.lastSentAt = nowIso(); if (!p.sentAt) p.sentAt = p.lastSentAt; }
  if (log && (log.kind === 'sent' || log.kind === 'reply_out')) p.undo = prev;
  if (log && log.kind === 'reply_in') p.lastReplyAt = nowIso();
  p.updatedAt = nowIso();
  return p;
}

// ------------------------------------------------------------------ router
function httpError(status, message) { const e = new Error(message); e.status = status; return e; }

export async function handleOutreach(req, env, url, { ok, headers }) {
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (!ok) return json({ error: 'origin not allowed' }, 403);
  if (!env.BOOK || !env.COUNTER) return json({ error: 'Outreach storage is not set up on this Worker.' }, 503);
  if (!(await isOwner(req))) return json({ error: 'Please sign in to the CRM again.' }, 401);
  const route = url.pathname.slice('/outreach/'.length);
  try {
    const b = book(env);
    if (route === 'state' && req.method === 'GET') {
      return new Response(await b.stateJson(), { status: 200, headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }
    if (req.method !== 'POST') return json({ error: 'not found' }, 404);
    let body;
    try { body = await req.json(); } catch (e) { return json({ error: 'bad request' }, 400); }
    if (!body || typeof body !== 'object') return json({ error: 'bad request' }, 400);

    if (route === 'settings') {
      const saved = (await b.settings()) || {};
      const next = body.settings && typeof body.settings === 'object' ? { ...saved, ...body.settings } : saved;
      return json({ settings: await b.saveSettings(cleanSettings(next)) });
    }

    if (route === 'add') {
      const places = Array.isArray(body.places) ? body.places.slice(0, 400).map(cleanPlace).filter(Boolean) : [];
      const area = /^([a-z]{3,20}|g:-?\d{1,3}(\.\d+)?,-?\d{1,3}(\.\d+)?)$/.test(String(body.area || '')) ? String(body.area) : '';
      return json(await b.addPlaces(places, area));
    }

    if (route === 'autorun') {
      const r = await b.autoStep();
      if (r.off) return json({ error: 'Turn on Auto-find in Setup first.' }, 400);
      if (r.busy) return json({ busy: true });
      return json(r);
    }

    const id = str(body.id, 80);
    const p = id ? await b.get(id) : null;
    if (!p) return json({ error: 'That business is no longer in your list.' }, 404);

    if (route === 'read') {
      const s = cleanSettings((await b.settings()) || DEFAULTS);
      try { await doRead(env, s, p, body.refresh === true); }
      catch (e) { if (p.site) { p.status = p.status === 'found' || !p.status ? 'found' : p.status; p.updatedAt = nowIso(); await b.put(p); } throw e; }
      p.updatedAt = nowIso();
      await b.put(p);
      return json({ prospect: p, budget: await budget(env) });
    }
    if (route === 'write') {
      const kind = ['first', 'followup', 'reply', 'call'].includes(body.kind) ? body.kind : 'first';
      const s = cleanSettings((await b.settings()) || DEFAULTS);
      const d = await otherDraft(env, p, s, kind, body.note);
      if (kind === 'call') p.callNotes = d.body;
      else {
        p.draft = { kind, to: p.email || '', subject: d.subject, body: d.body, at: nowIso(), stop: d.stop || undefined };
        if (kind === 'first') { if (d.detail) { p.detail = d.detail; p.grounded = detailGrounded(d.detail, p.site && !p.site.error ? p.site : { title: '', desc: '', heads: [], excerpt: '' }); } if (['found', 'poor', 'skipped'].includes(p.status)) p.status = 'ready'; }
      }
      p.updatedAt = nowIso();
      await b.put(p);
      return json({ prospect: p, budget: await budget(env) });
    }
    if (route === 'update') {
      applyUpdate(p, body.set, body.log);
      await b.put(p);
      return json({ prospect: p });
    }
    if (route === 'delete') { await b.remove(id); return json({ ok: true }); }
    return json({ error: 'not found' }, 404);
  } catch (e) {
    if (e && e.status) return json({ error: e.message }, e.status);
    console.log(String(e && e.stack || e));
    return json({ error: 'Something went wrong. Try again.' }, 500);
  }
}
