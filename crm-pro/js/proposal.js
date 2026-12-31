// Vehicle proposals: build options (product + coverage + price/discount + what's included), preview the customer page,
// then text or email the link. The proposal itself is saved on existing tables: quote + quote_options (save_multi_option_quote)
// plus the full builder state as a crm_activity row ("proposal"). The customer page (emtinting.com/proposal) reads it from the link.
import { db, store, byId, esc, icon, money, fullName, customerOf, vehicleOf, sheet, toast, busy, insert, update, rpc, refetch, settings, nul, logActivity,
  ymd, addDays, todayYmd, phoneFmt, smsHref, quoteNo, formData } from './core.js';
import { customerPicker, vehicleFields } from './forms.js';
import { PRODUCTS, GROUPS, COVERAGES, product, DEFAULT_INTRO, finalPrice, proposalUrl, shortProposalUrl, youtubeId } from '../../em-proposal-data.js';
import { refFromUrl } from './growth.js';

const lsGet = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } };
const OTHER = '__other';
// tint_pricing rows are keyed by the website's coverage + film names
const PRICE_COV = { '2 Front Windows': 'Front 2 Doors', 'All Side & Rear Windows': 'Full Vehicle', 'Full Windshield': 'Windshield Only' };
const PRICE_FILM = { carbon: 'Carbon', 'ceramic-ir': 'Ceramic IR', 'ceramic-plus': 'Ceramic Plus' };
function suggest(key, cov, type) {
  if (key === 'removal') { const r = store.tint_pricing.find(p => p.active !== false && p.vehicle_type === type && p.coverage === 'Tint Removal'); return r ? Number(r.price) : null; }
  if (!PRICE_FILM[key] || !PRICE_COV[cov] || !type) return null;
  const r = store.tint_pricing.find(p => p.active !== false && p.vehicle_type === type && p.coverage === PRICE_COV[cov] && p.film_package === PRICE_FILM[key]);
  return r ? Number(r.price) : null;
}

export function proposalFor(quoteId) {
  const row = store.crm_activity.filter(a => a.activity_type === 'proposal' && String(a.description).startsWith('quote:' + quoteId + ' '))
    .sort((a, b) => String(b.created_at).localeCompare(a.created_at))[0];
  if (!row) return null;
  try { return JSON.parse(row.description.slice(row.description.indexOf(' ') + 1)); } catch (e) { return null; }
}

const productSelect = k => `<select data-k="k">${GROUPS.map(g => `<optgroup label="${esc(g)}">${PRODUCTS.filter(p => p.group === g).map(p => `<option value="${p.key}"${p.key === k ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</optgroup>`).join('')}</select>`;
const coverageSelect = (k, cv) => { const list = COVERAGES[product(k).group] || []; const other = cv && !list.includes(cv);
  return `<select data-k="cvsel"><option value="">— none —</option>${list.map(c => `<option${c === cv ? ' selected' : ''}>${esc(c)}</option>`).join('')}<option value="${OTHER}"${other ? ' selected' : ''}>Other — type it…</option></select>
    <input data-k="cvtxt" placeholder="Describe the coverage" value="${esc(other ? cv : '')}"${other ? '' : ' hidden'}>`; };

const solRow = (o = {}) => { const k = o.k || 'ceramic-ir', pr = product(k);
  return `<div class="psol">
  <div class="psol-head"><b>Solution</b><label class="check sm"><input type="radio" name="pop" ${o.pop ? 'checked' : ''}><span>Most popular</span></label>
    <button type="button" class="btn ghost sm danger-text" data-rm>${icon('trash')}Delete</button></div>
  <div class="psol-card">
    <div class="grid-2"><label class="field"><span>Product <small class="muted">(meters &amp; specs)</small></span>${productSelect(k)}</label>
      <label class="field"><span>Coverage</span>${coverageSelect(k, o.cv ?? (COVERAGES[pr.group] || [])[pr.group === 'Window Tint' ? 1 : 0] ?? '')}</label></div>
    <div class="grid-2"><label class="field"><span>Badge <small class="muted">(optional)</small></span><input data-k="b" value="${esc(o.b || '')}" placeholder="e.g. Best value"></label>
      <label class="field"><span>Warranty line <small class="muted">(optional)</small></span><input data-k="w" value="${esc(o.w || '')}" placeholder="e.g. Lifetime warranty"></label></div>
    <label class="check"><input type="checkbox" data-k="r" ${o.r ? 'checked' : ''}><span>Recommended — already selected when the customer opens the proposal</span></label>
  </div>
  <div class="grid-3 psol-price"><label class="field"><span>Solution name</span><input data-k="n" value="${esc(o.n || pr.name)}"></label>
    <label class="field"><span>Price *</span><input data-k="pr" type="number" min="0" step="1" inputmode="decimal" value="${esc(o.pr ?? '')}"${o.pr ? ' data-touched="1"' : ''}></label>
    <label class="field"><span>Discounted price <small class="muted">(optional)</small></span><input data-k="dp" type="number" min="0" step="1" inputmode="decimal" value="${esc(o.dp ?? '')}"></label></div>
  <label class="field"><span>What&rsquo;s included — one per line <small class="muted">(blank uses the product&rsquo;s standard points)</small></span>
    <textarea data-k="inc" rows="3" placeholder="${esc(pr.bullets.join('\n'))}">${esc((o.inc || []).join('\n'))}</textarea></label>
