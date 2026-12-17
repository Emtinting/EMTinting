// Follow-ups and Referrals.
// Follow-ups: a quote that was sent but not accepted gets a ready-to-send text or email 2 days after it went out, again on day 5,
// then a last check-in a week later. Sending opens your own Messages or mail app; nothing goes out on its own.
// Referrals: every customer and partner shop gets a personal link (emtinting.com/?ref=code). The website remembers the code for
// 30 days and adds it to the lead it records (quote form, booking form, AI chat), so leads, quotes and bookings show who sent them.
// No schema change: follow-ups update the quote's own follow-up fields (the same ones the emailed follow-up sets), and every other
// action is a crm_activity row. Descriptions start in plain words; the ids the CRM reads back are at the end.
import { store, byId, esc, icon, money, ago, phoneFmt, smsHref, fullName, customerOf, vehicleOf, sheet, toast, busy, update, insert, remove, rpc,
  refetch, quoteNo, settings, onChange, badge, confirmBox, bookingValue, dateLabel, ymd } from './core.js';
import { proposalFor, proposalPayload } from './proposal.js';
import { proposalUrl } from '../../em-proposal-data.js';
import { openQuote } from './billing.js';
import { openCustomer } from './customers.js';
import { openLead } from './pipeline.js';

const DAY = 864e5, SITE = 'https://emtinting.com';
const lsGet = (k, d = '') => { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } };
const dig = v => String(v || '').replace(/\D/g, '').slice(-10);
const em = v => String(v || '').toLowerCase().trim();
const ts = iso => (iso ? new Date(iso).getTime() || 0 : 0);
const firstOf = name => String(name || '').trim().split(/\s+/)[0] || '';
const first = c => firstOf(c && c.first_name);
const biz = () => settings().business_name || 'EM Tinting';
const me = () => lsGet('emx_sp_name', '').trim();
const intro = () => (me() ? `it's ${me()} from ${biz()}` : `this is ${biz()}`);
const hi = name => `Hi${name ? ' ' + name : ''}`;
const signature = () => [me(), `${biz()} · ${phoneFmt(settings().business_phone)}`].filter(Boolean).join('\n');
const mailHref = (to, subject, body) => `mailto:${encodeURIComponent(to || '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
const validEmail = v => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(String(v || ''));

async function copy(text, done = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(done); } catch (e) { window.prompt('Copy this:', text); }
}
// toast with an Undo button (kept on screen a little longer so there is time to press it)
function undoToast(msg, undo) {
  toast(msg, 'ok', 7000);
  const host = document.getElementById('toasts'), last = host && host.lastElementChild;
  if (!last || !undo) return;
  const u = document.createElement('button'); u.className = 'toast-act'; u.type = 'button'; u.textContent = 'Undo';
  u.onclick = () => { u.disabled = true; busy(null, undo, 'Undone'); };
  last.appendChild(u);
}

// =================================================================== FOLLOW-UPS
const STEP_LABEL = { 1: '1st follow-up', 2: '2nd follow-up', 3: 'Last check-in' };
const isOpen = q => q.status === 'sent' && q.sent_at && !q.accepted_at && !q.declined_at && !q.booking_id && !q.booked_at;
// booked some other way after the quote went out (by phone, from another quote...)
const bookedSince = q => store.bookings.some(b => b.customer_id === q.customer_id && b.status !== 'cancelled' && ts(b.created_at) >= ts(q.sent_at));
function snoozedUntil(q) {
  let until = 0;
  for (const a of store.crm_activity) {
    if (a.activity_type !== 'follow_up_snooze' || !String(a.description).includes('quote:' + q.id)) continue;
    const m = /until:(\S+)/.exec(a.description); if (m && ts(a.created_at) >= ts(q.last_follow_up_at)) until = Math.max(until, ts(m[1]));
  }
  return until;
}
export function followUpInfo(q, now = Date.now()) {
  const n = Number(q.follow_up_count) || 0, sent = ts(q.sent_at), last = ts(q.last_follow_up_at) || sent;
  const step = n === 0 ? 1 : n === 1 ? 2 : 3;
  let due = step === 1 ? sent + 2 * DAY : step === 2 ? Math.max(sent + 5 * DAY, last + 2 * DAY) : last + (n === 2 ? 7 : 14) * DAY;
  const snooze = snoozedUntil(q);
  if (snooze > due) due = snooze;
  return { n, step, due, isDue: due <= now, snoozed: snooze > now };
}
export function followUps(now = Date.now()) {
  const open = store.quotes.filter(q => isOpen(q) && !bookedSince(q)).map(q => ({ q, ...followUpInfo(q, now) }));
  return {
    due: open.filter(x => x.isDue && x.step < 3).sort((a, b) => a.due - b.due),
    quiet: open.filter(x => x.isDue && x.step === 3).sort((a, b) => a.due - b.due),
    soon: open.filter(x => !x.isDue).sort((a, b) => a.due - b.due),
    open,
    unsent: store.quotes.filter(q => ['draft', 'pending_review'].includes(q.status) && !q.sent_at && !q.declined_at && now - ts(q.created_at) < 45 * DAY)
      .sort((a, b) => ts(a.created_at) - ts(b.created_at))
  };
}
export const followUpCount = () => { const f = followUps(); return f.due.length + f.quiet.length; };

// the page the customer opened from the original message: the proposal page, or the quote page for emailed quotes
export async function quoteLink(q) {
  if (proposalFor(q.id)) { const p = proposalPayload(q); if (p) return proposalUrl(p); }
  return q.acceptance_token ? `${SITE}/quote.html?token=${encodeURIComponent(q.acceptance_token)}` : '';
}
export function followUpMessage(q, step, link = '') {
  const c = customerOf(q), veh = vehicleOf(q), what = veh ? `your ${veh}` : 'your vehicle';
  if (step === 1) return `${hi(first(c))}, ${intro()}. Just checking in on the quote I sent for ${what}. Any questions, or anything you'd like me to change?${link ? ` Here it is again: ${link}` : ''}`;
  if (step === 2) return `${hi(first(c))}, ${intro()} again. I'd still love to take care of ${what}. If you're ready, reply with a day that works and I'll get you on the schedule.${link ? ` Your quote: ${link}` : ''}`;
  return `${hi(first(c))}, ${intro()}. One last check-in on the quote for ${what}. No pressure at all. If the timing isn't right, just let me know and I'll close it out.${link ? ` ${link}` : ''}`;
}
const followUpSubject = (q, step) => step === 1 ? `Checking in on your ${biz()} quote` : step === 2 ? `Your ${biz()} quote${vehicleOf(q) ? ' for your ' + vehicleOf(q) : ''}` : 'Should I close out your quote?';
// the instant quote and AI chat ask whether we may follow up; surface a "no" so it can be respected
function saidNoFollowUp(c) {
  if (!c) return false;
  return store.booking_attempts.some(a => /Follow-up consent: NO/.test(a.notes || '') &&
    ((dig(a.phone) && dig(a.phone) === dig(c.phone)) || (em(a.email) && em(a.email) === em(c.email))));
}

