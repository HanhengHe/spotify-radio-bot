# spotify-radio-bot

AI-assisted automated radio music discovery for Spotify. This unofficial personal Python project fetches public SiriusXM broadcast metadata through xmplaylist and refreshes one existing Spotify playlist. No AI API is needed at runtime. Not affiliated with Spotify, SiriusXM or xmplaylist.

## Music selection

Pop 30%, Rock & Alternative 25%, Indie 20%, Electronic 15%, Other genres 10%. Edit config.json to change weights and station numbers. The station directory resolves channel IDs at runtime. Selection balances stations within each group and redistributes unused quotas to groups with eligible tracks. Up to 100 tracks, 30-day selected-track exclusion, max two songs per artist. The source is a recent-airplay snapshot, not a complete 24-hour archive; exact proportions and 100 tracks are not guaranteed. Fewer than 20 eligible tracks aborts without modifying the playlist.

## Setup

1. Create an empty Spotify playlist in your own account and note its ID (the segment after /playlist/ in its share URL).
2. Create a Spotify developer app at https://developer.spotify.com/dashboard with Web API access and redirect URI http://127.0.0.1:8765/callback. Spotify may require Premium and app-user allowlisting.
3. Clone this repository, create a Python 3.10+ virtual environment, install dependencies with pip install -r requirements.txt, then run python authorize.py locally.
4. In GitHub repository Settings > Secrets and variables > Actions > Secrets, add SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET, SPOTIFY_REFRESH_TOKEN, SPOTIFY_PLAYLIST_ID, HISTORY_KEY. Copy the last two authorization outputs as appropriate; keep HISTORY_KEY stable even when refreshing authorization. Never commit credentials, tokens or playlist IDs.
5. Run python -m unittest -v and python radio.py --dry-run locally, or use Actions > Daily radio refresh > Run workflow (dry_run enabled by default).
6. After a successful dry run, run workflow again with dry_run unchecked. This replaces ALL existing items in the specified playlist, so use a dedicated playlist. Confirm the playlist and history commit.
7. Enable automatic refresh by adding the repository Actions variable ENABLE_DAILY_REFRESH with value true. It targets 07:07 America/Toronto daily using two UTC schedules and a DST guard; GitHub may delay scheduled runs. No ChatGPT task required. If scheduled runs are disabled by GitHub inactivity policy, re-enable them in Actions.

## Privacy and failure behavior

All Spotify credentials and the playlist ID are environment variables supplied by GitHub Actions Secrets. Only HMAC track fingerprints and dates are committed to history.json; these record selections, not listening history. Do not print or share your tokens. Rotate exposed credentials immediately. The bot does not create playlists. It uses a single replace-items request, then persists history only on success. A successful Spotify write followed by a failed history push is not atomic; inspect the run and reconcile history before retrying. Reauthorization may be necessary if Spotify expires or rotates the refresh token. Public feed/API availability and live Spotify access must be tested using your account before enabling the schedule.

## Sources

- https://xmplaylist.com/docs
- https://xmplaylist.com/station
- https://developer.spotify.com/documentation/web-api
