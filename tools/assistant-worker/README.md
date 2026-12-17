# EM Tinting AI assistant (Cloudflare Worker)

`worker.js` is deployed as the Worker **em-tinting-ai** (https://em-tinting-ai.marianoemmanuel76.workers.dev).
It answers website chat with **Cloudflare Workers AI** (model `@cf/google/gemma-4-26b-a4b-it`), using the
free daily Workers AI allowance. No API key or paid service is needed.

## Endpoints
- `GET /health` -> `{ ok, ready }`. The website shows the "Ask EM" button only when `ready` is true.
- `POST /chat` `{ messages, page }` -> `{ reply, lead }`. When the assistant collects a lead (name, mobile,
  consent), the browser sends it to the CRM Web Leads intake (`track-booking-attempt`), same as the instant quote.

## Bindings and variables
| Name | Type | Value |
|---|---|---|
| `AI` | Workers AI | - |
| `COUNTER` | Durable Object, class `UsageCounter` (SQLite) | counts today's usage |
| `DAILY_NEURON_CAP` | Text | `7000` |
| `ENABLED` | Text | `true` (`false` hides the chat button) |
| `ALLOWED_ORIGINS` | Text | `https://emtinting.com,https://www.emtinting.com` |

## Cost guard (no surprise charges)
- Workers AI includes 10,000 free neurons per account per day, reset at 00:00 UTC. On the Workers Free plan
  Cloudflare blocks usage above that; on Workers Paid it would be billed at $0.011 per 1,000 neurons.
- The Worker keeps its own count in the `UsageCounter` Durable Object. Before every model call it reserves the
  worst-case cost (full prompt + 700 output tokens); if that would pass `DAILY_NEURON_CAP` (7,000) the model is
  **not called**. The chat then says it is resting for the day and points to phone/text and the instant quote,
  and `/health` turns `ready:false` so new visitors do not see the button. It resets automatically at 00:00 UTC.
- If Cloudflare reports the account allowance is used up (error 3036), the Worker stops for the rest of the day.
- Model "thinking" is turned off (`enable_thinking: false`): a typical message uses about 22-30 neurons, so roughly 250-300 messages a day fit under the cap.
- Per-visitor limit: 40 messages per 10 minutes.

## CRM "Find customers" (outreach.js)
The same Worker serves `/outreach/*` for the CRM's Find customers page. Owner only: each request must carry the CRM
sign-in token (Supabase access token of emtinting@yahoo.com), checked against Supabase Auth.
- `GET /outreach/state`, `POST /outreach/settings | add | read | write | update | delete | autorun` (see the top of `outreach.js`).
- **Auto-find** (Setup switch in the CRM, off by default): the `OutreachBook` Durable Object wakes itself with an alarm about
  every 15 minutes while it is on. Each wake does one step: search one of the owner's places on OpenStreetMap (Overpass)
  when it is due (each place every 14 days, at most 6 searches a day), or read the next website and write its first email
  (up to the owner's "websites a day", default 15, and never when fewer than about 800 neurons of the day's outreach
  allowance are left, so the owner keeps ~20 drafts for themselves). It sleeps until 00:05 UTC once the daily number is
  reached. If Overpass refuses the Worker, the place is marked (`auto.searchError`) and the CRM runs that search from the
  owner's browser the next time Find customers is open. Places are presets or any U.S. town / ZIP code (looked up from
  the browser with OpenStreetMap Nominatim), at most 8.
- Cron trigger `7 * * * *` (hourly) only checks that the alarm is set while Auto-find is on (safety net).
- `read` fetches the business's homepage plus one more page (contact, or services/about), respects robots.txt
  (`Disallow: /` for all agents = not read), keeps at most 450 KB per page, then asks Workers AI for a fit score and a
  first email. `write` drafts follow-ups, answers to their replies and call talking points.
- Nothing is emailed by the Worker. The CRM opens the owner's own mail app / Gmail / Yahoo Mail with the draft.
- Storage: Durable Object `OutreachBook` (binding `BOOK`, one instance "owner"), added with migration tag `v2`
  (`new_sqlite_classes: ["OutreachBook"]`). Do not repeat that migration on later deploys.
- AI budget: counted in the `UsageCounter` instance "outreach" with its own cap `OUTREACH_NEURON_CAP` (2500 a day,
  about 70 drafts). Chat (7,000) + outreach (2,500) stays under the 10,000 free neurons a day.

| Name | Type | Value |
|---|---|---|
| `BOOK` | Durable Object, class `OutreachBook` (SQLite) | prospects + settings |
| `OUTREACH_NEURON_CAP` | Text | `2500` |
| Cron trigger | Schedule | `7 * * * *` (Auto-find safety net) |

## Redeploy
Deployed through the Cloudflare API (multipart upload with `metadata` + `worker.js` and `outreach.js` as
`application/javascript+module`, `main_module: worker.js`); the Durable Objects were created with migration tags `v1`
(`new_sqlite_classes: ["UsageCounter"]`) and `v2` (`["OutreachBook"]`). Do not repeat those migrations on later deploys.
The cron trigger is set with `PUT /accounts/{account}/workers/scripts/em-tinting-ai/schedules` and body
`[{"cron":"7 * * * *"}]`.
