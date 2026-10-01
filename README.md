# Muse

Muse is a local music player that combines catalog search, YouTube playback, local audio, and playlists. It runs in Chrome at `http://localhost:8765/muse.html` through a small Python server. Settings and playlists stay in your browser; downloads stay in the app’s `Music` folder.

## Features

- Search songs, artists, and albums using Deezer, with MusicBrainz metadata support.
- Play YouTube videos, imported audio, or downloaded copies.
- Manage playlists and a queue with shuffle, repeat, drag-to-reorder, and play next.
- Import public Spotify links or text/CSV tracklists.
- Use the now-playing panel, theater view, fullscreen, and keyboard shortcuts.
- Choose dark, light, or system mode with Cherry, Aqua, or Muse Violet accents in **Settings → Appearance**. The full color reference is in `assets/palette.html`.
- Show an audio-reactive visualizer for local and downloaded files, in five styles. YouTube tracks show their video instead.
- Back up and restore playlists and saved video matches.

## Setup

### 1. Requirements and files

Install **Google Chrome** and **Python 3** on Windows. Enable **Add Python to PATH** during installation. Check Python in Command Prompt with `py --version` or `python --version`.

Extract the app into a folder such as `Documents\Muse`. Keep these files together:

| File or folder | Purpose |
|---|---|
| `start.bat` | Starts the server and opens Muse |
| `server.py` | Serves the app, imports Spotify links, and manages downloads |
| `muse.html` | App interface and player |
| `assets/` | Logos, icons, and detailed color reference |
| `README.md` | This guide |
| `Music/` | Created when songs are downloaded |
| `tools/` | Created when the downloader is installed |

### 2. Start Muse

Double-click **`start.bat`**. It replaces an older Python server on the app’s port, starts **Muse Server**, and opens Muse in Chrome. Keep the server window running while using the app.

Use `http://localhost:8765/muse.html`. Opening `muse.html` directly or using `127.0.0.1` can cause YouTube playback errors.

### 3. Add a YouTube API key

1. In Google Cloud, create a project and enable **YouTube Data API v3**.
2. Create an API key and allow `http://localhost:8765/*` in its website restrictions.
3. In Muse’s **Settings**, paste the key and choose **Test key**.

Finding new video matches uses API quota. Muse saves matches to reduce repeat searches.

## Imports and local audio

### Spotify and tracklists

Paste a public Spotify playlist or album link into **Import** or the search box. No Spotify sign-in is required. Private playlists cannot be imported; changes to Spotify may limit longer imports to the first 100 songs. Muse reports incomplete imports.

The Import page also accepts plain-text and CSV tracklists.

### Audio files

In **Import**, drop files or folders into the upload box, or click it to choose files. Once you have local files, a **Local files** tab appears in the sidebar above Playlists. It lists every imported song with a search box and Play all, Shuffle, Add to queue, and Add to playlist buttons.

- **Formats:** MP3, M4A/AAC, FLAC, WAV, and OGG. Convert AIFF or WMA to a supported format first.
- **Limits:** 1 GB per file and 2,000 files per drop.
- **Storage:** Muse checks each file, reads its tags and artwork, and keeps a copy in this browser. Audio files are not uploaded.
- **Removal:** **⋯ → Remove from local files** deletes Muse’s copy, not the original on your computer.

Local files work with playlists, the queue, and the visualizer. Use the stage toggle to switch between the visualizer and cover art; double-click the visualizer or choose **Fullscreen visualizer** to enlarge it.

### Visualizer styles

Choose a style in **Settings → Appearance → Visualizer**:

| Style | Look |
|---|---|
| Spectrum (bars) | VLC-style bars with falling peak caps (the default) |
| Horizon (layered waves) | Glowing spectrum lines stacked into the distance over a reflective floor |
| Terrain (3D landscape) | The last two seconds of sound as mountain rows curving away over a grid, under stars |
| Halo (ring of bars) | Bars standing out from a ring on a field of stars |
| Pulse (mirrored lines) | Thin lines mirrored above and below a glowing center line |

