"""Muse local server.

Serves the Muse folder on this computer only (127.0.0.1) and adds one small helper:

    GET /api/spotify?url=<Spotify playlist or album link>

It reads Spotify's public embed page for that playlist or album (the same page Spotify
shows when a playlist is embedded on a website) and returns its name, cover and track list
as JSON. No Spotify account, app or key is needed. Browsers won't let a web page read
another site directly, which is why this runs here instead of inside muse.html.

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

It also saves songs' audio into the Music folder on request (see "Downloads" below).
Those endpoints only accept requests from Muse itself.

Started by start.bat. Standard Python 3 only; the downloader (yt-dlp.exe and deno.exe)
is put in the tools folder here when you ask for it in Settings.
"""

import hashlib
import json
import mimetypes
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import unicodedata
import zipfile
import urllib.error
import urllib.parse
import urllib.request
from collections import deque
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

HELPER_VERSION = 8  # muse.html asks for at least this; bump when the helper changes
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
            "dur": _int(item.get("duration")),
        })
    return {
        "type": kind,
        "name": name,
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


def _int(x):
    """A whole number from Spotify's data, or 0 if it isn't one (its format can change)."""
    try:
        return int(float(x or 0))
    except (TypeError, ValueError):
        return 0


def web_player_track(item):
    data = ((item or {}).get("itemV2") or {}).get("data") or {}
    if not isinstance(data, dict) or data.get("__typename") != "Track" or not data.get("name"):
        return None  # podcast episodes, local files, removed songs
    album = data.get("albumOfTrack") or {}
    artists = ", ".join(str((a.get("profile") or {}).get("name") or "")
                        for a in (data.get("artists") or {}).get("items") or [] if isinstance(a, dict))
    return {
        "title": str(data["name"]).strip(),
        "artist": artists.strip(", "),
        "album": str(album.get("name") or ""),
        "art": pick_cover(album, 300),
        "dur": _int((data.get("trackDuration") or {}).get("totalMilliseconds")),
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
        except (urllib.error.URLError, OSError, ValueError, KeyError, TypeError, AttributeError):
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


# ============================================================================
# Downloads: saves songs' audio into the Music folder with yt-dlp.
# ============================================================================
# The downloader is two ready-made programs in the tools folder, fetched from their
# official GitHub releases when you choose Install downloader in Settings:
#   tools/yt-dlp.exe  - the downloader itself (one file, everything built in)
#   tools/deno.exe    - the JavaScript engine yt-dlp needs to read YouTube pages
# Nothing is installed anywhere else. Songs are saved as M4A (YouTube's own AAC audio,
# no re-encoding, no ffmpeg needed), named "Artist - Title.m4a", and listed in
# Music/muse-downloads.json. Songs downloaded from a playlist go in a folder named after it
# (Music/Road Trip/...); everything else goes straight into Music. A song in several playlists
# has a copy in each playlist's folder, so every folder holds its whole playlist. A song downloads under a temporary name ("<video id>.downloading.m4a")
# and gets its real name only once it's complete, so a cut-off download never looks finished.

MUSIC = ROOT / "Music"
TOOLS = ROOT / "tools"
OLD_TOOLS = TOOLS / "python"  # earlier versions installed a Python copy of yt-dlp here
WINDOWS = os.name == "nt"
YTDLP = TOOLS / ("yt-dlp.exe" if WINDOWS else "yt-dlp")
DENO = TOOLS / ("deno.exe" if WINDOWS else "deno")
YTDLP_URL = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/" + ("yt-dlp.exe" if WINDOWS else "yt-dlp_linux")
DENO_URL = "https://github.com/denoland/deno/releases/latest/download/" + (
    "deno-x86_64-pc-windows-msvc.zip" if WINDOWS else "deno-x86_64-unknown-linux-gnu.zip")
NO_WINDOW = {"creationflags": 0x08000000} if WINDOWS else {}  # run without flashing a console
INDEX = MUSIC / "muse-downloads.json"
LEGACY_INDEX = MUSIC / "brokebeats-downloads.json"
YT_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")
PLAYLIST_ID = re.compile(r"^[A-Za-z0-9_-]{1,100}$")  # the app's playlist ids
OLD_NAME = re.compile(r"^(.+) \[[A-Za-z0-9_-]{11}\](\.\w+)$")  # "Artist - Title [videoId].m4a", before Muse
LIVE_WORDS = ("live", "live at", "live from", "live in", "in concert", "concert", "unplugged", "tour",
              "session", "sessions", "bbc", "mtv", "festival", "performance", "rehearsal")
AVOID = tuple(re.escape(w) for w in LIVE_WORDS) + tuple(re.escape(w) for w in (
    "cover", "karaoke", "remix", "rmx", "sped up", "speed up", "slowed", "nightcore", "reverb", "8d",
    "instrumental", "acapella", "a cappella", "acoustic", "demo", "extended", "edit", "1 hour", "10 hours",
    "loop", "reaction", "tutorial", "lesson", "bass boosted", "full album", "mashup", "tribute", "parody"))
LIVE_WORDS = tuple(re.escape(w) for w in LIVE_WORDS)
MAX_QUEUE = 5000

# Several songs download at once: 3 unless Settings → Downloads says otherwise (1-4).
# Without an account, YouTube allows about 300 songs an hour. Past that it answers
# "This content isn't available, try again later" for a while, so Muse starts at
# most HOUR_LIMIT songs in any hour, and when YouTube does ask it to slow down, it puts
# the song back in line and waits (longer each time it happens again in a row).
PARALLEL_DEFAULT, PARALLEL_MAX = 3, 4
HOUR_LIMIT = 250
COOLDOWNS = (15 * 60, 30 * 60, 60 * 60)
MAX_WAITS = 4  # a song YouTube turns away this many times is marked as failed
RATE_LIMITED = re.compile(r"try again later|confirm you.{0,3}re not a bot|HTTP Error 429|Too Many Requests", re.I)
# YouTube asking to prove this isn't a bot: waiting longer is what helps (or a newer yt-dlp),
# so it pauses everything for an hour instead of failing songs one by one.
BOT_CHECK = re.compile(r"confirm you.{0,3}re not a bot|sign in to confirm", re.I)
BOT_PAUSE = 60 * 60
SAVE_DELAY = 1.5  # seconds: the list of saved songs is written at most this often


class RateLimited(Exception):
    """YouTube asked Muse to slow down."""

    @property
    def bot(self):
        return bool(BOT_CHECK.search(str(self)))


# Latin letters beyond plain a-z (their accents, and blocks like Latin Extended Additional) are
# dropped as before; letters from other scripts (Korean, Japanese, Cyrillic, Greek...) are kept.
# The same rule as norm() in muse.html.
_LATIN_EXTRA = ((0x1AB0, 0x1AFF), (0x1D00, 0x1EFF), (0x20D0, 0x20FF), (0x2C60, 0x2C7F),
                (0xA720, 0xA7FF), (0xAB30, 0xAB6F), (0xFE20, 0xFE2F))


def _other_script(c):
    cp = ord(c)
    if cp < 0x370 or any(a <= cp <= b for a, b in _LATIN_EXTRA):
        return False
    return unicodedata.category(c)[0] in "LNM"


def _norm(s):
    """Comparable text: "Don’t Stop" → "dont stop". Titles in other scripts keep their letters,
    so a Korean or Japanese title can still be told apart from another one."""
    s = re.sub(r"['’‘`]", "", str(s or ""))  # "Don’t" and "Don't" both become "dont"
    out = []
    for c in unicodedata.normalize("NFKD", s).lower():
        if ("a" <= c <= "z") or ("0" <= c <= "9") or _other_script(c):
            out.append(c)
        elif ord(c) < 128:
            out.append(" ")
        # anything else (Latin accents, symbols) is dropped, as it always was
    return re.sub(r" +", " ", "".join(out)).strip()


def _clean_title(s):
    s = re.sub(r"\s*[\(\[](?:feat\.?|ft\.?|featuring|with)\s[^\)\]]*[\)\]]", "", str(s or ""), flags=re.I)
    s = re.sub(r"\s*[\(\[][^\)\]]*\b(?:remaster(?:ed)?|version|edit|mono|stereo|explicit|clean|bonus|deluxe)\b[^\)\]]*[\)\]]", "", s, flags=re.I)
    s = re.sub(r"\s+-\s+[^-]*\b(?:remaster(?:ed)?|version|edit|mono|stereo)\b[^-]*$", "", s, flags=re.I)
    return s.strip() or str(s or "")


def _first_artist(s):
    return re.split(r"\s*(?:,|;|&|\sfeat\.?\s|\sft\.?\s|\sfeaturing\s|\sx\s)\s*", str(s or ""), flags=re.I)[0].strip()


WINDOWS_RESERVED = {"CON", "PRN", "AUX", "NUL", *(f"COM{i}" for i in range(1, 10)), *(f"LPT{i}" for i in range(1, 10))}


def _safe_name(s, limit=80):
    """A file or folder name Windows accepts, made from a song or playlist name."""
    s = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "", str(s or "")).strip(" .")
    s = re.sub(r"\s+", " ", s)
    s = s[:limit].rstrip(" .") or "Untitled"
    return s + " _" if s.upper() in WINDOWS_RESERVED else s


def _free_path(folder, base, ext):
    """folder/base.ext, or "base (2).ext", "base (3).ext"… if that name is taken."""
    path, n = folder / f"{base}{ext}", 1
    while path.exists():
        n += 1
        path = folder / f"{base} ({n}){ext}"
    return path


def _rel(path):
    """A path inside Music as the index writes it: "Road Trip/Artist - Title.m4a"."""
    return path.relative_to(MUSIC).as_posix()


def _in_music(rel):
    """The file for an index path, if it really is inside the Music folder (else None)."""
    f = (MUSIC / str(rel or "")).resolve()
    return f if MUSIC.resolve() in f.parents else None


def _copy_whole(src, dest):
    """Copies under a temporary name ("….copying.m4a") and renames it once complete, so a copy
    cut off when the server closes is cleared away at the next start instead of being left
    behind as a short song that looks finished."""
    tmp = dest.with_name(f"{dest.stem}.copying{dest.suffix}")
    try:
        shutil.copyfile(src, tmp)
        os.replace(tmp, dest)
    except OSError:
        tmp.unlink(missing_ok=True)
        raise


class Downloads:
    def __init__(self):
        self.lock = threading.RLock()
        self.changed = threading.Condition(self.lock)  # wakes workers that are waiting
        self.items = {}      # track key -> saved song; its "copies" map playlist id ("" = none) -> file
        self.folders = {}    # playlist id -> its folder's name inside Music
        self.organized = True  # False: saved before playlist folders, not yet sorted into them
        self.queue = []      # jobs, oldest first
        self.next_id = 1
        self.install = {"running": False, "message": "", "ok": None}
        self.parallel = PARALLEL_DEFAULT  # songs downloading at once
        self.workers = []    # worker threads, each downloading one song at a time
        self.started = deque()  # when recent songs started (for the hourly limit)
        self.hold_until = 0.0   # no new song starts before this time,
        self.hold_why = ""      # because of "hour" (our limit) or "youtube" (YouTube said wait)
        self.cooldowns = 0      # "try again later"s in a row
        self.busy_videos = set()  # YouTube ids being saved right now
        self._version = None
        self.items_ver = 0      # goes up whenever the saved songs change (the app's poll skips them otherwise)
        self.run_id = format(int(time.time() * 1000), "x")  # so a restarted server's versions never match an old one's
        self.save_at = 0.0      # when the pending write of the list is due (0 = none pending)
        self._load()
        # Songs still waiting when Muse's server last closed carry on now.
        if self.queue and self.ready():
            self._ensure_workers()
        threading.Thread(target=self.version, daemon=True).start()  # ready before the first poll asks

    # ---------- saved songs ----------
    def _load(self):
        try:
            # Downloads saved before the rebrand are listed in the old index; the next save
            # writes Muse's.
            source_index = INDEX if INDEX.exists() else LEGACY_INDEX
            data = json.loads(source_index.read_text("utf-8"))
            self.folders = {str(k): str(v) for k, v in (data.get("folders") or {}).items()}
            for it in data.get("items", []):
                # Before playlist folders an entry had one "file", straight in Music.
                copies = it.get("copies") or ({"": it["file"]} if it.get("file") else {})
                copies = {str(pl): rel for pl, rel in copies.items() if (f := _in_music(rel)) and f.is_file()}
                if it.get("key") and copies:
                    it["copies"] = copies
                    it["file"] = it.get("file") if it.get("file") in copies.values() else next(iter(copies.values()))
                    self.items[it["key"]] = it
            self.organized = bool(data.get("organized")) or not self.items
            # The download queue is saved with the list, so closing the server (start.bat
            # restarts it after an update) doesn't lose songs that were still waiting.
            for j in data.get("pending") or []:
                if isinstance(j, dict) and j.get("key") and j.get("title"):
                    self.queue.append(dict(j, id=self.next_id, state="queued", progress=0.0, error=""))
                    self.next_id += 1
        except (OSError, ValueError, AttributeError, TypeError):
            pass
        for pattern in ("*.downloading.*", "*.copying.*"):  # cut off when Muse last closed
            for leftover in MUSIC.rglob(pattern):
                try:
                    leftover.unlink()
                except OSError:
                    pass
        if self._rename_old_files():
            self._save()

    def _rename_old_files(self):
        """Drops the video id that older versions put in file names:
        "Artist - Title [xwTPvcPYaOo].m4a" becomes "Artist - Title.m4a". True if any changed."""
        renamed = {}  # old index path -> new one (two songs can share one file)
        for it in self.items.values():
            for old in it["copies"].values():
                m = OLD_NAME.match(old)
                if not m or old in renamed:
                    continue
                new = _free_path(MUSIC, m.group(1), m.group(2))
                try:
                    (MUSIC / old).rename(new)
                except OSError:
                    continue  # open in another program: try again next time
                renamed[old] = _rel(new)
        for it in self.items.values():
            it["copies"] = {pl: renamed.get(rel, rel) for pl, rel in it["copies"].items()}
            it["file"] = renamed.get(it["file"], it["file"])
        return bool(renamed)

    def _save(self):
        """Marks the list of saved songs (and the waiting downloads) for writing. It's written a
        moment later by a background thread, once for any burst of changes, and outside the
        lock: rewriting a list of thousands of songs after every one that finished held up
        every other request. Call with self.lock held."""
        self.items_ver += 1
        if not self.save_at:
            self.save_at = time.time() + SAVE_DELAY
            threading.Thread(target=self._save_later, daemon=True).start()

    def _save_later(self):
        time.sleep(max(0.0, self.save_at - time.time()))
        self.flush()

    def flush(self):
        """Writes the list now, if a write is pending."""
        with self.lock:
            if not self.save_at:
                return
            self.save_at = 0.0
            pending = [{k: j[k] for k in ("key", "title", "artist", "album", "art", "dur", "ytId", "auto", "pl", "copy")}
                       for j in self.queue if j["state"] in ("queued", "working")]
            data = {"version": 2, "organized": self.organized, "folders": dict(self.folders),
                    "items": [dict(it, copies=dict(it["copies"])) for it in self.items.values()], "pending": pending}
        try:
            MUSIC.mkdir(exist_ok=True)
            tmp = INDEX.with_suffix(".tmp")
            tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), "utf-8")
            os.replace(tmp, INDEX)
        except OSError:
            with self.lock:  # the file is locked (antivirus, a backup program): try again soon
                if not self.save_at:
                    self.save_at = time.time() + 5
                    threading.Thread(target=self._save_later, daemon=True).start()

    # ---------- playlist folders ----------
    def _folder(self, pl, name):
        """The folder inside Music for playlist id `pl` ("" = straight into Music), named after
        the playlist the first time it's needed. Call with self.lock held."""
        if not pl:
            return ""
        if pl not in self.folders:
            base = _safe_name(name or "Playlist", 60)
            taken = {f.lower() for f in self.folders.values()}
            folder, n = base, 1
            while folder.lower() in taken:  # two playlists with the same name
                n += 1
                folder = f"{base} ({n})"
            self.folders[pl] = folder
        return self.folders[pl]

    def rename_folder(self, pl, name):
        """Follows a playlist rename. False if the folder couldn't be renamed (a song in it is
        playing, or it's open in File Explorer); it keeps its old name then."""
        with self.lock:
            old = self.folders.get(pl)
            if not old:
                return True
            base = _safe_name(name or "Playlist", 60)
            taken = {f.lower() for p, f in self.folders.items() if p != pl}
            new, n = base, 1
            while new.lower() in taken or (new.lower() != old.lower() and (MUSIC / new).exists()):
                n += 1
                new = f"{base} ({n})"
            if new == old:
                return True
            try:
                if (MUSIC / old).is_dir():
                    (MUSIC / old).rename(MUSIC / new)
            except OSError:
                return False
            self.folders[pl] = new
            for it in self.items.values():
                it["copies"] = {p: new + rel[len(old):] if rel.startswith(old + "/") else rel
                                for p, rel in it["copies"].items()}
                it["file"] = new + it["file"][len(old):] if it["file"].startswith(old + "/") else it["file"]
            self._save()
            return True

    def organize(self, playlists):
        """Sorts songs saved before playlist folders existed into them, once: a song in one or
        more playlists moves into the first one's folder and is copied into the others'. Songs
        in no playlist stay in Music. `playlists` is [{"id", "name", "keys": [track keys]}]."""
        with self.lock:
            if self.organized:
                return 0
            names, lists_of = {}, {}
            for p in playlists:
                pid = str(p.get("id") or "")
                if not PLAYLIST_ID.match(pid):
                    continue
                names[pid] = str(p.get("name") or "")
                for key in p.get("keys") or []:
                    lists_of.setdefault(str(key), [])
                    if pid not in lists_of[str(key)]:
                        lists_of[str(key)].append(pid)
            loose = {}  # file straight in Music -> the saved songs using it
            for it in self.items.values():
                if it["copies"].get(""):
                    loose.setdefault(it["copies"][""], []).append(it)
            sorted_n = 0
            for rel, its in loose.items():
                wanted = [(it, pid) for it in its for pid in lists_of.get(it["key"], [])]
                if not wanted:
                    continue
                keep_loose = any(not lists_of.get(it["key"]) for it in its)  # still used outside playlists
                src, placed, first = MUSIC / rel, {}, None
                for it, pid in wanted:
                    if pid not in placed:
                        folder = MUSIC / self._folder(pid, names[pid])
                        dest = _free_path(folder, Path(rel).stem, Path(rel).suffix)
                        try:
                            folder.mkdir(exist_ok=True)
                            if first is None and not keep_loose:
                                src.rename(dest)  # the first playlist's folder gets the file itself…
                            else:
                                _copy_whole(first or src, dest)  # …the others get copies
                            placed[pid] = dest
                            first = first or dest
                        except OSError:
                            placed[pid] = None  # open in another program: left out this time
                    if placed[pid]:
                        it["copies"][pid] = _rel(placed[pid])
                if first and not keep_loose:  # the loose file moved into a playlist folder
                    for it in its:
                        it["copies"].pop("", None)
                        it["copies"] = it["copies"] or {next(p for p, d in placed.items() if d == first): _rel(first)}
                for it in its:
                    if it["file"] not in it["copies"].values():
                        it["file"] = next(iter(it["copies"].values()))
                sorted_n += len(its)
            self.organized = True
            self._save()
            return sorted_n

    # ---------- the two tools ----------
    def ready(self):
        return YTDLP.is_file()

    def version(self):
        if not self.ready():
            return ""
        if self._version is None:
            try:
                r = subprocess.run([str(YTDLP), "--version"], capture_output=True, text=True, timeout=30, **NO_WINDOW)
                self._version = r.stdout.strip().splitlines()[0] if r.returncode == 0 and r.stdout.strip() else ""
            except (OSError, subprocess.SubprocessError, IndexError):
                self._version = ""
        return self._version

    def run_install(self):
        with self.lock:
            if self.install["running"]:
                return
            self.install = {"running": True, "message": "Downloading yt-dlp…", "ok": None}
        threading.Thread(target=self._install, daemon=True).start()

    def _fetch(self, url, dest):
        """Downloads one file to dest (via a temporary name, so a failed download never
        leaves a broken program behind)."""
        tmp = dest.with_name(dest.name + ".part")
        req = urllib.request.Request(url, headers={"User-Agent": "Muse"})
        with urllib.request.urlopen(req, timeout=60) as r, open(tmp, "wb") as f:
            shutil.copyfileobj(r, f, 1 << 20)
        os.replace(tmp, dest)

    def _install(self):
        ok, msg = True, ""
        try:
            TOOLS.mkdir(parents=True, exist_ok=True)
            self._fetch(YTDLP_URL, YTDLP)
            if not WINDOWS:
                YTDLP.chmod(0o755)
            with self.lock:
                self.install["message"] = "Downloading Deno (lets yt-dlp read YouTube)…"
            zpath = TOOLS / "deno.zip"
            self._fetch(DENO_URL, zpath)
            with zipfile.ZipFile(zpath) as z:
                member = next(n for n in z.namelist() if n.split("/")[-1] == DENO.name)
                with z.open(member) as src, open(DENO.with_name(DENO.name + ".part"), "wb") as out:
                    shutil.copyfileobj(src, out, 1 << 20)
            os.replace(DENO.with_name(DENO.name + ".part"), DENO)
            if not WINDOWS:
                DENO.chmod(0o755)
            zpath.unlink()
            # The older setup's folder of Python packages isn't needed any more.
            if OLD_TOOLS.is_dir():
                shutil.rmtree(OLD_TOOLS, ignore_errors=True)
        except Exception as e:  # network trouble, antivirus, a full disk…
            ok, msg = False, f"Couldn't install the downloader: {e}"
        self._version = None
        if ok and not self.version():
            ok, msg = False, "yt-dlp was downloaded but won't start. Your antivirus may have blocked it."
        with self.lock:
            self.install = {"running": False, "ok": ok,
                            "message": msg or f"Downloader ready (yt-dlp {self.version()})."}

    def _run(self, args, timeout):
        cmd = [str(YTDLP), "--no-warnings", "--ignore-config", "--socket-timeout", "20"]
        if DENO.is_file():
            cmd += ["--js-runtimes", f"deno:{DENO}"]
        return subprocess.run(cmd + args, capture_output=True, text=True, encoding="utf-8",
                              errors="replace", timeout=timeout, **NO_WINDOW)

    # ---------- queue ----------
    def add(self, songs, playlist=None):
        """Queues songs. With `playlist` ({"id", "name"}) they're saved in that playlist's folder,
        copied there if they're already saved somewhere else."""
        added = 0
        pl = str((playlist or {}).get("id") or "") if isinstance(playlist, dict) else ""
        if pl and not PLAYLIST_ID.match(pl):
            pl = ""
        with self.lock:
            if pl:
                self._folder(pl, str(playlist.get("name") or ""))
            queued = {(j["key"], j["pl"]) for j in self.queue if j["state"] in ("queued", "working")}
            for s in songs[:MAX_QUEUE]:
                if not isinstance(s, dict):
                    continue
                key = str(s.get("key") or "")[:300]
                title = str(s.get("title") or "")[:300]
                saved = self.items.get(key)
                if not key or not title or (key, pl) in queued:
                    continue
                if saved and (pl in saved["copies"] or not pl):
                    continue  # already where it was asked for (a song outside a playlist can be anywhere)
                yt = str(s.get("ytId") or "")
                try:
                    dur = int(float(s.get("dur") or 0))
                except (TypeError, ValueError):
                    dur = 0
                self.queue.append({
                    "id": self.next_id, "key": key, "title": title,
                    "artist": str(s.get("artist") or "")[:300], "album": str(s.get("album") or "")[:300],
                    "art": str(s.get("art") or "")[:1000] if str(s.get("art") or "").startswith("https://") else "",
                    "dur": dur, "ytId": yt if YT_ID.match(yt) else "", "auto": bool(s.get("auto")),
                    "pl": pl, "copy": bool(saved),  # a copy of a saved song: no download needed
                    "state": "queued", "progress": 0.0, "error": "",
                })
                self.next_id += 1
                queued.add((key, pl))
                added += 1
            if len(self.queue) > MAX_QUEUE:  # forget old finished jobs
                self.queue = [j for j in self.queue if j["state"] in ("queued", "working")] + \
                             [j for j in self.queue if j["state"] not in ("queued", "working")][-200:]
            if added:
                self._ensure_workers()
                self.changed.notify_all()
                self._save()  # the waiting songs are kept in case the server closes
        return added

    def set_parallel(self, n):
        """How many songs download at once (1-4)."""
        try:
            n = max(1, min(PARALLEL_MAX, int(n)))
        except (TypeError, ValueError):
            return
        with self.lock:
            self.parallel = n
            self._ensure_workers()
            self.changed.notify_all()  # extra workers stop after their current song

    def cancel(self, ids=None):
        with self.lock:
            keep = []
            for j in self.queue:
                if j["state"] == "queued" and (ids is None or j["id"] in ids):
                    continue
                keep.append(j)
            self.queue = keep
            self.changed.notify_all()  # waiting workers with nothing left to do stop
            self._save()

    def clear_finished(self):
        with self.lock:
            self.queue = [j for j in self.queue if j["state"] in ("queued", "working")]

    def remove(self, keys, pl=None):
        """Deletes saved songs: every copy, or with `pl` only the copy in that playlist's folder.
        A file another saved song still uses is kept."""
        removed = 0
        with self.lock:
            gone = set()
            for k in keys:
                it = self.items.get(str(k))
                if not it:
                    continue
                drop = dict(it["copies"]) if pl is None else {p: r for p, r in it["copies"].items() if p == pl}
                if not drop:
                    continue
                removed += 1
                for p in drop:
                    del it["copies"][p]
                if it["copies"]:
                    it["file"] = it["file"] if it["file"] in it["copies"].values() else next(iter(it["copies"].values()))
                else:
                    del self.items[str(k)]
                gone.update(drop.values())
            still_used = {rel for it in self.items.values() for rel in it["copies"].values()}
            for rel in gone - still_used:
                f = _in_music(rel)
                try:
                    if f:
                        f.unlink()
                        if f.parent != MUSIC.resolve() and not any(f.parent.iterdir()):
                            f.parent.rmdir()  # a playlist folder that's now empty
                except OSError:
                    pass
            if removed:
                self._save()
        return removed

    def snapshot(self, have=None):
        """What the app shows about downloads. The saved songs (thousands, maybe) are only sent
        when they changed since the version the app says it has; the queue sends every waiting
        song but only the last 200 finished ones."""
        version = self.version()  # yt-dlp --version can take a while the first time: not under the lock
        with self.lock:
            active = [dict(j) for j in self.queue if j["state"] in ("queued", "working")]
            finished = [dict(j) for j in self.queue if j["state"] not in ("queued", "working")][-200:]
            return {
                "ready": self.ready(),
                "version": version,
                "deno": DENO.is_file(),
                "oldTools": OLD_TOOLS.is_dir(),
                "install": dict(self.install),
                "itemsVer": f"{self.run_id}-{self.items_ver}",
                **({} if have == f"{self.run_id}-{self.items_ver}" else {"items": list(self.items.values())}),
                "folders": dict(self.folders),
                "organized": self.organized,
                "queue": sorted(active + finished, key=lambda j: j["id"]),
                "size": sum(int(i.get("size") or 0) * len(set(i["copies"].values())) for i in self.items.values()),
                "parallel": self.parallel,
                # A pause before the next song starts: until when (Unix time) and why.
                "hold": {"until": self.hold_until, "why": self.hold_why}
                        if self.hold_until > time.time() else None,
            }

    # ---------- workers ----------
    # Up to self.parallel workers run at once. Each takes the oldest waiting song, saves it,
    # and takes the next, until nothing is left.
    def _ensure_workers(self):
        """Starts workers for waiting songs, up to the "at once" setting. Call with self.lock held."""
        waiting = sum(1 for j in self.queue if j["state"] == "queued")
        for _ in range(min(self.parallel - len(self.workers), waiting)):
            worker = threading.Thread(target=self._work, daemon=True)
            self.workers.append(worker)
            worker.start()

    def _work(self):
        me = threading.current_thread()
        while True:
            job = self._take_job(me)
            if job is None:
                return
            self._run_job(job)

    def _take_job(self, me):
        """The next song for this worker, once any pause is over. None means this worker stops
        (nothing is waiting, or "at once" was turned down)."""
        with self.lock:
            while True:
                # Copies of songs already saved need nothing from YouTube, so they go first
                # and never wait for a pause.
                job = next((j for j in self.queue if j["state"] == "queued" and j["copy"]), None) \
                    or next((j for j in self.queue if j["state"] == "queued"), None)
                if job is None or len(self.workers) > self.parallel:
                    self.workers.remove(me)
                    return None
                if job["copy"]:
                    job["state"] = "working"
                    return job
                now = time.time()
                while self.started and now - self.started[0] >= 3600:
                    self.started.popleft()
                if now >= self.hold_until and len(self.started) >= HOUR_LIMIT:
                    self.hold_until, self.hold_why = self.started[0] + 3600, "hour"
                if now < self.hold_until:
                    self.changed.wait(min(self.hold_until - now, 30))
                    continue
                self.hold_why = ""
                job["state"] = "working"
                self.started.append(now)
                return job

    def _run_job(self, job):
        try:
            self._download(job)
        except RateLimited as e:
            with self.lock:
                now = time.time()
                if e.bot:
                    # Not this song's fault: it goes back in line without a strike, and
                    # everything waits an hour (see BOT_CHECK).
                    job["state"], job["progress"] = "queued", 0.0
                    if not (self.hold_why == "bot" and self.hold_until > now):
                        self.hold_until, self.hold_why = max(self.hold_until, now + BOT_PAUSE), "bot"
                    self.changed.notify_all()
                    return
                job["waits"] = job.get("waits", 0) + 1
                if job["waits"] >= MAX_WAITS:
                    job["state"], job["error"] = "error", "YouTube kept saying “try again later”. Try this song again in an hour."
                else:
                    job["state"], job["progress"] = "queued", 0.0  # back in line, first up after the pause
                if not (self.hold_why in ("youtube", "bot") and self.hold_until > now):  # one pause for all workers
                    wait = COOLDOWNS[min(self.cooldowns, len(COOLDOWNS) - 1)]
                    self.hold_until, self.hold_why = max(self.hold_until, now + wait), "youtube"
                    self.cooldowns += 1
                self.changed.notify_all()
        except Exception as e:  # one bad song never stops the queue
            msg = str(e).replace("ERROR: ", "").strip().splitlines()[0][:240] if str(e).strip() else type(e).__name__
            with self.lock:
                job["state"], job["error"] = "error", msg
                self._save()  # it's no longer waiting
        else:
            with self.lock:
                job["state"], job["progress"] = "done", 1.0
                self.cooldowns = 0

    def _search(self, query):
        r = self._run(["--flat-playlist", "--dump-single-json", query], timeout=90)
        if r.returncode != 0:
            lines = (r.stderr or "").strip().splitlines()
            error = lines[-1] if lines else "search failed"
            raise RateLimited(error) if RATE_LIMITED.search(r.stderr or "") else RuntimeError(error)
        res = json.loads(r.stdout or "{}")
        return [e for e in (res.get("entries") or []) if isinstance(e, dict) and YT_ID.match(str(e.get("id") or ""))]

    def _score(self, e, job, official):
        """How likely this upload is the song's studio recording (higher is better),
        or None when it's clearly a different song."""
        want_t = _norm(_clean_title(job["title"]))
        core = _norm(re.sub(r"\s*[\(\[][^\)\]]*[\)\]]", "", _clean_title(job["title"]))) or want_t
        want_a = _norm(_first_artist(job["artist"]))
        asked = _norm(job["title"] + " " + job["album"])  # words the listener actually asked for
        name = _norm(e.get("title"))
        chan = str(e.get("channel") or e.get("uploader") or "")
        artists = " ".join(str(a.get("name", a) if isinstance(a, dict) else a) for a in (e.get("artists") or []))
        score = 30 if official else 0  # YouTube Music "Songs" results are the official releases
        # Right song?
        if want_t and name == want_t:
            score += 34  # exactly the title: the plain album version
        elif want_t and (name.startswith(want_t + " ") or name.endswith(" " + want_t)):
            score += 30
        elif want_t and want_t in name:
            score += 18
        elif want_t and set(core.split()) <= set(name.split()):
            score += 8  # every word of the title (leaving out any subtitle in brackets), in another order
        elif want_t:
            # A different song, however official: the same artist's other track at a similar
            # length once outscored the right one ("Over & Over" saved as "The Chain").
            return None
        # Right artist, from their official channel?
        if chan.endswith(" - Topic") and want_a and _norm(chan[:-8]) == want_a:
            score += 45  # auto-generated "Artist - Topic" channels carry the official releases
        elif want_a and (want_a in _norm(chan) or want_a in _norm(artists)):
            score += 22
        elif want_a and want_a in name:
            score += 6
        elif want_a:
            score -= 15
        # Right length? Live versions and extended cuts usually run long.
        d = e.get("duration")
        if d and job["dur"]:
            off = abs(float(d) - job["dur"] / 1000)
            score += 30 if off <= 3 else 16 if off <= 8 else 0 if off <= 15 else -30 if off <= 40 else -70
        # Versions nobody asked for.
        for w in AVOID:
            if re.search(rf"\b{w}\b", name) and not re.search(rf"\b{w}\b", asked):
                score -= 60 if w in LIVE_WORDS else 45
        if "official audio" in name or "provided to youtube" in name:
            score += 12
        elif "audio" in name:
            score += 4
        if "official video" in name or "music video" in name:
            score -= 6  # videos often add intros, skits and outros
        if job["ytId"] and e.get("id") == job["ytId"]:
            score += 4
        return score

    def _scored(self, entries, job, official):
        """(score, video id) for each search result that is this song."""
        pairs = [(self._score(e, job, official), e["id"]) for e in entries]
        return [(score, vid) for score, vid in pairs if score is not None]

    def _pick_video(self, job):
        """The best source for a clean, official studio recording:
        1. YouTube Music's "Songs" search, which only lists official releases;
        2. regular YouTube search, preferring the artist's "- Topic" channel;
        always at the right length and never live, cover, remix or sped-up versions
        unless the song title itself asks for one."""
        artist, title = _first_artist(job["artist"]), _clean_title(job["title"])
        q = f"{artist} {title}".strip()
        scored, problem = [], ""
        try:
            music = self._search("https://music.youtube.com/search?q=" + urllib.parse.quote(q) + "#songs")
            scored += self._scored(music[:10], job, True)
        except RateLimited:
            raise  # YouTube wants a break: the song waits (see _run_job)
        except Exception as e:
            problem = str(e)  # YouTube Music search unavailable: regular search below
        best = max(scored, default=(-999, ""))
        if best[0] < 70:
            try:
                plain = self._search(f"ytsearch10:{artist} - {title} audio")
                scored += self._scored(plain, job, False)
            except RateLimited:
                raise
            except Exception as e:
                problem = str(e)
            best = max(scored, default=(-999, ""))
        if best[0] >= 25:
            return best[1]
        if not scored and not job["ytId"] and problem:
            raise RuntimeError(problem)  # say why the search failed, not just "nothing found"
        return job["ytId"] or best[1]

    def _download(self, job):
        # Already saved (in Music or another playlist's folder): copy it, no YouTube needed.
        with self.lock:
            saved = self.items.get(job["key"])
        if saved and (MUSIC / saved["file"]).is_file():
            self._place(job, saved.get("ytId", ""), MUSIC / saved["file"], saved.get("dur") or 0, move=False)
            return
        if not self.ready():
            raise RuntimeError("The downloader isn't installed yet (Settings → Downloads).")
        MUSIC.mkdir(exist_ok=True)
        vid = self._pick_video(job)
        if not vid:
            raise RuntimeError("No matching audio found on YouTube.")
        # Two songs can match the same upload (the same song on two albums). They take
        # turns, so two workers never write the same file at once.
        with self.lock:
            while vid in self.busy_videos:
                self.changed.wait(5)
            self.busy_videos.add(vid)
        try:
            self._save_audio(job, vid)
        finally:
            with self.lock:
                self.busy_videos.discard(vid)
                self.changed.notify_all()

    def _save_audio(self, job, vid):
        # The same recording saved earlier for another song (the same track on two albums)
        # is shared rather than downloaded twice.
        with self.lock:
            same = next((it for it in self.items.values()
                         if it.get("ytId") == vid and (MUSIC / it["file"]).is_file()), None)
        if same:
            self._place(job, vid, MUSIC / same["file"], same.get("dur") or 0, move=False)
            return
        # Downloads under a temporary name; renamed to "Artist - Title.m4a" once complete.
        stem = f"{vid}.downloading"
        for leftover in (MUSIC / f"{stem}.m4a", MUSIC / f"{stem}.mp4"):
            leftover.unlink(missing_ok=True)
        out = MUSIC / (stem + ".%(ext)s")
        # The saved path is printed as JSON (%(...)j): plain ASCII with \u escapes. yt-dlp
        # prints in Windows' old text encoding, which mangles names like "Beyoncé".
        cmd = [str(YTDLP), "--no-warnings", "--ignore-config", "--socket-timeout", "20", "--no-playlist",
               "-f", "bestaudio[ext=m4a]/bestaudio[acodec^=mp4a]", "--fixup", "never",
               "--no-part", "-o", str(out), "--newline", "--progress",
               "--progress-template", "download:BBPROG %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s",
               "--print", "after_move:BBFILE %(filepath)j", "--print", "after_move:BBDUR %(duration)s"]
        if DENO.is_file():
            cmd += ["--js-runtimes", f"deno:{DENO}"]
        cmd.append(f"https://www.youtube.com/watch?v={vid}")
        # One combined stream: yt-dlp may print progress to either one.
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                                encoding="utf-8", errors="replace", **NO_WINDOW)
        path, dur, log = None, 0, []
        for line in proc.stdout:
            line = line.strip()
            if not line.startswith("BB"):
                log = (log + [line])[-20:]
            if line.startswith("BBPROG "):
                parts = line.split()[1:]
                try:
                    done = float(parts[0])
                    total = next((float(x) for x in parts[1:] if x not in ("NA", "None")), 0)
                    if total:
                        with self.lock:
                            job["progress"] = min(0.99, done / total)
                except (ValueError, IndexError):
                    pass
            elif line.startswith("BBFILE "):
                try:
                    path = Path(json.loads(line[7:]))
                except (ValueError, TypeError):
                    pass
            elif line.startswith("BBDUR "):
                try:
                    dur = int(float(line[6:]) * 1000)
                except ValueError:
                    pass
        ok = proc.wait() == 0
        if ok and not (path and path.is_file()):
            # The file under the name we asked for, in case yt-dlp's note about it went missing.
            path = next((p for p in (MUSIC / f"{stem}.m4a", MUSIC / f"{stem}.mp4") if p.is_file()), None)
        if not ok or not path:
            for partial_file in (MUSIC / f"{stem}.m4a", MUSIC / f"{stem}.mp4"):
                partial_file.unlink(missing_ok=True)  # never keep half a song
            last = [l for l in log if l.startswith("ERROR")] or [l for l in log if l]
            error = last[-1] if last else "The download didn't produce a file."
            raise RateLimited(error) if RATE_LIMITED.search("\n".join(log)) else RuntimeError(error)
        self._place(job, vid, path, dur, move=True)

    def _place(self, job, vid, src, dur, move):
        """Puts a song's audio where the job asked (its playlist's folder, or Music itself) as
        "Artist - Title.m4a", then lists it. `move` takes a fresh download there; otherwise the
        saved file is copied, or shared when it's already in that very folder."""
        base = _safe_name(f"{_first_artist(job['artist'])} - {job['title']}" if job["artist"] else job["title"])
        with self.lock:  # so two songs finishing together never pick the same name
            folder = MUSIC / self.folders.get(job["pl"], "") if job["pl"] else MUSIC
            if not move and src.parent == folder:
                dest = src
            else:
                folder.mkdir(exist_ok=True)
                dest = _free_path(folder, base, src.suffix)
                if move:
                    src.rename(dest)
                else:
                    _copy_whole(src, dest)
            it = self.items.get(job["key"]) or {
                "key": job["key"], "ytId": vid, "videoId": job["ytId"], "file": _rel(dest), "copies": {},
                "title": job["title"], "artist": job["artist"], "album": job["album"], "art": job["art"],
                "dur": job["dur"] or dur, "size": dest.stat().st_size, "added": int(time.time()), "auto": job["auto"],
            }
            it["copies"][job["pl"]] = _rel(dest)
            self.items[job["key"]] = it
            self._save()


