// Shared form pieces: customer picker, vehicle fields, service list.
import { store, esc, fullName, phoneFmt, insert, icon, nul } from './core.js';

const MAKES = ['Acura', 'Audi', 'BMW', 'Buick', 'Cadillac', 'Chevrolet', 'Chrysler', 'Dodge', 'Ferrari', 'Ford', 'Genesis', 'GMC', 'Honda', 'Hyundai', 'Infiniti', 'Jaguar', 'Jeep', 'Kia', 'Lamborghini', 'Land Rover', 'Lexus', 'Lincoln', 'Lucid', 'Maserati', 'Mazda', 'McLaren', 'Mercedes-Benz', 'Mini', 'Mitsubishi', 'Nissan', 'Porsche', 'Ram', 'Rivian', 'Rolls-Royce', 'Subaru', 'Tesla', 'Toyota', 'Volkswagen', 'Volvo'];
export const VEHICLE_TYPES = ['Sedan', 'Coupe', 'SUV', 'Pickup Truck'];
export const FILMS = ['Carbon', 'Ceramic IR', 'Ceramic Plus'];

export function serviceNames() {
  const names = new Set(store.service_catalog.filter(s => s.active !== false && !String(s.name).startsWith('Architectural · ')).map(s => s.name));
  ['Window Tint', 'Paint Protection Film (PPF)', 'Colored PPF', 'Ceramic Coating', 'Paint Correction', 'Tint Removal'].forEach(n => names.add(n));
  return [...names];
}

export const vehicleFields = (r = {}, { vin = true } = {}) => `
  <div class="grid-3">
    <label class="field"><span>Year</span><input name="vehicle_year" inputmode="numeric" maxlength="4" value="${esc(r.vehicle_year || '')}" placeholder="2024"></label>
    <label class="field"><span>Make</span><input name="vehicle_make" list="emx-makes" value="${esc(r.vehicle_make || '')}" placeholder="Tesla"></label>
    <label class="field"><span>Model</span><input name="vehicle_model" value="${esc(r.vehicle_model || '')}" placeholder="Model Y"></label>
  </div>
  <datalist id="emx-makes">${MAKES.map(m => `<option value="${m}">`).join('')}</datalist>
  <div class="grid-3">
    <label class="field"><span>Type</span><select name="vehicle_type"><option value="">—</option>${VEHICLE_TYPES.map(t => `<option${r.vehicle_type === t ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
    <label class="field"><span>Color</span><input name="vehicle_color" value="${esc(r.vehicle_color || '')}" placeholder="Black"></label>
    ${vin ? `<label class="field"><span>VIN</span><input name="vin" maxlength="17" autocapitalize="characters" value="${esc(r.vin || '')}"></label>` : '<span></span>'}
  </div>`;

// customer picker: search existing customers or add a new one inline. Call .resolve() to get a customer id.
export function customerPicker(host, { selected = null, prefill = {} } = {}) {
  host.innerHTML = `<div class="picker">
    <label class="field"><span>Customer</span>
      <div class="picker-box"><input class="picker-q" placeholder="Search name or phone…" autocomplete="off"><button type="button" class="btn ghost sm picker-new">${icon('plus')}New</button></div></label>
    <div class="picker-list" hidden></div>
    <div class="picker-chosen" hidden></div>
    <div class="picker-form" hidden>
      <div class="grid-2"><label class="field"><span>First name *</span><input data-c="first_name" value="${esc(prefill.first_name || '')}"></label>
        <label class="field"><span>Last name</span><input data-c="last_name" value="${esc(prefill.last_name || '')}"></label></div>
      <div class="grid-2"><label class="field"><span>Mobile *</span><input data-c="phone" type="tel" value="${esc(prefill.phone || '')}"></label>
        <label class="field"><span>Email</span><input data-c="email" type="email" value="${esc(prefill.email || '')}"></label></div>
    </div></div>`;
  const q = host.querySelector('.picker-q'), list = host.querySelector('.picker-list'), chosen = host.querySelector('.picker-chosen'), form = host.querySelector('.picker-form');
  let id = selected, mode = selected ? 'chosen' : 'search';
  const digits = v => String(v || '').replace(/\D/g, '');
  const show = () => {
    const c = id && store.customers.find(x => x.id === id);
    chosen.hidden = mode !== 'chosen'; form.hidden = mode !== 'new'; q.closest('.field').hidden = mode === 'chosen';
    if (c && mode === 'chosen') chosen.innerHTML = `<div class="chip-card"><span class="avatar">${esc(fullName(c)[0] || '?')}</span><span><b>${esc(fullName(c))}</b><small>${esc(phoneFmt(c.phone))}${c.email ? ' · ' + esc(c.email) : ''}</small></span><button type="button" class="btn ghost sm">Change</button></div>`;
  };
  const search = () => {
    const t = q.value.trim().toLowerCase();
    if (!t) { list.hidden = true; return; }
    const hits = store.customers.filter(c => (fullName(c) + ' ' + (c.email || '')).toLowerCase().includes(t) || (digits(t).length >= 3 && digits(c.phone).includes(digits(t)))).slice(0, 6);
    list.hidden = false;
    list.innerHTML = hits.map(c => `<button type="button" data-id="${c.id}"><b>${esc(fullName(c))}</b><small>${esc(phoneFmt(c.phone))}</small></button>`).join('')
      + `<button type="button" data-new class="picker-add">${icon('plus')} Add “${esc(q.value.trim())}” as a new customer</button>`;
  };
  q.addEventListener('input', search);
  list.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.id) { id = b.dataset.id; mode = 'chosen'; }
    else { mode = 'new'; const parts = q.value.trim().split(/\s+/); const isPhone = digits(q.value).length >= 7;
      form.querySelector('[data-c=first_name]').value = isPhone ? '' : parts[0] || ''; form.querySelector('[data-c=last_name]').value = isPhone ? '' : parts.slice(1).join(' ');
      if (isPhone) form.querySelector('[data-c=phone]').value = q.value.trim(); }
    list.hidden = true; show();
  });
  chosen.addEventListener('click', e => { if (e.target.closest('button')) { mode = 'search'; id = null; q.value = ''; show(); q.focus(); } });
  host.querySelector('.picker-new').onclick = () => { mode = 'new'; list.hidden = true; show(); form.querySelector('[data-c=first_name]').focus(); };
  if (!selected && (prefill.first_name || prefill.phone)) {
    const match = store.customers.find(c => digits(prefill.phone).length >= 10 && digits(c.phone).endsWith(digits(prefill.phone).slice(-10)));
    if (match) { id = match.id; mode = 'chosen'; } else mode = 'new';
  }
  show();
  return {
    get id() { return id; },
    async resolve() {
      if (mode === 'chosen' && id) return id;
      if (mode !== 'new') throw new Error('Choose a customer or add a new one.');
      const v = k => form.querySelector(`[data-c=${k}]`).value.trim();
      if (!v('first_name')) throw new Error('Enter the customer’s first name.');
      if (digits(v('phone')).length < 10) throw new Error('Enter a 10-digit mobile number.');
      const dup = store.customers.find(c => digits(c.phone).endsWith(digits(v('phone')).slice(-10)));
      if (dup) { id = dup.id; mode = 'chosen'; show(); return id; }
      const c = await insert('customers', { first_name: v('first_name'), last_name: v('last_name'), phone: v('phone'), email: nul(v('email')), lead_source: 'CRM' });
      id = c.id; mode = 'chosen'; show(); return id;
    }
  };
}
