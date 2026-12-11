"""AI-assisted personal radio playlist automation; no AI API used at runtime."""
import argparse
import collections
import datetime as dt
import hashlib
import hmac
import json
import os
from pathlib import Path
import random
import re
import time
import unicodedata
from urllib.parse import urljoin, urlsplit
from zoneinfo import ZoneInfo
import requests

ROOT = Path(__file__).resolve().parent
BASE = "https://xmplaylist.com"
TOKEN = "https://accounts.spotify.com/api/token"
API = "https://api.spotify.com/v1"
ID = re.compile(r"[A-Za-z0-9]{22}\Z")
UA = {"User-Agent": "spotify-radio-bot/1.0 (personal playlist refresh)"}


def request(method, url, **kwargs):
    for attempt in range(4):
        try:
            r = requests.request(method, url, timeout=30, **kwargs)
        except requests.RequestException:
            if method == "GET" and attempt < 3:
                time.sleep(2 ** attempt)
                continue
            raise RuntimeError("Network request failed") from None
        if (r.status_code == 429 or (method == "GET" and r.status_code >= 500)) and attempt < 3:
            try:
                delay = int(r.headers.get("Retry-After", 2 ** attempt))
            except ValueError:
                delay = 2 ** attempt
            if delay > 120:
                raise RuntimeError("Rate limited; retry later")
            time.sleep(max(1, delay))
            continue
        if not r.ok:
            raise RuntimeError(f"{method} failed with HTTP {r.status_code}")
        return r.json() if r.content else {}
    raise RuntimeError("Request retries exhausted")


def validate(config):
    if not 1 <= config["min_tracks"] <= config["target_tracks"] <= 100 or config["no_repeat_days"] < 1 or config["max_tracks_per_artist"] < 1:
        raise ValueError("Invalid selection limits")
    seen = set()
    groups = config["groups"]
    if not groups or not any(g["weight"] > 0 for g in groups.values()):
        raise ValueError("Positive genre weights required")
    for group in groups.values():
        stations = set(map(str, group["stations"]))
        if not isinstance(group["weight"], int) or group["weight"] < 0 or not stations or seen & stations:
            raise ValueError("Invalid weight or duplicate station assignment")
        seen.update(stations)


def station_map(stations, config):
    numbers = {str(n): name for name, g in config["groups"].items()
               if g["weight"] > 0 for n in g["stations"]}
    mapping = {}
    for station in stations:
        number = station.get("number", station.get("channelNumber", station.get("stationNumber")))
        genre = numbers.get(str(number))
        if not genre or station.get("isVisible") is False:
            continue
        for field in ("id", "channelId", "stationId", "slug", "deeplink"):
            value = station.get(field)
            if isinstance(value, (str, int)) and value != "":
                mapping[str(value)] = genre
    return mapping


def spotify_id(value):
    if isinstance(value, dict):
        for field in ("id", "trackId", "spotifyId", "uri", "url"):
            candidate = spotify_id(value.get(field))
            if candidate:
                return candidate
        return ""
    if not isinstance(value, str):
        return ""
    if ID.fullmatch(value):
        return value
    if value.startswith("spotify:track:"):
        value = value.removeprefix("spotify:track:")
        return value if ID.fullmatch(value) else ""
    u = urlsplit(value)
    if u.netloc == "open.spotify.com" and u.path.startswith("/track/"):
        candidate = u.path.split("/")[2]
        return candidate if ID.fullmatch(candidate) else ""
    return ""


