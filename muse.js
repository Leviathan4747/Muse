/* MUSE: the script. muse.html loads this file; the styles are in muse.css.
   Every section below starts with a banner holding its code: search for the code (for
   example JS-17) to jump there. A code that starts with CSS- points into muse.css, and one
   that starts with HTML- into muse.html.

     JS-00  Before the first paint
     JS-01  Basics                                 JS-20  Video placement
     JS-02  App state and saving                   JS-21  Theme and accent
     JS-03  Tracks and artwork                     JS-22  Now-playing panel
     JS-04  Toasts, dialogs and menus              JS-23  HTML helpers
     JS-05  Playlists and Liked Songs              JS-24  Navigation and pages
     JS-06  Queue                                  JS-25  Sidebar
     JS-07  MusicBrainz                            JS-26  Track lists
     JS-08  Deezer catalog                         JS-27  Search view
     JS-09  YouTube: search and video matching     JS-28  Artist and album views
     JS-10  Local files: reading files             JS-29  Home
     JS-11  Local files: library and import        JS-30  List pages
     JS-12  Local files: page, playback, clearing  JS-31  Playlist, Liked Songs, queue, theater
     JS-13  Visualizer: audio and spectrum bars    JS-32  Import and Settings views
     JS-14  Visualizer: helpers, backgrounds       JS-33  Spotify and text import
     JS-15  Visualizer: WebGL engine               JS-34  Click actions
     JS-16  Visualizer: the styles                 JS-35  Drag and drop
     JS-17  Downloads                              JS-36  Keyboard shortcuts
     JS-18  Playback: YouTube player, controls     JS-37  Other Muse windows
     JS-19  Player bar                             JS-38  Start-up

   Where to start looking:  playback JS-18 (the controls it shares with local files are in
   JS-12) · video matches JS-09 · downloads JS-17 (and server.py DOWNLOADS) · Spotify links
   JS-33 (and server.py SPOTIFY) · local files JS-10 to JS-12 · a button JS-34 (search for
   its data-action) · a page JS-24 (VIEWS) · colors CSS-01 and CSS-02 in muse.css
*/
'use strict';

/* =============================================================================
   JS-00  BEFORE THE FIRST PAINT
   Theme, accent color and the font. muse.html holds the first paint until this file has
   run (blocking="render" on its script tag), so the page never flashes the other colors
   while it starts. applyTheme() (JS-21) sets the same things once the app runs.
   ============================================================================= */

try {
  const saved = k => JSON.parse(localStorage.getItem('mp.' + k));
  const theme = saved('theme') || 'dark';
  const root = document.documentElement;
  root.dataset.theme = theme === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : theme;
  const storedAccent = saved('accent');
  const accent = ['cherry', 'aqua', 'violet'].includes(storedAccent) ? storedAccent : 'violet';
  root.dataset.accent = accent;
  document.getElementById('favicon').href = `assets/muse-icon-${accent}.png`;
} catch { }

/* The Inter Tight font loads without holding up the first paint: a stylesheet in the page's
   head makes the browser wait for Google (and offline, for the request to fail) before
   drawing anything. Until it arrives, text shows in the system font. */
{
  const font = document.createElement('link');
  font.rel = 'stylesheet';
  font.href = 'https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400..900&display=swap';
  document.head.append(font);
}

/* =============================================================================
   JS-01  BASICS
   Small helpers used everywhere: $ and $$, esc (HTML-escape), fmt (m:ss), norm (text for
   comparing names), copyText (to the clipboard), store (localStorage, with what happens when
   it's full) and svg (icons).
   ============================================================================= */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}[c]));

const sleep = ms => new Promise(r => setTimeout(r, ms));
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-5);

/* "1 song", "12 songs". `shown` is how the number is written, if not as is (e.g. 1,234). */
const plural = (n, word, shown = n) => `${shown} ${word}${n === 1 ? '' : 's'}`;

const fmt = ms => {
  if (!ms || !isFinite(ms) || ms < 0) { return '0:00'; }
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  const x = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
};

/* Text for comparing names: lowercase, accents dropped, punctuation turned into spaces
   ("Beyoncé" → "beyonce"). Letters and numbers from other scripts (Korean, Japanese, Cyrillic,
   Greek...) are kept, so songs with non-Latin titles stay different songs. server.py has the
   same rule for matching YouTube titles. */
const NORM_LATIN = [[0x1AB0, 0x1AFF], [0x1D00, 0x1EFF], [0x20D0, 0x20FF], [0x2C60, 0x2C7F], [0xA720, 0xA7FF], [0xAB30, 0xAB6F], [0xFE20, 0xFE2F]];
const NORM_WORD = /[\p{L}\p{N}\p{M}]/u;

function normKeep(c) {
  const cp = c.codePointAt(0);
  if (cp < 0x370 || NORM_LATIN.some(([a, b]) => cp >= a && cp <= b)) {
    return false; // Latin (with its accents) and symbols: a space, as before
  }
  return NORM_WORD.test(c);
}

const norm = s => {
  const t = String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  if (!/[^\x00-\x7f]/.test(t)) {
    return t.replace(/[^a-z0-9]+/g, ' ').trim(); // plain ASCII: the quick way
  }
  return t.replace(/[^a-z0-9]/gu, c => normKeep(c) ? c : ' ').replace(/ {2,}/g, ' ').trim();
};

const decodeHtml = (() => {
  const t = document.createElement('textarea');
  return s => {
    t.innerHTML = s;
    return t.value;
  };
})();

/* Puts text on the clipboard and says so (`msg`) in a toast. */
async function copyText(s, msg) {
  try {
    await navigator.clipboard.writeText(s);
    toast(msg);
  } catch {
    toast('Couldn’t copy to the clipboard');
  }
}

const store = {
  get(k, d) {
    try {
      const v = localStorage.getItem('mp.' + k);
      return v == null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  },
  /* Returns false if it couldn't be saved. When Chrome's storage for Muse (about 5 MB) is
     full, the caches are trimmed and it tries again; if it still can't, the listener is
     told once, instead of the change quietly disappearing at the next reload. */
  set(k, v) {
    let json;
    try {
      json = JSON.stringify(v, (key, val) => key.startsWith('_') ? undefined : val);
    } catch (e) {
      console.warn('storage', k, e);
      return false;
    }
    for (let n = 0; n < 2; n++) {
      try {
        localStorage.setItem('mp.' + k, json);
        return true;
      } catch {
        if (n || !freeStorage(k)) {
          storageFull(k);
          return false;
        }
      }
    }
    return false;
  }
};

/* Room for the library: drop what can be fetched again (home page data, artist photos,
   release types, older video matches, old play counts), oldest and biggest first. True if
   anything went. */
function freeStorage(keep) {
  let freed = false;
  for (const k of ['homeCache', 'artistImages', 'mbKinds2']) {
    if (k !== keep && localStorage.getItem('mp.' + k) != null) {
      localStorage.removeItem('mp.' + k);
      freed = true;
    }
  }
  if (keep !== 'mbKinds2') {
    forgetMbKinds(); // in memory too, or the next artist's save would write them all back
  }
  if (keep !== 'ytcache' && Object.keys(S.yt).length > 50) {
    trimYt(Math.floor(Object.keys(S.yt).length / 2));
    saveYt();
    freed = true;
  }
  if (keep !== 'playCounts' && S.plays && Object.keys(S.plays).length > 500) {
    const ks = Object.keys(S.plays);
    ks.slice(0, ks.length - 500).forEach(x => delete S.plays[x]);
    try {
      localStorage.setItem('mp.playCounts', JSON.stringify(S.plays));
      playsNew.clear(); // they're in what was just written
    } catch { }
    freed = true;
  }
  return freed;
}

const STORAGE_NAMES = {
  playlists: 'playlists',
  liked: 'Liked Songs',
  queue: 'queue',
  unshuffled: 'queue',
  settings: 'settings'
};
let storageWarned = false;

function storageFull(k) {
  console.warn('storage full', k);
  const what = STORAGE_NAMES[k];
  if (!what || storageWarned) { return; }
  storageWarned = true;
  toast(`Muse’s storage is full, so your latest ${what} changes couldn’t be saved. Very long playlists or queues use the most room: removing one frees space. Settings → Export backup keeps a copy.`, 9000);
}

const svg = (id, f = '') => `<svg class="i ${f}"><use href="#i-${id}"/></svg>`;

/* =============================================================================
   JS-02  APP STATE AND SAVING
   S holds everything Muse knows right now (queue, playlists, settings, the page on screen...).
   Most of it is loaded from localStorage here and written back by save(), a moment after a change.
   ============================================================================= */

/* Saved YouTube matches are {c: candidates, t: last used, v: matcher version, pin, bad}.
   Thumbnails at YouTube's usual address aren't saved (see saveYt); they're put back here. */
const ytThumb = id => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

/* True once the library loaded here lost fields that older versions saved and nothing reads
   (publishedAt on a video match, dzId and rank on a song): start-up (JS-38) then saves the
   slimmer copies once. */
let slimmed = false;

function migrateYt(raw) {
  const out = {};
  for (const k in raw || {}) {
    const e = raw[k];
    const c = e && Array.isArray(e.c) ? e.c : null;
    if (!c) { continue; }
    for (const x of c) {
      if (x && x.id && !x.thumb) {
        x.thumb = ytThumb(x.id);
      }
      if (x && 'publishedAt' in x) {
        delete x.publishedAt;
        slimmed = true;
      }
    }
    out[k] = e;
  }
  return out;
}

function slimTracks(tracks) {
  for (const t of Array.isArray(tracks) ? tracks : []) {
    if (t && typeof t === 'object' && ('dzId' in t || 'rank' in t)) {
      delete t.dzId;
      delete t.rank;
      slimmed = true;
    }
  }
}

const S = {
  view: 'search',
  arg: null,
  queue: store.get('queue', []),
  index: store.get('index', -1),
  shuffle: store.get('shuffle', false),
  unshuffled: store.get('unshuffled', null),
  repeat: store.get('repeat', 'off'),
  volume: store.get('volume', 80),
  muted: store.get('muted', false),
  panel: store.get('panel', true),
  theme: store.get('theme', 'dark'),
  accent: store.get('accent', 'violet'), // accentName() reads it
  playlists: store.get('playlists', []),
  settings: Object.assign({ ytKey: '' }, store.get('settings', {})),
  yt: migrateYt(store.get('ytcache', {})),
  discoOrder: store.get('discoOrder', 'asc'),
  recent: store.get('recent', []),       // songs started lately, newest first (home's Recently played)
  recentCtx: store.get('recentCtx', []), // playlists, albums and mixes played lately (home's quick tiles)
  liked: store.get('liked', []),         // the songs you've liked, newest first (Liked Songs)
  listSort: store.get('listSort', {}),   // how each playlist, Liked Songs and Local files are sorted (see setListSort)
  search: { q: '', type: 'all' },
  playing: false,
  ready: false,
  loadedFor: null,
  loading: false
};

if (S.index >= S.queue.length) {
  S.index = S.queue.length ? 0 : -1;
}

/* The shuffled queue's original order is saved as song ids, not a second copy of every
   song: it's always the same songs as the queue. S.unshuffled holds the queue's own song
   objects, so a song found in one list is the same object in the other. */
function restoreUnshuffled(raw) {
  if (!Array.isArray(raw)) { return null; }
  const byId = new Map(S.queue.map(t => [t.id, t]));
  const out = [];
  for (const x of raw) {
    const t = byId.get(x);
    if (t) {
      out.push(t);
      byId.delete(t.id);
    }
  }
  out.push(...byId.values()); // anything missing keeps its queue order at the end
  return out;
}

/* Playlist ids and home tile kinds end up inside the page's HTML. Saved data comes from
   this browser or a backup file, so anything that isn't a plain id is
   replaced (a playlist keeps its songs under a new id) or dropped (a home tile). */
const SAFE_ID = /^[\w-]{1,64}$/;

function sanitizeLibrary() {
  if (!Array.isArray(S.playlists)) {
    S.playlists = [];
  }
  S.playlists = S.playlists.filter(p => p && typeof p === 'object' && Array.isArray(p.tracks));
  for (const p of S.playlists) {
    if (typeof p.id !== 'string' || !SAFE_ID.test(p.id)) {
      p.id = uid();
    }
    p.name = String(p.name ?? 'Playlist');
  }
  if (!Array.isArray(S.liked)) {
    S.liked = [];
  }
  if (!Array.isArray(S.queue)) {
    S.queue = [];
  }
  S.recentCtx = (Array.isArray(S.recentCtx) ? S.recentCtx : []).filter(c => c && /^[a-z]{1,16}$/.test(c.kind));
  if (!S.listSort || typeof S.listSort !== 'object' || Array.isArray(S.listSort)) {
    S.listSort = {};
  }
}

sanitizeLibrary();
[S.queue, S.liked, S.recent, ...S.playlists.map(p => p.tracks)].forEach(slimTracks);
S.unshuffled = restoreUnshuffled(S.unshuffled);

const cur = () => S.queue[S.index] || null;
let saveT = 0;

/* What each saved key holds. Only the keys that changed are written, so a volume change or
   the next song doesn't rewrite every playlist. Recently played, the quick tiles (recentCtx),
   the stage mode and artist ids are written straight away with store.set instead: another
   window takes them in at once (see SYNC_KEYS), and a song it starts meanwhile isn't lost. */
const SAVE_KEYS = {
  queue: () => S.queue,
  index: () => S.index,
  shuffle: () => S.shuffle,
  unshuffled: () => S.unshuffled ? S.unshuffled.map(t => t.id) : null,
  repeat: () => S.repeat,
  volume: () => S.volume,
  muted: () => S.muted,
  panel: () => S.panel,
  theme: () => S.theme,
  accent: () => S.accent,
  playlists: () => S.playlists,
  liked: () => S.liked,
  listSort: () => S.listSort,
  settings: () => S.settings,
  discoOrder: () => S.discoOrder
};
const dirty = new Set();

function saveNow() {
  clearTimeout(saveT);
  saveT = 0;
  for (const k of dirty) {
    store.set(k, SAVE_KEYS[k]());
  }
  dirty.clear();
}

/* save('volume') writes just that; save() with no names writes everything (for changes
   that touch more than one thing). Changes are written a moment later, so a burst of them
   is saved once. */
function save(...keys) {
  for (const k of keys.length ? keys : Object.keys(SAVE_KEYS)) {
    dirty.add(k);
  }
  clearTimeout(saveT);
  saveT = setTimeout(saveNow, 150);
}

/* Call after anything that adds, removes or reorders songs in the queue: it's saved, the
   "is this song queued?" lookup is rebuilt the next time it's needed, and the + / − buttons of
   the rows on screen are set right (JS-06), once per frame however many changes there were.
   The queue page and theater view are drawn again by whoever changed the queue instead. */
let queueVer = 0;
let queueButtonsDue = false;

function queueChanged() {
  queueVer++;
  save('queue', 'unshuffled', 'shuffle', 'index');
  if (queueButtonsDue) { return; }
  queueButtonsDue = true;
  requestAnimationFrame(() => {
    queueButtonsDue = false;
    if (S.view !== 'queue' && S.view !== 'now') {
      refreshQueueButtons();
    }
  });
}

/* =============================================================================
   JS-03  TRACKS AND ARTWORK
   Song objects (mkTrack, clean), "is this the same song?" tests, artwork and initials HTML,
   broken-image fallbacks, and artist photos (MusicBrainz → Wikidata → Wikimedia Commons).
   ============================================================================= */

function mkTrack(o) {
  return {
    id: uid(),
    title: o.title || 'Untitled',
    artist: o.artist || '',
    album: o.album || '',
    dur: o.dur || 0,
    art: o.art || '',
    mbid: o.mbid || '',
    rgid: o.rgid || '',
    artistId: o.artistId || '',
    ytId: o.ytId || '',
    source: o.source || 'mb',
    pos: o.pos || '',
    disc: o.disc || 0,
    localId: o.localId || ''
  };
}

function clean(t) {
  const c = {};
  for (const k in t) {
    if (!k.startsWith('_')) {
      c[k] = t[k];
    }
  }
  c.id = uid();
  return c;
}

/* "artist|title" in comparable form. It's asked for constantly (queue and like checks on
   every row), so each song object remembers its key until its artist or title changes. */
const trackKeys = new WeakMap();

function trackKey(t) {
  const c = trackKeys.get(t);
  if (c && c.a === t.artist && c.t === t.title) { return c.k; }
  const k = `${norm(t.artist)}|${norm(t.title)}`;
  if (t && typeof t === 'object') {
    trackKeys.set(t, { a: t.artist, t: t.title, k });
  }
  return k;
}
/* Is this the same recording? Used to highlight the playing row in any list. */
function sameTrack(a, b) {
  if (!a || !b) { return false; }
  if (a.localId || b.localId) { return a.localId === b.localId; }
  return !!((a.ytId && a.ytId === b.ytId)
    || (a.mbid && a.mbid === b.mbid)
    || (!a.ytId && !b.ytId && trackKey(a) === trackKey(b)));
}

const caa = (rgid, size = 250) => rgid ? `https://coverartarchive.org/release-group/${rgid}/front-${size}` : '';
const credit = ac => (ac || []).map(x => (x.name || x.artist?.name || '') + (x.joinphrase || '')).join('');

/* ---------- Artist photos ---------- */
/* Artist photos: resolve only on the artist detail page so search stays fast.
   MusicBrainz supplies the Wikidata relationship in the artist lookup; Wikidata
   supplies the Commons filename. Results (including misses) are cached locally. */
const ARTIST_IMG_TTL = 30 * 24 * 60 * 60 * 1000;
const ARTIST_MISS_TTL = 3 * 24 * 60 * 60 * 1000; // "no photo" is checked again sooner
const artistImgCache = store.get('artistImages', {});

function cacheArtistImage(id, url) {
  artistImgCache[id] = { url: url || '', t: Date.now() };
  const ids = Object.keys(artistImgCache);
  if (ids.length > 250) {
    // Keep the 250 most recent; drop the oldest.
    ids.sort((a, b) => (artistImgCache[a]?.t || 0) - (artistImgCache[b]?.t || 0))
      .slice(0, ids.length - 250)
      .forEach(k => delete artistImgCache[k]);
  }
  store.set('artistImages', artistImgCache);
  return url || '';
}

async function resolveArtistImage(a) {
  const id = a?.id || '';
  if (!id) { return ''; }
  const cached = artistImgCache[id];
  if (cached && Date.now() - (cached.t || 0) < (cached.url ? ARTIST_IMG_TTL : ARTIST_MISS_TTL)) {
    return cached.url || '';
  }
  const rels = a.relations || [];
  let direct = '';
  let qid = '';
  for (const rel of rels) {
    const u = rel?.url?.resource || '';
    if (!u) { continue; }
    if (!direct && /image/i.test(rel.type || '') && /\.(?:jpe?g|png|webp)(?:[?#]|$)/i.test(u)) {
      direct = u;
    }
    const m = u.match(/wikidata\.org\/(?:wiki|entity)\/(Q\d+)/i);
    if (!qid && m) {
      qid = m[1].toUpperCase();
    }
  }
  if (direct) { return cacheArtistImage(id, direct); }
  if (!qid) { return cacheArtistImage(id, ''); }
  try {
    const qs = new URLSearchParams({
      action: 'wbgetentities',
      ids: qid,
      props: 'claims',
      format: 'json',
      origin: '*'
    });
    const r = await fetch('https://www.wikidata.org/w/api.php?' + qs);
    if (!r.ok) {
      throw new Error('Wikidata ' + r.status);
    }
    const j = await r.json();
    const file = j?.entities?.[qid]?.claims?.P18?.[0]?.mainsnak?.datavalue?.value || '';
    if (file) {
      const url = `https://commons.wikimedia.org/wiki/Special:Redirect/file/${encodeURIComponent(file)}?width=640`;
      return cacheArtistImage(id, url);
    }
    return cacheArtistImage(id, ''); // Wikidata has no photo for them
  } catch (e) {
    // A network hiccup or a busy Wikidata isn't "no photo": nothing is remembered, so
    // the next visit tries again.
    console.debug('Artist image lookup failed', e);
    return '';
  }
}

function hydrateArtistImage(a, tok) {
  resolveArtistImage(a).then(url => {
    if (!url || !live(tok)) { return; }
    const el = $('#artistHeroArt');
    if (!el) { return; }
    const fallback = el.innerHTML;
    const img = new Image();
    img.className = 'artist-photo';
    img.alt = '';
    img.decoding = 'async';
    img.onload = () => {
      if (live(tok) && el.isConnected) {
        el.replaceChildren(img);
      }
    };
    img.onerror = () => {
      // The initials stay. Not remembered as "no photo": it may only have been the network.
      el.innerHTML = fallback;
    };
    img.src = url;
  });
}

/* ---------- Artwork ---------- */
/* Broken images, without inline handlers (the security policy forbids inline script):
   artwork with data-fail="hide" falls back to its placeholder, and artist photos with
   data-fail="remove" fall back to their initials. */
document.addEventListener('error', e => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement)) { return; }
  if (img.dataset.fail === 'remove') {
    img.remove();
  } else if (img.dataset.fail === 'hide') {
    img.classList.add('fail');
  }
}, true);

/* Square artwork with a themed placeholder behind it (shown when there's no image or it fails). */
function artHTML(src, cls = '', eager = false) {
  const img = src
    ? `<img ${eager ? '' : 'loading="lazy"'} decoding="async" alt="" src="${esc(src)}" data-fail="hide">`
    : '';
  return `<div class="art ${cls}">${img}</div>`;
}

/* Initials placeholder for an artist without a photo ("The Beatles" → "B"). */
function monoHTML(name, extra = '') {
  const ini = String(name || '?').replace(/^the /i, '').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  return `<div class="mono" style="${extra}">${esc(ini)}</div>`;
}

/* =============================================================================
   JS-04  TOASTS, DIALOGS AND MENUS
   toast() messages, ask() and confirmBox() dialogs, and the pop-up menu (openMenu).
   ============================================================================= */

let toastT;

function toast(msg, ms = 3200) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove('on'), ms);
}

function ask(title, { value = '', ok = 'Save', message = '', input = true } = {}) {
  return new Promise(res => {
    const d = $('#dlg');
    const inp = $('#dlgInput');
    const msg = $('#dlgMsg');
    $('#dlgTitle').textContent = title;
    $('#dlgOk').textContent = ok;
    msg.hidden = !message;
    msg.textContent = message;
    inp.hidden = !input;
    inp.value = value;
    d.returnValue = '';
    d.onclose = () => res(d.returnValue === 'ok' ? (input ? inp.value.trim() : true) : null);
    d.showModal();
    if (input) {
      inp.select();
    }
  });
}

const confirmBox = (title, message, ok = 'Delete') => ask(title, { message, ok, input: false });

function openMenu(anchor, items) {
  const m = $('#menu');
  m.innerHTML = items.map((it, k) => {
    if (it === '-') { return '<hr>'; }
    if (it.header) { return `<div class="mh">${esc(it.header)}</div>`; }
    return `<button role="menuitem" data-k="${k}" class="${it.indent ? 'indent' : ''}" ${it.disabled ? 'disabled' : ''}>${esc(it.label)}</button>`;
  }).join('');
  m._items = items;
  m.hidden = false;
  let x;
  let y;
  if (anchor instanceof Event) {
    x = anchor.clientX;
    y = anchor.clientY;
  } else {
    const r = anchor.getBoundingClientRect();
    x = r.left;
    y = r.bottom + 4;
  }
  const mw = m.offsetWidth;
  const mh = m.offsetHeight;
  if (x + mw > innerWidth - 8) {
    x = innerWidth - mw - 8;
  }
  if (y + mh > innerHeight - 8) {
    y = Math.max(8, (anchor instanceof Event ? y : anchor.getBoundingClientRect().top - 4) - mh);
  }
  m.style.left = Math.max(8, x) + 'px';
  m.style.top = Math.max(8, y) + 'px';
  m.querySelector('button:not([disabled])')?.focus({ preventScroll: true });
}

function closeMenu() {
  const m = $('#menu');
  if (!m.hidden) {
    m.hidden = true;
    m._items = null;
  }
}

$('#menu').addEventListener('click', e => {
  const b = e.target.closest('button[data-k]');
  if (!b) { return; }
  const it = $('#menu')._items?.[+b.dataset.k];
  closeMenu();
  it?.fn?.();
});

document.addEventListener('mousedown', e => {
  if (!e.target.closest('#menu')) {
    closeMenu();
  }
});

window.addEventListener('resize', closeMenu);

/* =============================================================================
   JS-05  PLAYLISTS AND LIKED SONGS
   Creating playlists and adding songs to them; liking songs (the hearts) and Liked Songs.
   ============================================================================= */

function playlistMenuItems(getTracks) {
  const items = [{ header: 'Add to playlist' }];
  for (const p of S.playlists) {
    items.push({ label: p.name, indent: true, fn: () => addToPlaylist(p.id, getTracks()) });
  }
  items.push({ label: 'New playlist…', indent: true, fn: () => createPlaylistPrompt(getTracks()) });
  return items;
}

/* A playlist page's ⋯ menu: remove its saved songs, rename, copy as text, duplicate, delete. */
function playlistPageMenu(p) {
  const savedHere = p.tracks.filter(t => dlSavedIn(t, p));
  return [
    ...(savedHere.length ? [{
      label: `Remove ${plural(savedHere.length, 'saved song')}…`,
      fn: async () => {
        const folder = DL.folders[p.id] || p.name;
        if (await confirmBox('Remove saved songs?', `The ${plural(savedHere.length, 'song')} in the “${folder}” folder in Music will be deleted. Copies in other folders and the playlist itself stay.`, 'Remove')) {
          dlRemove(savedHere, { playlist: p });
        }
      }
    }, '-'] : []),
    {
      label: 'Rename…',
      fn: async () => {
        const n = await ask('Rename playlist', { value: p.name });
        if (n) {
          p.name = n;
          save('playlists');
          if (DL.folders[p.id]) { // its downloads folder follows the new name
            dlApi('/api/dl/folder', { pl: p.id, name: n }).then(dlRefresh).catch(() => { });
          }
          renderSide();
          renderView(true);
        }
      }
    },
    {
      label: 'Copy as text',
      fn: () => copyText(p.tracks.map(t => `${t.artist} - ${t.title}`).join('\n'), 'Tracklist copied')
    },
    {
      label: 'Duplicate',
      fn: () => {
        const d = newPlaylist(p.name + ' copy', p.tracks);
        nav('playlist', d.id);
      }
    },
    '-',
    {
      label: 'Delete playlist',
      fn: async () => {
        const kept = DL.folders[p.id] ? ` Its downloaded songs stay in the “${DL.folders[p.id]}” folder in Music.` : '';
        if (await confirmBox('Delete playlist?', `“${p.name}” and its ${p.tracks.length} tracks will be removed. This can’t be undone.${kept}`)) {
          S.playlists = S.playlists.filter(x => x !== p);
          save('playlists');
          // Its page becomes home (Back to it would only say "Playlist not found").
          if (S.view === 'playlist' && S.arg === p.id) {
            S.view = 'search';
            S.arg = null;
            S.search.q = '';
            syncRoute();
          }
          renderSide();
          renderView();
          toast('Playlist deleted');
        }
      }
    }
  ];
}

function newPlaylist(name, tracks = []) {
  const p = {
    id: uid(),
    name,
    tracks: tracks.map(clean),
    created: Date.now()
  };
  S.playlists.push(p);
  save('playlists');
  renderSide();
  return p;
}

async function createPlaylistPrompt(tracks = []) {
  const name = await ask('New playlist', { value: `Playlist ${S.playlists.length + 1}`, ok: 'Create' });
  if (!name) { return null; }
  const p = newPlaylist(name, tracks);
  toast(tracks.length ? `Created ${name} with ${plural(tracks.length, 'track')}` : `Created ${name}`);
  return p;
}

/* Songs already in the playlist aren't added again. */
function addToPlaylist(pid, tracks) {
  const p = S.playlists.find(x => x.id === pid);
  if (!p || !tracks?.length) { return; }
  // Nor is a song twice: each one is checked against the playlist and the songs before it.
  const have = trackLookup(p.tracks);
  const add = [];
  for (const t of tracks) {
    if (!lookupHas(have, t)) {
      add.push(t);
    }
    lookupAdd(have, t);
  }
  if (!add.length) {
    toast(tracks.length === 1 ? `Already in ${p.name}` : `Those songs are already in ${p.name}`);
    return;
  }
  p.tracks.push(...add.map(clean));
  save('playlists');
  renderSide();
  if (S.view === 'playlist' && S.arg === pid) {
    renderView(true);
  }
  const skipped = tracks.length - add.length;
  toast((add.length === 1 ? `Added to ${p.name}` : `Added ${add.length} tracks to ${p.name}`)
    + (skipped ? ` (${skipped} ${skipped === 1 ? 'was' : 'were'} already there)` : ''));
}

const getPl = id => S.playlists.find(p => p.id === id);

/* ---------- Liked Songs ---------- */
/* The songs you've liked (S.liked, newest first, each with the time it was liked). The
   heart beside a song in search results and playlists, and the one in the player bar,
   add or remove one. Liked Songs (the first quick tile on the home page) lists them and
   plays them like a playlist, and its downloads go in a "Liked Songs" folder in Music. */
const LIKED_PL = { id: 'liked', name: 'Liked Songs' };
const LIKED_CTX = { kind: 'liked', id: 'liked', name: 'Liked Songs' };

/* Which song a like belongs to: a local file by its id, a YouTube video by its video id,
   anything else by artist and title (the same test as sameTrack). So a song liked in
   search shows as liked in a playlist and in the player bar too. */
const likeKey = t => t.localId ? 'l:' + t.localId : t.ytId ? 'y:' + t.ytId : 'k:' + trackKey(t);
let likedKeys = new Set(S.liked.map(likeKey));

const isLiked = t => !!t && likedKeys.has(likeKey(t));

function setLiked(t, on) {
  if (!t || (!t.title && !t.ytId) || isLiked(t) === on) { return; }
  const k = likeKey(t);
  if (on) {
    S.liked.unshift({ ...clean(t), liked: Date.now() });
  } else {
    S.liked = S.liked.filter(x => likeKey(x) !== k);
  }
  likedKeys = new Set(S.liked.map(likeKey));
  save('liked');
  refreshLikes();
  homeUpdate('quick');
  toast(on ? 'Added to Liked Songs' : 'Removed from Liked Songs', 2200);
}

const toggleLiked = t => setLiked(t, !isLiked(t));

/* The heart beside a song in a list. */
function likeButton(t) {
  const on = isLiked(t);
  return `<button class="like-btn ${on ? 'on' : ''}" data-action="row-like" aria-pressed="${on}"
    title="${on ? 'Remove from Liked Songs' : 'Save to Liked Songs'}"
    aria-label="${on ? 'Remove' : 'Save'} ${esc(t.title)} ${on ? 'from' : 'to'} Liked Songs">${svg('heart', on ? 'f' : '')}</button>`;
}

/* The player bar's heart follows the song that's playing. */
function updateLikeCurrent() {
  const b = $('#bLike');
  const on = isLiked(cur());
  if (b.dataset.on === String(on)) { return; }
  b.dataset.on = on;
  b.classList.toggle('on', on);
  b.setAttribute('aria-pressed', on);
  b.title = on ? 'Remove from Liked Songs (L)' : 'Save to Liked Songs (L)';
  b.setAttribute('aria-label', on ? 'Remove from Liked Songs' : 'Save to Liked Songs');
  b.innerHTML = svg('heart', on ? 'f' : '');
}

/* After a like changes: every heart on the page and the player bar's. The Liked Songs
   page is drawn again, so a song unliked there leaves the list. */
function refreshLikes() {
  if (S.view === 'liked') {
    renderView(true);
  } else {
    for (const b of $$('.like-btn[data-action="row-like"]')) {
      const x = rowCtx(b);
      if (x && b.classList.contains('on') !== isLiked(x.t)) {
        b.outerHTML = likeButton(x.t);
      }
    }
  }
  updateLikeCurrent();
}

/* =============================================================================
   JS-06  QUEUE
   Playing a whole list or one song, adding and removing songs, shuffle, and the quick
   "is this song queued?" lookups behind the + / − buttons.
   ============================================================================= */

function shuffleArr(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/* Shuffle on: the song you're listening to (and everything already played) stays where it
   is, and only the songs after it are shuffled. If nothing has started playing yet, the
   whole queue is shuffled. Turning shuffle off restores the order kept in S.unshuffled. */
function applyShuffle() {
  S.unshuffled = S.queue.slice();
  const started = S.index >= 0 && !!cur() && (S.playing || curTime() > 0.5);
  if (started) {
    S.queue = [...S.queue.slice(0, S.index + 1), ...shuffleArr(S.queue.slice(S.index + 1))];
  } else {
    shuffleArr(S.queue);
    S.index = S.queue.length ? 0 : -1;
  }
}

function toggleShuffle() {
  S.shuffle = !S.shuffle;
  if (S.shuffle) {
    applyShuffle();
  } else if (S.unshuffled) {
    const id = cur()?.id;
    S.queue = S.unshuffled;
    S.unshuffled = null;
    S.index = Math.max(0, S.queue.findIndex(t => t.id === id));
    if (!S.queue.length) {
      S.index = -1;
    }
  }
  queueChanged();
  updateTransport();
  if (S.view === 'queue' || S.view === 'now') {
    renderView(true);
  }
  toast(S.shuffle ? 'Shuffle on' : 'Shuffle off', 1400);
}

/* Play a whole list (a playlist, an album, an artist's top songs) from song i: the queue
   becomes that list. With shuffle on, song i plays first and the rest follow in random order. */
function playList(tracks, i = 0, { shuffle = S.shuffle } = {}) {
  if (!tracks.length) { return; }
  S.queue = tracks.map(clean);
  S.index = Math.min(i, S.queue.length - 1);
  S.unshuffled = null;
  S.shuffle = shuffle;
  if (shuffle) {
    S.unshuffled = S.queue.slice();
    const first = S.queue[S.index];
    S.queue = [first, ...shuffleArr(S.queue.filter((_, k) => k !== S.index))];
    S.index = 0;
  }
  queueChanged();
  playIndex(S.index);
  renderSide();
}

/* Play one song on its own (a search result, one of an artist's songs, a local file): it
   goes in right after the current song and plays, and nothing else is added. Songs already
   in the queue stay where they are; adding more is up to the + button. If the song was
   already waiting later in the queue, it moves up instead of appearing twice. */
function playOne(t) {
  if (cur() && queueSameTrack(cur(), t)) {
    playIndex(S.index);
    return;
  }
  let song = clean(t);
  const later = S.queue.findIndex((q, k) => k > S.index && queueSameTrack(q, t));
  if (later >= 0) {
    [song] = S.queue.splice(later, 1);
  }
  const at = S.index + 1;
  S.queue.splice(at, 0, song);
  if (S.unshuffled) {
    // By id: a song that moved up is the same song in both lists.
    const old = S.unshuffled.findIndex(x => x.id === song.id);
    if (old >= 0) {
      S.unshuffled.splice(old, 1);
    }
    const u = S.unshuffled.findIndex(x => x.id === cur()?.id);
    S.unshuffled.splice(u + 1, 0, song);
  }
  queueChanged();
  playIndex(at);
  renderSide();
}

function addToQueue(tracks) {
  const add = tracks.map(clean);
  S.queue.push(...add);
  if (S.unshuffled) {
    S.unshuffled.push(...add);
  }
  if (S.index < 0) {
    S.index = 0;
  }
  queueChanged();
  renderSide();
  updateTransport();
  if (S.view === 'queue') {
    renderView(true);
  }
  toast(add.length === 1 ? `Added “${add[0].title}” to queue` : `Added ${add.length} tracks to queue`);
}

/* Queue matching is looser than sameTrack: the same artist and title count as queued. */
function queueSameTrack(a, b) {
  if (!a || !b) { return false; }
  if (a.localId || b.localId) { return a.localId === b.localId; }
  return !!((a.ytId && b.ytId && a.ytId === b.ytId)
    || (a.mbid && b.mbid && a.mbid === b.mbid)
    || trackKey(a) === trackKey(b));
}

const queueIndexOf = t => S.queue.findIndex(q => queueSameTrack(q, t));

/* Every id queueSameTrack compares, for the songs in a list. Checking a song against it is
   instant, where comparing it with each song in turn takes seconds for thousands of songs
   (opening a 2,000-song playlist with a long queue, adding thousands to a playlist). */
function trackLookup(list) {
  const s = { local: new Set(), yt: new Set(), mb: new Set(), key: new Set() };
  for (const t of list) {
    lookupAdd(s, t);
  }
  return s;
}

function lookupAdd(s, t) {
  if (t.localId) {
    s.local.add(t.localId);
    return;
  }
  if (t.ytId) {
    s.yt.add(t.ytId);
  }
  if (t.mbid) {
    s.mb.add(t.mbid);
  }
  s.key.add(trackKey(t));
}

/* True when queueSameTrack would match t with one of the lookup's songs. */
function lookupHas(s, t) {
  if (t.localId) { return s.local.has(t.localId); }
  return !!((t.ytId && s.yt.has(t.ytId)) || (t.mbid && s.mb.has(t.mbid)) || s.key.has(trackKey(t)));
}

/* The queue's lookup is built once after each queue change. */
let queueSets = null;

function queueLookup() {
  if (queueSets?.ver !== queueVer || queueSets.q !== S.queue) {
    queueSets = { ver: queueVer, q: S.queue, ...trackLookup(S.queue) };
  }
  return queueSets;
}

function isQueued(t) {
  return !!t && lookupHas(queueLookup(), t);
}

function refreshQueueButtons() {
  for (const b of $$('.queue-toggle')) {
    const x = rowCtx(b);
    if (!x) { continue; }
    const queued = x.L.ctx === 'queue' || isQueued(x.t);
    const label = `${queued ? 'Remove' : 'Add'} ${x.t.title} ${queued ? 'from' : 'to'} queue`;
    // Only the buttons that changed: rewriting every one made + slow on long lists.
    if (b.classList.contains('on') === queued && b.getAttribute('aria-label') === label) { continue; }
    b.classList.toggle('on', queued);
    b.setAttribute('aria-pressed', queued ? 'true' : 'false');
    b.setAttribute('aria-label', label);
    b.title = queued ? 'Remove from queue' : 'Add to queue';
    b.innerHTML = svg(queued ? 'minus' : 'plus');
  }
}

function toggleTrackQueue(x) {
  if (!x?.t) { return; }
  const qi = x.L.ctx === 'queue' ? x.i + (x.L.start || 0) : queueIndexOf(x.t);
  if (qi >= 0) {
    const title = S.queue[qi]?.title || x.t.title;
    removeFromQueue(qi);
    toast(`Removed “${title}” from queue`, 1800);
  } else {
    addToQueue([x.t]);
  }
}

function playNext(tracks) {
  const add = tracks.map(clean);
  S.queue.splice(S.index + 1, 0, ...add);
  if (S.unshuffled) {
    const at = S.unshuffled.findIndex(t => t.id === cur()?.id);
    S.unshuffled.splice(at + 1, 0, ...add);
  }
  if (S.index < 0) {
    S.index = 0;
  }
  queueChanged();
  renderSide();
  updateTransport();
  if (S.view === 'queue') {
    renderView(true);
  }
  toast(add.length === 1 ? `“${add[0].title}” plays next` : `${add.length} tracks play next`);
}

function removeFromQueue(i) {
  const [gone] = S.queue.splice(i, 1);
  if (!gone) { return; }
  if (S.unshuffled) {
    S.unshuffled = S.unshuffled.filter(t => t.id !== gone.id);
  }
  if (i < S.index) {
    S.index--;
  } else if (i === S.index) {
    // The song after it takes its place. Removing the last song ends the queue the way the
    // last song ending does: playback stops, unless Repeat all goes back to the first song.
    if (i < S.queue.length || (S.queue.length && S.repeat === 'all')) {
      S.index = i < S.queue.length ? i : 0;
      if (S.playing) {
        playIndex(S.index);
      } else {
        S.loadedFor = null;
        pendingLoad = null; // its video, if it was waiting for YouTube's player
      }
    } else {
      S.index = S.queue.length - 1; // the last song left, or -1 when the queue is empty
      stopPlayback();
    }
  }
  queueChanged();
  renderSide();
  updateTransport();
  if (S.view === 'queue' || S.view === 'now') {
    renderView(true);
  }
}

function clearQueue() {
  S.queue = [];
  S.unshuffled = null;
  S.index = -1;
  stopPlayback();
  queueChanged();
  renderSide();
  updateTransport();
  renderView(true);
}

function moveItem(a, from, to) {
  const [x] = a.splice(from, 1);
  a.splice(to, 0, x);
}

/* =============================================================================
   JS-07  MUSICBRAINZ
   One request a second at most (MusicBrainz's rule), the latest 300 answers kept in memory.
   Used for release types, artist photos and the fallback artist and album pages.
   ============================================================================= */

let mbNext = 0;
const mbMem = new Map();
const mbPending = new Map();

async function mb(path, tries = 3) {
  if (mbMem.has(path)) { return mbMem.get(path); }
  if (mbPending.has(path)) { return mbPending.get(path); }
  const job = (async () => {
    let left = tries;
    for (;;) {
      const now = Date.now();
      const at = Math.max(now, mbNext);
      mbNext = at + 1100;
      if (at > now) {
        await sleep(at - now);
      }
      const url = 'https://musicbrainz.org/ws/2/' + path + (path.includes('?') ? '&' : '?') + 'fmt=json';
      const r = await fetch(url, { headers: { Accept: 'application/json' } });
      if ((r.status === 503 || r.status === 429) && left-- > 0) {
        await sleep(1600);
        continue;
      }
      if (!r.ok) {
        throw new Error(`MusicBrainz returned ${r.status}`);
      }
      const j = await r.json();
      mbMem.set(path, j);
      if (mbMem.size > 300) {
        mbMem.delete(mbMem.keys().next().value); // the oldest answer goes first
      }
      return j;
    }
  })();
  mbPending.set(path, job);
  try {
    return await job;
  } finally {
    mbPending.delete(path);
  }
}

const luc = s => s.toLowerCase().replace(/([+\-!(){}\[\]^"~*?:\\\/]|&&|\|\|)/g, '\\$1');

/* =============================================================================
   JS-08  DEEZER CATALOG
   The main music catalog: search, ranking results, discographies and release types, and
   loading a page early when you point at its link.
   ============================================================================= */

/* Deezer's public API needs no key, ranks results by popularity and serves
   artwork and artist photos from a fast CDN. It sends no CORS headers, so
   requests go through JSONP (a <script> tag that calls back into the page).
   Responses are cached in memory, and identical requests in flight are shared. */
let dzSeq = 0;
const dzMem = new Map();
const dzPending = new Map();

function dzOnce(path) {
  return new Promise((res, rej) => {
    const cb = '__dz' + (++dzSeq);
    const s = document.createElement('script');
    let settled = false;
    const finish = (ok, v) => {
      if (settled) { return; }
      settled = true;
      clearTimeout(to);
      s.remove();
      // Late reply after a timeout: swallow it
      if (window[cb]) {
        window[cb] = () => {
          delete window[cb];
        };
      }
      ok ? res(v) : rej(v);
    };
    const to = setTimeout(() => finish(false, Object.assign(new Error('Deezer took too long to answer'), { code: 'timeout' })), 12000);
    window[cb] = j => {
      delete window[cb];
      if (j && j.error) {
        finish(false, Object.assign(new Error(j.error.message || 'Deezer error'), { code: j.error.code }));
      } else {
        finish(true, j);
      }
    };
    s.onerror = () => finish(false, Object.assign(new Error('Couldn’t reach the music catalog. Check your connection.'), { code: 'net' }));
    s.async = true;
    s.src = `https://api.deezer.com/${path}${path.includes('?') ? '&' : '?'}output=jsonp&callback=${cb}`;
    document.head.append(s);
  });
}

/* Answers are kept in memory: charts, radios and playlists for 15 minutes (home refreshes
   them every half hour or hour), the rest of the catalog for two hours. */
const dzAge = path => /^(chart|editorial|playlist\/|artist\/\d+\/radio)/.test(path) ? 15 * 60e3 : 120 * 60e3;

async function dz(path, tries = 2) {
  const hit = dzMem.get(path);
  if (hit && Date.now() - hit.t < dzAge(path)) { return hit.j; }
  if (dzPending.has(path)) { return dzPending.get(path); }
  const job = (async () => {
    for (let n = 0;; n++) {
      try {
        const j = await dzOnce(path);
        dzMem.delete(path); // re-added at the end, so the oldest are dropped first
        dzMem.set(path, { j, t: Date.now() });
        if (dzMem.size > 500) {
          dzMem.delete(dzMem.keys().next().value);
        }
        return j;
      } catch (e) {
        // 800 = Deezer has no data for this id
        if (n >= tries || e.code === 800) {
          throw e;
        }
        await sleep(e.code === 4 ? 1600 : 500); // 4 = rate limit (50 requests / 5 s)
      }
    }
  })();
  dzPending.set(path, job);
  try {
    return await job;
  } finally {
    dzPending.delete(path);
  }
}

/* A Deezer address as a path for dz(). Paging links ("next") can carry the output=jsonp and
   callback= of the request they came from; those are dropped, since dz adds fresh ones. */
function dzPath(url) {
  const [path, query] = String(url || '').replace(/^https?:\/\/api\.deezer\.com\//, '').split('?');
  const keep = (query || '').split('&').filter(kv => kv && !/^(output|callback)=/.test(kv));
  return keep.length ? path + '?' + keep.join('&') : path;
}
const enc = encodeURIComponent;

/* Deezer returns ".../images/artist//56x56..." when it has no picture. */
const dzImg = u => u && !/\/images\/(artist|cover)\/\//.test(u) ? u : '';

/* Resize a CDN image (dzcdn and Cover Art Archive both encode the size in the URL). */
function bigArt(u, n = 500) {
  if (!u) { return ''; }
  if (/dzcdn\.net/.test(u)) { return u.replace(/\/\d+x\d+-/, `/${n}x${n}-`); }
  if (/coverartarchive\.org/.test(u)) { return u.replace(/front-\d+$/, `front-${n >= 500 ? 500 : 250}`); }
  return u;
}

const fmtNum = n => {
  n = +n || 0;
  return n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n);
};

const isMbid = s => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s || ''));
/* The first credited artist ("Calvin Harris, Dua Lipa" → "Calvin Harris"). Some names have
   a comma of their own and stay whole: "Earth, Wind & Fire", "Tyler, The Creator". */
const COMMA_NAMES = /^(?:earth, wind (?:&|and) fire|tyler, the creator|crosby, stills(?:,? (?:&|and)? ?nash)?(?:,? (?:&|and) young)?|emerson, lake (?:&|and) palmer|blood, sweat (?:&|and) tears|peter, paul (?:&|and) mary)\b/i;

function primaryArtist(a) {
  const s = String(a || '');
  const keep = s.match(COMMA_NAMES);
  if (keep) { return keep[0]; }
  return s.split(/\s*(?:,(?!\s*the\s)|;|\s(?:feat\.?|ft\.?|featuring)\s)\s*/i)[0].trim() || s;
}

/* Song title without "(feat. …)", "- 2011 Remaster", "(Radio Edit)" and similar tails. */
function cleanTitle(s) {
  const o = String(s || '');
  const c = o.replace(/\s*[\(\[](?:feat\.?|ft\.?|featuring|with)\s[^\)\]]*[\)\]]/ig, '')
    .replace(/\s*[\(\[][^\)\]]*\b(?:remaster(?:ed)?|version|edit|mono|stereo|explicit|clean|bonus|deluxe|single)\b[^\)\]]*[\)\]]/ig, '')
    .replace(/\s+[-–—]\s+[^-–—]*\b(?:remaster(?:ed)?|version|edit|mono|stereo|mix)\b[^-–—]*$/i, '')
    .trim();
  return c || o;
}

function dzTrack(t, alb) {
  const a = t.album || alb || {};
  return mkTrack({
    title: t.title,
    artist: t.artist?.name || '',
    artistId: t.artist?.id ? String(t.artist.id) : '',
    album: a.title || '',
    rgid: a.id ? String(a.id) : '',
    art: dzImg(a.cover_medium) || dzImg(alb?.cover_medium) || '',
    dur: (t.duration || 0) * 1000,
    source: 'dz',
    pos: t.track_position ? String(t.track_position) : '',
    disc: t.disk_number || 0
  });
}

/* ---------- Release classification ---------- */
/* Whole-word matchers for release titles (all titles are normalized to lowercase
   words first). Each entry may use regex syntax, e.g. "essentials?". */
const wordsRx = (words, extra = '') => new RegExp(`\\b(${words.join('|')})\\b${extra}`);

const RX_LIVE = wordsRx(['live', 'unplugged', 'in concert', 'concert', 'bbc sessions?', 'mtv']);
const RX_COMP = wordsRx([
  'greatest hits', 'best of', 'the best', 'hits', 'collection', 'anthology', 'essentials?', 'singles',
  'b sides', 'rarities', 'retrospective', 'box set', 'the very best', 'playlist', 'mixtape'
]);
const RX_REMIX = wordsRx(['remix(es|ed)?', 'rmx', 'mixes', 'instrumentals?', 'karaoke', 'a cappella', 'acapella', 'demos?']);
/* Words that mark another edition of the same album; a year (1999, 2011…) counts too. */
const RX_EDITION = wordsRx([
  'deluxe', 'edition', 'remaster(ed)?', 'anniversary', 'expanded', 'collectors?', 'special', 'bonus', 'super',
  'legacy', 'reissue', 'version', 'mono', 'stereo', 'disc', 'disk', 'cd', 'vol', 'explicit', 'clean',
  'complete', 'tour', 'limited', 'standard', 'redux', 'platinum', 'oknotok'
], '|\\b(19|20)\\d\\d\\b');
const RX_TRIBUTE = wordsRx([
  'tribute', 'karaoke', 'cover band', 'soundalike', 'made famous', 'in the style of',
  'originally performed', 'lullaby renditions', 'piano tribute', 'string quartet'
]);

/* "OK Computer (Collector's Edition)" and "OK Computer - 2009 Remaster" both become "ok computer". */
function baseTitle(t) {
  let s = String(t || '');
  s = s.replace(/\s*[\(\[]([^\)\]]*)[\)\]]/g, (m, inner) => RX_EDITION.test(norm(inner)) ? '' : m);
  s = s.replace(/\s+[-–—:]\s+([^-–—:]*)$/, (m, tail) => RX_EDITION.test(norm(tail)) ? '' : m);
  return norm(s) || norm(t);
}

function relKind(a) {
  const n = norm(a.title);
  const rt = a.record_type;
  if (rt === 'compile' || RX_COMP.test(n)) { return 'comp'; }
  if (RX_LIVE.test(n)) { return 'live'; }
  if (RX_REMIX.test(n)) { return 'remix'; }
  if (rt === 'ep') { return 'ep'; }
  if (rt === 'single') { return 'single'; }
  return 'studio';
}

const yearOf = a => (a._date || a.release_date || '').slice(0, 4);

/* Collapse deluxe editions, remasters and anniversary reissues into one entry:
   the plain edition (or the most popular one) wearing the earliest release date. */

const RX_SEQUEL = /^(?:[ivx]{1,5}|\d{1,2}|part|pt|vol|volume|chapter|act|book|episode|side)$/i;

function groupReleases(list) {
  const groups = new Map();
  for (const a of list) {
    const b = baseTitle(a.title);
    if (!groups.has(b)) {
      groups.set(b, []);
    }
    groups.get(b).push(a);
  }
  const minY = arr => +(arr.map(a => a.release_date || '').filter(Boolean).sort()[0] || '').slice(0, 4) || 0;
  const bases = [...groups.keys()].sort((x, y) => x.length - y.length);
  for (const b of bases) {
    if (!groups.has(b)) { continue; }
    for (const o of bases) {
      if (o === b || !groups.has(o) || !o.startsWith(b + ' ')) { continue; }
      const extra = o.slice(b.length + 1).split(' ');
      const yb = minY(groups.get(b));
      const yo = minY(groups.get(o));
      // A reissue years later often has odd words ("OK Computer OKNOTOK 1997 2017"), but a
      // title that carries on with a number or "Part…" is a sequel: "Tha Carter IV",
      // "Bat Out of Hell II", "Van Halen III" are albums of their own.
      const sequel = RX_SEQUEL.test(extra[0]);
      if (extra.every(w => RX_EDITION.test(w)) || (!sequel && yb && yo && yo - yb >= 5)) {
        groups.get(b).push(...groups.get(o));
        groups.delete(o);
      }
    }
  }
  return [...groups.entries()].map(([b, arr]) => {
    const date = arr.map(a => a.release_date || '').filter(Boolean).sort()[0] || '';
    const plain = arr.filter(a => norm(a.title) === b);
    const rep = (plain.length ? plain : arr).slice().sort((x, y) => (y.fans || 0) - (x.fans || 0))[0];
    return Object.assign({}, rep, { _date: date, _fans: arr.reduce((m, a) => Math.max(m, a.fans || 0), 0) });
  });
}

/* Deezer tags live albums and B-side collections as plain "album". MusicBrainz
   knows better, so it is asked once per artist in the background (it is slow and
   rate-limited) and the answer is cached for two weeks. */
const mbKindCache = store.get('mbKinds2', {});

/* Storage ran out (see freeStorage in JS-01): the release types go from memory as well. */
function forgetMbKinds() {
  for (const k of Object.keys(mbKindCache)) {
    delete mbKindCache[k];
  }
}

async function mbKindsFor(artist) {
  const key = String(artist.id);
  const c = mbKindCache[key];
  if (c && Date.now() - (c.t || 0) < 14 * 864e5) { return c.m; }
  try {
    const s = await mb(`artist?query=${enc(`artist:"${luc(artist.name)}"`)}&limit=5`);
    const hit = (s.artists || []).filter(a => norm(a.name) === norm(artist.name)).sort((a, b) => (b.score || 0) - (a.score || 0))[0];
    const m = {};
    if (hit) {
      for (let off = 0, total = 1; off < total && off < 300; off += 100) {
        const d = await mb(`release-group?artist=${hit.id}&type=album|ep&limit=100&offset=${off}`);
        total = d['release-group-count'] || 0;
        for (const g of d['release-groups'] || []) {
          const sec = (g['secondary-types'] || []).map(x => x.toLowerCase());
          let k = 'studio';
          if (sec.includes('live')) {
            k = 'live';
          } else if (sec.includes('remix')) {
            k = 'remix';
          } else if (sec.length) {
            k = 'comp';   // compilation, soundtrack, mixtape, DJ mix…
          } else if (g['primary-type'] === 'EP') {
            k = 'ep';
          }
          // One entry per title: [kind, earliest release date]. Studio wins over other kinds.
          const b = baseTitle(g.title);
          const date = g['first-release-date'] || '';
          const o = m[b];
          if (!o || (k === 'studio' && o[0] !== 'studio')) {
            m[b] = [k, o && o[1] && (!date || o[1] < date) ? o[1] : date];
          } else if (date && (!o[1] || date < o[1])) {
            o[1] = date;
          }
        }
      }
    }
    mbKindCache[key] = { t: Date.now(), m };
    const ids = Object.keys(mbKindCache);
    if (ids.length > 200) {
      ids.sort((a, b) => mbKindCache[a].t - mbKindCache[b].t)
        .slice(0, ids.length - 200)
        .forEach(k => delete mbKindCache[k]);
    }
    store.set('mbKinds2', mbKindCache);
    return m;
  } catch (e) {
    console.debug('MusicBrainz release types unavailable', e);
    return null;
  }
}

/* Exact title first; otherwise a MusicBrainz title that extends it with a
   non-studio tail ("I Might Be Wrong" → "I Might Be Wrong: Live Recordings"). */

function mbLookup(map, title) {
  const b = baseTitle(title);
  if (map[b]) { return map[b]; }
  for (const k in map) {
    if (k.startsWith(b + ' ') && map[k][0] !== 'studio') { return map[k]; }
  }
  return null;
}

function classify(albums, mbMap) {
  return albums.map(a => {
    let k = relKind(a);
    let date = a.release_date;
    const m = mbMap && a.record_type === 'album' ? mbLookup(mbMap, a.title) : null;
    // Remasters carry the reissue date
    if (m) {
      k = m[0];
      if (m[1] && m[1].length >= 4 && (!date || m[1] < date)) {
        date = m[1];
      }
    }
    return Object.assign({}, a, { _kind: k, release_date: date });
  });
}

/* ---------- Ranking ---------- */
const qTokens = q => norm(q).split(' ').filter(Boolean);

/* How well a name matches what was typed: 1000 for the same text, less when it only starts
   with or holds it, otherwise by the share of the typed words it has. YouTube's results are
   scored with it too (JS-09). */
function textMatchScore(text, q) {
  const a = norm(text);
  const b = norm(q);
  if (!a || !b) { return 0; }
  if (a === b) { return 1000; }
  if (a.startsWith(b)) { return 700; }
  if (a.includes(b)) { return 520; }
  const qs = qTokens(b);
  const as = new Set(qTokens(a));
  if (!qs.length) { return 0; }
  const hit = qs.filter(x => as.has(x)).length;
  return Math.round((hit / qs.length) * 360);
}

const kindWord = {
  studio: 'Album',
  ep: 'EP',
  single: 'Single',
  live: 'Live',
  comp: 'Compilation',
  remix: 'Remixes'
};

function rankArtists(list, q) {
  const nq = norm(q);
  return list.map((a, i) => {
    const n = norm(a.name);
    let s = textMatchScore(a.name, q) * .8 + Math.log10((a.nb_fan || 0) + 1) * 250 + Math.max(0, 120 - i * 12);
    if (!dzImg(a.picture_medium)) {
      s -= 60;
    }
    if (RX_TRIBUTE.test(n) && !RX_TRIBUTE.test(nq)) {
      s -= 700;
    }
    return { x: a, s, i };
  }).sort((a, b) => b.s - a.s || a.i - b.i).map(v => v.x);
}

/* Words that mean "not the original recording" unless the search itself asks for them. */
const BAD = [
  'live', 'cover', 'karaoke', 'reaction', 'instrumental', '8d', 'slowed', 'sped up',
  'nightcore', 'remix', 'tutorial', 'lesson', 'fan made', 'piano version', 'acoustic'
].map(w => new RegExp(`\\b${w}\\b`));

function badPenalty(text, nq, p) {
  let s = 0;
  const t = norm(text);
  for (const rx of BAD) {
    if (rx.test(t) && !rx.test(nq)) {
      s -= p;
    }
  }
  return s;
}

function rankTracks(list, q) {
  const nq = norm(q);
  const seen = new Set();
  const out = [];
  const scored = list.filter(t => t && t.title && t.readable !== false).map((t, i) => {
    const title = t.title_short || t.title;
    const artist = t.artist?.name || '';
    const tm = Math.max(textMatchScore(title, q), textMatchScore(`${artist} ${title}`, q), textMatchScore(`${title} ${artist}`, q));
    const am = textMatchScore(artist, q);
    let s = Math.max(tm, am * .9) * 1.6 + Math.log10((t.rank || 0) + 1) * 140 + Math.max(0, 60 - i * 2);
    s += badPenalty(`${t.title} ${t.album?.title || ''} ${artist}`, nq, 380);
    if (RX_TRIBUTE.test(norm(artist + ' ' + (t.album?.title || ''))) && !RX_TRIBUTE.test(nq)) {
      s -= 600;
    }
    return { t, s, i };
  }).sort((a, b) => b.s - a.s || a.i - b.i);
  for (const { t } of scored) {
    const k = norm(t.artist?.name) + '|' + baseTitle(t.title_short || t.title);
    if (seen.has(k)) { continue; }
    seen.add(k);
    out.push(t);
  }
  return out;
}

function rankAlbums(list, q) {
  const nq = norm(q);
  const seen = new Set();
  const out = [];
  const bonus = {
    studio: 220,
    ep: 40,
    single: -40,
    live: -160,
    comp: -180,
    remix: -200
  };
  const scored = list.map((a, i) => {
    const artist = a.artist?.name || '';
    const tm = Math.max(textMatchScore(a.title, q), textMatchScore(`${artist} ${a.title}`, q), textMatchScore(`${a.title} ${artist}`, q));
    let s = Math.max(tm, textMatchScore(artist, q) * .85) * 1.6 + Math.max(0, 300 - i * 10) + (bonus[relKind(a)] || 0);
    if (RX_TRIBUTE.test(norm(artist + ' ' + a.title)) && !RX_TRIBUTE.test(nq)) {
      s -= 600;
    }
    return { a, s, i };
  }).sort((x, y) => y.s - x.s || x.i - y.i);
  for (const { a } of scored) {
    const k = norm(a.artist?.name) + '|' + baseTitle(a.title);
    if (seen.has(k)) { continue; }
    seen.add(k);
    out.push(a);
  }
  return out;
}

function exactQ(title, artist, nq) {
  const t = norm(title);
  const a = norm(artist);
  return t === nq || `${a} ${t}` === nq || `${t} ${a}` === nq;
}

/* Is this search about one artist? Their exact name, or the start of it while
   typing ("radioh" → Radiohead), weighed by how popular they are. A famous song or
   album with exactly that title beats an obscure act that shares the name
   ("creep" is Radiohead's song, not a band called Creep). Strengths are on a
   log scale: log10(fans) for artists, log10(rank) for songs. */
function pickStar(r) {
  const nq = norm(r.q);
  if (nq.length < 2) { return null; }
  let best = null;
  let bs = -1;
  for (const a of r.artists) {
    const n = norm(a.name);
    if (RX_TRIBUTE.test(n) && !RX_TRIBUTE.test(nq)) { continue; }
    const pop = Math.log10((a.nb_fan || 0) + 1);
    const s = n === nq ? pop + 2.5 : (nq.length >= 3 && n.startsWith(nq) && (a.nb_fan || 0) >= 1000) ? pop + 1 : -1;
    if (s > bs) {
      bs = s;
      best = a;
    }
  }
  if (!best || bs < 0) { return null; }
  let other = 0;
  r.tracks.slice(0, 10).forEach(t => {
    if (exactQ(t.title_short || t.title, t.artist?.name, nq)) {
      other = Math.max(other, Math.log10((t.rank || 0) + 1) + 2.5);
    }
  });
  r.albums.slice(0, 10).forEach((a, i) => {
    if (relKind(a) === 'studio' && exactQ(a.title, a.artist?.name, nq)) {
      other = Math.max(other, 8 - i * .3);
    }
  });
  return bs >= other ? best : null;
}

async function artistAlbums(id) {
  let d = await dz(`artist/${id}/albums?limit=100`);
  const all = [...(d.data || [])];
  for (let n = 0; d.next && n < 6; n++) {
    d = await dz(dzPath(d.next));
    all.push(...(d.data || []));
  }
  return all;
}

/* Studio albums in release order, then everything else by popularity. */
function discography(albums, order = 'asc') {
  const byRelease = order === 'desc'
    ? (x, y) => (y._date || '').localeCompare(x._date || '')
    : (x, y) => (x._date || '9999').localeCompare(y._date || '9999');
  const byPopularity = (x, y) => (y._fans || 0) - (x._fans || 0) || (y._date || '').localeCompare(x._date || '');
  const by = {
    studio: [],
    ep: [],
    single: [],
    live: [],
    comp: [],
    remix: []
  };
  for (const a of albums) {
    (by[a._kind] || by.comp).push(a);
  }
  const out = {};
  for (const k in by) {
    out[k] = groupReleases(by[k]).sort(k === 'studio' ? byRelease : byPopularity);
  }
  return out;
}

/* ---------- Catalog search ---------- */
const catalogCache = new Map();

async function searchCatalog(q, type) {
  const ck = type + '|' + norm(q);
  if (catalogCache.has(ck)) { return catalogCache.get(ck); }
  const lim = {
    all: [12, 40, 40],
    artist: [40, 0, 0],
    album: [8, 100, 0],
    song: [8, 0, 100]
  }[type] || [12, 40, 40];
  const safe = p => p ? p.catch(e => ({ error: e })) : Promise.resolve(null);
  const [ar, al, tr] = await Promise.all([
    safe(lim[0] && dz(`search/artist?q=${enc(q)}&limit=${lim[0]}`)),
    safe(lim[1] && dz(`search/album?q=${enc(q)}&limit=${lim[1]}`)),
    safe(lim[2] && dz(`search?q=${enc(q)}&limit=${lim[2]}`))
  ]);
  const firstErr = [ar, al, tr].find(x => x && x.error);
  if (firstErr && ![ar, al, tr].some(x => x && !x.error)) {
    throw firstErr.error;
  }
  const artists = rankArtists(ar?.data || [], q);
  const albums = rankAlbums(al?.data || [], q);
  const tracks = rankTracks(tr?.data || [], q);
  const res = {
    q,
    artists,
    albums,
    tracks,
    star: null,
    disco: null,
    starTop: null,
    albRaw: null,
    enriched: false
  };
  res.star = pickStar(res);
  if (res.star) {
    // Searching an artist's name means their songs, not other songs with that title.
    const sid = String(res.star.id);
    const mine = tracks.filter(t => String(t.artist?.id) === sid);
    res.artists = [res.star, ...artists.filter(a => a !== res.star)];
    res.tracks = mine.concat(tracks.filter(t => String(t.artist?.id) !== sid));
  }
  // Only complete answers are kept: if one of the three requests failed, the next search
  // for this asks again instead of showing that section empty for the rest of the session.
  if (!firstErr) {
    catalogCache.set(ck, res);
    if (catalogCache.size > 60) {
      catalogCache.delete(catalogCache.keys().next().value);
    }
  }
  return res;
}

/* A few artists are missing from Deezer's catalog (Adele, for one). When the
   search names an artist Deezer doesn't really have, MusicBrainz is asked in the
   background and the artist is offered from there (slower page, still playable). */

async function mbFallbackArtist(r) {
  const nq = norm(r.q);
  if (nq.length < 3 || r.star) { return null; }
  if (r.artists.some(a => norm(a.name) === nq && (a.nb_fan || 0) >= 5000)) { return null; }
  try {
    const d = await mb(`artist?query=${enc(`artist:"${luc(r.q.trim())}"`)}&limit=3`);
    const a = (d.artists || []).find(x => norm(x.name) === nq && (x.score || 0) >= 95);
    return a ? { id: a.id, name: a.name, sub: [a.disambiguation, a.country].filter(Boolean).join(', ') } : null;
  } catch {
    return null;
  }
}

/* Second phase, drawn after the first results are on screen: the matched artist's
   discography (studio albums in release order) and their most played songs. */

async function enrichStar(res) {
  if (!res.star || res.enriched) { return false; }
  const [alb, top] = await Promise.all([
    artistAlbums(res.star.id).catch(() => null),
    dz(`artist/${res.star.id}/top?limit=10`).catch(() => null)
  ]);
  if (!alb && !top) {
    return false; // both failed: tried again the next time these results are drawn
  }
  // A part that came through is kept. One that failed is asked for again the next time these
  // results are drawn (the other part is answered from memory then).
  res.albRaw = alb || res.albRaw;
  res.starTop = top?.data || res.starTop;
  res.enriched = !!(res.albRaw && res.starTop);
  if (alb) {
    res.disco = discography(classify(alb, mbKindCache[String(res.star.id)]?.m));
  }
  return true;
}

function pickTop(r) {
  const nq = norm(r.q);
  if (r.star) { return { kind: 'artist', x: r.star }; }
  const bt = r.tracks[0];
  const ba = r.albums[0];
  const exact = (title, artist) => exactQ(title, artist, nq);
  const trackExact = bt && exact(bt.title_short || bt.title, bt.artist?.name);
  const trackPop = bt ? Math.log10((bt.rank || 0) + 1) + 2.5 : 0;
  if (ba && relKind(ba) === 'studio' && exact(ba.title, ba.artist?.name) && (!trackExact || trackPop < 8)) {
    return { kind: 'album', x: ba };
  }
  if (bt) { return { kind: 'track', x: bt }; }
  if (ba) { return { kind: 'album', x: ba }; }
  if (r.artists[0]) { return { kind: 'artist', x: r.artists[0] }; }
  return null;
}

async function artistByName(name) {
  name = primaryArtist(name);
  if (!name) { return; }
  // The lookup can take a while (retries); if you've gone to another page meanwhile, it
  // doesn't pull you away from it.
  const here = routeHash();
  try {
    const d = await dz(`search/artist?q=${enc(name)}&limit=8`);
    if (routeHash() !== here) { return; }
    const list = d.data || [];
    const hit = rankArtists(list.filter(a => norm(a.name) === norm(name)), name)[0] || rankArtists(list, name)[0];
    if (hit) {
      nav('artist', String(hit.id));
    } else {
      toast(`Couldn’t find ${name} in the catalog`);
    }
  } catch (e) {
    toast(e.message);
  }
}

/* ---------- Hover prefetch ---------- */
/* Hovering a tile for a moment loads that page's data (and big artwork) in the
   background, so the click opens instantly. */
let pfT = null;
let pfEl = null;
const pfTimes = []; // when the recent prefetch requests went out

document.addEventListener('mouseover', e => {
  const el = e.target.closest('[data-pf]');
  if (el === pfEl) { return; }
  pfEl = el;
  clearTimeout(pfT);
  if (!el) { return; }
  pfT = setTimeout(() => {
    // Deezer allows 50 requests every 5 seconds. Sweeping the mouse across a grid shouldn't
    // use them up (the page you then open would wait on retries), so hovering stops
    // prefetching after 24 requests in 5 seconds.
    const now = Date.now();
    while (pfTimes.length && now - pfTimes[0] > 5000) {
      pfTimes.shift();
    }
    for (const p of el.dataset.pf.split(' ')) {
      if (p && pfTimes.length < 24) {
        pfTimes.push(now);
        dz(p).catch(() => { });
      }
    }
    if (el.dataset.pfimg) {
      const im = new Image();
      im.decoding = 'async';
      im.src = el.dataset.pfimg;
    }
  }, 140);
});

// Escaped: these go inside an HTML attribute.
const pfArtist = id => esc(`artist/${id} artist/${id}/top?limit=10 artist/${id}/albums?limit=100`);

const pfAlbum = id => esc(`album/${id} album/${id}/tracks?limit=500`);

/* =============================================================================
   JS-09  YOUTUBE: SEARCH AND VIDEO MATCHING
   Finding the music video for a song with the YouTube Data API (your key, Settings → YouTube),
   ranking the candidates, and the saved matches (S.yt) so a song is searched only once.
   ============================================================================= */

/* ---------- YouTube Data API ---------- */
/* The listener's country, for YouTube's charts and region blocks ("en-US" → "US"). */
const ytRegion = () => (String(navigator.language || '').split('-')[1] || 'US').toUpperCase();

/* A readable error for a failed YouTube API call: quota used up, a key that doesn't allow
   this address, or a bad key. */
function ytError(r, j, what = 'YouTube search') {
  const reason = j.error?.errors?.[0]?.reason || '';
  const raw = j.error?.message || '';
  let msg = raw || `${what} failed (${r.status})`;
  if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') {
    msg = 'YouTube API quota is used up for today. It resets at midnight Pacific.';
  } else if (/referr?er/i.test(raw) || JSON.stringify(j.error?.details || '').includes('REFERRER')) {
    msg = `Your YouTube key doesn’t allow this address. In Google Cloud → Credentials, add ${location.origin}/* to the key’s website restrictions.`;
  } else if (reason === 'keyInvalid' || /api key/i.test(raw)) {
    msg = 'YouTube rejected the API key. Check it in Settings.';
  }
  const e = new Error(msg);
  e.code = reason || 'error';
  return e;
}

/* An ISO 8601 length ("PT4M24S") in seconds. */
function ytSeconds(d) {
  const m = String(d || '').match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/) || [];
  return ((+m[1] || 0) * 24 + (+m[2] || 0)) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
}

/* Whether a video (a videos.list item with status and contentDetails) can play embedded
   here: not with embedding switched off, age-restricted (never plays embedded) or blocked
   in this country. */
function ytPlayable(it, region = ytRegion()) {
  if (!it) { return false; }
  if (it.status?.embeddable === false) { return false; }
  if (it.contentDetails?.contentRating?.ytRating === 'ytAgeRestricted') { return false; }
  const rr = it.contentDetails?.regionRestriction;
  if (rr?.blocked?.includes(region) || (rr?.allowed && !rr.allowed.includes(region))) { return false; }
  return true;
}

/* One YouTube Data API request with this key: the response and its JSON ({} if none). */
async function ytFetch(what, params, key) {
  const r = await fetch(`https://www.googleapis.com/youtube/v3/${what}?` + new URLSearchParams({ ...params, key }));
  return { r, j: await r.json().catch(() => ({})) };
}

/* A YouTube Data API read with the saved key: 1 unit of the key's 10,000 a day (a search
   is 100). `label` and `noKey` word its errors. */
async function ytGet(what, params, { label = 'YouTube', noKey = 'Add your YouTube API key in Settings' } = {}) {
  const key = (S.settings.ytKey || '').trim();
  if (!key) {
    const e = new Error(noKey);
    e.code = 'nokey';
    throw e;
  }
  const { r, j } = await ytFetch(what, params, key);
  if (!r.ok) {
    throw ytError(r, j, label);
  }
  return j;
}

/* A YouTube search (100 units), plus one 1-unit lookup of the results' view counts, lengths
   and playability. */
async function ytSearch(q, max) {
  // videoSyndicated=true drops videos the uploader only allows on youtube.com itself.
  const j = await ytGet('search', {
    part: 'snippet',
    type: 'video',
    videoEmbeddable: 'true',
    videoSyndicated: 'true',
    maxResults: String(max),
    q
  }, { label: 'YouTube search', noKey: 'Add your YouTube API key in Settings to play tracks' });
  const out = (j.items || []).filter(it => it.id?.videoId).map((it, i) => ({
    id: it.id.videoId,
    title: decodeHtml(it.snippet.title),
    channel: decodeHtml(it.snippet.channelTitle),
    thumb: it.snippet.thumbnails?.medium?.url || it.snippet.thumbnails?.default?.url || '',
    _ytOrder: i,
    viewCount: 0
  }));
  // YouTube search is already relevance-ranked. One extra 1-unit lookup adds view
  // counts (popular versions win ties), lengths (rules out loops and teasers) and
  // playability: embedding switched off, age-restricted (never plays embedded) or
  // blocked in this country. Those are dropped before anything tries to play them.
  if (out.length) {
    try {
      const vj = await ytGet('videos', { part: 'statistics,contentDetails,status', id: out.map(x => x.id).join(',') });
      const info = new Map((vj.items || []).map(x => [x.id, x]));
      out.forEach(x => {
        const it = info.get(x.id);
        x.viewCount = Number(it?.statistics?.viewCount || 0);
        x.durSec = ytSeconds(it?.contentDetails?.duration);
      });
      const region = ytRegion();
      return out.filter(x => ytPlayable(info.get(x.id), region));
    } catch { }
  }
  return out;
}

function youtubeSearchScore(c, q) {
  const nq = norm(q);
  const title = norm(c.title);
  const ch = norm(c.channel);
  const all = title + ' ' + ch;
  let s = textMatchScore(c.title, q) * 1.5 + textMatchScore(c.channel, q) * .65;
  // Preserve YouTube's relevance signal, then add official-source and popularity signals.
  s += Math.max(0, 120 - (c._ytOrder || 0) * 5);
  s += Math.log10(Math.max(1, Number(c.viewCount || 0))) * 34;
  if (/ - topic$/i.test(c.channel)) {
    s += 260;
  }
  if (/vevo/i.test(c.channel)) {
    s += 190;
  }
  if (/official/i.test(c.title) || /official/i.test(c.channel)) {
    s += 100;
  }
  return s + badPenalty(all, nq, 170); // `all` is normalized already, so norm() leaves it as is
}

function smartRankYoutube(list, q) {
  return list.map((c, i) => ({ c, s: youtubeSearchScore(c, q), i })).sort((a, b) => b.s - a.s || a.i - b.i).map(x => x.c);
}

/* ---------- Saved video matches ---------- */
/* One entry per song: {c: ranked candidates, t: last used, v: matcher version,
   pin: a video the listener picked (or the one that finally played)}.
   Capped and trimmed oldest-first so it can't crowd out the library (Chrome gives Muse about
   5.2 million characters in all): six candidates per song (plenty of fallbacks if a video
   won't play), no stored thumbnail addresses, and at most 1.4 million characters. */
const YTV = 2;
const YT_MAX = 1500;
const YT_KEEP = 6;
const YT_BUDGET = 1400000;

function trimYt(max) {
  const ks = Object.keys(S.yt);
  if (ks.length <= max) { return; }
  ks.sort((a, b) => (S.yt[a].t || 0) - (S.yt[b].t || 0)).slice(0, ks.length - max).forEach(k => delete S.yt[k]);
}

/* Leaves out "_" working fields and thumbnails at YouTube's usual address. */
function ytReplacer(k, v) {
  if (k.startsWith('_') || (k === 'thumb' && this && v === ytThumb(this.id))) { return undefined; }
  return v;
}

function saveYt() {
  trimYt(YT_MAX);
  for (let n = 0; n < 6; n++) {
    const json = JSON.stringify(S.yt, ytReplacer);
    if (json.length > YT_BUDGET) {
      trimYt(Math.floor(Object.keys(S.yt).length * .8));
      continue;
    }
    try {
      localStorage.setItem('mp.ytcache', json);
      return;
    } catch {
      trimYt(Math.floor(Object.keys(S.yt).length * .6));
    }
  }
}

let ytSaveT = 0;

function saveYtSoon() {
  clearTimeout(ytSaveT);
  ytSaveT = setTimeout(() => {
    ytSaveT = 0;
    saveYt();
  }, 400);
}

/* Closing Muse right after a change still keeps it. (Only what changed is written: writing
   everything here would put this window's copy back over a library that was just restored
   into storage, or saved by another Muse window.) */
addEventListener('pagehide', () => {
  if (saveT) {
    saveNow();
  }
  if (ytSaveT) {
    clearTimeout(ytSaveT);
    saveYt();
  }
});

function ytPut(k, c, extra = {}) {
  S.yt[k] = Object.assign({}, S.yt[k] || {}, { c: c.slice(0, YT_KEEP), t: Date.now(), v: YTV }, extra);
  saveYtSoon();
  return S.yt[k];
}

/* Which saved match a song uses: its artist and title, plus the album for titles that many
   albums share ("Intro", "Interlude"...), so each album's intro keeps a video of its own. */
const GENERIC_TITLES = /^(intro|outro|interlude|skit|prelude|reprise|untitled|hidden track|bonus track)$/;

function ytKey(t) {
  const k = trackKey(t);
  return t.album && GENERIC_TITLES.test(norm(t.title)) ? k + '|' + norm(t.album) : k;
}

const ytCands = t => S.yt[ytKey(t)]?.c || null;

/* Videos that refused to play in the embedded player (uploader blocked embedding,
   removed, private). Remembered per song so they are never tried again. */
const ytBad = k => new Set(S.yt[k]?.bad || []);

function markBadVideo(t, id) {
  if (!t || t.ytId || !id) { return; }
  const k = ytKey(t);
  const e = S.yt[k];
  if (!e) { return; }
  e.bad = [...new Set([...(e.bad || []), id])].slice(-30);
  e.c = (e.c || []).filter(c => c.id !== id);
  if (e.pin === id) {
    delete e.pin;
  }
  saveYtSoon();
}

/* ---------- Music video matching ---------- */
/* The theater is for watching real music videos, so matching searches for the
   official video first and ranks: official video / VEVO > a video on the artist's
   own channel > lyric video > visualizer > live > audio-only uploads. The song
   title has to be there, the artist has to match, and the length has to be
   plausible, which filters out covers, reactions, full albums and 10-hour loops. */

/* Video-title words and how many points each costs a match. */
const VID_BAD = [
  ['cover', 45], ['karaoke', 70], ['reaction', 70], ['reacts', 70], ['tutorial', 70], ['lesson', 70],
  ['slowed', 60], ['sped up', 60], ['nightcore', 60], ['8d', 60], ['bass boosted', 60],
  ['instrumental', 40], ['fan made', 40], ['piano version', 45], ['acoustic', 25], ['remix', 30], ['live', 30],
  ['teaser', 50], ['trailer', 50], ['behind the scenes', 55], ['making of', 55], ['interview', 55],
  ['full album', 70], ['hour', 55], ['hours', 55], ['loop', 45], ['shorts', 40],
  ['guitar', 30], ['drum', 30], ['tiktok', 40], ['edit audio', 50]
].map(([w, p]) => [w, p, new RegExp(`\\b${w}\\b`)]);

function vidKind(c) {
  const t = norm(c.title);
  const ch = String(c.channel || '');
  if (/\bofficial (music )?video\b|\bmusic video\b|\bofficial mv\b|\bm v\b/.test(t)) { return 'mv'; }
  if (/ - topic$/i.test(ch) || /\b(official )?audio\b/.test(t)) { return 'audio'; }
  if (/vevo$/i.test(ch.replace(/\s/g, ''))) { return 'mv'; }
  if (/\blyrics? video\b|\bofficial lyrics?\b/.test(t)) { return 'lyric'; }
  if (/\bvisuali[sz]er\b/.test(t)) { return 'visual'; }
  if (/\blyrics?\b/.test(t)) { return 'lyric'; }
  if (/\blive\b/.test(t)) { return 'live'; }
  return 'video';
}

const vidKindLabel = {
  mv: 'Music video',
  video: 'Video',
  lyric: 'Lyric video',
  visual: 'Visualizer',
  live: 'Live',
  audio: 'Audio only'
};

/* A plain video on the artist's own channel is almost always the official one. */
const vidLabel = (c, t) => {
  const k = vidKind(c);
  return vidKindLabel[k === 'video' && t && onArtistChannel(c, t) ? 'mv' : k];
};

function titleHit(c, t) {
  const tt = norm(cleanTitle(t.title));
  const vt = norm(c.title);
  if (!tt) { return 1; }
  if (vt.includes(tt)) { return 1; }
  const w = qTokens(tt);
  return w.filter(x => vt.includes(x)).length / (w.length || 1);
}

function onArtistChannel(c, t) {
  const a = norm(primaryArtist(t.artist)).replace(/ /g, '');
  const ch = norm(c.channel).replace(/ /g, '').replace(/(vevo|official|topic|music|tv)$/, '');
  return !!a && ch.length >= 3 && (ch.includes(a) || a.includes(ch));
}

function hasRealVideo(c, t) {
  if (!c || !['mv', 'video', 'lyric', 'visual'].includes(vidKind(c)) || titleHit(c, t) < .75) { return false; }
  return onArtistChannel(c, t) || norm(c.title).includes(norm(primaryArtist(t.artist)));
}

function rankCands(list, t) {
  const tt = norm(cleanTitle(t.title));
  const a = norm(primaryArtist(t.artist));
  const tdur = (t.dur || 0) / 1000;
  return list.map((c, i) => {
    const vt = norm(c.title);
    const all = vt + ' ' + norm(c.channel);
    const hit = titleHit(c, t);
    const own = onArtistChannel(c, t);
    const k = vidKind(c);
    let s = hit >= 1 ? 40 : hit * 30 - (hit < .75 ? 45 : 0);
    s += own ? 18 : (a && vt.includes(a)) ? 10 : -60; // someone else's song with the same title
    s += {
      mv: 38,
      video: own ? 30 : 12,
      lyric: 16,
      visual: 12,
      live: 0,
      audio: -14
    }[k];
    for (const [w, p, rx] of VID_BAD) {
      if (rx.test(all) && !rx.test(tt)) {
        s -= (w === 'live' && (k === 'mv' || own)) ? 10 : p;
      }
    }
    if (c.viewCount) {
      s += Math.log10(c.viewCount + 1) * 3;
    }
    if (tdur && c.durSec) {
      if (c.durSec < tdur * .6) {
        s -= 40;
      } else if (c.durSec > tdur * 1.9 + 90) {
        s -= 45;
      } else {
        s += 4;
      }
    }
    s += Math.max(0, 8 - (c._ytOrder ?? i) * .5);
    return { c, s, i };
  }).sort((x, y) => y.s - x.s || x.i - y.i).map(x => x.c);
}

async function resolveTrack(t, { force = false } = {}) {
  const k = ytKey(t);
  const e = S.yt[k];
  const bad = ytBad(k);
  // A song YouTube had nothing playable for isn't searched again (200 units each time) for
  // a day; asking for a different video (force) still searches.
  if (!force && e && !e.c?.length && e.none && Date.now() - e.none < 24 * 3600e3) { return []; }
  if (!force && e?.c?.some(c => !bad.has(c.id))) {
    const ranked = rankCands(e.c.filter(c => !bad.has(c.id)), t);
    if (e.pin) {
      const p = ranked.findIndex(c => c.id === e.pin);
      if (p > 0) {
        ranked.unshift(...ranked.splice(p, 1));
      }
    }
    // Matches from before the video-first search that only found audio get one fresh look.
    if (e.v >= YTV || e.pin || hasRealVideo(ranked[0], t)) {
      e.c = ranked.slice(0, YT_KEEP);
      e.t = Date.now();
      saveYtSoon();
      return e.c;
    }
  }
  try {
    const artist = primaryArtist(t.artist);
    const title = cleanTitle(t.title);
    let pool = (await ytSearch(`${artist} ${title} official music video`.trim(), 20)).filter(c => !bad.has(c.id));
    let ranked = rankCands(pool, t);
    if (!hasRealVideo(ranked[0], t)) {
      // No proper video in the first page: widen the net (costs one more search).
      const more = await ytSearch(`${artist} ${title}`.trim(), 15).catch(() => []);
      const seen = new Set(pool.map(c => c.id));
      pool = pool.concat(more.filter(c => !seen.has(c.id) && !bad.has(c.id)));
      ranked = rankCands(pool, t);
    }
    if (!ranked.length && e?.c?.length) { return e.c; }
    return ytPut(k, ranked.slice(0, YT_KEEP), { pin: undefined, none: ranked.length ? undefined : Date.now() }).c;
  } catch (err) {
    // Quota used up: keep the old match
    if (e?.c?.length) { return rankCands(e.c, t); }
    toast(err.message, 5200);
    if (err.code === 'nokey') {
      nav('settings');
    }
    return null;
  }
}

function parseYouTube(s) {
  const m = String(s).match(/(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([\w-]{11})/);
  return m ? m[1] : null;
}

function ytTrackFromCand(c) {
  let artist = c.channel.replace(/ - Topic$/i, '').replace(/VEVO$/i, '').replace(/official$/i, '').trim();
  let title = c.title;
  const m = c.title.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (m) {
    artist = m[1].trim();
    title = m[2].trim();
  }
  title = title.replace(/\s*[\(\[](official( music)? (video|audio)|official|lyrics?( video)?|audio|hd|4k|remastered( \d{4})?)[\)\]]\s*/ig, ' ').trim();
  return mkTrack({
    title,
    artist,
    ytId: c.id,
    art: c.thumb || ytThumb(c.id),
    source: 'yt'
  });
}

async function ytTrackFromId(id) {
  const t = mkTrack({
    title: 'YouTube video',
    artist: '',
    ytId: id,
    art: ytThumb(id),
    source: 'yt'
  });
  try {
    const page = encodeURIComponent('https://www.youtube.com/watch?v=' + id);
    const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${page}`);
    if (r.ok) {
      const j = await r.json();
      const x = ytTrackFromCand({
        id,
        title: j.title,
        channel: j.author_name || '',
        thumb: t.art
      });
      t.title = x.title;
      t.artist = x.artist;
    }
  } catch { }
  return t;
}

/* =============================================================================
   JS-10  LOCAL FILES: READING FILES
   Audio files dropped on the Import page: format checks, tag readers (ID3, FLAC, Ogg, MP4, WAV)
   and cover thumbnails.
   ============================================================================= */

/* Drag audio files (or whole folders) onto the Import tab, like VLC.
   Security and safety, in order of what a file goes through:
   1. Only files the listener drops or picks are read. Nothing is uploaded: the
    audio stays on this computer, stored in this browser (IndexedDB).
   2. Extension allowlist, then a magic-byte check of the file's real contents
    (a renamed .exe or .html is refused), then a real decode test in Chrome.
   3. Size and count caps. Tag parsers are bounds-checked; malformed tags just
    mean the file name is used instead.
   4. Embedded cover art must be a real JPEG/PNG/GIF/WebP and is re-drawn
    through a canvas into a fresh JPEG thumbnail (strips anything hidden in it).
   5. Tag text is cleaned (no control characters, length-capped) and always
    HTML-escaped when shown.
   6. Dropping a file anywhere else on the page does nothing (the browser would
    otherwise leave the app and open the file). */

/* Supported: MP3, M4A/AAC, FLAC, WAV, OGG (Vorbis). AIFF and WMA are recognized
   only to explain why they're refused. */

const LOCAL_EXT = {
  mp3: 'mp3',
  m4a: 'mp4',
  m4b: 'mp4',
  mp4: 'mp4',
  aac: 'aac',
  flac: 'flac',
  wav: 'wav',
  wave: 'wav',
  ogg: 'ogg',
  oga: 'ogg',
  aif: 'aiff',
  aiff: 'aiff',
  aifc: 'aiff',
  wma: 'asf'
};

const LOCAL_MIME = {
  mp3: 'audio/mpeg',
  mp4: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  wav: 'audio/wav',
  ogg: 'audio/ogg'
};

const LOCAL_NAME = {
  mp3: 'MP3',
  mp4: 'M4A',
  aac: 'AAC',
  flac: 'FLAC',
  wav: 'WAV',
  ogg: 'OGG',
  opus: 'Opus',
  webm: 'WebM',
  aiff: 'AIFF',
  asf: 'WMA'
};

const LOCAL_MAX_BYTES = 1024 * 1024 * 1024;
const LOCAL_MAX_FILES = 2000;
const LOCAL_MAX_DEPTH = 8;

const localExt = n => {
  const m = String(n || '').toLowerCase().match(/\.([a-z0-9]{2,5})$/);
  return m ? m[1] : '';
};

/* Tag text: strip control characters, zero-width and text-direction characters, cap the length. */
const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g;
const safeText = (s, max = 300) => String(s ?? '').replace(UNSAFE_CHARS, '').replace(/\s+/g, ' ').trim().slice(0, max);

/* ---------- Byte helpers ---------- */
/* Does byte array b contain the ASCII text s at offset o? */
function startsWith(b, o, s) {
  for (let i = 0; i < s.length; i++) {
    if (b[o + i] !== s.charCodeAt(i)) { return false; }
  }
  return b.length >= o + s.length;
}

/* Big-endian 32-bit number. */
const be32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;

/* ID3 "syncsafe" number: 4 bytes of 7 bits each. */
const syncsafe = (b, o) => (b[o] & 127) << 21 | (b[o + 1] & 127) << 14 | (b[o + 2] & 127) << 7 | (b[o + 3] & 127);

/* ---------- What the bytes actually are ---------- */
function sniffAudio(b) {
  const at = (o, s) => startsWith(b, o, s);
  let o = 0;
  if (at(0, 'ID3') && b.length > 10) {
    o = 10 + syncsafe(b, 6) + ((b[5] & 16) ? 10 : 0);
  }
  // Tag larger than what was read: an MP3/AAC with a big cover
  if (o >= b.length - 4) { return at(0, 'ID3') ? 'mp3' : null; }
  if (at(o, 'fLaC')) { return 'flac'; }
  if (at(0, 'RIFF') && at(8, 'WAVE')) { return 'wav'; }
  if (at(0, 'OggS')) {
    for (let i = 0; i < Math.min(b.length - 8, 200); i++) {
      if (at(i, 'OpusHead')) { return 'opus'; }
    }
    return 'ogg';
  }
  if (at(4, 'ftyp')) { return 'mp4'; }
  if (b[0] === 0x1A && b[1] === 0x45 && b[2] === 0xDF && b[3] === 0xA3) { return 'webm'; }
  if (at(0, 'FORM') && (at(8, 'AIFF') || at(8, 'AIFC'))) { return 'aiff'; }
  if (b[0] === 0x30 && b[1] === 0x26 && b[2] === 0xB2 && b[3] === 0x75) { return 'asf'; }
  // MPEG audio frame sync: 11 set bits. Layer bits 00 = AAC (ADTS), otherwise MP3.
  for (let i = o; i < Math.min(b.length - 1, o + 4096); i++) {
    if (b[i] === 0xFF && (b[i + 1] & 0xE0) === 0xE0) {
      const layer = (b[i + 1] >> 1) & 3;
      if ((b[i + 1] & 0xF6) === 0xF0) { return 'aac'; }
      if (layer) { return 'mp3'; }
    }
  }
  return null;
}

/* ---------- Tags ---------- */
const td8 = new TextDecoder('utf-8');
const td16le = new TextDecoder('utf-16le');
const td16be = new TextDecoder('utf-16be');
const tdLatin = new TextDecoder('latin1');

/* textEnc is the tag's text encoding byte: 0 Latin-1, 1 UTF-16 with a byte order mark,
   2 UTF-16 big-endian, 3 UTF-8. */
function decText(bytes, textEnc) {
  if (textEnc === 1) {
    if (bytes[0] === 0xFE && bytes[1] === 0xFF) { return td16be.decode(bytes.subarray(2)); }
    if (bytes[0] === 0xFF && bytes[1] === 0xFE) { return td16le.decode(bytes.subarray(2)); }
    return td16le.decode(bytes);
  }
  if (textEnc === 2) { return td16be.decode(bytes); }
  if (textEnc === 3) { return td8.decode(bytes); }
  return tdLatin.decode(bytes);
}

/* Index of the terminator for a string starting at o (1 zero byte, or 2 for UTF-16). */
function strEnd(b, o, textEnc) {
  if (textEnc === 1 || textEnc === 2) {
    for (let i = o; i + 1 < b.length; i += 2) {
      if (b[i] === 0 && b[i + 1] === 0) { return i; }
    }
    return b.length;
  }
  const i = b.indexOf(0, o);
  return i < 0 ? b.length : i;
}

/* Undoes ID3 "un-synchronisation": the zero byte written after every 0xFF. */
function unsync(b) {
  const u = [];
  for (let i = 0; i < b.length; i++) {
    u.push(b[i]);
    if (b[i] === 0xFF && b[i + 1] === 0) {
      i++;
    }
  }
  return Uint8Array.from(u);
}

function parseID3(b) {
  const out = {};
  if (!(b[0] === 73 && b[1] === 68 && b[2] === 51)) { return out; }
  const ver = b[3];
  const flags = b[5];
  const size = syncsafe(b, 6);
  let tag = b.subarray(10, Math.min(b.length, 10 + size));
  if (flags & 0x80 && ver < 4) {
    tag = unsync(tag);
  }
  let p = 0;
  if (flags & 0x40 && ver >= 3) {
    const ext = ver === 4 ? syncsafe(tag, 0) : (be32(tag, 0) + 4);
    p = ext;
  }
  const idLen = ver === 2 ? 3 : 4;
  const hdr = ver === 2 ? 6 : 10;
  const map = {
    TIT2: 'title',
    TT2: 'title',
    TPE1: 'artist',
    TP1: 'artist',
    TALB: 'album',
    TAL: 'album',
    TPE2: 'albumArtist',
    TP2: 'albumArtist',
    TRCK: 'track',
    TRK: 'track'
  };
  while (p + hdr <= tag.length) {
    const id = tdLatin.decode(tag.subarray(p, p + idLen));
    if (!/^[A-Z0-9]{3,4}$/.test(id)) { break; }
    // Frame size: 3 bytes in v2.2, "syncsafe" (7 bits per byte) in v2.4, plain 32-bit in v2.3.
    let len;
    if (ver === 2) {
      len = tag[p + 3] << 16 | tag[p + 4] << 8 | tag[p + 5];
    } else if (ver === 4) {
      len = syncsafe(tag, p + 4);
    } else {
      len = be32(tag, p + 4);
    }
    const start = p + hdr;
    const end = start + len;
    if (len <= 0 || end > tag.length) { break; }
    let body = tag.subarray(start, end);
    if (ver === 4 && (tag[p + 9] & 2)) {
      body = unsync(body);
    }
    if (map[id] && !out[map[id]]) {
      out[map[id]] = decText(body.subarray(1), body[0]).split('\u0000')[0];
    } else if ((id === 'APIC' || id === 'PIC') && !out.front) {
      // The front cover (picture type 3) wins over any other picture in the tag.
      // The image format after the text encoding is skipped: makeThumb reads it from the
      // picture's own first bytes.
      const textEnc = body[0];
      let q;
      if (id === 'PIC') {
        q = 4; // a 3-letter format
      } else {
        q = strEnd(body, 1, 0) + 1; // a format name ending in a zero byte
      }
      const ptype = body[q];
      q++;
      const d = strEnd(body, q, textEnc);
      q = d + ((textEnc === 1 || textEnc === 2) ? 2 : 1);
      if (q < body.length && (ptype === 3 || !out.pic)) {
        out.pic = body.slice(q);
        out.front = ptype === 3;
      }
    }
    p = end;
  }
  delete out.front;
  return out;
}

function parseVorbisComments(b, o = 0) {
  const out = {};
  const map = { TITLE: 'title', ARTIST: 'artist', ALBUM: 'album', ALBUMARTIST: 'albumArtist', TRACKNUMBER: 'track' };
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const vlen = dv.getUint32(o, true);
  o += 4 + vlen;
  const n = Math.min(dv.getUint32(o, true), 1000);
  o += 4;
  for (let i = 0; i < n && o + 4 <= b.length; i++) {
    const len = dv.getUint32(o, true);
    o += 4;
    if (o + len > b.length) { break; }
    const s = td8.decode(b.subarray(o, o + len));
    o += len;
    const eq = s.indexOf('=');
    if (eq < 1) { continue; }
    const k = s.slice(0, eq).toUpperCase();
    const v = s.slice(eq + 1);
    const field = map[k];
    if (field) {
      out[field] ||= v;
    } else if (k === 'METADATA_BLOCK_PICTURE' && !out.pic && v.length < 12e6) {
      try {
        const raw = Uint8Array.from(atob(v), c => c.charCodeAt(0));
        out.pic = flacPicture(raw);
      } catch { }
    }
  }
  return out;
}

function flacPicture(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let o = 4;
  const ml = dv.getUint32(o);
  o += 4 + ml;
  const dl = dv.getUint32(o);
  o += 4 + dl + 16;
  const len = dv.getUint32(o);
  o += 4;
  return o + len <= b.length ? b.slice(o, o + len) : null;
}

/* FLAC keeps its tags in metadata blocks before the audio. Each block's header says what it
   is and how long, so only the tags and the picture are read, not the first 24 MB. */
async function parseFLAC(file) {
  const at = async (o, n) => new Uint8Array(await file.slice(o, Math.min(file.size, o + n)).arrayBuffer());
  const h = await at(0, 10);
  let o = 0;
  if (h[0] === 73 && h[1] === 68 && h[2] === 51) {
    o = 10 + syncsafe(h, 6);
  }
  if (tdLatin.decode(await at(o, 4)) !== 'fLaC') { return {}; }
  o += 4;
  const out = {};
  for (let guard = 0; guard < 64 && o + 4 <= file.size; guard++) {
    const b = await at(o, 4);
    const last = b[0] & 0x80;
    const type = b[0] & 0x7F;
    const len = b[1] << 16 | b[2] << 8 | b[3];
    o += 4;
    if (o + len > file.size) { break; }
    if (type === 4) {
      Object.assign(out, { ...parseVorbisComments(await at(o, len)), ...out });
    }
    if (type === 6 && !out.pic && len < 16e6) {
      out.pic = flacPicture(await at(o, len));
    }
    o += len;
    if (last) { break; }
  }
  return out;
}

/* Rebuilds the second packet (the comment header) from the first Ogg pages. Null when b
   ends before that packet does, so the caller can read further into the file. */
function parseOgg(b) {
  let o = 0;
  const packets = [];
  let parts = [];
  for (let guard = 0; guard < 4000 && packets.length < 2; guard++) {
    if (o + 27 > b.length) { return null; }
    if (tdLatin.decode(b.subarray(o, o + 4)) !== 'OggS') { break; }
    const segs = b[o + 26];
    let q = o + 27 + segs;
    if (q + b.subarray(o + 27, o + 27 + segs).reduce((x, y) => x + y, 0) > b.length) {
      return null; // this page goes past what was read
    }
    for (let i = 0; i < segs; i++) {
      const l = b[o + 27 + i];
      parts.push(b.subarray(q, q + l));
      q += l;
      if (l < 255) {
        const len = parts.reduce((s, x) => s + x.length, 0);
        const pk = new Uint8Array(len);
        let w = 0;
        for (const x of parts) {
          pk.set(x, w);
          w += x.length;
        }
        packets.push(pk);
        parts = [];
        if (packets.length >= 2) { break; }
      }
    }
    o = q;
  }
  const c = packets[1];
  if (!c) { return {}; }
  if (c[0] === 3 && tdLatin.decode(c.subarray(1, 7)) === 'vorbis') { return parseVorbisComments(c, 7); }
  return {};
}

async function parseMP4(file) {
  const out = {};
  const readBox = async (off) => {
    const h = new Uint8Array(await file.slice(off, off + 16).arrayBuffer());
    if (h.length < 8) { return null; }
    const dv = new DataView(h.buffer);
    let size = dv.getUint32(0);
    const type = tdLatin.decode(h.subarray(4, 8));
    if (size === 1 && h.length >= 16) {
      size = Number(dv.getBigUint64(8));
    } else if (size === 0) {
      size = file.size - off;
    }
    return { size, type };
  };
  let off = 0;
  let moov = null;
  for (let guard = 0; guard < 64 && off < file.size; guard++) {
    const bx = await readBox(off);
    if (!bx || bx.size < 8) { break; }
    if (bx.type === 'moov') {
      moov = { off, size: bx.size };
      break;
    }
    off += bx.size;
  }
  if (!moov || moov.size > 64e6) { return out; }
  const m = new Uint8Array(await file.slice(moov.off, moov.off + moov.size).arrayBuffer());
  const dv = new DataView(m.buffer);
  // Walk the child boxes of [s, e) following path, e.g. ['udta', 'meta', 'ilst'].
  const find = (s, e, path) => {
    let o = s;
    while (o + 8 <= e) {
      const size = dv.getUint32(o);
      const type = tdLatin.decode(m.subarray(o + 4, o + 8));
      if (size < 8 || o + size > e) { return null; }
      if (type === path[0]) {
        if (path.length === 1) { return [o, o + size]; }
        const inner = o + 8 + (type === 'meta' ? 4 : 0);
        return find(inner, o + size, path.slice(1));
      }
      o += size;
    }
    return null;
  };
  const ilst = find(8, m.length, ['udta', 'meta', 'ilst']);
  if (!ilst) { return out; }
  const keys = {
    '©nam': 'title',
    '©ART': 'artist',
    '©alb': 'album',
    'aART': 'albumArtist'
  };
  let o = ilst[0] + 8;
  while (o + 8 <= ilst[1]) {
    const size = dv.getUint32(o);
    if (size < 8 || o + size > ilst[1]) { break; }
    const key = tdLatin.decode(m.subarray(o + 4, o + 8));
    const d = o + 8;
    if (d + 16 <= o + size && tdLatin.decode(m.subarray(d + 4, d + 8)) === 'data') {
      const dsize = dv.getUint32(d);
      const val = m.subarray(d + 16, Math.min(d + dsize, o + size));
      if (keys[key] && !out[keys[key]]) {
        out[keys[key]] = td8.decode(val);
      } else if (key === 'trkn' && val.length >= 4) {
        out.track = String(val[2] << 8 | val[3]);
      } else if (key === 'covr' && !out.pic) {
        out.pic = val.slice();
      }
    }
    o += size;
  }
  return out;
}

/* The tags in one WAV chunk (its 8-byte header included): a LIST of INFO texts, or an ID3 tag. */
function wavChunkTags(b) {
  const out = {};
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const id = tdLatin.decode(b.subarray(0, 4));
  const len = dv.getUint32(4, true);
  if (id === 'id3 ' || id === 'ID3 ') { return parseID3(b.subarray(8, 8 + len)); }
  if (id === 'LIST' && tdLatin.decode(b.subarray(8, 12)) === 'INFO') {
    let p = 12;
    while (p + 8 <= Math.min(8 + len, b.length)) {
      const k = tdLatin.decode(b.subarray(p, p + 4));
      const l = dv.getUint32(p + 4, true);
      const v = td8.decode(b.subarray(p + 8, Math.min(p + 8 + l, b.length))).split('\u0000')[0];
      if (k === 'INAM') {
        out.title = v;
      } else if (k === 'IART') {
        out.artist = v;
      } else if (k === 'IPRD') {
        out.album = v;
      }
      p += 8 + l + (l & 1);
    }
  }
  return out;
}

async function readTags(file, fmt) {
  try {
    if (fmt === 'mp4') { return await parseMP4(file); }
    const head = async (n) => new Uint8Array(await file.slice(0, Math.min(file.size, n)).arrayBuffer());
    if (fmt === 'mp3' || fmt === 'aac') {
      const h = await head(10);
      if (h[0] !== 73 || h[1] !== 68 || h[2] !== 51) { return {}; }
      const size = 10 + syncsafe(h, 6);
      return parseID3(await head(Math.min(size + 10, 24e6)));
    }
    if (fmt === 'flac') { return await parseFLAC(file); }
    if (fmt === 'ogg') {
      // The comment header is usually in the first few KB; one with a big embedded picture
      // can run to megabytes, so the read grows only when it needs to (up to 16 MB).
      for (let n = 65536; ; n *= 4) {
        const b = await head(n);
        const out = parseOgg(b);
        if (out || b.length >= file.size || n >= 16e6) { return out || {}; }
      }
    }
    if (fmt === 'wav') {
      // Tags usually sit after the audio data, so read the chunk list.
      const h = await head(12);
      if (h.length < 12) { return {}; }
      const out = {};
      let o = 12;
      for (let g = 0; g < 256 && o + 8 <= file.size; g++) {
        const c = new Uint8Array(await file.slice(o, o + 8).arrayBuffer());
        const id = tdLatin.decode(c.subarray(0, 4));
        const len = new DataView(c.buffer).getUint32(4, true);
        if ((id === 'LIST' || id === 'id3 ' || id === 'ID3 ') && len < 16e6) {
          Object.assign(out, wavChunkTags(new Uint8Array(await file.slice(o, o + 8 + len).arrayBuffer())));
        }
        o += 8 + len + (len & 1);
      }
      return out;
    }
  } catch (e) {
    console.debug('Tag read failed', file.name, e);
  }
  return {};
}

/* Cover art: only real images, re-encoded to a clean 512px JPEG. */
async function makeThumb(bytes) {
  if (!bytes || bytes.length < 16 || bytes.length > 20e6) { return null; }
  const b = bytes;
  const png = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47;
  const jpg = b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF;
  const gif = b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46;
  const webp = startsWith(b, 0, 'RIFF') && startsWith(b, 8, 'WEBP');
  if (!(png || jpg || gif || webp)) { return null; }
  try {
    const type = png ? 'image/png' : jpg ? 'image/jpeg' : gif ? 'image/gif' : 'image/webp';
    const bmp = await createImageBitmap(new Blob([b], { type }));
    const s = Math.min(512, Math.max(bmp.width, bmp.height));
    const sc = s / Math.max(bmp.width, bmp.height);
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(bmp.width * sc));
    cv.height = Math.max(1, Math.round(bmp.height * sc));
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    bmp.close?.();
    return await new Promise(r => cv.toBlob(r, 'image/jpeg', .86));
  } catch {
    return null;
  }
}

/* Chrome must actually be able to decode it. Also gives the duration. */
function probeAudio(file) {
  return new Promise(res => {
    const a = document.createElement('audio');
    const url = URL.createObjectURL(file);
    let done = false;
    const fin = v => {
      if (done) { return; }
      done = true;
      clearTimeout(to);
      a.removeAttribute('src');
      a.load();
      URL.revokeObjectURL(url);
      res(v);
    };
    const to = setTimeout(() => fin(null), 12000);
    a.preload = 'metadata';
    a.onloadedmetadata = () => fin(isFinite(a.duration) ? a.duration : 0);
    a.onerror = () => fin(null);
    a.src = url;
  });
}

function namePieces(file) {
  let n = safeText(file.name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/_/g, ' '));
  n = n.replace(/^\d{1,3}\s*[-.)]\s*/, '');
  const m = n.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  return m ? { artist: m[1], title: m[2] } : { artist: '', title: n };
}

/* =============================================================================
   JS-11  LOCAL FILES: LIBRARY AND IMPORT
   LocalLib keeps the files in this browser (IndexedDB); A–Z sorting like a record shop; importing.
   ============================================================================= */

/* ---------- Storage (IndexedDB) ---------- */
const LocalLib = {
  db: null,
  ready: false, // the saved list has been read (start-up doesn't wait for it)
  meta: new Map(),
  art: new Map(),
  sorted: null, // list(), kept until files are added or removed
  open() {
    if (this.db) { return Promise.resolve(this.db); }
    return new Promise((res, rej) => {
      const r = indexedDB.open('brokebeats-local', 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        db.createObjectStore('audio');
        db.createObjectStore('meta');
      };
      r.onsuccess = () => {
        this.db = r.result;
        res(this.db);
      };
      r.onerror = () => rej(r.error);
    });
  },
  tx(store, mode, fn) {
    return this.open().then(db => new Promise((res, rej) => {
      const t = db.transaction(store, mode);
      const out = fn(t);
      // A request's result (undefined when the key isn't stored: then the caller gets
      // nothing, not the request itself), or whatever fn returned.
      t.oncomplete = () => res(out instanceof IDBRequest ? out.result : out);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new Error('Storage aborted'));
    }));
  },
  async init() {
    try {
      const all = await this.tx(['meta'], 'readonly', t => t.objectStore('meta').getAll());
      for (const m of all || []) {
        this.meta.set(m.id, m);
        if (m.thumb) {
          this.art.set(m.id, URL.createObjectURL(m.thumb));
        }
      }
    } catch (e) {
      console.warn('Local library unavailable', e);
    }
    this.sorted = null;
    this.ready = true;
  },
  artUrl(id) {
    return this.art.get(id) || '';
  },
  async add(meta, blob) {
    await this.tx(['audio', 'meta'], 'readwrite', t => {
      t.objectStore('audio').put(blob, meta.id);
      t.objectStore('meta').put(meta, meta.id);
    });
    this.meta.set(meta.id, meta);
    this.sorted = null;
    if (meta.thumb) {
      this.art.set(meta.id, URL.createObjectURL(meta.thumb));
    }
  },
  getAudio(id) {
    return this.tx(['audio'], 'readonly', t => t.objectStore('audio').get(id));
  },
  async remove(id) {
    await this.tx(['audio', 'meta'], 'readwrite', t => {
      t.objectStore('audio').delete(id);
      t.objectStore('meta').delete(id);
    });
    this.meta.delete(id);
    this.sorted = null;
    const u = this.art.get(id);
    if (u) {
      // Songs from this file elsewhere (queue, playlists, Liked Songs) show the placeholder
      // instead of a broken picture.
      for (const t of localTrackRefs()) {
        if (t.localId === id) {
          t.art = '';
        }
      }
      URL.revokeObjectURL(u);
      this.art.delete(id);
    }
  },
  /* Settings → Clear local files: every file at once. */
  async clear() {
    await this.tx(['audio', 'meta'], 'readwrite', t => {
      t.objectStore('audio').clear();
      t.objectStore('meta').clear();
    });
    this.forget();
  },
  /* Lets go of the list read at start-up (also when another window cleared the files). */
  forget() {
    for (const u of this.art.values()) {
      URL.revokeObjectURL(u);
    }
    this.meta.clear();
    this.art.clear();
    this.sorted = null;
  },
  track(m) {
    return mkTrack({
      title: m.title,
      artist: m.artist,
      album: m.album,
      dur: m.dur,
      art: this.artUrl(m.id),
      source: 'local',
      localId: m.id,
      pos: m.track || ''
    });
  },
  list() {
    if (this.sorted) { return this.sorted; }
    // A–Z the way a record shop files them (see artistSortKey), then album, track number, title.
    const key = new Map();
    for (const m of this.meta.values()) {
      key.set(m, [artistSortKey(m.artist, m.album), sortFold(m.artist), sortFold(m.album)]);
    }
    // One collator for the whole sort: localeCompare with options builds one per call,
    // which made sorting 2,000 files take a quarter of a second.
    const cmp = LOCAL_COLLATOR.compare;
    this.sorted = [...this.meta.values()].sort((a, b) => {
      const ka = key.get(a);
      const kb = key.get(b);
      // Songs with no artist go last.
      return (!ka[0]) - (!kb[0])
        || cmp(ka[0], kb[0]) || cmp(ka[1], kb[1]) || cmp(ka[2], kb[2])
        || (parseInt(a.track) || 0) - (parseInt(b.track) || 0)
        || cmp(a.title || '', b.title || '');
    });
    return this.sorted;
  }
};

const LOCAL_COLLATOR = new Intl.Collator(undefined, { numeric: true });

/* ---------- A–Z like a record shop (same rules as the Vinyl Scanner app) ----------
   People file under their surname (Johnny Cash → Cash), bands under their first word
   (The Rolling Stones → Rolling), leading "The/A/An" and numbers are ignored
   (3 Doors Down → Doors), collaborations file under the first artist, and
   "Various Artists" compilations file under the album title. */
const SORT_FIRST_NAMES = new Set(('james john robert michael william david richard joseph thomas charles '
  + 'christopher daniel matthew anthony donald mark paul steven andrew kenneth george joshua kevin brian '
  + 'edward ronald timothy jason jeffrey ryan jacob gary nicholas eric jonathan stephen larry justin scott '
  + 'brandon frank benjamin gregory samuel raymond patrick alexander jack dennis jerry tyler aaron jose henry '
  + 'adam douglas nathan peter zachary kyle walter harold jeremy ethan carl keith roger gerald terry sean austin '
  + 'arthur noah lawrence jesse joe bryan billy bruce elton harry marvin phil rick stevie mac eddie dave jimi '
  + 'alan tommy waylon willie johnny kris bob bobby ricky randy ronnie donnie jon neil glenn van roy gene chuck '
  + 'don ron joni nat hank lou ray dean dion ben ed al art guy bernard johannes alberta merle conway buck '
  + 'mary patricia jennifer linda elizabeth barbara susan jessica sarah karen nancy lisa betty margaret sandra '
  + 'ashley dorothy kimberly emily donna michelle carol amanda melissa deborah stephanie cyndi alice janis '
  + 'joan pat aretha tina cher dolly reba shania whitney mariah celine gloria diana brenda connie wanda').split(/\s+/));
const SORT_KNOWN_PERSONS = new Set(['bon jovi']);
const SORT_NAME_SUFFIXES = new Set(['band', 'group', 'orchestra', 'experience', 'project', 'trio', 'quartet', 'quintet', 'ensemble', 'collective']);
const SORT_CONNECTORS = new Set(['of', 'the', 'and', 'de', 'la', 'le', 'van', 'von', 'del', 'di', 'da', 'du', 'des', 'las', 'los', 'el', 'in', 'at', 'for', 'with']);

const sortFold = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

function titleSortKey(t) {
  t = String(t).trim().replace(/^\s*(the|a|an)\s+/i, '').trim();
  const w = t.split(/\s+/).filter(Boolean);
  return sortFold(w[0] || t);
}

function artistSortKey(artist, album = '') {
  let name = String(artist || '').trim();
  // Compilations have no single artist to file under.
  if (/^\s*various\b/i.test(name)) { return album ? titleSortKey(album) : 'various'; }
  if (!name) { return ''; }
  // Collaborations file under the first credited artist.
  const lowFull = name.toLowerCase();
  let cut = -1;
  for (const sep of [' / ', '/', ' & ', ' and ', ',', ' feat', ' with ', ' x ']) {
    const i = lowFull.indexOf(sep);
    if (i !== -1 && (cut === -1 || i < cut)) {
      cut = i;
    }
  }
  if (cut > 0) {
    name = name.slice(0, cut).trim();
  }
  // Drop a Discogs-style "(2)" and a leading article.
  name = name.replace(/\s*\(\d+\)\s*$/, '').trim();
  let low = name.toLowerCase();
  const art = ['the ', 'a ', 'an '].find(a => low.startsWith(a));
  if (art) {
    name = name.slice(art.length).trim();
    low = name.toLowerCase();
  }
  if (!name) { return ''; }
  const tokens = name.split(/\s+/).filter(Boolean);
  // Leading numbers don't count (3 Doors Down → Doors, 38 Special → Special).
  let hadNumber = false;
  while (tokens.length && /^[0-9]+$/.test(tokens[0])) {
    hadNumber = true;
    tokens.shift();
  }
  if (!tokens.length) { return sortFold(low); }
  const low2 = tokens.join(' ').toLowerCase();
  let key;
  if (tokens.length === 1 || hadNumber) {
    key = tokens[0];
  } else if (SORT_KNOWN_PERSONS.has(low2) || SORT_KNOWN_PERSONS.has(low)) {
    key = tokens[tokens.length - 1];
  } else if (SORT_FIRST_NAMES.has(tokens[0].toLowerCase())
    && !tokens.slice(1, -1).some(t => SORT_CONNECTORS.has(t.toLowerCase()))) {
    // A person: file under the surname, ignoring a trailing "Band", "Experience" and so on.
    const t = tokens.slice();
    while (t.length > 1 && SORT_NAME_SUFFIXES.has(t[t.length - 1].toLowerCase())) {
      t.pop();
    }
    key = t[t.length - 1];
  } else {
    key = tokens[0];
  }
  return sortFold(key);
}

/* Every saved song object that can be a local file (queue, playlists, Liked Songs, Recently
   played). Object URLs for artwork don't survive a reload, so these get theirs again once the
   local files are read at start-up (until then they show the placeholder). */
function localTrackRefs() {
  return [...S.queue, ...(S.unshuffled || []), ...S.playlists.flatMap(p => p.tracks), ...S.liked, ...S.recent];
}

function hydrateLocalArt() {
  for (const t of localTrackRefs()) {
    if (t.localId) {
      t.art = LocalLib.artUrl(t.localId);
    }
  }
}

/* ---------- Importing ---------- */
let localImporting = false;

/* Only audio files count toward the 2,000-file limit (not cover art, booklets or playlist
   files), and when a drop has more than that, the import says so. */
const LOCAL_AUDIO_NAMES = /\.(opus|webm|weba)$/i;
const isAudioName = n => !!LOCAL_EXT[localExt(n)] || LOCAL_AUDIO_NAMES.test(n);

async function collectDropped(dt) {
  const files = [];
  let audio = 0;
  const full = () => audio >= LOCAL_MAX_FILES || files.length >= LOCAL_MAX_FILES * 5;
  const take = f => {
    if (full()) {
      files.truncated = true;
      return;
    }
    files.push(f);
    if (isAudioName(f.name)) {
      audio++;
    }
  };
  const walk = async (entry, depth) => {
    if (full() || depth > LOCAL_MAX_DEPTH || !entry) {
      if (entry && full()) {
        files.truncated = true;
      }
      return;
    }
    if (entry.isFile) {
      await new Promise(r => entry.file(f => {
        take(f);
        r();
      }, () => r()));
      return;
    }
    if (entry.isDirectory) {
      const rd = entry.createReader();
      for (;;) {
        const batch = await new Promise(r => rd.readEntries(r, () => r([])));
        if (!batch.length) { break; }
        for (const e of batch) {
          if (full()) {
            files.truncated = true;
            return;
          }
          await walk(e, depth + 1);
        }
      }
    }
  };
  const items = [...(dt.items || [])].filter(i => i.kind === 'file');
  // Grab everything first: the drop data is emptied once this event handler yields.
  const plain = [...(dt.files || [])];
  const entries = items.map((it, i) => ({ e: it.webkitGetAsEntry?.() || null, f: it.getAsFile?.() || plain[i] || null }));
  for (const { e, f } of entries) {
    if (full()) {
      files.truncated = true;
      break;
    }
    const n = files.length;
    if (e) {
      await walk(e, 0);
    }
    // No folder entry (or it failed): use the file itself
    if (files.length === n && f && !e?.isDirectory) {
      take(f);
    }
  }
  if (!entries.length) {
    plain.forEach(take);
  }
  return files;
}

async function importLocalFiles(files) {
  if (localImporting) {
    toast('Still importing the last batch…');
    return;
  }
  const truncated = !!files.truncated || [...files].filter(f => f && isAudioName(f.name)).length > LOCAL_MAX_FILES;
  files = [...files].filter(f => f && f.size !== undefined);
  if (truncated) {
    // Keep the non-audio ones (they're reported) and the first 2,000 songs.
    let n = 0;
    files = files.filter(f => !isAudioName(f.name) || n++ < LOCAL_MAX_FILES);
  }
  if (!files.length) { return; }
  localImporting = true;
  const status = t => {
    const el = $('#dzStatus');
    if (el) {
      el.textContent = t;
    }
  };
  const known = new Set([...LocalLib.meta.values()].map(m => m.key));
  const added = [];
  const skipped = [];
  try {
    await navigator.storage?.persist?.();
  } catch { }
  // A file that trips something unexpected must not leave the import stuck as "still importing".
  try {
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const label = safeText(f.name, 120);
      status(`Checking ${i + 1} of ${files.length}: ${label}`);
      const ext = localExt(f.name);
      if (['opus', 'webm', 'weba'].includes(ext)) {
        skipped.push([label, `${ext === 'opus' ? 'Opus' : 'WebM'} isn’t supported. Use MP3, M4A, FLAC, WAV or OGG`]);
        continue;
      }
      // Skip non-audio quietly when it's the usual folder clutter (cover art, text files, playlists).
      if (!LOCAL_EXT[ext]) {
        if (!f.name.startsWith('.') && !/\.(jpe?g|png|gif|webp|txt|nfo|cue|log|m3u8?|pls|db|ini|sfv|md5)$/i.test(f.name)) {
          skipped.push([label, 'not an audio file']);
        }
        continue;
      }
      if (!f.size) {
        skipped.push([label, 'empty file']);
        continue;
      }
      if (f.size > LOCAL_MAX_BYTES) {
        skipped.push([label, 'larger than 1 GB']);
        continue;
      }
      const key = `${f.name}|${f.size}|${f.lastModified}`;
      if (known.has(key)) {
        skipped.push([label, 'already in your library']);
        continue;
      }
      let fmt;
      try {
        fmt = sniffAudio(new Uint8Array(await f.slice(0, 65536).arrayBuffer()));
      } catch {
        fmt = null;
      }
      if (!fmt) {
        skipped.push([label, `the contents aren’t a recognized audio format`]);
        continue;
      }
      if (fmt === 'aiff' || fmt === 'asf') {
        skipped.push([label, `${LOCAL_NAME[fmt]} can’t play in Chrome. Convert it to FLAC or MP3`]);
        continue;
      }
      if (fmt === 'opus' || fmt === 'webm') {
        skipped.push([label, `${LOCAL_NAME[fmt]} isn’t supported. Use MP3, M4A, FLAC, WAV or OGG`]);
        continue;
      }
      const dur = await probeAudio(f);
      if (dur === null) {
        skipped.push([label, `Chrome couldn’t decode this ${LOCAL_NAME[fmt]} file`]);
        continue;
      }
      const tags = await readTags(f, fmt);
      const guess = namePieces(f);
      const thumb = await makeThumb(tags.pic);
      const meta = {
        id: 'loc_' + uid(),
        key,
        name: label,
        size: f.size,
        fmt,
        added: Date.now(),
        title: safeText(tags.title) || guess.title || 'Untitled',
        artist: safeText(tags.artist || tags.albumArtist) || guess.artist,
        album: safeText(tags.album),
        track: safeText(tags.track, 12).split('/')[0],
        dur: Math.round((dur || 0) * 1000),
        thumb
      };
      const type = LOCAL_MIME[fmt]; // every format that gets this far has one
      try {
        await LocalLib.add(meta, new Blob([f], { type }));
        known.add(key);
        added.push(meta);
      } catch (e) {
        skipped.push([label, e?.name === 'QuotaExceededError' ? 'the browser is out of storage space' : 'couldn’t be saved']);
        if (e?.name === 'QuotaExceededError') { break; }
      }
    }
  } finally {
    localImporting = false;
  }
  status('');
  S.lastLocalSkipped = skipped;
  let summary = 'Nothing to add';
  if (added.length) {
    summary = `Added ${plural(added.length, 'file')}${skipped.length ? `, skipped ${skipped.length}` : ''}`;
  } else if (skipped.length) {
    summary = `Nothing added. ${skipped.length} file${skipped.length === 1 ? ' was' : 's were'} skipped`;
  }
  const more = truncated ? ` Only the first ${LOCAL_MAX_FILES.toLocaleString()} songs were taken: add the rest in another batch.` : '';
  toast(summary + (added.length ? '. They’re in Local files.' : '') + more, truncated ? 8000 : 4200);
  renderSide();
  if (S.view === 'import' || S.view === 'local') {
    renderView(true);
  }
}

/* A file dropped outside the box must not make the browser leave the app. */
const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');

window.addEventListener('dragover', e => {
  if (hasFiles(e)) {
    e.preventDefault();
    e.dataTransfer.dropEffect = e.target.closest?.('#dropZone') ? 'copy' : 'none';
  }
});

window.addEventListener('drop', e => {
  if (hasFiles(e) && !e.target.closest?.('#dropZone')) {
    e.preventDefault();
  }
});

/* =============================================================================
   JS-12  LOCAL FILES: PAGE, PLAYBACK AND CLEARING
   The Local files page, playing local files through the <audio> element, the controls both
   players share (engineReady, curTime, curDuration, seekTo), and Settings → Local files →
   Clear local files.
   ============================================================================= */

/* ---------- The Local files page: list, search ---------- */
/* Refresh the songs list (in the order picked with its column headings) and what the search
   box looks through (title, artist, album and file name). Called when the page is drawn and
   after files are added or removed. */
function localTracks() {
  const tracks = sortTracks(LocalLib.list().map(m => LocalLib.track(m)), listSortOf('local'));
  S._localTracks = tracks;
  S._localIndex = tracks.map(t => norm([t.title, t.artist, t.album, LocalLib.meta.get(t.localId)?.name].join(' ')));
  return tracks;
}

function localFiltered() {
  const all = S._localTracks || [];
  const q = norm(S.localQuery || '');
  if (!q) { return all; }
  const words = q.split(' ');
  return all.filter((t, i) => words.every(w => S._localIndex[i].includes(w)));
}

function localCountText() {
  const q = (S.localQuery || '').trim();
  if (!q) { return ''; }
  const n = localFiltered().length;
  return `${n} match${n === 1 ? '' : 'es'}`;
}

function localListHTML(tracks) {
  return tracks.length
    ? trackList(tracks, 'local', { sort: { key: 'local', by: listSortOf('local') } })
    : `<p class="muted" style="padding:14px 10px">No local files match “${esc((S.localQuery || '').trim())}”.</p>`;
}

function wireLocalSearch() {
  const box = $('#localFilter');
  if (!box) { return; }
  let t = 0;
  const apply = () => {
    // The page may have been left in the moment since the last key.
    const list = $('.local-tracks');
    if (!box.isConnected || !list) { return; }
    S.localQuery = box.value;
    list.innerHTML = localListHTML(localFiltered());
    $('#localCount').textContent = localCountText();
  };
  box.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(apply, 120);
  });
  box.addEventListener('keydown', e => {
    if (e.key === 'Escape' && box.value) {
      e.stopPropagation();
      box.value = '';
      apply();
    }
  });
}

function wireDropZone() {
  const z = $('#dropZone');
  const input = $('#localIn');
  if (!z || !input) { return; }
  let depth = 0;
  z.addEventListener('dragenter', e => {
    if (!hasFiles(e)) { return; }
    e.preventDefault();
    depth++;
    z.classList.add('over');
  });
  z.addEventListener('dragleave', () => {
    depth = Math.max(0, depth - 1);
    if (!depth) {
      z.classList.remove('over');
    }
  });
  z.addEventListener('drop', async (e) => {
    if (!hasFiles(e)) { return; }
    e.preventDefault();
    e.stopPropagation();
    depth = 0;
    z.classList.remove('over');
    importLocalFiles(await collectDropped(e.dataTransfer));
  });
  z.addEventListener('click', () => input.click());
  z.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      input.click();
    }
  });
  input.addEventListener('change', () => {
    const f = [...input.files];
    input.value = '';
    importLocalFiles(f);
  });
}

/* Import → Local audio files: just the drop box. The files themselves are on their own
   page (sidebar → Local files), which appears once there are any. */
function localSectionHTML() {
  const skipped = S.lastLocalSkipped || [];
  const accept = Object.keys(LOCAL_EXT)
    .filter(e => !['aif', 'aiff', 'aifc', 'wma'].includes(e))
    .map(e => '.' + e).join(',');
  const skippedList = when(skipped.length, () => `
    <details class="skipped">
      <summary>${skipped.length} file${skipped.length === 1 ? ' was' : 's were'} skipped</summary>
      <ul>${skipped.slice(0, 200).map(([n, why]) => `<li><span>${esc(n)}</span> <span class="dim">${esc(why)}</span></li>`).join('')}</ul>
    </details>`);
  return `
    <section class="sec">
      <h2>Local audio files</h2>
      <div class="dropzone" id="dropZone" role="button" tabindex="0"
        aria-label="Add audio files: drop them here or press Enter to choose">
        ${svg('import')}
        <div class="dz-title">Drop audio files or folders here</div>
        <div class="dz-sub">or click to choose files · MP3, M4A/AAC, FLAC, WAV, OGG</div>
        <div class="dz-status" id="dzStatus" aria-live="polite"></div>
      </div>
      <input type="file" id="localIn" multiple accept="${accept}" hidden>
      ${skippedList}
    </section>`;
}

/* How much room the local files take, like "84.3 MB" or "1.2 GB". */
function localSize() {
  let bytes = 0;
  for (const m of LocalLib.meta.values()) {
    bytes += m.size || 0;
  }
  return bytes > 1073741824 ? `${(bytes / 1073741824).toFixed(1)} GB` : `${(bytes / 1048576).toFixed(1)} MB`;
}

/* Sidebar → Local files: every imported song, with search and the play buttons. */
function viewLocal(v) {
  if (!LocalLib.ready) {
    v.innerHTML = `${backBtn()}<div class="loading">Loading local files</div>`;
    return;
  }
  const tracks = localTracks();
  if (!tracks.length) {
    v.innerHTML = backBtn() + emptyState('No local files yet', 'Drop audio files on the Import page and they show up here.',
      `<button class="btn solid" data-action="nav" data-view="import">${svg('import')}Go to Import</button>`);
    return;
  }
  const size = localSize();
  v.innerHTML = `${backBtn()}
    <div class="local-head">
      <h1>Local files</h1>
      <p class="muted">${plural(tracks.length, 'song', tracks.length.toLocaleString())} · ${size} ·
        kept in this browser (the originals on your computer aren’t touched)</p>
      <div class="row">
        <button class="btn solid" data-action="local-op" data-op="play">${svg('play', 'f')}Play all</button>
        <button class="btn ghost" data-action="local-op" data-op="shuffle">${svg('shuffle')}Shuffle</button>
        <button class="btn ghost" data-action="local-op" data-op="queue">Add to queue</button>
        <button class="btn ghost" data-action="local-op" data-op="pl">Add to playlist</button>
      </div>
    </div>
    <div class="local-search">
      ${svg('search')}
      <input class="input" id="localFilter" type="search" placeholder="Search your local files"
        value="${esc(S.localQuery || '')}" autocomplete="off" spellcheck="false" aria-label="Search your local files">
      <span class="muted small" id="localCount">${localCountText()}</span>
    </div>
    <div class="local-tracks">${localListHTML(localFiltered())}</div>`;
  wireLocalSearch();
}

/* ---------- Playback engine for local files ---------- */
const audioEl = new Audio();
audioEl.preload = 'auto';
let engine = 'yt';
let localUrl = '';
const isLocal = t => t?.source === 'local';
/* Plays through the audio element (local file or a saved copy): no video, visualizer instead. */
const playsLocal = t => isLocal(t) || !!t?._dl;

async function loadLocal(t) {
  engine = 'local';
  try {
    player?.pauseVideo?.();
  } catch { }
  const tok = playToken;
  let blob = null;
  try {
    blob = await LocalLib.getAudio(t.localId);
  } catch { }
  if (tok !== playToken) { return; }
  if (!(blob instanceof Blob)) {
    skipFailed(`“${t.title}” is no longer in your local files`);
    return;
  }
  if (localUrl) {
    URL.revokeObjectURL(localUrl);
  }
  localUrl = URL.createObjectURL(blob);
  S.loadedFor = t.id;
  audioEl.src = localUrl;
  audioEl.volume = baseVolume() / 100;
  audioEl.muted = S.muted;
  audioEl.play().catch(e => {
    if (e.name !== 'AbortError') {
      setLoading(false);
      toast('Couldn’t start that file: ' + e.message, 4000);
    }
  });
  placePlayerSoon();
}

audioEl.addEventListener('playing', () => {
  if (engine !== 'local') { return; }
  S.playing = true;
  failStreak = 0;
  setLoading(false);
  updateTransport();
  updateMediaSession();
  announcePlaying();
});

audioEl.addEventListener('pause', () => {
  if (engine !== 'local' || audioEl.ended) { return; }
  S.playing = false;
  updateTransport();
});

audioEl.addEventListener('ended', () => {
  if (engine === 'local') {
    S.playing = false;
    onEnded();
  }
});

audioEl.addEventListener('error', () => {
  if (engine !== 'local' || !audioEl.src) { return; }
  const t = cur();
  if (t?._dl) {
    // The saved file is gone or unreadable: play this one from YouTube instead.
    t._dl = null;
    t._video = true;
    toast('Couldn’t play the saved copy, so playing it from YouTube', 4000);
    playIndex(S.index, { count: false });
    return;
  }
  skipFailed(`Couldn’t play “${t?.title || 'that file'}”`);
});

function stopLocal() {
  engine = 'yt';
  try {
    audioEl.pause();
  } catch { }
}

/* One set of controls for both engines. */
const engineReady = () => engine === 'local' ? !!audioEl.src : S.ready;
const curTime = () => engine === 'local' ? (audioEl.currentTime || 0) : (player?.getCurrentTime?.() || 0);
const curDuration = () => {
  if (engine === 'local') { return isFinite(audioEl.duration) ? audioEl.duration : 0; }
  return player?.getDuration?.() || 0;
};

function seekTo(sec) {
  if (engine === 'local') {
    try {
      audioEl.currentTime = Math.max(0, sec);
    } catch { }
  } else {
    player?.seekTo?.(Math.max(0, sec), true);
  }
}

/* ---------- Clearing every local file (Settings → Local files) ---------- */
/* Every imported song leaves Muse, and so does every place it was used: playlists, Liked
   Songs, Recently played, home's Local files tile and the queue. The originals on the
   computer and the songs saved in the Music folder aren't touched. */
async function clearLocalFiles() {
  await LocalLib.clear();
  const keep = t => !isLocal(t);
  for (const p of S.playlists) {
    p.tracks = p.tracks.filter(keep);
  }
  S.liked = S.liked.filter(keep);
  likedKeys = new Set(S.liked.map(likeKey));
  save('playlists', 'liked');
  S.recent = S.recent.filter(keep);
  store.set('recent', S.recent);
  S.recentCtx = S.recentCtx.filter(c => c.kind !== 'local');
  store.set('recentCtx', S.recentCtx);
  localFilesGone();
  saveNow();
  // Other Muse windows get the playlists, likes and Recently played through SYNC_KEYS;
  // this tells them to let go of the files and take them out of their own queue.
  museChannel?.postMessage({ type: 'local-cleared' });
}

/* What each window does for itself once the local files are gone: take them out of the
   queue (one that's playing stops, and the next song left waits in its place), free the
   last file the player opened, and redraw. */
function localFilesGone() {
  const keep = t => !isLocal(t);
  const now = cur();
  const after = S.queue.slice(S.index + 1).find(keep);
  S.queue = S.queue.filter(keep);
  if (S.unshuffled) {
    S.unshuffled = S.unshuffled.filter(keep);
  }
  if (isLocal(now)) {
    S.index = after ? S.queue.indexOf(after) : S.queue.length - 1;
    stopPlayback();
  } else {
    S.index = now ? S.queue.indexOf(now) : Math.min(S.index, S.queue.length - 1);
  }
  if (localUrl) {
    if (audioEl.src === localUrl) {
      audioEl.removeAttribute('src');
      audioEl.load();
    }
    URL.revokeObjectURL(localUrl);
    localUrl = '';
  }
  S.localQuery = '';
  queueChanged();
  renderSide();
  updateTransport();
  homeUpdate('quick', 'recent');
  renderView(true);
}

/* =============================================================================
   JS-13  VISUALIZER: AUDIO AND SPECTRUM BARS
   A spectrum like VLC's for local files (YouTube keeps its audio private, so its songs show
   their video): one bar per slice of the audio range, with a cap that sticks at the peak
   for a moment and then falls. Settings → Appearance → Visualizer swaps the bars for one of
   four other styles (JS-14 to JS-16).
   ============================================================================= */

const VIZ_STYLES = [
  { id: 'spectrum', name: 'Spectrum (bars)' },
  { id: 'horizon', name: 'Horizon (layered waves)' },
  { id: 'terrain', name: 'Terrain (3D landscape)' },
  { id: 'halo', name: 'Halo (ring of bars)' },
  { id: 'crown', name: 'Crown (floating ring)' }
];
const VIZ_SPEC_BANDS = 96;     // bands the other styles read, whatever the stage size
const VIZ_HISTORY = 40;        // past spectra kept for Horizon and Terrain…
const VIZ_HISTORY_STEP = 0.05; // …one every 0.05 s, so two seconds in all
const VIZ_FLOOR = -82;         // dB drawn as silence…
const VIZ_CEIL = -18;          // …and as full height
const VIZ_WINDOW = 0.5;        // the other styles show the top 32 dB of that range (see vizStepBands)

const Viz = {
  el: null,
  canvas: null,
  g: null,
  actx: null,
  analyser: null,
  freq: null,
  quick: null,      // the faster analyser the other styles read
  quickFreq: null,
  bars: new Float32Array(0),
  peaks: new Float32Array(0),
  hold: new Float32Array(0),
  fall: new Float32Array(0),
  bands: [],
  colors: null,
  raf: 0,
  last: 0,
  shown: false,
  w: 0,
  h: 0,
  dpr: 1,
  style: '',       // the style drawn last, so a new one starts from silence
  // for the other styles (see "visualizer styles")
  sbands: [],
  raw: new Float32Array(VIZ_SPEC_BANDS),
  spec: new Float32Array(VIZ_SPEC_BANDS),
  lift: new Float32Array(VIZ_SPEC_BANDS),
  liftEcho: new Float32Array(VIZ_SPEC_BANDS),
  gain: 0.3,
  hist: [],
  histAcc: 0,
  histCount: 0,
  t: 0,
  bgCanvas: null,  // the offscreen canvas the background is painted on (see vzBackground)
  bgKey: null
};

S.stageMode = store.get('stageMode', 'viz');

/* The style to draw: the bars unless another known style was picked (a style that was
   removed, like Silk, falls back to the bars). */
function vizStyle() {
  const id = S.settings.vizStyle;
  const style = VIZ_STYLES.find(s => s.id === id);
  if (!style || id === 'spectrum') { return 'spectrum'; }
  // The other styles are drawn with WebGL; without it, the bars stand in.
  return vgReady() ? id : 'spectrum';
}

/* Hook Web Audio up to the local player (first play only). The audio graph is only built once
   Chrome has let the AudioContext run: if it were connected while suspended, the file would
   play silently. */
async function vizConnectAudio() {
  if (Viz.analyser || !window.AudioContext) { return; }
  try {
    Viz.actx = Viz.actx || new AudioContext();
    if (Viz.actx.state !== 'running') {
      await Viz.actx.resume();
    }
    const canBoost = await boostLoad(Viz.actx); // the volume above 100% (JS-18)
    if (Viz.actx.state !== 'running' || Viz.analyser) {
      return; // try again on the next play
    }
    const a = Viz.actx.createAnalyser();
    a.fftSize = 8192;
    a.smoothingTimeConstant = 0.55;
    a.minDecibels = -100;
    a.maxDecibels = -10;
    // The other styles read a quicker analyser: 2048 samples is about 45 ms of sound, so
    // a kick drum shows the moment you hear it. (8192 samples is about 185 ms: fine detail
    // for the bars, but it smears beats and runs ~80 ms behind the music.) Analysers pass
    // the sound through unchanged, so they're chained: file → quick → bars → boost → speakers.
    // The boost comes after the analysers, so the visualizer looks the same at any volume.
    const q = Viz.actx.createAnalyser();
    q.fftSize = 2048;
    q.smoothingTimeConstant = 0.45;
    q.minDecibels = -100;
    q.maxDecibels = -10;
    Viz.actx.createMediaElementSource(audioEl).connect(q);
    q.connect(a);
    const boost = canBoost ? boostNode(Viz.actx) : null;
    a.connect(boost || Viz.actx.destination);
    boost?.connect(Viz.actx.destination);
    Viz.analyser = a;
    Viz.quick = q;
    Viz.freq = new Float32Array(a.frequencyBinCount);
    Viz.quickFreq = new Float32Array(q.frequencyBinCount);
    vizLayout();
  } catch (e) {
    console.warn('Visualizer audio unavailable', e);
  }
}

function vizColors() {
  const cs = getComputedStyle(document.documentElement);
  const v = n => cs.getPropertyValue(n).trim();
  const C = Viz.colors = {
    low: v('--viz-low'),
    mid: v('--viz-mid'),
    high: v('--viz-high'),
    top: v('--viz-top'),
    peak: v('--viz-peak'),
    glow: v('--viz-peak-glow'),
    rest: v('--viz-rest'),
    // the other styles paint their own background, haze, grid and stars
    bg: v('--viz-bg'),
    haze: v('--viz-haze'),
    grid: v('--viz-grid'),
    star: v('--viz-star'),
    dark: document.documentElement.dataset.theme !== 'light'
  };
  // The same colors as [r, g, b, a], so the styles can mix and fade them.
  C.rgb = {};
  for (const k of ['low', 'mid', 'high', 'top', 'peak', 'bg', 'haze', 'grid', 'star']) {
    C.rgb[k] = vzRGB(C[k]);
  }
}

/* Bar count follows the width; bands are spaced evenly in pitch (log frequency). */
function vizLayout() {
  const c = Viz.canvas;
  const r = Viz.el.getBoundingClientRect();
  Viz.dpr = Math.min(2, window.devicePixelRatio || 1);
  Viz.w = Math.max(1, Math.round(r.width * Viz.dpr));
  Viz.h = Math.max(1, Math.round(r.height * Viz.dpr));
  if (c.width !== Viz.w || c.height !== Viz.h) {
    c.width = Viz.w;
    c.height = Viz.h;
  }
  const n = Math.max(20, Math.min(110, Math.floor(r.width / 11)));
  if (Viz.bars.length !== n) {
    Viz.bars = new Float32Array(n);
    Viz.peaks = new Float32Array(n);
    Viz.hold = new Float32Array(n);
    Viz.fall = new Float32Array(n);
  }
  Viz.bands = vizBands(n, false);
  Viz.sbands = vizBands(VIZ_SPEC_BANDS, true);
  vizDraw();
}

/* n bands from 40 Hz to 16 kHz, spaced evenly in pitch, as ranges of FFT bins.
   `smooth` (the other styles, which read the quick analyser and draw smooth lines): a band
   narrower than two bins, down in the bass, reads between the two bins nearest its center
   instead, so neighbouring bands don't come out equal and show up as flat steps. */
function vizBands(n, smooth) {
  const bands = [];
  const rate = Viz.actx?.sampleRate || 48000;
  const bins = smooth ? (Viz.quickFreq?.length || 1024) : (Viz.freq?.length || 4096);
  const hz = rate / (bins * 2);
  const lo = 40;
  const hi = Math.min(16000, rate / 2);
  for (let i = 0; i < n; i++) {
    const f0 = lo * Math.pow(hi / lo, i / n);
    const f1 = lo * Math.pow(hi / lo, (i + 1) / n);
    const a = Math.min(bins - 1, Math.floor(f0 / hz));
    const b = Math.min(bins - 1, Math.max(a, Math.ceil(f1 / hz) - 1));
    // +3 dB per octave above 1 kHz (less below), so ordinary music reads level
    // across the range instead of sloping down to the right like raw FFT data.
    // The bars also turn the bass down 3 dB per octave below 1 kHz; the other styles
    // only 1 dB, so the kick drum and bass line show as strongly as you hear them.
    const fc = Math.sqrt(f0 * f1);
    const tilt = (fc < 1000 && smooth ? 1 : 3) * Math.log2(fc / 1000);
    const band = { a, b, tilt };
    if (smooth && f1 - f0 < hz * 2) {
      band.at = Math.min(bins - 2, Math.sqrt(f0 * f1) / hz);
    }
    bands.push(band);
  }
  return bands;
}

/* How loud one band is, from 0 (VIZ_FLOOR or quieter) to 1 (VIZ_CEIL): its loudest bin in
   `f` (the bars' or the quick analyser's data), or the blend for a narrow band. volFix
   undoes the volume setting. */
function vizBandLevel(band, volFix, f = Viz.freq) {
  let m = -Infinity;
  if (band.at !== undefined) {
    // Silent bins read -Infinity, which can't be blended, so they count as -200 dB.
    const k = Math.floor(band.at);
    const lo = Math.max(-200, f[k]);
    const hi = Math.max(-200, f[k + 1]);
    m = lo + (hi - lo) * (band.at - k);
  } else {
    for (let k = band.a; k <= band.b; k++) {
      if (f[k] > m) {
        m = f[k];
      }
    }
  }
  return Math.max(0, Math.min(1, (m + volFix + band.tilt - VIZ_FLOOR) / (VIZ_CEIL - VIZ_FLOOR)));
}

const vizActive = () => Viz.shown && engine === 'local' && !audioEl.paused && !!Viz.analyser;

/* One animation step: read the sound, move the chosen style along, draw. It keeps
   going while music plays and until everything has settled after it stops. */
function vizStep(now) {
  Viz.raf = 0;
  const gap = Viz.last ? now - Viz.last : 0;
  const dt = Math.min(0.1, gap ? gap / 1000 : 0.016);
  Viz.last = now;
  const live = vizActive();
  const bars = vizStyle() === 'spectrum';
  if (live) {
    if (bars) {
      Viz.analyser.getFloatFrequencyData(Viz.freq);
    } else {
      Viz.quick.getFloatFrequencyData(Viz.quickFreq);
    }
  }
  const hearing = live && !audioEl.muted;
  // Level shouldn't shrink when you turn the volume down.
  const volFix = audioEl.muted ? 0 : -20 * Math.log10(Math.max(0.02, audioEl.volume));
  let moving;
  if (bars) {
    moving = vizStepBars(dt, hearing, volFix);
  } else {
    for (let i = 0; i < VIZ_SPEC_BANDS; i++) {
      const band = Viz.sbands[i];
      Viz.raw[i] = hearing && band ? vizBandLevel(band, volFix, Viz.quickFreq) : 0;
    }
    moving = vizStepBands(dt, Viz.raw);
    if (live && gap) {
      vizPace(gap);
    }
  }
  vizDraw();
  // Muted, there's nothing to show once everything has settled: the loop rests until the
  // sound comes back (toggleMute starts it again) instead of redrawing a still picture.
  if (Viz.shown && (hearing || moving)) {
    Viz.raf = requestAnimationFrame(vizStep);
  } else {
    Viz.last = 0;
  }
}

/* The bars jump up to the level and sink back; caps hold, then fall.
   Returns true while any bar or cap is still up. */
function vizStepBars(dt, hearing, volFix) {
  let moving = false;
  for (let i = 0; i < Viz.bars.length; i++) {
    const target = hearing ? vizBandLevel(Viz.bands[i], volFix) : 0;
    const bar = Viz.bars[i] = Math.max(target, Viz.bars[i] - dt * 1.9);
    if (bar >= Viz.peaks[i]) {
      Viz.peaks[i] = bar;
      Viz.hold[i] = 0.32;
      Viz.fall[i] = 0;
    } else if (Viz.hold[i] > 0) {
      Viz.hold[i] -= dt;
    } else {
      // Caps speed up as they fall, but gently: even from the top they never drop
      // faster than the bars sink (1.9/s), so they linger over the music a little.
      Viz.fall[i] += dt * 1.6;
      Viz.peaks[i] = Math.max(bar, Viz.peaks[i] - Viz.fall[i] * dt);
    }
    if (bar > 0.001 || Viz.peaks[i] > 0.001) {
      moving = true;
    }
  }
  return moving;
}

function vizDraw() {
  if (!Viz.colors) {
    vizColors();
  }
  const style = vizStyle();
  if (style !== Viz.style) {
    vizRestart(style);
  }
  // The bars draw on the 2D canvas, the other styles (below) on the WebGL one.
  const gpu = style !== 'spectrum';
  if (VG.canvas.hidden === gpu) {
    VG.canvas.hidden = !gpu;
    Viz.canvas.hidden = gpu;
  }
  if (gpu) {
    VIZ_DRAW[style]();
    return;
  }
  const g = Viz.g;
  const { w, h, dpr } = Viz;
  const C = Viz.colors;
  g.clearRect(0, 0, w, h);
  const n = Viz.bars.length;
  const padX = Math.round(10 * dpr);
  const padTop = Math.round(14 * dpr);
  const gap = Math.max(1, Math.round(2 * dpr));
  const bw = (w - padX * 2 - gap * (n - 1)) / n;
  const usable = h - padTop - Math.round(4 * dpr);
  const capH = Math.max(2, Math.round(3 * dpr));
  const base = h - Math.round(4 * dpr);
  // Colors follow height: quiet bands stay the deep color and loud ones run to the brightest
  // (cherry: red through coral-orange to gold; aqua: cyan through mint to lime; violet: purple through magenta to amber).
  // The gradient is made once per size and palette, not every frame.
  const gradKey = `${base}|${padTop}|${C.low}|${C.mid}|${C.high}|${C.top}`;
  if (Viz.gradKey !== gradKey) {
    const grad = g.createLinearGradient(0, base, 0, padTop);
    grad.addColorStop(0, C.low);
    grad.addColorStop(0.28, C.mid);
    grad.addColorStop(0.6, C.high);
    grad.addColorStop(0.92, C.top);
    Viz.grad = grad;
    Viz.gradKey = gradKey;
  }
  const grad = Viz.grad;
  const caps = Viz.caps || (Viz.caps = []);
  caps.length = 0;
  for (let i = 0; i < n; i++) {
    const x = Math.round(padX + i * (bw + gap));
    const bwi = Math.max(1, Math.round(padX + (i + 1) * (bw + gap) - gap) - x);
    const bh = Math.round(Viz.bars[i] * (usable - capH * 2));
    if (bh > 0) {
      g.fillStyle = grad;
      g.fillRect(x, base - bh, bwi, bh);
    } else {
      g.fillStyle = C.rest;
      g.fillRect(x, base - capH, bwi, capH);
    }
    if (Viz.peaks[i] > 0.004) {
      caps.push(x, base - Math.round(Viz.peaks[i] * (usable - capH * 2)) - capH - gap, bwi);
    }
  }
  // All palettes use a 6 CSS-pixel cap glow: .55 alpha in dark mode, .28 in light mode.
  // The caps are filled as one shape, so the glow is worked out once a frame rather than
  // once per cap (it looks the same: the blur of separate caps adds up the same way).
  if (!caps.length) { return; }
  g.save();
  g.fillStyle = C.peak;
  g.shadowColor = C.glow;
  g.shadowBlur = 6 * dpr;
  g.beginPath();
  for (let k = 0; k < caps.length; k += 3) {
    g.rect(caps[k], caps[k + 1], caps[k + 2], capH);
  }
  g.fill();
  g.restore();
}

/* A new style starts from silence, so nothing left over from the last time it ran shows up. */
function vizRestart(style) {
  Viz.style = style;
  for (const a of [Viz.bars, Viz.peaks, Viz.hold, Viz.fall, Viz.spec, Viz.lift, Viz.liftEcho]) {
    a.fill(0);
  }
  Viz.gain = 0.3;
  Viz.hist.length = 0;
  Viz.histAcc = 0;
  Viz.bgKey = null;
  // Full resolution again; vizPace lowers it only if this style runs slow.
  VG.scale = 1;
  VG.frameMs = 0;
  VG.settle = 30;
}

function vizKick() {
  if (Viz.shown && !Viz.raf) {
    Viz.raf = requestAnimationFrame(vizStep);
  }
}

/* Called from placePlayer: covers `slot` with the visualizer (or just the toggle). */
function vizPlace(slot, showViz, showToggle) {
  const el = Viz.el;
  if (!slot) {
    el.className = 'off';
    Viz.shown = false;
    return;
  }
  const r = slot.getBoundingClientRect();
  el.className = showViz ? 'viz' : '';
  // This runs on every scroll of the side panel: the stage's position is only written when
  // it moved, and the slot's corner rounding is looked up once per slot.
  const at = `${r.left}|${r.top}|${r.width}|${r.height}`;
  if (Viz.placedAt !== at || Viz.placedIn !== slot) {
    if (Viz.placedIn !== slot) {
      Viz.radius = getComputedStyle(slot).borderRadius;
    }
    Viz.placedAt = at;
    Viz.placedIn = slot;
    Object.assign(el.style, {
      left: r.left + 'px',
      top: r.top + 'px',
      width: r.width + 'px',
      height: r.height + 'px',
      borderRadius: Viz.radius
    });
  }
  const btn = $('#vizToggle');
  btn.hidden = !showToggle;
  // Only rewritten when it changes: rewriting it on every panel scroll made each scroll
  // lay out the page again.
  if (showToggle && Viz.toggleFor !== S.stageMode) {
    Viz.toggleFor = S.stageMode;
    const viz = S.stageMode !== 'art';
    btn.innerHTML = viz ? `${svg('disc')}Cover art` : `${svg('eq')}Visualizer`;
    btn.title = viz ? 'Show the cover art instead' : 'Show the visualizer';
  }
  const was = Viz.shown;
  Viz.shown = showViz;
  // A new size is laid out by the ResizeObserver below; here only the first showing (when
  // the size may not have changed) needs it.
  if (showViz && !was) {
    vizLayout();
  }
  vizKick();
}

{
  Viz.el = $('#vizStage');
  Viz.canvas = $('#vizCanvas');
  Viz.g = Viz.canvas.getContext('2d');
  new ResizeObserver(entries => {
    const r = entries[0].contentRect;
    if (Viz.shown && (Math.round(r.width * Viz.dpr) !== Viz.w || Math.round(r.height * Viz.dpr) !== Viz.h)) {
      vizLayout();
    }
  }).observe(Viz.el);
  audioEl.addEventListener('playing', () => {
    vizConnectAudio().then(vizKick);
  });
  // (In fullscreen the player bar and its menu are inside the stage: double-clicks on them
  // aren't for the stage.)
  Viz.el.addEventListener('dblclick', e => {
    if (!e.target.closest('button,#transport,#menu') && Viz.el.classList.contains('viz')) {
      toggleFullscreen(Viz.el);
    }
  });
}

/* =============================================================================
   JS-14  VISUALIZER: STYLE HELPERS AND BACKGROUNDS
   What the styles share: the 96 bands and their history, small math and color helpers, and the
   backgrounds (haze, stars, floors), painted once with canvas 2D.
   ============================================================================= */

/* Settings → Appearance → Visualizer picks how the sound is drawn: "Spectrum" (the bars
   above) or one of these, in the colors of whichever accent is on (the --viz-* tokens):
     Horizon  glowing spectrum lines stacked into the distance over a reflective floor
     Terrain  a 3D landscape of the last two seconds, curving away over a grid
     Halo     bars standing out from a ring on a field of stars
     Crown    a ring of glowing spikes floating over a mirror floor that ripples on the beat
   All of them read the same 96 bands, turned up to fill the stage (Viz.lift); the styles
   with depth or motion also read the last two seconds of them (Viz.hist).
   They're drawn with WebGL on the graphics card (JS-15), which keeps big frames smooth.
   Each frame a style describes its shapes once (a "scene"); the GPU draws it small and
   blurred for the glow and reflections, then sharp on the stage. The background (haze,
   stars, Terrain's floor) is painted once with canvas 2D and reused as a picture. */

/* One step of the styles' sound data. `raw` holds this frame's 96 band levels (0..1).
   Returns true while anything is still moving, so the animation can stop once it settles. */
function vizStepBands(dt, raw) {
  const n = VIZ_SPEC_BANDS;
  // Rise at once and settle quickly, so hits land with the music (tested against real
  // songs: shapes follow the kick drum closely without flickering), and blend each band
  // with its neighbours so the lines move like one smooth surface.
  const rise = 1 - Math.exp(-dt * 60);
  const fall = 1 - Math.exp(-dt * 12);
  let loudest = 0;
  for (let i = 0; i < n; i++) {
    const target = (raw[Math.max(0, i - 1)] + raw[i] * 2 + raw[Math.min(n - 1, i + 1)]) / 4;
    const was = Viz.spec[i];
    Viz.spec[i] = was + (target - was) * (target > was ? rise : fall);
    loudest = Math.max(loudest, Viz.spec[i]);
  }
  // Fit the picture to the song: the loudest band of the last few seconds reaches full
  // height and anything 32 dB below it sits on the floor, so quiet recordings fill the
  // stage like loud ones and the shapes keep their contrast. The top never goes below
  // 0.3, so near-silence isn't turned up and still looks quiet.
  Viz.gain = Math.max(loudest, Viz.gain - dt * 0.05, 0.3);
  const bottom = Math.max(0, Viz.gain - VIZ_WINDOW);
  let moving = false;
  for (let i = 0; i < n; i++) {
    const lifted = Math.max(0, Math.min(1, (Viz.spec[i] - bottom) / (Viz.gain - bottom)));
    Viz.lift[i] = lifted;
    // A copy that falls more slowly (top to floor in about 0.6 s): Halo and Crown draw it
    // on one half of their ring, so the two sides never quite match.
    Viz.liftEcho[i] = Math.max(lifted, Viz.liftEcho[i] - dt * 1.6);
    if (lifted > 0.002 || Viz.liftEcho[i] > 0.002) {
      moving = true;
    }
  }
  // Save the levels every VIZ_HISTORY_STEP seconds, reusing the oldest row's memory.
  Viz.t += dt;
  Viz.histAcc += dt;
  if (Viz.histAcc >= VIZ_HISTORY_STEP) {
    Viz.histAcc %= VIZ_HISTORY_STEP;
    const row = Viz.hist.length >= VIZ_HISTORY ? Viz.hist.pop() : new Float32Array(n);
    row.set(Viz.lift);
    row.loudest = loudest;
    Viz.hist.unshift(row);
    Viz.histCount++;
  }
  // Lines still sliding back into the distance count as moving too.
  for (const row of Viz.hist) {
    if (row.loudest > 0.002) {
      moving = true;
    }
  }
  return moving;
}

/* ---------- Small helpers ---------- */
/* "#rgb", "#rrggbb" or "rgba(r,g,b,a)" → [r, g, b, a], so colors can be mixed and faded. */
function vzRGB(css) {
  const s = String(css || '').trim();
  let m = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (m) {
    const hex = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
    const n = parseInt(hex, 16);
    return [n >> 16 & 255, n >> 8 & 255, n & 255, 1];
  }
  m = s.match(/^rgba?\(([^)]+)\)$/i);
  if (m) {
    const p = m[1].split(',').map(Number);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  }
  return [0, 0, 0, 0];
}

const vzMix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const vzCss = (c, alpha = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${Math.max(0, Math.min(1, c[3] * alpha)).toFixed(3)})`;
const vzFade = (c, alpha) => [c[0], c[1], c[2], c[3] * alpha];

/* A value from a band array at position u (0 = lowest band, 1 = highest), interpolated. */
function vzAt(arr, u) {
  const x = Math.max(0, Math.min(1, u)) * (arr.length - 1);
  const i = Math.floor(x);
  const j = Math.min(arr.length - 1, i + 1);
  return arr[i] + (arr[j] - arr[i]) * (x - i);
}

/* The average of a band array over part of the range (0 = lowest band, 1 = highest). */
function vzRange(arr, u0, u1) {
  const n = arr.length;
  const a = Math.max(0, Math.min(n - 1, Math.floor(u0 * n)));
  const b = Math.max(a + 1, Math.min(n, Math.ceil(u1 * n)));
  let sum = 0;
  for (let i = a; i < b; i++) {
    sum += arr[i];
  }
  return sum / (b - a);
}

/* A band array blurred over `r` bands either side (nearer bands count more), into `out`:
   for shapes that should swell smoothly between bands instead of following each one. */
function vzBlurBands(arr, r, out) {
  const n = arr.length;
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let weight = 0;
    for (let k = -r; k <= r; k++) {
      const wk = r + 1 - Math.abs(k);
      sum += arr[Math.max(0, Math.min(n - 1, i + k))] * wk;
      weight += wk;
    }
    out[i] = sum / weight;
  }
  return out;
}

/* One part of the range (u0..u1) over the last two seconds: [now, then each saved row,
   newest first]. */
function vzTrack(u0, u1) {
  const track = [vzRange(Viz.lift, u0, u1)];
  for (const row of Viz.hist) {
    track.push(vzRange(row, u0, u1));
  }
  return track;
}

/* 0 at the very ends of a line, 1 once `edge` of the way in: shapes rise from the floor. */
function vzTaper(u, edge) {
  const t = Math.max(0, Math.min(1, Math.min(u, 1 - u) / edge));
  return t * t * (3 - 2 * t);
}

/* Repeatable random numbers, so stars stay put. */
function vzRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* The spectra for the styles with depth, newest first: the live sound in front, then the
   saved ones, each `depth` steps back. Lines slide back smoothly between saves instead of
   jumping. every = 2 keeps every other saved spectrum (rows 0.1 s apart), always the same
   ones, so a row keeps its shape as it moves away. `id` stays with a row as it moves back
   (the live sound is -1), so a style can pick the same rows every frame. */
function vzRows(slots, every = 1) {
  const slide = Viz.histAcc / VIZ_HISTORY_STEP;
  const rows = [{ data: Viz.lift, depth: 0, id: -1 }];
  for (let j = 0; j < Viz.hist.length; j++) {
    const id = Viz.histCount - j;
    if (id % every !== 0) { continue; }
    const depth = (j + slide) / every;
    if (depth >= slots) { break; }
    rows.push({ data: Viz.hist[j], depth, id });
  }
  return rows;
}

/* The same smooth curve the canvas version drew (a quadratic bend at each point, passing
   through the midpoints between them), cut into short straight pieces for the GPU:
   us/vs are the control points, `steps` pieces per bend. Peaks stay rounded instead of
   coming to a point at every band. */
function vzSmooth(us, vs, steps = 6) {
  const n = us.length;
  const outU = [us[0]];
  const outV = [vs[0]];
  let au = us[0];
  let av = vs[0];
  for (let i = 1; i < n - 1; i++) {
    const bu = (us[i] + us[i + 1]) / 2;
    const bv = (vs[i] + vs[i + 1]) / 2;
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const a = (1 - t) * (1 - t);
      const b = 2 * (1 - t) * t;
      const c = t * t;
      outU.push(a * au + b * us[i] + c * bu);
      outV.push(a * av + b * vs[i] + c * bv);
    }
    au = bu;
    av = bv;
  }
  outU.push(us[n - 1]);
  outV.push(vs[n - 1]);
  return [outU, outV];
}

/* ---------- Backgrounds (canvas 2D, painted once per size/style/theme) ---------- */
/* The camera for Terrain, shared by its floor (painted into the background) and its
   hills. It stands low, left of the rows and turned to the right, so the newest hills
   loom on the left and the rows sweep away to the right. The ground curves down with
   distance, like the edge of a planet, which bends the far rows. */
function vzTerrainView() {
  const { w, h } = Viz;
  const cx = w * 0.53;
  const horizon = h * 0.4;
  const focal = Math.min(w * 0.55, h);
  const eye = 1.25;       // camera height
  const camX = 2.6;       // camera position along the rows
  const yaw = -0.5;       // turned to the right
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const bend = 0.01;      // how fast the ground falls away
  const view = {
    horizon,
    span: 8,              // width of a row
    z0: 2.4,              // distance to the nearest row
    dz: 0.5,              // gap between rows
    maxH: 2.4             // tallest hill
  };
  view.project = (X, Y, Z) => {
    const dx = X - camX;
    const xr = dx * cosY - Z * sinY;
    const zr = Math.max(0.25, dx * sinY + Z * cosY);
    const drop = bend * (xr * xr + zr * zr);
    return [cx + xr * focal / zr, horizon + (eye - Y + drop) * focal / zr];
  };
  return view;
}

/* Terrain's floor: a faint plane (so gaps between hills show ground, not sky) and the grid. */
function vzTerrainFloor(g) {
  const { h, dpr } = Viz;
  const R = Viz.colors.rgb;
  const dark = Viz.colors.dark;
  const { project, horizon, span, z0, dz } = vzTerrainView();
  const X0 = -span * 0.75;
  const X1 = span * 0.75;
  const zNear = z0 * 0.5;
  const zFar = z0 + dz * 22;
  const ground = new Path2D();
  const edge = (X, Z, first) => {
    const [x, y] = project(X, 0, Z);
    first ? ground.moveTo(x, y) : ground.lineTo(x, y);
  };
  for (let s = 0; s <= 24; s++) {
    edge(X0 + (X1 - X0) * s / 24, zNear, s === 0);
  }
  for (let s = 1; s <= 16; s++) {
    edge(X1, zNear + (zFar - zNear) * s / 16, false);
  }
  for (let s = 23; s >= 0; s--) {
    edge(X0 + (X1 - X0) * s / 24, zFar, false);
  }
  for (let s = 15; s >= 1; s--) {
    edge(X0, zNear + (zFar - zNear) * s / 16, false);
  }
  ground.closePath();
  const floorCol = vzMix(R.low, R.bg, dark ? 0.55 : 0.6);
  const floorFill = g.createLinearGradient(0, horizon, 0, h);
  floorFill.addColorStop(0, vzCss(floorCol, 0));
  floorFill.addColorStop(0.35, vzCss(floorCol, dark ? 0.55 : 0.45));
  floorFill.addColorStop(1, vzCss(floorCol, dark ? 0.8 : 0.65));
  g.fillStyle = floorFill;
  g.fill(ground);
  g.lineWidth = Math.max(1, 0.8 * dpr);
  for (let i = 0; i <= 18; i++) {
    const X = X0 + i / 18 * (X1 - X0);
    g.beginPath();
    for (let s = 0; s <= 16; s++) {
      const [x, y] = project(X, 0, zNear + (zFar - zNear) * s / 16);
      s ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.strokeStyle = vzCss(R.grid, 0.8);
    g.stroke();
  }
  for (let j = 0; j <= 16; j++) {
    const Z = zNear + (zFar - zNear) * Math.pow(j / 16, 1.25);
    g.beginPath();
    for (let s = 0; s <= 24; s++) {
      const [x, y] = project(X0 + s / 24 * (X1 - X0), 0, Z);
      s ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.strokeStyle = vzCss(R.grid, 0.9 * (1 - j / 17));
    g.stroke();
  }
}

/* The style's background (fill, haze, stars, Terrain's floor). Returns the canvas and
   whether it was just repainted (so the GPU copy needs refreshing). */
function vzBackground(style) {
  const { w, h, dpr } = Viz;
  const C = Viz.colors;
  const R = C.rgb;
  // An offscreen canvas, resized when the stage changes size.
  const c = Viz.bgCanvas ||= document.createElement('canvas');
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  const key = [style, w, h, C.dark, C.bg].join('|');
  if (Viz.bgKey === key) { return [c, false]; }
  Viz.bgKey = key;
  const g = c.getContext('2d');
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = C.bg;
  g.fillRect(0, 0, w, h);
  // Soft light in the accent's color behind the shapes, like the glow behind each reference image.
  const hazeAt = {
    horizon: [0.5, 0.58],
    terrain: [0.42, 0.62],
    halo: [0.5, 0.5],
    crown: [0.5, 0.48]
  }[style];
  const hx = w * hazeAt[0];
  const hy = h * hazeAt[1];
  const haze = g.createRadialGradient(hx, hy, 0, hx, hy, Math.max(w, h) * 0.62);
  haze.addColorStop(0, vzCss(R.haze));
  haze.addColorStop(0.55, vzCss(R.haze, 0.35));
  haze.addColorStop(1, vzCss(R.haze, 0));
  g.fillStyle = haze;
  g.fillRect(0, 0, w, h);
  // Stars: fine specks everywhere for Halo, only in the sky for Terrain.
  if (style === 'halo' || style === 'terrain') {
    const rnd = vzRandom(style === 'halo' ? 7 : 11);
    const count = Math.round(w * h / (style === 'halo' ? 900 : 2600) / dpr / dpr);
    const skyH = style === 'terrain' ? h * 0.46 : h;
    for (let i = 0; i < count; i++) {
      const x = rnd() * w;
      const y = rnd() * skyH;
      const bright = rnd();
      g.fillStyle = vzCss(R.star, 0.15 + bright * bright * 0.85);
      const s = (bright > 0.93 ? 1.6 : 1) * dpr;
      g.fillRect(x, y, s, s);
    }
  }
  if (style === 'terrain') {
    vzTerrainFloor(g);
  }
  return [c, true];
}

/* =============================================================================
   JS-15  VISUALIZER: WEBGL ENGINE
   Draws a style's scene on the graphics card: glow, reflections and the sharp shapes.
   ============================================================================= */

/* A scene is a list of batches of triangle strips. Every vertex carries its position in
   stage pixels, and for lines the direction to widen it in (the shader widens lines and
   softens their edges itself, so they stay smooth at any size). Colors come from a small
   "ramp" texture: each row is one gradient, and a vertex says which row and how far
   along it, so a line or wall can change color along its length or height. */
const VG = {
  ok: null,         // null = not tried yet, true = ready, false = WebGL isn't available
  gl: null,
  canvas: null,
  scale: 1,         // drawing resolution (vizPace lowers it if frames run slow)
  frameMs: 0,       // running average of the time between frames
  settle: 0,        // frames to wait before judging the speed again
  bgKey: '',
  small: [0, 0]
};
const VG_FLOATS = 9;          // x, y, normal x, normal y, side, half width, alpha, ramp position, ramp row
const VG_DOT_FLOATS = 7;      // dots: x, y, radius, softness, alpha, ramp position, ramp row
const VG_RAMP_W = 64;
const VG_RAMP_ROWS = 256;

const VG_SHAPE_VS = `
attribute vec2 a_pos;
attribute vec2 a_nrm;
attribute vec3 a_line;
attribute vec2 a_ramp;
uniform vec2 u_res;
uniform float u_scale;
uniform float u_minHalf;
varying float v_dist;
varying float v_half;
varying vec2 v_ramp;
varying float v_alpha;
void main() {
  vec2 p = a_pos * u_scale;
  float alpha = a_line.z;
  if (a_line.y > 0.0) {
    float halfW = a_line.y * u_scale;
    float drawn = max(halfW, u_minHalf);
    float ext = drawn + 1.0;
    p += a_nrm * a_line.x * ext;
    v_dist = a_line.x * ext;
    v_half = drawn;
    alpha *= halfW / drawn;
  } else {
    v_dist = 0.0;
    v_half = -1.0;
  }
  v_ramp = a_ramp;
  v_alpha = alpha;
  vec2 clip = p / (u_res * u_scale) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

const VG_SHAPE_FS = `
precision mediump float;
uniform sampler2D u_rampTex;
varying float v_dist;
varying float v_half;
varying vec2 v_ramp;
varying float v_alpha;
void main() {
  float cover = v_half < 0.0 ? 1.0 : clamp(v_half + 0.5 - abs(v_dist), 0.0, 1.0);
  vec2 uv = vec2((clamp(v_ramp.x, 0.0, 1.0) * ${VG_RAMP_W - 1}.0 + 0.5) / ${VG_RAMP_W}.0, (v_ramp.y + 0.5) / ${VG_RAMP_ROWS}.0);
  vec4 c = texture2D(u_rampTex, uv);
  float a = c.a * v_alpha * cover;
  gl_FragColor = vec4(c.rgb * a, a);
}`;

/* Dots (Crown's specks) are drawn as points: the GPU gives each one a small square and the
   fragment shader cuts a round dot out of it. `soft` widens the dot's edge from a pixel to
   its whole radius, for dots that are out of focus. A dot smaller than u_minR is drawn at
   that size but fainter, so it keeps the same amount of light instead of flickering as it
   crosses pixels. */
const VG_DOT_VS = `
attribute vec2 a_pos;
attribute vec2 a_size;
attribute float a_alpha;
attribute vec2 a_ramp;
uniform vec2 u_res;
uniform float u_scale;
uniform float u_minR;
uniform float u_maxR;
varying vec2 v_ramp;
varying float v_alpha;
varying float v_r;
varying float v_edge;
varying float v_box;
void main() {
  float r = a_size.x * u_scale;
  float drawn = clamp(r, u_minR, u_maxR);
  float keep = min(1.0, r / drawn);
  v_alpha = a_alpha * keep * keep;
  v_r = drawn;
  v_edge = 1.0 + a_size.y * drawn;
  v_box = 2.0 * drawn + v_edge + 1.0;
  v_ramp = a_ramp;
  gl_PointSize = v_box;
  vec2 clip = a_pos / u_res * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

const VG_DOT_FS = `
precision mediump float;
uniform sampler2D u_rampTex;
varying vec2 v_ramp;
varying float v_alpha;
varying float v_r;
varying float v_edge;
varying float v_box;
void main() {
  float dist = length(gl_PointCoord - 0.5) * v_box;
  float cover = clamp(0.5 + (v_r - dist) / v_edge, 0.0, 1.0);
  if (cover <= 0.0) {
    discard;
  }
  cover = cover * cover * (3.0 - 2.0 * cover);
  vec2 uv = vec2((clamp(v_ramp.x, 0.0, 1.0) * ${VG_RAMP_W - 1}.0 + 0.5) / ${VG_RAMP_W}.0, (v_ramp.y + 0.5) / ${VG_RAMP_ROWS}.0);
  vec4 c = texture2D(u_rampTex, uv);
  float a = c.a * v_alpha * cover;
  gl_FragColor = vec4(c.rgb * a, a);
}`;

const VG_IMAGE_VS = `
attribute vec2 a_pos;
attribute vec2 a_uv;
attribute float a_alpha;
uniform vec2 u_res;
varying vec2 v_uv;
varying float v_alpha;
void main() {
  v_uv = a_uv;
  v_alpha = a_alpha;
  vec2 clip = a_pos / u_res * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

const VG_IMAGE_FS = `
precision mediump float;
uniform sampler2D u_tex;
varying vec2 v_uv;
varying float v_alpha;
void main() {
  gl_FragColor = texture2D(u_tex, v_uv) * v_alpha;
}`;

// A 9-tap Gaussian blur along u_step (run once across, once down).
const VG_BLUR_FS = `
precision mediump float;
uniform sampler2D u_tex;
uniform vec2 u_step;
varying vec2 v_uv;
varying float v_alpha;
void main() {
  vec4 s = texture2D(u_tex, v_uv) * 0.2270270270;
  s += (texture2D(u_tex, v_uv + u_step * 1.3846153846) + texture2D(u_tex, v_uv - u_step * 1.3846153846)) * 0.3162162162;
  s += (texture2D(u_tex, v_uv + u_step * 3.2307692308) + texture2D(u_tex, v_uv - u_step * 3.2307692308)) * 0.0702702703;
  gl_FragColor = s;
}`;

/* Compile a shader program and look up its attributes and uniforms. */
function vgProgram(gl, vsSrc, fsSrc, attribs, uniforms) {
  const make = (type, src) => {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(sh));
    }
    return sh;
  };
  const p = gl.createProgram();
  gl.attachShader(p, make(gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(p, make(gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(p));
  }
  const prog = { p, a: {}, u: {} };
  for (const n of attribs) {
    prog.a[n] = gl.getAttribLocation(p, n);
  }
  for (const n of uniforms) {
    prog.u[n] = gl.getUniformLocation(p, n);
  }
  return prog;
}

/* A texture for pictures and blur steps: smooth scaling, no repeating. */
function vgTexture(gl) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

/* For the note in Settings: can this browser run the GPU styles? Answered with a throwaway
   low-power context instead of setting the visualizer up (that asks for the fast graphics
   card, which can wake a laptop's second GPU just for opening Settings). */
function vgSupported() {
  if (VG.ok !== null) { return VG.ok; }
  if (VG.probe === undefined) {
    try {
      const gl = document.createElement('canvas').getContext('webgl', { powerPreference: 'low-power' });
      VG.probe = !!gl;
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      VG.probe = false;
    }
  }
  return VG.probe;
}

/* Set WebGL up on the stage's second canvas (first use only). False if it can't run,
   in which case the bars are shown instead. */
function vgReady() {
  if (VG.ok !== null) { return VG.ok; }
  VG.ok = false;
  const c = VG.canvas;
  if (!c) { return false; }
  try {
    const gl = c.getContext('webgl', {
      alpha: false,
      antialias: true,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance'
    });
    if (!gl) { return false; }
    VG.gl = gl;
    VG.shape = vgProgram(gl, VG_SHAPE_VS, VG_SHAPE_FS, ['a_pos', 'a_nrm', 'a_line', 'a_ramp'], ['u_res', 'u_scale', 'u_minHalf', 'u_rampTex']);
    VG.image = vgProgram(gl, VG_IMAGE_VS, VG_IMAGE_FS, ['a_pos', 'a_uv', 'a_alpha'], ['u_res', 'u_tex']);
    VG.blur = vgProgram(gl, VG_IMAGE_VS, VG_BLUR_FS, ['a_pos', 'a_uv', 'a_alpha'], ['u_res', 'u_tex', 'u_step']);
    VG.dot = vgProgram(gl, VG_DOT_VS, VG_DOT_FS, ['a_pos', 'a_size', 'a_alpha', 'a_ramp'], ['u_res', 'u_scale', 'u_minR', 'u_maxR', 'u_rampTex']);
    VG.shapeBuf = gl.createBuffer();
    VG.dotBuf = gl.createBuffer();
    VG.imageBuf = gl.createBuffer();
    // The biggest point the GPU draws (dots are kept under it) and how many vertex
    // inputs it has (all are switched off before each program sets up its own).
    VG.maxPoint = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1] || 64;
    VG.attribs = Math.min(16, gl.getParameter(gl.MAX_VERTEX_ATTRIBS));
    VG.rampTex = vgTexture(gl);
    VG.rampData = new Uint8Array(VG_RAMP_W * VG_RAMP_ROWS * 4);
    VG.bgTex = vgTexture(gl);
    VG.fbo = [0, 1, 2].map(() => ({ tex: vgTexture(gl), fb: gl.createFramebuffer() }));
    VG.bgKey = '';
    VG.small = [0, 0];
    VG.ok = true;
  } catch (e) {
    console.warn('Visualizer styles need WebGL', e);
    VG.ok = false;
  }
  return VG.ok;
}

/* ---------- Scenes: what a style draws this frame ---------- */
function vgScene() {
  vgReady();
  return {
    data: VG.verts || (VG.verts = new Float32Array(VG_FLOATS * 65536)),
    count: 0,          // vertices so far
    dots: VG.dotData || (VG.dotData = new Float32Array(VG_DOT_FLOATS * 256)),
    dotCount: 0,       // dots so far
    batches: [],       // { blend: 'over' | 'add', kind: 'shapes' | 'dots', first, count }
    rows: 0,           // ramp rows used
    joinNext: false
  };
}

/* A gradient row in the ramp texture: stops are [position 0..1, [r, g, b, a]]. */
function vgRow(sc, stops) {
  const row = Math.min(sc.rows, VG_RAMP_ROWS - 1);
  sc.rows++;
  const d = VG.rampData;
  let k = 0;
  for (let x = 0; x < VG_RAMP_W; x++) {
    const t = x / (VG_RAMP_W - 1);
    while (k < stops.length - 2 && t > stops[k + 1][0]) {
      k++;
    }
    const [a, ca] = stops[k];
    const [b, cb] = stops[Math.min(stops.length - 1, k + 1)];
    const f = b > a ? Math.max(0, Math.min(1, (t - a) / (b - a))) : 0;
    const c = vzMix(ca, cb, t <= a ? 0 : f);
    const i = (row * VG_RAMP_W + x) * 4;
    d[i] = c[0];
    d[i + 1] = c[1];
    d[i + 2] = c[2];
    d[i + 3] = Math.round(Math.max(0, Math.min(1, c[3])) * 255);
  }
  return row;
}

/* Start a batch of shapes (lines and bands) or of dots, drawn with one kind of blending
   ('add' = light adds up). A 'soft' batch is drawn out of focus: only blurred, under the
   sharp batches (Crown's reflection and the light on its floor). */
function vgBatch(sc, blend, kind = 'shapes', layer = 'sharp') {
  sc.batches.push({ blend, kind, soft: layer === 'soft', first: kind === 'dots' ? sc.dotCount : sc.count, count: 0 });
  sc.joinNext = false;
}

/* A round dot (in a 'dots' batch): radius in stage pixels, softness 0 (crisp edge) to 1
   (fades over its whole radius, like a light out of focus). */
function vgDot(sc, x, y, r, alpha, soft, s, row) {
  let i = sc.dotCount * VG_DOT_FLOATS;
  if (i + VG_DOT_FLOATS > sc.dots.length) {
    const bigger = new Float32Array(sc.dots.length * 2);
    bigger.set(sc.dots);
    sc.dots = VG.dotData = bigger;
  }
  const d = sc.dots;
  d[i++] = x;
  d[i++] = y;
  d[i++] = r;
  d[i++] = soft;
  d[i++] = alpha;
  d[i++] = s;
  d[i] = row;
  sc.dotCount++;
  sc.batches[sc.batches.length - 1].count++;
}

/* Make room for more vertices. */
function vgRoom(sc, more) {
  const need = (sc.count + more + 4) * VG_FLOATS;
  if (need > sc.data.length) {
    const bigger = new Float32Array(Math.max(need, sc.data.length * 2));
    bigger.set(sc.data);
    sc.data = VG.verts = bigger;
  }
}

function vgVert(sc, x, y, nx, ny, side, half, alpha, s, row) {
  const d = sc.data;
  let i = sc.count * VG_FLOATS;
  d[i++] = x;
  d[i++] = y;
  d[i++] = nx;
  d[i++] = ny;
  d[i++] = side;
  d[i++] = half;
  d[i++] = alpha;
  d[i++] = s;
  d[i] = row;
  sc.count++;
  sc.batches[sc.batches.length - 1].count++;
}

/* Strips in one batch are chained with two repeated vertices (invisible triangles). */
function vgJoin(sc, x, y, nx, ny, side, half, alpha, s, row) {
  if (sc.joinNext) {
    const d = sc.data;
    const last = (sc.count - 1) * VG_FLOATS;
    vgVert(sc, d[last], d[last + 1], d[last + 2], d[last + 3], d[last + 4], d[last + 5], d[last + 6], d[last + 7], d[last + 8]);
    vgVert(sc, x, y, nx, ny, side, half, alpha, s, row);
  }
  sc.joinNext = true;
}

/* A line through pts [x0, y0, x1, y1, …], `half` pixels either side of it. `sAt(x, y)`
   gives a point's position along the color row. `half` is one number for the whole line,
   or one per point (so a line can thin out along its length). A closed line joins its last
   point back to the first, smoothly. */
function vgLine(sc, pts, half, alpha, row, sAt, closed = false) {
  const n = pts.length / 2;
  if (n < 2) { return; }
  const halves = typeof half === 'number' ? null : half;
  const steps = closed ? n + 1 : n;
  vgRoom(sc, steps * 2);
  for (let k = 0; k < steps; k++) {
    const i = k % n;
    const a = closed ? (i + n - 1) % n : Math.max(0, i - 1);
    const b = closed ? (i + 1) % n : Math.min(n - 1, i + 1);
    let tx = pts[b * 2] - pts[a * 2];
    let ty = pts[b * 2 + 1] - pts[a * 2 + 1];
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    const x = pts[i * 2];
    const y = pts[i * 2 + 1];
    const s = sAt(x, y);
    const hw = halves ? halves[i] : half;
    if (k === 0) {
      vgJoin(sc, x, y, -ty, tx, -1, hw, alpha, s, row);
    }
    vgVert(sc, x, y, -ty, tx, -1, hw, alpha, s, row);
    vgVert(sc, x, y, -ty, tx, 1, hw, alpha, s, row);
  }
}

/* A four-sided flat shape (one of Crown's diamonds): corners in order around it, each
   with its position along the color row. */
function vgQuad(sc, x0, y0, s0, x1, y1, s1, x2, y2, s2, x3, y3, s3, alpha, row) {
  vgRoom(sc, 6);
  vgJoin(sc, x0, y0, 0, 0, 0, -1, alpha, s0, row);
  vgVert(sc, x0, y0, 0, 0, 0, -1, alpha, s0, row);
  vgVert(sc, x1, y1, 0, 0, 0, -1, alpha, s1, row);
  vgVert(sc, x3, y3, 0, 0, 0, -1, alpha, s3, row);
  vgVert(sc, x2, y2, 0, 0, 0, -1, alpha, s2, row);
}

/* The alpha steps of a soft glow (strong in the middle, gone at the edge) in one color. */
function vzGlowStops(c, strength = 1) {
  return [[0, vzFade(c, strength)], [0.25, vzFade(c, strength * 0.72)], [0.5, vzFade(c, strength * 0.36)], [0.75, vzFade(c, strength * 0.1)], [1, vzFade(c, 0)]];
}

/* A filled band between two edges given as matching points: top [x, y, …] and bottom
   [x, y, …]. sTop/sBottom give each point's position along the color row. */
function vgBand(sc, top, bottom, alpha, row, sTop, sBottom) {
  const n = top.length / 2;
  vgRoom(sc, n * 2);
  for (let i = 0; i < n; i++) {
    const tx = top[i * 2];
    const ty = top[i * 2 + 1];
    const bx = bottom[i * 2];
    const by = bottom[i * 2 + 1];
    if (i === 0) {
      vgJoin(sc, tx, ty, 0, 0, 0, -1, alpha, sTop(tx, ty), row);
    }
    vgVert(sc, tx, ty, 0, 0, 0, -1, alpha, sTop(tx, ty), row);
    vgVert(sc, bx, by, 0, 0, 0, -1, alpha, sBottom(bx, by), row);
  }
}

/* Switch to a program and point its inputs at a buffer: fields are [name, floats, offset].
   Every input is switched off first, so one left on by another program can't get in the way. */
function vgPointers(prog, buf, stride, fields) {
  const gl = VG.gl;
  gl.useProgram(prog.p);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  for (let i = 0; i < VG.attribs; i++) {
    gl.disableVertexAttribArray(i);
  }
  for (const [name, size, offset] of fields) {
    const loc = prog.a[name];
    if (loc >= 0) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset);
    }
  }
}

/* Draw the scene's batches into whatever is bound, at `scale` target pixels per stage
   pixel. Lines are kept at least minHalf wide and dots minR round (see the shaders).
   `layer` 'sharp' or 'soft' draws only those batches (by default, all of them). */
function vgDrawScene(sc, scale, minHalf, minR, layer = '') {
  const gl = VG.gl;
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, VG.rampTex);
  gl.enable(gl.BLEND);
  let kind = '';
  for (const b of sc.batches) {
    const dots = b.kind === 'dots';
    if (b.count < (dots ? 1 : 3) || (layer && b.soft !== (layer === 'soft'))) { continue; }
    if (b.kind !== kind) {
      kind = b.kind;
      const P = dots ? VG.dot : VG.shape;
      if (dots) {
        vgPointers(P, VG.dotBuf, VG_DOT_FLOATS * 4, [['a_pos', 2, 0], ['a_size', 2, 8], ['a_alpha', 1, 16], ['a_ramp', 2, 20]]);
        gl.uniform1f(P.u.u_minR, minR);
        gl.uniform1f(P.u.u_maxR, Math.max(minR, (VG.maxPoint - 2) / 3));
      } else {
        vgPointers(P, VG.shapeBuf, VG_FLOATS * 4, [['a_pos', 2, 0], ['a_nrm', 2, 8], ['a_line', 3, 16], ['a_ramp', 2, 28]]);
        gl.uniform1f(P.u.u_minHalf, minHalf);
      }
      gl.uniform2f(P.u.u_res, Viz.w, Viz.h);
      gl.uniform1f(P.u.u_scale, scale);
      gl.uniform1i(P.u.u_rampTex, 0);
    }
    gl.blendFunc(gl.ONE, b.blend === 'add' ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(dots ? gl.POINTS : gl.TRIANGLE_STRIP, b.first, b.count);
  }
}

/* Draw a texture onto a rectangle of the target. Corners: [x0, y0, x1, y1] in target
   pixels; uv [u0, v0, u1, v1]; alpha at the top and bottom edges. */
function vgImage(prog, tex, tw, th, rect, uv, alphaTop, alphaBottom) {
  const gl = VG.gl;
  const [x0, y0, x1, y1] = rect;
  const [u0, v0, u1, v1] = uv;
  const q = new Float32Array([
    x0, y0, u0, v0, alphaTop,
    x1, y0, u1, v0, alphaTop,
    x0, y1, u0, v1, alphaBottom,
    x1, y1, u1, v1, alphaBottom
  ]);
  vgPointers(prog, VG.imageBuf, 20, [['a_pos', 2, 0], ['a_uv', 2, 8], ['a_alpha', 1, 16]]);
  gl.bufferData(gl.ARRAY_BUFFER, q, gl.STREAM_DRAW);
  gl.uniform2f(prog.u.u_res, tw, th);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.uniform1i(prog.u.u_tex, 0);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

/* Blur a small framebuffer F in place (T is scratch): a Gaussian of `sigma` small pixels,
   across then down. Wider blurs take a second round. */
function vgBlur(F, T, sigma, sw, sh) {
  const gl = VG.gl;
  gl.disable(gl.BLEND);
  const rounds = sigma > 2.5 ? 2 : 1;
  const stepPx = sigma / (2 * Math.sqrt(rounds));
  for (let r = 0; r < rounds; r++) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb);
    gl.useProgram(VG.blur.p);
    gl.uniform2f(VG.blur.u.u_step, stepPx / sw, 0);
    vgImage(VG.blur, F.tex, sw, sh, [0, 0, sw, sh], [0, 1, 1, 0], 1, 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, F.fb);
    gl.useProgram(VG.blur.p);
    gl.uniform2f(VG.blur.u.u_step, 0, stepPx / sh);
    vgImage(VG.blur, T.tex, sw, sh, [0, 0, sw, sh], [0, 1, 1, 0], 1, 1);
  }
}

/* Render a style's scene: background, the out-of-focus layer, reflection and glow from
   small blurred copies, then the sharp shapes. Textures are stored bottom-up, so v = 1 is
   the top edge. */
function vgRender(style, sc, { reflectAt = 0, reflectAlpha = 0, reflectDepth = 0, glow = 0.8, blur = 6, softBlur = 10 } = {}) {
  const gl = VG.gl;
  const { w, h, dpr } = Viz;
  const dark = Viz.colors.dark;
  // Size the drawing surface (vizPace may be running it below full resolution).
  const cw = Math.max(1, Math.round(w * VG.scale));
  const ch = Math.max(1, Math.round(h * VG.scale));
  if (VG.canvas.width !== cw || VG.canvas.height !== ch) {
    VG.canvas.width = cw;
    VG.canvas.height = ch;
  }
  // This frame's colors and shapes.
  gl.bindTexture(gl.TEXTURE_2D, VG.rampTex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, VG_RAMP_W, VG_RAMP_ROWS, 0, gl.RGBA, gl.UNSIGNED_BYTE, VG.rampData);
  gl.bindBuffer(gl.ARRAY_BUFFER, VG.shapeBuf);
  gl.bufferData(gl.ARRAY_BUFFER, sc.data.subarray(0, sc.count * VG_FLOATS), gl.STREAM_DRAW);
  if (sc.dotCount) {
    gl.bindBuffer(gl.ARRAY_BUFFER, VG.dotBuf);
    gl.bufferData(gl.ARRAY_BUFFER, sc.dots.subarray(0, sc.dotCount * VG_DOT_FLOATS), gl.STREAM_DRAW);
  }
  // The background picture, re-sent only after it's repainted.
  const [bg, fresh] = vzBackground(style);
  if (fresh || VG.bgKey !== Viz.bgKey) {
    VG.bgKey = Viz.bgKey;
    gl.bindTexture(gl.TEXTURE_2D, VG.bgTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bg);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }
  // Glow is light added on top, so it only makes sense on the dark background.
  const glowing = dark && glow > 0;
  const soft = sc.batches.some(b => b.soft && b.count);
  const [A, B, C] = VG.fbo;
  if (reflectAt || glowing || soft) {
    const sw = Math.max(1, Math.round(w / 4));
    const sh = Math.max(1, Math.round(h / 4));
    if (VG.small[0] !== sw || VG.small[1] !== sh) {
      VG.small = [sw, sh];
      for (const f of VG.fbo) {
        gl.bindTexture(gl.TEXTURE_2D, f.tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, sw, sh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, f.fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, f.tex, 0);
      }
    }
    // The out-of-focus shapes on their own, a quarter size, blurred into C.
    if (soft) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, C.fb);
      gl.viewport(0, 0, sw, sh);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      vgDrawScene(sc, sw / w, 0.6, 0.6, 'soft');
      vgBlur(C, B, Math.max(0.5, softBlur * dpr / 4), sw, sh);
    }
    // All the shapes, a quarter size (thin lines are kept at least a pixel wide), blurred
    // into A for the glow and reflection.
    if (reflectAt || glowing) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, A.fb);
      gl.viewport(0, 0, sw, sh);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      vgDrawScene(sc, sw / w, 0.6, 0.6);
      vgBlur(A, B, Math.max(0.5, blur * dpr / 4), sw, sh);
    }
  }
  // The stage.
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, cw, ch);
  gl.disable(gl.BLEND);
  vgImage(VG.image, VG.bgTex, cw, ch, [0, 0, cw, ch], [0, 1, 1, 0], 1, 1);
  gl.enable(gl.BLEND);
  if (soft) {
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    vgImage(VG.image, C.tex, cw, ch, [0, 0, cw, ch], [0, 1, 1, 0], 1, 1);
  }
  if (reflectAt) {
    // Everything above the floor, flipped below it and fading out `reflectDepth` below.
    const bottom = Math.min(h, reflectAt + reflectDepth);
    const reach = bottom - reflectAt;
    const alpha = dark ? reflectAlpha : reflectAlpha * 0.75;
    const k = cw / w;
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    vgImage(VG.image, A.tex, cw, ch, [0, reflectAt * k, cw, bottom * k],
      [0, 1 - reflectAt / h, 1, 1 - Math.max(0, reflectAt - reach) / h],
      alpha, alpha * (1 - reach / reflectDepth));
  }
  if (glowing) {
    gl.blendFunc(gl.ONE, gl.ONE);
    vgImage(VG.image, A.tex, cw, ch, [0, 0, cw, ch], [0, 1, 1, 0], glow, glow);
  }
  vgDrawScene(sc, cw / w, 0.5, 0.5, 'sharp');
}

/* Keep the motion smooth: if frames keep taking longer than ~24 ms (under ~40 fps), draw
   at a lower resolution (down to 60 %). Called once per animation frame with the time
   since the last one. */
function vizPace(ms) {
  if (ms > 100) {
    return; // a pause (tab hidden, window moved), not a slow frame
  }
  VG.frameMs = VG.frameMs ? VG.frameMs * 0.95 + ms * 0.05 : ms;
  if (VG.settle > 0) {
    VG.settle--;
    return;
  }
  if (VG.frameMs > 24 && VG.scale > 0.6) {
    VG.scale = Math.max(0.6, VG.scale - 0.15);
    VG.settle = 60;
    VG.frameMs = 0;
  }
}

/* =============================================================================
   JS-16  VISUALIZER: THE STYLES
   Horizon, Terrain, Halo and Crown, then VIZ_DRAW (style id → function).
   ============================================================================= */

/* ---------- Horizon: spectra stacked into the distance over a glossy floor ---------- */
function vzHorizon() {
  const { w, h, dpr } = Viz;
  const R = Viz.colors.rgb;
  const dark = Viz.colors.dark;
  const sc = vgScene();
  const floorY = h * 0.66;
  const slots = 34;          // how many lines deep the stack goes
  const rows = vzRows(slots);
  const left = w * 0.08;
  const right = w * 0.92;
  const amp = h * 0.32;
  // Older lines shrink toward a vanishing point up and to the right, so the stack
  // reads as depth: each line is the sound a moment earlier, a little further away.
  const vpX = w * 0.66;
  const vpY = floorY - h * 0.9;
  // As many points per line as the canvas version had (about one per 7 pixels), smoothed
  // the same way, so the peaks keep their shape.
  const P = Math.max(40, Math.min(140, Math.round(w / (7 * dpr))));
  // One color ramp for every line: the higher a point (the louder), the warmer.
  const lineRow = vgRow(sc, [[0, R.mid], [0.42, R.high], [0.78, R.top], [1, R.peak]]);
  const rampH = amp * 0.8 + h * 0.1;
  const byHeight = (x, y) => (floorY - y) / rampH;
  // A see-through sheet under every third line: stacked, they read as a glowing curtain
  // that melts into the dark at both ends.
  const sheetCol = dark ? R.high : R.mid;
  const sheetRow = vgRow(sc, [[0, vzFade(sheetCol, 0)], [0.08, sheetCol], [0.9, sheetCol], [1, vzFade(sheetCol, 0.2)]]);
  const byX = (x) => (x - left) / (right - left);
  const shapes = [];
  // Back to front, so the newest line is drawn on top.
  for (let k = rows.length - 1; k >= 0; k--) {
    const { data, depth, id } = rows[k];
    const z = depth / slots;              // 0 = now (front), 1 = the back of the stack
    const near = 1 - z;
    const scale = 1 - z * 0.22;
    const fade = Math.min(1, slots - depth); // the last line fades out instead of vanishing
    const us = [];
    const vs = [];
    for (let i = 0; i <= P; i++) {
      const u = i / P;
      us.push(left + (right - left) * u);
      vs.push(floorY - amp * vzTaper(u, 0.05) * Math.pow(vzAt(data, u), 1.15));
    }
    const [xs, ys] = vzSmooth(us, vs, 3);
    const pts = new Float32Array(xs.length * 2);
    for (let i = 0; i < xs.length; i++) {
      pts[i * 2] = vpX + (xs[i] - vpX) * scale;
      pts[i * 2 + 1] = vpY + (ys[i] - vpY) * scale;
    }
    shapes.push({
      pts,
      sheet: id % 3 === 0 || id === -1,
      base: vpY + (floorY - vpY) * scale,
      sheetAlpha: (dark ? 0.1 : 0.13) * (0.4 + 0.6 * near) * fade,
      alpha: (0.12 + 0.88 * Math.pow(near, 1.6)) * fade,
      half: (0.8 + 0.9 * near) * dpr / 2
    });
  }
  vgBatch(sc, 'over');
  for (const shape of shapes) {
    if (shape.sheet) {
      const floor = new Float32Array(shape.pts.length);
      for (let i = 0; i < shape.pts.length; i += 2) {
        floor[i] = shape.pts[i];
        floor[i + 1] = shape.base;
      }
      vgBand(sc, shape.pts, floor, shape.sheetAlpha, sheetRow, byX, byX);
    }
  }
  vgBatch(sc, dark ? 'add' : 'over');
  for (const shape of shapes) {
    vgLine(sc, shape.pts, shape.half, shape.alpha, lineRow, byHeight);
  }
  // The horizon: a thin line of light along the floor.
  const hzRow = vgRow(sc, [[0, vzFade(R.mid, 0)], [0.2, vzFade(R.mid, 0.55)], [0.8, vzFade(R.mid, 0.55)], [1, vzFade(R.mid, 0)]]);
  const x0 = left - w * 0.04;
  const x1 = right + w * 0.04;
  const hzX = (x) => (x - x0) / (x1 - x0);
  vgBand(sc, [x0, floorY, x1, floorY], [x0, floorY + Math.max(1, dpr), x1, floorY + Math.max(1, dpr)], 1, hzRow, hzX, hzX);
  vgRender('horizon', sc, { reflectAt: floorY + dpr, reflectAlpha: 0.42, reflectDepth: h * 0.3, glow: 0.85, blur: 7 });
}

/* ---------- Terrain: the last two seconds as a landscape curving away ---------- */
function vzTerrain() {
  const { w, dpr } = Viz;
  const R = Viz.colors.rgb;
  const dark = Viz.colors.dark;
  const sc = vgScene();
  // The live sound is the nearest row of hills; every other saved spectrum stands behind it.
  const slots = 18;
  const rows = vzRows(slots, 2);
  const { project, span, z0, dz, maxH } = vzTerrainView();
  // As many points per row as the canvas version had, smoothed the same way.
  const P = Math.max(24, Math.min(80, Math.round(w / (15 * dpr))));
  // Far rows fade into this: the night sky in the dark theme, a soft tint in the light one.
  const haze = dark ? vzMix(R.low, R.bg, 0.55) : vzMix(R.mid, R.bg, 0.45);
  vgBatch(sc, 'over');
  // Rows from the back to the front, so nearer hills hide the ones behind them.
  for (let k = rows.length - 1; k >= 0; k--) {
    const { data, depth } = rows[k];
    // A silent row would only be a stray line along the ground, so it's left out
    // (with no sound at all, the scene is just the floor and the stars).
    if (Math.max(...data) < 0.004) { continue; }
    const near = 1 - depth / slots;
    const fog = Math.pow(1 - near, 1.3) * (dark ? 0.72 : 0.6);
    const Z = z0 + dz * depth;
    // The hills rise from a little under the row's average level: in a song that's loud
    // across the whole range, the parts that aren't standing out sink into valleys, so
    // the row stays a range of mountains you can see past, not a solid wall.
    const floor = Math.max(0, vzRange(data, 0, 1) - 0.15);
    const Xs = [];
    const Hs = [];
    for (let i = 0; i <= P; i++) {
      const u = i / P;
      // Neighbouring bands are blended so the hills come out rounded, not spiky.
      let level = 0;
      for (let s = -2; s <= 2; s++) {
        level += vzAt(data, u + s / 150) * (3 - Math.abs(s)) / 9;
      }
      const rise = Math.max(0, (level - floor) / (1 - floor));
      Xs.push((u - 0.5) * span);
      Hs.push(maxH * Math.pow(rise, 1.15) * vzTaper(u, 0.035));
    }
    // The hill line is smoothed, then each point is placed in the scene with the ground
    // right below it, so the wall fills down to the floor.
    const [sx, sh] = vzSmooth(Xs, Hs, 5);
    const top = new Float32Array(sx.length * 2);
    const bottom = new Float32Array(sx.length * 2);
    for (let i = 0; i < sx.length; i++) {
      const [tx, ty] = project(sx[i], sh[i], Z);
      const [bx, by] = project(sx[i], 0, Z);
      top[i * 2] = tx;
      top[i * 2 + 1] = ty;
      bottom[i * 2] = bx;
      bottom[i * 2 + 1] = by;
    }
    // Colored by height, measured at the middle of the row: the ramp's deepest color at
    // the foot, rising through it to the brightest at the tallest peaks. Nearer hills
    // look taller on screen, so they run hotter; older rows cool down to the "high"
    // color and fade into the distance.
    const [, footY] = project(0, 0, Z);
    const [, peakY] = project(0, maxH * (0.72 + 0.2 * (1 - near)), Z);
    const hot = Math.pow(near, 1.2);
    const stops = dark
      ? [[0, R.low], [0.3, R.mid], [0.6, R.high], [0.86, vzMix(R.high, R.top, hot)], [1, vzMix(R.high, R.peak, hot)]]
      : [[0, R.low], [0.3, R.mid], [0.62, R.high], [1, vzMix(R.high, R.top, hot)]];
    const wallRow = vgRow(sc, stops.map(([at, col]) => [at, vzMix(col, haze, fog)]));
    const byHeight = (x, y) => (footY - y) / (footY - peakY);
    // The row at the back fades out as it leaves, instead of vanishing at once.
    const alpha = Math.min(1, slots - depth);
    // The ground from this row back to the next, in the color of the hills' feet: where
    // a valley dips to the floor you see ground between the rows, not a hole through to
    // the floor (which shows pale in the light theme).
    const behind = new Float32Array(sx.length * 2);
    for (let i = 0; i < sx.length; i++) {
      const [gx, gy] = project(sx[i], 0, Z + dz);
      behind[i * 2] = gx;
      behind[i * 2 + 1] = gy;
    }
    vgBand(sc, behind, bottom, alpha, wallRow, () => 0, () => 0);
    vgBand(sc, top, bottom, alpha, wallRow, byHeight, byHeight);
    // Faint facets down the faces of the nearer hills, and a bright ridge on top.
    if (near > 0.4) {
      const facetRow = vgRow(sc, [[0, vzFade(dark ? R.peak : R.bg, 0.1 * near)], [1, vzFade(dark ? R.peak : R.bg, 0.1 * near)]]);
      for (let i = 0; i <= P; i++) {
        const [fx, fy] = project(Xs[i], Hs[i], Z);
        const [gx, gy] = project(Xs[i], 0, Z);
        vgLine(sc, [fx, fy, gx, gy], Math.max(0.5, 0.3 * dpr), alpha, facetRow, () => 0);
      }
    }
    const peakCol = vzMix(vzMix(R.high, dark ? R.top : R.high, hot), haze, fog);
    const ridgeCol = vzFade(dark ? vzMix(peakCol, R.peak, 0.35) : vzMix(peakCol, R.low, 0.3), 0.35 + 0.4 * near);
    const ridgeRow = vgRow(sc, [[0, ridgeCol], [1, ridgeCol]]);
    vgLine(sc, top, (0.5 + near * 0.6) * dpr / 2, alpha, ridgeRow, () => 0);
  }
  vgRender('terrain', sc, { glow: 0.5, blur: 8 });
}

/* ---------- Halo: bars standing out from a ring ----------
   The ring breathes with the bass and the bars follow the sound, both through smoothers
   that keep their state from frame to frame (vzHaloState): the ring swells quickly on a
   kick and settles back gently, and each bar shoots up with the music and falls back at
   a steady speed instead of snapping to every flicker of the analyser. The number of bars
   depends only on the stage size, so the bars never jump to new places on a kick. */
const vzHaloState = {
  t: -1,                         // Viz.t at the last frame drawn
  bass: 0,                       // the smoothed bass (0..1)
  bars: new Float32Array(0)      // each bar's smoothed level (0..1)
};

function vzHalo() {
  const { w, h, dpr } = Viz;
  const R = Viz.colors.rgb;
  const dark = Viz.colors.dark;
  const sc = vgScene();
  const m = Math.min(w, h);
  const cx = w / 2;
  const cy = h / 2;
  const rest = m * 0.21;
  const N = Math.max(40, Math.min(112, 2 * Math.round(Math.PI * rest / (13 * dpr))));
  const half = N / 2;
  // Each bar's level now: mirrored around the ring (lows at the top, highs at the
  // bottom); the right half shows the sound from a moment ago, so the two sides never
  // quite match.
  const target = i => {
    const onRight = i < half;
    const u = onRight ? i / half : (N - i) / half;
    return vzAt(onRight ? Viz.liftEcho : Viz.lift, u * 0.94);
  };
  let bass = 0;
  for (let i = 0; i < 8; i++) {
    bass += Viz.lift[i] / 8;
  }
  // Time since the last frame. After a gap (first frame, another style was on, the
  // stage was hidden) or a new bar count, start from the sound as it is now.
  const st = vzHaloState;
  const dt = Viz.t - st.t;
  st.t = Viz.t;
  if (st.bars.length !== N || dt < 0 || dt > 0.25) {
    st.bars = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      st.bars[i] = target(i);
    }
    st.bass = bass;
  } else {
    // The ring: swells over about 50 ms, settles back over about 200 ms.
    st.bass += (bass - st.bass) * (1 - Math.exp(-dt * (bass > st.bass ? 20 : 5)));
    // The bars: rise over about 25 ms, fall at most 3 lengths a second (a full bar is
    // down in a third of a second, between beats).
    const rise = 1 - Math.exp(-dt * 40);
    for (let i = 0; i < N; i++) {
      const v = target(i);
      const was = st.bars[i];
      st.bars[i] = v > was ? was + (v - was) * rise : Math.max(v, was - dt * 3);
    }
  }
  const ring = rest * (1 + st.bass * 0.05);
  const bw = 2 * Math.PI * ring / N * 0.74 / 2;
  const maxL = m * 0.25;
  const minL = m * 0.012;
  const spin = Viz.t * 0.05;
  // Bright where a bar leaves the ring, deepening toward its tip.
  const barRow = vgRow(sc, [[0, vzMix(R.high, R.peak, dark ? 0.22 : 0)], [0.45, vzMix(R.high, R.mid, 0.5)], [1, dark ? vzMix(R.mid, R.low, 0.6) : R.low]]);
  vgBatch(sc, 'over');
  for (let i = 0; i < N; i++) {
    const len = minL + maxL * Math.pow(st.bars[i], 1.2);
    const ang = spin + i / N * Math.PI * 2;
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    // A bar pointing up from the ring, turned into place around the center.
    const at = (x, y) => [cx + cos * x - sin * y, cy + sin * x + cos * y];
    const [ax, ay] = at(-bw, -ring);
    const [bx, by] = at(bw, -ring);
    const [tx0, ty0] = at(-bw, -ring - len);
    const [tx1, ty1] = at(bw, -ring - len);
    vgBand(sc, [ax, ay, bx, by], [tx0, ty0, tx1, ty1], 1, barRow, () => 0, () => 1);
  }
  vgRender('halo', sc, { glow: 0.5, blur: 8 });
}

/* ---------- Crown: a ring of glowing spikes floating over a dark mirror floor ----------
   A ring of thin glowing diamonds floats, tipped toward you and turning slowly, a little
   above a dark glassy floor that mirrors it. Each diamond stands up from the ring as far
   as its slice of the range is loud, so the loud parts rise as clusters of tall spikes,
   white-hot in the middle, and quiet parts shrink back to a dotted ring. The range runs
   twice around the ring (bass, then highs, then back again: bass on opposite sides), the
   second half showing the sound a moment earlier, so the two sides never quite match.
   Every kick drum sends ripples out across the floor, and the light the ring throws on
   the floor swells with the music. */
const vzCrownBands = {
  live: new Float32Array(VIZ_SPEC_BANDS),
  echo: new Float32Array(VIZ_SPEC_BANDS)
};

// Specks of light drifting up through the ring's glow: where each one rises (angle and
// distance from the middle, in ring-sizes), when, how fast and how big.
const VZ_CROWN_MOTES = (() => {
  const rnd = vzRandom(23);
  const list = [];
  for (let i = 0; i < 44; i++) {
    list.push({
      a: rnd() * Math.PI * 2,
      d: 0.35 + Math.sqrt(rnd()) * 1.15,
      phase: rnd(),
      speed: 0.06 + rnd() * 0.07,
      size: rnd()
    });
  }
  return list;
})();

function vzCrown() {
  const { w, h, dpr } = Viz;
  const R = Viz.colors.rgb;
  const dark = Viz.colors.dark;
  const sc = vgScene();
  const m = Math.min(w, h);
  const cx = w * 0.5;
  const cy = h * 0.4;
  const N = 88;
  const radius = m * 0.3;
  // Seen from about 30° above the ring and four ring-sizes away.
  const tilt = 0.52;
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);
  const eye = 4;
  const turn = Viz.t * 0.12;
  // The floor lies half a ring-size below the ring, which bobs gently as if floating.
  const floor = -0.5;
  const hover = 0.03 * Math.sin(Viz.t * 0.9);
  // A point at angle a (0 = nearest you), d ring-sizes out from the middle and y up →
  // [screen x, screen y, how much bigger it looks for being near].
  const place = (a, y, d = 1) => {
    const X = Math.sin(a) * d;
    const Z = -Math.cos(a) * d;
    const k = eye / (eye + Z * cosT - y * sinT);
    return [cx + X * radius * k, cy - (y * cosT + Z * sinT) * radius * k, k];
  };
  // A color row for each eighth of the range: the accent's bright color at the bass,
  // turning toward its main color at the highs. Each diamond is hot in the middle
  // (white-hot when it's loud) and fades to its tips.
  const shades = 8;
  const rows = [];
  for (let j = 0; j < shades; j++) {
    const base = vzMix(R.high, R.mid, j / (shades - 1) * 0.7);
    rows.push(vgRow(sc, dark
      ? [[0, vzFade(base, 0.12)], [0.5, base], [0.8, vzMix(base, R.peak, 0.5)], [1, R.peak]]
      : [[0, vzFade(vzMix(base, R.low, 0.2), 0.3)], [0.5, vzMix(base, R.low, 0.25)], [1, vzMix(base, R.low, 0.6)]]));
  }
  // Blurred over a few bands, so neighbouring diamonds rise together in clusters.
  const live = vzBlurBands(Viz.lift, 4, vzCrownBands.live);
  const echo = vzBlurBands(Viz.liftEcho, 4, vzCrownBands.echo);
  // Only the parts louder than the rest of the music right now rise: a diamond stays a
  // dot until its level passes the average (and a quarter of the song's range), and the
  // loudest stand taller than the ring is wide. Measured against the average, so a song
  // that's loud everywhere still shows clusters, not a solid wall.
  const riseFrom = src => Math.max(0.25, vzRange(src, 0, 0.94));
  const liveFrom = riseFrom(live);
  const echoFrom = riseFrom(echo);
  const items = [];
  for (let i = 0; i < N; i++) {
    const a = i / N * Math.PI * 2 + turn;
    // Twice around the range: bass at 0° and 180° (of the ring itself), highs at 90° and
    // 270°; the second half reads the slower echo.
    const f = i / N * 2;
    const u = 1 - Math.abs((f % 1) * 2 - 1);
    const level = vzAt(f < 1 ? live : echo, u * 0.94);
    const from = f < 1 ? liveFrom : echoFrom;
    const g = Math.max(0, Math.min(1, (level - from) / Math.max(0.2, (1 - from) * 0.8)));
    const tall = 0.045 + 1.15 * g * g * (3 - 2 * g);
    items.push({ a, level, tall, depth: -Math.cos(a), row: rows[Math.round(u * (shades - 1))] });
  }
  // From the back of the ring to the front, so nearer diamonds cover the ones behind.
  items.sort((p, q) => q.depth - p.depth);
  // One diamond, or its reflection: the same shape mirrored in the floor.
  const diamond = (it, alpha, mirror) => {
    const y = v => mirror ? 2 * floor - hover - v : hover + v;
    const [tx, ty] = place(it.a, y(it.tall * 0.62));
    const [bx, by] = place(it.a, y(-it.tall * 0.38));
    const [mx, my, k] = place(it.a, y(it.tall * 0.12));
    const half = Math.PI / N * 0.5 * radius * k;
    const core = 0.5 + 0.5 * Math.min(1, it.level * 1.15);
    vgQuad(sc, tx, ty, 0, mx + half, my, core, bx, by, 0, mx - half, my, core, alpha, it.row);
  };
  // The back of the ring is a little dimmer, as if further away.
  const nearness = it => (dark ? 0.95 : 1) * (0.55 + 0.45 * (1 - (it.depth + 1) / 2));
  // Out of focus, under everything: the ring's light on the floor (a soft pool that
  // swells with the music) and the ring mirrored in the floor.
  vgBatch(sc, dark ? 'add' : 'over', 'shapes', 'soft');
  const loud = vzRange(Viz.lift, 0, 0.6);
  const poolRow = vgRow(sc, vzGlowStops(dark ? vzMix(R.mid, R.high, 0.3) : R.mid, 1));
  const steps = 64;
  const rim = new Float32Array((steps + 1) * 2);
  const mid = new Float32Array((steps + 1) * 2);
  const [fx, fy] = place(0, floor, 0);
  for (let j = 0; j <= steps; j++) {
    const [x, y] = place(j / steps * Math.PI * 2, floor, 1.45);
    rim[j * 2] = x;
    rim[j * 2 + 1] = y;
    mid[j * 2] = fx;
    mid[j * 2 + 1] = fy;
  }
  vgBand(sc, mid, rim, (dark ? 0.32 : 0.16) * (0.35 + 0.65 * loud), poolRow, () => 0, () => 1);
  for (const it of items) {
    diamond(it, nearness(it) * (dark ? 0.42 : 0.26), true);
  }
  // Ripples on the floor: one for each moment of the last two seconds when the bass
  // jumped (a kick drum), spreading out from under the ring and fading as it goes. A
  // kick shows as a few rings close together, like a real ripple.
  vgBatch(sc, dark ? 'add' : 'over');
  const bass = vzTrack(0, 0.08);
  const rippleColor = dark ? vzMix(R.mid, R.high, 0.5) : R.mid;
  const rippleRow = vgRow(sc, [[0, rippleColor], [1, rippleColor]]);
  const around = 96;
  const pts = new Float32Array(around * 2);
  const halves = new Float32Array(around);
  const wide = new Float32Array(around);
  for (let k = 1; k + 2 < bass.length; k++) {
    const jump = bass[k] - bass[k + 2];
    if (jump < 0.15) { continue; }
    const age = Viz.histAcc + (k - 1) * VIZ_HISTORY_STEP;
    const strength = Math.min(1, (jump - 0.15) / 0.3);
    const fade = Math.min(1, age / 0.15) * Math.pow(Math.max(0, 1 - age / 2), 1.5);
    const reach = 1.02 + age * 0.9;
    for (let j = 0; j < around; j++) {
      const [x, y, kk] = place(j / around * Math.PI * 2, floor, reach);
      pts[j * 2] = x;
      pts[j * 2 + 1] = y;
      // Thinner further away.
      halves[j] = 0.55 * dpr * kk;
      wide[j] = 4 * dpr * kk;
    }
    const alpha = (dark ? 0.5 : 0.4) * strength * fade;
    // A thin bright crest, with a soft swell of light either side of it.
    vgLine(sc, pts, halves, alpha, rippleRow, () => 0.5, true);
    vgBatch(sc, dark ? 'add' : 'over', 'shapes', 'soft');
    vgLine(sc, pts, wide, alpha * 0.28, rippleRow, () => 0.5, true);
    vgBatch(sc, dark ? 'add' : 'over');
  }
  // The specks: each rises from the floor to a little above the ring, fading in and out
  // on the way, brighter when the music is loud.
  vgBatch(sc, dark ? 'add' : 'over', 'dots');
  // Warm sparks of light in the dark theme; on the light background (where the warm
  // color is a dull brown) small flecks of the accent's bright color instead.
  const speckRow = vgRow(sc, dark
    ? [[0, vzMix(R.top, R.peak, 0.5)], [1, vzMix(R.top, R.peak, 0.2)]]
    : [[0, R.high], [1, vzMix(R.high, R.low, 0.3)]]);
  for (const mo of VZ_CROWN_MOTES) {
    const p = (mo.phase + Viz.t * mo.speed) % 1;
    const [x, y, k] = place(mo.a + turn * 0.5, floor + p * 1.2, mo.d);
    const alpha = Math.pow(Math.sin(p * Math.PI), 1.5) * (0.3 + 0.6 * loud) * (dark ? 0.85 : 0.6);
    vgDot(sc, x, y, (1.3 + 1.4 * mo.size) * dpr * k, alpha, 0.8, mo.size, speckRow);
  }
  vgBatch(sc, dark ? 'add' : 'over');
  for (const it of items) {
    diamond(it, nearness(it), false);
  }
  vgRender('crown', sc, { glow: 1, blur: 9, softBlur: 6 });
}

const VIZ_DRAW = {
  horizon: vzHorizon,
  terrain: vzTerrain,
  halo: vzHalo,
  crown: vzCrown
};

/* The WebGL layer: a second canvas on the stage, shown instead of the bars' canvas while
   one of these styles is on. If the graphics card resets, the bars stand in until it's back. */
{
  VG.canvas = document.createElement('canvas');
  VG.canvas.id = 'vizGL';
  VG.canvas.hidden = true;
  Viz.canvas.after(VG.canvas);
  VG.canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    VG.ok = false;
    if (Viz.shown) {
      vizDraw();
    }
  });
  VG.canvas.addEventListener('webglcontextrestored', () => {
    VG.ok = null;
    VG.small = [0, 0];
    if (Viz.shown) {
      vizDraw();
      vizKick();
    }
  });
}

/* =============================================================================
   JS-17  DOWNLOADS
   Songs saved in the Music folder through server.py (Settings → Downloads), their download
   buttons, auto-save after the third play, and playing a saved copy.
   ============================================================================= */

/* server.py saves a song's audio (M4A, straight from YouTube) into the
   Music folder with yt-dlp and lists it in Music/muse-downloads.json. A saved
   song plays from that file like a local file: it starts instantly and gets the
   visualizer. The "Watch the video" button switches back to YouTube for that play.
   Songs downloaded from a playlist go in a folder named after it (Music/Road Trip/…),
   with a copy in each playlist's folder when a song is in several; a saved song's
   "copies" map playlist id ("" = straight in Music) -> file. */
const DL_MIN = 7; // server.py version with playlist folders
const DL = {
  helper: 0,
  ready: false,
  version: '',
  deno: false,
  install: {},
  items: new Map(),  // track key -> saved song
  itemsVer: null,    // the server's version of that list (it's only sent again when it changes)
  fails: 0,          // checks in a row that didn't reach the server
  folders: {},       // playlist id -> its folder's name in Music
  byVid: new Map(),  // YouTube id -> saved song
  queue: [],
  hold: null,        // { until, why }: downloads paused for YouTube's hourly limit
  size: 0,
  sig: null,
  busy: false,
  seen: null,        // finished job ids already reported
  pending: new Set(), // track keys queued or downloading
  pendingIn: new Set(), // "track key|playlist id" for those going into a playlist's folder
  poll: 0
};

S.plays = store.get('playCounts', {});
const playsNew = new Map(); // track key -> plays in this window not saved yet (see savePlaysNow)

/* ---------- Asking server.py ---------- */
/* When the Muse server is missing or too old for something (`what`: "downloads", "this"). */
const serverRestartMsg = what => `The Muse server needs a restart for ${what}. Close Muse and the Muse Server window, then open it with start.bat again.`;

async function dlApi(path, body) {
  const r = await fetch(path, body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    : { cache: 'no-store' });
  const d = /json/.test(r.headers.get('content-type') || '') ? await r.json().catch(() => null) : null;
  if (!r.ok || !d) {
    throw new Error(d?.error || serverRestartMsg('downloads'));
  }
  return d;
}

const dlActive = j => j.state === 'queued' || j.state === 'working';
const dlBusyCount = () => DL.queue.filter(dlActive).length;

async function dlRefresh() {
  clearTimeout(DL.poll);
  let d;
  try {
    // The saved-songs list only comes back when it changed since the copy held here.
    d = await dlApi('/api/dl' + (DL.itemsVer != null ? '?have=' + encodeURIComponent(DL.itemsVer) : ''));
  } catch {
    // One missed check (the server busy for a moment) doesn't mean downloads are gone:
    // check again, less and less often, and only give up on saved copies after three misses.
    DL.fails++;
    if (DL.fails >= 3) {
      DL.helper = 0;
    }
    dlPaintStatus();
    DL.poll = setTimeout(dlRefresh, Math.min(60000, 2000 * 2 ** DL.fails));
    return;
  }
  DL.fails = 0;
  const was = DL.busy;
  Object.assign(DL, {
    helper: d.helper || 0,
    ready: !!d.ready,
    version: d.version || '',
    deno: !!d.deno,
    install: d.install || {},
    queue: d.queue || [],
    hold: d.hold || null,
    size: d.size || 0,
    folders: d.folders || {}
  });
  if (Array.isArray(d.items)) {
    DL.itemsVer = d.itemsVer ?? null;
    DL.items = new Map(d.items.map(i => [i.key, i]));
    DL.byVid = new Map();
    for (const i of d.items) {
      if (i.videoId) {
        DL.byVid.set(i.videoId, i);
      }
      if (i.ytId) {
        DL.byVid.set(i.ytId, i);
      }
    }
  }
  DL.busy = !!DL.install.running || DL.queue.some(dlActive);
  DL.pending = new Set(DL.queue.filter(dlActive).map(j => j.key));
  DL.pendingIn = new Set(DL.queue.filter(dlActive).map(j => `${j.key}|${j.pl || ''}`));
  refreshDlMarks();
  const sig = [...DL.items.values()].map(i => i.key + ':' + Object.keys(i.copies || {}).join(',')).join('\n');
  if (sig !== DL.sig) {
    DL.sig = sig;
    const b = $('[data-op="dl"]');
    if (b && S.view === 'playlist') {
      const p = getPl(S.arg);
      b.outerHTML = dlButtonHTML('pl', p?.tracks || [], p);
    } else if (b && S.view === 'album') {
      b.outerHTML = dlButtonHTML('alb', $('#view')._albumTracks || []);
    } else if (b && S.view === 'liked') {
      b.outerHTML = dlButtonHTML('liked', S.liked, LIKED_PL);
    }
    renderPanel(true);
  }
  // A batch just finished: say how the songs you asked for went (auto saves stay quiet).
  const finished = DL.queue.filter(j => !dlActive(j));
  if (!DL.seen) {
    DL.seen = new Set(finished.map(j => j.id));
  }
  if (was && !DL.busy) {
    const fresh = finished.filter(j => !DL.seen.has(j.id) && !j.auto);
    finished.forEach(j => DL.seen.add(j.id));
    const ok = fresh.filter(j => j.state === 'done').length;
    const bad = fresh.filter(j => j.state === 'error').length;
    if (ok || bad) {
      toast(`Saved ${plural(ok, 'song')} to your Music folder${bad ? ` · ${bad} couldn’t be downloaded (see Settings → Downloads)` : ''}`, 6000);
    }
    if (!DL.install.running && DL.install.message && DL.install.ok !== null && S.view !== 'settings') {
      toast(DL.install.message, 6000);
    }
  }
  dlPaintStatus();
  renderSide();
  if (DL.busy) {
    // Every second and a half while downloading; less often while Muse isn't on screen.
    DL.poll = setTimeout(dlRefresh, document.hidden ? 10000 : 1500);
  }
}

/* ---------- Which songs are saved ---------- */
/* The saved copy of a track, if there is one. */
function dlFor(t) {
  if (!t || isLocal(t) || DL.helper < DL_MIN) { return null; }
  return DL.items.get(trackKey(t)) || (t.ytId && DL.byVid.get(t.ytId)) || null;
}

/* Saved where this list keeps it: in the playlist's own folder, or anywhere when there's no playlist. */
function dlSavedIn(t, playlist = null) {
  const saved = dlFor(t);
  return saved && (!playlist || saved.copies?.[playlist.id]) ? saved : null;
}

const dlPending = (t, playlist = null) => playlist
  ? DL.pendingIn.has(`${trackKey(t)}|${playlist.id}`)
  : DL.pending.has(trackKey(t));

/* The playlist a list of songs belongs to (its downloads go in that playlist's folder), if any. */
const listPlaylist = L => L?.ctx === 'playlist' ? getPl(L.pid) : L?.ctx === 'liked' ? LIKED_PL : null;

/* How many songs download at once (Settings → Downloads). */
const dlParallel = () => Math.min(4, Math.max(1, Math.round(+S.settings.dlParallel || 3)));

/* ---------- Downloading and removing ---------- */
function dlPayload(t, auto) {
  const e = S.yt[ytKey(t)];
  const vid = t.ytId || e?.pin || t._cands?.[t._ci || 0]?.id || e?.c?.[0]?.id || '';
  return {
    key: trackKey(t),
    title: t.title,
    artist: t.artist,
    album: t.album,
    art: /^https:\/\//.test(t.art || '') ? bigArt(t.art) : '',
    dur: t.dur || 0,
    ytId: vid,
    auto
  };
}

/* Downloads songs: into the playlist's folder when `playlist` is given (a song saved elsewhere is
   copied there), otherwise straight into the Music folder. */
async function dlTracks(tracks, { auto = false, playlist = null } = {}) {
  const list = tracks.filter(t => t && t.title && !isLocal(t) && !dlSavedIn(t, playlist) && !dlPending(t, playlist));
  if (!list.length) {
    if (!auto) {
      toast(tracks.length > 1 ? 'Those songs are already saved or downloading' : 'Already saved or downloading');
    }
    return;
  }
  if (DL.helper < DL_MIN || !DL.ready) {
    if (!auto) {
      toast(DL.helper < DL_MIN
        ? serverRestartMsg('downloads')
        : 'Install the downloader first. It only takes a minute.', 7000);
      if (DL.helper >= DL_MIN) {
        nav('settings');
      }
    }
    return;
  }
  try {
    const d = await dlApi('/api/dl/add', {
      items: list.map(t => dlPayload(t, auto)),
      parallel: dlParallel(),
      playlist: playlist ? { id: playlist.id, name: playlist.name } : null
    });
    if (!auto) {
      const where = playlist ? `the “${playlist.name}” folder in Music` : 'your Music folder';
      toast(d.added
        ? `Saving ${plural(d.added, 'song')} to ${where}. Saved songs play with the visualizer.`
        : 'Already downloading', 5000);
    }
    dlRefresh();
  } catch (e) {
    if (!auto) {
      toast(e.message, 7000);
    }
  }
}

/* Deletes saved songs: every copy, or with `playlist` only the copies in that playlist's folder. */
async function dlRemove(tracks, { playlist = null } = {}) {
  const keys = [...new Set(tracks.map(t => dlSavedIn(t, playlist)).filter(Boolean).map(i => i.key))];
  if (!keys.length) { return; }
  try {
    await dlApi('/api/dl/remove', { keys, pl: playlist?.id || null });
    const where = playlist ? `the “${DL.folders[playlist.id] || playlist.name}” folder` : 'the Music folder';
    toast(`Removed ${plural(keys.length, 'saved song')} from ${where}`);
  } catch (e) {
    toast(e.message, 6000);
  }
  dlRefresh();
}

/* A song's menu → Remove download: asks first. In a playlist it removes that playlist's copy;
   anywhere else, every copy (the Music folder's and the playlist folders'). */
async function dlRemoveAsk(t, playlist = null) {
  const saved = dlSavedIn(t, playlist);
  if (!saved) { return; }
  const copies = Object.keys(saved.copies || {}).length;
  const where = playlist
    ? `the “${DL.folders[playlist.id] || playlist.name}” folder in Music`
    : copies > 1 ? `your Music folder, including its copies in ${copies} playlist folders` : 'your Music folder';
  if (await confirmBox('Remove the download?', `The saved copy of “${t.title}” will be deleted from ${where}. You can download it again any time.`, 'Remove')) {
    dlRemove([t], { playlist });
  }
}

/* ---------- Play counts and auto-save ---------- */
/* Songs you keep coming back to save themselves after the third play. */
/* Play counts are written a few seconds after a song starts (and when Muse closes) instead
   of on every song start: the list can hold 5,000 songs. A window adds its own new plays to
   what's saved rather than writing its whole copy, so two Muse windows never overwrite the
   plays the other one counted. */
let playsT = 0;

function savePlaysSoon() {
  clearTimeout(playsT);
  playsT = setTimeout(savePlaysNow, 4000);
}

function savePlaysNow() {
  if (playsT) {
    clearTimeout(playsT);
    playsT = 0;
    S.plays = withPendingPlays(store.get('playCounts', {}));
    if (store.set('playCounts', S.plays)) {
      playsNew.clear(); // (if storage is full they stay pending, for the next try)
    }
  }
}

addEventListener('pagehide', savePlaysNow);

/* Saved play counts (this window's or another's) plus the plays here not saved yet. */
function withPendingPlays(saved) {
  const out = saved && typeof saved === 'object' ? saved : {};
  for (const [k, n] of playsNew) {
    const total = (out[k] || 0) + n;
    delete out[k]; // re-inserted, so the most recently played stay when the list is trimmed
    out[k] = total;
  }
  trimPlays(out);
  return out;
}

function trimPlays(plays) {
  const keys = Object.keys(plays);
  if (keys.length > 5000) {
    for (const old of keys.slice(0, keys.length - 5000)) {
      delete plays[old];
    }
  }
}

function countPlay(t) {
  if (!t || isLocal(t)) { return; }
  const k = trackKey(t);
  playsNew.set(k, (playsNew.get(k) || 0) + 1);
  const n = (S.plays[k] || 0) + 1;
  delete S.plays[k]; // re-insert so the most recent stay when the list is trimmed
  S.plays[k] = n;
  trimPlays(S.plays);
  savePlaysSoon();
  if (n >= 3 && S.settings.autoDownload !== false && DL.ready && !dlFor(t)) {
    dlTracks([t], { auto: true });
  }
}

/* ---------- Playing a saved copy ---------- */
function loadDownloaded(t, dl, at = 0) {
  engine = 'local';
  pendingLoad = null; // a video still waiting for YouTube's player mustn't take over when it turns up
  try {
    player?.pauseVideo?.();
  } catch { }
  if (localUrl) {
    URL.revokeObjectURL(localUrl);
    localUrl = '';
  }
  S.loadedFor = t.id;
  audioEl.src = '/Music/' + dl.file.split('/').map(encodeURIComponent).join('/');
  audioEl.volume = baseVolume() / 100;
  audioEl.muted = S.muted;
  if (at > 0) {
    // Only for this file: if another song starts before this one loads, the jump
    // mustn't land on that song instead.
    const src = audioEl.src;
    audioEl.addEventListener('loadedmetadata', () => {
      if (audioEl.src === src) {
        audioEl.currentTime = at;
      }
    }, { once: true });
  }
  audioEl.play().catch(e => {
    if (e.name !== 'AbortError') {
      setLoading(false);
    }
  });
  placePlayerSoon();
}

/* Plays this track's saved copy right now, from where the video was. */
function playSavedCopy() {
  const t = cur();
  const dl = dlFor(t);
  if (!t || !dl) { return; }
  const at = S.loadedFor === t.id ? curTime() : 0;
  t._video = false;
  t._dl = dl;
  setLoading(true);
  loadDownloaded(t, dl, at);
  renderPanel(true);
  redrawTheater();
}

/* Switches this play of a saved song over to its YouTube video, at the same spot. */
function watchVideoInstead() {
  const t = cur();
  if (!t) { return; }
  S.resumeAt = S.loadedFor === t.id ? curTime() : 0;
  S.resumeFor = t.id;
  t._video = true;
  t._dl = null;
  playIndex(S.index, { count: false });
}

/* ---------- Download buttons and Settings → Downloads ---------- */
function dlButtonHTML(action, tracks, playlist = null) {
  const songs = tracks.filter(t => !isLocal(t));
  const n = songs.length;
  const saved = songs.filter(t => dlSavedIn(t, playlist)).length;
  const label = n && saved === n ? 'Downloaded' : saved ? `Download (${saved}/${n} saved)` : 'Download';
  return `<button class="btn ghost" data-action="${action}" data-op="dl" ${n && saved < n ? '' : 'disabled'}>${svg(saved === n && n ? 'saved' : 'import')}${label}</button>`;
}

/* The small download button beside each song's ⋯ button: download, downloading, or saved
   (in a playlist: saved in that playlist's folder). */
const dlState = (t, playlist) => dlSavedIn(t, playlist) ? 'saved' : dlPending(t, playlist) ? 'busy' : '';

function dlRowButton(t, playlist = null) {
  if (!t || isLocal(t)) { return ''; }
  const st = dlState(t, playlist);
  if (st === 'busy') {
    return `<button class="dl-btn busy" data-state="busy" disabled title="Downloading…" aria-label="Downloading ${esc(t.title)}"></button>`;
  }
  return st === 'saved'
    ? `<button class="dl-btn saved" data-state="saved" data-action="row-dl" title="Saved in your Music folder" aria-label="${esc(t.title)} is saved">${svg('saved')}</button>`
    : `<button class="dl-btn" data-state="" data-action="row-dl" title="Download" aria-label="Download ${esc(t.title)}">${svg('import')}</button>`;
}

function refreshDlMarks() {
  for (const tl of $$('.tl')) {
    const L = LISTS.get(tl.dataset.list);
    if (!L) { continue; }
    const playlist = listPlaylist(L);
    for (const r of $$('.tr', tl)) {
      const t = L.tracks[+r.dataset.i];
      const b = $('.dl-btn', r);
      if (b && t && b.dataset.state !== dlState(t, playlist)) {
        b.outerHTML = dlRowButton(t, playlist);
      }
    }
  }
}

function dlStatusHTML() {
  if (DL.helper < DL_MIN) {
    return `<div class="callout"><p>Downloads need the newer Muse server. Close Muse and the
      <b>Muse Server</b> window, then open Muse with <code>start.bat</code> again.</p></div>`;
  }
  const inst = DL.install || {};
  if (inst.running) {
    return `<div class="loading">${esc(inst.message || 'Installing the downloader…')}</div>
      <p class="note">This can take a minute or two. You can keep listening meanwhile.</p>`;
  }
  const msg = when(inst.message && inst.ok === false, () => `<p class="err">${esc(inst.message)}</p>`);
  if (!DL.ready) {
    return `${msg}<p class="note">The downloader isn’t installed yet. Muse puts two programs in the <code>tools</code> folder
        inside Muse: <b>yt-dlp.exe</b>, which downloads the audio, and <b>deno.exe</b>, which yt-dlp needs to
        read YouTube. They come from their official GitHub pages (about 120 MB together). Nothing else on your
        computer changes.</p>
      <div class="row"><button class="btn solid" data-action="dl-install">${svg('import')}Install downloader</button></div>`;
  }
  const active = DL.queue.filter(dlActive);
  const working = active.filter(j => j.state === 'working');
  const failed = DL.queue.filter(j => j.state === 'error');
  const doneN = DL.queue.filter(j => j.state === 'done').length;
  const finished = doneN + failed.length;
  const total = finished + active.length;
  // The bar counts finished songs plus how far along the ones downloading now are.
  const share = (finished + working.reduce((sum, j) => sum + (j.progress || 0), 0)) / (total || 1);
  const hold = DL.hold && DL.hold.until * 1000 > Date.now() ? DL.hold : null;
  const mb = DL.size / 1048576;
  const progress = when(active.length, () => `
    <div class="dl-progress">
      <div class="row" style="justify-content:space-between">
        <span>${hold && !working.length ? 'Paused' : 'Downloading'}: ${finished} of ${total} done</span>
        <button class="btn ghost sm" data-action="dl-cancel">Cancel the rest</button>
      </div>
      <div class="dl-bar"><span style="width:${Math.round(share * 100)}%"></span></div>
      ${when(working.length, () => `<ul class="dl-now">${working.map(j => `
        <li><span><b>${esc(j.title)}</b>${j.artist ? ` · ${esc(j.artist)}` : ''}</span>
          <span class="dim">${j.progress ? Math.round(j.progress * 100) + '%' : 'starting'}</span></li>`).join('')}
      </ul>`)}
      ${when(hold, () => `<p class="note dl-hold">${dlHoldText(hold)}</p>`)}
    </div>`);
  const errors = when(failed.length, () => `
    <details class="skipped">
      <summary>${plural(failed.length, 'song')} couldn’t be downloaded</summary>
      <ul>${failed.slice(-200).map(j => `<li><span>${esc(j.artist ? j.artist + ' – ' : '')}${esc(j.title)}</span> <span class="dim">${esc(j.error)}</span></li>`).join('')}</ul>
      <button class="btn ghost sm" data-action="dl-clear" style="margin-top:8px">Clear this list</button>
    </details>`);
  return `${msg}
    <p class="note">yt-dlp ${esc(DL.version)} · ${plural(DL.items.size, 'song')} saved · ${mb >= 1024 ? (mb / 1024).toFixed(1) + ' GB' : mb.toFixed(mb < 10 ? 1 : 0) + ' MB'}
      ${DL.deno ? '' : ' · <span class="err">Deno is missing, so some songs may fail. Try Update downloader.</span>'}</p>
    <div class="row">
      <button class="btn ghost" data-action="dl-open">Open Music folder</button>
      <button class="btn ghost" data-action="dl-install">Update downloader</button>
    </div>
    ${progress}${errors}`;
}

/* Why downloads are paused and when they carry on. */
function dlHoldText(hold) {
  const at = new Date(hold.until * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (hold.why === 'bot') {
    return `YouTube asked Muse to confirm it isn’t a bot, so downloads are paused until ${at}. If it keeps happening, Update downloader below often fixes it.`;
  }
  return hold.why === 'youtube'
    ? `YouTube asked Muse to slow down, so the rest are waiting. Trying again at ${at}.`
    : `Paused so YouTube doesn’t block downloads: it allows about 300 songs an hour without an account. Carrying on at ${at}.`;
}

/* Back on screen while downloads run: check right away (it checks less often meanwhile). */
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && DL.busy) {
    dlRefresh();
  }
});

/* Settings → Downloads. Redrawn only when what it says changed: redrawing it on every check
   took the focus off its buttons and could swallow a click. */
function dlPaintStatus() {
  const box = $('#dlStatus');
  if (!box) { return; }
  const html = dlStatusHTML();
  if (html === box._html) { return; }
  box._html = html;
  const open = box.querySelector('details')?.open;
  box.innerHTML = html;
  if (open) {
    box.querySelector('details')?.setAttribute('open', '');
  }
}

/* =============================================================================
   JS-18  PLAYBACK: YOUTUBE PLAYER AND CONTROLS
   Loading YouTube's player, playIndex() (starts any song: YouTube, local file or saved copy),
   next / previous, play / pause, volume, repeat, fullscreen, what happens when a video fails,
   and the volume above 100% (up to 125%, with its limiter). The controls it shares with the
   local-file player (engineReady, curTime, curDuration, seekTo) are in JS-12.
   ============================================================================= */

let player = null;
let playToken = 0;
let failStreak = 0;
let pendingLoad = null;

/* ---------- Loading YouTube's player ---------- */
/* The YouTube player's code comes from youtube.com when Muse starts. If it can't be fetched
   (no internet for a moment, say), Muse tries again every 15 seconds, as soon as the
   connection is back, and whenever a YouTube song is asked for, and says why the song waits. */
let ytApi = 'idle'; // 'loading', 'failed' or 'ready'
let ytApiT = 0;

function loadYtApi() {
  if (ytApi === 'loading' || ytApi === 'ready') { return; }
  ytApi = 'loading';
  clearTimeout(ytApiT);
  document.getElementById('ytApi')?.remove();
  // An earlier try that got halfway leaves YT behind, which stops the API fetching the rest again.
  window.YT = undefined;
  const s = document.createElement('script');
  s.id = 'ytApi';
  s.src = 'https://www.youtube.com/iframe_api';
  s.onerror = ytApiFailed;
  // That first file can arrive while the player code it fetches next doesn't: not ready after
  // 20 seconds counts as a failed try too.
  ytApiT = setTimeout(ytApiFailed, 20000);
  document.head.append(s);
}

function ytApiFailed() {
  if (ytApi !== 'loading') { return; }
  ytApi = 'failed';
  clearTimeout(ytApiT);
  ytApiT = setTimeout(loadYtApi, 15000);
  // A song waiting with its spinner on is told why. Once: the note stops the spinner, so the
  // tries every 15 seconds don't repeat it.
  if (pendingLoad && S.loading) {
    ytWaitNote();
  }
}

/* A YouTube song is waiting for YouTube's player. */
function ytWaitNote() {
  setLoading(false);
  toast('Can’t reach YouTube right now, so this song is waiting. Muse keeps trying and starts it as soon as YouTube answers.', 6000);
}

addEventListener('online', () => {
  if (ytApi === 'failed') {
    loadYtApi();
  }
});

window.onYouTubeIframeAPIReady = () => {
  ytApi = 'ready';
  clearTimeout(ytApiT);
  if (player) {
    return; // a slow try finished after the next one had started
  }
  // YouTube embedded playback needs a real HTTP(S) embedding origin so the
  // browser can send an HTTP Referer. Opening this document as file:// cannot
  // provide that identity and YouTube returns player error 153.
  if (location.protocol !== 'http:' && location.protocol !== 'https:') {
    S.ready = false;
    console.warn('Muse playback disabled: launch with start.bat so the app opens at http://localhost:8765.');
    return;
  }
  const vars = {
    playsinline: 1,
    rel: 0,
    controls: 0,
    disablekb: 1,
    fs: 0,
    iv_load_policy: 3,
    origin: location.origin
  };
  player = new YT.Player('ytPlayer', {
    width: '100%',
    height: '100%',
    playerVars: vars,
    events: {
      onReady() {
        S.ready = true;
        player.setVolume(baseVolume());
        if (S.muted) {
          player.mute();
        }
        if (pendingLoad) {
          const id = pendingLoad;
          pendingLoad = null;
          loadVideo(id);
        }
      },
      onStateChange: onYtState,
      onError: onYtError
    }
  });
};

/* ---------- The video: loading, stopping, and what the player reports ---------- */
function loadVideo(id) {
  stopLocal();
  const t = cur();
  S.loadedFor = t?.id || null;
  if (!S.ready) {
    pendingLoad = id; // played as soon as the YouTube player is ready
    if (location.protocol === 'file:') {
      toast('Videos can’t play from a file opened directly. Open Muse with start.bat.', 6000);
    } else if (ytApi === 'failed') {
      ytWaitNote();
      loadYtApi(); // and try again right away
    } else {
      setLoading(true);
    }
    return;
  }
  player.loadVideoById(id);
}

function stopPlayback() {
  S.playing = false;
  S.loadedFor = null;
  pendingLoad = null;
  try {
    player?.stopVideo();
  } catch { }
  stopLocal();
  updateTransport();
  placePlayerSoon();
}

function onYtState(e) {
  // A local file is playing; ignore the paused YouTube player. While the next song's video
  // is being looked up, whatever the player still reports is about the previous song.
  if (engine !== 'yt' || lookingUp) { return; }
  const t = cur();
  if (e.data === YT.PlayerState.PLAYING) {
    S.playing = true;
    failStreak = 0;
    setLoading(false);
    // Switched from a saved copy to the video: carry on from the same spot.
    if (S.resumeAt && S.resumeFor === t?.id) {
      const at = S.resumeAt;
      S.resumeAt = 0;
      seekTo(at);
    }
    if (t && t._cands && t._ci > 0 && !t.ytId) {
      const e = S.yt[ytKey(t)];
      if (e && e.c === t._cands) {
        e.pin = t._cands[t._ci].id;
        saveYtSoon();
      }
    }
    if (t && t.source === 'yt' && (t.title === 'YouTube video' || !t.artist)) {
      const d = player.getVideoData?.();
      if (d?.title) {
        const x = ytTrackFromCand({ id: t.ytId, title: d.title, channel: d.author || '' });
        t.title = x.title;
        t.artist = x.artist;
        save();
        if (S.view === 'now' || S.view === 'queue') {
          renderView(true);
        }
      }
    }
    updateTransport();
    updateMediaSession();
    announcePlaying();
  } else if (e.data === YT.PlayerState.PAUSED) {
    S.playing = false;
    updateTransport();
  } else if (e.data === YT.PlayerState.ENDED) {
    S.playing = false;
    onEnded();
  }
}

function onYtError(e) {
  if (engine !== 'yt') { return; }
  const t = cur();
  if (!t) { return; }
  const code = Number(e?.data);
  // Error 153 is not a bad search result or API-key problem. It means YouTube
  // did not receive a valid HTTP Referer / client identity. This happens when
  // the app is opened directly from disk with file://. Do not churn through
  // every candidate in that case because every video will fail the same way.
  if (code === 153) {
    failStreak = 0;
    setLoading(false);
    S.playing = false;
    updateTransport();
    // (Opened as a file the player never starts at all; start-up says so instead.)
    toast('YouTube blocked playback (error 153). Reload once; if it continues, make sure the address starts with http://localhost:8765/.', 9000);
    console.error('YouTube player error 153: missing HTTP Referer / client identity', { href: location.href, protocol: location.protocol });
    return;
  }
  // 101/150: the uploader (usually a label or VEVO) only allows the video on
  // youtube.com, and sometimes only blocks certain sites, which the API can't
  // report ahead of time. 100: removed or private. Remember the video so it is
  // never tried for this song again, then move to the next match.
  const blocked = code === 101 || code === 150;
  const gone = code === 100;
  if ((blocked || gone) && t._cands?.[t._ci]) {
    markBadVideo(t, t._cands[t._ci].id);
  }
  if (t._cands && t._ci < t._cands.length - 1) {
    t._ci++;
    let why = 'That video won’t play here';
    if (blocked) {
      why = 'The uploader doesn’t allow that video outside YouTube';
    } else if (gone) {
      why = 'That video was removed';
    } else if (code === 5) {
      why = 'That video hit a playback error';
    }
    toast(`${why}. Trying the next match…`, 2600);
    loadVideo(t._cands[t._ci].id);
    redrawTheater();
    return;
  }
  // Every saved match is blocked: search YouTube once more, skipping the blocked ones.
  if ((blocked || gone) && !t.ytId && !t._widened) {
    t._widened = true;
    toast('All saved matches are blocked from playing here. Looking for another version…', 3200);
    const tok = playToken;
    resolveTrack(t, { force: true }).then(c => {
      if (tok !== playToken) { return; }
      if (c && c.length) {
        t._cands = c;
        t._ci = 0;
        loadVideo(c[0].id);
        redrawTheater();
      } else {
        skipFailed(`No playable video found for “${t.title}”`);
      }
    });
    return;
  }
  skipFailed(`Couldn’t play “${t.title}” (YouTube error ${code || 'unknown'})`, 4200);
}

/* A song that can't play: say why, and move on to the next one a moment later, unless five
   songs in a row have failed (then it stops there, so a dead connection doesn't run through
   the whole queue). `why` is the sentence without its full stop. */
function skipFailed(why, ms = 3600) {
  failStreak++;
  setLoading(false);
  S.playing = false;
  updateTransport();
  toast(why + (failStreak < 5 ? '. Skipping.' : '.'), ms);
  if (failStreak < 5) {
    const tok = playToken;
    setTimeout(() => {
      if (tok === playToken) {
        next(true);
      }
    }, 900);
  }
}

function onEnded() {
  if (S.repeat === 'one') {
    seekTo(0);
    engine === 'local' ? audioEl.play().catch(() => { }) : player.playVideo();
    return;
  }
  next(true);
}

/* ---------- Starting a song (playIndex) ---------- */
/* The song whose YouTube video is being looked up right now (null when none). */
let lookingUp = null;

async function playIndex(i, { count = true } = {}) {
  if (i < 0 || i >= S.queue.length) { return; }
  // Asked again (Play, Space, or a click on the song) while its video is still being
  // looked up: the lookup that's running will start it. A second one would cost another
  // search and count the play twice.
  if (lookingUp && lookingUp === S.queue[i] && i === S.index) { return; }
  const tok = ++playToken;
  // A video still waiting for YouTube's player belongs to the song before: it mustn't start
  // over this one when the player turns up.
  pendingLoad = null;
  S.index = i;
  save('index');
  const t = S.queue[i];
  // Home's Recently played (switching between the video and the saved copy doesn't count).
  if (count) {
    noteRecent(t);
  }
  updateTransport();
  refreshPlayingRows();
  renderSide(); // the Queue count
  if (S.view === 'queue') {
    renderView(true); // its Now playing and Next up follow the song
  }
  if (isLocal(t)) {
    t._cands = null;
    setLoading(true);
    loadLocal(t);
    redrawTheater();
    return;
  }
  if (count) {
    countPlay(t);
  }
  // A saved copy in the Music folder plays instantly (unless you asked for the video).
  const dl = S.settings.playDownloads !== false && !t._video ? dlFor(t) : null;
  t._dl = dl;
  if (dl) {
    t._cands = null;
    setLoading(true);
    loadDownloaded(t, dl);
    redrawTheater();
    return;
  }
  if (engine === 'local') {
    stopLocal();
  }
  if (t.ytId) {
    t._cands = [{
        id: t.ytId,
        title: t.title,
        channel: t.artist,
        thumb: t.art
      }];
    t._ci = 0;
    loadVideo(t.ytId);
    redrawTheater();
    return;
  }
  setLoading(true);
  // The previous song's video stops while this one's is found. Left playing, its Pause
  // button and its "ended" event acted on this song: a second lookup, or skipping it.
  try {
    player?.stopVideo();
  } catch { }
  S.playing = false;
  S.loadedFor = null;
  updateTransport();
  lookingUp = t;
  let cands;
  try {
    cands = await resolveTrack(t);
  } finally {
    if (lookingUp === t) {
      lookingUp = null;
    }
  }
  if (tok !== playToken) { return; }
  if (!cands) {
    setLoading(false);
    return;
  }
  if (!cands.length) {
    skipFailed(`No video found for “${t.title}”`);
    return;
  }
  t._cands = cands;
  t._ci = 0;
  loadVideo(cands[0].id);
  redrawTheater();
}

/* ---------- Controls: next, previous, play / pause, seek, volume, repeat, fullscreen ---------- */
function next(auto = false) {
  if (!S.queue.length) { return; }
  let n = S.index + 1;
  if (n >= S.queue.length) {
    if (S.repeat === 'all') {
      n = 0;
    } else {
      if (auto) {
        S.playing = false;
        try {
          player?.stopVideo();
        } catch { }
        S.loadedFor = null;
        updateTransport();
      } else {
        toast('End of queue', 1400);
      }
      return;
    }
  }
  playIndex(n);
}

function prev() {
  if (!S.queue.length) { return; }
  const t = curTime();
  if (S.loadedFor === cur()?.id && t > 3) {
    seekTo(0);
    return;
  }
  if (S.index > 0) {
    playIndex(S.index - 1);
  } else if (S.repeat === 'all') {
    playIndex(S.queue.length - 1);
  } else if (S.loadedFor) {
    seekTo(0);
  }
}

function togglePlay() {
  if (!S.queue.length) {
    toast('Search for something to play');
    nav('search');
    return;
  }
  if (S.index < 0) {
    S.index = 0;
  }
  if (S.loadedFor !== cur()?.id) {
    playIndex(S.index);
    return;
  }
  if (!engineReady()) {
    // The song's video is waiting for YouTube's player: this says why (and tries to reach it).
    if (engine === 'yt' && pendingLoad) {
      loadVideo(pendingLoad);
    }
    return;
  }
  if (engine === 'local') {
    audioEl.paused ? audioEl.play().catch(() => { }) : audioEl.pause();
    return;
  }
  S.playing ? player.pauseVideo() : player.playVideo();
}

function seekBy(s) {
  if (engineReady() && S.loadedFor) {
    seekTo(curTime() + s);
  }
}

function setVolume(v) {
  S.volume = Math.max(0, Math.min(VOL_MAX, Math.round(v)));
  if (S.ready) {
    player.setVolume(baseVolume());
  }
  audioEl.volume = baseVolume() / 100;
  applyBoost();
  if (S.muted && S.volume > 0) {
    toggleMute(false);
  }
  save('volume', 'muted');
  updateVolumeUI();
}

function toggleMute(force) {
  S.muted = force ?? !S.muted;
  if (S.ready) {
    S.muted ? player.mute() : player.unMute();
  }
  audioEl.muted = S.muted;
  save('muted');
  updateVolumeUI();
  vizKick(); // the visualizer rests while muted
}

function cycleRepeat() {
  S.repeat = S.repeat === 'off' ? 'all' : S.repeat === 'all' ? 'one' : 'off';
  save('repeat');
  updateTransport();
  toast({ off: 'Repeat off', all: 'Repeat queue', one: 'Repeat this track' }[S.repeat], 1400);
}

function toggleFullscreen(el = document.documentElement) {
  if (document.fullscreenElement) {
    document.exitFullscreen();
  } else {
    el.requestFullscreen?.().catch(() => { });
  }
}

function setLoading(on) {
  S.loading = on;
  $('#tDisc').classList.toggle('loading', on);
}

/* ---------- Volume above 100% ---------- */
/* Like VLC, the volume goes up to 125%. Up to 100% nothing changes: the audio element and
   YouTube's player turn the sound down, and the boost lets it through untouched. Above 100%
   they stay at full and the boost turns local files and saved copies up the way VLC does, by
   the setting cubed: 125% is 1.25³ ≈ 1.95 times as loud (+5.8 dB). YouTube's songs stop at
   100%: its player goes no higher, and its sound stays inside YouTube's frame.
   VLC just multiplies the sound and leaves whatever goes past full scale to Windows' own
   limiter. Chrome clips the sound at full scale before Windows gets it, so the boost has a
   limiter of its own (museBoostProcessor below). */
const VOL_MAX = 125; // the top of the volume slider (#vol)
const Boost = {
  loading: null, // a promise: true once the sound processor is loaded, false if it can't be
  node: null
};

/* The volume the players themselves get, 0 to 100. */
const baseVolume = () => Math.min(100, S.volume);

/* How many times louder than 100% the boost makes it. */
const boostGain = () => S.volume > 100 ? (S.volume / 100) ** 3 : 1;

function applyBoost() {
  if (Boost.node) {
    Boost.node.parameters.get('gain').value = boostGain();
  }
}

/* Loads the sound processor into the audio graph's context (JS-13), once. It runs on the
   audio thread, which only takes a script file, so it's made from museBoostProcessor's text. */
function boostLoad(ctx) {
  if (!Boost.loading) {
    Boost.loading = (async () => {
      const url = URL.createObjectURL(new Blob([`(${museBoostProcessor})();`], { type: 'text/javascript' }));
      try {
        await ctx.audioWorklet.addModule(url);
        return true;
      } catch (e) {
        console.warn('Volume boost unavailable', e);
        return false;
      } finally {
        URL.revokeObjectURL(url);
      }
    })();
  }
  return Boost.loading;
}

/* The boost's node for the audio graph, once boostLoad has loaded it (null if it fails). It
   works in stereo, as the speakers do: a mono file is spread to both sides before it. */
function boostNode(ctx) {
  try {
    Boost.node = new AudioWorkletNode(ctx, 'muse-boost', {
      outputChannelCount: [2],
      channelCount: 2,
      channelCountMode: 'explicit',
      channelInterpretation: 'speakers'
    });
  } catch (e) {
    console.warn('Volume boost unavailable', e);
    return null;
  }
  applyBoost();
  return Boost.node;
}

/* The boost's sound processor. It sets one gain for the sound: the boost asked for, but never
   more than keeps every sample at or under CEILING. That's a look-ahead limiter: the sound is
   held back LOOK seconds, so the limiter sees a peak coming and turns down along a smooth
   curve that reaches the needed gain exactly at the peak. It stays down for HOLD seconds,
   then comes back up over about RELEASE seconds. Turning the gain this slowly is what keeps
   it clean: clipping instead cuts the tops off the waves, which is the harsh, crackly
   distortion. Both sides get the same gain, so nothing shifts left or right. Because it's one
   gain for both jobs, turning the volume down during a loud part goes straight to the new
   level instead of dipping below it while the limiter lets go. At 100% or less the sound comes
   out exactly as it went in, LOOK seconds later.
   This function never runs in the page: boostLoad hands its text to the audio thread. */
/* global AudioWorkletProcessor, registerProcessor, sampleRate */
function museBoostProcessor() {
  const CEILING = 10 ** (-0.5 / 20); // the loudest a sample may be: 0.5 dB under full scale
  const LOOK = 0.005;  // seconds it looks ahead, which is also how long it takes to turn down
  const HOLD = 0.02;   // seconds it stays down, so a deep bass note (25 Hz and up) can't make it wobble
  const RELEASE = 0.1; // seconds it takes to come back up (Spotify's limiter uses 5 ms and 100 ms too)
  const GLIDE = 0.02;  // seconds it takes to reach a new volume, so moving the slider never clicks

  class MuseBoost extends AudioWorkletProcessor {
    static get parameterDescriptors() {
      return [{ name: 'gain', defaultValue: 1, minValue: 1, maxValue: 4, automationRate: 'k-rate' }];
    }

    constructor() {
      super();
      this.look = Math.max(2, Math.round(LOOK * sampleRate));
      this.span = this.look + Math.round(HOLD * sampleRate);
      this.releaseStep = 1 - Math.exp(-1 / (RELEASE * sampleRate));
      this.glideStep = 1 - Math.exp(-1 / (GLIDE * sampleRate));
      this.boost = 1; // the boost asked for, gliding
      // The sound waits here for `look` samples.
      this.waitL = new Float32Array(this.look);
      this.waitR = new Float32Array(this.look);
      this.at = 0;
      // The gain each of the last `span` samples may have, kept as a queue of only the ones
      // that can still be the lowest: the lowest is always first.
      this.allows = new Float64Array(this.span + 1);
      this.allowAt = new Float64Array(this.span + 1);
      this.first = 0;
      this.count = 0;
      this.n = 0;
      this.level = 1; // the lowest of those, coming back up at the release speed
      // Two running averages, half of `look` each, round the level's steps into S-curves.
      this.avgA = new Float64Array(Math.ceil((this.look + 1) / 2)).fill(1);
      this.avgB = new Float64Array(Math.floor((this.look + 1) / 2)).fill(1);
      this.sumA = this.avgA.length;
      this.sumB = this.avgB.length;
      this.atA = 0;
      this.atB = 0;
      this.still = this.look + 1; // samples the level has stayed the same (this many: nothing left to smooth)
    }

    process(inputs, outputs, parameters) {
      const inL = inputs[0][0];        // no input (nothing connected yet) counts as silence
      const inR = inputs[0][1] || inL;
      const outL = outputs[0][0];
      const outR = outputs[0][1];
      const target = parameters.gain[0];
      const { look, span, allows, allowAt, avgA, avgB, waitL, waitR, releaseStep, glideStep } = this;
      const cap = span + 1;
      const lenA = avgA.length;
      const lenB = avgB.length;
      let { boost, at, first, count, n, level, sumA, sumB, atA, atB, still } = this;
      for (let i = 0; i < outL.length; i++) {
        if (boost !== target) {
          boost += (target - boost) * glideStep;
          if (Math.abs(target - boost) < 1e-6) {
            boost = target;
          }
        }
        const l = inL ? inL[i] : 0;
        const r = inR ? inR[i] : 0;
        waitL[at] = l;
        waitR[at] = r;
        // The most this sample may be turned up: the boost, or less if that would go over the
        // ceiling. Below 100% (no boost) nothing is limited.
        const peak = Math.max(Math.abs(l), Math.abs(r));
        let allow = boost;
        if (boost === 1 && target === 1) {
          allow = 1;
        } else if (peak * boost > CEILING) {
          allow = CEILING / peak;
        }
        while (count > 0 && allows[(first + count - 1) % cap] >= allow) {
          count--;
        }
        const k = (first + count) % cap;
        allows[k] = allow;
        allowAt[k] = n;
        count++;
        while (allowAt[first] <= n - span) {
          first = (first + 1) % cap;
          count--;
        }
        // Down to the lowest at once, back up gently.
        const lowest = allows[first];
        const was = level;
        if (lowest < level) {
          level = lowest;
        } else if (level < lowest) {
          level += (lowest - level) * releaseStep;
          if (lowest - level < lowest * 1e-6) {
            level = lowest;
          }
        }
        still = level === was ? still + 1 : 0;
        let gain = level;
        if (still <= lenA + lenB) {
          sumA += level - avgA[atA];
          avgA[atA] = level;
          atA = atA + 1 === lenA ? 0 : atA + 1;
          const half = sumA / lenA;
          sumB += half - avgB[atB];
          avgB[atB] = half;
          atB = atB + 1 === lenB ? 0 : atB + 1;
          gain = sumB / lenB;
          if (still === lenA + lenB) {
            // The level has held long enough that the averages hold only it: make them exact.
            avgA.fill(level);
            avgB.fill(level);
            sumA = level * lenA;
            sumB = level * lenB;
            gain = level;
          }
        }
        // Out goes the sound from `look` samples ago, at that gain.
        at = at + 1 === look ? 0 : at + 1;
        outL[i] = waitL[at] * gain;
        outR[i] = waitR[at] * gain;
        n++;
      }
      // Written back one by one: the audio thread should make no new objects while it plays.
      this.boost = boost;
      this.at = at;
      this.first = first;
      this.count = count;
      this.n = n;
      this.level = level;
      this.sumA = sumA;
      this.sumB = sumB;
      this.atA = atA;
      this.atB = atB;
      this.still = still;
      return true;
    }
  }

  registerProcessor('muse-boost', MuseBoost);
}

/* =============================================================================
   JS-19  PLAYER BAR
   The bottom bar: song, buttons, seek bar and volume; the media keys (Media Session); the bar
   over the fullscreen visualizer and its glass.
   ============================================================================= */

function updateTransport() {
  const t = cur();
  $('#tTitle').textContent = t ? t.title : 'Nothing playing';
  $('#tArtist').innerHTML = t ? artistLink(t) : '';
  const art = $('#tDisc');
  art.classList.toggle('empty', !t);
  art.style.backgroundImage = t?.art ? `url("${t.art}")` : '';
  $('#bPlay').innerHTML = svg(S.playing ? 'pause' : 'play', 'f');
  $('#bPlay').setAttribute('aria-label', S.playing ? 'Pause' : 'Play');
  $('#bShuffle').classList.toggle('on', S.shuffle);
  $('#bShuffle').setAttribute('aria-pressed', S.shuffle);
  const rp = $('#bRepeat');
  rp.classList.toggle('on', S.repeat !== 'off');
  rp.dataset.mode = S.repeat;
  $('#bVideo').classList.toggle('on', S.view === 'now');
  $('#bPanel').classList.toggle('on', S.panel);
  $('#bQueue').classList.toggle('on', S.view === 'queue');
  updateLikeCurrent();
  document.title = t ? `${S.playing ? '▶ ' : ''}${t.title}${t.artist ? ' — ' + t.artist : ''}` : 'Muse';
  updateVolumeUI();
  renderPanel();
  placePlayerSoon();
}

function updateVolumeUI() {
  const v = $('#vol');
  const level = S.muted ? 0 : S.volume;
  v.value = level;
  v.style.setProperty('--p', level / VOL_MAX * 100 + '%');
  v.setAttribute('aria-valuetext', S.muted ? 'Muted' : S.volume + '%');
  const pct = $('#volPct');
  pct.textContent = level + '%';
  pct.classList.toggle('boost', level > 100);
  // 1-33% one curve, 34-66% two, 67-100% three.
  const icon = S.muted || S.volume === 0 ? 'mute' : S.volume <= 33 ? 'vol1' : S.volume <= 66 ? 'vol2' : 'vol3';
  const b = $('#bMute');
  if (b.dataset.icon !== icon) {
    b.dataset.icon = icon;
    b.innerHTML = svg(icon);
  }
}

let seeking = false;
const seekEl = $('#seek');

seekEl.addEventListener('input', () => {
  seeking = true;
  const d = +seekEl.max || 1;
  seekEl.style.setProperty('--p', (seekEl.value / d * 100) + '%');
  $('#tCur').textContent = fmt(seekEl.value * 1000);
});

seekEl.addEventListener('change', () => {
  if (engineReady() && S.loadedFor) {
    seekTo(+seekEl.value);
  }
  seeking = false;
});

$('#vol').addEventListener('input', e => setVolume(+e.target.value));

/* Mouse wheel over the slider or the speaker button: 5% per notch, landing on multiples of 5. */
for (const el of [$('#vol'), $('#bMute')]) {
  el.addEventListener('wheel', e => {
    e.preventDefault();
    const up = (e.deltaY || -e.deltaX) < 0;
    const v = S.volume;
    setVolume(up ? Math.floor(v / 5) * 5 + 5 : Math.ceil(v / 5) * 5 - 5);
  }, { passive: false });
}

/* Seek bar and times, 4× a second. Only touches the page when a value changed,
   so an idle or paused player costs nothing. */
const tCurEl = $('#tCur');
const tDurEl = $('#tDur');
let lastSeek = '';
setInterval(() => {
  if (seeking) { return; }
  const t = cur();
  let c = 0;
  let d = (t?.dur || 0) / 1000;
  if (engineReady() && t && S.loadedFor === t.id) {
    c = curTime();
    d = curDuration() || d;
  }
  const key = `${c.toFixed(1)}|${d}`;
  if (key === lastSeek) { return; }
  lastSeek = key;
  seekEl.max = d || 1;
  seekEl.value = c;
  seekEl.style.setProperty('--p', (d ? c / d * 100 : 0) + '%');
  tCurEl.textContent = fmt(c * 1000);
  tDurEl.textContent = fmt(d * 1000);
}, 250);

function updateMediaSession() {
  if (!('mediaSession' in navigator)) { return; }
  const t = cur();
  if (!t) { return; }
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: t.title,
      artist: t.artist,
      album: t.album || '',
      artwork: t.art ? [{ src: bigArt(t.art), sizes: '500x500' }] : []
    });
  } catch { }
}

if ('mediaSession' in navigator) {
  // Play and Pause from the keyboard's media keys (or Windows' media overlay) do just that:
  // a "pause" while already paused doesn't start the music.
  const h = {
    play: () => {
      if (!S.playing) {
        togglePlay();
      }
    },
    pause: () => {
      if (S.playing) {
        togglePlay();
      }
    },
    previoustrack: prev,
    nexttrack: () => next()
  };
  for (const k in h) {
    try {
      navigator.mediaSession.setActionHandler(k, h[k]);
    } catch { }
  }
}

/* ---------- Over the fullscreen visualizer ---------- */
/* A fullscreen element shows only what's inside it, so while the visualizer is fullscreen the
   player bar moves into it, with the menu and toasts its buttons use, and goes back when
   fullscreen ends. There the bar stays out of sight until the mouse moves near the bottom of
   the screen, and slides away again once the mouse has been still or away from there for a
   few seconds. */
const BAR_ZONE = 150;     // px from the bottom of the screen where moving the mouse brings the bar up
const BAR_IDLE_MS = 2500; // how long it stays up after the mouse last moved there (or the bar was used)

const fullBar = {
  on: false,    // the bar is over the fullscreen visualizer
  timer: 0,
  held: false,  // a button or slider on the bar is pressed
  x: -1,        // where the mouse last moved to: a "move" to the same spot (the browser can send
  y: -1         // one when the page changes under a still mouse) doesn't bring the bar back
};

/* The bar comes up (or stays up), and goes away after BAR_IDLE_MS with nothing new. */
function fullBarUp() {
  $('#transport').classList.add('up');
  clearTimeout(fullBar.timer);
  fullBar.timer = setTimeout(fullBarIdle, BAR_IDLE_MS);
}

function fullBarIdle() {
  // A slider still held down, or the playlist menu of the bar's + button, keeps it up.
  if (fullBar.held || !$('#menu').hidden) {
    fullBar.timer = setTimeout(fullBarIdle, BAR_IDLE_MS);
    return;
  }
  $('#transport').classList.remove('up');
}

document.addEventListener('fullscreenchange', () => {
  const on = document.fullscreenElement === Viz.el;
  if (on === fullBar.on) { return; }
  const bar = $('#transport');
  fullBar.on = on;
  fullBar.held = false;
  fullBar.x = fullBar.y = -1;
  clearTimeout(fullBar.timer);
  bar.classList.remove('up');
  if (on) {
    Viz.el.append(bar, $('#menu'), $('#toast'));
    barGlassMap();
  } else {
    $('#app').append(bar);
    Viz.el.after($('#menu'), $('#toast'));
  }
});

Viz.el.addEventListener('pointermove', e => {
  if (!fullBar.on || innerHeight - e.clientY > BAR_ZONE) { return; }
  if (e.clientX === fullBar.x && e.clientY === fullBar.y) { return; }
  fullBar.x = e.clientX;
  fullBar.y = e.clientY;
  fullBarUp();
});

// Using the bar keeps it up: clicking, holding a slider, the mouse wheel on the volume.
$('#transport').addEventListener('pointerdown', () => {
  if (fullBar.on) {
    fullBar.held = true;
    fullBarUp();
  }
});

for (const type of ['pointerup', 'pointercancel']) {
  document.addEventListener(type, () => {
    if (fullBar.held) {
      fullBar.held = false;
      fullBarUp();
    }
  });
}

$('#transport').addEventListener('wheel', () => {
  if (fullBar.on) {
    fullBarUp();
  }
}, { passive: true });

// The buttons that open a page (theater, the queue, the artist) or the panel end fullscreen
// first, so what they open is in view.
$('#transport').addEventListener('click', e => {
  const action = e.target.closest('[data-action]')?.dataset.action;
  if (fullBar.on && ['nav', 'video', 'toggle-panel'].includes(action)) {
    document.exitFullscreen().catch(() => { });
  }
}, true);

/* ---------- The bar's glass ---------- */
/* Near its edges the glass bends what's behind it, the way the rounded edge of a thick piece
   of glass does: close to the rim, each point of the bar shows what's a little further in.
   The map for the #barGlass filter (HTML-03) holds that shift for every pixel of the bar:
   red sideways, green up or down, 128 none. It's drawn for the bar's size, again only when
   that changes. */
const GLASS_BEVEL = 24; // px in from the edge where the glass bends
const GLASS_BEND = 14;  // px: how far in the very rim looks (the most anything shifts)

let glassSize = '';

function barGlassMap() {
  const bar = $('#transport');
  const w = bar.offsetWidth;
  const h = bar.offsetHeight;
  if (!w || !h || `${w}x${h}` === glassSize) { return; }
  glassSize = `${w}x${h}`;
  // The bend follows the bar's corners, rounded at least as much as the bevel is wide so it
  // turns smoothly around them.
  const r = Math.max(GLASS_BEVEL, parseFloat(getComputedStyle(bar).borderTopLeftRadius) || 0);
  const range = GLASS_BEND + 1;                       // the filter shifts by up to scale / 2
  const k = GLASS_BEVEL / (GLASS_BEVEL - GLASS_BEND); // ends the bend without a seam
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');
  const map = g.createImageData(w, h);
  const px = map.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // How deep inside the edge this point is, and which way is in.
      const cx = x + 0.5 - w / 2;
      const cy = y + 0.5 - h / 2;
      const qx = Math.abs(cx) - (w / 2 - r);
      const qy = Math.abs(cy) - (h / 2 - r);
      let depth;
      let inX = 0;
      let inY = 0;
      if (qx > 0 && qy > 0) {
        const len = Math.hypot(qx, qy);
        depth = r - len;
        inX = -Math.sign(cx) * qx / len;
        inY = -Math.sign(cy) * qy / len;
      } else if (qx > qy) {
        depth = r - qx;
        inX = -Math.sign(cx);
      } else {
        depth = r - qy;
        inY = -Math.sign(cy);
      }
      depth = Math.max(0, depth);
      // The rim shows what's GLASS_BEND px in; the shift eases off to none at GLASS_BEVEL.
      let shift = 0;
      if (depth < GLASS_BEVEL) {
        shift = GLASS_BEND + (GLASS_BEVEL - GLASS_BEND) * (depth / GLASS_BEVEL) ** k - depth;
      }
      const i = (y * w + x) * 4;
      px[i] = Math.round(255 * (0.5 + inX * shift / (2 * range)));
      px[i + 1] = Math.round(255 * (0.5 + inY * shift / (2 * range)));
      px[i + 2] = 128;
      px[i + 3] = 255;
    }
  }
  g.putImageData(map, 0, 0);
  const img = $('#barGlassMap');
  img.setAttribute('width', w);
  img.setAttribute('height', h);
  img.setAttribute('href', canvas.toDataURL());
  $('#barGlassBend').setAttribute('scale', 2 * range);
}

window.addEventListener('resize', () => {
  if (fullBar.on && document.fullscreenElement === Viz.el) {
    barGlassMap();
  }
});

/* =============================================================================
   JS-20  VIDEO PLACEMENT
   One YouTube player and one visualizer exist for the whole session; placePlayer() moves them
   over the panel or the theater view (laid out at HD size so YouTube streams 720p or 1080p).
   ============================================================================= */

/* After a change to the page, the player is placed once, just before the next frame is
   drawn. Measuring right after a change makes the browser lay the whole page out there and
   then, and a song change did that five times (scrolling and resizing still place it at once). */
let placeRaf = 0;

function placePlayerSoon() {
  if (!placeRaf) {
    placeRaf = requestAnimationFrame(() => {
      placeRaf = 0;
      placePlayer();
    });
  }
}

function placePlayer() {
  const st = $('#stage');
  const t = cur();
  if (document.fullscreenElement === Viz.el) {
    if (t && !playsLocal(t)) {
      document.exitFullscreen(); // placed again on fullscreenchange
    }
    return;
  }
  if (document.fullscreenElement === st) { return; }
  const loaded = !!t && S.loadedFor === t.id && !playsLocal(t);
  // The stage on screen: the theater view's, otherwise the right panel's.
  const nowSlot = S.view === 'now' ? $('.now-stage') : null;
  const ps = $('#panelStage');
  const stageSlot = nowSlot || (S.panel && ps && ps.offsetWidth ? ps : null);
  const slot = loaded ? stageSlot : null;
  const fit = !!slot && slot === nowSlot;
  for (const el of $$('.now-stage,#panelStage')) {
    el.classList.toggle('live', el === slot);
  }
  // Local files (and an empty stage) get the visualizer; local files can flip to cover art.
  const vizHere = !t || (playsLocal(t) && S.stageMode !== 'art');
  vizPlace(!t || playsLocal(t) ? stageSlot : null, vizHere, playsLocal(t));
  if (!slot) {
    st.style.cssText = '';
    st.className = 'off';
    return;
  }
  const r = slot.getBoundingClientRect();
  let w = r.width;
  let h = r.height;
  if (fit) {
    w = Math.min(r.width, r.height * 16 / 9);
    h = w * 9 / 16;
    if (!r.height) {
      w = r.width;
      h = w * 9 / 16;
    }
  }
  st.className = 'on';
  // Lay the player out at least 1920 wide in theater (1080p) and 1280 in the panel (720p).
  const k = Math.max(1, (fit ? 1920 : 1280) / Math.max(1, w));
  Object.assign(st.style, {
    left: (r.left + (r.width - w) / 2) + 'px',
    top: (r.top + (r.height - h) / 2) + 'px',
    width: w + 'px',
    height: h + 'px'
  });
  st.style.setProperty('--yt-w', Math.round(w * k) + 'px');
  st.style.setProperty('--yt-h', Math.round(h * k) + 'px');
  st.style.setProperty('--yt-s', 1 / k);
}

/* =============================================================================
   JS-21  THEME AND ACCENT
   Dark, light or match system, and the accent color (Settings → Appearance).
   ============================================================================= */

const mqDark = matchMedia('(prefers-color-scheme: dark)');

/* Accent colors (Settings → Appearance): Muse Violet, Cherry red or Aqua green. Each has its own
   logo (assets/muse-icon-<accent>.png, also the browser tab icon); the colors themselves are the
   CSS tokens at the top. */
const ACCENTS = ['violet', 'cherry', 'aqua'];
const accentName = () => ACCENTS.includes(S.accent) ? S.accent : 'violet';
const accentIcon = () => `assets/muse-icon-${accentName()}.png`;

function applyTheme() {
  const root = document.documentElement;
  const icon = accentIcon();
  root.dataset.theme = S.theme === 'system' ? (mqDark.matches ? 'dark' : 'light') : S.theme;
  root.dataset.accent = accentName();
  const tabIcon = $('#favicon');
  if (tabIcon && tabIcon.getAttribute('href') !== icon) {
    tabIcon.setAttribute('href', icon);
  }
  for (const img of $$('.brand-icon')) {
    if (img.getAttribute('src') !== icon) {
      img.src = icon;
    }
  }
  Viz.colors = null;
  Viz.bgKey = null;
  if (Viz.shown) {
    vizDraw();
  }
}

mqDark.addEventListener?.('change', () => {
  if (S.theme === 'system') {
    applyTheme();
  }
});

/* =============================================================================
   JS-22  NOW-PLAYING PANEL
   The right panel: the song, its video matches (or saved copy / local file details) and Up next.
   ============================================================================= */

let panelSig = '';     // what the song part shows (see renderPanel)
let panelNextSig = ''; // and what Up next shows

/* The "Video match" list: the playing video plus the other candidates. Compact
   (side panel) shows only the current one with the rest folded away. */
function candsHTML(t, compact) {
  if (t._dl) {
    const mb = ((t._dl.size || 0) / 1048576).toFixed(1);
    return `<section><h3>Saved copy</h3><p class="muted small">M4A · ${mb} MB · Music folder</p>
      <button class="btn ghost sm" style="margin-top:10px" data-action="dl-video">${svg('theater')}Watch the video instead</button></section>`;
  }
  const saved = dlFor(t);
  const note = when(saved, () => `<p class="muted small dl-note">${svg('saved')}Saved in your Music folder
    <button class="link" data-action="dl-audio">Play the saved copy</button></p>`);
  return note + candsList(t, compact);
}

function candsList(t, compact) {
  if (isLocal(t)) {
    const m = LocalLib.meta.get(t.localId);
    const info = m
      ? `${esc(LOCAL_NAME[m.fmt] || 'Audio')} · ${(m.size / 1048576).toFixed(1)} MB · ${esc(m.name)}`
      : 'This file is no longer in your local library.';
    return `<section><h3>Local file</h3><p class="muted small">${info}</p></section>`;
  }
  const cands = t._cands || (t.ytId ? null : ytCands(t)) || [];
  const ci = S.loadedFor === t.id ? (t._ci || 0) : -1;
  const item = (c, k) => {
    const thumb = c.thumb ? `<img src="${esc(c.thumb)}" alt="" loading="lazy">` : '<img alt="">';
    const views = c.viewCount ? ` · ${fmtNum(c.viewCount)} views` : '';
    return `
      <li><button class="cand ${k === ci ? 'on' : ''}" data-action="cand" data-k="${k}">
        ${thumb}
        <span><span class="c1">${esc(c.title || t.title)}</span><span class="c2"><span class="kind">${vidLabel(c, t)}</span> · ${esc(c.channel || '')}${views}</span></span>
      </button></li>`;
  };

  let list;
  if (!cands.length) {
    list = `<p class="muted small">${S.loading ? 'Finding a video…' : 'Press play to find a video for this track.'}</p>`;
  } else if (compact && cands.length > 1) {
    const first = Math.max(0, ci);
    const others = cands.map((c, k) => k === first ? '' : item(c, k)).join('');
    list = `
      <ul class="cands">${item(cands[first], first)}</ul>
      <details class="more-matches">
        <summary>Other matches (${cands.length - 1})</summary>
        <ul class="cands">${others}</ul>
      </details>`;
  } else {
    list = `<ul class="cands">${cands.map(item).join('')}</ul>`;
  }
  return `
    <section>
      <h3>Video match</h3>
      ${list}
      <button class="btn ghost sm" style="margin-top:8px" data-action="find-video">${svg('search')}Search for a different video</button>
    </section>`;
}

/* ---------- Up next ---------- */
/* "Up next": every song left in the queue, in its own scrolling list. */
function upNextHTML(emptyNote) {
  const upcoming = S.queue.slice(S.index + 1);
  if (!upcoming.length) {
    return when(emptyNote, () => `<section><h3>Up next</h3><p class="muted small">${emptyNote}</p></section>`);
  }
  const count = plural(upcoming.length, 'song', upcoming.length.toLocaleString());
  return `
    <section class="upnext">
      <h3>Up next <span class="upnext-count">${count}</span></h3>
      <div class="upnext-list">${queueList(upcoming, S.index + 1, UPNEXT_BATCH)}</div>
    </section>`;
}

// A long queue is drawn 50 songs at a time, more as you scroll, so the panel stays quick.
const UPNEXT_BATCH = 50;
document.addEventListener('scroll', e => {
  const list = e.target;
  if (list.classList?.contains('upnext-list') && list.scrollTop + list.clientHeight > list.scrollHeight - 600) {
    moreRows($('.tl', list));
  }
}, { capture: true, passive: true });

/* Redraw an area that holds the up-next list, keeping the list's scroll position while
   the same song is playing (it only jumps back to the top when the song changes). */
function keepUpNextScroll(box, draw) {
  const list = $('.upnext-list', box);
  const top = list && box.dataset.upnextFor === String(S.index) ? list.scrollTop : 0;
  draw();
  box.dataset.upnextFor = String(S.index);
  const fresh = $('.upnext-list', box);
  if (fresh && top) {
    // Draw enough rows to reach where the list was scrolled to.
    while (fresh.scrollHeight < top + fresh.clientHeight * 2 && moreRows($('.tl', fresh))) { }
    fresh.scrollTop = top;
  }
}

function renderPanel(force = false) {
  const body = $('#panelBody');
  const ps = $('#panelStage');
  if (!body) { return; }
  // Hidden (switched off, or the theater has the screen): drawn when it shows again.
  if (!S.panel || S.view === 'now') {
    panelSig = panelNextSig = 'hidden';
    return;
  }
  const t = cur();
  // Two parts, each redrawn only when what it shows changed: the song with its video match
  // (small, and it changes while a video is found and starts) and Up next (its rows change only
  // with the songs after this one). Redrawing both for every change made each song change,
  // and each Play or + click, slow.
  const sig = [
    t?.id, t?.title, t?.artist, t?.art, t?._ci, t?._cands?.length, S.loadedFor, S.loading,
    t?._dl?.key, !!dlFor(t)
  ].join('|');
  const nextSig = t ? S.index + '|' + S.queue.slice(S.index + 1).map(x => x.id + x.title).join(',') : '';
  if (!force && sig === panelSig && nextSig === panelNextSig) { return; }
  ps.classList.toggle('empty', !t);
  ps.style.backgroundImage = t?.art ? `url("${bigArt(t.art)}"),url("${t.art}")` : '';
  if (!t) {
    panelSig = sig;
    panelNextSig = nextSig;
    body.innerHTML = `
      <div class="panel-empty">
        <div class="pn-title">Nothing playing</div>
        <p class="muted small" style="margin-top:6px">Pick a song and its video plays up here.</p>
      </div>`;
    return;
  }
  let song = $('.pn-song', body);
  let next = $('.pn-next', body);
  if (!song || !next) {
    body.innerHTML = '<div class="pn-song"></div><div class="pn-next"></div>';
    song = $('.pn-song', body);
    next = $('.pn-next', body);
    force = true;
  }
  if (force || sig !== panelSig) {
    panelSig = sig;
    song.innerHTML = `
      <div>
        <div class="pn-title">${esc(t.title)}</div>
        <div class="pn-sub">${creditLine(t)}</div>
      </div>
      <div class="row">
        <button class="btn ghost sm" data-action="add-current">${svg('plus')}Add to playlist</button>
        <button class="btn ghost sm" data-action="video">${svg('theater')}Theater</button>
      </div>
      ${candsHTML(t, true)}`;
  }
  if (force || nextSig !== panelNextSig) {
    panelNextSig = nextSig;
    dropLists('panel');
    listOwner = 'panel';
    try {
      keepUpNextScroll(next, () => {
        next.innerHTML = upNextHTML('Nothing queued after this.');
      });
    } finally {
      listOwner = 'view';
    }
  }
}

{
  const ro = new ResizeObserver(() => placePlayer());
  ro.observe($('#view'));
  ro.observe($('#panel'));
}

$('#panel').addEventListener('scroll', placePlayer, { passive: true, capture: true });

$('#view').addEventListener('scroll', () => {
  if (S.view === 'now') {
    placePlayer();
  }
}, { passive: true });

document.addEventListener('fullscreenchange', () => {
  placePlayer();
});

/* =============================================================================
   JS-23  HTML HELPERS
   Small pieces of page HTML used by many views.
   ============================================================================= */

/* `when(cond, html)` — the html (or the result of calling it) when cond is truthy, else ''. */
const when = (cond, html) => cond ? (typeof html === 'function' ? html() : html) : '';

const grid = inner => `<div class="grid">${inner}</div>`;

const callout = html => `<div class="callout"><p>${html}</p></div>`;

/* A titled results section with an optional "Show all" link to a search tab. */
function section(title, body, more) {
  const showAll = more ? `<button data-action="stype" data-type="${more}">Show all</button>` : '';
  return `<section class="rsec"><div class="rsec-head"><h2>${title}</h2>${showAll}</div>${body}</section>`;
}

/* A page's header: picture, small label, title, an optional description, and a row of
   details. Every part is HTML (escape text first). */
const heroHTML = (art, label, title, details, desc = '') => `
  <div class="hero">
    ${art}
    <div class="hero-meta">
      <span class="muted">${label}</span>
      <h1>${title}</h1>${desc}
      <div class="hero-sub">${details}</div>
    </div>
  </div>`;

/* Placeholder hero shown while an artist (round) or album page loads. */
const heroSkeleton = round => `
  <div class="hero">
    <div class="hero-art ${round ? 'round ' : ''}skel"></div>
    <div class="hero-meta">
      <div class="skel" style="height:14px;width:60px"></div>
      <div class="skel" style="height:52px;width:320px"></div>
    </div>
  </div>`;

/* Play / Shuffle / Add to queue (/ Add to playlist) buttons for album-like pages. */
function playButtons(action, { playlist = false, disabled = false, extra = '' } = {}) {
  const off = disabled ? 'disabled' : '';
  return `
    <div class="actions">
      <button class="btn solid big" data-action="${action}" data-op="play" ${off}>${svg('play', 'f')}Play</button>
      <button class="btn ghost" data-action="${action}" data-op="shuffle" ${off}>${svg('shuffle')}Shuffle</button>
      <button class="btn ghost" data-action="${action}" data-op="queue" ${off}>Add to queue</button>
      ${when(playlist, `<button class="btn ghost" data-action="${action}" data-op="pl">Add to playlist</button>`)}
      ${extra}
    </div>`;
}

/* The artist name, linked to their page when the track has a catalog id. */
function artistLink(t) {
  return t.artistId
    ? `<button class="link" data-action="nav" data-view="artist" data-arg="${esc(t.artistId)}">${esc(t.artist)}</button>`
    : esc(t.artist);
}

/* "Artist on Album" with links; used by the player bar, side panel and theater. */
function creditLine(t) {
  if (!t.album) { return artistLink(t); }
  const album = t.rgid
    ? `<button class="link" data-action="nav" data-view="album" data-arg="${esc(t.rgid)}">${esc(t.album)}</button>`
    : esc(t.album);
  return `${artistLink(t)} <span class="dim">on</span> ${album}`;
}

const searchButton = () =>
  `<button class="btn solid" data-action="nav" data-view="search">${svg('search')}Search</button>`;

/* An empty-state block: heading, explanation, optional button. */
const emptyState = (title, text, button = '') =>
  `<div class="empty"><h2>${title}</h2><p class="muted">${text}</p>${button}</div>`;

/* =============================================================================
   JS-24  NAVIGATION AND PAGES
   nav() and back(), each page's address in the browser history (#/playlist/…), scroll positions,
   and renderView(), which draws the page S.view names (VIEWS maps it to its view function).
   ============================================================================= */

/* Every page has an address of its own (#/playlist/…, #/artist/…, #/search/all/radiohead)
   in the browser's history. So the browser's Back and Forward, the mouse's back button and
   Alt+← / Alt+→ move between Muse's pages, a reload stays on the page you were on, and
   going back puts a page where it was scrolled. */
const ROUTE_VIEWS = ['search', 'list', 'now', 'queue', 'playlist', 'liked', 'artist', 'album', 'import', 'local', 'settings'];
let histN = 0; // how many Muse pages are behind this one in the browser's history

function routeHash() {
  if (S.view === 'search') {
    const q = S.search.q.trim();
    if (q) { return `#/search/${S.search.type}/${encodeURIComponent(q)}`; }
    return S.search.type === 'all' ? '#/' : `#/search/${S.search.type}`;
  }
  return `#/${S.view}` + (S.arg != null ? '/' + encodeURIComponent(S.arg) : '');
}

/* The page an address names, or null. */
function parseRoute(hash) {
  const m = String(hash || '').match(/^#\/([a-z]*)(?:\/([^/]*)(?:\/([\s\S]*))?)?$/);
  if (!m) { return null; }
  const view = m[1] || 'search';
  if (!ROUTE_VIEWS.includes(view)) { return null; }
  const dec = x => {
    try {
      return decodeURIComponent(x);
    } catch {
      return x;
    }
  };
  if (view === 'search') {
    const type = SEARCH_TYPES.some(([k]) => k === m[2]) ? m[2] : 'all';
    return { view, arg: null, q: m[3] != null ? dec(m[3]) : '', type };
  }
  return { view, arg: m[2] ? dec(m[2]) : null };
}

/* The history entry for the page on screen, with where it's scrolled. */
function pageState(scroll = $('#view').scrollTop) {
  return { muse: 1, n: histN, view: S.view, arg: S.arg, q: S.search.q, type: S.search.type, scroll };
}

/* Updates the address and the remembered scroll of the page on screen (no new entry). */
function syncRoute() {
  clearTimeout(routeT);
  try {
    history.replaceState(pageState(), '', routeHash());
  } catch { }
}

/* Opens a page as a new step in the history. */
function pushPage(view, arg) {
  syncRoute(); // remember where the page you're leaving was scrolled
  S.view = view;
  S.arg = arg;
  histN++;
  try {
    history.pushState(pageState(0), '', routeHash());
  } catch { }
  renderView();
  renderSide();
  $('#view').scrollTop = 0;
}

function nav(view, arg = null) {
  closeMenu();
  if (S.view === view && S.arg === arg) {
    renderView();
    syncRoute();
    return;
  }
  pushPage(view, arg);
}

function back() {
  if (histN > 0) {
    history.back();
  }
}

const canGoBack = () => histN > 0;

/* The scroll position is remembered as you scroll (a moment after you stop), so Forward
   returns to it too. */
let routeT = 0;
$('#view').addEventListener('scroll', () => {
  clearTimeout(routeT);
  routeT = setTimeout(syncRoute, 350);
}, { passive: true });

addEventListener('popstate', e => {
  const st = e.state?.muse ? e.state : parseRoute(location.hash);
  if (!st) { return; }
  closeMenu();
  histN = e.state?.muse ? e.state.n || 0 : histN;
  S.view = st.view;
  S.arg = st.arg ?? null;
  if (st.view === 'search') {
    S.search.q = st.q || '';
    S.search.type = st.type || 'all';
  }
  renderView();
  renderSide();
  restoreScroll(st.scroll || 0);
});

/* Back to where a page was scrolled. Pages that load their content (artists, albums) or
   draw long lists bit by bit get there as the content arrives; scrolling yourself cancels it. */
let scrollWant = null;

function restoreScroll(top) {
  scrollWant = top > 0 ? { top, until: Date.now() + 5000 } : null;
  $('#view').scrollTop = top;
  applyScrollWant();
}

function applyScrollWant() {
  if (!scrollWant) { return; }
  const v = $('#view');
  if (Date.now() > scrollWant.until) {
    scrollWant = null;
    return;
  }
  while (v.scrollHeight < scrollWant.top + v.clientHeight && fillViewRows(true)) { }
  v.scrollTop = scrollWant.top;
  if (Math.abs(v.scrollTop - scrollWant.top) < 2) {
    scrollWant = null;
  }
}

new MutationObserver(applyScrollWant).observe($('#view'), { childList: true, subtree: true });
for (const ev of ['wheel', 'touchstart', 'keydown', 'mousedown']) {
  $('#view').addEventListener(ev, () => {
    scrollWant = null;
  }, { passive: true });
}

const backBtn = () => when(canGoBack(), () => `
  <div class="vtop">
    <button class="icon-btn" data-action="back" title="Back (Alt+←)" aria-label="Back">${svg('back')}</button>
  </div>`);

/* ---------- Drawing the page ---------- */
let viewToken = 0;

/* Each page's drawing function (defined further down). */
const VIEWS = {
  search: viewSearch,
  list: viewList,
  now: viewNow,
  queue: viewQueue,
  playlist: viewPlaylist,
  liked: viewLiked,
  artist: viewArtist,
  album: viewAlbum,
  import: viewImport,
  local: viewLocal,
  settings: viewSettings
};

/* The theater shows the song that's playing: draw it again when it's on screen. */
function redrawTheater() {
  if (S.view === 'now') {
    renderView(true);
  }
}

function renderView(keepScroll = false) {
  const v = $('#view');
  const top = v.scrollTop;
  keepRows = keepScroll ? Math.max(0, ...$$('.tl[data-list]', v).map(tl => LISTS.get(tl.dataset.list)?.shown || 0)) : 0;
  dropLists('view');
  const tok = ++viewToken;
  v.classList.toggle('fixed', S.view === 'now' && innerWidth > 860);
  $('#app').classList.toggle('theater', S.view === 'now');
  $('#app').classList.toggle('nopanel', !S.panel);
  (VIEWS[S.view] || viewSearch)(v, tok);
  keepRows = 0;
  if (keepScroll) {
    v.scrollTop = top;
  }
  updateTransport(); // (this also redraws the panel if something it shows changed, and places the player)
  requestAnimationFrame(() => {
    let n = 0;
    while (fillViewRows() && n++ < 10) { }
  });
}

/* A view's async work checks this before drawing, so a stale page never overwrites the current one. */
const live = tok => tok === viewToken;

/* =============================================================================
   JS-25  SIDEBAR
   renderSide(): logo, main navigation, Local files tab and the playlists.
   ============================================================================= */

const NAV_ITEMS = [
  ['search', 'search', 'Search'],
  ['now', 'disc', 'Now playing'],
  ['queue', 'queue', 'Queue'],
  ['import', 'import', 'Import'],
  ['settings', 'settings', 'Settings']
];

function renderSide() {
  const on = (v, a = null) => S.view === v && (a == null || S.arg === a) ? 'on' : '';
  const upcoming = Math.max(0, S.queue.length - S.index - 1);
  const navButtons = NAV_ITEMS.map(([view, icon, label]) => `
    <button class="${on(view)}" data-action="nav" data-view="${view}">
      ${svg(icon)}<span class="lbl">${label}</span>${when(view === 'queue' && upcoming, `<span class="count">${upcoming}</span>`)}${when(view === 'settings' && dlBusyCount(), () => `<span class="count" title="Downloading">↓ ${dlBusyCount()}</span>`)}
    </button>`).join('');
  const playlists = S.playlists.length
    ? S.playlists.map(p => `
      <button class="side-pl ${on('playlist', p.id)}" data-action="nav" data-view="playlist" data-arg="${esc(p.id)}" data-pid="${esc(p.id)}">
        <span class="pl-name">${esc(p.name)}</span><span class="pl-count">${p.tracks.length}</span>
      </button>`).join('')
    : `<div class="pl-empty">No playlists yet</div>`;
  // Local files gets its own tab once something has been imported.
  const localCount = LocalLib.meta.size;
  const localTab = when(localCount, () => `
    <nav class="nav nav-local" aria-label="Library">
      <button class="${on('local')}" data-action="nav" data-view="local">
        ${svg('note')}<span class="lbl">Local files</span><span class="count">${localCount}</span>
      </button>
    </nav>`);

  const html = `
    <button class="brand" data-action="home" title="Home" aria-label="Muse home">
      <img class="brand-icon" src="${accentIcon()}" alt="" aria-hidden="true">
      <span class="brand-name">Muse</span>
    </button>
    <nav class="nav" aria-label="Main">${navButtons}</nav>
    ${localTab}
    <div class="pl-head">
      <span>Playlists</span>
      <button data-action="new-playlist" title="New playlist" aria-label="New playlist">${svg('plus')}</button>
    </div>
    <div class="pl-list">${playlists}</div>`;
  // The sidebar is redrawn after most changes. When nothing in it changed, it's left alone;
  // when something did, the playlist list keeps its scroll and the focused button its focus.
  const side = $('#side');
  if (html === side._html) { return; }
  side._html = html;
  const top = $('.pl-list', side)?.scrollTop || 0;
  const focused = side.contains(document.activeElement) ? document.activeElement : null;
  const key = focused && ['action', 'view', 'arg'].map(a => focused.dataset[a] || '').join('|');
  side.innerHTML = html;
  $('.pl-list', side).scrollTop = top;
  if (key) {
    $$('button', side).find(b => ['action', 'view', 'arg'].map(a => b.dataset[a] || '').join('|') === key)?.focus({ preventScroll: true });
  }
}

/* =============================================================================
   JS-26  TRACK LISTS
   trackList() draws every list of songs; LISTS remembers each one so a click on a row finds its
   song (rowCtx). Also long lists drawn in parts, sorting by column, and the song menu (rowMenu).
   ============================================================================= */

/* Every rendered list is remembered by id so clicks on a row can find its track. */
const LISTS = new Map();
let listSeq = 0;
// Whose lists these are: the page's are dropped when the page is drawn again, the side
// panel's when the panel is (so neither has to redraw the other, and none pile up).
let listOwner = 'view';

function dropLists(owner) {
  for (const [k, L] of LISTS) {
    if (L.owner === owner) {
      LISTS.delete(k);
    }
  }
}

/* Long lists (a 2,000-song playlist, Liked Songs, the queue) draw their first rows right
   away and the rest as you scroll toward them; drawing every row up front took seconds.
   A page drawn again in place (after an unlike or a removal) draws as many rows as it had. */
const LIST_FIRST = 150;
const LIST_MORE = 200;
let keepRows = 0;

/* Adds rows to the page's lists when the bottom is near. Not in theater view: its only list is
   Up next, which fills itself as it scrolls (JS-22), and that page doesn't scroll, so the bottom
   always looked near and the whole queue got drawn. */
function fillViewRows(force = false) {
  if (S.view === 'now') { return false; }
  const v = $('#view');
  if (!force && v.scrollTop + v.clientHeight < v.scrollHeight - 1500) { return false; }
  for (const tl of $$('.tl[data-list]', v)) {
    if (moreRows(tl, LIST_MORE)) { return true; }
  }
  return false;
}

$('#view').addEventListener('scroll', () => {
  let n = 0;
  while (fillViewRows() && n++ < 10) { }
}, { passive: true });

function artistCell(t) {
  if (t.artistId) {
    const prefetch = isMbid(t.artistId) ? '' : ` data-pf="${pfArtist(t.artistId)}"`;
    return `<button class="link" data-action="nav" data-view="artist" data-arg="${esc(t.artistId)}"${prefetch}>${esc(t.artist)}</button>`;
  }
  if (t.artist && t.source !== 'yt') {
    // No catalog id (imported tracks): look the artist up by name when clicked.
    return `<button class="link" data-action="artist-name" data-name="${esc(t.artist)}">${esc(t.artist)}</button>`;
  }
  return esc(t.artist);
}

function albumCell(t) {
  return t.rgid
    ? `<button class="link" data-action="nav" data-view="album" data-arg="${esc(t.rgid)}">${esc(t.album)}</button>`
    : esc(t.album);
}

function queueToggle(t, queued) {
  return `
    <button class="queue-toggle ${queued ? 'on' : ''}" data-action="queue-toggle" aria-pressed="${queued}"
      title="${queued ? 'Remove from queue' : 'Add to queue'}"
      aria-label="${queued ? 'Remove' : 'Add'} ${esc(t.title)} ${queued ? 'from' : 'to'} queue">${svg(queued ? 'minus' : 'plus')}</button>`;
}

function trackRow(t, i, { lid, ctx, art, start, isCur, playlist, like }) {
  const queued = ctx === 'queue' || isQueued(t);
  const number = ctx === 'album' && t.pos ? esc(t.pos) : i + 1 + start;
  return `
    <div class="tr ${isCur ? 'cur' : ''}" draggable="true" data-list="${lid}" data-i="${i}">
      <div class="c-n">
        <span class="n">${number}</span>
        <button class="rowplay" data-action="row-play" aria-label="Play ${esc(t.title)}">${svg('play', 'f')}</button>
        ${queueToggle(t, queued)}
      </div>
      ${when(art, () => `<div class="c-art">${artHTML(t.art)}</div>`)}
      <div class="c-main">
        <div class="tt">${esc(t.title)}</div>
        <div class="ta">${artistCell(t)}</div>
      </div>
      <div class="c-alb">${albumCell(t)}</div>
      ${when(like, () => `<div class="c-like">${likeButton(t)}</div>`)}
      <div class="c-dur">${t.dur ? fmt(t.dur) : ''}</div>
      <div class="c-act">
        ${dlRowButton(t, playlist)}
        <button class="icon-btn c-more" data-action="row-menu" aria-label="More options for ${esc(t.title)}">${svg('more')}</button>
      </div>
    </div>`;
}

/* ---------- Sorting a list by a column ---------- */
/* On a playlist, Liked Songs and Local files, the #, Title and Album headings are buttons.
   Each of those lists keeps its own choice in S.listSort ('pl:<playlist id>', 'liked' or
   'local'); nothing saved means #, the list's own order. */
const SORT_NAMES = { num: 'number', title: 'title', album: 'album' };

function listSortOf(key) {
  const by = S.listSort[key];
  return by === 'title' || by === 'album' ? by : 'num';
}

function setListSort(key, by) {
  if (by === 'num') {
    delete S.listSort[key];
  } else {
    S.listSort[key] = by;
  }
  save('listSort');
  renderView(true);
  // The page was drawn again: the heading that was clicked keeps the keyboard focus.
  $(`#view .tl-head [data-by="${by}"]`)?.focus({ preventScroll: true });
}

/* The songs in the chosen order, as a new list (the one passed in is left as it is).
   Title: A–Z, then by artist. Album: A–Z by album, each album's songs together in disc and
   track order; songs with no album go last. Songs that tie keep the list's own order. */
function sortTracks(tracks, by) {
  const cmp = LOCAL_COLLATOR.compare;
  if (by === 'title') {
    const key = new Map(tracks.map(t => [t, [sortFold(t.title), sortFold(t.artist)]]));
    return tracks.slice().sort((a, b) => {
      const ka = key.get(a);
      const kb = key.get(b);
      return cmp(ka[0], kb[0]) || cmp(ka[1], kb[1]);
    });
  }
  if (by !== 'album') { return tracks; }
  // Two albums with the same name (two artists' "Greatest Hits") both have a track 1, so
  // when a track number comes up twice under one name, those albums are told apart by
  // artist. A compilation has each number once, so its songs stay together whoever sings.
  const numbers = new Map();
  const shared = new Set();
  for (const t of tracks) {
    const name = sortFold(t.album);
    if (!name || !t.pos) { continue; }
    const seen = numbers.get(name) || new Set();
    const n = `${+t.disc || 1}|${t.pos}`;
    if (seen.has(n)) {
      shared.add(name);
    }
    seen.add(n);
    numbers.set(name, seen);
  }
  const key = new Map(tracks.map(t => {
    const name = sortFold(t.album);
    return [t, [name, shared.has(name) ? sortFold(t.artist) : '', +t.disc || 1, String(t.pos || '')]];
  }));
  return tracks.slice().sort((a, b) => {
    const ka = key.get(a);
    const kb = key.get(b);
    return (!ka[0]) - (!kb[0]) || cmp(ka[0], kb[0]) || cmp(ka[1], kb[1]) || ka[2] - kb[2]
      || (!ka[3]) - (!kb[3]) || cmp(ka[3], kb[3]);
  });
}

function trackList(tracks, ctx, { art = true, head = true, pid = null, start = 0, noalb = false, limit = Infinity, info = null, like = false, sort = null } = {}) {
  const lid = 'L' + (++listSeq);
  // `limit`: draw only the first rows now; moreRows() adds the rest as the list scrolls.
  // `info`: the album, mix or playlist the list is, for home's quick tiles (see noteContext).
  // `like`: a heart beside each song (search results, playlists and Liked Songs).
  // `sort`: { key, by } makes the #, Title and Album headings sort buttons (see setListSort).
  const first = limit === Infinity ? Math.max(LIST_FIRST, keepRows) : limit;
  const shown = Math.min(tracks.length, first);
  const L = { tracks, ctx, pid, start, art, shown, info, like, owner: listOwner };
  LISTS.set(lid, L);
  const rows = rowsHTML(lid, L, 0, shown);
  const heading = (by, label, cls) => sort
    ? `<button class="sort ${cls} ${sort.by === by ? 'on' : ''}" data-action="list-sort" data-key="${esc(sort.key)}"
        data-by="${by}" aria-pressed="${sort.by === by}" title="Sort by ${SORT_NAMES[by]}">${label}</button>`
    : `<span class="${cls}">${label}</span>`;
  const header = when(head, () => `
    <div class="tl-head">
      ${heading('num', '#', 'c')}${art ? '<span></span>' : ''}
      ${heading('title', 'Title', '')}${heading('album', 'Album', 'h-alb')}${like ? '<span></span>' : ''}<span class="r h-dur">Time</span><span></span>
    </div>`);
  return `<div class="tl ${art ? '' : 'noart'} ${noalb && art ? 'noalb' : ''} ${like ? 'likes' : ''}" data-list="${lid}">${header}${rows}</div>`;
}

/* Add the next batch of rows to a list drawn with a `limit`. False when all are shown. */
function moreRows(tl, count = LIST_MORE) {
  const L = tl && LISTS.get(tl.dataset.list);
  if (!L || L.shown >= L.tracks.length) { return false; }
  const end = Math.min(L.tracks.length, L.shown + count);
  tl.insertAdjacentHTML('beforeend', rowsHTML(tl.dataset.list, L, L.shown, end));
  L.shown = end;
  return true;
}

/* Rows `from` to `to` (not included) of a list kept in LISTS, with a heading where a new
   disc starts on a multi-disc album. */
function rowsHTML(lid, L, from, to) {
  const c = cur();
  const playlist = listPlaylist(L);
  const multiDisc = L.ctx === 'album' && new Set(L.tracks.map(t => t.disc)).size > 1;
  let html = '';
  for (let i = from; i < to; i++) {
    const t = L.tracks[i];
    if (multiDisc && t.disc !== L.tracks[i - 1]?.disc) {
      html += `<div class="disc-sep">Disc ${esc(t.disc)}</div>`;
    }
    const isCur = L.ctx === 'queue' ? i + L.start === S.index : sameTrack(t, c);
    html += trackRow(t, i, { lid, ctx: L.ctx, art: L.art, start: L.start, isCur, playlist, like: L.like });
  }
  return html;
}

function refreshPlayingRows() {
  const c = cur();
  for (const card of $$('.card[data-list]')) {
    const L = LISTS.get(card.dataset.list);
    if (L) {
      card.classList.toggle('cur', sameTrack(L.tracks[+card.dataset.i], c));
    }
  }
  for (const tl of $$('.tl')) {
    const L = LISTS.get(tl.dataset.list);
    if (!L) { continue; }
    for (const r of $$('.tr', tl)) {
      const i = +r.dataset.i;
      const t = L.tracks[i];
      r.classList.toggle('cur', L.ctx === 'queue' ? i + (L.start || 0) === S.index : sameTrack(t, c));
    }
  }
}

function rowCtx(el) {
  // A row in a song list, or one of home's song cards.
  const r = el.closest('.tr, .card[data-list]');
  if (!r) { return null; }
  const L = LISTS.get(r.dataset.list);
  if (!L) { return null; }
  const i = +r.dataset.i;
  return { L, i, t: L.tracks[i], row: r };
}

function playFromList(L, i) {
  if (L.ctx === 'queue') {
    playIndex(i + (L.start || 0));
    return;
  }
  // A playlist (imported Spotify ones too, Liked Songs, and the mixes and playlists from
  // home) or an album plays as a whole from this song; anywhere else only the song plays.
  if (L.ctx === 'playlist' || L.ctx === 'album' || L.ctx === 'collection' || L.ctx === 'liked') {
    const p = L.ctx === 'playlist' ? getPl(L.pid) : null;
    noteContext(p ? { kind: 'playlist', id: p.id, name: p.name } : L.info);
    playList(L.tracks, i);
    return;
  }
  playOne(L.tracks[i]);
}

function rowMenu(anchor, x) {
  const { L, i, t } = x;
  const items = [{ label: 'Play now', fn: () => playFromList(L, i) }];
  if (L.ctx !== 'queue') {
    items.push({ label: 'Play next', fn: () => playNext([t]) });
  }
  items.push({ label: isLiked(t) ? 'Remove from Liked Songs' : 'Save to Liked Songs', fn: () => toggleLiked(t) });
  items.push('-', ...playlistMenuItems(() => [t]));

  const go = [];
  if (t.rgid && !(S.view === 'album' && S.arg === t.rgid)) {
    go.push({ label: 'Go to album', fn: () => nav('album', t.rgid) });
  }
  if (t.artistId && !(S.view === 'artist' && S.arg === t.artistId)) {
    go.push({ label: 'Go to artist', fn: () => nav('artist', t.artistId) });
  }
  if (go.length) {
    items.push('-', ...go);
  }

  if (!isLocal(t)) {
    const playlist = listPlaylist(L);
    const saved = dlSavedIn(t, playlist);
    const pending = dlPending(t, playlist);
    items.push('-', saved
      ? { label: 'Remove download…', fn: () => dlRemoveAsk(t, playlist) }
      : { label: pending ? 'Downloading…' : 'Download', disabled: pending, fn: () => dlTracks([t], { playlist }) });
  }
  if (L.ctx === 'local') {
    items.push('-', {
      label: 'Remove from local files…',
      fn: async () => {
        const ok = await confirmBox('Remove this file?',
          `“${t.title}” will be removed from Muse. The original file on your computer isn’t touched.`, 'Remove');
        if (ok) {
          await LocalLib.remove(t.localId);
          renderView(true);
          renderSide();
          toast('Removed from local files');
        }
      }
    });
  }
  if (L.ctx === 'playlist') {
    items.push('-', {
      label: 'Remove from this playlist',
      fn: () => {
        // Found by id: the page may be sorted, so its row number isn't the song's place.
        const p = getPl(L.pid);
        const at = p ? p.tracks.findIndex(x => x.id === t.id) : -1;
        if (at < 0) { return; }
        p.tracks.splice(at, 1);
        save('playlists');
        renderSide();
        renderView(true);
      }
    });
  }
  openMenu(anchor, items);
}

/* =============================================================================
   JS-27  SEARCH VIEW
   The search page: box, type tabs, results (Deezer, plus YouTube in its own tab), tiles and
   cards. With nothing typed it shows home (JS-29); a pasted Spotify link imports it (JS-33).
   ============================================================================= */

let searchToken = 0;
let liveT = null;
let TOP_TRACK = null;

const SEARCH_TYPES = [
  ['all', 'All'],
  ['artist', 'Artists'],
  ['album', 'Albums'],
  ['song', 'Songs'],
  ['youtube', 'YouTube']
];

function searchWarning() {
  if (location.protocol === 'file:') {
    return callout(`Videos won’t play from a file opened directly. Close this window and open Muse
      with <code>start.bat</code>. It runs the app at <code>http://localhost:8765</code>.`);
  }
  if (!S.settings.ytKey) {
    return callout(`Playback needs a YouTube Data API key.
      <button class="link" style="color:var(--accent);font-weight:650" data-action="nav" data-view="settings">Add it in Settings</button>.`);
  }
  return '';
}

function viewSearch(v) {
  const yt = S.search.type === 'youtube';
  const placeholder = yt ? 'Search YouTube, then press Enter' : 'Artists, albums, songs, or paste a YouTube link';
  const chips = SEARCH_TYPES.map(([k, label]) => `
    <button class="chip ${S.search.type === k ? 'on' : ''}" role="tab" aria-selected="${S.search.type === k}"
      data-action="stype" data-type="${k}">${label}</button>`).join('');

  v.innerHTML = `${backBtn()}${searchWarning()}
    <form class="search-box" id="searchForm" role="search">
      ${svg('search')}
      <input id="q" type="search" placeholder="${placeholder}" value="${esc(S.search.q)}"
        autocomplete="off" spellcheck="false" aria-label="Search">
    </form>
    <div class="chips" role="tablist">${chips}</div>
    <div id="results"></div>`;

  const q = $('#q');
  $('#searchForm').addEventListener('submit', e => {
    e.preventDefault();
    clearTimeout(liveT);
    S.search.q = q.value;
    runSearch();
  });
  q.addEventListener('paste', e => {
    const text = e.clipboardData?.getData('text') || '';
    if (parseSpotifyLink(text)) {
      e.preventDefault();
      spImportLink(text);
    }
  });
  q.addEventListener('input', () => {
    clearTimeout(liveT);
    const val = q.value;
    // YouTube searches cost API quota, so that tab (and pasted links) wait for Enter.
    if (S.search.type === 'youtube' || parseYouTube(val)) { return; }
    liveT = setTimeout(() => {
      S.search.q = val;
      runSearch();
    }, 260);
  });

  if (S.search.q.trim()) {
    runSearch();
  } else {
    renderHome($('#results'));
  }
}

/* Puts the cursor in the search box (Search in the sidebar, or the / key). */
function focusSearch() {
  setTimeout(() => {
    $('#q')?.focus();
    $('#q')?.select();
  }, 0);
}

function searchSkeleton(type) {
  const tile = `<div><div class="skel" style="aspect-ratio:1"></div><div class="skel" style="height:12px;margin-top:10px;width:70%"></div></div>`;
  const tiles = n => `<div class="grid">${tile.repeat(n)}</div>`;
  const rows = n => `<div class="skel" style="height:46px;margin:6px 0"></div>`.repeat(n);
  if (type === 'song') { return rows(10); }
  if (type === 'all') {
    return `<div class="top-row"><div class="skel" style="height:238px"></div><div>${rows(4)}</div></div>${tiles(6)}`;
  }
  return tiles(12);
}

function youtubeLinkHTML(t) {
  return `
    <section class="rsec">
      <h2>YouTube link</h2>
      <div class="hero" style="align-items:center">
        <div class="hero-art" style="width:320px;height:180px;background:var(--stage-bg) url('${esc(t.art)}') center/cover"></div>
        <div class="hero-meta">
          <div style="font-weight:700;font-size:20px">${esc(t.title)}</div>
          <div class="muted">${esc(t.artist)}</div>
          <div class="actions" style="margin:6px 0 0">
            <button class="btn solid" data-action="yt-link" data-op="play">${svg('play', 'f')}Play</button>
            <button class="btn ghost" data-action="yt-link" data-op="queue">Add to queue</button>
            <button class="btn ghost" data-action="yt-link" data-op="pl">Add to playlist</button>
          </div>
        </div>
      </div>
    </section>`;
}

const ytResultCache = new Map(); // YouTube tab results by query (see runSearch)

/* Search results keep only the song lists of the drawing on screen (box._shown): those of a
   drawing that's gone are let go. */
function forgetLists(html) {
  for (const m of (html || '').matchAll(/data-list="(L\d+)"/g)) {
    LISTS.delete(m[1]);
  }
}

async function runSearch() {
  const q = S.search.q.trim();
  const type = S.search.type;
  const box = $('#results');
  if (!box) { return; }
  const tok = ++searchToken;
  const current = () => tok === searchToken;
  box._html = null; // see draw() below: only redraws within this search are skipped
  syncRoute(); // the address follows what's searched (typing doesn't add history steps)
  if (!q) {
    renderHome(box);
    return;
  }

  // A pasted YouTube link plays that exact video.
  const yid = parseYouTube(q);
  if (yid) {
    box.innerHTML = `<div class="loading">Looking up video</div>`;
    const t = await ytTrackFromId(yid);
    if (!current()) { return; }
    box.innerHTML = youtubeLinkHTML(t);
    box._yt = t;
    return;
  }

  if (type === 'youtube') {
    // Each YouTube search costs 100 units of the key's daily 10,000, so results are kept for
    // half an hour: coming back to this tab (Back, the sidebar) shows them again for free.
    const key = norm(q);
    const hit = ytResultCache.get(key);
    let ranked = hit && Date.now() - hit.t < 30 * 60 * 1000 ? hit.list : null;
    if (!ranked) {
      box.innerHTML = `<div class="loading">Searching YouTube</div>`;
    }
    try {
      if (!ranked) {
        ranked = smartRankYoutube(await ytSearch(q, 25), q).map(ytTrackFromCand);
        ytResultCache.set(key, { t: Date.now(), list: ranked });
        if (ytResultCache.size > 30) {
          ytResultCache.delete(ytResultCache.keys().next().value);
        }
      }
      if (!current()) { return; }
      const html = ranked.length
        ? section('YouTube videos', trackList(ranked, 'search', { like: true }))
        : `<p class="muted">No videos matched.</p>`;
      forgetLists(box._shown);
      box._shown = html;
      box.innerHTML = html;
    } catch (e) {
      if (current()) {
        box.innerHTML = `<p class="err">${esc(e.message)}</p>`;
      }
    }
    return;
  }

  // Keep the old results on screen while the next keystroke's results load.
  if (!box.dataset.q || box.dataset.type !== type) {
    box.innerHTML = searchSkeleton(type);
  }
  try {
    const r = await searchCatalog(q, type);
    if (!current() || !box.isConnected) { return; }
    box.dataset.q = q;
    box.dataset.type = type;
    // The results are drawn again as more arrives (the artist's discography, MusicBrainz's
    // album kinds). Those later passes keep the sideways-scrolled rows where they were and
    // the keyboard focus where it was, and skip the redraw when nothing changed.
    const draw = () => {
      if (!current() || !box.isConnected) { return; }
      const html = renderCatalog(r, type);
      // Each drawing gives its song lists new ids, so they're left out of the comparison.
      const noIds = s => (s || '').replace(/data-list="L\d+"/g, '');
      if (noIds(html) === noIds(box._html)) {
        forgetLists(html);
        return;
      }
      forgetLists(box._shown);
      box._shown = html;
      const strips = $$('.strip, .shelf', box).map(el => el.scrollLeft);
      const f = box.contains(document.activeElement) ? document.activeElement : null;
      const fkey = f && [f.dataset.action, f.dataset.view, f.dataset.arg, f.dataset.type].join('|');
      box._html = html;
      box.innerHTML = html;
      $$('.strip, .shelf', box).forEach((el, i) => {
        el.scrollLeft = strips[i] || 0;
      });
      if (fkey) {
        $$('button, [tabindex]', box).find(b => [b.dataset.action, b.dataset.view, b.dataset.arg, b.dataset.type].join('|') === fkey)?.focus({ preventScroll: true });
      }
    };
    draw();

    // Phase two: the matched artist's discography and top songs.
    // Phase three: MusicBrainz sorts out live albums and compilations.
    if (r.star && (type === 'all' || type === 'album')) {
      if (!r.enriched && await enrichStar(r)) {
        draw();
      }
      if (r.albRaw && !mbKindCache[String(r.star.id)]) {
        mbKindsFor(r.star).then(m => {
          if (m) {
            r.disco = discography(classify(r.albRaw, m));
            draw();
          }
        });
      }
    }

    // Artists missing from Deezer: ask MusicBrainz, but only once typing has
    // settled, so its one-request-per-second limit isn't flooded.
    if (!r.star && (type === 'all' || type === 'artist') && r.mbArtist === undefined) {
      await sleep(700);
      if (!current()) { return; }
      r.mbArtist = await mbFallbackArtist(r);
      if (r.mbArtist) {
        draw();
      }
    }
  } catch (e) {
    if (current() && box.isConnected) {
      box.dataset.q = '';
      box.innerHTML = `<p class="err">${esc(e.message)}</p>`;
    }
  }
}

/* ---------- Tiles and cards ---------- */
function faceHTML(name, src, size = 46, eager = false) {
  const img = src
    ? `<img ${eager ? '' : 'loading="lazy"'} decoding="async" alt="" src="${esc(src)}" data-fail="remove">`
    : '';
  return `<div class="face">${monoHTML(name, `font-size:${size}px`)}${img}</div>`;
}

function artistTile(a, eager) {
  return `
    <button class="tile" data-action="nav" data-view="artist" data-arg="${esc(a.id)}"
      data-pf="${pfArtist(a.id)}" data-pfimg="${esc(dzImg(a.picture_big))}">
      ${faceHTML(a.name, dzImg(a.picture_medium), 46, eager)}
      <div class="t1">${esc(a.name)}</div>
      <div class="t2">${a.nb_fan ? fmtNum(a.nb_fan) + ' fans' : 'Artist'}</div>
    </button>`;
}

function albumTileDz(a, sub, eager) {
  return `
    <button class="tile" data-action="nav" data-view="album" data-arg="${esc(a.id)}"
      data-pf="${pfAlbum(a.id)}" data-pfimg="${esc(dzImg(a.cover_big))}">
      ${artHTML(dzImg(a.cover_medium), '', eager)}
      <div class="t1">${esc(a.title)}</div>
      <div class="t2">${esc(sub)}</div>
    </button>`;
}

function mbArtistTile(m) {
  return `
    <button class="tile" data-action="nav" data-view="artist" data-arg="${esc(m.id)}">
      ${faceHTML(m.name, '', 46)}
      <div class="t1">${esc(m.name)}</div>
      <div class="t2">${esc(m.sub || 'From MusicBrainz')}</div>
    </button>`;
}

/* "1997 · Radiohead · Live" — year, optional artist, and the kind when it isn't a plain album. */
function albumSub(a, withArtist) {
  let kind = null;
  if (a._kind && a._kind !== 'studio') {
    kind = kindWord[a._kind];
  } else if (!a._kind && a.record_type && a.record_type !== 'album') {
    kind = kindWord[a.record_type === 'compile' ? 'comp' : a.record_type];
  }
  return [yearOf(a), withArtist ? a.artist?.name : null, kind].filter(Boolean).join(' · ');
}

const albumGrid = (list, sub, eagerCount = 12) =>
  grid(list.map((a, i) => albumTileDz(a, sub(a), i < eagerCount)).join(''));

function topCard({ nav, image, name, pill, sub, play }) {
  return `
    <div class="top-card" ${nav} role="button" tabindex="0">
      ${image}
      <div>
        <div class="tc-name">${esc(name)}</div>
        <div class="tc-sub"><span class="pill">${pill}</span>${sub}</div>
      </div>
      ${play ? `<button class="tc-play" ${play} aria-label="Play ${esc(name)}">${svg('play', 'f')}</button>` : ''}
    </div>`;
}

function topCardHTML(top) {
  if (!top) { return ''; }
  const x = top.x;
  if (top.kind === 'artist') {
    return topCard({
      nav: `data-action="nav" data-view="artist" data-arg="${esc(x.id)}" data-pf="${pfArtist(x.id)}"`,
      image: faceHTML(x.name, dzImg(x.picture_big) || dzImg(x.picture_medium), 40, true),
      name: x.name,
      pill: 'Artist',
      sub: when(x.nb_fan, `<span>${fmtNum(x.nb_fan)} fans</span>`),
      play: `data-action="artist-play" data-id="${esc(x.id)}"`
    });
  }
  if (top.kind === 'album') {
    return topCard({
      nav: `data-action="nav" data-view="album" data-arg="${esc(x.id)}" data-pf="${pfAlbum(x.id)}"`,
      image: artHTML(dzImg(x.cover_big) || dzImg(x.cover_medium), '', true),
      name: x.title,
      pill: 'Album',
      sub: `<span>${esc(x.artist?.name || '')}</span>`,
      play: `data-action="album-play" data-id="${esc(x.id)}"`
    });
  }
  const t = dzTrack(x);
  TOP_TRACK = t;
  return topCard({
    nav: `data-action="top-track"`,
    image: artHTML(bigArt(t.art), '', true),
    name: t.title,
    pill: 'Song',
    sub: `<span>${esc(t.artist)}</span>`,
    play: `data-action="top-track"`
  });
}

/* ---------- Search results ---------- */
function renderCatalog(r, type) {
  const none = what => `<p class="muted">No ${what} matched.</p>`;
  const mbTile = r.mbArtist ? mbArtistTile(r.mbArtist) : '';

  if (type === 'artist') {
    if (!r.artists.length && !mbTile) { return none('artists'); }
    return grid(mbTile + r.artists.map((a, i) => artistTile(a, i < 12)).join(''));
  }

  if (type === 'song') {
    const list = r.tracks.map(t => dzTrack(t));
    return list.length ? trackList(list, 'search', { like: true }) : none('songs');
  }

  if (type === 'album') { return renderAlbumResults(r, none); }
  return renderAllResults(r, mbTile, none);
}

function renderAlbumResults(r, none) {
  if (!(r.star && r.disco)) { return r.albums.length ? albumGrid(r.albums, a => albumSub(a, true)) : none('albums'); }
  // The search is about one artist: their discography first, then everything else.
  const d = r.disco;
  const own = new Set(Object.values(d).flat().map(a => norm(r.star.name) + '|' + baseTitle(a.title)));
  const others = r.albums.filter(a => !own.has(norm(a.artist?.name) + '|' + baseTitle(a.title)));
  const extras = [...d.live, ...d.comp, ...d.remix].sort((x, y) => (y._fans || 0) - (x._fans || 0));
  return section(`${esc(r.star.name)} · Studio albums`, d.studio.length ? albumGrid(d.studio, a => albumSub(a)) : none('studio albums'))
    + when(d.ep.length, () => section('EPs', albumGrid(d.ep, a => albumSub(a), 0)))
    + when(extras.length, () => section('Live, compilations and remixes', albumGrid(extras, a => albumSub(a), 0)))
    + when(others.length, () => section('More albums', albumGrid(others, a => albumSub(a, true), 0)));
}

function renderAllResults(r, mbTile, none) {
  const top = pickTop(r);

  // Songs: the matched artist's most played, otherwise the best matches.
  let songs;
  if (r.star) {
    const mine = r.starTop?.length
      ? r.starTop
      : r.tracks.filter(t => String(t.artist?.id) === String(r.star.id)).sort((a, b) => (b.rank || 0) - (a.rank || 0));
    songs = mine.slice(0, 5).map(t => dzTrack(t));
  } else {
    songs = r.tracks.slice(0, 5).map(t => dzTrack(t));
  }
  const shown = new Set(songs.map(t => trackKey(t)));
  const restSongs = r.tracks.map(t => dzTrack(t)).filter(t => !shown.has(trackKey(t))).slice(0, 15);

  // Albums: studio albums in release order first, then other matches by relevance/popularity.
  let albums;
  if (r.star && r.disco) {
    const studio = r.disco.studio;
    const own = new Set(studio.map(a => baseTitle(a.title)));
    const rest = r.albums.filter(a => !(String(a.artist?.id) === String(r.star.id) && own.has(baseTitle(a.title))));
    albums = studio.map(a => [a, albumSub(a)])
      .concat(rest.slice(0, Math.max(0, 18 - studio.length)).map(a => [a, albumSub(a, true)]));
  } else {
    albums = r.albums.slice(0, 12).map(a => [a, albumSub(a, true)]);
  }
  const artists = r.artists.slice(0, 10);

  // An artist Deezer doesn't have (found on MusicBrainz) takes the top spot
  // unless the search already matched an artist or a song exactly.
  const topIsExact = top && (top.kind === 'artist'
    || exactQ(top.x.title_short || top.x.title || '', top.x.artist?.name || '', norm(r.q)));
  const topHTML = r.mbArtist && !topIsExact
    ? topCard({
      nav: `data-action="nav" data-view="artist" data-arg="${esc(r.mbArtist.id)}"`,
      image: faceHTML(r.mbArtist.name, '', 40),
      name: r.mbArtist.name,
      pill: 'Artist',
      sub: `<span>${esc(r.mbArtist.sub || 'From MusicBrainz')}</span>`
    })
    : topCardHTML(top);

  if (!top && !artists.length && !albums.length && !r.mbArtist) {
    return `<p class="muted">Nothing matched “${esc(r.q)}”.</p>`;
  }
  const songsTitle = r.star ? `Popular songs by ${esc(r.star.name)}` : 'Songs';
  const albumsTitle = r.star && r.disco ? `Albums by ${esc(r.star.name)}` : 'Albums';
  return `
    <div class="top-row">
      <div><h2>Top result</h2>${topHTML}</div>
      <div>
        <h2>${songsTitle}</h2>
        ${songs.length ? trackList(songs, 'search', { head: false, noalb: true, like: true }) : none('songs')}
      </div>
    </div>
    ${when(artists.length || mbTile, () => section('Artists',
      `<div class="strip">${mbTile}${artists.map((a, i) => artistTile(a, i < 8)).join('')}</div>`, 'artist'))}
    ${when(albums.length, () => section(albumsTitle,
      grid(albums.map(([a, sub], i) => albumTileDz(a, sub, i < 12)).join('')), 'album'))}
    ${when(restSongs.length, () => section('More songs', trackList(restSongs, 'search', { like: true }), 'song'))}`;
}

/* =============================================================================
   JS-28  ARTIST AND ALBUM VIEWS
   Artist and album pages from Deezer, and MusicBrainz versions for artists Deezer doesn't have.
   ============================================================================= */

/* ---------- Artist page ---------- */
async function viewArtist(v, tok) {
  return isMbid(S.arg) ? viewArtistMB(v, tok) : viewArtistDz(v, tok);
}

async function viewArtistDz(v, tok) {
  const id = S.arg;
  // Play and Shuffle use this page's top songs, never the last artist's while these load.
  v._artistTop = null;
  // Start every request at once; render each part as it lands. A part that couldn't be
  // loaded says so, rather than that the artist has no top songs or releases.
  const safe = p => p.catch(e => ({ error: e }));
  const pArtist = dz(`artist/${id}`);
  const pTop = safe(dz(`artist/${id}/top?limit=10`));
  const pAlbums = safe(artistAlbums(id));
  v.innerHTML = backBtn() + heroSkeleton(true);

  let a;
  try {
    a = await pArtist;
  } catch (e) {
    if (live(tok)) {
      v.innerHTML = `${backBtn()}<p class="err">Couldn’t load this artist: ${esc(e.message)}</p>`;
    }
    return;
  }
  if (!live(tok)) { return; }

  const pic = dzImg(a.picture_big) || dzImg(a.picture_medium);
  v.innerHTML = `${backBtn()}
    ${heroHTML(`<div class="hero-art round">${faceHTML(a.name, pic, 72, true)}</div>`, 'Artist', esc(a.name),
      when(a.nb_fan, `<span>${fmtNum(a.nb_fan)} fans</span>`) + when(a.nb_album, `<span>${a.nb_album} releases</span>`))}
    <div class="actions">
      <button class="btn solid big" data-action="artist-op" data-op="play">${svg('play', 'f')}Play</button>
      <button class="btn ghost" data-action="artist-op" data-op="shuffle">${svg('shuffle')}Shuffle</button>
      <button class="btn ghost" data-action="artist-op" data-op="queue">Add top songs to queue</button>
    </div>
    ${section('Popular', `<div id="artTop"><div class="loading">Loading top songs</div></div>`)}
    <div id="disco"><div class="loading">Loading discography</div></div>
    <div id="related"></div>`;

  pTop.then(d => {
    if (!live(tok)) { return; }
    if (d.error) {
      v._artistTop = [];
      $('#artTop').innerHTML = `<p class="err">Couldn’t load the top songs: ${esc(d.error.message)}</p>`;
      return;
    }
    const tracks = (d.data || []).map(t => dzTrack(t));
    v._artistTop = tracks;
    $('#artTop').innerHTML = tracks.length
      ? trackList(tracks, 'search')
      : `<p class="muted">No top songs listed.</p>`;
  });

  // Discography: drawn from Deezer right away, redrawn once MusicBrainz has
  // sorted out live albums and compilations (cached after the first visit).
  let albums = null;
  let mbMap = mbKindCache[String(a.id)]?.m || null;
  const drawDisco = () => {
    const el = $('#disco');
    if (!live(tok) || !albums || !el) { return; }
    const d = discography(classify(albums, mbMap), S.discoOrder);
    // Only the first section's covers load straight away; the rest (usually below the fold)
    // load as they scroll into view.
    const block = (title, list, tools = '', eager = 0) => when(list.length, () => `
      <section class="rsec disco-sec">
        <div class="rsec-head">
          <h2>${title} <span class="dim" style="font-weight:500">${list.length}</span></h2>
          ${tools}
        </div>
        ${albumGrid(list, x => albumSub(x), eager)}
      </section>`);
    const order = `
      <div class="rs-tools">
        <button class="${S.discoOrder !== 'desc' ? 'on' : ''}" data-action="disco-order" data-order="asc">Oldest first</button>
        <span class="dim">·</span>
        <button class="${S.discoOrder === 'desc' ? 'on' : ''}" data-action="disco-order" data-order="desc">Newest first</button>
      </div>`;
    const html = block('Studio albums', d.studio, order, 12)
      + block('EPs', d.ep)
      + block('Singles', d.single)
      + block('Live albums', d.live)
      + block('Compilations', d.comp)
      + block('Remixes and more', d.remix);
    el.innerHTML = html || `<p class="muted">No releases listed for this artist.</p>`;
  };
  v._redrawDisco = drawDisco;

  pAlbums.then(list => {
    if (!live(tok)) { return; }
    if (list.error) {
      $('#disco').innerHTML = `<p class="err">Couldn’t load the discography: ${esc(list.error.message)}</p>`;
      return;
    }
    albums = list;
    drawDisco();
    if (!mbMap) {
      mbKindsFor(a).then(m => {
        if (m && live(tok)) {
          mbMap = m;
          drawDisco();
        }
      });
    }
  });

  dz(`artist/${id}/related?limit=12`).then(d => {
    if (!live(tok) || !d?.data?.length) { return; }
    $('#related').innerHTML = section('Fans also like',
      `<div class="strip">${d.data.map(x => artistTile(x)).join('')}</div>`);
  }).catch(() => { });
}

/* ---------- Album page ---------- */
async function viewAlbum(v, tok) {
  // Play, Shuffle and the tile they make are this album's, never the last one's while it loads.
  v._albumTracks = null;
  v._albumCtx = null;
  return isMbid(S.arg) ? viewAlbumMB(v, tok) : viewAlbumDz(v, tok);
}

async function viewAlbumDz(v, tok) {
  const id = S.arg;
  v.innerHTML = backBtn() + heroSkeleton(false);
  try {
    const [al, tr] = await Promise.all([
      dz(`album/${id}`),
      dz(`album/${id}/tracks?limit=500`).catch(() => null)
    ]);
    if (!live(tok)) { return; }
    const tracks = (tr?.data?.length ? tr.data : (al.tracks?.data || [])).map(t => dzTrack(t, al));
    const total = tracks.reduce((s, t) => s + (t.dur || 0), 0);
    const kind = relKind(al);
    const label = kind === 'studio' ? 'Album' : kindWord[kind];
    // The small cover is usually cached from the tile, so it shows instantly
    // under the big one while that loads.
    const small = dzImg(al.cover_medium);
    const big = dzImg(al.cover_big) || small;
    const albumCtx = { kind: 'album', id: String(al.id || id), name: al.title, art: small };
    const cover = `
      <div class="art hero-art" style="${small ? `background-image:url('${esc(small)}');background-size:cover` : ''}">
        ${when(big, `<img alt="" decoding="async" fetchpriority="high" src="${esc(big)}" data-fail="hide">`)}
      </div>`;
    const artistButton = al.artist?.id
      ? `<button class="link" data-action="nav" data-view="artist" data-arg="${esc(al.artist.id)}" data-pf="${pfArtist(al.artist.id)}">${esc(al.artist.name)}</button>`
      : '';

    v.innerHTML = `${backBtn()}
      ${heroHTML(cover, esc(label), esc(al.title), `${artistButton}<span>${esc((al.release_date || '').slice(0, 4))}</span>
        <span>${tracks.length} tracks, ${fmt(total)}</span>${when(al.label, `<span class="dim">${esc(al.label)}</span>`)}`)}
      ${playButtons('alb', { playlist: true, extra: tracks.length ? dlButtonHTML('alb', tracks) : '' })}
      ${tracks.length ? trackList(tracks, 'album', { art: false, info: albumCtx }) : `<p class="muted">No tracklist available for this release.</p>`}
      <div id="moreBy"></div>`;
    v._albumTracks = tracks;
    v._albumCtx = albumCtx;

    if (al.artist?.id) {
      artistAlbums(al.artist.id).then(list => {
        if (!live(tok) || !list) { return; }
        const d = discography(classify(list, mbKindCache[String(al.artist.id)]?.m));
        const more = [...d.studio, ...d.ep]
          .filter(x => String(x.id) !== String(al.id) && baseTitle(x.title) !== baseTitle(al.title))
          .slice(0, 12);
        if (more.length) {
          $('#moreBy').innerHTML = `
            <section class="rsec" style="margin-top:40px">
              <div class="rsec-head">
                <h2>More by ${esc(al.artist.name)}</h2>
                <button data-action="nav" data-view="artist" data-arg="${esc(al.artist.id)}">Discography</button>
              </div>
              ${albumGrid(more, x => albumSub(x), 0)}
            </section>`;
        }
      }).catch(() => { });
    }
  } catch (e) {
    if (live(tok)) {
      v.innerHTML = `${backBtn()}<p class="err">Couldn’t load this album: ${esc(e.message)}</p>`;
    }
  }
}

/* ---------- MusicBrainz fallback pages ---------- */
function isStudioAlbum(g) {
  return g?.['primary-type'] === 'Album' && !(g?.['secondary-types'] || []).length;
}

/* Album tile for MusicBrainz release groups (fallback pages). */
function albumTile(g) {
  const yr = (g['first-release-date'] || '').slice(0, 4);
  const kind = [...(g['secondary-types'] || []), g['primary-type']].filter(Boolean)[0] || 'Release';
  const artist = credit(g['artist-credit']);
  return `
    <button class="tile" data-action="nav" data-view="album" data-arg="${esc(g.id)}">
      ${artHTML(caa(g.id))}
      <div class="t1">${esc(g.title)}</div>
      <div class="t2">${esc([yr, artist || kind].filter(Boolean).join(', '))}</div>
    </button>`;
}
/* Used for links saved before the Deezer catalog, and for artists Deezer lacks. */
async function viewArtistMB(v, tok) {
  v._artistTop = null;
  const id = S.arg;
  v.innerHTML = `${backBtn()}<div class="loading">Loading artist</div>`;
  try {
    // url-rels piggybacks on the artist lookup, so profile-photo discovery does
    // not add another MusicBrainz request.
    const a = await mb(`artist/${id}?inc=url-rels`);
    if (!live(tok)) { return; }
    const life = a['life-span'] || {};
    const years = life.begin
      ? `from ${life.begin.slice(0, 4)}${life.ended && life.end ? ' to ' + life.end.slice(0, 4) : ''}`
      : '';
    const facts = [a.disambiguation, a.area?.name, years].filter(Boolean).map(x => `<span>${esc(x)}</span>`).join('');
    v.innerHTML = `${backBtn()}
      ${heroHTML(`<div class="hero-art round" id="artistHeroArt">${monoHTML(a.name, 'width:100%;height:100%;font-size:72px')}</div>`,
        esc(a.type || 'Artist'), esc(a.name), facts)}
      <div id="disco"><div class="loading">Loading discography</div></div>`;
    hydrateArtistImage(a, tok);

    const noSecondary = g => !(g['secondary-types'] || []).length;
    const groups = [
      ['Studio albums', g => isStudioAlbum(g)],
      ['EPs', g => g['primary-type'] === 'EP' && noSecondary(g)],
      ['Singles', g => g['primary-type'] === 'Single' && noSecondary(g)],
      ['Live, compilations and more', () => true]
    ];
    const byDate = (x, y) => (x['first-release-date'] || '9999-99-99').localeCompare(y['first-release-date'] || '9999-99-99');
    const renderDisco = all => {
      if (!live(tok)) { return; }
      const used = new Set();
      let html = '';
      for (const [label, test] of groups) {
        const list = all.filter(g => !used.has(g.id) && test(g)).sort(byDate);
        list.forEach(g => used.add(g.id));
        if (list.length) {
          html += `
            <section class="rsec">
              <h2>${label} <span class="dim" style="font-weight:500">${list.length}</span></h2>
              ${grid(list.map(albumTile).join(''))}
            </section>`;
        }
      }
      $('#disco').innerHTML = html || `<p class="muted">MusicBrainz has no releases listed for this artist.</p>`;
    };

    // Render the first 100 releases immediately. Very large discographies keep
    // loading in the background instead of holding the entire artist page hostage.
    const first = await mb(`release-group?artist=${id}&limit=100&offset=0`);
    if (!live(tok)) { return; }
    const all = [...(first['release-groups'] || [])];
    const total = first['release-group-count'] || all.length;
    renderDisco(all);
    for (let off = 100; off < total; off += 100) {
      const d = await mb(`release-group?artist=${id}&limit=100&offset=${off}`);
      if (!live(tok)) { return; }
      all.push(...(d['release-groups'] || []));
      renderDisco(all);
    }
  } catch (e) {
    if (live(tok)) {
      v.innerHTML = `${backBtn()}<p class="err">Couldn’t load this artist: ${esc(e.message)}</p>`;
    }
  }
}

const albumEdition = new Map();

async function viewAlbumMB(v, tok) {
  const rgid = S.arg;
  v.innerHTML = `${backBtn()}<div class="loading">Loading album</div>`;
  try {
    const d = await mb(`release?release-group=${rgid}&limit=100&inc=media`);
    if (!live(tok)) { return; }
    const rels = (d.releases || []).filter(r => (r.media || []).some(m => m['track-count'] > 0));
    if (!rels.length) {
      v.innerHTML = `${backBtn()}<p class="muted">MusicBrainz has no tracklist for this release yet.</p>`;
      return;
    }
    // Prefer an official CD/digital release from a major market.
    const score = r => (r.status === 'Official' ? 100 : 0)
      + ((r.media || []).some(m => /Digital|CD/.test(m.format || '')) ? 10 : 0)
      + (['XW', 'US', 'GB'].includes(r.country) ? 5 : 0)
      + (r.date ? 3 : 0);
    rels.sort((a, b) => score(b) - score(a) || (a.date || '9999').localeCompare(b.date || '9999'));
    const relId = albumEdition.get(rgid) || rels[0].id;
    const rel = await mb(`release/${relId}?inc=recordings+artist-credits`);
    if (!live(tok)) { return; }

    const albArtist = credit(rel['artist-credit']);
    const albArtistId = rel['artist-credit']?.[0]?.artist?.id || '';
    const tracks = (rel.media || []).flatMap(m => (m.tracks || []).map(t => mkTrack({
      title: t.title,
      artist: credit(t['artist-credit']) || albArtist,
      artistId: t['artist-credit']?.[0]?.artist?.id || albArtistId,
      album: rel.title,
      rgid,
      art: caa(rgid),
      dur: t.length || t.recording?.length,
      mbid: t.recording?.id,
      source: 'mb',
      pos: t.number,
      disc: m.position
    })));
    const total = tracks.reduce((s, t) => s + (t.dur || 0), 0);

    const edLabel = r => [
      r.date || 'Undated',
      r.country,
      [...new Set((r.media || []).map(m => m.format).filter(Boolean))].join(' + '),
      `${(r.media || []).reduce((s, m) => s + (m['track-count'] || 0), 0)} tracks`,
      r.disambiguation
    ].filter(Boolean).join(', ');
    const editionPicker = when(rels.length > 1, () => `
      <label class="row" style="margin-left:auto;gap:8px">
        <span class="muted" style="font-size:13px">Edition</span>
        <select class="input" id="edition" style="width:auto;max-width:340px;padding:7px 10px">
          ${rels.map(r => `<option value="${esc(r.id)}" ${r.id === relId ? 'selected' : ''}>${esc(edLabel(r))}</option>`).join('')}
        </select>
      </label>`);
    const artistButton = albArtistId
      ? `<button class="link" data-action="nav" data-view="artist" data-arg="${esc(albArtistId)}">${esc(albArtist)}</button>`
      : `<span>${esc(albArtist)}</span>`;

    v.innerHTML = `${backBtn()}
      ${heroHTML(artHTML(caa(rgid, 500), 'hero-art'), 'Album', esc(rel.title),
        `${artistButton}<span>${esc((rel.date || '').slice(0, 4))}</span><span>${tracks.length} tracks, ${fmt(total)}</span>`)}
      ${playButtons('alb', { playlist: true, extra: editionPicker })}
      ${trackList(tracks, 'album', { art: false })}`;
    v._albumTracks = tracks;
    v._albumCtx = null; // not a catalog album: playing it doesn't make a home tile
    $('#edition')?.addEventListener('change', e => {
      albumEdition.set(rgid, e.target.value);
      renderView(true);
    });
  } catch (e) {
    if (live(tok)) {
      v.innerHTML = `${backBtn()}<p class="err">Couldn’t load this album: ${esc(e.message)}</p>`;
    }
  }
}

/* =============================================================================
   JS-29  HOME
   The search page with nothing typed: greeting, quick tiles and rows of cards.
   ============================================================================= */

/* The search page with nothing typed is Muse's home, laid out like a streaming service's
   front page: a greeting, quick tiles for what you played lately, then rows of cards that
   scroll sideways:
     Recently played        the songs you started lately (S.recent)
     Made for you           a mix for each artist you play most (Deezer's radio for them)
     More like …            songs like the artist you played last
     Trending on YouTube    YouTube's music chart for your country
     YouTube charts         YouTube Music's Top 100 playlists
     Popular playlists, Top songs, Popular albums, Popular artists: Deezer's charts
   Deezer needs no key and costs nothing. The YouTube rows are plain reads (1 unit each of
   the key's 10,000 a day, not one of the 100 searches) and are kept for 6 hours; their
   songs come with their video, so playing them never needs a search either. Everything
   is cached (mp.homeCache), so the page draws at once from the last visit and quietly
   refreshes whatever is out of date. */
const HOME_TTL = {
  dz: 60 * 60e3,      // Deezer's charts: an hour
  yt: 6 * 60 * 60e3,  // YouTube's: six hours
  taste: 60 * 60e3    // the mixes, unless the artists you play change first
};
const Home = Object.assign({ dz: null, yt: null, taste: null }, store.get('homeCache', {}));
const homeBusy = {};
const homeFailed = {};

/* YouTube Music's chart playlists (global, plus the US ones for US listeners). */
const YT_CHARTS = [
  ['PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i', 'global'],  // Top 100 Songs Global
  ['PL4fGSI1pDJn5kI81J1fYWK5eZRl1zJ5kM', 'global'],  // Top 100 Music Videos Global
  ['PL4fGSI1pDJn6O1LS0XSdF3RyO0Rq_LDeI', 'US'],      // Top 100 Songs United States
  ['PL4fGSI1pDJn69On1f-8NAvX_CYlx7QyZc', 'US']       // Top 100 Music Videos United States
];

/* "Good morning" / "Good afternoon" / "Good evening". */
function greeting() {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) { return 'Good morning'; }
  return h >= 12 && h < 18 ? 'Good afternoon' : 'Good evening';
}

/* Sharper artwork on high-density screens (Deezer serves several sizes). */
const cardArt = u => devicePixelRatio > 1.25 ? bigArt(u, 500) : u;

/* ---------- What you've been playing ---------- */
const RECENT_MAX = 40;
const RECENT_CTX_MAX = 12;

/* A song starting adds it to Recently played (newest first, each song once). */
function noteRecent(t) {
  if (!t || (!t.title && !t.ytId)) { return; }
  const k = trackKey(t);
  S.recent = [clean(t), ...S.recent.filter(x => trackKey(x) !== k)].slice(0, RECENT_MAX);
  store.set('recent', S.recent);
  homeUpdate('recent');
}

/* Playing a whole playlist, album or mix adds it to the quick tiles at the top of home:
   { kind: 'playlist' | 'album' | 'dz' | 'yt' | 'mix' | 'local', id, name, art }. */
function noteContext(c) {
  if (!c) { return; }
  S.recentCtx = [c, ...S.recentCtx.filter(x => !(x.kind === c.kind && x.id === c.id))].slice(0, RECENT_CTX_MAX);
  store.set('recentCtx', S.recentCtx);
  homeUpdate('quick');
}

/* The artists you play most, newest plays counting most: [{ name, id }]. Recently played
   gives names with Deezer ids; the play counts kept for auto-download add the songs you
   played before Recently played existed (names only, looked up later). */
function homeTopArtists(n = 6) {
  const score = new Map();
  const add = (name, id, w) => {
    const k = norm(name);
    if (!k) { return; }
    const e = score.get(k) || { name, id: '', s: 0 };
    e.s += w;
    if (!e.id && id && !isMbid(id)) {
      e.id = String(id);
    }
    if (e.name === k && name !== k) {
      e.name = name; // a properly capitalized name beats the lowercased one from the counts
    }
    score.set(k, e);
  };
  S.recent.forEach((t, i) => add(primaryArtist(t.artist), t.artistId, 1.2 * Math.pow(0.93, i)));
  for (const [key, count] of Object.entries(S.plays)) {
    const artist = key.split('|')[0];
    add(artist.split(/ (?:feat|ft|featuring|with) /)[0], '', 0.35 * Math.log2(1 + count));
  }
  return [...score.values()].sort((a, b) => b.s - a.s).slice(0, n);
}

/* A Deezer artist id for a name ('' when Deezer doesn't know them), remembered. */
const artistIds = store.get('artistIds', {});

async function artistIdFor(name) {
  const k = norm(name);
  if (k in artistIds) { return artistIds[k]; }
  let id = '';
  try {
    const r = await dz(`search/artist?q=${enc(name)}&limit=3`);
    const hit = (r.data || []).find(a => norm(a.name) === k) || (r.data || [])[0];
    id = hit && norm(hit.name) === k ? String(hit.id) : '';
  } catch {
    return '';
  }
  artistIds[k] = id;
  store.set('artistIds', artistIds);
  return id;
}

/* ---------- Loading ---------- */
const slimAlbum = a => ({
  id: String(a.id),
  title: a.title,
  artist: a.artist?.name || '',
  art: dzImg(a.cover_medium)
});

const slimArtist = a => ({
  id: String(a.id),
  name: a.name,
  pic: dzImg(a.picture_medium)
});

/* Deezer's charts, all in one request. */
async function homeFetchDz() {
  const c = await dz('chart/0?limit=20');
  return {
    at: Date.now(),
    tracks: (c.tracks?.data || []).map(t => clean(dzTrack(t))),
    albums: (c.albums?.data || []).map(slimAlbum),
    artists: (c.artists?.data || []).map(slimArtist),
    playlists: (c.playlists?.data || []).map(p => ({
      id: String(p.id),
      title: p.title,
      n: p.nb_tracks || 0,
      art: dzImg(p.picture_medium)
    }))
  };
}

/* YouTube's trending music videos and its chart playlists: two 1-unit reads. */
async function homeFetchYt() {
  const region = ytRegion();
  const ids = YT_CHARTS.filter(([, where]) => where === 'global' || where === region).map(([id]) => id);
  // A failed read (a bad or restricted key, quota used up) isn't an empty answer: if both
  // fail it's an error (asked again in five minutes), and if one does, what came back is
  // kept for half an hour instead of six.
  let failed = 0;
  let err = null;
  const soft = p => p.catch(e => {
    failed++;
    err = e;
    return { items: [] };
  });
  const [trend, lists] = await Promise.all([
    soft(ytGet('videos', {
      part: 'snippet,contentDetails,status',
      chart: 'mostPopular',
      videoCategoryId: '10',
      regionCode: region,
      maxResults: '24'
    })),
    soft(ytGet('playlists', {
      part: 'snippet,contentDetails',
      id: ids.join(','),
      maxResults: '10'
    }))
  ]);
  if (failed === 2) {
    throw err;
  }
  const order = new Map(ids.map((id, i) => [id, i]));
  return {
    at: failed ? Date.now() - HOME_TTL.yt + 30 * 60e3 : Date.now(),
    trending: ytItemsToTracks(trend.items || [], region),
    charts: (lists.items || []).sort((a, b) => order.get(a.id) - order.get(b.id)).map(p => ({
      id: p.id,
      title: decodeHtml(p.snippet?.title || 'YouTube playlist'),
      n: p.contentDetails?.itemCount || 0,
      art: p.snippet?.thumbnails?.high?.url || p.snippet?.thumbnails?.medium?.url || ''
    }))
  };
}

/* Video resources (videos.list) → playable tracks with their lengths. */
function ytItemsToTracks(items, region = ytRegion()) {
  return items.filter(it => ytPlayable(it, region)).map(it => {
    const t = ytTrackFromCand({
      id: it.id,
      title: decodeHtml(it.snippet?.title || ''),
      channel: decodeHtml(it.snippet?.channelTitle || ''),
      thumb: it.snippet?.thumbnails?.medium?.url || ''
    });
    t.dur = ytSeconds(it.contentDetails?.duration) * 1000;
    return clean(t);
  });
}

/* Your mixes and "More like …", from the artists you play most. */
async function homeFetchTaste(top, key) {
  // Artists met for the first time have no Deezer id yet: looked up together, not one by one.
  await Promise.all(top.filter(a => !a.id).map(async a => {
    a.id = await artistIdFor(a.name);
  }));
  const known = top.filter(a => a.id);
  const mixes = await Promise.all(known.slice(0, 6).map(async a => {
    const [info, rel] = await Promise.all([
      dz(`artist/${a.id}`).catch(() => null),
      dz(`artist/${a.id}/related?limit=3`).catch(() => null)
    ]);
    return {
      id: a.id,
      name: info?.name || a.name,
      art: dzImg(info?.picture_big) || dzImg(info?.picture_medium),
      with: (rel?.data || []).map(r => r.name).filter(n => norm(n) !== norm(info?.name || a.name)).slice(0, 3)
    };
  }));
  // "More like …" follows the artist of the song you played last (or your favorite).
  let seed = null;
  const last = S.recent.find(t => t.source !== 'local' || t.artist);
  if (last) {
    const name = primaryArtist(last.artist);
    const id = last.artistId && !isMbid(last.artistId) ? String(last.artistId) : await artistIdFor(name);
    seed = id ? { id, name } : null;
  }
  seed ||= known[0] ? { id: known[0].id, name: mixes[0]?.name || known[0].name } : null;
  let like = null;
  if (seed) {
    const r = await dz(`artist/${seed.id}/radio?limit=40`).catch(() => null);
    const played = new Set(S.recent.map(trackKey));
    let own = 0;
    const tracks = (r?.data || []).map(t => clean(dzTrack(t))).filter(t => {
      if (played.has(trackKey(t))) { return false; }
      // A few of the artist's own songs, mostly others like them.
      if (t.artistId === seed.id) {
        own++;
        return own <= 3;
      }
      return true;
    }).slice(0, 16);
    like = { artist: seed.name, tracks };
  }
  return { at: Date.now(), key, mixes, like };
}

/* Fetch one part of the page, keep it, and redraw the rows that show it. A part that fails
   keeps what it had (or stays hidden) and isn't asked for again for five minutes. */
async function homeGet(part, fetcher, sections) {
  if (homeBusy[part] || Date.now() - (homeFailed[part] || 0) < 5 * 60e3) { return; }
  homeBusy[part] = true;
  homeUpdate(...sections); // shows the loading cards where nothing is cached yet
  try {
    Home[part] = await fetcher();
    store.set('homeCache', { dz: Home.dz, yt: Home.yt, taste: Home.taste });
  } catch (e) {
    console.info('Home: couldn’t load', part, e.message); // the row just stays hidden
    homeFailed[part] = Date.now();
  } finally {
    homeBusy[part] = false;
    homeUpdate(...sections);
  }
}

/* A new YouTube key: home's YouTube rows are fetched again with it, right away. */
function homeKeyChanged() {
  Home.yt = null;
  delete homeFailed.yt;
}

/* Refresh whatever is missing or out of date. */
function homeLoad() {
  const now = Date.now();
  if (!Home.dz || now - Home.dz.at > HOME_TTL.dz) {
    homeGet('dz', homeFetchDz, ['dzpl', 'top', 'albums', 'artists']);
  }
  if (S.settings.ytKey && (!Home.yt || now - Home.yt.at > HOME_TTL.yt)) {
    homeGet('yt', homeFetchYt, ['trending', 'ytpl']);
  }
  const top = homeTopArtists();
  const key = top.map(a => norm(a.name)).join('|') + '#' + (S.recent[0] ? norm(primaryArtist(S.recent[0].artist)) : '');
  if (top.length && (!Home.taste || Home.taste.key !== key || now - Home.taste.at > HOME_TTL.taste)) {
    homeGet('taste', () => homeFetchTaste(top, key), ['mixes', 'like', 'quick']);
  }
}

/* ---------- Drawing ---------- */
/* Song cards: clicking one plays that song on its own (like a search result); ⋯ has the
   usual song menu. They're registered as a list, so the row actions work on them. */
function songCards(tracks, key) {
  // One list per home row, under the row's name: redrawing a row (Recently played changes
  // with every song) replaces its list instead of adding another.
  const lid = 'H' + key;
  LISTS.set(lid, { tracks, ctx: 'search', start: 0, art: true, shown: tracks.length, owner: 'view' });
  const c = cur();
  return tracks.map((t, i) => `
    <div class="card ${sameTrack(t, c) ? 'cur' : ''}" data-list="${lid}" data-i="${i}" data-action="row-play" role="button" tabindex="0">
      <div class="card-art">
        ${artHTML(cardArt(t.art))}
        <span class="card-play" aria-hidden="true">${svg('play', 'f')}</span>
      </div>
      <div class="card-t1">${esc(t.title)}</div>
      <div class="card-t2">${esc(t.artist)}</div>
      <button class="card-more" data-action="row-menu" aria-label="More options for ${esc(t.title)}">${svg('more')}</button>
    </div>`).join('');
}

/* A card that opens a page (playlist, mix, album, artist), with a play button for the
   whole thing. */
function pageCard({ view, arg, play, art, t1, t2, round = false }) {
  return `
    <div class="card" data-action="nav" data-view="${esc(view)}" data-arg="${esc(arg)}" role="button" tabindex="0">
      <div class="card-art ${round ? 'round' : ''}">
        ${art}
        <button class="card-play" ${play} aria-label="Play ${esc(t1)}">${svg('play', 'f')}</button>
      </div>
      <div class="card-t1">${esc(t1)}</div>
      <div class="card-t2">${t2}</div>
    </div>`;
}

/* A mix's cover: the artist's photo with the accent color's band and their name. */
const mixArt = (m, cls = '') => `
  <div class="art mix-art ${cls}">
    ${m.art ? `<img loading="lazy" decoding="async" alt="" src="${esc(m.art)}" data-fail="hide">` : ''}
    <span class="mix-tag">Mix</span>
    <span class="mix-band">${esc(m.name)}</span>
  </div>`;

/* "Radiohead, Portishead, Massive Attack and more" (each name once). */
const withList = names => {
  const once = [...new Set(names.filter(Boolean))];
  return once.length ? `${once.join(', ')} and more` : '';
};

/* A titled row of cards. `more` adds Show all (a page argument for the list view). */
function shelf(key, title, cards, { more = '', kicker = '' } = {}) {
  const head = `
    <div class="rsec-head">
      <h2>${when(kicker, `<span class="kicker">${esc(kicker)}</span> `)}${esc(title)}</h2>
      ${when(more, `<button data-action="nav" data-view="list" data-arg="${esc(more)}">Show all</button>`)}
    </div>`;
  return `
    <section class="home-sec" data-sec="${key}">
      ${head}
      <div class="shelf-wrap">
        <button class="shelf-btn prev" data-action="shelf" data-dir="-1" aria-label="Scroll back">${svg('back')}</button>
        <div class="shelf">${cards}</div>
        <button class="shelf-btn next" data-action="shelf" data-dir="1" aria-label="Scroll on">${svg('back')}</button>
      </div>
    </section>`;
}

const skelCards = (n = 7) => `
  <div class="card skel-card"><div class="skel" style="aspect-ratio:1"></div>
    <div class="skel" style="height:12px;width:80%;margin-top:8px"></div>
    <div class="skel" style="height:10px;width:55%;margin-top:6px"></div></div>`.repeat(n);

/* An empty placeholder keeps each row's place on the page, so it can be filled in later. */
const homeSlot = key => `<section class="home-sec" data-sec="${key}" hidden></section>`;

/* Home's rows: title, the cached list, its cards, shelf options, and which download
   (Home.dz, .yt or .taste) shows loading cards until its first copy arrives. */
const HOME_ROWS = {
  recent: () => ({ title: 'Recently played', list: S.recent.slice(0, 20), cards: l => songCards(l, 'recent'), opts: { more: 'recent' } }),
  mixes: () => ({
    title: 'Made for you',
    list: Home.taste?.mixes || [],
    loading: 'taste',
    skel: 5,
    cards: l => l.map(m => pageCard({
      view: 'list',
      arg: 'mix:' + m.id,
      play: `data-action="home-play" data-kind="mix" data-id="${esc(m.id)}"`,
      art: mixArt(m),
      t1: `${m.name} Mix`,
      t2: esc(withList([m.name, ...m.with].slice(0, 3)))
    })).join('')
  }),
  like: () => ({ title: Home.taste?.like?.artist, list: Home.taste?.like?.tracks || [], cards: l => songCards(l, 'like'), opts: { kicker: 'More like' } }),
  trending: () => ({ title: 'Trending on YouTube', list: Home.yt?.trending || [], loading: 'yt', cards: l => songCards(l, 'trending'), opts: { more: 'yt:trending' } }),
  ytpl: () => ({
    title: 'YouTube charts',
    list: Home.yt?.charts || [],
    cards: l => l.map(p => pageCard({
      view: 'list',
      arg: 'yt:' + p.id,
      play: `data-action="home-play" data-kind="yt" data-id="${esc(p.id)}"`,
      art: artHTML(p.art),
      t1: p.title,
      t2: `YouTube Music${p.n ? ` · ${p.n} songs` : ''}`
    })).join('')
  }),
  dzpl: () => ({
    title: 'Popular playlists',
    list: Home.dz?.playlists || [],
    loading: 'dz',
    cards: l => l.map(p => pageCard({
      view: 'list',
      arg: 'dz:' + p.id,
      play: `data-action="home-play" data-kind="dz" data-id="${esc(p.id)}"`,
      art: artHTML(cardArt(p.art)),
      t1: p.title,
      t2: `Playlist${p.n ? ` · ${p.n} songs` : ''}`
    })).join('')
  }),
  top: () => ({ title: 'Top songs right now', list: Home.dz?.tracks || [], cards: l => songCards(l, 'top'), opts: { more: 'dz:chart' } }),
  albums: () => ({
    title: 'Popular albums',
    list: Home.dz?.albums || [],
    cards: l => l.map(a => pageCard({
      view: 'album',
      arg: a.id,
      play: `data-action="album-play" data-id="${esc(a.id)}"`,
      art: artHTML(cardArt(a.art)),
      t1: a.title,
      t2: esc(a.artist)
    })).join('')
  }),
  artists: () => ({
    title: 'Popular artists',
    list: Home.dz?.artists || [],
    cards: l => l.map(a => pageCard({
      view: 'artist',
      arg: a.id,
      play: `data-action="artist-play" data-id="${esc(a.id)}"`,
      art: faceHTML(a.name, cardArt(a.pic), 40),
      t1: a.name,
      t2: 'Artist',
      round: true
    })).join('')
  })
};

/* One row of the page, from what's cached (loading cards while the first copy loads). */
function homeSection(key) {
  const row = Object.hasOwn(HOME_ROWS, key) ? HOME_ROWS[key]() : null;
  if (row?.list.length) { return shelf(key, row.title, row.cards(row.list), row.opts); }
  if (row?.loading && !Home[row.loading] && homeBusy[row.loading]) {
    return shelf(key, row.title, skelCards(row.skel));
  }
  return homeSlot(key);
}

/* The quick tiles: Liked Songs first (once you've liked a song; it's the way to get to
   them), then what you played lately, then your playlists, then your mixes (up to 8). */
function homeQuickItems() {
  const items = [];
  const seen = new Set();
  const add = it => {
    const k = it.kind + ':' + it.id;
    if (!seen.has(k) && items.length < 8) {
      seen.add(k);
      items.push(it);
    }
  };
  const fromPlaylist = p => ({ kind: 'playlist', id: p.id, name: p.name, p });
  const local = { kind: 'local', id: 'local', name: 'Local files' };
  if (S.liked.length) {
    add(LIKED_CTX);
  }
  for (const c of S.recentCtx) {
    if (c.kind === 'playlist') {
      const p = getPl(c.id);
      if (p) {
        add(fromPlaylist(p));
      }
    } else if (c.kind === 'local') {
      if (LocalLib.meta.size) {
        add(local);
      }
    } else if (c.kind !== 'liked') {
      add(c);
    }
  }
  for (const p of [...S.playlists].reverse()) {
    add(fromPlaylist(p));
  }
  for (const m of Home.taste?.mixes || []) {
    add({ kind: 'mix', id: m.id, name: `${m.name} Mix`, art: m.art });
  }
  if (LocalLib.meta.size) {
    add(local);
  }
  return items;
}

function quickTile(it) {
  let art;
  let nav;
  if (it.kind === 'playlist') {
    const arts = [...new Set(it.p.tracks.map(t => t.art).filter(Boolean))].slice(0, 4);
    art = it.p.cover
      ? artHTML(it.p.cover)
      : arts.length >= 4 ? `<div class="mosaic">${arts.map(a => artHTML(a)).join('')}</div>` : artHTML(arts[0] || '');
    nav = `data-view="playlist" data-arg="${esc(it.id)}"`;
  } else if (it.kind === 'local' || it.kind === 'liked') {
    art = '';
    nav = `data-view="${esc(it.kind)}"`;
  } else if (it.kind === 'album') {
    art = artHTML(it.art);
    nav = `data-view="album" data-arg="${esc(it.id)}"`;
  } else {
    art = artHTML(it.art);
    nav = `data-view="list" data-arg="${esc(it.kind + ':' + it.id)}"`;
  }
  // Local files and Liked Songs have an icon on the accent color instead of a cover.
  const icon = { local: svg('note'), liked: svg('heart', 'f') }[it.kind];
  const artBox = icon
    ? `<div class="qt-art icon">${icon}</div>`
    : `<div class="qt-art">${art}</div>`;
  return `
    <div class="qt" data-action="nav" ${nav} role="button" tabindex="0">
      ${artBox}
      <span class="qt-name">${esc(it.name)}</span>
      <button class="qt-play" data-action="home-play" data-kind="${esc(it.kind)}" data-id="${esc(it.id)}" aria-label="Play ${esc(it.name)}">${svg('play', 'f')}</button>
    </div>`;
}

function homeQuickHTML() {
  const items = homeQuickItems();
  return items.length
    ? `<div class="quick" data-sec="quick">${items.map(quickTile).join('')}</div>`
    : `<div class="quick" data-sec="quick" hidden></div>`;
}

const HOME_ORDER = ['recent', 'mixes', 'like', 'trending', 'dzpl', 'ytpl', 'top', 'albums', 'artists'];

function homeHTML() {
  const fresh = !S.recent.length && !S.playlists.length;
  return `
    <div class="home" id="home">
      <h1 class="home-hi">${greeting()}</h1>
      ${when(fresh, `<p class="home-note">Play a few songs and Muse will start making mixes for you.</p>`)}
      ${homeQuickHTML()}
      ${HOME_ORDER.map(homeSection).join('')}
    </div>`;
}

/* Draw home into the search page's results box and refresh what's out of date. */
function renderHome(box) {
  box.dataset.q = '';
  box.innerHTML = homeHTML();
  shelfEdges();
  homeLoad();
}

/* Redraw some rows in place (when home is showing), keeping the others' scroll positions. */
function homeUpdate(...keys) {
  const home = $('#home');
  if (!home || !home.isConnected) { return; }
  for (const k of keys) {
    const old = home.querySelector(`[data-sec="${k}"]`);
    if (old) {
      old.outerHTML = k === 'quick' ? homeQuickHTML() : homeSection(k);
    }
  }
  shelfEdges();
}

/* The scroll arrows show only where there's more to see. */
function shelfEdge(s) {
  const w = s.parentElement;
  w.classList.toggle('can-prev', s.scrollLeft > 4);
  w.classList.toggle('can-next', s.scrollLeft + s.clientWidth < s.scrollWidth - 4);
}

function shelfEdges() {
  $$('.shelf').forEach(shelfEdge);
}

document.addEventListener('scroll', e => {
  if (e.target.classList?.contains('shelf')) {
    shelfEdge(e.target);
  }
}, true);

let shelfT = 0;
addEventListener('resize', () => {
  clearTimeout(shelfT);
  shelfT = setTimeout(() => shelfEdges(), 150);
});

/* =============================================================================
   JS-30  LIST PAGES
   Recently played, artist mixes, Deezer playlists and charts, YouTube playlists and trending,
   opened from home; homePlay() plays one straight from its card.
   ============================================================================= */

/* What a list page shows, by its argument:
     recent       Recently played
     mix:<id>     an artist's mix (Deezer's radio for them)
     dz:<id>      a Deezer playlist; dz:chart is Deezer's top 100
     yt:<id>      a YouTube playlist; yt:trending is YouTube's trending music
   Loaded pages are kept for half an hour. */
const collCache = new Map();

const COLL_LOADERS = new Map(Object.entries({
  recent: () => ({
    label: 'Your history',
    title: 'Recently played',
    tracks: S.recent.slice(),
    rowCtx: 'search', // a song here plays on its own, like in search
    cover: artHTML(S.recent[0]?.art || '', 'hero-art'),
    noCache: true
  }),
  mix: async id => {
    const [info, radio, top, related] = await Promise.all([
      dz(`artist/${id}`),
      dz(`artist/${id}/radio?limit=50`),
      dz(`artist/${id}/top?limit=3`).catch(() => null),
      dz(`artist/${id}/related?limit=3`).catch(() => null)
    ]);
    // The artist's best-known song first, then the radio (no repeats).
    const tracks = [];
    const seen = new Set();
    for (const t of [...(top?.data || []).slice(0, 1), ...(radio.data || [])]) {
      const x = dzTrack(t);
      if (!seen.has(trackKey(x))) {
        seen.add(trackKey(x));
        tracks.push(x);
      }
    }
    const rel = related?.data || [];
    const m = { name: info.name, art: dzImg(info.picture_big) || dzImg(info.picture_medium) };
    return {
      label: 'Mix',
      title: `${info.name} Mix`,
      desc: withList([info.name, ...rel.map(r => r.name)]),
      tracks,
      cover: mixArt(m, 'hero-art'),
      coverUrl: m.art,
      ctx: { kind: 'mix', id, name: `${info.name} Mix`, art: m.art }
    };
  },
  'dz:chart': async () => {
    const r = await dz('chart/0/tracks?limit=100');
    const tracks = (r.data || []).map(t => dzTrack(t));
    return {
      label: 'Chart',
      title: 'Top songs right now',
      by: 'Deezer',
      tracks,
      cover: artHTML(cardArt(tracks[0]?.art || ''), 'hero-art'),
      ctx: null
    };
  },
  dz: async id => {
    const p = await dz(`playlist/${id}`);
    let tracks = (p.tracks?.data || []).map(t => dzTrack(t));
    // Long playlists come in pages.
    let next = p.tracks?.next;
    while (next && tracks.length < 500) {
      const more = await dz(dzPath(next));
      tracks = tracks.concat((more.data || []).map(t => dzTrack(t)));
      next = more.next;
    }
    const art = dzImg(p.picture_big) || dzImg(p.picture_medium);
    return {
      label: 'Playlist',
      title: p.title,
      desc: p.description || '',
      by: p.creator?.name || p.user?.name || '',
      tracks,
      cover: artHTML(art, 'hero-art'),
      coverUrl: art,
      ctx: { kind: 'dz', id, name: p.title, art: dzImg(p.picture_medium) }
    };
  },
  'yt:trending': async () => {
    const r = await ytGet('videos', {
      part: 'snippet,contentDetails,status',
      chart: 'mostPopular',
      videoCategoryId: '10',
      regionCode: ytRegion(),
      maxResults: '50'
    });
    const tracks = ytItemsToTracks(r.items || []);
    return {
      label: 'YouTube',
      title: 'Trending on YouTube',
      by: 'YouTube',
      tracks,
      cover: artHTML(tracks[0]?.art || '', 'hero-art'),
      ctx: null
    };
  },
  yt: async id => {
    const [meta, tracks] = await Promise.all([
      ytGet('playlists', { part: 'snippet,contentDetails', id }),
      ytPlaylistTracks(id)
    ]);
    const sn = meta.items?.[0]?.snippet || {};
    const art = sn.thumbnails?.high?.url || sn.thumbnails?.medium?.url || '';
    return {
      label: 'YouTube playlist',
      title: decodeHtml(sn.title || 'YouTube playlist'),
      desc: decodeHtml(sn.description || '').split('\n')[0],
      by: decodeHtml(sn.channelTitle || ''),
      tracks,
      cover: artHTML(art, 'hero-art'),
      coverUrl: art,
      ctx: { kind: 'yt', id, name: decodeHtml(sn.title || 'YouTube playlist'), art }
    };
  }
}));

async function collLoad(arg) {
  const hit = collCache.get(arg);
  if (hit && Date.now() - hit.at < 30 * 60e3) { return hit; }
  const [kind, id] = arg.includes(':') ? [arg.slice(0, arg.indexOf(':')), arg.slice(arg.indexOf(':') + 1)] : [arg, ''];
  const load = COLL_LOADERS.get(arg) || COLL_LOADERS.get(kind);
  if (!load) {
    throw new Error('Unknown page');
  }
  const c = await load(id);
  c.at = Date.now();
  c.rowCtx ||= 'collection';
  if (!c.noCache) {
    // Pages past their half hour go now, so only what was opened lately is kept.
    for (const [k, old] of collCache) {
      if (c.at - old.at >= 30 * 60e3) {
        collCache.delete(k);
      }
    }
    collCache.set(arg, c);
  }
  return c;
}

/* A YouTube playlist's songs (up to 200), with lengths, minus anything that can't play
   here (private, deleted, embedding off, age-restricted, blocked in this country). Reads
   are 50 at a time, 1 unit each. */
async function ytPlaylistTracks(id, max = 200) {
  const items = [];
  let page = '';
  do {
    const j = await ytGet('playlistItems', {
      part: 'snippet,status',
      playlistId: id,
      maxResults: '50',
      ...(page ? { pageToken: page } : {})
    });
    for (const it of j.items || []) {
      const vid = it.snippet?.resourceId?.videoId;
      if (vid && it.status?.privacyStatus !== 'private' && !/^(private|deleted) video$/i.test(it.snippet?.title || '')) {
        items.push(vid);
      }
    }
    page = j.nextPageToken || '';
  } while (page && items.length < max);
  const out = [];
  for (let k = 0; k < items.length; k += 50) {
    const j = await ytGet('videos', {
      part: 'snippet,contentDetails,status',
      id: items.slice(k, k + 50).join(',')
    });
    out.push(...ytItemsToTracks(j.items || []));
  }
  return out;
}

async function viewList(v, tok) {
  const arg = String(S.arg || '');
  v.innerHTML = `${backBtn()}${heroSkeleton(false)}${`<div class="skel" style="height:46px;margin:6px 0"></div>`.repeat(8)}`;
  let c;
  try {
    c = await collLoad(arg);
  } catch (e) {
    if (live(tok)) {
      v.innerHTML = backBtn() + emptyState('Couldn’t load this page', esc(e.message));
    }
    return;
  }
  if (!live(tok)) { return; }
  const n = c.tracks.length;
  const total = c.tracks.reduce((s, t) => s + (t.dur || 0), 0);
  const saveButton = c.rowCtx === 'collection'
    ? `<button class="btn ghost" data-action="coll" data-op="save">${svg('plus')}Save to my playlists</button>`
    : '';
  v.innerHTML = `${backBtn()}
    ${heroHTML(c.cover, esc(c.label), esc(c.title),
      `${when(c.by, `<span>${esc(c.by)}</span>`)}<span>${plural(n, 'song')}</span>${when(total, `<span>${fmt(total)}</span>`)}`,
      when(c.desc, `<p class="hero-desc">${esc(c.desc)}</p>`))}
    ${playButtons('coll', { playlist: true, disabled: !n, extra: saveButton })}
    ${n ? trackList(c.tracks, c.rowCtx, { info: c.ctx, like: c.rowCtx === 'collection' }) : emptyState('Nothing here yet', 'Songs you play show up here.')}`;
  v._coll = c;
}

/* Play a whole playlist, album, mix, Liked Songs or Local files from home (the round play
   buttons). */
async function homePlay(kind, id) {
  try {
    // (In the order chosen on their page.)
    if (kind === 'liked') {
      if (S.liked.length) {
        noteContext(LIKED_CTX);
        playList(sortTracks(S.liked.slice(), listSortOf('liked')), 0, { shuffle: false });
      }
      return;
    }
    if (kind === 'playlist') {
      const p = getPl(id);
      if (p?.tracks.length) {
        noteContext({ kind: 'playlist', id: p.id, name: p.name });
        playList(sortTracks(p.tracks, listSortOf('pl:' + p.id)), 0, { shuffle: false });
      }
      return;
    }
    if (kind === 'local') {
      const tr = localTracks();
      if (tr.length) {
        noteContext({ kind: 'local', id: 'local', name: 'Local files' });
        playList(tr, 0, { shuffle: false });
      }
      return;
    }
    if (kind === 'album') {
      await A['album-play']({ dataset: { id } });
      return;
    }
    const c = await collLoad(`${kind}:${id}`);
    if (c.tracks.length) {
      noteContext(c.ctx);
      playList(c.tracks, 0, { shuffle: false });
    }
  } catch (e) {
    toast(e.message);
  }
}

/* =============================================================================
   JS-31  PLAYLIST, LIKED SONGS, QUEUE AND THEATER VIEWS
   ============================================================================= */

/* ---------- Playlist page ---------- */
function viewPlaylist(v) {
  const p = getPl(S.arg);
  if (!p) {
    v.innerHTML = backBtn() + emptyState('Playlist not found', 'It may have been deleted.');
    return;
  }
  const n = p.tracks.length;
  // Four different covers make a mosaic; otherwise the first cover (or a placeholder).
  const arts = [...new Map(p.tracks.filter(t => t.art).map(t => [t.art, t])).values()].slice(0, 4);
  // An imported Spotify playlist keeps its own cover.
  const cover = p.cover
    ? artHTML(p.cover, 'hero-art')
    : arts.length >= 4
      ? `<div class="hero-art mosaic">${arts.map(t => artHTML(t.art)).join('')}</div>`
      : artHTML(arts[0]?.art || '', 'hero-art');
  const total = p.tracks.reduce((s, t) => s + (t.dur || 0), 0);
  const menuButton = `<button class="icon-btn" data-action="pl" data-op="menu" aria-label="Playlist options">${svg('more')}</button>`;
  const by = listSortOf('pl:' + p.id);
  const body = n
    ? trackList(sortTracks(p.tracks, by), 'playlist', { pid: p.id, like: true, sort: { key: 'pl:' + p.id, by } })
    : emptyState('This playlist is empty',
      'Search for songs and choose Add to playlist from a track’s menu, or drag tracks onto the playlist’s name in the sidebar.',
      searchButton());

  v.innerHTML = `${backBtn()}
    ${heroHTML(cover, 'Playlist', esc(p.name), `<span>${plural(n, 'track')}</span>${when(total, `<span>${fmt(total)}</span>`)}`)}
    ${playButtons('pl', { disabled: !n, extra: dlButtonHTML('pl', p.tracks, p) + menuButton })}
    ${body}`;
}

/* ---------- Liked Songs page ---------- */
function viewLiked(v) {
  const n = S.liked.length;
  const total = S.liked.reduce((s, t) => s + (t.dur || 0), 0);
  const by = listSortOf('liked');
  const body = n
    ? trackList(sortTracks(S.liked.slice(), by), 'liked', { like: true, info: LIKED_CTX, sort: { key: 'liked', by } })
    : emptyState('Songs you like show up here',
      'Click the heart beside a song in search results or a playlist, or the one beside the playing song in the player bar.',
      searchButton());
  v.innerHTML = `${backBtn()}
    ${heroHTML(`<div class="hero-art liked-art">${svg('heart', 'f')}</div>`, 'Playlist', 'Liked Songs',
      `<span>${plural(n, 'song')}</span>${when(total, `<span>${fmt(total)}</span>`)}`)}
    ${playButtons('liked', { playlist: true, disabled: !n, extra: n ? dlButtonHTML('liked', S.liked, LIKED_PL) : '' })}
    ${body}`;
}

/* ---------- Queue page ---------- */
function queueList(tracks, start, limit = Infinity) {
  return trackList(tracks, 'queue', { head: false, start, limit });
}

function viewQueue(v) {
  const c = cur();
  if (!S.queue.length) {
    v.innerHTML = `${backBtn()}<h1 style="margin-bottom:24px">Queue</h1>`
      + emptyState('Your queue is empty', 'Play an album or playlist, or use Add to queue on any track.', searchButton());
    return;
  }
  const upcoming = S.queue.slice(S.index + 1);
  const played = S.queue.slice(0, Math.max(0, S.index));
  const endNote = S.repeat === 'all' ? '. Repeat is on, so the queue starts over.' : '.';

  v.innerHTML = `${backBtn()}
    <div class="row" style="justify-content:space-between;margin-bottom:26px">
      <h1>Queue</h1>
      <div class="row">
        <button class="btn ghost" data-action="queue-save">Save as playlist</button>
        <button class="btn ghost" data-action="queue-clear">Clear</button>
      </div>
    </div>
    ${when(c, () => `<section class="rsec"><h2>Now playing</h2>${queueList([c], S.index)}</section>`)}
    <section class="rsec">
      <h2>Next up ${S.shuffle ? '<span class="dim" style="font-weight:500">shuffled</span>' : ''}</h2>
      ${upcoming.length ? queueList(upcoming, S.index + 1) : `<p class="muted">Nothing after this track${endNote}</p>`}
    </section>
    ${when(played.length, () => `<section class="rsec"><h2 class="muted">Played</h2>${queueList(played, 0)}</section>`)}`;
}

/* ---------- Now playing (theater) page ---------- */
function viewNow(v) {
  const t = cur();
  if (!t) {
    v.innerHTML = backBtn() + emptyState('Nothing is playing', 'Pick a song and its video fills this view.', searchButton());
    return;
  }
  // Cover art shows until the video is on screen; local files keep it (under the visualizer).
  const poster = (playsLocal(t) || S.loadedFor !== t.id) && t.art ? `background-image:url('${esc(bigArt(t.art))}')` : '';
  const vizMode = playsLocal(t) && S.stageMode !== 'art';

  // Like the side panel's, the Up next list keeps its scroll when the theater is redrawn
  // for the same song (a removal, another video match, the stage switch).
  keepUpNextScroll(v, () => {
    v.innerHTML = `
      <div class="now">
        <div class="now-stage" style="${poster}" aria-label="Video"></div>
        <aside class="now-side">
          <div class="now-meta">
            <h1>${esc(t.title)}</h1>
            <div class="sub">${creditLine(t)}</div>
          </div>
          <div class="row">
            <button class="btn ghost" data-action="add-current">${svg('plus')}Add to playlist</button>
            ${when(!playsLocal(t) || vizMode, () => `<button class="btn ghost" data-action="video-full">${svg('full')}${vizMode ? 'Fullscreen visualizer' : 'Fullscreen video'}</button>`)}
          </div>
          ${candsHTML(t, false)}
          ${upNextHTML('')}
        </aside>
      </div>`;
  });
}

/* =============================================================================
   JS-32  IMPORT AND SETTINGS VIEWS
   ============================================================================= */

/* ---------- Import page ---------- */
function spotifyImportHTML() {
  return `
    <div class="row">
      <input class="input" id="spLink" placeholder="Paste a Spotify playlist or album link" style="max-width:460px"
        autocomplete="off" spellcheck="false">
      <button class="btn solid" data-action="sp-link">Import</button>
    </div>`;
}

function viewImport(v) {
  const example = 'Talking Heads - This Must Be the Place&#10;Broadcast - Tears in the Typing Pool&#10;Stereolab - French Disko';
  v.innerHTML = `${backBtn()}
    <h1 style="margin-bottom:10px">Import</h1>
    ${localSectionHTML()}
    <section class="sec">
      <h2>From Spotify</h2>
      <p class="note">Paste a link to any public playlist or album (Share → Copy link in Spotify). It becomes a
        Muse playlist with the same name and songs. No Spotify account needed. You can also paste the link
        straight into the search box.</p>
      ${spotifyImportHTML()}
    </section>
    <section class="sec">
      <h2>Paste a tracklist</h2>
      <p class="note">One song per line as <code>Artist - Title</code>, or paste a CSV that has track name and
        artist columns (Exportify and most playlist exporters work).</p>
      <label class="field"><span>Playlist name</span><input class="input" id="txtName" placeholder="Imported playlist"></label>
      <label class="field"><span>Songs</span><textarea class="input" id="txtBody" placeholder="${example}"></textarea></label>
      <button class="btn solid" data-action="import-text">Create playlist</button>
    </section>`;
  wireDropZone();
}

/* ---------- Settings page ---------- */
const SHORTCUTS = [
  ['<kbd>Space</kbd>', 'Play or pause'],
  ['<kbd>←</kbd> <kbd>→</kbd>', 'Seek 5 seconds'],
  ['<kbd>Shift</kbd> + <kbd>←</kbd> <kbd>→</kbd>', 'Previous or next track'],
  ['<kbd>↑</kbd> <kbd>↓</kbd>', 'Volume'],
  ['<kbd>M</kbd>', 'Mute'],
  ['<kbd>L</kbd>', 'Like or unlike the playing song'],
  ['<kbd>S</kbd> / <kbd>R</kbd>', 'Shuffle / repeat'],
  ['<kbd>V</kbd>', 'Theater view'],
  ['<kbd>P</kbd>', 'Now playing panel'],
  ['<kbd>Q</kbd>', 'Queue'],
  ['<kbd>F</kbd>', 'Fullscreen app'],
  ['<kbd>/</kbd>', 'Search'],
  ['<kbd>Alt</kbd> + <kbd>←</kbd>', 'Back']
];

function viewSettings(v) {
  const cached = Object.keys(S.yt).length;
  const localCount = LocalLib.meta.size;
  let localNote = 'No local files are stored in this browser.';
  if (!LocalLib.ready) {
    localNote = 'Reading your local files…';
  } else if (localCount) {
    localNote = `${localCount.toLocaleString()} local file${localCount === 1 ? ' is' : 's are'} stored in this browser (${localSize()}).`;
  }
  const fileWarning = when(location.protocol === 'file:', () => `
    <div class="callout" style="margin-top:20px"><p>This page is open as a file, so YouTube videos and Spotify links won’t work.
      Close this window and open Muse with <code>start.bat</code>. It runs the app at <code>http://localhost:8765</code>.</p></div>`);
  const shortcuts = SHORTCUTS.map(([keys, what]) => `<span>${keys}</span><span>${what}</span>`).join('\n');

  v.innerHTML = `${backBtn()}
    <h1 style="margin-bottom:10px">Settings</h1>

    <section class="sec">
      <h2>Appearance</h2>
      <label class="field"><span>Theme</span>
        <select class="input" id="themeSel" style="max-width:240px">
          <option value="dark">Dark</option>
          <option value="light">Light</option>
          <option value="system">Match system</option>
        </select>
      </label>
      <label class="field"><span>Accent color</span>
        <select class="input" id="accentSel" style="max-width:240px">
          <option value="violet">Muse Violet (purple)</option>
          <option value="cherry">Cherry (red)</option>
          <option value="aqua">Aqua (green)</option>
        </select>
      </label>
      <label class="field"><span>Visualizer</span>
        <select class="input" id="vizStyleSel" style="max-width:240px">
          ${VIZ_STYLES.map(st => `<option value="${st.id}">${st.name}</option>`).join('')}
        </select>
      </label>
      <p class="note" id="vizStyleNote" style="margin:-6px 0 16px" hidden>This browser can't draw the other styles
        (WebGL, its graphics-card drawing, is turned off), so the bars show instead.</p>
      <button class="btn ghost" data-action="toggle-panel">Now playing panel: ${S.panel ? 'on' : 'off'}</button>
    </section>
    ${fileWarning}

    <section class="sec">
      <h2>YouTube</h2>
      <p class="note">Create an API key in Google Cloud Console with YouTube Data API v3 enabled, and restrict it to
        <code>${esc(location.origin)}/*</code> (README.md has step-by-step instructions). Finding the music video
        for a new song uses one of the 100 YouTube searches Google allows per day (two when the first search turns
        up no real video), so about 50–100 new songs a day. Matches are saved, so replaying a song costs nothing.</p>
      <label class="field"><span>API key</span>
        <input class="input" id="ytKey" type="password" value="${esc(S.settings.ytKey)}" autocomplete="off" spellcheck="false">
      </label>
      <div class="row">
        <button class="btn solid" data-action="save-yt">Save key</button>
        <button class="btn ghost" data-action="test-yt">Test key</button>
      </div>
      <p class="note" style="margin-top:18px">${plural(cached, 'song')} have a saved video match.</p>
      <div class="row"><button class="btn ghost" data-action="clear-yt" ${cached ? '' : 'disabled'}>Clear saved matches</button></div>
    </section>

    <section class="sec">
      <h2>Downloads</h2>
      <p class="note">Save songs’ audio into the <b>Music</b> folder inside Muse. Saved songs start instantly,
        get the visualizer, and still play when YouTube is slow. Use Download on any song, album or playlist.
        A playlist’s songs go in a folder named after it, with a copy in each playlist’s folder when a song is
        in several. Downloads come from YouTube, so only save music you’re allowed to keep.</p>
      <div id="dlStatus">${dlStatusHTML()}</div>
      <label class="check"><input type="checkbox" id="dlAuto" ${S.settings.autoDownload !== false ? 'checked' : ''}>
        Automatically save songs I’ve played 3 times</label>
      <label class="check"><input type="checkbox" id="dlPlay" ${S.settings.playDownloads !== false ? 'checked' : ''}>
        Play saved songs from the Music folder (with the visualizer) instead of the video</label>
      <label class="field" style="margin:22px 0 8px"><span>Songs to download at once</span>
        <select class="input" id="dlParallel" style="max-width:240px">
          <option value="1">1</option>
          <option value="2">2</option>
          <option value="3">3 (recommended)</option>
          <option value="4">4</option>
        </select>
      </label>
      <p class="note">More at once finishes albums and playlists sooner. Without an account, YouTube allows about
        300 songs an hour, so on very long playlists Muse pauses after 250 and carries on by itself.</p>
    </section>

    <section class="sec">
      <h2>Local files</h2>
      <p class="note">${localNote}</p>
      <div class="row"><button class="btn ghost" data-action="clear-local" ${localCount ? '' : 'disabled'}>Clear local files</button></div>
    </section>

    <section class="sec">
      <h2>Library</h2>
      <p class="note">Playlists, liked songs, the queue and video matches are stored in this browser. Export a
        backup to move them to another machine.</p>
      <div class="row">
        <button class="btn ghost" data-action="export-lib">Export backup</button>
        <button class="btn ghost" data-action="import-lib">Restore from backup</button>
      </div>
    </section>

    <section class="sec">
      <h2>Keyboard shortcuts</h2>
      <div class="keys">${shortcuts}</div>
    </section>`;

  const themeSel = $('#themeSel');
  themeSel.value = S.theme;
  themeSel.onchange = () => {
    S.theme = themeSel.value;
    save('theme');
    applyTheme();
  };
  const vizSel = $('#vizStyleSel');
  vizSel.value = vizStyle();
  $('#vizStyleNote').hidden = vgSupported();
  vizSel.onchange = () => {
    S.settings.vizStyle = vizSel.value;
    save('settings');
    if (Viz.shown) {
      vizDraw();
      vizKick();
    }
  };
  const accentSel = $('#accentSel');
  accentSel.value = accentName();
  accentSel.onchange = () => {
    S.accent = accentSel.value;
    save('accent');
    applyTheme();
  };
  $('#dlAuto').onchange = e => {
    S.settings.autoDownload = e.target.checked;
    save('settings');
  };
  $('#dlPlay').onchange = e => {
    S.settings.playDownloads = e.target.checked;
    save('settings');
  };
  const parallelSel = $('#dlParallel');
  parallelSel.value = String(dlParallel());
  parallelSel.onchange = () => {
    S.settings.dlParallel = +parallelSel.value;
    save('settings');
    // Applies right away, even to downloads already running.
    dlApi('/api/dl/config', { parallel: dlParallel() }).then(dlRefresh).catch(() => { });
  };
  dlRefresh();
}

/* =============================================================================
   JS-33  SPOTIFY AND TEXT IMPORT
   A Spotify playlist or album link becomes a Muse playlist (server.py reads it, no account),
   and pasted tracklists or CSV files become playlists too.
   ============================================================================= */

/* ---------- Spotify links ---------- */
/* server.py reads Spotify's public embed page for the link and hands back the
   name and tracklist (browsers can't read open.spotify.com from this page themselves). */
const spLinkRx = /open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?(playlist|album)\/([A-Za-z0-9]{22})|spotify:(playlist|album):([A-Za-z0-9]{22})/;

function parseSpotifyLink(text) {
  const m = String(text || '').match(spLinkRx);
  return m ? { kind: m[1] || m[3], id: m[2] || m[4] } : null;
}

let spLinkBusy = false;
const HELPER_MIN = 2; // server.py version this page needs

async function spImportLink(text) {
  const link = parseSpotifyLink(text);
  if (!link) {
    toast('That doesn’t look like a Spotify playlist or album link');
    return;
  }
  if (spLinkBusy) { return; }
  spLinkBusy = true;
  toast('Reading the playlist from Spotify…', 20000);
  try {
    let r;
    try {
      r = await fetch(`/api/spotify?url=${enc(`https://open.spotify.com/${link.kind}/${link.id}`)}`, { cache: 'no-store' });
    } catch {
      r = null;
    }
    const isJson = r && /json/.test(r.headers.get('content-type') || '');
    const d = isJson ? await r.json().catch(() => ({})) : null;
    // An older helper still running (only reads the first 100 songs) counts as missing.
    if (!d || (r.ok && !(d.helper >= HELPER_MIN))) {
      toast(serverRestartMsg('this'), 10000);
      return;
    }
    if (!r.ok) {
      toast(d.error || 'Couldn’t import that link', 6000);
      return;
    }
    if (!d.tracks?.length) {
      toast('That playlist has no songs Muse can import');
      return;
    }
    const tracks = d.tracks.map(x => mkTrack({
      title: x.title,
      artist: x.artist,
      album: x.album || d.album || '',
      dur: x.dur,
      art: x.art || (d.type === 'album' ? d.cover || '' : ''),
      source: 'spotify'
    }));
    // Importing a link again (as a partial import suggests) updates the playlist it made
    // before, adding the songs it's missing, instead of making a second one.
    const source = `spotify:${link.kind}:${link.id}`;
    let p = S.playlists.find(x => x.source === source);
    let added = tracks.length;
    if (p) {
      const known = trackLookup(p.tracks);
      const fresh = tracks.filter(t => !lookupHas(known, t));
      added = fresh.length;
      p.tracks.push(...fresh.map(clean));
      p.cover ||= d.cover || '';
    } else {
      p = newPlaylist(d.name || 'Spotify import', tracks);
      p.cover = d.cover || '';
      p.source = source;
    }
    save('playlists');
    renderSide();
    // d.partial: Spotify only let the helper read part of a long playlist. Songs Spotify
    // leaves out entirely (your own local files, songs taken off Spotify) are counted too.
    const missing = Math.max(0, (d.total || 0) - d.tracks.length);
    let msg;
    if (d.partial) {
      msg = `Imported ${tracks.length}${d.total > tracks.length ? ' of ' + d.total : ''} songs into ${p.name}. Spotify only shared the first ${tracks.length} this time; import the link again later to try for the rest.`;
    } else if (p.source === source && added !== tracks.length) {
      msg = added ? `Updated ${p.name}: added ${plural(added, 'new song')}.` : `${p.name} is already up to date.`;
    } else {
      msg = `Imported ${tracks.length} songs into ${p.name}.`;
    }
    if (missing && !d.partial) {
      msg += ` ${plural(missing, 'song')} on Spotify couldn’t come over (local files, or no longer on Spotify).`;
    }
    toast(msg, d.partial || missing ? 9000 : 3500);
    nav('playlist', p.id);
    fillFromDeezer(p.id);
  } finally {
    spLinkBusy = false;
  }
}

/* Songs that arrive without artwork (Spotify's short embed list has none) are looked up on
   Deezer in the background, a few at a time. Titles and artists stay as Spotify had them. */
async function fillFromDeezer(playlistId) {
  const pl = () => S.playlists.find(x => x.id === playlistId);
  const todo = (pl()?.tracks || []).filter(t => !t.art && t.title && t.artist);
  let i = 0;
  let changed = 0;
  let lastPaint = Date.now();
  // The search puts each value in double quotes, so quotes inside one ("Heroes") are left out.
  const unquote = s => s.replace(/"/g, '');
  const paint = (final = false) => {
    if (!changed || (!final && Date.now() - lastPaint < 1500)) { return; }
    lastPaint = Date.now();
    save('playlists');
    if (S.view === 'playlist' && S.arg === playlistId) {
      renderView(true);
    }
  };
  const worker = async () => {
    while (i < todo.length && pl()) {
      const t = todo[i++];
      const artist = primaryArtist(t.artist);
      const title = cleanTitle(t.title);
      try {
        const d = await dz(`search?q=${enc(`artist:"${unquote(artist)}" track:"${unquote(title)}"`)}&limit=5`);
        const want = norm(title);
        const who = norm(artist);
        const hit = (d.data || []).find(x => norm(x.artist?.name).includes(who) && norm(cleanTitle(x.title)) === want)
          || (d.data || []).find(x => norm(x.artist?.name).includes(who) && norm(x.title).includes(want));
        if (hit) {
          const m = dzTrack(hit);
          const live = pl()?.tracks.find(x => x.id === t.id);
          if (live) {
            Object.assign(live, {
              art: live.art || m.art,
              album: live.album || m.album,
              rgid: live.rgid || m.rgid,
              artistId: live.artistId || m.artistId,
              dur: live.dur || m.dur
            });
            changed++;
            paint();
          }
        }
      } catch { }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  paint(true);
}

/* ---------- Pasted tracklists and CSV ---------- */
function csvRow(line) {
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          q = false;
        }
      } else {
        cur += c;
      }
    } else if (c === '"') {
      q = true;
    } else if (c === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += c;
    }
  }
  out.push(cur);
  return out.map(s => s.trim());
}

/* The artist column: "Artist Name(s)" or "Artist" itself before anything else that mentions
   an artist. (Exportify puts "Artist URI(s)" first, which made every artist import as a
   spotify:artist: code; an "Album Artist" column could win the same way.) */
function artistColumn(head) {
  const exact = head.findIndex(h => /^(artist name\(s\)|artist names?|artists?|artist\(s\)|performer)$/.test(h));
  if (exact >= 0) { return exact; }
  const named = head.findIndex(h => /artist/.test(h) && !/uri|url|\bid\b|album artist/.test(h));
  return named >= 0 ? named : head.findIndex(h => /artist/.test(h));
}

function parseTracklist(text) {
  const lines = text.replace(/^\ufeff/, '').split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'));
  if (!lines.length) { return []; }
  // Rows copied from a spreadsheet are separated by tabs, CSV files by commas.
  const tabs = lines[0].includes('\t');
  const cells = l => tabs ? l.split('\t').map(x => x.trim()) : csvRow(l);
  const head = cells(lines[0]).map(h => h.toLowerCase());
  const ti = head.findIndex(h => /^(track name|track|title|song|song name|song title|track title|name)$/.test(h));
  const ai = artistColumn(head);
  if (lines.length > 1 && ti >= 0 && ai >= 0) {
    const al = head.findIndex(h => /^(album name|album|album title)$/.test(h));
    const di = head.findIndex(h => /^(duration|length)|^time$/.test(h));
    return lines.slice(1).map(cells).filter(c => c[ti]).map(c => {
      let dur = +c[di] || 0;
      if (dur && dur < 5000) {
        dur *= 1000;
      }
      return mkTrack({
        title: c[ti],
        artist: (c[ai] || '').replace(/\s*;\s*/g, ', '),
        album: al >= 0 ? c[al] : '',
        dur,
        source: 'text'
      });
    });
  }
  return lines.map(l => {
    l = l.replace(/^\d+[.)]\s*/, '').replace(/\s*[\(\[]?\d{1,2}:\d{2}[\)\]]?$/, '');
    // A spreadsheet row: artist, then title.
    const t = l.split('\t').map(x => x.trim()).filter(Boolean);
    if (t.length >= 2) { return mkTrack({ artist: t[0], title: t[1], source: 'text' }); }
    let m = l.match(/^(.+?)\s+[-–—]\s+(.+)$/);
    if (m) { return mkTrack({ artist: m[1], title: m[2], source: 'text' }); }
    // "Title by Artist": a lowercase "by", the last one, so "Stand By Me" stays a title and
    // "Stand By Me by Ben E. King" splits in the right place.
    m = l.match(/^(.+)\s+by\s+(.+?)$/);
    if (m) { return mkTrack({ title: m[1], artist: m[2], source: 'text' }); }
    return mkTrack({ title: l, artist: '', source: 'text' });
  });
}

/* =============================================================================
   JS-34  CLICK ACTIONS
   Every button has data-action="name"; one click listener runs A[name] (grouped below by area).
   listOp() runs the Play / Shuffle / Add to queue / Download / Add to playlist buttons of any
   list. Also restoring a backup file, double-click and right-click on rows.
   ============================================================================= */

/* The Play / Shuffle / Add to queue / Download / Add to playlist buttons above a list of songs.
   A playlist's own Download saves into its folder. `ctx` is what the list is (see noteContext). */
function listOp(op, tracks, el, playlist = null, ctx = null) {
  // Playing a whole album, playlist or mix puts it among home's quick tiles.
  if (ctx && (op === 'play' || op === 'shuffle')) {
    noteContext(ctx);
  }
  if (op === 'play') {
    playList(tracks, 0, { shuffle: false });
  } else if (op === 'shuffle') {
    playList(tracks, Math.floor(Math.random() * tracks.length), { shuffle: true });
  } else if (op === 'queue') {
    addToQueue(tracks);
  } else if (op === 'dl') {
    dlTracks(tracks, { playlist });
  } else {
    openMenu(el, playlistMenuItems(() => tracks));
  }
}

const A = {
  /* ---------- Navigation ---------- */
  nav: el => {
    nav(el.dataset.view, el.dataset.arg || null);
    // Search in the sidebar puts you in the search box. (Home itself doesn't take the
    // keyboard: at launch Space should play, not type a space.)
    if (el.dataset.view === 'search') {
      focusSearch();
    }
  },
  back: () => back(),
  // The logo and name go home (the search page with nothing typed), as a new step in the
  // history so Back returns to the results you were on.
  home: () => {
    if (S.view === 'search' && !S.search.q.trim()) {
      $('#view').scrollTop = 0;
      return;
    }
    syncRoute();
    S.search.q = '';
    pushPage('search', null);
  },
  // A search tab is a step in the history, so Back returns to the tab you were on.
  stype: el => {
    if (S.view === 'search') {
      S.search.q = $('#q')?.value ?? S.search.q;
      syncRoute();
    }
    S.search.type = el.dataset.type;
    pushPage('search', null);
  },
  'artist-name': el => artistByName(el.dataset.name),

  /* ---------- Player bar ---------- */
  play: () => togglePlay(),
  next: () => next(),
  prev: () => prev(),
  shuffle: () => toggleShuffle(),
  repeat: () => cycleRepeat(),
  mute: () => toggleMute(),
  fullscreen: () => toggleFullscreen(),
  'like-current': () => {
    const t = cur();
    if (!t) {
      toast('Nothing is playing');
      return;
    }
    const on = !isLiked(t);
    setLiked(t, on);
    if (on) {
      $('#bLike').classList.add('pop');
    }
  },
  'add-current': el => {
    const t = cur();
    if (!t) {
      toast('Nothing is playing');
      return;
    }
    openMenu(el, playlistMenuItems(() => [t]));
  },
  'toggle-panel': () => {
    S.panel = !S.panel;
    save('panel');
    $('#app').classList.toggle('nopanel', !S.panel);
    if (S.view === 'settings') {
      renderView(true);
    }
    renderPanel(true);
    updateTransport();
    requestAnimationFrame(placePlayer);
    if (S.panel && innerWidth <= 1180) {
      toast('The panel needs a wider window', 2200);
    }
  },
  video: () => {
    if (S.view !== 'now') {
      nav('now');
    } else if (canGoBack()) {
      back();
    } else {
      nav('search');
    }
  },

  /* ---------- Video, visualizer and video matches (now-playing panel and theater) ---------- */
  'video-full': () => {
    if (playsLocal(cur())) {
      if (S.stageMode === 'art') {
        toast('Local files have no video. Switch to the visualizer to go fullscreen');
      } else if (Viz.shown) {
        toggleFullscreen(Viz.el);
      }
      return;
    }
    if (S.loadedFor) {
      toggleFullscreen($('#stage'));
    } else {
      toast('Start playing to watch fullscreen');
    }
  },
  'stage-mode': () => {
    S.stageMode = S.stageMode === 'art' ? 'viz' : 'art';
    store.set('stageMode', S.stageMode);
    if (document.fullscreenElement === Viz.el) {
      document.exitFullscreen();
    }
    redrawTheater();
    placePlayerSoon();
  },
  cand: el => {
    const t = cur();
    const k = +el.dataset.k;
    const list = t?._cands || (t && ytCands(t));
    if (!t || !list?.[k]) { return; }
    t._cands = list;
    t._ci = k;
    // Remember the pick for next time
    if (!t.ytId) {
      const e = S.yt[ytKey(t)];
      if (e) {
        e.pin = list[k].id;
        saveYtSoon();
      }
    }
    ++playToken;
    loadVideo(list[k].id);
    // The matches show in theater view and in the panel: only those are drawn again.
    redrawTheater();
    updateTransport();
  },
  'find-video': async () => {
    const t = cur();
    if (!t) { return; }
    const q = await ask('Search YouTube', { value: `${t.artist} ${t.title}`.trim(), ok: 'Search' });
    if (!q) { return; }
    try {
      const raw = await ytSearch(q, 15);
      if (!raw.length) {
        toast('No videos matched that search');
        return;
      }
      const res = rankCands(raw, t).slice(0, 10);
      if (!t.ytId) {
        ytPut(ytKey(t), res, { pin: res[0].id });
      }
      t._cands = res;
      t._ci = 0;
      ++playToken;
      loadVideo(res[0].id);
      redrawTheater();
      updateTransport();
    } catch (e) {
      toast(e.message, 5000);
    }
  },
  'dl-audio': () => playSavedCopy(),
  'dl-video': () => watchVideoInstead(),

  /* ---------- A song in a list (its row or card) ---------- */
  'row-play': el => {
    const x = rowCtx(el);
    if (x) {
      playFromList(x.L, x.i);
    }
  },
  // The heart beside a song, and the one in the player bar.
  'row-like': el => {
    const x = rowCtx(el);
    if (!x) { return; }
    const on = !isLiked(x.t);
    setLiked(x.t, on);
    if (on) {
      $('.like-btn', x.row)?.classList.add('pop');
    }
  },
  'queue-toggle': el => {
    const x = rowCtx(el);
    if (x) {
      toggleTrackQueue(x);
    }
  },
  'row-dl': el => {
    const x = rowCtx(el);
    if (!x) { return; }
    const playlist = listPlaylist(x.L);
    if (dlSavedIn(x.t, playlist)) {
      toast('Saved in your Music folder. To delete it, use ⋯ → Remove download.', 3500);
      return;
    }
    dlTracks([x.t], { playlist });
  },
  'row-menu': el => {
    const x = rowCtx(el);
    if (x) {
      rowMenu(el, x);
    }
  },
  'list-sort': el => {
    if (Object.hasOwn(SORT_NAMES, el.dataset.by)) {
      setListSort(el.dataset.key, el.dataset.by);
    }
  },

  /* ---------- The buttons above a list (Play, Shuffle, Add to queue, Download, Add to playlist) ---------- */
  pl: el => {
    const p = getPl(S.arg);
    if (!p) { return; }
    if (el.dataset.op !== 'menu') {
      listOp(el.dataset.op, sortTracks(p.tracks, listSortOf('pl:' + p.id)), el, p, { kind: 'playlist', id: p.id, name: p.name });
    } else {
      openMenu(el, playlistPageMenu(p));
    }
  },
  // The buttons on the Liked Songs page.
  liked: el => {
    if (S.liked.length) {
      listOp(el.dataset.op, sortTracks(S.liked.slice(), listSortOf('liked')), el, LIKED_PL, LIKED_CTX);
    }
  },
  alb: el => {
    const tr = $('#view')._albumTracks || [];
    if (tr.length) {
      listOp(el.dataset.op, tr, el, null, $('#view')._albumCtx);
    }
  },
  'artist-op': el => {
    const tr = $('#view')._artistTop;
    if (!tr?.length) {
      toast(tr ? 'No top songs to play' : 'Top songs are still loading');
      return;
    }
    listOp(el.dataset.op, tr, el);
  },
  'local-op': el => {
    const tr = localFiltered(); // while searching, the buttons act on the matches
    if (tr.length) {
      listOp(el.dataset.op, tr, el, null, { kind: 'local', id: 'local', name: 'Local files' });
    }
  },
  // The buttons on a playlist, mix or chart page from home.
  coll: el => {
    const c = $('#view')._coll;
    if (!c?.tracks.length) { return; }
    if (el.dataset.op === 'save') {
      // Saved once: a second click (or a double-click) opens the copy that's already there.
      const source = 'coll:' + S.arg;
      const have = S.playlists.find(x => x.source === source);
      if (have) {
        toast(`“${have.name}” is already in your playlists`);
        return;
      }
      const p = newPlaylist(c.title, c.tracks);
      p.source = source;
      if (c.coverUrl) {
        p.cover = c.coverUrl;
      }
      save('playlists');
      toast(`Saved “${c.title}” to your playlists`);
      return;
    }
    listOp(el.dataset.op, c.tracks, el, null, c.ctx);
  },
  'yt-link': el => {
    const t = $('#results')?._yt;
    if (t) {
      listOp(el.dataset.op, [t], el);
    }
  },
  'top-track': () => {
    if (TOP_TRACK) {
      playOne(TOP_TRACK);
    }
  },

  /* ---------- Play buttons on cards and tiles ---------- */
  'home-play': el => homePlay(el.dataset.kind, el.dataset.id),
  'artist-play': async (el) => {
    try {
      const d = await dz(`artist/${el.dataset.id}/top?limit=10`);
      const tr = (d.data || []).map(t => dzTrack(t));
      if (tr.length) {
        playList(tr, 0, { shuffle: false });
      } else {
        toast('No songs listed for this artist');
      }
    } catch (e) {
      toast(e.message);
    }
  },
  'album-play': async (el) => {
    try {
      const id = el.dataset.id;
      const [al, tr] = await Promise.all([dz(`album/${id}`), dz(`album/${id}/tracks?limit=500`)]);
      const list = (tr.data || []).map(t => dzTrack(t, al));
      if (list.length) {
        noteContext({ kind: 'album', id: String(id), name: al.title, art: dzImg(al.cover_medium) });
        playList(list, 0, { shuffle: false });
      }
    } catch (e) {
      toast(e.message);
    }
  },

  /* ---------- Home and artist pages ---------- */
  shelf: el => {
    const row = el.parentElement.querySelector('.shelf');
    row?.scrollBy({ left: +el.dataset.dir * row.clientWidth * 0.85, behavior: 'smooth' });
  },
  'disco-order': el => {
    S.discoOrder = el.dataset.order;
    save('discoOrder');
    $('#view')._redrawDisco?.();
  },

  /* ---------- Playlists and the queue ---------- */
  'new-playlist': async () => {
    const p = await createPlaylistPrompt([]);
    if (p) {
      nav('playlist', p.id);
    }
  },
  'queue-clear': () => clearQueue(),
  'queue-save': async () => {
    const p = await createPlaylistPrompt(S.queue);
    if (p) {
      nav('playlist', p.id);
    }
  },

  /* ---------- Import ---------- */
  'sp-link': () => spImportLink($('#spLink').value.trim()),
  'import-text': () => {
    const tracks = parseTracklist($('#txtBody').value);
    if (!tracks.length) {
      toast('Paste at least one song first');
      return;
    }
    const p = newPlaylist($('#txtName').value.trim() || 'Imported playlist', tracks);
    toast(`Created ${p.name} with ${tracks.length} tracks`);
    nav('playlist', p.id);
  },

  /* ---------- Settings ---------- */
  'save-yt': () => {
    S.settings.ytKey = $('#ytKey').value.trim();
    save('settings');
    homeKeyChanged();
    toast('YouTube key saved');
  },
  'test-yt': async () => {
    const key = $('#ytKey').value.trim();
    if (!key) {
      toast('Enter a key first');
      return;
    }
    try {
      const { r, j } = await ytFetch('videos', { part: 'id', id: 'jNQXAC9IVRw' }, key);
      if (r.ok) {
        S.settings.ytKey = key;
        save('settings');
        homeKeyChanged();
        toast(location.protocol === 'file:' ? 'API key works. For playback, close this file and launch start.bat.' : 'API key works and playback environment is ready');
      } else {
        toast(/referr?er/i.test(j.error?.message || '') ? `This key doesn’t allow ${location.origin}. Add ${location.origin}/* to its website restrictions in Google Cloud.` : 'YouTube says: ' + (j.error?.message || r.status), 7000);
      }
    } catch (e) {
      toast('Couldn’t reach YouTube: ' + e.message, 5000);
    }
  },
  'clear-yt': async () => {
    if (await confirmBox('Clear saved video matches?', 'Songs will be matched again the next time they play, which uses API quota.', 'Clear')) {
      S.yt = {};
      saveYt();
      renderView(true);
      toast('Saved matches cleared');
    }
  },
  'clear-local': async () => {
    const n = LocalLib.meta.size;
    if (!n) { return; }
    // Files an import adds after the clear would stay behind.
    if (localImporting) {
      toast('Wait for the import to finish, then clear the local files');
      return;
    }
    const what = n === 1 ? '1 local file' : `All ${n.toLocaleString()} local files`;
    if (await confirmBox('Clear local files?', `${what} (${localSize()}) will be removed from Muse, and from your playlists, `
      + 'Liked Songs, the queue and Recently played. The originals on your computer and the songs saved in the '
      + 'Music folder aren’t touched.', 'Clear')) {
      try {
        await clearLocalFiles();
        toast('Local files cleared');
      } catch (e) {
        toast('Couldn’t clear the local files: ' + e.message, 5000);
      }
    }
  },
  'dl-install': async () => {
    try {
      await dlApi('/api/dl/install', {});
    } catch (e) {
      toast(e.message, 6000);
    }
    dlRefresh();
  },
  'dl-cancel': async () => {
    await dlApi('/api/dl/cancel', {}).catch(() => { });
    dlRefresh();
  },
  'dl-clear': async () => {
    await dlApi('/api/dl/clear', {}).catch(() => { });
    dlRefresh();
  },
  'dl-open': () => dlApi('/api/dl/open', {}).catch(e => toast(e.message, 5000)),
  'export-lib': () => {
    const backup = {
      app: 'muse',
      version: 1,
      exported: new Date().toISOString(),
      playlists: S.playlists,
      liked: S.liked,
      ytcache: S.yt
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `muse-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },
  'import-lib': () => $('#fileIn').click()
};

/* ---------- Restoring a backup (Settings → Restore from backup) ---------- */
$('#fileIn').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) { return; }
  try {
    const j = JSON.parse(await f.text());
    const pls = Array.isArray(j.playlists) ? j.playlists : [];
    // A playlist that's already here (same id, as when the same backup is restored twice)
    // only gets the songs it's missing, instead of a second copy of the whole playlist.
    let added = 0;
    let updated = 0;
    for (const p of pls) {
      if (!p || !Array.isArray(p.tracks)) { continue; }
      const tracks = p.tracks.map(t => clean(mkTrack(t)));
      const have = typeof p.id === 'string' && SAFE_ID.test(p.id) ? getPl(p.id) : null;
      if (have) {
        const known = trackLookup(have.tracks);
        const missing = tracks.filter(t => !lookupHas(known, t));
        if (missing.length) {
          have.tracks.push(...missing);
          updated++;
        }
        continue;
      }
      S.playlists.push({
        id: typeof p.id === 'string' && SAFE_ID.test(p.id) ? p.id : uid(),
        name: String(p.name || 'Restored playlist'),
        tracks,
        created: p.created || Date.now(),
        ...(typeof p.cover === 'string' && p.cover.startsWith('https://') ? { cover: p.cover } : {}),
        ...(typeof p.source === 'string' ? { source: p.source } : {})
      });
      added++;
    }
    // Liked songs from the backup join yours (each song once), newest first.
    let likedAdded = 0;
    for (const t of Array.isArray(j.liked) ? j.liked : []) {
      if (t && (t.title || t.ytId) && !isLiked(t)) {
        const song = { ...clean(mkTrack(t)), liked: +t.liked || Date.now() };
        S.liked.push(song);
        likedKeys.add(likeKey(song));
        likedAdded++;
      }
    }
    S.liked.sort((a, b) => (b.liked || 0) - (a.liked || 0));
    if (j.ytcache && typeof j.ytcache === 'object') {
      S.yt = Object.assign({}, migrateYt(j.ytcache), S.yt);
      saveYt();
    }
    save();
    renderSide();
    refreshLikes();
    const likedNote = likedAdded ? ` and ${plural(likedAdded, 'liked song')}` : '';
    const updNote = updated ? `, updated ${updated} you already had` : '';
    toast(`Restored ${plural(added, 'playlist')}${updNote}${likedNote}`);
  } catch (err) {
    toast('That file isn’t a valid backup: ' + err.message, 5000);
  }
});

/* ---------- The listeners: a click runs A[data-action]; double-click and right-click on a song row ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el || el.closest('#menu')) { return; }
  const f = A[el.dataset.action];
  if (f) {
    e.preventDefault();
    f(el, e);
  }
});

document.addEventListener('dblclick', e => {
  // (Home's song cards already play on a single click.)
  if (e.target.closest('button,a,input,.card')) { return; }
  const x = rowCtx(e.target);
  if (x) {
    playFromList(x.L, x.i);
  }
});

document.addEventListener('contextmenu', e => {
  const x = rowCtx(e.target);
  if (x) {
    e.preventDefault();
    rowMenu(e, x);
  }
});

document.addEventListener('animationend', e => {
  if (e.animationName === 'like-pop') {
    e.target.classList.remove('pop');
  }
});

/* =============================================================================
   JS-35  DRAG AND DROP
   Dragging songs to reorder a playlist or the queue, or onto a playlist in the sidebar.
   ============================================================================= */

let drag = null;

document.addEventListener('dragstart', e => {
  const x = rowCtx(e.target);
  if (!x) { return; }
  drag = {
    lid: x.row.dataset.list,
    i: x.i,
    t: x.t,
    L: x.L
  };
  e.dataTransfer.effectAllowed = 'copyMove';
  e.dataTransfer.setData('text/plain', `${x.t.artist} - ${x.t.title}`);
  x.row.classList.add('dragging');
});

document.addEventListener('dragend', () => {
  drag = null;
  $$('.dragging,.drop-before,.drop-after,.side-pl.drop').forEach(el => el.classList.remove('dragging', 'drop-before', 'drop-after', 'drop'));
});

function dropTarget(e) {
  if (!drag) { return null; }
  const pl = e.target.closest('.side-pl');
  if (pl) { return { pl }; }
  const r = e.target.closest('.tr');
  if (!r || r.dataset.list !== drag.lid) { return null; }
  if (!(drag.L.ctx === 'playlist' || drag.L.ctx === 'queue')) { return null; }
  // A playlist sorted by title or album isn't in its own order, so it can't be rearranged.
  if (drag.L.ctx === 'playlist' && listSortOf('pl:' + drag.L.pid) !== 'num') { return null; }
  const rect = r.getBoundingClientRect();
  return { row: r, after: e.clientY > rect.top + rect.height / 2 };
}

document.addEventListener('dragover', e => {
  const d = dropTarget(e);
  $$('.drop-before,.drop-after,.side-pl.drop').forEach(el => el.classList.remove('drop-before', 'drop-after', 'drop'));
  if (!d) { return; }
  e.preventDefault();
  if (d.pl) {
    d.pl.classList.add('drop');
    e.dataTransfer.dropEffect = 'copy';
  } else {
    d.row.classList.add(d.after ? 'drop-after' : 'drop-before');
    e.dataTransfer.dropEffect = 'move';
  }
});

document.addEventListener('drop', e => {
  const d = dropTarget(e);
  if (!d) { return; }
  e.preventDefault();
  if (d.pl) {
    addToPlaylist(d.pl.dataset.pid, [drag.t]);
    return;
  }
  const from = drag.i;
  let to = +d.row.dataset.i + (d.after ? 1 : 0);
  if (from < to) {
    to--;
  }
  if (from === to) { return; }
  if (drag.L.ctx === 'playlist') {
    const p = getPl(drag.L.pid);
    if (!p) { return; }
    moveItem(p.tracks, from, to);
    save('playlists');
    renderView(true);
  } else {
    const s = drag.L.start || 0;
    const id = cur()?.id;
    moveItem(S.queue, from + s, to + s);
    S.index = S.queue.findIndex(t => t.id === id);
    queueChanged();
    renderView(true);
  }
});

/* =============================================================================
   JS-36  KEYBOARD SHORTCUTS
   The keys listed in Settings → Keyboard shortcuts (SHORTCUTS).
   ============================================================================= */

/* The letter shortcuts, in either case. */
const LETTER_KEYS = {
  m: () => toggleMute(),
  l: () => A['like-current'](),
  f: () => toggleFullscreen(),
  s: () => toggleShuffle(),
  r: () => cycleRepeat(),
  v: () => A.video(),
  q: () => nav('queue'),
  p: () => A['toggle-panel']()
};

document.addEventListener('keydown', e => {
  if ($('#dlg').open) { return; }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[role=button][data-action]')) {
    e.preventDefault();
    e.target.click();
    return;
  }
  // Typing is a text box or a list. Sliders and checkboxes aren't: after clicking the seek
  // or volume slider the shortcuts keep working, and ←/→ seek 5 s instead of nudging it.
  const el = e.target;
  const typing = el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable
    || (el.tagName === 'INPUT' && !/^(range|checkbox|radio|button|submit|color)$/.test(el.type));
  if (e.key === 'Escape') {
    closeMenu();
    if (typing) {
      el.blur();
    }
    return;
  }
  // Alt+← is Back between Muse's pages (also from the search box), but never out of Muse.
  if (e.altKey && !e.ctrlKey && !e.metaKey && e.key === 'ArrowLeft') {
    e.preventDefault();
    back();
    return;
  }
  if (typing || e.ctrlKey || e.metaKey || e.altKey) { return; }
  // An open menu has the keyboard: Space and Enter pick the focused item.
  if (!$('#menu').hidden && $('#menu').contains(el)) { return; }
  const k = e.key;
  // Holding a key down repeats only the ones meant to (seeking and volume).
  if (e.repeat && !/^Arrow/.test(k)) { return; }
  if (k === ' ') {
    e.preventDefault();
    togglePlay();
  } else if (k === 'ArrowRight') {
    e.preventDefault();
    e.shiftKey ? next() : seekBy(5);
  } else if (k === 'ArrowLeft') {
    e.preventDefault();
    e.shiftKey ? prev() : seekBy(-5);
  } else if (k === 'ArrowUp' && $('#menu').hidden) {
    e.preventDefault();
    setVolume(Math.floor(S.volume / 5) * 5 + 5);
  } else if (k === 'ArrowDown' && $('#menu').hidden) {
    e.preventDefault();
    setVolume(Math.ceil(S.volume / 5) * 5 - 5);
  } else if (k === '/') {
    e.preventDefault();
    if (S.view !== 'search') {
      nav('search');
    }
    focusSearch();
  } else if (Object.hasOwn(LETTER_KEYS, k.toLowerCase())) {
    LETTER_KEYS[k.toLowerCase()]();
  }
});

/* =============================================================================
   JS-37  OTHER MUSE WINDOWS
   Keeps two open Muse windows in step (storage events and a BroadcastChannel).
   ============================================================================= */

/* Two Muse windows share one library (running start.bat while Muse is open makes a second
   one). Each window writes only what it changed (see save), and takes in what the other one
   saved: playlists, liked songs, settings, theme and accent, home's quick tiles, Recently
   played, play counts and video matches. The queue and what's playing stay each window's
   own, and only one window plays at a time: starting a song pauses the other. */
const SYNC_KEYS = {
  playlists: v => {
    S.playlists = v;
    sanitizeLibrary();
    renderSide();
    if (S.view === 'playlist' || S.view === 'search') {
      renderView(true);
    }
  },
  liked: v => {
    S.liked = Array.isArray(v) ? v : [];
    likedKeys = new Set(S.liked.map(likeKey));
    refreshLikes();
    homeUpdate('quick');
  },
  settings: v => {
    S.settings = Object.assign({ ytKey: '' }, v);
    if (S.view === 'settings') {
      renderView(true);
    }
  },
  theme: v => {
    S.theme = v;
    applyTheme();
  },
  accent: v => {
    S.accent = v;
    applyTheme();
  },
  recentCtx: v => {
    S.recentCtx = v;
    sanitizeLibrary();
    homeUpdate('quick');
  },
  recent: v => {
    S.recent = Array.isArray(v) ? v : [];
    homeUpdate('recent');
  },
  // The plays this window hasn't saved yet are added on top.
  playCounts: v => {
    S.plays = withPendingPlays(v);
  },
  ytcache: v => {
    const inc = migrateYt(v);
    for (const k in inc) {
      if (!S.yt[k] || (inc[k].t || 0) > (S.yt[k].t || 0)) {
        S.yt[k] = inc[k];
      }
    }
  }
};

addEventListener('storage', e => {
  const k = String(e.key || '').replace(/^mp\./, '');
  const apply = SYNC_KEYS[k];
  // A change this window hasn't written yet is newer, and wins when it's written.
  if (!apply || e.newValue == null || !e.key.startsWith('mp.') || dirty.has(k)) { return; }
  let v;
  try {
    v = JSON.parse(e.newValue);
  } catch {
    return;
  }
  apply(v);
});

const museChannel = 'BroadcastChannel' in window ? new BroadcastChannel('muse') : null;

function announcePlaying() {
  museChannel?.postMessage({ type: 'playing' });
}

// Another window cleared the local files (see clearLocalFiles), or started playing.
museChannel?.addEventListener('message', e => {
  if (e.data?.type === 'local-cleared') {
    LocalLib.forget();
    localFilesGone();
  } else if (e.data?.type === 'playing' && S.playing) {
    if (engine === 'local') {
      audioEl.pause();
    } else {
      try {
        player?.pauseVideo();
      } catch { }
    }
  }
});

/* Anything the security policy blocks is logged, so a new service is easy to spot. */
document.addEventListener('securitypolicyviolation', e => console.warn('Blocked by Muse security policy:', e.violatedDirective, e.blockedURI));

/* =============================================================================
   JS-38  START-UP
   Muse always runs at localhost (see atHomeAddress), then draws the page from the address,
   reads the local files, checks downloads and loads YouTube's player.
   ============================================================================= */

/* YouTube refuses to play most music videos inside a page served from 127.0.0.1 (player
   error 150), but plays them from localhost. So Muse lives at http://localhost:8765, and the
   page sends itself there when it's opened at 127.0.0.1. False while it's on its way. */
function atHomeAddress() {
  if (location.protocol === 'http:' && location.hostname === '127.0.0.1') {
    location.replace(`http://localhost${location.port ? ':' + location.port : ''}${location.pathname}${location.search}${location.hash}`);
    return false;
  }
  return true;
}

(() => {
  if (!atHomeAddress()) { return; }
  // The page in the address: a reload stays on the page you were on.
  const route = parseRoute(location.hash);
  if (route) {
    S.view = route.view;
    S.arg = route.arg;
    if (route.view === 'search') {
      S.search.q = route.q;
      S.search.type = route.type;
    }
  }
  histN = history.state?.muse ? history.state.n || 0 : 0;
  const scrolled = history.state?.muse ? history.state.scroll || 0 : 0;
  // Muse draws first and reads the local files' list (with their thumbnails) right after,
  // instead of keeping the window blank until a large library has loaded.
  hydrateLocalArt(); // last session's picture addresses are dead: placeholders until then
  applyTheme();
  renderSide();
  renderView();
  syncRoute();
  restoreScroll(scrolled);
  LocalLib.init().then(() => {
    hydrateLocalArt();
    renderSide();
    updateTransport();
    renderPanel(true);
    // Home was drawn before the local files were read: its Local files tile
    // and the pictures of local songs in Recently played appear now.
    homeUpdate('quick', 'recent');
    if (LocalLib.meta.size && S.view !== 'search' && S.view !== 'artist' && S.view !== 'album' && S.view !== 'list') {
      renderView(true);
    } else if (S.view === 'local' || S.view === 'settings') {
      renderView(true); // Settings shows how many local files there are
    }
  });
  if (slimmed) {
    // The library lost fields nothing reads as it loaded (see slimTracks in JS-02).
    save('queue', 'liked', 'playlists');
    store.set('recent', S.recent);
    saveYtSoon();
  }
  dlRefresh();
  loadYtApi();
  if (location.protocol === 'file:') {
    setTimeout(() => toast('Playback setup: launch this app with start.bat so it runs at http://localhost:8765. '
      + 'YouTube blocks embedded playback from file:// pages.', 8500), 700);
  }
})();