async function logFollowUp(q, step, how) {
  const prev = { follow_up_count: Number(q.follow_up_count) || 0, last_follow_up_at: q.last_follow_up_at || null };
  await update('quotes', q.id, { follow_up_count: prev.follow_up_count + 1, last_follow_up_at: new Date().toISOString() });
  const act = await insert('crm_activity', { activity_type: 'quote_follow_up', customer_id: q.customer_id,
    description: `${STEP_LABEL[step]} for ${quoteNo(q)} sent by ${how} · quote:${q.id}` });
  return async () => { await update('quotes', q.id, prev); await remove('crm_activity', act.id); };
}
async function snooze(q, days) {
  const until = new Date(Date.now() + days * DAY);
  await insert('crm_activity', { activity_type: 'follow_up_snooze', customer_id: q.customer_id,
    description: `Follow-up for ${quoteNo(q)} moved to ${dateLabel(ymd(until))} · quote:${q.id} until:${until.toISOString()}` });
}

export async function followUpSheet(id) {
  const q = byId('quotes', id); if (!q) return toast('Quote not found', 'err');
  const c = customerOf(q), info = followUpInfo(q), step = info.step, link = await quoteLink(q);
  const phone = dig(c && c.phone), email = c && validEmail(c.email) ? c.email : '';
  const ch = { mode: phone ? 'text' : email ? 'email' : 'copy' };
  const opened = q.view_count ? `Opened ${q.view_count}×${q.viewed_at ? ' · ' + ago(q.viewed_at) : ''}` : 'Not opened yet';
  const s = sheet({ title: `Follow up · ${fullName(c)}`, sub: `${quoteNo(q)} · ${money(q.amount)}${vehicleOf(q) ? ' · ' + esc(vehicleOf(q)) : ''}`, body: `
    <div class="chips g-facts"><span class="chip">${icon('send')}Sent ${esc(ago(q.sent_at))}</span><span class="chip">${icon('external')}${esc(opened)}</span>
      <span class="chip">${icon('bell')}${STEP_LABEL[step]}${info.n ? ` · ${info.n} sent so far` : ''}</span></div>
    ${saidNoFollowUp(c) ? '<p class="warn">When they asked for this quote they said to reply to that request only. Keep it to this one quote, or skip it.</p>' : ''}
    ${!link ? '<p class="warn">This quote has no customer link yet. Send it from the quote first, or the message goes out without a link.</p>' : ''}
    <form class="stack" id="fu" onsubmit="return false">
      ${phone && email ? `<div class="seg" data-ch><button type="button" data-m="text" class="on">${icon('message')}Text</button><button type="button" data-m="email">${icon('mail')}Email</button></div>` : ''}
      <label class="field" data-subj ${ch.mode === 'email' ? '' : 'hidden'}><span>Subject</span><input name="subject" value="${esc(followUpSubject(q, step))}"></label>
      <label class="field"><span>Message</span><textarea name="msg" rows="6">${esc(followUpMessage(q, step, link))}</textarea></label>
      <p class="hint" data-how></p>
    </form>
    <h3 class="sec-title">Not now?</h3>
    <div class="chips"><button class="chip" type="button" data-later="2">Remind me in 2 days</button><button class="chip" type="button" data-later="7">In a week</button>
      <button class="chip" type="button" data-lost>${icon('x')}Mark lost</button></div>`,
    foot: `<button class="btn ghost" data-a="copy">${icon('link')}Copy</button><button class="btn ghost" data-a="quote">Open quote</button>
      <a class="btn primary" data-a="go" href="#">${icon('send')}<span>Send</span></a>` });
  const f = s.$('#fu'), go = s.$('[data-a=go]');
  const paint = () => {
    const msg = f.msg.value.trim(), subj = f.subject.value.trim();
    s.$('[data-subj]').hidden = ch.mode !== 'email';
    s.$$('[data-m]').forEach(b => b.classList.toggle('on', b.dataset.m === ch.mode));
    go.hidden = ch.mode === 'copy';
    go.querySelector('span').textContent = ch.mode === 'email' ? 'Open email' : 'Open text';
    go.href = ch.mode === 'email' ? mailHref(email, subj, `${msg}\n\n${signature()}`) : ch.mode === 'text' ? smsHref(phone, msg) : '#';
    s.$('[data-how]').textContent = ch.mode === 'copy' ? 'No phone or email on file. Copy the message and send it however you reach them.'
      : `Opens your ${ch.mode === 'email' ? 'mail' : 'Messages'} app with this ${ch.mode === 'email' ? 'email' : 'text'} to ${ch.mode === 'email' ? email : phoneFmt(phone)}. Nothing is sent until you press send there.`;
  };
  f.addEventListener('input', paint);
  s.$$('[data-m]').forEach(b => b.onclick = () => { ch.mode = b.dataset.m; paint(); });
  go.addEventListener('click', e => {
    if (!f.msg.value.trim()) { e.preventDefault(); return toast('Write a message first.', 'err'); }
    const how = ch.mode === 'email' ? 'email' : 'text';
    // the app opens from the tap itself; record it right after and offer Undo in case it wasn't sent
    setTimeout(() => busy(null, async () => {
      const undo = await logFollowUp(q, step, how); s.close();
      undoToast(`${STEP_LABEL[step]} logged for ${fullName(c)}`, undo);
    }), 0);
  });
  s.$('[data-a=copy]').onclick = () => copy(f.msg.value.trim(), 'Message copied');
  s.$('[data-a=quote]').onclick = () => { s.close(); setTimeout(() => openQuote(q.id), 270); };
  s.$$('[data-later]').forEach(b => b.onclick = () => busy(b, async () => { await snooze(q, Number(b.dataset.later)); s.close(); }, `Moved to ${dateLabel(ymd(new Date(Date.now() + b.dataset.later * DAY)))}`));
  s.$('[data-lost]').onclick = async () => {
    if (!await confirmBox('Mark this quote as lost (declined)?', { ok: 'Mark lost', danger: true })) return;
    busy(null, async () => { await rpc('owner_decline_quote', { p_quote_id: q.id }); await refetch('quotes', q.id); s.close(); }, 'Quote marked lost');
  };
  paint();
  return s;
}