</div>`; };

/** Build or edit a vehicle proposal. Opens the preview when saved. */
export function proposalSheet({ quoteId = null, customerId = null, lead = null, onSaved } = {}) {
  const existing = quoteId && byId('quotes', quoteId);
  const saved = existing && proposalFor(quoteId);
  const st = settings();
  const veh = existing ? existing : lead ? { vehicle_year: lead.vehicle_year, vehicle_make: lead.vehicle_make, vehicle_model: lead.vehicle_model, vehicle_type: lead.vehicle_type } : {};
  const pre = lead ? { first_name: lead.first_name, last_name: lead.last_name, phone: lead.phone, email: lead.email } : {};
  const sp = saved?.sp || { n: lsGet('emx_sp_name', ''), ph: lsGet('emx_sp_phone', st.business_phone || ''), em: lsGet('emx_sp_email', st.business_email || '') };
  const FILM_KEY = { 'HITEK Carbon': 'carbon', Carbon: 'carbon', 'HITEK Ceramic IR': 'ceramic-ir', 'Ceramic IR': 'ceramic-ir', 'HITEK Ceramic Plus': 'ceramic-plus', 'Ceramic Plus': 'ceramic-plus' };
  const fromOpts = existing && !saved ? store.quote_options.filter(x => x.quote_id === existing.id).sort((a, b) => a.sort_order - b.sort_order)
    .map(x => ({ k: FILM_KEY[x.film_package] || (/ppf|paint prot/i.test(x.film_package + x.service) ? 'ppf-clear' : 'custom'), n: x.title && !/^Option \d+$/.test(x.title) ? x.title : (FILM_KEY[x.film_package] ? product(FILM_KEY[x.film_package]).name : x.film_package || x.service),
      cv: /front/i.test(x.service || '') ? '2 Front Windows' : /full|all/i.test(x.service || '') ? 'All Side & Rear Windows' : /windshield/i.test(x.service || '') ? 'Full Windshield' : '', pr: Number(x.amount) || '', r: !!x.recommended })) : [];
  const leadFilm = lead && FILM_KEY[lead.tint_package];
  const sols = saved?.o?.length ? saved.o : fromOpts.length ? fromOpts : leadFilm ? [{ k: leadFilm, r: true }] : [{ k: 'carbon' }, { k: 'ceramic-ir', pop: true, r: true }, { k: 'ceramic-plus' }];
  const s = sheet({ title: existing ? `Edit proposal ${quoteNo(existing)}` : 'New proposal', wide: true, body: `<form id="pf" class="stack" autocomplete="off">
    <section class="pbox"><h3>Customer</h3><div id="pcp"></div></section>
    <section class="pbox"><h3>Vehicle</h3>${vehicleFields(veh, { vin: false })}<p class="hint">Vehicle type fills tint prices from your price list.</p></section>
    <section class="pbox"><h3>Your message</h3>
      <div class="grid-3"><label class="field"><span>Salesperson <small class="muted">(signs the proposal)</small></span><input name="sp_n" value="${esc(sp.n)}" placeholder="Your name"></label>
        <label class="field"><span>Call / text number</span><input name="sp_ph" type="tel" value="${esc(sp.ph)}"></label>
        <label class="field"><span>Email</span><input name="sp_em" type="email" value="${esc(sp.em)}"></label></div>
      <label class="field"><span>Intro / top notes</span><textarea name="intro" rows="4">${esc(saved?.intro ?? lsGet('emx_intro', DEFAULT_INTRO))}</textarea></label>
      <p class="hint">{name} becomes the customer&rsquo;s first name and {vehicle} the vehicle.</p>
      <label class="field"><span>YouTube video <small class="muted">(optional, plays under the intro)</small></span><input name="vid" value="${esc(saved?.vid || '')}" placeholder="https://youtu.be/…"></label></section>
    <section class="pbox"><h3>Solutions</h3>
      <div class="grid-2"><label class="field"><span>Valid until</span><input name="valid" type="date" value="${esc(saved?.valid || existing?.valid_until || ymd(addDays(new Date(), 14)))}"></label>
        <label class="check" style="align-self:end"><input type="checkbox" name="multi" ${saved ? (saved.multi ? 'checked' : '') : 'checked'}><span>Allow the customer to pick several solutions together</span></label></div>
      <div id="sols">${sols.map(solRow).join('')}</div>
      <button type="button" class="btn ghost" data-add>${icon('plus')}Add new solution</button>
      <p class="hint">The same service with different coverages (2 front windows, all sides &amp; rear) can be picked together. Two films for the same coverage replace each other when the customer picks one.</p></section>
  </form>`, foot: '<button class="btn ghost" data-x>Cancel</button><button class="btn ghost" data-save>Save</button><button class="btn primary" data-prev>Save &amp; preview</button>' });
  const picker = customerPicker(s.$('#pcp'), { selected: existing?.customer_id || customerId, prefill: pre });
  const form = s.$('#pf'), solsEl = s.$('#sols');
  const priceIt = row => { const amt = row.querySelector('[data-k=pr]'); if (amt.dataset.touched) return;
    const p = suggest(row.querySelector('[data-k=k]').value, coverageOf(row), form.vehicle_type.value); if (p != null) amt.value = p; };
  const coverageOf = row => { const v = row.querySelector('[data-k=cvsel]').value; return v === OTHER ? row.querySelector('[data-k=cvtxt]').value.trim() : v; };
  solsEl.addEventListener('change', e => {
    const row = e.target.closest('.psol'); if (!row) return; const k = e.target.dataset.k;
    if (k === 'k') { // new product: reset coverage list, name and included points
      const pr = product(e.target.value), wrap = row.querySelector('[data-k=cvsel]').parentElement;
      wrap.querySelectorAll('select,input').forEach(x => x.remove());
      wrap.insertAdjacentHTML('beforeend', coverageSelect(pr.key, (COVERAGES[pr.group] || [])[pr.group === 'Window Tint' ? 1 : 0] || ''));
      const nm = row.querySelector('[data-k=n]'); if (!nm.dataset.touched) nm.value = pr.key === 'custom' ? '' : pr.name;
      row.querySelector('[data-k=inc]').placeholder = pr.bullets.join('\n');
    }
    if (k === 'cvsel') row.querySelector('[data-k=cvtxt]').hidden = e.target.value !== OTHER;
    if (k !== 'pr' && k !== 'dp') priceIt(row);
  });
  solsEl.addEventListener('input', e => { if (['pr', 'n'].includes(e.target.dataset.k)) e.target.dataset.touched = 1; });
  solsEl.addEventListener('click', e => { if (e.target.closest('[data-rm]')) { if (solsEl.children.length > 1) e.target.closest('.psol').remove(); else toast('A proposal needs at least one solution.', 'err'); number(); } });
  form.vehicle_type.addEventListener('change', () => solsEl.querySelectorAll('.psol').forEach(priceIt));
  const number = () => solsEl.querySelectorAll('.psol').forEach((r, i) => { r.querySelector('.psol-head b').textContent = `Solution #${i + 1}`; });
  s.$('[data-add]').onclick = () => { const last = solsEl.lastElementChild; solsEl.insertAdjacentHTML('beforeend', solRow({ k: last?.querySelector('[data-k=k]').value || 'ceramic-ir', cv: last ? coverageOf(last) : undefined }));
    priceIt(solsEl.lastElementChild); number(); solsEl.lastElementChild.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };
  solsEl.querySelectorAll('.psol').forEach(priceIt); number();
  s.$('[data-x]').onclick = () => s.close();

  const save = async () => {
    const f = formData(form);
    const o = [...solsEl.querySelectorAll('.psol')].map(r => { const q = k => r.querySelector(`[data-k=${k}]`);
      return { k: q('k').value, cv: coverageOf(r), n: q('n').value.trim() || product(q('k').value).name, pr: Number(q('pr').value) || 0, dp: Number(q('dp').value) || 0,
        inc: q('inc').value.split('\n').map(x => x.trim()).filter(Boolean), b: q('b').value.trim(), w: q('w').value.trim(), r: q('r').checked, pop: r.querySelector('[name=pop]').checked }; });
    if (o.some(x => x.pr <= 0)) throw new Error('Enter a price for every solution.');
    if (o.some(x => x.dp && x.dp >= x.pr)) throw new Error('A discounted price must be lower than the regular price.');
    if (!f.multi && o.filter(x => x.r).length > 1) throw new Error('Only one solution can be recommended when the customer picks one.');
    if (f.vid && !youtubeId(f.vid)) throw new Error('That YouTube link was not recognized. Paste a youtube.com or youtu.be link.');
    const customer_id = await picker.resolve();
    const options = o.map((x, i) => ({ sort_order: i, title: x.n, service: [product(x.k).group, x.cv].filter(Boolean).join(' · '), film_package: product(x.k).film || x.n,
      shade: null, amount: finalPrice(x), recommended: x.r }));
    let id;
    if (existing) {
      id = existing.id;
      const old = store.quote_options.filter(q => q.quote_id === id).sort((a, b) => a.sort_order - b.sort_order);
      for (let i = 0; i < Math.max(old.length, options.length); i++) {
        if (old[i] && options[i]) await update('quote_options', old[i].id, options[i]);
        else if (options[i]) await insert('quote_options', { quote_id: id, ...options[i] });
        else { const { error } = await db.from('quote_options').delete().eq('id', old[i].id); if (error) throw new Error(error.message); store.quote_options = store.quote_options.filter(q => q.id !== old[i].id); }
      }
    } else {
      id = await rpc('save_multi_option_quote', { p_customer_id: customer_id, p_notes: null, p_options: options.slice(0, 3) });
      for (let i = 3; i < options.length; i++) await insert('quote_options', { quote_id: id, ...options[i] }); // options past 3 are added one by one
      await refetch('quotes', id);
      const { data } = await db.from('quote_options').select('*').eq('quote_id', id);
      for (const q of data || []) if (!store.quote_options.some(x => x.id === q.id)) store.quote_options.push(q);
    }
    const lead0 = o.find(x => x.r) || o[0], grp = product(lead0.k).group;
    await update('quotes', id, { customer_id, vehicle_year: nul(f.vehicle_year), vehicle_make: nul(f.vehicle_make), vehicle_model: nul(f.vehicle_model), vehicle_type: nul(f.vehicle_type),
      valid_until: nul(f.valid), quote_type: grp === 'Paint Protection Film' ? 'PPF' : grp === 'Window Tint' ? 'Window Tint' : grp, service: options[o.indexOf(lead0)].service,
      film_package: options[o.indexOf(lead0)].film_package, amount: finalPrice(lead0), coverage: nul(lead0.cv),
      status: existing && existing.status !== 'draft' ? existing.status : 'pending_review', updated_at: new Date().toISOString() });
    const state = { o, sp: { n: f.sp_n, ph: f.sp_ph, em: f.sp_em }, intro: f.intro, vid: f.vid, valid: f.valid, multi: !!f.multi, savedAt: new Date().toISOString() };
    await insert('crm_activity', { activity_type: 'proposal', customer_id, description: `quote:${id} ` + JSON.stringify(state) });
    lsSet('emx_sp_name', f.sp_n); lsSet('emx_sp_phone', f.sp_ph); lsSet('emx_sp_email', f.sp_em); if (f.intro) lsSet('emx_intro', f.intro);
    if (!existing) await logActivity('quote', `Proposal ${quoteNo({ id })} created (${o.length} solution${o.length > 1 ? 's' : ''})`, { customer_id });
    if (!existing && lead && refFromUrl(lead.page_url)) await rpc('owner_set_quote_lead_source', { p_quote_id: id, p_source: 'Referral' }).catch(() => {});
    if (onSaved) onSaved(id);
    return byId('quotes', id);
  };
  const go = async (e, preview) => busy(e.currentTarget, async () => { const q = await save(); s.close(); toast('Proposal saved');
    setTimeout(async () => { if (preview) proposalPreview(q.id); else { const { openQuote } = await import('./billing.js'); openQuote(q.id); } }, 270); });
  s.$('[data-save]').onclick = e => go(e, false);
  s.$('[data-prev]').onclick = e => go(e, true);
}

