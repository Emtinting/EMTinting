// Sales pipeline: website leads (booking_attempts) + quotes on one drag & drop board.
// Lead stages are recorded as crm_activity rows ("lead_stage"), so no schema change is needed and every move is in the history.
import { store, esc, icon, money, ago, phoneFmt, telHref, smsHref, fullName, customerOf, vehicleOf, sheet, toast, busy, insert, rpc, update, refetch,
  QUOTE_STATUS, badge, quoteNo, onChange, dateLabel, timeLabel, confirmBox } from './core.js';
import { draggable } from './dnd.js';
import { openQuote, newQuoteSheet } from './billing.js';
import { newAppointmentSheet } from './appointment.js';
import { leadReferral } from './growth.js';

export const STAGES = [
  { id: 'new', label: 'New lead', hint: 'Website & AI chat' },
  { id: 'contacted', label: 'Contacted', hint: 'Reached out' },
  { id: 'quoted', label: 'Quoted', hint: 'Proposal out' },
  { id: 'won', label: 'Booked', hint: 'Won' },
  { id: 'lost', label: 'Lost', hint: 'Last 60 days' }
];

export function leadStage(a, ids = [a.id]) {
  const ev = store.crm_activity.filter(x => x.activity_type === 'lead_stage' && ids.some(id => x.description.includes('attempt:' + id)))
    .sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)))[0];
  const m = ev && ev.description.match(/stage:(\w+)/);
  return m ? m[1] : 'new';
}
const setLeadStage = (a, stage, note = '') => insert('crm_activity', { activity_type: 'lead_stage', description: `stage:${stage} attempt:${a.id}${note ? ' · ' + note : ''}` });

function quoteStage(q) {
  if (q.status === 'declined') return 'lost';
  if (q.status === 'accepted' || q.booked_at || q.booking_id) return 'won';
  return 'quoted';
}
const leadName = a => [a.first_name, a.last_name].filter(Boolean).join(' ') || (a.phone ? phoneFmt(a.phone) : a.email) || 'Visitor';
const leadVehicle = a => [a.vehicle_year, a.vehicle_make, a.vehicle_model].filter(Boolean).join(' ');
function leadValue(a) {
  const p = store.tint_pricing.find(x => x.active !== false && x.vehicle_type === a.vehicle_type && x.coverage === a.tint_coverage && x.film_package === a.tint_package);
  return p ? Number(p.price) : 0;
}
const recent = iso => iso && Date.now() - new Date(iso).getTime() < 60 * 86400000;

export function pipelineCards() {
  const cards = [];
  // one card per person: repeat visits with the same phone/email collapse into the latest attempt
  const key = a => String(a.phone || '').replace(/\D/g, '').slice(-10) || String(a.email || '').toLowerCase().trim();
  const latest = new Map(), visits = new Map(), group = new Map();
  // a lead that later booked (website attempt completed, or a booking for a customer with the same phone/email) is converted, not open
  const dig = v => String(v || '').replace(/\D/g, '').slice(-10), em = v => String(v || '').toLowerCase().trim();
  const bookedAt = new Map(), mark = (k, at) => { if (k && String(at) > String(bookedAt.get(k) || '')) bookedAt.set(k, at); };
  for (const a of store.booking_attempts) if (a.completed) { mark(dig(a.phone), a.last_seen_at); mark(em(a.email), a.last_seen_at); }
  for (const b of store.bookings) { const c = customerOf(b); if (c) { mark(dig(c.phone), b.created_at); mark(em(c.email), b.created_at); } }
  const converted = a => [dig(a.phone), em(a.email)].some(k => k && String(bookedAt.get(k) || '') >= String(a.first_seen_at || a.last_seen_at));
  for (const a of store.booking_attempts) {
    if (a.completed || !(a.phone || a.email) || converted(a)) continue;
    const k = key(a); visits.set(k, (visits.get(k) || 0) + 1); group.set(k, [...(group.get(k) || []), a.id]);
    const cur = latest.get(k); if (!cur || String(a.last_seen_at) > String(cur.last_seen_at)) latest.set(k, a);
  }
  for (const a of latest.values()) {
    const stage = leadStage(a, group.get(key(a))), n = visits.get(key(a));
    if ((stage === 'lost' || stage === 'won') && !recent(a.last_seen_at)) continue;
    const fromChat = /AI chat/.test(a.notes || '');
    const ids = group.get(key(a)), ref = leadReferral(store.booking_attempts.filter(x => ids.includes(x.id)));
    const refTag = ref ? `Referral · ${ref.by ? (ref.by.company || ref.by.first_name || 'link') : 'link'} · ` : '';
    cards.push({ kind: 'lead', id: a.id, stage, at: a.last_seen_at, name: leadName(a), vehicle: leadVehicle(a), service: a.service || 'Website lead',
      value: leadValue(a), tag: refTag + (fromChat ? 'AI chat' : a.last_event === 'submit_clicked' ? 'Quote request' : 'Booking started') + (n > 1 ? ` · ${n} visits` : ''), raw: a });
  }
  for (const q of store.quotes) {
    const stage = quoteStage(q);
    if ((stage === 'lost' || stage === 'won') && !recent(q.updated_at || q.created_at)) continue;
    const c = customerOf(q);
    cards.push({ kind: 'quote', id: q.id, stage, at: q.updated_at || q.created_at, name: fullName(c), vehicle: vehicleOf(q), service: q.service,
      value: Number(q.accepted_amount || q.amount) || 0, tag: (QUOTE_STATUS[q.status] || [q.status])[0], raw: q });
  }
  return cards.sort((x, y) => String(y.at).localeCompare(String(x.at)));
}
export const openLeadCount = () => pipelineCards().filter(c => c.stage === 'new' || (c.kind === 'quote' && c.raw.status === 'pending_review')).length;