const fuRow = x => {
  const q = x.q, c = customerOf(q);
  const sig = q.view_count ? `Opened ${q.view_count}×` : 'Not opened';
  return `<div class="g-item" data-fu="${q.id}"><button class="g-main" type="button" data-open="${q.id}"><b>${esc(fullName(c))}</b>
    <small>${STEP_LABEL[x.step]}${x.n >= 3 ? ' · ' + x.n + ' sent' : ''} · sent ${esc(ago(q.sent_at))} · ${sig}${vehicleOf(q) ? ' · ' + esc(vehicleOf(q)) : ''}</small></button>
    <span class="g-val">${money(q.amount)}</span><span class="g-acts"><button class="btn primary sm" type="button" data-open="${q.id}">${icon('send')}Follow up</button></span></div>`;
};

export const followupsView = {
  render(el) {
    const draw = () => {
      const f = followUps(), openValue = f.open.reduce((t, x) => t + Number(x.q.amount || 0), 0);
      const nothing = !f.open.length && !f.unsent.length;
      el.innerHTML = `<div class="page grow">
        <div class="stat-row">
          <div><small>Due now</small><b class="${f.due.length ? 'hot' : ''}">${f.due.length}</b></div>
          <div><small>Gone quiet</small><b>${f.quiet.length}</b></div>
          <div><small>Waiting on customer</small><b>${f.soon.length}</b></div>
          <div><small>Open quote value</small><b>${money(openValue)}</b></div>
        </div>
        <p class="muted g-intro">Quotes you sent that haven't been accepted. Each one comes up 2 days after it went out, again on day 5, then once more a week later. Tap Follow up to open a ready-made text or email in your own app.</p>
        ${nothing ? `<div class="empty sm">${icon('check')}<h3>Nothing to follow up</h3><p>Quotes you send show up here until they're accepted, booked or declined.</p></div>` : ''}
        ${f.due.length ? `<section><h3 class="sec-title">Due now</h3><div class="g-list">${f.due.map(fuRow).join('')}</div></section>` : f.open.length ? `<div class="empty sm">${icon('check')}<h3>You're caught up</h3><p>Nothing is due today.</p></div>` : ''}
        ${f.quiet.length ? `<section><h3 class="sec-title">Gone quiet <small>No reply after two follow-ups</small></h3><div class="g-list">${f.quiet.map(fuRow).join('')}</div></section>` : ''}
        ${f.unsent.length ? `<section><h3 class="sec-title">Not sent yet</h3><div class="g-list">${f.unsent.map(q => `<div class="g-item"><button class="g-main" type="button" data-quote="${q.id}"><b>${esc(fullName(customerOf(q)))}</b>
            <small>${quoteNo(q)} · created ${esc(ago(q.created_at))}${vehicleOf(q) ? ' · ' + esc(vehicleOf(q)) : ''}</small></button><span class="g-val">${money(q.amount)}</span>
            <span class="g-acts"><button class="btn ghost sm" type="button" data-quote="${q.id}">Review &amp; send</button></span></div>`).join('')}</div></section>` : ''}
        ${f.soon.length ? `<section><h3 class="sec-title">Coming up</h3><div class="g-list">${f.soon.map(x => `<div class="g-item g-soft"><button class="g-main" type="button" data-open="${x.q.id}"><b>${esc(fullName(customerOf(x.q)))}</b>
            <small>${STEP_LABEL[x.step]} ${esc(dateLabel(ymd(new Date(x.due))))}${x.snoozed ? ' (moved)' : ''} · sent ${esc(ago(x.q.sent_at))}${x.q.view_count ? ` · opened ${x.q.view_count}×` : ''}</small></button>
            <span class="g-val">${money(x.q.amount)}</span></div>`).join('')}</div></section>` : ''}
      </div>`;
      el.querySelectorAll('[data-open]').forEach(b => b.onclick = () => followUpSheet(b.dataset.open));
      el.querySelectorAll('[data-quote]').forEach(b => b.onclick = () => openQuote(b.dataset.quote));
    };
    draw();
    return onChange(draw);
  }
};

// =================================================================== REFERRALS
const slug = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 24).replace(/-+$/, '');
const hex = id => String(id || '').replace(/-/g, '').slice(0, 6).toLowerCase();
/** short code for a customer's link: their first name (or company) plus the start of their id, e.g. maria-3f9a1c */
export const refCode = c => `${slug(c.company || c.first_name) || 'friend'}-${hex(c.id)}`;
export const refLink = c => `${SITE}/?ref=${refCode(c)}`;
export const refFromUrl = u => { const m = /[?&]ref=([a-z0-9-]{3,48})(?=[&#]|$)/i.exec(String(u || '')); return m ? m[1].toLowerCase() : ''; };
export const referrerOf = code => { const m = /-([0-9a-f]{6})$/.exec(code || ''); return m ? store.customers.find(c => hex(c.id) === m[1]) || null : null; };
export const isPartner = c => !!(c && (c.company || /outreach|dealer|partner|body shop/i.test(c.lead_source || '')));
const refName = c => (c ? c.company || fullName(c) : 'Unknown link');
const short = c => (c ? (c.company && isPartner(c) ? c.company : first(c) || fullName(c)) : 'link');
/** referrer of a website lead (any of the attempts that belong to the same person), or null */
export function leadReferral(attempts) {
  for (const a of attempts) {
    const code = refFromUrl(a.page_url); if (!code) continue;
    const by = referrerOf(code);
    if (by && ((dig(a.phone) && dig(a.phone) === dig(by.phone)) || (em(a.email) && em(a.email) === em(by.email)))) continue;
    return { code, by };
  }
  return null;
}

const RSTATUS = { lead: ['New lead', 'blue'], quoted: ['Quoted', 'amber'], booked: ['Booked', 'green'], done: ['Job done', 'green'], lost: ['Lost', 'muted'] };
const leadName = a => [a.first_name, a.last_name].filter(Boolean).join(' ') || (a.phone ? phoneFmt(a.phone) : a.email) || 'Visitor';

/** everyone who came in through a referral link or was added as a word-of-mouth referral, with where they are now */
export function referralList() {
  const out = new Map();
  const keyOf = (p, e) => dig(p) || em(e);
  const atts = store.booking_attempts.filter(a => (a.phone || a.email) && refFromUrl(a.page_url))
    .sort((a, b) => String(a.first_seen_at || a.last_seen_at).localeCompare(String(b.first_seen_at || b.last_seen_at)));
  for (const a of atts) {
    const k = keyOf(a.phone, a.email), ref = leadReferral([a]); if (!k || !ref) continue;
    const cur = out.get(k); if (cur) { cur.attempts.push(a); continue; }
    out.set(k, { id: 'a:' + a.id, key: k, via: 'link', code: ref.code, by: ref.by, at: a.first_seen_at || a.last_seen_at, name: leadName(a), phone: a.phone, email: a.email, attempts: [a] });
  }
  for (const r of store.crm_activity) {
    if (r.activity_type !== 'referral') continue;
    const m = /referrer:([0-9a-f-]{36}) referred:([0-9a-f-]{36})/.exec(r.description); if (!m) continue;
    const c = byId('customers', m[2]); if (!c) continue;
    const k = keyOf(c.phone, c.email) || c.id; if (out.has(k)) continue;
    out.set(k, { id: 'm:' + r.id, key: k, via: 'word', code: '', by: byId('customers', m[1]), at: r.created_at, name: fullName(c), phone: c.phone, email: c.email, attempts: [], customer: c, act: r });
  }
  const list = [...out.values()];
  for (const r of list) {
    const cust = r.customer || store.customers.find(c => (dig(r.phone) && dig(c.phone) === dig(r.phone)) || (em(r.email) && em(c.email) === em(r.email))) || null;
    if (cust && r.by && cust.id === r.by.id) { r.self = true; continue; }
    r.customer = cust;
    if (cust) r.name = fullName(cust);
    const since = ts(r.at) - (r.via === 'word' ? 30 : 1) * DAY;
    const bks = cust ? store.bookings.filter(b => b.customer_id === cust.id && b.status !== 'cancelled' && ts(b.created_at) >= since) : [];
    const qs = cust ? store.quotes.filter(q => q.customer_id === cust.id && ts(q.created_at) >= since) : [];
    const done = bks.filter(b => b.status === 'completed');
    if (bks.length) { r.status = done.length ? 'done' : 'booked'; r.value = (done.length ? done : bks).reduce((t, b) => t + bookingValue(b), 0); }
    else if (qs.some(q => q.status === 'accepted')) { r.status = 'booked'; r.value = qs.filter(q => q.status === 'accepted').reduce((t, q) => t + Number(q.accepted_amount || q.amount || 0), 0); }
    else if (qs.length && qs.every(q => q.status === 'declined')) { r.status = 'lost'; r.value = 0; }
    else if (qs.length) { r.status = 'quoted'; r.value = Math.max(...qs.map(q => Number(q.amount || 0))); }
    else { r.status = 'lead'; r.value = 0; }
    r.thanked = store.crm_activity.find(x => x.activity_type === 'referral_thanks' && String(x.description).includes('ref:' + r.id)) || null;
  }
  return list.filter(r => !r.self).sort((a, b) => String(b.at).localeCompare(String(a.at)));
}
const asksOf = id => store.crm_activity.filter(x => x.activity_type === 'referral_ask' && x.customer_id === id).sort((a, b) => String(b.created_at).localeCompare(a.created_at));

/** text or email a customer (or partner shop) their referral link */
export function shareReferral(customerId) {
  const c = byId('customers', customerId); if (!c) return toast('Customer not found', 'err');
  const partner = isPartner(c), link = refLink(c), phone = dig(c.phone), email = validEmail(c.email) ? c.email : '';
  const ch = { mode: phone ? 'text' : email ? 'email' : 'copy' };
  const msg = partner
    ? `${hi(first(c))}, ${intro()}. Here's your partner link${c.company ? ' for ' + c.company : ''}. When a customer asks about window tint, PPF or ceramic coating, send them this link and I'll know they came from you: ${link}`
    : `${hi(first(c))}, ${intro()}. Thanks again for choosing us! If a friend or family member ever needs tint, PPF or a coating, here's a link you can send them. It lets me know they came from you: ${link}`;
  const asked = asksOf(c.id)[0];
  const s = sheet({ title: partner ? 'Partner link' : 'Referral link', sub: `${esc(refName(c))}${asked ? ` · <span class="muted">last sent ${esc(ago(asked.created_at))}</span>` : ''}`, body: `
    <div class="g-link"><code>${esc(link)}</code><button class="btn ghost sm" type="button" data-a="link">${icon('link')}Copy link</button></div>
    <form class="stack" id="rf" onsubmit="return false">
      ${phone && email ? `<div class="seg"><button type="button" data-m="text" class="on">${icon('message')}Text</button><button type="button" data-m="email">${icon('mail')}Email</button></div>` : ''}
      <label class="field"><span>Message</span><textarea name="msg" rows="6">${esc(msg)}</textarea></label>
      <p class="hint" data-how></p>
    </form>
    <p class="hint">When someone opens this link and then asks for a quote, books, or leaves their number in the chat, they show up under Referrals with ${esc(short(c))}'s name, for 30 days after their first visit.</p>`,
    foot: `<button class="btn ghost" data-a="copy">Copy message</button><a class="btn primary" data-a="go" href="#">${icon('send')}<span>Send</span></a>` });
  const f = s.$('#rf'), go = s.$('[data-a=go]');
  const paint = () => {
    const m = f.msg.value.trim();
    s.$$('[data-m]').forEach(b => b.classList.toggle('on', b.dataset.m === ch.mode));
    go.hidden = ch.mode === 'copy';
    go.querySelector('span').textContent = ch.mode === 'email' ? 'Open email' : 'Open text';
    go.href = ch.mode === 'email' ? mailHref(email, partner ? `Your ${biz()} partner link` : `Thank you from ${biz()}`, `${m}\n\n${signature()}`) : ch.mode === 'text' ? smsHref(phone, m) : '#';
    s.$('[data-how]').textContent = ch.mode === 'copy' ? 'No phone or email on file. Copy the message and send it however you reach them.'
      : `Opens your ${ch.mode === 'email' ? 'mail' : 'Messages'} app. Nothing is sent until you press send there.`;
  };
  f.addEventListener('input', paint);
  s.$$('[data-m]').forEach(b => b.onclick = () => { ch.mode = b.dataset.m; paint(); });
  go.addEventListener('click', e => {
    if (!f.msg.value.includes(link)) { e.preventDefault(); return toast('Keep the link in the message so referrals are tracked.', 'err'); }
    const how = ch.mode === 'email' ? 'email' : 'text';
    setTimeout(() => busy(null, async () => {
      const act = await insert('crm_activity', { activity_type: 'referral_ask', customer_id: c.id, description: `${partner ? 'Partner' : 'Referral'} link sent to ${refName(c)} by ${how} · code:${refCode(c)}` });
      s.close(); undoToast('Referral link logged', () => remove('crm_activity', act.id));
    }), 0);
  });
  s.$('[data-a=link]').onclick = () => copy(link, 'Link copied');
  s.$('[data-a=copy]').onclick = () => copy(f.msg.value.trim(), 'Message copied');
  paint();
  return s;
}

function thankSheet(r) {
  const by = r.by; if (!by) return toast('This link no longer matches a customer.', 'err');
  const phone = dig(by.phone), email = validEmail(by.email) ? by.email : '';
  const ch = { mode: phone ? 'text' : email ? 'email' : 'copy' };
  const did = r.status === 'booked' || r.status === 'done' ? 'booked with us' : 'reached out to us';
  const msg = `${hi(first(by))}, ${intro()}. ${firstOf(r.name) || 'Someone you know'} ${did}${r.via === 'link' ? ' through your link' : ' and mentioned you'}. Thank you so much for sending them our way!`;
  const s = sheet({ title: `Thank ${short(by)}`, sub: `For referring ${esc(r.name)}`, body: `<form class="stack" id="tf" onsubmit="return false">
      ${phone && email ? `<div class="seg"><button type="button" data-m="text" class="on">${icon('message')}Text</button><button type="button" data-m="email">${icon('mail')}Email</button></div>` : ''}
      <label class="field"><span>Message</span><textarea name="msg" rows="5">${esc(msg)}</textarea></label></form>
      <p class="hint">Add any thank-you you offer for referrals before sending.</p>`,
    foot: `<button class="btn ghost" data-a="copy">Copy</button><button class="btn ghost" data-a="mark">Mark thanked</button><a class="btn primary" data-a="go" href="#">${icon('send')}<span>Send</span></a>` });
  const f = s.$('#tf'), go = s.$('[data-a=go]');
  const paint = () => {
    const m = f.msg.value.trim();
    s.$$('[data-m]').forEach(b => b.classList.toggle('on', b.dataset.m === ch.mode));
    go.hidden = ch.mode === 'copy';
    go.querySelector('span').textContent = ch.mode === 'email' ? 'Open email' : 'Open text';
    go.href = ch.mode === 'email' ? mailHref(email, `Thank you from ${biz()}`, `${m}\n\n${signature()}`) : ch.mode === 'text' ? smsHref(phone, m) : '#';
  };
  const mark = how => busy(null, async () => {
    const act = await insert('crm_activity', { activity_type: 'referral_thanks', customer_id: by.id, description: `Thanked ${refName(by)} for referring ${r.name}${how ? ' by ' + how : ''} · ref:${r.id}` });
    s.close(); undoToast(`Marked ${short(by)} as thanked`, () => remove('crm_activity', act.id));
  });
  f.addEventListener('input', paint);
  s.$$('[data-m]').forEach(b => b.onclick = () => { ch.mode = b.dataset.m; paint(); });
  go.addEventListener('click', () => setTimeout(() => mark(ch.mode === 'email' ? 'email' : 'text'), 0));
  s.$('[data-a=mark]').onclick = () => mark('');
  s.$('[data-a=copy]').onclick = () => copy(f.msg.value.trim(), 'Message copied');
  paint();
}

function referralSheet(r) {
  const s = sheet({ title: r.name, sub: `${badge(...RSTATUS[r.status])} <span class="muted">${esc(ago(r.at))}</span>`, body: `
    <dl class="kv">
      <div><dt>Sent by</dt><dd>${r.by ? `<button class="link-btn" type="button" data-by>${esc(refName(r.by))}</button>` : `<span class="muted">Unknown link (${esc(r.code)})</span>`}</dd></div>
      <div><dt>How</dt><dd>${r.via === 'link' ? `Referral link <code>${esc(r.code)}</code>` : 'Word of mouth (added by you)'}</dd></div>
      ${r.phone ? `<div><dt>Phone</dt><dd>${esc(phoneFmt(r.phone))}</dd></div>` : ''}${r.email ? `<div><dt>Email</dt><dd>${esc(r.email)}</dd></div>` : ''}
      ${r.value ? `<div><dt>${r.status === 'done' ? 'Job value' : r.status === 'booked' ? 'Booked value' : 'Quoted'}</dt><dd>${money(r.value)}</dd></div>` : ''}
      <div><dt>Thank-you</dt><dd>${r.thanked ? 'Sent ' + esc(ago(r.thanked.created_at)) : '<span class="muted">Not yet</span>'}</dd></div>
    </dl>
    <div class="action-grid">
      ${r.by ? `<button class="act${r.thanked ? '' : ' primary'}" data-a="thank">${icon('star')}<span>Thank ${esc(short(r.by))}</span></button>` : ''}
      ${r.customer ? `<button class="act" data-a="cust">${icon('users')}<span>Open customer</span></button>` : r.attempts.length ? `<button class="act" data-a="lead">${icon('pipeline')}<span>Open lead</span></button>` : ''}
      ${r.via === 'word' ? `<button class="act" data-a="rm">${icon('trash')}<span>Remove referral</span></button>` : ''}
    </div>` });
  const on = (sel, fn) => { const b = s.$(sel); if (b) b.onclick = fn; };
  on('[data-by]', () => { s.close(); setTimeout(() => openCustomer(r.by.id), 270); });
  on('[data-a=thank]', () => { s.close(); setTimeout(() => thankSheet(r), 270); });
  on('[data-a=cust]', () => { s.close(); setTimeout(() => openCustomer(r.customer.id), 270); });
  on('[data-a=lead]', () => { s.close(); const a = r.attempts[r.attempts.length - 1]; setTimeout(() => openLead(a.id), 270); });
  on('[data-a=rm]', async () => {
    if (!await confirmBox(`Remove this referral? ${r.name} stays in your customers.`, { ok: 'Remove', danger: true })) return;
    busy(null, async () => { await remove('crm_activity', r.act.id); s.close(); }, 'Referral removed');
  });
}

function addReferralSheet(pre = {}) {
  const people = [...store.customers].sort((a, b) => fullName(a).localeCompare(fullName(b)));
  const opt = sel => people.map(c => `<option value="${c.id}"${c.id === sel ? ' selected' : ''}>${esc(fullName(c))}${c.company ? ' · ' + esc(c.company) : ''}${c.phone ? ' · ' + esc(phoneFmt(c.phone)) : ''}</option>`).join('');
  const s = sheet({ title: 'Add a referral', sub: 'Someone called or came in and said who sent them', body: `<form class="stack" id="ar">
      <label class="field"><span>New customer</span><select name="referred" required><option value="">Choose…</option>${opt(pre.referred)}</select></label>
      <label class="field"><span>Who sent them</span><select name="referrer" required><option value="">Choose…</option>${opt(pre.referrer)}</select></label>
      <p class="hint">Add the new customer first (New → Customer) if they're not in your list yet.</p></form>`,
    foot: '<button class="btn ghost" data-x>Cancel</button><button class="btn primary" data-save>Save referral</button>' });
  s.$('[data-x]').onclick = () => s.close();
  s.$('[data-save]').onclick = e => {
    const f = s.$('#ar'); if (!f.reportValidity()) return;
    const referred = byId('customers', f.referred.value), referrer = byId('customers', f.referrer.value);
    if (referred.id === referrer.id) return toast('Pick two different people.', 'err');
    if (referralList().some(r => r.customer && r.customer.id === referred.id)) return toast(`${fullName(referred)} is already listed as a referral.`, 'err');
    busy(e.currentTarget, async () => {
      await insert('crm_activity', { activity_type: 'referral', customer_id: referred.id, description: `${refName(referrer)} referred ${fullName(referred)} · referrer:${referrer.id} referred:${referred.id}` });
      if (!referred.lead_source) await update('customers', referred.id, { lead_source: 'Referral', updated_at: new Date().toISOString() });
      s.close();
    }, 'Referral saved');
  };
}

/** who referred this customer, if anyone (for the customer card) */
export const referredBy = c => { const r = referralList().find(x => x.customer && x.customer.id === c.id); return r && r.by ? r.by : null; };

export const referralsView = {
  render(el) {
    const ui = { tab: 'referred', q: '' };
    const draw = () => {
      const list = referralList(), counts = new Map();
      for (const r of list) if (r.by) counts.set(r.by.id, (counts.get(r.by.id) || 0) + 1);
      const asks = store.crm_activity.filter(x => x.activity_type === 'referral_ask');
      const won = list.filter(r => r.status === 'booked' || r.status === 'done');
      const lastJob = new Map();
      for (const b of store.bookings) if (b.status === 'completed' && String(b.appointment_date) > String(lastJob.get(b.customer_id)?.appointment_date || '')) lastJob.set(b.customer_id, b);
      const needle = ui.q.toLowerCase().replace(/\D/g, '') || ui.q.toLowerCase();
      const match = c => !ui.q || [fullName(c), c.company, c.email].join(' ').toLowerCase().includes(ui.q.toLowerCase()) || (needle && /^\d+$/.test(needle) && dig(c.phone).includes(needle));
      const happy = store.customers.filter(c => !isPartner(c) && (ui.q ? match(c) : lastJob.has(c.id)))
        .sort((a, b) => String(lastJob.get(b.id)?.appointment_date || '').localeCompare(String(lastJob.get(a.id)?.appointment_date || '')) || fullName(a).localeCompare(fullName(b)));
      const partners = store.customers.filter(c => isPartner(c) && match(c)).sort((a, b) => (counts.get(b.id) || 0) - (counts.get(a.id) || 0) || refName(a).localeCompare(refName(b)));
      const shareRow = c => { const a = asksOf(c.id)[0], j = lastJob.get(c.id), n = counts.get(c.id) || 0;
        return `<div class="g-item"><button class="g-main" type="button" data-cust="${c.id}"><b>${esc(refName(c))}</b><small>${[
          isPartner(c) && c.company && c.first_name ? esc(fullName(c)) : '', j ? `Last job ${esc(dateLabel(j.appointment_date, { month: 'short', day: 'numeric', year: 'numeric' }))} · ${esc(j.service)}` : '',
          n ? `<span class="g-good">${n} referred</span>` : '', a ? `Link sent ${esc(ago(a.created_at))}` : 'Link not sent yet'].filter(Boolean).join(' · ')}</small></button>
          <span class="g-acts"><button class="btn ghost sm" type="button" data-copy="${c.id}" aria-label="Copy ${esc(refName(c))}'s link">${icon('link')}<span class="hide-sm">Copy link</span></button>
          <button class="btn ${a ? 'ghost' : 'primary'} sm" type="button" data-share="${c.id}">${icon('send')}Send link</button></span></div>`; };
      const refRow = r => `<div class="g-item"><button class="g-main" type="button" data-ref="${esc(r.id)}"><b>${esc(r.name)}</b>
          <small>Sent by ${esc(r.by ? refName(r.by) : 'unknown link')} · ${r.via === 'link' ? 'link' : 'word of mouth'} · ${esc(ago(r.at))}${r.thanked ? ' · <span class="g-good">thanked</span>' : ''}</small></button>
          ${r.value ? `<span class="g-val">${money(r.value)}</span>` : ''}${badge(...RSTATUS[r.status])}</div>`;
      el.innerHTML = `<div class="page grow">
        <div class="stat-row">
          <div><small>Links sent</small><b>${asks.length}</b></div>
          <div><small>Referred people</small><b>${list.length}</b></div>
          <div><small>Booked</small><b>${won.length}</b></div>
          <div><small>Referral sales</small><b>${money(won.reduce((t, r) => t + r.value, 0))}</b></div>
        </div>
        ${!asks.length && !list.length ? `<div class="callout"><b>How referral links work</b><span>Every customer and partner shop gets their own link to emtinting.com. Send it after a job with one tap. When someone opens it and then asks for a quote, books, or leaves their number in the chat, they land in Leads tagged with who sent them, and show up here so you can thank them.</span></div>` : ''}
        <div class="list-tools"><div class="seg">${[['referred', `Referred (${list.length})`], ['customers', 'Customers'], ['partners', `Partners (${store.customers.filter(isPartner).length})`]]
          .map(([k, l]) => `<button data-tab="${k}" class="${ui.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
          ${ui.tab === 'referred' ? `<button class="btn ghost sm" data-add>${icon('plus')}Add word-of-mouth referral</button>`
            : `<label class="g-search">${icon('search')}<input type="search" placeholder="Search ${ui.tab === 'partners' ? 'partners' : 'all customers'}…" value="${esc(ui.q)}" data-q></label>`}</div>
        ${ui.tab === 'referred' ? (list.length ? `<div class="g-list">${list.map(refRow).join('')}</div>` : `<div class="empty sm">${icon('users')}<h3>No referrals yet</h3><p>Send a few happy customers their link from the Customers tab.</p></div>`)
          : ui.tab === 'customers' ? `<p class="muted g-intro">${ui.q ? 'Search results.' : 'Customers with a finished job, most recent first. Search to find anyone else.'}</p>${happy.length ? `<div class="g-list">${happy.slice(0, 120).map(shareRow).join('')}</div>` : `<div class="empty sm">${icon('users')}<h3>${ui.q ? 'No match' : 'No finished jobs yet'}</h3></div>`}`
          : `<p class="muted g-intro">Partners are customers with a company name, like the dealers and shops you win in Find customers. Give each one a link to hand to their buyers.</p>${partners.length ? `<div class="g-list">${partners.map(shareRow).join('')}</div>` : `<div class="empty sm">${icon('users')}<h3>${ui.q ? 'No match' : 'No partners yet'}</h3><p>Add a company name to a customer to make them a partner.</p></div>`}`}
      </div>`;
      el.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { ui.tab = b.dataset.tab; ui.q = ''; draw(); });
      const qi = el.querySelector('[data-q]');
      if (qi) qi.oninput = () => { ui.q = qi.value.trim(); const pos = qi.selectionStart; draw(); const n = el.querySelector('[data-q]'); n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) { /* ignore */ } };
      const add = el.querySelector('[data-add]'); if (add) add.onclick = () => addReferralSheet();
      el.querySelectorAll('[data-share]').forEach(b => b.onclick = () => shareReferral(b.dataset.share));
      el.querySelectorAll('[data-copy]').forEach(b => b.onclick = () => copy(refLink(byId('customers', b.dataset.copy)), 'Link copied'));
      el.querySelectorAll('[data-cust]').forEach(b => b.onclick = () => openCustomer(b.dataset.cust));
      el.querySelectorAll('[data-ref]').forEach(b => b.onclick = () => { const r = list.find(x => x.id === b.dataset.ref); if (r) referralSheet(r); });
    };
    draw();
    return onChange(draw);
  }
};
