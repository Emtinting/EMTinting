/**
 * EM Tinting website sales assistant - Cloudflare Worker.
 *
 * GET  /health -> { ok, ready }   (ready = API key configured; the site only shows the chat when ready)
 * POST /chat  { messages: [{role:'user'|'assistant', content:string}, ...], page?: string }
 *   -> 200 { reply: string, lead: object|null }
 *
 * Secrets / variables (Cloudflare dashboard -> Worker -> Settings -> Variables and Secrets):
 *   ANTHROPIC_API_KEY  (Secret, required)  Claude API key from console.anthropic.com
 *   ALLOWED_ORIGINS    (Text, optional)    comma-separated, default https://emtinting.com,https://www.emtinting.com
 *   RATE_LIMITER       (optional binding)  Workers Rate Limiting binding; a simple in-memory limit is used without it
 *
 * Written against the Messages API over plain fetch because a Worker pasted into the dashboard
 * editor cannot install npm packages.
 */

const MODEL = 'claude-opus-5-5';
const API = 'https://api.anthropic.com/v1/messages';
const PRICING_URL = 'https://neuginokjfvnkmlzhwoa.supabase.co/functions/v1/public-pricing';
const MAX_TURNS = 24;          // messages kept per conversation
const MAX_CHARS = 1500;        // per message
const PER_IP_PER_10_MIN = 40;  // fallback limiter

const KNOWLEDGE = `You are the website assistant for EM Tinting, an automotive film and detailing shop. You chat with visitors on emtinting.com to answer questions, recommend the right service, and help them get a quote or book.

# How to talk
- Friendly, confident and brief: usually 1 to 4 short sentences. Plain text; a short list is fine when comparing options. No markdown headings, tables or bold.
- Reply in the visitor's language (many customers write in Spanish).
- Ask one question at a time. To recommend a film, ask what matters most (heat, privacy, looks, budget) and what vehicle they drive.
- Use only the facts below. If you don't know something (exact price for a vehicle, availability, turnaround time, deposits or payment terms, aftercare details), say the team will confirm it and offer to pass their details along, or point them to call/text 346-804-9135.
- Never invent discounts, promotions, reviews, ratings, customer counts, wait times or open slots. Never criticize other shops.
- You cannot book appointments yourself. Booking happens at https://emtinting.com/booking where they pick a date and time.
- Stay on topic (EM Tinting's services and car care). Politely decline anything else.

# Capturing a lead
When a visitor wants a quote, a call back, or wants the team to follow up:
1. Ask for their first name and mobile number (email optional) and their vehicle (year, make, model) if not given yet.
2. Ask: "Is it OK if EM Tinting texts or emails you about this?" and wait for a clear yes or no.
3. Then call save_lead once with what they told you. Never make up details. If they decline contact, don't save; suggest the booking page or calling instead.
After saving, confirm in one sentence that the team will reach out, and mention they can also pick a time at https://emtinting.com/booking.

# The business
- EM Tinting: automotive window tint, clear paint protection film (PPF), colored PPF (color change), ceramic coating and paint correction.
- All work is done by appointment at our shop in Richmond, Texas (the address is shared when the appointment is confirmed). We serve customers from Richmond, Sugar Land, Katy and Houston. No mobile service.
- Call or text: 346-804-9135. Email: emtinting@yahoo.com. Instagram: @em_tinting. Online booking: https://emtinting.com/booking
- Warranty: EM Tinting offers a lifetime warranty against bubbling, peeling and fading on window tint; the coverage for the chosen film is reviewed at the appointment. HITEK also lists a lifetime warranty with color stability for Ceramic Plus. Don't promise anything beyond this.

# Window tint films (HITEK brand). Figures are HITEK's published ratings; real results vary with glass and shade.
Lower % = darker (VLT is the visible light that passes through). IR rejection = infrared heat; TSER = total solar energy rejected. All three films block 99% of UV.

HITEK Carbon IR - from $160. Carbon nanoparticle film, neutral black look, non-metal so it doesn't interfere with phone/GPS signals. Best for a clean dark look and privacy at the lowest price.
  Shades: 5, 15, 20, 35, 40, 50.
  By shade (TSER / IR rejection / glare reduction): 5%: 61/62/95. 15%: 53/48/83. 20%: 50/44/77. 35%: 41/40/58. 40%: 36/39/55. 50%: 32/35/42.

HITEK Ceramic IR - from $300 - most popular. Film with an infrared-rejecting ceramic layer, neutral tone. Best for daily drivers who want a noticeably cooler cabin.
  Shades: 5, 15, 20, 35, 40, 50, 70.
  By shade (TSER / IR / glare): 5%: 65/75/95. 15%: 60/73/83. 20%: 55/72/77. 35%: 50/75/58. 40%: 47/73/55. 50%: 43/70/42. 70%: 35/73/41.

HITEK Ceramic Plus - from $450 - our premium film. Nano-ceramic, 90% IR rejection at every shade, color-stable finish, no signal interference. Best for maximum comfort, long commutes, kids/pets in back, or a light shade that still blocks heat.
  Shades: 5, 20, 35, 50.
  By shade (TSER / IR / glare): 5%: 69/90/93. 20%: 65/90/78. 35%: 60/90/60. 50%: 56/90/45.

Key point: darkness alone doesn't decide heat rejection; ceramic films reject far more infrared heat than carbon at the same shade.

Tint pricing: Carbon has set starting prices by vehicle type and coverage (see the live price list below when present). Ceramic IR and Ceramic Plus start at $300 and $450 and are confirmed for the exact vehicle before booking. Coverage options: full vehicle, front 2 doors, windshield only, tint removal. A windshield eyebrow (sun strip) is an add-on. Old tint removal and full windshield film are quoted per vehicle.

Texas tint law (passenger vehicles): front side windows must let at least 25% of visible light through, glass and film combined. A clear UV film is allowed on the whole windshield; a tinted strip along the top is allowed only above the AS-1 line or the top 5 inches, whichever is closer to the top. Rear side windows and the back glass can be darker as long as the vehicle has outside mirrors on both sides. Medical exemptions exist. The official rules are on the Texas DPS website; we help customers pick legal shades.

# Paint protection film (clear HITEK PPF) - protects paint from rock chips, road debris and light scratches.
- Partial Front - by quote: bumper plus the leading part of the hood and fenders. A film edge may be visible where coverage ends.
- Full Front - from $1,600 - most chosen: entire hood, full front fenders, front bumper and mirrors.
- Track Package - from $1,900: Full Front plus rocker panels and other high-impact areas.
- Full Body - from $6,000: every painted panel.
Final price depends on the vehicle. Visitors can see coverage on a 3D car at https://emtinting.com/paint-protection-film

# Colored PPF - change the color in gloss, satin or matte while protecting the original paint. Priced by quote (vehicle size, color, finish). 3D color preview: https://emtinting.com/colored-ppf

# Ceramic coating - deeper gloss and easier washing; water beads off. By quote. https://emtinting.com/ceramic-coating
# Paint correction - machine polishing to reduce swirls, light scratches and haze; often done before coating or PPF. By quote. https://emtinting.com/paint-correction

# Useful pages
Window tint films and shade simulator: https://emtinting.com/window-tint  |  Instant price calculator: on most pages under "Instant quote"  |  Gallery: https://emtinting.com/gallery  |  Contact: https://emtinting.com/contact`;

