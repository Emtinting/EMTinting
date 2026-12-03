# EM Tinting AI assistant (Cloudflare Worker)

The chat on emtinting.com talks to this Worker. The Worker holds the Claude API key, the business knowledge
(services, HITEK specs, prices, Texas tint law) and pulls live Carbon prices from the existing `public-pricing`
function. Leads the assistant collects are sent by the website to CRM -> Web Leads (same intake as the booking form).

## Set up (about 10 minutes)

1. **Claude API key** - sign in at https://console.anthropic.com, add billing, then API Keys -> Create Key.
   Set a monthly spend limit under Limits (for example $25) so costs can never run away.
2. **Create the Worker** - Cloudflare dashboard -> Workers & Pages -> Create -> Create Worker.
   Name it `em-assistant`, click Deploy, then **Edit code**. Replace everything with the contents of `worker.js`
   from this folder and click **Deploy**.
3. **Add the key** - the Worker's Settings -> Variables and Secrets -> Add:
   Type **Secret**, name `ANTHROPIC_API_KEY`, value = your key. Save / Deploy.
4. **Send the Worker URL** (looks like `https://em-assistant.<your-name>.workers.dev`) so it can be switched on
   in `tools/site/build.py` (`ASSISTANT_URL`). Until then the chat button stays hidden.

Optional: `ALLOWED_ORIGINS` (Text) if the site moves to another domain; a Workers Rate Limiting binding named
`RATE_LIMITER` for stricter limits (a built-in limit of 40 messages per visitor per 10 minutes applies otherwise).

## Updating what it knows
Edit the `KNOWLEDGE` text at the top of `worker.js` (prices, warranty wording, new services) and paste/deploy again.

## Cost
Claude Opus 5.5 at low effort: roughly 1-2 cents per visitor message; about $10-20 for 1,000 messages a month.