Every style follows your accent color (Cherry, Aqua or Muse Violet) and light or dark mode. The styles adjust to each song’s loudness. The four newer ones are drawn on the graphics card (WebGL) so they stay smooth at full screen; if a browser has WebGL turned off, the bars show instead.

## Downloads

### Install and save

Open **Settings → Downloads → Install downloader**. This installs yt-dlp and Deno in the app’s `tools` folder. Use **Update downloader** if downloads stop working.

Choose **Download** on a song, album, or playlist. Audio is saved as M4A in `Music`, named `Artist - Title.m4a`; progress appears in **Settings → Downloads** and the sidebar.

**Playlist folders:** songs downloaded from a playlist (its **Download** button, or a song's download button on the playlist page) go in a folder named after the playlist, like `Music/Road Trip/`. Songs downloaded any other way (search, albums, auto-saves) go straight into `Music`.

- A song in several playlists gets a copy in each playlist's folder, so every folder holds the whole playlist. Only the first copy is downloaded; the others are copied from it.
- Renaming a playlist renames its folder. Deleting a playlist leaves its folder and songs in place.
- Songs saved before playlist folders existed are sorted once, the first time Muse opens: each song in a playlist moves into that playlist's folder (and is copied into any others). Songs in no playlist stay in `Music`.

- If a different recording already has that name, the new file gets ` (2)`. The same recording saved for two songs (say, on an album and a compilation) is kept once and shared.
- A song downloads under a temporary name (`<video id>.downloading.m4a`) and is renamed when it finishes, so an interrupted download never looks complete.
- Files from older versions, named `Artist - Title [video id].m4a`, are renamed automatically the next time the server starts.

- Songs played three times can download automatically. Turn this off in Settings if preferred.
- Choose 1–4 simultaneous downloads in Settings; the default is three.
- Large queues may pause to avoid rate limits, then resume automatically.
- The matcher uses title, artist, and duration to favor the requested recording over covers or alternate versions. It never saves an upload whose title is a different song; if nothing matches, the song is marked as failed instead.

### Play or remove

Saved copies play by default and support the visualizer. Choose **Watch the video instead** in the now-playing panel to switch to YouTube, or **Play the saved copy** to switch back. The default is adjustable in Settings.

Use **⋯ → Remove download** to delete every saved copy of one song, or **Remove saved songs** in a playlist's ⋯ menu to empty that playlist's folder (copies in other folders stay). Neither removes songs from playlists.

Only download music you are allowed to keep.

## Storage and backups

Keep using the same browser profile and `localhost:8765` address to access your saved settings, playlists, and imported audio. Clearing browser site data can remove them.

Library backups contain playlists and saved video matches, **not audio files**. Keep separate copies of your original audio and downloaded `Music` folder.

If you previously used the app at `127.0.0.1`, Muse can transfer its saved browser data. For local audio, use **Import → Bring them over** and allow the pop-up if prompted.

## Troubleshooting

| Problem | What to do |
|---|---|
| Videos do not play, or YouTube shows error 150/153 | Close the app and launch `start.bat`. Confirm the address is `http://localhost:8765/muse.html`, not `file:///` or `127.0.0.1`. |
| API key does not allow this address | Add `http://localhost:8765/*` to the key’s website restrictions in Google Cloud, then test it again in Settings. |
| Spotify import says it needs the helper | Close **Muse Server** and relaunch `start.bat` to load the current server. |
| `py` or `python` is not recognized | Install Python 3 with **Add Python to PATH** enabled. The launcher tries both commands. |
| Downloads fail | Choose **Update downloader** in Settings. If a rate-limit pause is shown, let the queue resume. |
| An artist is missing from search | Try the **YouTube** search tab. Muse may also offer a MusicBrainz result when Deezer has no match. |
