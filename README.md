# Muse

Muse is a local music player that combines catalog search, YouTube playback, local audio, and playlists. It runs in Chrome at `http://localhost:8765/muse.html` through a small Python server. Settings and playlists stay in your browser; downloads stay in the app’s `Music` folder.

## Features

- A home page with your recently played songs, mixes made from the artists you play most, and popular playlists and charts from Deezer and YouTube.
- Search songs, artists, and albums using Deezer, with MusicBrainz metadata support.
- Play YouTube videos, imported audio, or downloaded copies.
- Manage playlists and a queue with shuffle, repeat, drag-to-reorder, and play next.
- Like songs with the heart beside them in search results and playlists, or beside the playing song; they collect in **Liked Songs**.
- Import public Spotify links or text/CSV tracklists.
- Use the now-playing panel, theater view, fullscreen, and keyboard shortcuts.
- Choose dark, light, or system mode with Cherry, Aqua, or Muse Violet accents in **Settings → Appearance**. The full color reference is in `assets/palette.html`.
- Show an audio-reactive visualizer for local and downloaded files, in nine styles. YouTube tracks show their video instead.
- Shape the sound of local and downloaded songs with a seven-band equalizer and presets in **Settings → Equalizer**.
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

Double-click **`start.bat`**. If Muse Server is already running the current `server.py`, it's left running (downloads in progress carry on) and Muse just opens. Otherwise it closes the old server, starts **Muse Server**, waits until it answers, and opens Muse in Chrome. Songs still waiting to download are saved and carry on after a restart. Keep the server window running while using the app. If the server can't start, its window stays open to show why.

Every page has its own address, so the browser's Back and Forward buttons, your mouse's back button and **Alt+←** move between pages, going back returns to where a page was scrolled, and a reload stays on the page you were on.

Use `http://localhost:8765/muse.html`. Opening `muse.html` directly or using `127.0.0.1` can cause YouTube playback errors.

### 3. Get a YouTube Data API v3 key

Muse uses a free **YouTube Data API v3** key to find the music video for each song. You set it up once. It takes about 10 minutes and doesn't need a credit card or billing.

**A. Create a project**

1. Go to [console.cloud.google.com](https://console.cloud.google.com) and sign in with your Google account. The first time, agree to the terms of service.
2. Click the project picker at the top of the page (next to the Google Cloud logo), then **New project**.
3. Name it `Muse` (any name works) and click **Create**. When it finishes, check that the project picker shows **Muse**.

**B. Turn on YouTube Data API v3**

4. Open the menu (☰) and go to **APIs & Services → Library**.
5. Search for `YouTube Data API v3`, open it, and click **Enable**.

**C. Create the key**

6. Go to **APIs & Services → Credentials**.
7. Click **Create credentials → API key**. The new key is a long code that starts with `AIza`. Copy it, or come back to this page later and click **Show key**. If the window asks for restrictions right away, you can set them there using step 8.

**D. Lock the key to Muse**

This keeps anyone else from using your key if it ever leaks.

8. On the Credentials page, click the key's name to edit it:
   - Under **Application restrictions**, choose **Websites**, click **Add**, enter `http://localhost:8765/*`, and click **Done**.
   - Under **API restrictions**, choose **Restrict key** and tick **YouTube Data API v3**.
   - Click **Save**.
9. Wait about 5 minutes. A new key and changes to its restrictions take a few minutes to start working.

**E. Add the key to Muse**

10. Start Muse with `start.bat`, open **Settings → YouTube**, paste the key, and choose **Test key**. When it says the key works, it's saved.

**How far the free key goes**

Finding the video for a song you haven't played before uses one YouTube search (two if the first search doesn't turn up a real music video). Google allows **100 searches a day** per project, so that's about 50–100 new songs a day. The count resets at midnight Pacific time. Muse saves every match, so replaying songs, saved downloads, and local files cost nothing. If you hit the limit, Muse says so, and songs that are already matched keep playing.

## Home

The Search page doubles as Muse's home: with nothing typed in the search box, it shows a home page like a streaming service's. Click the Muse logo or name at the top of the sidebar to go back to it from anywhere.

