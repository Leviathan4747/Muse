"""BrokeBeats local server.

Serves the BrokeBeats folder on this computer only (127.0.0.1) and adds one small helper:

    GET /api/spotify?url=<Spotify playlist or album link>

It reads Spotify's public embed page for that playlist or album (the same page Spotify
shows when a playlist is embedded on a website) and returns its name, cover and track list
as JSON. No Spotify account, app or key is needed. Browsers won't let a web page read
another site directly, which is why this runs here instead of inside brokebeats.html.

The embed page only lists a playlist's first 100 songs. For the rest, the helper pages
through the playlist the same way Spotify's own web player does, using the temporary
guest pass that the embed page itself hands out. That part isn't an official Spotify
API, so if Spotify changes it the helper falls back to the first 100 songs and says so.

Safety:
- Listens on 127.0.0.1 only, so nothing else on your network can reach it.
- Only contacts open.spotify.com/embed/... and api-partner.spotify.com, with a checked
  22-character playlist id.
- Only answers requests addressed to this computer (blocks DNS-rebinding tricks) and
  refuses helper requests sent from other websites.

Started by start.bat. Standard Python 3 only; nothing to install.
"""

import json
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

HELPER_VERSION = 2  # brokebeats.html asks for at least this; bump when the helper changes
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
ROOT = Path(__file__).resolve().parent
ALLOWED_HOSTS = {f"localhost:{PORT}", f"127.0.0.1:{PORT}"}
ALLOWED_ORIGINS = {f"http://localhost:{PORT}", f"http://127.0.0.1:{PORT}"}

SPOTIFY_LINK = re.compile(r"(playlist|album)[/:]([A-Za-z0-9]{22})")
NEXT_DATA = re.compile(r'<script[^>]*id="__NEXT_DATA__"[^>]*>(.*?)</script>', re.S)
BROWSER_UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Chrome/128.0 Safari/537.36")
MAX_PAGE = 8 * 1024 * 1024

# Spotify web player: the playlist-contents query, identified by the hash of its text.
# Several known versions; the first one Spotify still accepts is used.
PATHFINDER = "https://api-partner.spotify.com/pathfinder/v1/query"
PLAYLIST_QUERIES = [
    ("fetchPlaylistContents", "c56c706a062f82052d87fdaeeb300a258d2d54153222ef360682a0ee625284d9"),
    ("fetchPlaylistContents", "9c53fb83f35c6a177be88bf1b67cb080b853e86b576ed174216faa8f9164fc8f"),
    ("fetchPlaylist", "19ff1327c29e99c208c86d7a9d8f1929cfdf3d3202a0ff4253c821f1901aa94d"),
    ("fetchPlaylist", "bb67e0af06e8d6f52b531f97468ee4acd44cd0f82b988e15c2ea47b1148efc77"),
]
PAGE_SIZE = 100
MAX_TRACKS = 10000


class HelperError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def find_entity(node, depth=0):
    """The object holding `trackList` (its path has moved between Spotify page versions)."""
    if depth > 12:
        return None
    if isinstance(node, dict):
        if isinstance(node.get("trackList"), list):
            return node
        children = node.values()
    elif isinstance(node, list):
        children = node
    else:
        return None
    for child in children:
        found = find_entity(child, depth + 1)
        if found is not None:
            return found
    return None


def find_key(node, key, depth=0):
    if depth > 10:
        return None
    if isinstance(node, dict):
        if key in node and isinstance(node[key], str):
            return node[key]
        children = node.values()
    elif isinstance(node, list):
        children = node
    else:
        return None
    for child in children:
        found = find_key(child, key, depth + 1)
        if found:
            return found
    return None


def pick_cover(entity, size=640):
    sources = ((entity.get("coverArt") or {}).get("sources")) or []
    urls = [s for s in sources if isinstance(s, dict) and str(s.get("url", "")).startswith("https://")]
    if not urls:
        return ""
    # Prefer ~300-640px; embed pages often give one size with no width at all.
    urls.sort(key=lambda s: abs((s.get("width") or size) - size))
    return urls[0]["url"]


def parse_embed(page, kind):
    m = NEXT_DATA.search(page)
    if not m:
        raise HelperError(502, "Spotify's page didn't include a track list. Spotify may have changed it.")
    try:
        data = json.loads(m.group(1))
    except ValueError:
        raise HelperError(502, "Couldn't read Spotify's page.")
    entity = find_entity(data)
    if entity is None:
        raise HelperError(404, "That playlist is private, empty or doesn't exist.")
    name = str(entity.get("name") or entity.get("title") or "Spotify import")
    owner = str(entity.get("subtitle") or "")
    cover = pick_cover(entity)
    tracks = []
    for item in entity["trackList"]:
        if not isinstance(item, dict):
            continue
        if item.get("entityType") not in (None, "track"):
            continue  # podcast episodes and the like
        title = str(item.get("title") or "").strip()
        if not title:
            continue
        tracks.append({
            "title": title,
            "artist": str(item.get("subtitle") or "").strip(),
            "dur": int(item.get("duration") or 0),
            "explicit": bool(item.get("isExplicit")),
            "uri": str(item.get("uri") or ""),
        })
    return {
        "type": kind,
        "name": name,
        "owner": owner,
        "cover": cover,
        # An album's tracks all come from that album.
        "album": name if kind == "album" else "",
        "tracks": tracks,
        "token": find_key(data, "accessToken") or "",
    }


