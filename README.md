# BrokeBeats

## Technical Overview

BrokeBeats is a local-first, browser-based music player built with HTML, CSS, and vanilla JavaScript. The app runs through a lightweight localhost server and combines external music metadata and YouTube playback APIs with client-side queue, playlist, search, and library management.

There is currently no dedicated backend or database. App settings, playlists, cached video matches, and other user data are stored locally in the browser. YouTube handles media playback, MusicBrainz provides music metadata and catalog information, and Spotify integration can optionally be used for playlist importing.

## Key Features

- Search for artists, albums, songs, and YouTube videos
- Smart search ranking to surface better matches
- Browse artist discographies and album track lists
- Queue management with quick add and remove controls
- Create and manage playlists
- YouTube playback with artwork, metadata, and video support
- Optional Spotify playlist importing
- Fullscreen desktop-style interface
- Local library and settings storage
- Runs locally on your computer with no web hosting required

## Setup

### 1. Download BrokeBeats

Clone this repository or download it as a ZIP.

Place the BrokeBeats folder here:

```text
C:\Users\YOUR-NAME\Documents\BrokeBeats
```

The folder should contain at least:

```text
BrokeBeats
├── brokebeats.html
└── start.bat
```

### 2. Install the Requirements

BrokeBeats currently uses a small local web server so YouTube playback works correctly.

You will need:

- **Google Chrome**
- **Python 3**

After installing Python, make sure the `py` command works from Command Prompt.

You can test it with:

```text
py --version
```

### 3. Add a YouTube API Key

BrokeBeats uses the YouTube Data API to search for and match videos.

1. Create a project in Google Cloud.
2. Enable **YouTube Data API v3**.
3. Create an API key.
4. Open BrokeBeats.
5. Go to **Settings**.
6. Paste the key into the YouTube API section and save it.

The API key is stored locally in your browser.

### 4. Start BrokeBeats

Double-click:

```text
start.bat
```

The launcher starts a local server and opens BrokeBeats in Chrome.

The app should open at:

```text
http://localhost:8765/brokebeats.html
```

Do **not** open `brokebeats.html` directly with `file://`. YouTube embedded playback requires BrokeBeats to run through localhost.

## Optional Spotify Import

Spotify support is only required if you want to import Spotify playlists.

To enable it:

1. Create an app in the Spotify Developer Dashboard.
2. Copy your Spotify Client ID.
3. Open **Settings** in BrokeBeats.
4. Paste the Client ID into the Spotify section.

Normal BrokeBeats playback does not require Spotify.

## Local and Free

BrokeBeats runs locally on your computer and does not require paid hosting or a dedicated server. Your playlists, settings, and saved video matches are stored locally in your browser.

An internet connection is still required for music metadata, artwork, YouTube search, and YouTube playback.

## Troubleshooting

**YouTube Error 153**

Make sure you launched BrokeBeats using `start.bat` and that the address begins with:

```text
http://localhost:8765/
```

If the address begins with `file:///`, close it and launch the app again using `start.bat`.

**`py` is not recognized**

Install Python 3 and enable the option to add Python to your PATH during installation.

**Search works but videos do not play**

Confirm that:

- You launched BrokeBeats through `start.bat`
- Your YouTube API key is valid
- YouTube Data API v3 is enabled for the Google Cloud project

## Project Status

BrokeBeats is currently under active development. Features, search logic, playback behavior, and the interface may continue to change as the project improves.
