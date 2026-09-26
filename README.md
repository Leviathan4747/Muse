# Muse

## Technical Overview

Muse is a local-first, browser-based music player built with HTML, CSS, and vanilla JavaScript. It runs through a small local web server at `http://localhost:8765` and combines free music catalogs with YouTube playback. Queue, playlist, search and library management all happen in the browser.

The Python helper serves files, imports Spotify links, and manages downloads. Browser data stays on this computer. Settings, playlists, the queue and saved video matches are stored locally in the browser.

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
- Spotify link import: paste a public playlist or album link on the Import tab or into the search box, and it becomes a Muse playlist with the same name, cover, songs and album art, however long the playlist is.
- Plain-text or CSV tracklist import
- Theater view, a "now playing" panel, fullscreen video, and keyboard shortcuts
- A VLC-style spectrum visualizer for local files, with bars that follow the music and small caps that hold at each peak and then fall. It shows in the panel and theater view (double-click or **Fullscreen visualizer** for fullscreen), and a button on the stage switches to cover art. YouTube tracks show their video, since YouTube doesn't share its audio with the page.
- Dark and light themes, each with three accent colors: Muse Violet (purple), Cherry (red), or Aqua (green), in Settings → Appearance (see `assets/palette.html` for every color)
- Downloads: save any song, album or playlist into the Music folder. Saved songs start instantly and get the visualizer, and songs you play three times save themselves
- Library backup and restore

## Setup

### 1. Get the files

Put the Muse folder anywhere you like, for example `Documents\Muse`. It should look like this:

```text
Muse
├── muse.html   the whole app: styles at the top, then the page, then the code
├── start.bat         launcher
├── server.py  the local server start.bat runs (reads Spotify links, saves downloads)
├── Music\           songs you download (created on the first download)
├── tools\           yt-dlp.exe and deno.exe, once you install the downloader from Settings
├── README.md
└── assets/           Muse logos and icons in violet, cherry, and aqua and palette.html (every theme color)
```

Inside `muse.html`, the code starts with a numbered list of its sections, and every color is a token in the `:root` blocks at the top of the styles (Cherry, Aqua, and Muse Violet, each in dark and light).

### 2. Install the requirements

- **Google Chrome**
- **Python 3.** Check it with `py --version` (or `python --version`) in Command Prompt.

### 3. Start Muse

