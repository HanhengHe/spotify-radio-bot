# Cloudflare dashboard

Optional personal control panel for the existing GitHub Actions bot. Cloudflare Workers serves the static UI and authenticated API; Workers AI proposes validated config changes. GitHub remains the source of truth. No separate database, OpenAI API key or new Spotify credentials required.

## Dashboard preview and hosting

![Illustrative dashboard layout](docs/dashboard-preview.svg)

Example layout, not a live screenshot. The main [README](../README.md#how-the-system-works) has an architecture diagram and storage overview. Cloudflare Workers hosts both frontend and API; GitHub is the persistent data store and execution engine. AI proposals do not change configuration until you explicitly save.

## Deploy (one time)

1. Create a Cloudflare account on the Workers Free plan. Install Node.js (22+ recommended) and pull the latest repository.
2. Create a **fine-grained personal access token** at https://github.com/settings/personal-access-tokens/new. Select only your spotify-radio-bot repository, grant **Contents: Read and write** and **Actions: Read and write**; Metadata read is automatic. Set an expiration and renew before it expires. Do not grant Workflows, Administration, or access to other repositories. If using a fork, edit GITHUB_REPO and GITHUB_BRANCH in dashboard/wrangler.json.
3. Generate a random dashboard access key locally (32 bytes). Save it in your password manager:

   ```bash
   python -c "import secrets; print(secrets.token_urlsafe(32))"
   ```

4. In a terminal from the repo root:

   ```bash
   cd dashboard
   npm install
   npm test
   npx wrangler login
   npx wrangler deploy
   npx wrangler secret put GITHUB_TOKEN
   npx wrangler secret put DASHBOARD_KEY
   ```

   Paste the fine-grained GitHub token and generated dashboard key into the respective Wrangler prompts, never into config files. The API denies access until a strong key of at least 32 characters is configured. Keep the secret names in these commands exactly as shown; paste credential values only at the prompt. Rotate any credential accidentally exposed as a secret name. Open the workers.dev URL printed by Wrangler. The UI shell is public but all API routes require the private key; the browser keeps it only in memory. HTTPS is mandatory. No Cloudflare Access setup is required for this single-user key-based design. Do not share the key or enable paid services unless desired.

5. Unlock, confirm the weights, and test Save with Fetch now OFF. Then save with Fetch now ON and inspect GitHub Actions for a successful live refresh. Your existing Spotify secrets remain unchanged.

## Operation

- **Save settings** commits config.json using its current blob SHA. A stale editor must reload before saving.
- **Fetch now after saving** queues the existing live workflow after the config commit. If dispatch fails, the config remains saved and the UI tells you to retry Fetch now.
- **Fetch now** queues a refresh with the already-saved config, even on the same Toronto day. Normal scheduled refresh stays once per day. Forced refresh still enforces the 30-day exclusion, artist cap and minimum tracks; an exhausted feed can fail without touching the playlist. Multiple immediate requests may be queued/coalesced by GitHub concurrency; do not spam it.
- The dashboard shows successful refresh aggregates from stats.json and recent workflow statuses. Older runs before deployment have no stats. Reload to see new stats; a queued workflow is not a completed Spotify update.
- AI suggestions are preview-only until you apply them to the editor and explicitly save. AI may change weights and selection limits; manually edit channel numbers if needed. Unsupported language, artist and year filters are rejected rather than fabricated. An extra source is required for music not covered by SiriusXM.
- The default AI model is configurable in wrangler.json. Workers AI free allowance/model eligibility can change; if unavailable, manual controls still work. No paid plan is required by the code; keep your account on Free to avoid AI overage. ChatGPT Plus is unrelated.
- Config and aggregate stats are public repository data. Chat text is sent to Workers AI on request but is not committed or persisted by the app. Avoid sensitive chat content. Rotate the dashboard key or PAT by running the corresponding secret put command again.

## Maintenance and local logout

For updates, run from the dashboard directory:

```bash
git pull
npx wrangler login
npm install
npm test
npx wrangler deploy
npx wrangler logout
```

Stop on failed tests. Wrangler logout removes local CLI authentication; it does not stop the Worker, remove its secrets, or interrupt GitHub Actions. To reopen the deployed dashboard, visit its workers.dev URL (Cloudflare Workers & Pages → your Worker → Visit) and enter the private key. If forgotten, generate a new strong key and run `npx wrangler secret put DASHBOARD_KEY`. Never substitute a credential into the secret name. For an Invalid redirect value error, pull the latest compatibility flag fix and redeploy.

## AI response troubleshooting

The default Gemma 4 model uses the chat-completion response envelope (`choices[0].message.content`), while older models may return `response`. The dashboard accepts both formats, validates the suggestion and refuses unexpected station changes. Reasoning is disabled for the default model to keep responses short. If an older deployment shows Invalid AI response, pull the latest code, run tests and redeploy. If the model returns malformed or incomplete JSON, retry or edit weights manually. Never save a proposal without reviewing it.

## Deployment status

Source and tests are in GitHub. Each installation requires deployment to its own Cloudflare account and configuration of the required secrets. Test authentication, AI, config saving, dispatch and analytics after deploying.

## Optional monthly AI cost indicator

The bottom-right footer shows the estimated month-to-date Workers AI inference charge in USD. Expand it for account-wide neuron/request counts and today's free allocation. It uses Cloudflare's account Analytics API (not an AI call), groups usage by UTC day, subtracts the 10,000-neuron daily free allowance, and estimates paid overage at $0.011 per 1,000 neurons. On the Free plan the estimate is zero, not a promise about other account charges. Pricing: https://developers.cloudflare.com/workers-ai/platform/pricing/ . The estimate excludes other services, taxes, credits and billing-cycle adjustments, and analytics may lag. The paid Workers base fee is shown separately. Set CF_WORKERS_PLAN to paid in wrangler.json only if your actual account uses Workers Paid; the setting does not change your subscription.

For the optional indicator, find your Cloudflare Account ID and create a Cloudflare API token scoped to that account with **Account Analytics: Read** only (https://dash.cloudflare.com/profile/api-tokens). From the dashboard directory run:

```bash
npx wrangler secret put CF_ACCOUNT_ID
npx wrangler secret put CF_ANALYTICS_TOKEN
```

Never commit the token or send it to the browser. Without both values, the indicator says not configured, and the rest of the dashboard works normally. No additional database is needed. The analytics query is account-wide, not restricted to this bot; the estimate is not an official bill. Reload the dashboard or click Refresh estimate to update it.