export default {
  render(el) {
    const draw = () => {
      const cards = pipelineCards();
      el.innerHTML = `<div class="board-wrap">
        <div class="board-bar"><p class="muted">Drag cards between stages. Leads come in automatically from the website booking form, instant quote and AI chat.</p>
          <button class="btn ghost sm" data-newq>${icon('plus')}New quote</button></div>
        <div class="board" data-hscroll>${STAGES.map(s => {
          const list = cards.filter(c => c.stage === s.id), total = list.reduce((t, c) => t + c.value, 0);
          return `<section class="col" data-drop="${s.id}"><header><span class="col-dot st-${s.id}"></span><b>${s.label}</b><em>${list.length}</em><small>${total ? money(total) : s.hint}</small></header>
            <div class="col-list">${list.map(card).join('') || `<p class="col-empty">Nothing here</p>`}</div></section>`;
        }).join('')}</div></div>`;
      el.querySelector('[data-newq]').onclick = () => newQuoteSheet();
      el.querySelectorAll('[data-card]').forEach(n => n.addEventListener('click', () => {
        if (n.dataset.dragged) return;
        const [kind, id] = n.dataset.card.split(':');
        if (kind === 'quote') openQuote(id); else openLead(id);
      }));
      draggable(el, { item: '[data-card]', onDrop: (n, stage) => moveCard(n.dataset.card, stage), canDrop: (n, stage) => n.dataset.stage !== stage });
    };
    draw();
    return onChange(draw);
  }
};

function card(c) {
  return `<article class="card-lead" data-card="${c.kind}:${c.id}" data-stage="${c.stage}" tabindex="0">
    <div class="cl-top"><b>${esc(c.name)}</b>${c.value ? `<span class="cl-val">${money(c.value)}</span>` : ''}</div>
    <p>${esc(c.service)}</p>${c.vehicle ? `<p class="muted">${icon('car')}${esc(c.vehicle)}</p>` : ''}
    <div class="cl-foot"><span class="tag ${c.kind === 'quote' ? 'tag-q' : c.tag.startsWith('Referral') ? 'tag-ref' : c.tag.startsWith('AI chat') ? 'tag-ai' : ''}">${esc(c.kind === 'quote' ? quoteNo(c.raw) + ' · ' + c.tag : c.tag)}</span><time>${ago(c.at)}</time></div>
  </article>`;
}

async function moveCard(key, stage) {
  const [kind, id] = key.split(':');
  if (kind === 'lead') {
    const a = store.booking_attempts.find(x => x.id === id); if (!a) return;
    if (stage === 'quoted') return newQuoteSheet({ lead: a, onSaved: () => setLeadStage(a, 'quoted') });
    if (stage === 'won') return newAppointmentSheet({ prefill: leadPrefill(a), onSaved: () => { setLeadStage(a, 'won'); toast('Booked and moved to Booked'); } });
    await busy(null, () => setLeadStage(a, stage), `Moved to ${STAGES.find(s => s.id === stage).label}`);
  } else {
    const q = store.quotes.find(x => x.id === id); if (!q) return;
    if (stage === 'lost') {
      if (!await confirmBox('Mark this quote as declined?', { ok: 'Mark lost', danger: true })) return;
      return busy(null, async () => { await rpc('owner_decline_quote', { p_quote_id: q.id }); await refetch('quotes', q.id); }, 'Quote marked lost');
    }
    if (stage === 'won') return newAppointmentSheet({ quote: q });
    if (stage === 'quoted') return busy(null, () => update('quotes', q.id, { status: q.sent_at ? 'sent' : 'pending_review', declined_at: null, updated_at: new Date().toISOString() }), 'Quote reopened');
    toast('Quotes start in Quoted. Drag a lead card instead.', 'err');
  }
}

const leadPrefill = a => ({ first_name: a.first_name, last_name: a.last_name, phone: a.phone, email: a.email, vehicle_year: a.vehicle_year, vehicle_make: a.vehicle_make,
  vehicle_model: a.vehicle_model, vehicle_type: a.vehicle_type, service: a.service, tint_package: a.tint_package, preferred_shade: a.preferred_shade,
  appointment_date: a.appointment_date, appointment_time: a.appointment_time, windshield: a.windshield, notes: a.notes, quoted_price: leadValue(a) || null });

