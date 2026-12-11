# spotify-radio-bot

AI-assisted automated radio music discovery for Spotify. Refresh a single Spotify playlist every morning using public SiriusXM airplay metadata from [xmplaylist](https://xmplaylist.com/), rather than Spotify's personalized recommendation algorithm.

This is an unofficial personal Python project developed with AI assistance. No LLM, AI API, SiriusXM subscription, or always-on computer is required at runtime. Not affiliated with Spotify, SiriusXM, or xmplaylist.

## Quick start

Once configured, simply open your dedicated Spotify playlist and play it. The bot replaces its contents daily; it never creates new playlists. Use a separate playlist for this purpose because **all existing items are replaced**, including tracks you add manually. Save favorites to another playlist or Liked Songs.

| Setting | Default |
| --- | --- |
| Refresh time | 07:07 America/Toronto, daily |
| Playlist | One existing playlist |
| Target size | 100 tracks |
| Minimum size | 20 tracks; below this, preserve the previous playlist |
| Repeat exclusion | 30 days of previous selections |
| Artist limit | 2 tracks per artist per refresh |
| Execution | GitHub Actions, Python 3.12 |

## 1. Initial setup

### Repository and Spotify app

1. Fork this repository or use your own copy.
2. Create a dedicated empty Spotify playlist in your own account. From its share URL, copy the ID after `/playlist/` and before the query string.
3. Open the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard), create an application with Web API access, and add this exact redirect URI:

   ```text
   http://127.0.0.1:8765/callback
   ```

   Save the application. Spotify's current eligibility and development-mode restrictions apply; Premium and app-user authorization may be required.

### Local authorization

Clone your own repository (replace OWNER with your GitHub username):

```bash
git clone https://github.com/OWNER/spotify-radio-bot.git
cd spotify-radio-bot
python -m venv .venv
```

Activate the virtual environment:

```bash
# macOS / Linux
source .venv/bin/activate
```

```powershell
# Windows PowerShell
.\.venv\Scripts\Activate.ps1
```

Then install dependencies and authorize:

```bash
python -m pip install -r requirements.txt
python authorize.py
```

Enter the Client ID and Client Secret locally when prompted. Sign into Spotify and approve playlist modification. The local callback server receives the authorization code and the script prints the refresh token and a random history key. Keep those outputs private. Do not paste them into issues, commits, or chat.

### GitHub Actions secrets

In your repository, go to **Settings → Secrets and variables → Actions → Secrets → New repository secret**. Add each of these five secrets separately:

| Secret name | Value |
| --- | --- |
| `SPOTIFY_CLIENT_ID` | Client ID from your Spotify app |
| `SPOTIFY_CLIENT_SECRET` | Client Secret from your Spotify app |
| `SPOTIFY_REFRESH_TOKEN` | Refresh token printed by authorize.py |
| `SPOTIFY_PLAYLIST_ID` | ID of your dedicated Spotify playlist, not the full URL |
| `HISTORY_KEY` | Random history key printed by authorize.py |

Repository secrets are not publicly readable, even in a public repository. Anyone with trusted workflow-write access could potentially misuse them, so review workflow changes and protect your account. Do not store credentials under Variables. Preserve the original HISTORY_KEY when reauthorizing so historical fingerprints remain usable.

## 2. Test before enabling the schedule

Go to **Actions → Daily radio refresh → Run workflow**, select the default branch, and leave `dry_run` checked. If Actions are disabled on a fork, enable them first.

A dry run executes unit tests, fetches the public station directory and feed, and reports candidate counts, rejection reasons and selected genre counts. It does not modify Spotify or commit history. It does not verify Spotify write permissions.

Once the dry run passes, start a **new** workflow run with `dry_run` unchecked. This replaces the configured playlist and persists selection history after Spotify confirms the write. Check your Spotify playlist and the workflow logs. A normal successful live run prints:

```text
Feed: 1000 records; selected: 100; genres: {...}
Replaced existing playlist with 100 tracks.
```

Actual counts depend on the available feed and history.

## 3. Enable or pause daily refresh

After a successful live test, go to **Settings → Secrets and variables → Actions → Variables → New repository variable** and add:

| Name | Value |
| --- | --- |
| `ENABLE_DAILY_REFRESH` | `true` |

This is a non-sensitive repository **variable**, not a secret. The workflow has two UTC cron triggers (11:07 and 12:07 UTC) and a Toronto daylight-saving-time guard, so only the appropriate trigger performs the refresh. GitHub scheduling is best effort, not exact to the minute. The other trigger may still show a successful no-op run. No separate ChatGPT schedule is needed.

To pause automatic updates, change the variable to `false` or delete it. Manual runs remain available. A successful live refresh is recorded by Toronto calendar date; subsequent live runs on that date normally skip with `Already refreshed today.` Manual workflow runs with force_refresh enabled can refresh again on the same date, preserving repeat filters. Dry runs remain available. GitHub may disable scheduled workflows in inactive public repositories; re-enable in Actions if necessary.

## 4. Customize music selection