def get_json(url, token):
    req = urllib.request.Request(url, headers={
        "User-Agent": BROWSER_UA,
        "Accept": "application/json",
        "Authorization": "Bearer " + token,
        "app-platform": "WebPlayer",
        "Origin": "https://open.spotify.com",
        "Referer": "https://open.spotify.com/",
    })
    with urllib.request.urlopen(req, timeout=20) as r:
        body = r.read(MAX_PAGE + 1)
    if len(body) > MAX_PAGE:
        raise ValueError("response too large")
    return json.loads(body)


def web_player_track(item):
    data = ((item or {}).get("itemV2") or {}).get("data") or {}
    if data.get("__typename") != "Track" or not data.get("name"):
        return None  # podcast episodes, local files, removed songs
    album = data.get("albumOfTrack") or {}
    artists = ", ".join(a.get("profile", {}).get("name", "") for a in (data.get("artists") or {}).get("items", []) if a)
    return {
        "title": str(data["name"]).strip(),
        "artist": artists.strip(", "),
        "album": str(album.get("name") or ""),
        "art": pick_cover(album, 300),
        "dur": int((data.get("trackDuration") or {}).get("totalMilliseconds") or 0),
        "explicit": (data.get("contentRating") or {}).get("label") == "EXPLICIT",
        "uri": str(data.get("uri") or ""),
    }


def fetch_all_playlist_tracks(sid, token):
    """Every song in the playlist, or None if Spotify's web-player query isn't available."""
    for op, sha in PLAYLIST_QUERIES:
        tracks, offset, total = [], 0, None
        try:
            while offset < MAX_TRACKS:
                variables = {"uri": f"spotify:playlist:{sid}", "offset": offset, "limit": PAGE_SIZE}
                query = urllib.parse.urlencode({
                    "operationName": op,
                    "variables": json.dumps(variables, separators=(",", ":")),
                    "extensions": json.dumps({"persistedQuery": {"version": 1, "sha256Hash": sha}}, separators=(",", ":")),
                })
                content = get_json(f"{PATHFINDER}?{query}", token)["data"]["playlistV2"]["content"]
                items = content.get("items") or []
                if total is None:
                    total = content.get("totalCount")
                for item in items:
                    t = web_player_track(item)
                    if t:
                        tracks.append(t)
                offset += len(items)
                if not items or (total is not None and offset >= total):
                    break
            return tracks, total if total is not None else offset
        except (urllib.error.URLError, OSError, ValueError, KeyError, TypeError):
            continue  # try the next known version of the query
    return None


def fetch_spotify(link):
    m = SPOTIFY_LINK.search(link or "")
    if not m:
        raise HelperError(400, "That isn't a Spotify playlist or album link.")
    kind, sid = m.groups()
    req = urllib.request.Request(
        f"https://open.spotify.com/embed/{kind}/{sid}",
        headers={"User-Agent": BROWSER_UA, "Accept": "text/html", "Accept-Language": "en"},
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            page = r.read(MAX_PAGE + 1)
    except urllib.error.HTTPError as e:
        if e.code in (400, 404):
            raise HelperError(404, "Spotify couldn't find that playlist. Is it public?")
        raise HelperError(502, f"Spotify answered with an error ({e.code}). Try again in a moment.")
    except (urllib.error.URLError, TimeoutError, OSError):
        raise HelperError(502, "Couldn't reach Spotify. Check your internet connection.")
    if len(page) > MAX_PAGE:
        raise HelperError(502, "Spotify's page was unexpectedly large.")
    result = parse_embed(page.decode("utf-8", "replace"), kind)
    token = result.pop("token")
    result["total"] = len(result["tracks"])
    result["partial"] = False
    # The embed list stops at 100 songs; fetch the whole playlist (with album and artwork).
    if kind == "playlist" and token:
        full = fetch_all_playlist_tracks(sid, token)
        if full and full[0]:
            result["tracks"], result["total"] = full
        elif len(result["tracks"]) >= 100:
            result["partial"] = True
    elif kind == "playlist" and len(result["tracks"]) >= 100:
        result["partial"] = True
    return result


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def log_message(self, fmt, *args):
        pass  # keep the server window quiet

    def send_json(self, status, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.headers.get("Host", "") not in ALLOWED_HOSTS:
            self.send_error(403, "Wrong host")
            return
        url = urlparse(self.path)
        if not url.path.startswith("/api/"):
            super().do_GET()
            return
        origin = self.headers.get("Origin")
        site = self.headers.get("Sec-Fetch-Site")
        if (origin and origin not in ALLOWED_ORIGINS) or (site and site not in ("same-origin", "none")):
            self.send_json(403, {"error": "Not allowed from other sites."})
            return
        if url.path == "/api/ping":
            self.send_json(200, {"ok": True, "helper": HELPER_VERSION})
        elif url.path == "/api/spotify":
            link = (parse_qs(url.query).get("url") or [""])[0][:300]
            try:
                result = fetch_spotify(link)
                result["helper"] = HELPER_VERSION
                self.send_json(200, result)
            except HelperError as e:
                self.send_json(e.status, {"error": str(e)})
        else:
            self.send_json(404, {"error": "Unknown helper request."})

    def do_HEAD(self):
        if self.headers.get("Host", "") not in ALLOWED_HOSTS:
            self.send_error(403, "Wrong host")
            return
        super().do_HEAD()


def main():
    handler = partial(Handler, directory=str(ROOT))
    handler.func.extensions_map.update({".js": "text/javascript", ".mjs": "text/javascript"})
    server = ThreadingHTTPServer(("127.0.0.1", PORT), handler)
    print(f"BrokeBeats is running at http://localhost:{PORT}/brokebeats.html")
    print("Keep this window open while you use BrokeBeats. Close it to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
