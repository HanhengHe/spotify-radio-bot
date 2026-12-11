# Cloudflare dashboard

Optional personal control panel for the existing GitHub Actions bot. Cloudflare Workers serves the static UI and authenticated API; Workers AI proposes validated config changes. GitHub remains the source of truth. No separate database, OpenAI API key or new Spotify credentials required.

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

   Paste the fine-grained GitHub token and generated dashboard key into the respective Wrangler prompts, never into config files. The API denies access until a strong key is configured. Open the workers.dev URL printed by Wrangler. The UI shell is public but all API routes require the private key; the browser keeps it only in memory. HTTPS is mandatory. No Cloudflare Access setup is required for this single-user key-based design. Do not share the key or enable paid services unless desired.

5. Unlock, confirm the weights, and test Save with Fetch now OFF. Then save with Fetch now ON and inspect GitHub Actions for a successful live refresh. Your existing Spotify secrets remain unchanged.

## Operation

- **Save settings** commits config.json using its current blob SHA. A stale editor must reload before saving.
- **Fetch now after saving** queues the existing live workflow after the config commit. If dispatch fails, the config remains saved and the UI tells you to retry Fetch now.
- **Fetch now** queues a refresh with the already-saved config, even on the same Toronto day. Normal scheduled refresh stays once per day. Forced refresh still enforces the 30-day exclusion, artist cap and minimum tracks; an exhausted feed can fail without touching the playlist. Multiple immediate requests may be queued/coalesced by GitHub concurrency; do not spam it.
- The dashboard shows successful refresh aggregates from stats.json and recent workflow statuses. Older runs before deployment have no stats. Reload to see new stats; a queued workflow is not a completed Spotify update.
- AI suggestions are preview-only until you apply them to the editor and explicitly save. AI may change weights and selection limits; manually edit channel numbers if needed. Unsupported language, artist and year filters are rejected rather than fabricated. An extra source is required for music not covered by SiriusXM.
- The default AI model is configurable in wrangler.json. Workers AI free allowance/model eligibility can change; if unavailable, manual controls still work. No paid plan is required by the code; keep your account on Free to avoid AI overage. ChatGPT Plus is unrelated.
- Config and aggregate stats are public repository data. Chat text is sent to Workers AI on request but is not committed or persisted by the app. Avoid sensitive chat content. Rotate the dashboard key or PAT by running the corresponding secret put command again.

## Deployment status

Source and tests are in GitHub. The owner must deploy to their Cloudflare account and configure the two secrets. Live Cloudflare AI and authentication must be tested after deployment.