Edit [config.json](config.json) and commit your changes to the default branch. The next eligible refresh uses the new settings.

| Genre group | Relative weight |
| --- | ---: |
| Pop | 30 |
| Rock & Alternative | 25 |
| Indie | 20 |
| Electronic | 15 |
| Other genres | 10 |

Weights are relative, not mandatory quotas. A group with weight zero is excluded. Each group's `stations` contains SiriusXM channel numbers; consult the [station directory](https://xmplaylist.com/) before changing them. Channel numbers must not be shared between groups. Station IDs are resolved dynamically, including the directory's deeplink field used by the feed.

The algorithm favors underrepresented genre groups, balances stations within each group, removes duplicate songs and Spotify IDs, limits artists and redistributes unfilled allocations. The current source is a snapshot of recent broadcasts across stations, not a full 24-hour archive. Exact genre ratios and 100 fresh tracks are not guaranteed. The history tracks previously **selected** songs, not your actual Spotify listening activity or songs you played outside this bot.

Other configuration options:

| Key | Meaning |
| --- | --- |
| `target_tracks` | Maximum tracks per refresh, at most 100 |
| `min_tracks` | Minimum acceptable selection before replacing playlist |
| `no_repeat_days` | Number of days to exclude prior selections |
| `max_tracks_per_artist` | Per-refresh artist cap |

## Optional interactive dashboard

See [Cloudflare dashboard deployment and usage](dashboard/README.md). Save preferences to GitHub, request AI suggestions, and optionally trigger a same-day refresh without changing the daily schedule.

## 5. Monitoring and maintenance

### GitHub Actions: the operational dashboard

Open your repository's **Actions** tab and select **Daily radio refresh**. This is the workflow monitoring dashboard. An optional [Cloudflare control panel](dashboard/README.md) provides editable music settings, aggregate statistics, AI suggestions, and an immediate refresh toggle.

- Click a workflow run to see its status, trigger, commit and job logs.
- Expand **Refresh fixed playlist** to see the station mapping count, candidate pools, rejection reasons, selected tracks and actual genre counts.
- Expand **Persist opaque selection history** to see whether the history was committed.
- Green means the job completed, not necessarily that Spotify changed: a dry run, same-day guard or daylight-saving guard can complete without writing Spotify.
- After a code fix, start a new Run workflow rather than rerunning an old execution, which uses the old commit.

The Spotify Developer Dashboard is for application settings, credentials, redirect URI and any developer usage information Spotify provides. It is not where the daily workflow runs or the music mix is configured.

### Local testing

```bash
git pull
python -m pip install -r requirements.txt
python -m unittest -v
python radio.py --dry-run
```

Use Python 3.10 or newer locally (the CI runner uses 3.12). Local dry runs without HISTORY_KEY use a test key and therefore cannot reproduce the repository's private repeat-exclusion fingerprints.

### Troubleshooting

| Symptom | Action |
| --- | --- |
| Too few fresh tracks | Previous playlist is preserved. Review candidate counts and history exclusions; try later or expand station coverage. |
| All feed rows rejected as station | Check upstream channel ID/deeplink schema and configured station numbers. |
| HTTP 401 / token exchange failure | Check credentials and reauthorize locally if expired or revoked. |
| HTTP 403 | Check Spotify app eligibility, account authorization, playlist ownership and scopes. |
| HTTP 429 | Rate limited; retry later. The client has bounded retries. |
| Refresh token rotated | Run authorize.py again and replace the refresh token secret; keep the original history key. |
| Already refreshed today | Expected if a successful update has already been recorded on that Toronto date. |
| No automatic updates | Check ENABLE_DAILY_REFRESH, Actions status, scheduling delays and GitHub inactivity restrictions. |
| Spotify updated but history push failed | Inspect the live run before retrying; Spotify and GitHub writes are not atomic. |

## Privacy and design limitations

All Spotify credentials and the destination playlist ID are supplied through environment variables / GitHub Actions Secrets. Only HMAC fingerprints, selection dates, and the last successful refresh date are persisted in history.json. Public workflow logs include aggregate counts and, on parser failures, samples of public radio metadata. Never print secret values or headers. Rotate exposed credentials immediately.

The bot uses one Spotify replace-items request; it does not create playlists. Failed selections below the minimum do not touch the playlist. Spotify writes and history commits are separate operations, so a successful write followed by a failed GitHub push needs manual reconciliation. Spotify tokens can expire or rotate; external API access, station coverage and scheduling can change.

## Project files

| File | Purpose |
| --- | --- |
| radio.py | Fetch, filter, select and update the fixed playlist |
| authorize.py | One-time local Spotify OAuth authorization |
| config.json | Station groups and selection settings |
| history.json | Persistent keyed selection fingerprints |
| test_radio.py | Unit and regression tests |
| .github/workflows/daily.yml | Manual and scheduled execution |

## References

- [xmplaylist](https://xmplaylist.com/)
- [Spotify Web API documentation](https://developer.spotify.com/documentation/web-api)
- [GitHub Actions documentation](https://docs.github.com/en/actions)