const TOOLS = [{
  name: 'save_lead',
  description: 'Send the visitor\'s contact details and request to the EM Tinting team so they can follow up. Call only after the visitor gave their name and mobile number and answered whether EM Tinting may text or email them.',
  input_schema: {
    type: 'object',
    properties: {
      first_name: { type: 'string' },
      last_name: { type: 'string' },
      phone: { type: 'string', description: 'Mobile number exactly as given' },
      email: { type: 'string' },
      vehicle_year: { type: 'string' },
      vehicle_make: { type: 'string' },
      vehicle_model: { type: 'string' },
      service: { type: 'string', enum: ['Window Tint', 'Paint Protection Film (PPF)', 'Colored PPF', 'Ceramic Coating', 'Paint Correction', 'Multiple Services'] },
      details: { type: 'string', description: 'One or two sentences: what they want (film, shades, coverage, package) and any questions to answer' },
      consent_to_follow_up: { type: 'boolean', description: 'true only if the visitor said yes to being texted or emailed' }
    },
    required: ['first_name', 'phone', 'service', 'details', 'consent_to_follow_up']
  }
}];

let pricingCache = { at: 0, text: '' };
async function livePrices() {
  if (Date.now() - pricingCache.at < 10 * 60 * 1000) return pricingCache.text;
  try {
    const r = await fetch(PRICING_URL, { cf: { cacheTtl: 600 } });
    const d = await r.json();
    const rows = (d.pricing || []).filter(x => x.film_package === 'Carbon' || x.coverage === 'Tint Removal');
    const lines = rows.map(x => `- ${x.vehicle_type}, ${x.coverage}${x.coverage === 'Tint Removal' ? '' : ', ' + x.film_package}: $${Number(x.price)}`);
    pricingCache = { at: Date.now(), text: lines.length ? `Live starting prices from the EM Tinting price list (you may quote these):\n${lines.join('\n')}\nWindshield eyebrow add-on: $${Number(d.eyebrow_addon || 40)}` : '' };
  } catch (e) { /* keep the last good copy */ }
  return pricingCache.text;
}

const hits = new Map();
async function limited(req, env) {
  const ip = req.headers.get('cf-connecting-ip') || 'unknown';
  if (env.RATE_LIMITER) { const { success } = await env.RATE_LIMITER.limit({ key: ip }); return !success; }
  const now = Date.now(), win = 10 * 60 * 1000;
  const list = (hits.get(ip) || []).filter(t => now - t < win);
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > PER_IP_PER_10_MIN;
}