Double-click `start.bat`. It starts the local server, `server.py`, in a small minimized window (only if it isn't already running), then opens Muse in Chrome at:

```text
http://localhost:8765/muse.html
```

Don't open `muse.html` directly as a file. YouTube playback needs the local server.

### 4. Add a YouTube API key

1. Create a project in Google Cloud and enable **YouTube Data API v3**.
2. Create an API key. Under website restrictions, allow `http://localhost:8765/*`.
3. In Muse, open **Settings**, paste the key, and choose **Test key**.

Finding the music video for a new song costs about 100 of the free 10,000 daily quota units, or about 200 when the first search finds no real video. Matches are saved, so replaying a song costs nothing.

## Importing from Spotify

Copy a playlist or album link in Spotify (**Share → Copy link to playlist**), then paste it on the **Import** tab or straight into the search box. Muse creates a playlist with the same name, cover and songs. This works for any public playlist, including other people's and Spotify's own, with no Spotify account, app or key.

How it works: `server.py` reads Spotify's public embed page for that link (the same page Spotify shows when a playlist is embedded on a website). That page only lists the first 100 songs, so for the rest the server pages through the playlist the way Spotify's own web player does, using the temporary guest pass the embed page hands out. Browsers don't let a web page read another site directly, which is why this happens in the server. It only runs on your computer (`127.0.0.1`), only contacts Spotify, and ignores requests from other websites.

Limits:

- Private playlists can't be read, because only public ones have an embed page. Make a playlist public in Spotify to import it.
- The paging part isn't an official Spotify feature. If Spotify changes it, imports stop at the first 100 songs and Muse tells you so.

## Downloads

Muse can save songs' audio into the **Music** folder inside the Muse folder. A saved song plays from that file: it starts instantly, gets the visualizer, and doesn't depend on YouTube being quick. Every song has a small download button next to its ⋯ button. It shows a spinner while the song downloads and a filled arrow once it's saved.

**Set up once:** open **Settings → Downloads** and choose **Install downloader**. Muse downloads two programs from their official GitHub pages into the `tools` folder: **yt-dlp.exe**, the downloader, and **deno.exe**, which yt-dlp needs to read YouTube. Together they're about 120 MB, and nothing else on your computer changes. YouTube changes often, so if downloads start failing, choose **Update downloader** to fetch the latest versions.

**Saving songs:**

- Click the download button on any song (it appears when you point at the row), or the **Download** button on a playlist or album. It's also in each song's ⋯ menu.
- Songs you've played three times save themselves in the background. You can turn this off in Settings.
- Three songs download at once, which makes albums and playlists about three times faster. You can choose 1 to 4 in Settings → Downloads.
- Without an account, YouTube allows about 300 songs an hour. On very long playlists Muse pauses after 250 songs in an hour and carries on by itself. If YouTube says "try again later", the rest wait 15 minutes (longer if it happens again) and then continue.
- Progress shows in Settings → Downloads, and on the Settings item in the sidebar.

**Getting the right recording:** for each song, the server first searches **YouTube Music's Songs** list, which only has official releases. If nothing there is a clear match, it tries regular YouTube, preferring the artist's official "Topic" channel. Either way, it picks the upload whose title, artist and length match the song, and skips anything that isn't the studio version: live recordings, sessions, acoustic or demo versions, covers, karaoke, remixes, extended mixes and sped-up or slowed edits. The exception is when the song title itself asks for that version, such as a track from a live album or a song called "Live Forever". It saves the audio as M4A, YouTube's own AAC audio with no re-encoding and no ffmpeg needed, named `Artist - Title [video id].m4a`. The list of saved songs is kept in `Music/muse-downloads.json`.

**Playing:** saved songs play from the Music folder by default. To watch a saved song's video, choose **Watch the video instead** in the now playing panel; **Play the saved copy** switches back. To always get the video, turn off "Play saved songs from the Music folder" in Settings.

**Removing:** choose **Remove download** in a song's ⋯ menu, or **Remove saved songs** in a playlist's ⋯ menu. The file is deleted from the Music folder; your playlists don't change.

Downloads come from YouTube, so only save music you're allowed to keep.

## Local audio files

Open **Import** and drop audio files or folders onto the box at the top, or click it to choose files. Muse reads each file's title, artist, album, track number and cover art, then keeps its own copy inside this browser. Moving or deleting the originals won't break anything. Local files work everywhere other tracks do: queue, playlists, shuffle and repeat.

Supported formats: MP3, M4A/AAC, FLAC, WAV and OGG. Other formats are refused with the reason shown. AIFF and WMA can't play in Chrome, so convert those to FLAC or MP3 first.

How it stays safe:

- Nothing is uploaded. Files are only read when you drop or choose them, and the copy lives in this browser's storage on your computer.
- Every file is checked three ways: its extension, its actual contents (so a renamed program or web page is refused), and a real playback test in Chrome.
- There's a 1 GB limit per file and a 2,000-file limit per drop.
- Cover art is only accepted when it's a real JPEG, PNG, GIF or WebP image, and it's redrawn into a fresh small image, so nothing hidden in it survives.
- Tag text is cleaned and always shown as plain text.
- Dropping a file anywhere outside the box does nothing, so the browser can't leave the app to open it.
- The page has a Content Security Policy that only allows the services Muse uses (YouTube, Deezer, MusicBrainz, Wikidata, Google Fonts). Spotify is only contacted by the local server.

Removing a file (⋯ → Remove from local files) deletes Muse' copy only, never your original. Library backups include playlists but not the audio files themselves.

## Why localhost and not 127.0.0.1

Muse always runs at `http://localhost:8765`. YouTube refuses to play most official music videos inside pages served from `127.0.0.1` and shows "the uploader doesn't allow this video outside YouTube" (error 150), while the same videos play normally at `localhost`.

The browser stores data separately for each address. If you used a version that ran at `127.0.0.1`, Muse brings your playlists, queue, settings and video matches over to `localhost` the first time it opens there. Local audio files are too big to carry that way, so the Import tab shows a **Bring them over** button that moves them in one click (allow the pop-up if Chrome asks).

## Troubleshooting

**YouTube error 153, or videos don't play.** Make sure the address starts with `http://localhost:8765/`. If it starts with `file:///`, close the window and use `start.bat`.

**"Your YouTube key doesn't allow this address."** Add `http://localhost:8765/*` to the key's website restrictions in Google Cloud → Credentials.

**"Link import needs the Muse helper."** An older plain server is still running. Close the **Muse Server** window and open Muse with `start.bat` again. (`start.bat` normally replaces the old server by itself.)

**`py` is not recognized.** Install Python 3 with "Add Python to PATH" checked. The launcher also tries `python`.

**An artist is missing.** A few artists aren't in Deezer's catalog (Adele, for example). Muse then offers the artist from MusicBrainz (a slower page, but still playable), or you can use the **YouTube** search tab.

## Muse rebrand and upgrading

Close the old server. Copy these files and the assets folder into your existing app folder (you may rename that folder Muse), keeping its Music and tools folders. Run **start.bat**. Keep the same browser profile and localhost:8765 address to retain playlists, settings, video matches, and imported audio. Existing Cherry/Aqua selections remain selected; a fresh installation defaults to Muse Violet. Settings → Appearance switches all three palettes in light, dark, or system mode.

Old bookmarks to brokebeats.html redirect to muse.html. The established browser storage keys and internal audio database are intentionally retained so the rebrand does not lose your data. The server reads the old brokebeats-downloads.json when the new muse-downloads.json does not yet exist; subsequent download-index saves use the new name. Existing backup JSON files still import normally. New backup filenames start with muse-backup.

## Brand assets

The supplied logo is in assets/muse-logo-violet.png. Cherry and Aqua colorways are in assets/muse-logo-cherry.png and assets/muse-logo-aqua.png. Matching square icons and multi-size Windows .ico files are included for each color. The sidebar and browser favicon follow the selected accent. The palette page includes all six combinations and visualizer color ramps.

## Validation

JavaScript syntax and 18 theme initialization/switching cases were checked, including the legacy Forest alias and unknown-accent fallback. All packaged web assets and the old bookmark redirect were served successfully. The old download index was loaded and saved under the new Muse filename. Full Chrome rendering, Windows launcher execution, and live third-party playback were not available in the build environment.

## Refined visualizer gradients

Aqua rises from teal/cyan through mint green into yellow-lime at high levels. Muse Violet rises from purple through magenta into warm amber. Light mode uses deeper versions of these colors so the spectrum stays visible on its pale background. Falling peak caps have a contrasting color and a matching glow. Cherry now rises from deep cherry through coral-orange into warm gold, with peach-white peak caps in dark mode and deep rose caps in light mode.

Color remains tied to height on the stage: quiet bands stay in the low colors, and louder bands reach the contrasting upper colors. Audio analysis, bar response, peak-hold timing, and the gradient stops (0%, 28%, 60%, 92%) are unchanged. The full 55-token reference for each of the six palettes remains in assets/palette.html.

The release filenames are muse.html, server.py, start.bat, and README.md. Start the app with start.bat; keep your existing Music and tools folders.

All three palettes use the same subtle peak-cap glow: 6 CSS pixels of blur, with 55% source opacity in dark mode and 28% in light mode. The glow belongs to the small falling caps above the spectrum bars; the bar gradients stay crisp. Peak timing and audio response are unchanged.

## Theme-tinted peak caps

Dark mode caps are almost white with a theme tint: Cherry peach-white #FFF0EA, Aqua ice-aqua #EAFFFA, and Muse Violet lavender-white #F3EDFF. Their soft glows follow the same hue. Light mode uses deeper caps for separation from the pale stage: Cherry deep rose #9B3048, Aqua deep teal #086B70, and Muse Violet deep purple #61349A. The cap glow remains subtle (6px; 55% dark / 28% light). Spectrum gradients and animation are unchanged.
