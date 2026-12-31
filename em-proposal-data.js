// Shared by the CRM proposal builder (/crm-pro/) and the customer proposal page (/proposal).
// Film figures are HITEK's published ratings at the 5% shade (the same numbers used on /window-tint).
// A proposal travels inside its link (#p=...), compressed, so the customer page needs no database access.

export const GROUPS = ['Window Tint', 'Paint Protection Film', 'Ceramic Coating', 'Paint Correction', 'Add-ons'];

export const COVERAGES = {
  'Window Tint': ['2 Front Windows', 'All Side & Rear Windows', 'Full Windshield', 'Windshield Sun Strip', 'Panoramic Sunroof'],
  'Paint Protection Film': ['Full Front', 'Track Package', 'Full Body', 'Partial Front', 'Door Cups & Edges'],
  'Ceramic Coating': ['Full Exterior', 'Exterior + Wheels', 'Exterior + Glass'],
  'Paint Correction': ['One-Step Polish', 'Two-Step Correction'],
  'Add-ons': ['Whole vehicle']
};

const TINT_SPECS = (ir, tser, shades) => [['Infrared (heat) rejection', `Up to ${ir}%`], ['Total solar energy rejected', `Up to ${tser}%`], ['UV rejection', '99%'], ['Shades', shades]];
export const PRODUCTS = [
  { key: 'carbon', group: 'Window Tint', name: 'HITEK Carbon IR', sub: 'Carbon nanoparticle film', ir: 62, uv: 99, film: 'HITEK Carbon', svc: 'Window Tint',
    bullets: ['Clean, dark look and real privacy', 'Non-metal: no phone, GPS or toll-tag interference', 'Neutral black tone'], specs: TINT_SPECS(62, 61, '5, 15, 20, 35, 40, 50%') },
  { key: 'ceramic-ir', group: 'Window Tint', name: 'HITEK Ceramic IR', sub: 'IR-rejecting ceramic film', ir: 75, uv: 99, film: 'HITEK Ceramic IR', svc: 'Window Tint',
    bullets: ['Noticeably cooler cabin in Texas sun', 'Strong heat rejection at every shade', 'Non-metal, neutral tone'], specs: TINT_SPECS(75, 65, '5, 15, 20, 35, 40, 50, 70%') },
  { key: 'ceramic-plus', group: 'Window Tint', name: 'HITEK Ceramic Plus', sub: 'Premium nano-ceramic film', ir: 90, uv: 99, film: 'HITEK Ceramic Plus', svc: 'Window Tint',
    bullets: ['Our highest heat rejection', 'Up to 90% IR even in lighter shades', 'Color-stable finish'], specs: TINT_SPECS(90, 69, '5, 20, 35, 50%') },
  { key: 'ppf-clear', group: 'Paint Protection Film', name: 'HITEK Clear PPF', sub: 'Clear paint protection film', svc: 'Paint Protection Film (PPF)',
    bullets: ['Helps stop rock chips and road debris', 'Clear, glossy finish that keeps the factory look', 'Professionally wrapped edges'], specs: [] },
  { key: 'ppf-color', group: 'Paint Protection Film', name: 'Colored PPF', sub: 'Gloss, satin or matte color-change film', svc: 'Paint Protection Film (PPF)',
    bullets: ['New color with paint protection underneath', 'Gloss, satin or matte finishes', 'Removable: the original paint stays protected'], specs: [] },
  { key: 'coating', group: 'Ceramic Coating', name: 'Ceramic Coating', sub: 'Paint prep + protective coating', svc: 'Ceramic Coating',
    bullets: ['Deeper gloss', 'Water beads off for easier washing', 'Paint is prepped before the coating goes on'], specs: [] },
  { key: 'correction', group: 'Paint Correction', name: 'Paint Correction', sub: 'Machine polish to remove swirls', svc: 'Paint Correction',
    bullets: ['Reduces swirls and light scratches', 'Restores clarity and gloss', 'Recommended before PPF or coating'], specs: [] },
  { key: 'removal', group: 'Add-ons', name: 'Old Tint Removal', sub: 'Remove old film and clean the glass', svc: 'Window Tint', bullets: ['Old film and adhesive removed', 'Glass cleaned before new film'], specs: [] },
  { key: 'custom', group: 'Add-ons', name: 'Custom service', sub: '', svc: 'Multiple Services', bullets: [], specs: [] }
];
export const product = key => PRODUCTS.find(p => p.key === key) || PRODUCTS[PRODUCTS.length - 1];

export const DEFAULT_INTRO = 'Thank you, {name}, for considering EM Tinting for your {vehicle}. I put together a few options for you below. Tap Add to Quote on the ones you like, then book your appointment right from this page. Questions? Call or text me anytime.';
export const fillIntro = (t, p) => String(t || '').replace(/\{name\}/g, (p.c || '').split(' ')[0] || 'there').replace(/\{vehicle\}/g, p.v || 'vehicle');

// final price of a solution: the discounted price when it is lower than the regular price
export const finalPrice = o => (Number(o.dp) > 0 && Number(o.dp) < Number(o.pr) ? Number(o.dp) : Number(o.pr) || 0);

/** p = { n:quote no, c:customer, v:vehicle, vt:vehicle type, sp:{n,ph,em}, intro, vid, valid:'YYYY-MM-DD', multi:bool, d:'YYYY-MM-DD',
 *        o:[{ k:product key, cv:coverage, n:name, pr:price, dp:discounted, inc:[...], b:badge, w:warranty, r:recommended, pop:most popular }] } */
const b64u = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = s => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/')); const out = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i); return out; };
async function pipe(bytes, stream) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer()); }

export async function encodeProposal(p) {
  const raw = new TextEncoder().encode(JSON.stringify(p));
  if (typeof CompressionStream === 'function') { try { return 'z' + b64u(await pipe(raw, new CompressionStream('deflate-raw'))); } catch (e) { /* fall through */ } }
  return 'j' + b64u(raw);
}
export async function decodeProposal(s) {
  s = String(s || ''); const kind = s[0], bytes = unb64u(s.slice(1));
  const raw = kind === 'z' ? await pipe(bytes, new DecompressionStream('deflate-raw')) : bytes;
  return JSON.parse(new TextDecoder().decode(raw));
}
export const PROPOSAL_ORIGIN = 'https://emtinting.com';
export async function proposalUrl(p, origin = PROPOSAL_ORIGIN) { return `${origin}/proposal#p=${await encodeProposal(p)}`; }
// short link (emtinting.com/p/?<code>): the payload is saved in Supabase (proposal_links) and the /p/ page looks it up
export const shortProposalUrl = (code, origin = PROPOSAL_ORIGIN) => `${origin}/p/?${code}`;

// YouTube: keep only a video id (never raw embed HTML)
export const youtubeId = s => { const m = String(s || '').match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/); return m ? m[1] : ''; };