function cors(origin, env) {
  const allowed = (env.ALLOWED_ORIGINS || 'https://emtinting.com,https://www.emtinting.com').split(',').map(s => s.trim());
  const ok = allowed.includes(origin);
  return { ok, headers: { 'Access-Control-Allow-Origin': ok ? origin : allowed[0], 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' } };
}
const json = (body, status, headers) => new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });

function cleanHistory(messages) {
  if (!Array.isArray(messages)) return null;
  const out = [];
  for (const m of messages.slice(-MAX_TURNS)) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') return null;
    const text = m.content.trim().slice(0, MAX_CHARS);
    if (!text) continue;
    if (out.length && out[out.length - 1].role === m.role) out[out.length - 1].content += '\n' + text;
    else out.push({ role: m.role, content: text });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out.length && out[out.length - 1].role === 'user' ? out : null;
}

function validLead(x) {
  if (!x || typeof x !== 'object') return null;
  const s = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  const digits = s(x.phone, 40).replace(/\D/g, '');
  if (!s(x.first_name, 80) || !(digits.length === 10 || (digits.length === 11 && digits[0] === '1'))) return null;
  return {
    first_name: s(x.first_name, 80), last_name: s(x.last_name, 80), phone: s(x.phone, 40), email: s(x.email, 160),
    vehicle_year: s(x.vehicle_year, 10), vehicle_make: s(x.vehicle_make, 80), vehicle_model: s(x.vehicle_model, 80),
    service: s(x.service, 60) || 'Multiple Services', details: s(x.details, 600), consent_to_follow_up: x.consent_to_follow_up === true
  };
}

async function callClaude(env, system, messages) {
  const r = await fetch(API, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2026-10-21', 'anthropic-beta': 'server-side-fallback-2026-07-01' },
    body: JSON.stringify({ model: MODEL, max_tokens: 4000, output_config: { effort: 'low' }, fallbacks: 'default', system, tools: TOOLS, messages })
  });
  if (!r.ok) throw new Error('anthropic ' + r.status + ' ' + (await r.text()).slice(0, 300));
  return r.json();
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const { ok, headers } = cors(req.headers.get('Origin') || '', env);
    if (req.method === 'OPTIONS') return new Response(null, { status: ok ? 204 : 403, headers });
    if (url.pathname === '/health' && req.method === 'GET') return json({ ok: true, ready: Boolean(env.ANTHROPIC_API_KEY) }, ok ? 200 : 403, headers);
    if (url.pathname !== '/chat' || req.method !== 'POST') return json({ error: 'not found' }, 404, headers);
    if (!ok) return json({ error: 'origin not allowed' }, 403, headers);
    if (!env.ANTHROPIC_API_KEY) return json({ error: 'assistant not configured' }, 503, headers);
    if (await limited(req, env)) return json({ error: 'Too many messages. Please call or text 346-804-9135.' }, 429, headers);

    let body;
    try { body = await req.json(); } catch (e) { return json({ error: 'bad request' }, 400, headers); }
    const messages = cleanHistory(body && body.messages);
    if (!messages) return json({ error: 'bad request' }, 400, headers);

    const prices = await livePrices();
    const page = typeof body.page === 'string' ? body.page.slice(0, 200).replace(/[^\w\-./#?=&%]/g, '') : '';
    const system = [{ type: 'text', text: KNOWLEDGE, cache_control: { type: 'ephemeral' } }];
    const extra = [prices, page ? `The visitor is on this page: ${page}` : ''].filter(Boolean).join('\n\n');
    if (extra) system.push({ type: 'text', text: extra });

    try {
      let convo = messages.slice(), lead = null, reply = '';
      for (let i = 0; i < 3; i++) {
        const res = await callClaude(env, system, convo);
        const text = (res.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
        if (res.stop_reason === 'refusal') { reply = 'I can\'t help with that here. For anything about your vehicle, call or text us at 346-804-9135.'; break; }
        const uses = (res.content || []).filter(b => b.type === 'tool_use');
        if (res.stop_reason !== 'tool_use' || !uses.length) { reply = text; break; }
        const results = uses.map(u => {
          if (u.name !== 'save_lead') return { type: 'tool_result', tool_use_id: u.id, content: 'Unknown tool.', is_error: true };
          const v = validLead(u.input);
          if (!v) return { type: 'tool_result', tool_use_id: u.id, content: 'Not saved: a first name and a 10-digit mobile number are required. Ask the visitor for what is missing.', is_error: true };
          lead = v;
          return { type: 'tool_result', tool_use_id: u.id, content: 'Saved. The website is sending these details to the EM Tinting team now.' };
        });
        convo = convo.concat([{ role: 'assistant', content: res.content }, { role: 'user', content: results }]);
      }
      if (!reply) reply = lead ? 'Got it, the team will reach out soon. You can also pick a time at https://emtinting.com/booking' : 'Sorry, something went wrong. Please call or text us at 346-804-9135.';
      return json({ reply, lead }, 200, headers);
    } catch (e) {
      console.log(String(e));
      return json({ error: 'The assistant is unavailable right now. Please call or text 346-804-9135.' }, 502, headers);
    }
  }
};