export function openLead(id) {
  const a = store.booking_attempts.find(x => x.id === id); if (!a) return;
  const stage = leadStage(a), hist = store.crm_activity.filter(x => x.activity_type === 'lead_stage' && x.description.includes('attempt:' + a.id));
  const same = x => (String(x.phone || '').replace(/\D/g, '').slice(-10) && String(x.phone || '').replace(/\D/g, '').slice(-10) === String(a.phone || '').replace(/\D/g, '').slice(-10)) || (x.email && String(x.email).toLowerCase().trim() === String(a.email || '').toLowerCase().trim());
  const ref = leadReferral([a, ...store.booking_attempts.filter(x => x.id !== a.id && same(x))]);
  const row = (k, v) => v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : '';
  const s = sheet({ title: leadName(a), sub: `${badge(STAGES.find(x => x.id === stage)?.label || stage, stage === 'lost' ? 'muted' : 'blue')} <span class="muted">${ago(a.last_seen_at)}</span>`, body: `
    <div class="quick">${a.phone ? `<a class="quick-btn" href="${telHref(a.phone)}">${icon('phone')}Call</a><a class="quick-btn" href="${smsHref(a.phone, `Hi ${a.first_name || ''}, this is EM Tinting following up on your ${a.service || 'request'}.`)}">${icon('message')}Text</a>` : ''}
      ${a.email ? `<a class="quick-btn" href="mailto:${esc(a.email)}">${icon('mail')}Email</a>` : ''}</div>
    <dl class="kv">
      ${row('Phone', esc(phoneFmt(a.phone)))}${row('Email', esc(a.email))}
      ${row('Vehicle', esc([leadVehicle(a), a.vehicle_type].filter(Boolean).join(' · ')))}
      ${row('Wants', esc([a.service, a.tint_coverage, a.tint_package, a.preferred_shade && a.preferred_shade + ' shade', a.windshield && 'windshield', a.eyebrow && 'eyebrow'].filter(Boolean).join(' · ')))}
      ${row('Preferred time', a.appointment_date ? esc(dateLabel(a.appointment_date) + ' ' + timeLabel(a.appointment_time)) : '')}
      ${row('Est. value', leadValue(a) ? money(leadValue(a)) : '')}
      ${row('Notes', a.notes ? `<span class="pre">${esc(String(a.notes).replace(/\\n/g, '\n'))}</span>` : '')}
      ${row('Referred by', ref ? (ref.by ? `<button class="link-btn" type="button" data-refby="${ref.by.id}">${esc(fullName(ref.by))}${ref.by.company ? ' · ' + esc(ref.by.company) : ''}</button>` : `Referral link <code>${esc(ref.code)}</code> (no matching customer)`) : '')}
      ${row('From page', a.page_url ? esc(a.page_url.replace(/^https?:\/\/(www\.)?/, '')) : '')}
      ${row('Activity', `${a.interaction_count} interactions · first seen ${ago(a.first_seen_at)}`)}
    </dl>
    <div class="action-grid">
      <button class="act primary" data-a="book">${icon('calendar')}<span>Book appointment</span></button>
      <button class="act" data-a="quote">${icon('quote')}<span>Create quote</span></button>
      ${stage !== 'contacted' ? `<button class="act" data-a="contacted">${icon('check')}<span>Mark contacted</span></button>` : ''}
      ${stage !== 'lost' ? `<button class="act" data-a="lost">${icon('x')}<span>Mark lost</span></button>` : `<button class="act" data-a="new">${icon('refresh')}<span>Reopen</span></button>`}
    </div>
    ${hist.length ? `<h3 class="sec-title">History</h3><ol class="timeline">${hist.map(h => `<li><time>${ago(h.created_at)}</time><span>Moved to ${esc((h.description.match(/stage:(\w+)/) || [])[1] || '')}${esc((h.description.split(' · ')[1] || '') ? ' · ' + h.description.split(' · ')[1] : '')}</span></li>`).join('')}</ol>` : ''}` });
  const rb = s.$('[data-refby]'); if (rb) rb.onclick = () => { s.close(); setTimeout(() => import('./customers.js').then(m => m.openCustomer(rb.dataset.refby)), 270); };
  s.$('[data-a=book]').onclick = () => { s.close(); newAppointmentSheet({ prefill: leadPrefill(a), onSaved: () => setLeadStage(a, 'won') }); };
  s.$('[data-a=quote]').onclick = () => { s.close(); newQuoteSheet({ lead: a, onSaved: () => setLeadStage(a, 'quoted') }); };
  for (const st of ['contacted', 'lost', 'new']) { const b = s.$(`[data-a=${st}]`); if (b) b.onclick = () => busy(b, async () => { await setLeadStage(a, st); s.close(); }, 'Lead updated'); }
}