DOWNLOADS = Downloads()
# This file's own fingerprint (see /api/ping).
BUILD = hashlib.sha1(Path(__file__).read_bytes()).hexdigest()[:12]


class Handler(SimpleHTTPRequestHandler):
    # Muse's own files (muse.html, README.md, ...) tell Chrome to check for a newer copy
    # every time they're loaded. Without this, Chrome could keep showing an old muse.html
    # from its cache after an update (start.bat opens a new window, which doesn't check).
    # An unchanged file costs a quick "not modified" reply.
    APP_FILES = (".html", ".md", ".js", ".css", ".json")

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        # No other site may show Muse inside a frame of its own (where a disguised click
        # could press Muse's buttons, the download ones included).
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Content-Security-Policy", "frame-ancestors 'none'")
        if getattr(self, "app_file", False):
            self.send_header("Cache-Control", "no-cache")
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

    def host_ok(self):
        if self.headers.get("Host", "") not in ALLOWED_HOSTS:
            self.send_error(403, "Wrong host")
            return False
        return True

    def same_site(self, strict=False):
        """Helper requests must come from Muse itself, never from another website."""
        origin = self.headers.get("Origin")
        site = self.headers.get("Sec-Fetch-Site")
        if strict and origin not in ALLOWED_ORIGINS:
            return False
        return not ((origin and origin not in ALLOWED_ORIGINS) or (site and site not in ("same-origin", "none")))

    def do_GET(self):
        if not self.host_ok():
            return
        url = urlparse(self.path)
        if url.path in ("/", "/brokebeats.html"):
            self.send_response(302)
            self.send_header("Location", "/muse.html" + ("?" + url.query if url.query else ""))
            self.end_headers()
            return
        if url.path.startswith("/Music/"):
            self.send_media(url.path)
            return
        if not url.path.startswith("/api/"):
            self.app_file = url.path.lower().endswith(self.APP_FILES)
            super().do_GET()
            return
        if not self.same_site():
            self.send_json(403, {"error": "Not allowed from other sites."})
            return
        try:
            self.api_get(url)
        except HelperError as e:
            self.send_json(e.status, {"error": str(e)})
        except Exception as e:  # anything unexpected still gets an answer the app can show
            self.send_error_json(e)

    def api_get(self, url):
        q = parse_qs(url.query)
        if url.path == "/api/ping":
            # "build": start.bat compares it with server.py's own hash to tell whether the
            # server already running is this version (then it's left running).
            self.send_json(200, {"ok": True, "helper": HELPER_VERSION, "build": BUILD})
        elif url.path == "/api/spotify":
            link = (q.get("url") or [""])[0][:300]
            result = fetch_spotify(link)
            result["helper"] = HELPER_VERSION
            self.send_json(200, result)
        elif url.path == "/api/dl":
            have = (q.get("have") or [None])[0]
            self.send_json(200, dict(DOWNLOADS.snapshot(have), helper=HELPER_VERSION))
        else:
            self.send_json(404, {"error": "Unknown helper request."})

    def send_error_json(self, e):
        """A plain answer for an error nothing else caught (instead of a dropped connection,
        which the app could only take as "the server needs a restart")."""
        print(f"Muse server problem: {type(e).__name__}: {e}")
        try:
            self.send_json(500, {"error": f"Muse’s server hit a problem: {e}"[:300]})
        except OSError:
            pass

    def do_POST(self):
        if not self.host_ok():
            return
        url = urlparse(self.path)
        # POSTs change things, so they need Muse's own Origin and a JSON body
        # (which other websites can't send here without the browser blocking them).
        if not self.same_site(strict=True) or "application/json" not in self.headers.get("Content-Type", ""):
            self.send_json(403, {"error": "Not allowed from other sites."})
            return
        try:
            n = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(n) if 0 < n <= 4_000_000 else b"{}")
            if not isinstance(body, dict):
                raise ValueError
        except ValueError:
            self.send_json(400, {"error": "Bad request."})
            return
        try:
            self.api_post(url, body)
        except HelperError as e:
            self.send_json(e.status, {"error": str(e)})
        except Exception as e:
            self.send_error_json(e)

    def api_post(self, url, body):
        if url.path == "/api/dl/install":
            DOWNLOADS.run_install()
            self.send_json(200, {"ok": True})
        elif url.path == "/api/dl/add":
            items = body.get("items") if isinstance(body.get("items"), list) else []
            if not DOWNLOADS.ready():
                self.send_json(409, {"error": "Install the downloader first (Settings → Downloads)."})
                return
            if "parallel" in body:
                DOWNLOADS.set_parallel(body["parallel"])
            playlist = body.get("playlist") if isinstance(body.get("playlist"), dict) else None
            self.send_json(200, {"added": DOWNLOADS.add(items, playlist)})
        elif url.path == "/api/dl/config":
            DOWNLOADS.set_parallel(body.get("parallel"))
            self.send_json(200, {"ok": True, "parallel": DOWNLOADS.parallel})
        elif url.path == "/api/dl/remove":
            keys = body.get("keys") if isinstance(body.get("keys"), list) else []
            pl = str(body["pl"]) if body.get("pl") else None  # only that playlist's folder
            self.send_json(200, {"removed": DOWNLOADS.remove(keys, pl)})
        elif url.path == "/api/dl/folder":
            ok = DOWNLOADS.rename_folder(str(body.get("pl") or ""), str(body.get("name") or ""))
            self.send_json(200, {"ok": ok})
        elif url.path == "/api/dl/organize":
            playlists = body.get("playlists") if isinstance(body.get("playlists"), list) else []
            self.send_json(200, {"sorted": DOWNLOADS.organize([p for p in playlists if isinstance(p, dict)])})
        elif url.path == "/api/dl/cancel":
            ids = body.get("ids")
            DOWNLOADS.cancel(set(int(x) for x in ids if isinstance(x, int)) if isinstance(ids, list) else None)
            self.send_json(200, {"ok": True})
        elif url.path == "/api/dl/clear":
            DOWNLOADS.clear_finished()
            self.send_json(200, {"ok": True})
        elif url.path == "/api/dl/open":
            MUSIC.mkdir(exist_ok=True)
            if os.name == "nt":
                os.startfile(str(MUSIC))  # opens the Music folder in File Explorer
            self.send_json(200, {"ok": True})
        else:
            self.send_json(404, {"error": "Unknown helper request."})

    def send_media(self, path):
        """Saved songs (also inside playlist folders), with byte ranges so the player can seek."""
        f = _in_music(unquote(path[len("/Music/"):]))
        if not f or not f.is_file():
            self.send_error(404, "Not found")
            return
        size = f.stat().st_size
        start, end = 0, size - 1
        m = re.match(r"bytes=(\d*)-(\d*)$", self.headers.get("Range", ""))
        if m and (m.group(1) or m.group(2)):
            if m.group(1):
                start = int(m.group(1))
                end = min(int(m.group(2)), size - 1) if m.group(2) else size - 1
            else:
                start = max(0, size - int(m.group(2)))
            if start > end or start >= size:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.end_headers()
                return
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        else:
            self.send_response(200)
        self.send_header("Content-Type", mimetypes.guess_type(f.name)[0] or "audio/mp4")
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(end - start + 1))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        with open(f, "rb") as fh:
            fh.seek(start)
            left = end - start + 1
            try:
                while left > 0:
                    chunk = fh.read(min(262144, left))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
            except (BrokenPipeError, ConnectionResetError):
                pass  # the player moved on (seek or skip)

    def do_HEAD(self):
        if not self.host_ok():
            return
        super().do_HEAD()


def main():
    handler = partial(Handler, directory=str(ROOT))
    handler.func.extensions_map.update({".js": "text/javascript", ".mjs": "text/javascript", ".m4a": "audio/mp4"})
    mimetypes.add_type("audio/mp4", ".m4a")
    server = ThreadingHTTPServer(("127.0.0.1", PORT), handler)
    print(f"Muse is running at http://localhost:{PORT}/muse.html")
    print("Keep this window open while you use Muse. Close it to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        DOWNLOADS.flush()  # anything not yet written (see Downloads._save)


if __name__ == "__main__":
    main()