- **Quick tiles** at the top: **Liked Songs** first (once you've liked a song), then the playlists, albums and mixes you played lately, then your other playlists. Hover a tile and click its play button to play it right away.
- **Recently played**: the songs you started lately, newest first.
- **Made for you**: a mix for each artist you play most, built from Deezer's radio for that artist. **More like …** suggests songs like the artist you played last. These appear after you've played a few songs.
- **Trending on YouTube** and **YouTube charts**: YouTube's music charts for your country and YouTube Music's Top 100 playlists.
- **Popular playlists**, **Top songs right now**, **Popular albums** and **Popular artists**: Deezer's charts.

Click a song card to play that song on its own, the same as a search result. Click a playlist or mix to open it, then play it, shuffle it, add it to the queue, or **Save to my playlists** to keep a copy in the sidebar. Right-click a song card for the usual song menu.

Songs from the YouTube rows play their video directly, so they don't use any of your 100 daily YouTube searches. Loading those rows uses a few of the key's separate 10,000 daily units, and Muse keeps them for 6 hours. Songs from the Deezer rows are matched to a video the first time you play them, like any other song. The Deezer rows need no key.

## Liked Songs

Click the heart beside a song in search results or a playlist (it appears when you point at the song), or the heart beside the playing song in the player bar, or press **L**. A filled heart means the song is liked; click it again to remove it. You can also use **⋯ → Save to Liked Songs** on any song.

To see them, go to the home page (click the Muse logo): **Liked Songs** is the first tile, newest songs first. It plays, shuffles, adds to the queue and downloads like a playlist; its downloads go in a `Liked Songs` folder in `Music`. Liked songs are kept in this browser like your playlists, so use **Settings → Library → Export backup** to take them to another computer.

## Imports and local audio

### Spotify and tracklists

Paste a public Spotify playlist or album link into **Import** or the search box. No Spotify sign-in is required. Private playlists cannot be imported; changes to Spotify may limit longer imports to the first 100 songs. Muse reports incomplete imports, and songs Spotify can't share (your own local files, songs taken off Spotify). Importing the same link again updates the playlist it made before, adding only the songs it's missing.

The Import page also accepts plain-text and CSV tracklists: Exportify CSV files, rows copied from a spreadsheet (artist, then title), "Artist - Title" lines, or "Title by Artist" lines. Adding a song to a playlist that already has it is skipped.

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
| Halo (ring of bars) | Bars standing out from a ring on a field of stars; the ring swells smoothly on the bass and the bars fall back gently between beats |
| Pulse (mirrored lines) | Thin lines mirrored above and below a glowing center line |
| Crown (floating ring) | A ring of glowing spikes floating over a dark mirror floor; the loud parts rise as tall spikes, every kick drum sends ripples across the floor, and specks of light drift up around it |
| Nova (sparking circle) | A glowing circle that bursts into jagged spikes where the music is loudest, throwing off sparks, with a small star inside that swells with the bass, in front of a faint band of stars |
| Orb (mesh sphere) | A turning wireframe ball, crumpled by the music, with big rounded spikes pushing out of it wherever part of the music jumps above the rest, and dust drifting off its edge on the beat |
| Field (dot plain) | A round plane of dots where the loudest parts of the music rise as peaks and each kick sends out a ripple |

The styles adjust to each song’s loudness and follow light or dark mode. All of them follow your accent color (Muse Violet, Cherry or Aqua); in Muse Violet, Orb and Field also use its cyan. Every style except the bars is drawn on the graphics card (WebGL) so it stays smooth at full screen; if a browser has WebGL turned off, the bars show instead.

## Equalizer

**Settings → Equalizer** shapes the sound of local files and saved songs. YouTube videos play inside YouTube’s own player, which Muse can’t change, so keep **Play saved songs from the Music folder** on in Settings → Downloads to hear the equalizer on songs you’ve saved.

- **Bands:** seven, from −12 to +12 dB: 60 Hz (sub-bass), 150 Hz (bass), 400 Hz (low mids), 1 kHz (mids), 2.4 kHz (presence), 6 kHz (brilliance) and 15 kHz (air).
- **Adjusting:** drag a dot, or press anywhere on the curve to bring the nearest band there; it catches at 0 dB. From the keyboard, Tab to a dot, then use ↑ and ↓ for half a decibel or Page Up and Page Down for 3. The curve is the equalizer’s real response, so what you see is what you hear.
- **Presets:** a few, each clearly different (see the table below). Moving a dot makes your own **Custom** curve, which stays in the list while you try presets. **Reset** goes back to flat.
- **On and off:** the switch beside the title. Changing anything turns the equalizer on.
- **Volume:** raising a band turns the overall volume down by the same amount, so loud songs don’t distort. The presets keep their boosts modest to keep that small; turn the volume up a little to compare them with Flat at the same loudness.

| Preset | What it does | Good for |
|---|---|---|
| Flat | Nothing: the song as it was mastered | Everything |
| Bass boost | Deep bass up about 5 dB; the upper bass stays clean, so it thumps without booming | More low end on any music |
| Treble boost | Detail and air up 2.5–3.5 dB from 4 kHz | Dull recordings, warm headphones |
| Vocal boost | Brings voices forward (1–4 kHz up) and turns down the bass that masks them | Singers, podcasts, audiobooks |
| Low volume | Restores the bass and air your ears stop hearing when music is quiet | Late-night or background listening |
| Rock & pop | Kick-drum punch, less boxiness, a little bite and cymbal air | Rock, metal, pop, country |
| Hip-hop & electronic | Deep, tight sub-bass and crisp hi-hats | Hip-hop, R&B, EDM, dance, reggaeton |
| Acoustic & classical | Warm body and open air | Acoustic, folk, jazz, classical, piano |

The presets were built from listening research (Harman's studies of preferred sound, the ISO 226 equal-loudness contours, speech-clarity research) and checked against real songs. The genre ones stay gentle on purpose, because songs are already mastered for their genre.

The visualizer shows the sound after the equalizer.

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

Use **⋯ → Remove download…** on a song (Muse asks first) to delete its saved copy: inside a playlist, the copy in that playlist's folder; anywhere else, every copy. **Remove saved songs** in a playlist's ⋯ menu empties that playlist's folder (copies in other folders stay). Neither removes songs from playlists.

Only download music you are allowed to keep.

## Storage and backups

Keep using the same browser profile and `localhost:8765` address to access your saved settings, playlists, and imported audio. Clearing browser site data can remove them. Chrome gives Muse about 5 MB for playlists, liked songs and the queue; if a change ever doesn't fit, Muse says so (very long playlists or queues use the most room). Two Muse windows can be open at once: playlists, likes and settings stay in step, and starting a song in one pauses the other.

Library backups contain playlists, liked songs and saved video matches, **not audio files**. Keep separate copies of your original audio and downloaded `Music` folder.

If you previously used the app at `127.0.0.1`, Muse can transfer its saved browser data. For local audio, use **Import → Bring them over** and allow the pop-up if prompted.

## Troubleshooting

| Problem | What to do |
|---|---|
| Muse looks unchanged after an update | Close the Muse window and run `start.bat` again. If it still looks old, press **Ctrl+F5** in the Muse window to reload it completely. |
| Videos do not play, or YouTube shows error 150/153 | Close the app and launch `start.bat`. Confirm the address is `http://localhost:8765/muse.html`, not `file:///` or `127.0.0.1`. |
| API key does not allow this address | Add `http://localhost:8765/*` to the key’s website restrictions in Google Cloud, then test it again in Settings. |
| Test key says the API isn't enabled or the key is invalid | Check that the project picker in Google Cloud shows the same project the key belongs to, and that **YouTube Data API v3** is enabled there (step 5). Wait 5 minutes after changes, then test again. |
| YouTube API quota is used up for today | The 100 daily searches are spent. Songs you've already played still work; new songs can be matched again after midnight Pacific time. |
| Spotify import says it needs the helper | Close **Muse Server** and relaunch `start.bat` to load the current server. |
| `py` or `python` is not recognized | Install Python 3 with **Add Python to PATH** enabled. The launcher tries both commands. |
| Downloads fail | Choose **Update downloader** in Settings. If a rate-limit pause is shown, let the queue resume. If YouTube asks Muse to confirm it isn't a bot, downloads pause for an hour; updating the downloader often helps. |
| An artist is missing from search | Try the **YouTube** search tab. Muse may also offer a MusicBrainz result when Deezer has no match. |
| The equalizer changes nothing | It works on local files and saved songs. A YouTube video playing shows its video, and YouTube's player keeps its sound to itself. Turn on **Play saved songs from the Music folder** in Settings → Downloads, or play a local file. |