def parse_row(row, mapping, numbers):
    channel = None
    for value in (row.get("channelId"), row.get("stationId"), row.get("channel"), row.get("station")):
        if isinstance(value, dict):
            for field in ("id", "channelId", "stationId", "slug", "deeplink"):
                candidate = value.get(field)
                if str(candidate) in mapping:
                    channel = str(candidate)
                    break
            if channel:
                break
        elif isinstance(value, (str, int)) and str(value) in mapping:
            channel = str(value)
            break
    genre = mapping.get(channel)
    if not genre:
        for obj in (row, row.get("channel"), row.get("station")):
            if not isinstance(obj, dict):
                continue
            for field in ("channelNumber", "stationNumber", "number"):
                number = str(obj.get(field))
                if number in numbers:
                    genre, channel = numbers[number], "number:" + number
                    break
            if genre:
                break
    if not genre:
        return None, "station"
    track = row.get("track") or row.get("song") or {}
    if not isinstance(track, dict):
        return None, "metadata"
    sid = ""
    for obj in (row, track):
        for field in ("spotify", "spotifyId", "spotifyTrackId", "spotifyUri", "spotifyUrl"):
            sid = spotify_id(obj.get(field))
            if sid:
                break
        if sid:
            break
    if not sid:
        return None, "spotify_id"
    title = track.get("title") or track.get("name") or row.get("title")
    artists = track.get("artists") or track.get("artist") or row.get("artists") or row.get("artist") or []
    if isinstance(artists, (str, dict)):
        artists = [artists]
    names = []
    if isinstance(artists, list):
        for artist in artists:
            value = artist.get("name") if isinstance(artist, dict) else artist
            if isinstance(value, str) and value.strip():
                names.append(normalize(value))
    if not isinstance(title, str) or not title.strip() or not names:
        return None, "metadata"
    return (genre, channel, sid, title, sorted(set(names))), None


def fetch_stations():
    url = BASE + "/api/station"
    visited = set()
    stations = []
    while url:
        if url in visited or len(visited) >= 20:
            raise RuntimeError("Station pagination loop or limit")
        visited.add(url)
        page = request("GET", url, headers=UA)
        stations.extend(page["results"])
        url = urljoin(BASE, page["next"]) if page.get("next") else None
        if url and (urlsplit(url).scheme != "https" or urlsplit(url).netloc != "xmplaylist.com"):
            raise RuntimeError("Unexpected station pagination URL")
    return stations


def normalize(value):
    return " ".join(unicodedata.normalize("NFKC", value).casefold().split())


def digest(key, value):
    return hmac.new(key.encode(), value.encode(), hashlib.sha256).hexdigest()