/** the payload the customer page renders (only what the customer should see) */
export function proposalPayload(q) {
  const p = proposalFor(q.id); if (!p) return null;
  const c = customerOf(q);
  return { n: quoteNo(q), c: fullName(c) === 'Unknown customer' ? '' : fullName(c), v: [vehicleOf(q)].filter(Boolean).join(''), vy: q.vehicle_year || '', vm: q.vehicle_make || '', vd: q.vehicle_model || '',
    sp: p.sp, intro: p.intro, vid: youtubeId(p.vid) ? p.vid : '', valid: p.valid, multi: p.multi, d: String(q.created_at || todayYmd()).slice(0, 10), o: p.o };
}

/** the link to send: a short emtinting.com/p/?code link, or the full long link if the short one can't be saved */
export async function sendableProposalUrl(q, payload) {
  const long = await proposalUrl(payload);
  try {
    const code = await rpc('create_proposal_link', { p_payload: long.slice(long.indexOf('#p=') + 3), p_quote_id: String(q.id) });
    if (/^[0-9a-f]{8}$/.test(code || '')) return shortProposalUrl(code);
  } catch (e) { console.warn('Short proposal link not saved, sending the full link', e); }
  return long;
}

/** proposal preview with Edit / Print / Open / Copy / Text / Email */
export async function proposalPreview(quoteId) {
  const q = byId('quotes', quoteId); if (!q) return toast('Quote not found', 'err');
  const payload = proposalPayload(q); if (!payload) return toast('No proposal saved for this quote.', 'err');
  const long = await proposalUrl(payload), url = await sendableProposalUrl(q, payload), c = customerOf(q), st = settings(), phone = String(c?.phone || '').replace(/\D/g, '').slice(-10);
  const local = long.replace('https://emtinting.com', location.origin);
  const s = sheet({ title: 'Proposal', wide: true, sub: `${esc(fullName(c))}${vehicleOf(q) ? ' · ' + esc(vehicleOf(q)) : ''} · ${q.sent_at ? 'sent ' + new Date(q.sent_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'not sent yet'}`,
    body: `<iframe class="prop-frame" src="${esc(local)}" title="Customer proposal preview"></iframe>`,
    foot: `<button class="btn ghost" data-a="edit">${icon('edit')}Edit</button><a class="btn ghost" data-a="print" href="${esc(local.replace('/proposal#', '/proposal?print=1#'))}" target="_blank" rel="noopener">${icon('printer')}Print / PDF</a>
      <button class="btn ghost" data-a="copy">${icon('link')}Copy link</button>
      ${phone ? `<a class="btn primary" data-a="text">${icon('message')}Text</a>` : ''}<a class="btn primary" data-a="email">${icon('send')}Email</a><button class="btn ghost" data-a="done">Done</button>` });
  const first = c?.first_name || 'there', veh = vehicleOf(q);
  const sms = `Hi ${first}, here's your EM Tinting proposal${veh ? ' for your ' + veh : ''}. Pick your options and book right from the page: ${url}\n\n${payload.sp?.n || st.business_name} · ${phoneFmt(payload.sp?.ph || st.business_phone)}`;
  const subject = `Your ${st.business_name} proposal${veh ? ' for your ' + veh : ''}`;
  const body = `Hi ${first},\n\nThank you for considering ${st.business_name}. Your proposal is ready. Choose the options you like and book your appointment right from the page:\n\n${url}\n\nAny questions, call or text me at ${phoneFmt(payload.sp?.ph || st.business_phone)}.\n\n${payload.sp?.n || ''}\n${st.business_name}`;
  const text = s.$('[data-a=text]'); if (text) text.href = smsHref(phone, sms);
  s.$('[data-a=email]').href = `mailto:${encodeURIComponent(c?.email || '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  const markSent = how => busy(null, async () => {
    if (!['accepted', 'declined'].includes(q.status)) await update('quotes', q.id, { status: 'sent', sent_at: new Date().toISOString(), updated_at: new Date().toISOString() });
    await logActivity('quote', `Proposal ${quoteNo(q)} sent by ${how}`, { customer_id: q.customer_id });
  });
  if (text) text.addEventListener('click', () => markSent('text'));
  s.$('[data-a=email]').addEventListener('click', () => { if (!c?.email) toast('No email on file — add the address in your mail app.', 'err'); markSent('email'); });
  s.$('[data-a=copy]').onclick = async () => { try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch (e) { prompt('Copy this link:', url); } };
  s.$('[data-a=edit]').onclick = () => { s.close(); setTimeout(() => proposalSheet({ quoteId: q.id }), 270); };
  s.$('[data-a=done]').onclick = () => s.close();
}
