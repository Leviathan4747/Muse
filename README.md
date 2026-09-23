# BrokeBeats

## Technical Overview

BrokeBeats is a local-first, browser-based music player built with HTML, CSS, and vanilla JavaScript. It runs through a small local web server at `http://127.0.0.1:8765` and combines free music catalogs with YouTube playback. Queue, playlist, search and library management all happen in the browser.

There is no backend or database. Settings, playlists, the queue and saved video matches are stored locally in the browser.

- **Deezer** (public API, no key needed) powers search, artist and album pages, artwork, artist photos, and popularity ranking.
- **MusicBrainz** runs quietly in the background to label live albums, compilations and remixes correctly, and to fix reissue dates.
- **YouTube** plays every track, preferring the official music video.
- **Spotify** is optional and only used to import playlists.

## Key Features

- Live search as you type, with a Top result, popular songs, artists (with photos) and albums
- Search ranking by relevance and popularity, which filters out tributes, karaoke, covers and remixes you didn't ask for
- Artist pages: popular songs, studio albums in release order (oldest or newest first), then EPs, singles, live albums, compilations and remixes sorted by popularity
- Deluxe editions, remasters and anniversary reissues grouped into one album
- Album pages with full tracklists and "More by this artist"
- Video matching that finds the official music video first, then lyric videos and visualizers, with audio-only uploads as a fallback
- Queue with shuffle, repeat, play next, drag to reorder, and quick add/remove
- Playlists: create, rename, duplicate, drag tracks onto them, copy as text
- Local audio files: drag files or whole folders onto the Import tab (MP3, M4A/AAC, FLAC, WAV, OGG) and they play right alongside YouTube tracks, with their own tags and cover art
- Spotify playlist import, plus plain-text or CSV tracklist import
- Theater view, a "now playing" panel, fullscreen video, and keyboard shortcuts
- Dark and light themes (see `palette.html` for every color)
- Library backup and restore

## Setup

### 1. Get the files

Put the BrokeBeats folder anywhere you like, for example `Documents\BrokeBeats`. It should contain at least:

```text
BrokeBeats
├── brokebeats.html
├── start.bat
└── assets\
```

### 2. Install the requirements

- **Google Chrome**
- **Python 3.** Check it with `py --version` (or `python --version`) in Command Prompt.

### 3. Start BrokeBeats

Double-click `start.bat`. It starts the local server (only if it isn't already running) and opens BrokeBeats in Chrome at:

```text
http://127.0.0.1:8765/brokebeats.html
```

Don't open `brokebeats.html` directly as a file. YouTube playback needs the local server.

### 4. Add a YouTube API key

1. Create a project in Google Cloud and enable **YouTube Data API v3**.
2. Create an API key. Under website restrictions, allow `http://127.0.0.1:8765/*`.
3. In BrokeBeats, open **Settings**, paste the key, and choose **Test key**.

Finding the music video for a new song costs about 100 of the free 10,000 daily quota units, or about 200 when the first search finds no real video. Matches are saved, so replaying a song costs nothing.

## Optional: Spotify import

1. Create an app in the Spotify Developer Dashboard.
2. Add this exact redirect URI: `http://127.0.0.1:8765/brokebeats.html`. Spotify doesn't accept `localhost` addresses.
3. Paste the app's Client ID into **Settings → Spotify**.

Spotify only lets apps read playlists in your own library. To import someone else's playlist, save it to your library in Spotify first.

## Local audio files

Open **Import** and drop audio files or folders onto the box at the top, or click it to choose files. BrokeBeats reads each file's title, artist, album, track number and cover art, then keeps its own copy inside this browser. Moving or deleting the originals won't break anything. Local files work everywhere other tracks do: queue, playlists, shuffle and repeat.

Supported formats: MP3, M4A/AAC, FLAC, WAV and OGG. Other formats are refused with the reason shown. AIFF and WMA can't play in Chrome, so convert those to FLAC or MP3 first.

How it stays safe:

- Nothing is uploaded. Files are only read when you drop or choose them, and the copy lives in this browser's storage on your computer.
- Every file is checked three ways: its extension, its actual contents (so a renamed program or web page is refused), and a real playback test in Chrome.
- There's a 1 GB limit per file and a 2,000-file limit per drop.
- Cover art is only accepted when it's a real JPEG, PNG, GIF or WebP image, and it's redrawn into a fresh small image, so nothing hidden in it survives.
- Tag text is cleaned and always shown as plain text.
- Dropping a file anywhere outside the box does nothing, so the browser can't leave the app to open it.
- The page has a Content Security Policy that only allows the services BrokeBeats uses (YouTube, Deezer, MusicBrainz, Wikidata, Spotify, Google Fonts).

Removing a file (⋯ → Remove from local files) deletes BrokeBeats' copy only, never your original. Library backups include playlists but not the audio files themselves.

## Moving from the old localhost address

Earlier versions opened at `http://localhost:8765`. The browser stores data separately for `localhost` and `127.0.0.1`. The first time BrokeBeats opens at the new address, it collects your playlists, queue, settings and video matches from the old address automatically. After that, any old `localhost` shortcut redirects to `127.0.0.1`.

If your YouTube key was restricted to `localhost`, add `http://127.0.0.1:8765/*` to it in Google Cloud.

## Troubleshooting

**YouTube error 153, or videos don't play.** Make sure the address starts with `http://127.0.0.1:8765/`. If it starts with `file:///`, close the window and use `start.bat`.

**"Your YouTube key doesn't allow this address."** Add `http://127.0.0.1:8765/*` to the key's website restrictions in Google Cloud → Credentials.

**`py` is not recognized.** Install Python 3 with "Add Python to PATH" checked. The launcher also tries `python`.

**An artist is missing.** A few artists aren't in Deezer's catalog (Adele, for example). BrokeBeats then offers the artist from MusicBrainz (a slower page, but still playable), or you can use the **YouTube** search tab.

## Project Status

BrokeBeats is under active development. Next up: downloading whole playlists as audio files (spotDL-style), which needs a small local helper (Python with yt-dlp and ffmpeg).
