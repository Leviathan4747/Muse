# BrokeBeats

## Technical Overview

BrokeBeats is a local-first, browser-based music player built with HTML, CSS, and vanilla JavaScript. It runs through a small local web server at `http://localhost:8765` and combines free music catalogs with YouTube playback. Queue, playlist, search and library management all happen in the browser.

There is no backend or database. Settings, playlists, the queue and saved video matches are stored locally in the browser.

- **Deezer** (public API, no key needed) powers search, artist and album pages, artwork, artist photos, and popularity ranking.
- **MusicBrainz** runs quietly in the background to label live albums, compilations and remixes correctly, and to fix reissue dates.
- **YouTube** plays every track, preferring the official music video.
- **Spotify** playlist and album links can be pasted in to import them. No Spotify account or app is needed.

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
- Spotify link import: paste a public playlist or album link on the Import tab or into the search box, and it becomes a BrokeBeats playlist with the same name, cover, songs and album art, however long the playlist is.
- Plain-text or CSV tracklist import
- Theater view, a "now playing" panel, fullscreen video, and keyboard shortcuts
- A VLC-style spectrum visualizer for local files, with bars that follow the music and small caps that hold at each peak and then fall. It shows in the panel and theater view (double-click or **Fullscreen visualizer** for fullscreen), and a button on the stage switches to cover art. YouTube tracks show their video, since YouTube doesn't share its audio with the page.
- Dark and light themes (see `assets/palette.html` for every color)
- Downloads: save any song, album or playlist into the Music folder. Saved songs start instantly and get the visualizer, and songs you play three times save themselves
- Library backup and restore

## Setup

### 1. Get the files

Put the BrokeBeats folder anywhere you like, for example `Documents\BrokeBeats`. It should look like this:

```text
BrokeBeats
├── brokebeats.html   the whole app: styles at the top, then the page, then the code
├── start.bat         launcher
├── brokebeats-server.py  the local server start.bat runs (reads Spotify links, saves downloads)
├── Music\           songs you download (created on the first download)
├── tools\           yt-dlp.exe and deno.exe, once you install the downloader from Settings
├── README.md
└── assets/           logo, icons and palette.html (every theme color)
```

Inside `brokebeats.html`, the code starts with a numbered list of its sections, and every color is a token in the two `:root` blocks at the top of the styles.

### 2. Install the requirements

- **Google Chrome**
- **Python 3.** Check it with `py --version` (or `python --version`) in Command Prompt.

### 3. Start BrokeBeats

