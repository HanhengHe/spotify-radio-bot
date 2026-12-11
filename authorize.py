"""Run locally once; copy secrets directly into GitHub, never commit them."""
import getpass
import secrets
import time
import urllib.parse as url
import webbrowser
from http.server import BaseHTTPRequestHandler, HTTPServer
import requests

REDIRECT = "http://127.0.0.1:8765/callback"

def main():
    client_id = input("Spotify client ID: ").strip()
    client_secret = getpass.getpass("Spotify client secret: ")
    state = secrets.token_urlsafe(32)
    result = {}

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass
        def do_GET(self):
            parsed = url.urlsplit(self.path)
            params = url.parse_qs(parsed.query)
            if parsed.path != "/callback" or params.get("state") != [state]:
                self.send_error(400, "Invalid callback")
                return
            result["code"] = params.get("code", [None])[0]
            result["done"] = True
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"Authorization received. Return to your terminal.")

    with HTTPServer(("127.0.0.1", 8765), Handler) as server:
        server.timeout = 1
        auth_url = "https://accounts.spotify.com/authorize?" + url.urlencode({"client_id":client_id,"response_type":"code","redirect_uri":REDIRECT,"state":state,"scope":"playlist-modify-private playlist-modify-public","show_dialog":"true"})
        print("Open locally if browser does not open:\n" + auth_url)
        webbrowser.open(auth_url)
        deadline = time.monotonic() + 180
        while not result.get("done") and time.monotonic() < deadline:
            server.handle_request()
        if not result.get("code"):
            raise SystemExit("No valid authorization code received.")
    r = requests.post("https://accounts.spotify.com/api/token", auth=(client_id,client_secret),data={"grant_type":"authorization_code","code":result["code"],"redirect_uri":REDIRECT},timeout=30)
    if not r.ok:
        raise SystemExit(f"Token exchange failed: HTTP {r.status_code}")
    print("SPOTIFY_REFRESH_TOKEN (copy directly into GitHub Secrets):")
    print(r.json()["refresh_token"])
    print("HISTORY_KEY (generate once; preserve existing key on reauthorization):")
    print(secrets.token_hex(32))

if __name__ == "__main__":
    main()