def select(rows, stations, history, key, today, config):
    cutoff = today - dt.timedelta(days=config["no_repeat_days"])
    recent = {k:v for k,v in history.items() if dt.date.fromisoformat(v) > cutoff}
    mapping = station_map(stations, config)
    weights = {n:g["weight"] for n,g in config["groups"].items() if g["weight"] > 0}
    pools = collections.defaultdict(list)
    numbers = {str(n): name for name, g in config["groups"].items()
               if g["weight"] > 0 for n in g["stations"]}
    rejected = collections.Counter()
    for row in rows:
        parsed, reason = parse_row(row, mapping, numbers)
        if reason:
            rejected[reason] += 1
            continue
        genre, channel, sid, title, names = parsed
        keys = [digest(key, "song:" + json.dumps([normalize(title), names])), digest(key, "id:" + sid)]
        if any(k in recent for k in keys):
            rejected["history"] += 1
            continue
        pools[genre].append((sid, names, keys, channel))
    print(f"Station directory: {len(stations)} records; mapped aliases: {len(mapping)}")
    print(f"Candidate pools: {dict((g, len(p)) for g, p in pools.items())}; rejected: {dict(rejected)}")
    if rows and not pools:
        # Public source metadata only; never log environment, tokens or headers.
        print("Public feed sample:", json.dumps(rows[0], ensure_ascii=True)[:3000])
        if stations:
            print("Public station sample:", json.dumps(stations[0], ensure_ascii=True)[:1800])
    rng = random.Random(today.isoformat())
    for pool in pools.values():
        rng.shuffle(pool)
    counts = collections.Counter()
    genre_counts = collections.Counter()
    station_counts = collections.Counter()
    used = set(recent)
    selected = []
    active = set(pools)
    while active and len(selected) < config["target_tracks"]:
        # Weighted fair scheduling: choose the genre with the lowest next
        # normalized allocation. Exhausted groups automatically redistribute.
        genre = min(active, key=lambda g: ((genre_counts[g]+1)/weights[g], g))
        pool = pools[genre]
        # Prefer the least-used station within this genre.
        while pool:
            i = min(range(len(pool)), key=lambda i: station_counts[pool[i][3]])
            sid, names, keys, channel = pool.pop(i)
            if any(k in used for k in keys) or any(counts[a] >= config["max_tracks_per_artist"] for a in names):
                continue
            selected.append("spotify:track:" + sid)
            counts.update(names)
            genre_counts[genre] += 1
            station_counts[channel] += 1
            used.update(keys)
            recent.update({k:today.isoformat() for k in keys})
            break
        if not pool:
            active.remove(genre)
    rng.shuffle(selected)
    return selected, recent, dict(genre_counts)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--force-refresh", action="store_true", help="Allow an extra same-day refresh; history filters still apply")
    args = parser.parse_args()
    config = json.loads((ROOT / "config.json").read_text())
    validate(config)
    today = dt.datetime.now(ZoneInfo("America/Toronto")).date()
    path = ROOT / "history.json"
    state = json.loads(path.read_text())
    if state.get("last_success") == today.isoformat() and not args.dry_run and not args.force_refresh:
        print("Already refreshed today.")
        return
    key = os.environ.get("HISTORY_KEY") or ("dry-run-only" if args.dry_run else "")
    if not key:
        raise RuntimeError("Missing HISTORY_KEY")
    stations = fetch_stations()
    rows = request("GET", BASE + "/api/feed", headers=UA)["results"]
    selected, recent, genres = select(rows, stations, state["seen"], key, today, config)
    print(f"Feed: {len(rows)} records; selected: {len(selected)}; genres: {genres}")
    if len(selected) < config["min_tracks"]:
        raise RuntimeError("Too few fresh tracks; preserving existing playlist")
    if args.dry_run:
        print("Dry run: no playlist or history changes.")
        return
    env = {k:os.environ.get(k, "") for k in ("SPOTIFY_CLIENT_ID","SPOTIFY_CLIENT_SECRET","SPOTIFY_REFRESH_TOKEN","SPOTIFY_PLAYLIST_ID")}
    if not all(env.values()) or not ID.fullmatch(env["SPOTIFY_PLAYLIST_ID"]):
        raise RuntimeError("Missing Spotify secrets or invalid playlist ID")
    token = request("POST", TOKEN, auth=(env["SPOTIFY_CLIENT_ID"], env["SPOTIFY_CLIENT_SECRET"]), data={"grant_type":"refresh_token","refresh_token":env["SPOTIFY_REFRESH_TOKEN"]})
    if token.get("refresh_token") and token["refresh_token"] != env["SPOTIFY_REFRESH_TOKEN"]:
        raise RuntimeError("Refresh token rotated; repeat local authorization")
    # Only replace items in the configured playlist; never create a new one.
    result = request("PUT", API + "/playlists/" + env["SPOTIFY_PLAYLIST_ID"] + "/items", headers={"Authorization":"Bearer " + token["access_token"]}, json={"uris":selected})
    if not result.get("snapshot_id"):
        raise RuntimeError("Spotify did not confirm update")
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps({"last_success":today.isoformat(),"seen":recent}, indent=2, sort_keys=True) + "\n")
    tmp.replace(path)
    stats_path = ROOT / "stats.json"
    stats = json.loads(stats_path.read_text()) if stats_path.exists() else {"runs": []}
    stats["runs"].append({
        "updated_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "date": today.isoformat(),
        "tracks": len(selected),
        "feed_records": len(rows),
        "genres": genres,
        "weights": {g: v["weight"] for g, v in config["groups"].items()},
        "forced": args.force_refresh,
    })
    stats["runs"] = stats["runs"][-90:]
    stats_tmp = stats_path.with_suffix(".tmp")
    stats_tmp.write_text(json.dumps(stats, indent=2) + "\n")
    stats_tmp.replace(stats_path)
    print(f"Replaced existing playlist with {len(selected)} tracks.")


if __name__ == "__main__":
    main()