Double-click `start.bat`. It starts the local server, `brokebeats-server.py`, in a small minimized window (only if it isn't already running), then opens BrokeBeats in Chrome at:

```text
http://localhost:8765/brokebeats.html
```

Don't open `brokebeats.html` directly as a file. YouTube playback needs the local server.

### 4. Add a YouTube API key

1. Create a project in Google Cloud and enable **YouTube Data API v3**.
2. Create an API key. Under website restrictions, allow `http://localhost:8765/*`.
3. In BrokeBeats, open **Settings**, paste the key, and choose **Test key**.

Finding the music video for a new song costs about 100 of the free 10,000 daily quota units, or about 200 when the first search finds no real video. Matches are saved, so replaying a song costs nothing.

## Importing from Spotify

Copy a playlist or album link in Spotify (**Share → Copy link to playlist**), then paste it on the **Import** tab or straight into the search box. BrokeBeats creates a playlist with the same name, cover and songs. This works for any public playlist, including other people's and Spotify's own, with no Spotify account, app or key.

How it works: `brokebeats-server.py` reads Spotify's public embed page for that link (the same page Spotify shows when a playlist is embedded on a website). That page only lists the first 100 songs, so for the rest the server pages through the playlist the way Spotify's own web player does, using the temporary guest pass the embed page hands out. Browsers don't let a web page read another site directly, which is why this happens in the server. It only runs on your computer (`127.0.0.1`), only contacts Spotify, and ignores requests from other websites.

Limits:

- Private playlists can't be read, because only public ones have an embed page. Make a playlist public in Spotify to import it.
- The paging part isn't an official Spotify feature. If Spotify changes it, imports stop at the first 100 songs and BrokeBeats tells you so.

## Downloads

BrokeBeats can save songs' audio into the **Music** folder inside the BrokeBeats folder. A saved song plays from that file: it starts instantly, gets the visualizer, and doesn't depend on YouTube being quick. Every song has a small download button next to its ⋯ button. It shows a spinner while the song downloads and a filled arrow once it's saved.

**Set up once:** open **Settings → Downloads** and choose **Install downloader**. BrokeBeats downloads two programs from their official GitHub pages into the `tools` folder: **yt-dlp.exe**, the downloader, and **deno.exe**, which yt-dlp needs to read YouTube. Together they're about 120 MB, and nothing else on your computer changes. YouTube changes often, so if downloads start failing, choose **Update downloader** to fetch the latest versions.

**Saving songs:**

- Click the download button on any song (it appears when you point at the row), or the **Download** button on a playlist or album. It's also in each song's ⋯ menu.
- Songs you've played three times save themselves in the background. You can turn this off in Settings.
- Progress shows in Settings → Downloads, and on the Settings item in the sidebar.

**Getting the right recording:** for each song, the server first searches **YouTube Music's Songs** list, which only has official releases. If nothing there is a clear match, it tries regular YouTube, preferring the artist's official "Topic" channel. Either way, it picks the upload whose title, artist and length match the song, and skips anything that isn't the studio version: live recordings, sessions, acoustic or demo versions, covers, karaoke, remixes, extended mixes and sped-up or slowed edits. The exception is when the song title itself asks for that version, such as a track from a live album or a song called "Live Forever". It saves the audio as M4A, YouTube's own AAC audio with no re-encoding and no ffmpeg needed, named `Artist - Title [video id].m4a`. The list of saved songs is kept in `Music/brokebeats-downloads.json`.

**Playing:** saved songs play from the Music folder by default. To watch a saved song's video, choose **Watch the video instead** in the now playing panel; **Play the saved copy** switches back. To always get the video, turn off "Play saved songs from the Music folder" in Settings.

**Removing:** choose **Remove download** in a song's ⋯ menu, or **Remove saved songs** in a playlist's ⋯ menu. The file is deleted from the Music folder; your playlists don't change.

Downloads come from YouTube, so only save music you're allowed to keep.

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
- The page has a Content Security Policy that only allows the services BrokeBeats uses (YouTube, Deezer, MusicBrainz, Wikidata, Google Fonts). Spotify is only contacted by the local server.

Removing a file (⋯ → Remove from local files) deletes BrokeBeats' copy only, never your original. Library backups include playlists but not the audio files themselves.

## Why localhost and not 127.0.0.1

BrokeBeats always runs at `http://localhost:8765`. YouTube refuses to play most official music videos inside pages served from `127.0.0.1` and shows "the uploader doesn't allow this video outside YouTube" (error 150), while the same videos play normally at `localhost`.

The browser stores data separately for each address. If you used a version that ran at `127.0.0.1`, BrokeBeats brings your playlists, queue, settings and video matches over to `localhost` the first time it opens there. Local audio files are too big to carry that way, so the Import tab shows a **Bring them over** button that moves them in one click (allow the pop-up if Chrome asks).

## Troubleshooting

**YouTube error 153, or videos don't play.** Make sure the address starts with `http://localhost:8765/`. If it starts with `file:///`, close the window and use `start.bat`.

**"Your YouTube key doesn't allow this address."** Add `http://localhost:8765/*` to the key's website restrictions in Google Cloud → Credentials.

**"Link import needs the BrokeBeats helper."** An older plain server is still running. Close the **BrokeBeats Server** window and open BrokeBeats with `start.bat` again. (`start.bat` normally replaces the old server by itself.)

**`py` is not recognized.** Install Python 3 with "Add Python to PATH" checked. The launcher also tries `python`.

**An artist is missing.** A few artists aren't in Deezer's catalog (Adele, for example). BrokeBeats then offers the artist from MusicBrainz (a slower page, but still playable), or you can use the **YouTube** search tab.

## Project Status

BrokeBeats is under active development. Next up: downloading whole playlists as audio files (spotDL-style), which needs a small local helper (Python with yt-dlp and ffmpeg).
