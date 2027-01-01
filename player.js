// Amber — playback engine (two decks → gapless + crossfade)
import { S, isAvail, recordPlay, recordContext, saveState, shuffleArr, logListen, savePosition, flushStateNow, recordSkip, songLove, similarArtists, recentlySkipped, soundLike, meanSound } from './store.js';

const mk = () => { const a = new Audio(); a.preload = 'auto'; a.crossOrigin = 'anonymous'; return a; };
const decks = [mk(), mk()];
let active = 0;
const cur = () => decks[active];
const other = () => decks[1 - active];

export const P = {
  order: [], seq: [], pos: -1, up: [], history: [], ctx: null,
  current: null, playing: false, shuffle: false, repeat: 'off',
  volume: 0.8, muted: false, time: 0, duration: 0, loading: false, source: '',
  rate: 1, loopA: null, loopB: null, sleep: null,
  listeners: new Set(),
};
const emit = (w) => { for (const f of P.listeners) f(w); };
export const onPlayer = (f) => P.listeners.add(f);

let retried = null;
let failStreak = 0;
let preloadedId = null, fading = false, counted = false, toastFn = () => {};
export const setToast = (f) => { toastFn = f; };

function applyVolume() {
  const v = P.muted ? 0 : P.volume * P.volume; // perceptual curve
  if (!fading) { cur().volume = v; other().volume = 0; }
}

// the phone app swaps in its own source (streams from OneDrive through its service worker)
function srcFor(id) { return window.AmberSrc ? window.AmberSrc(id) : `/audio/${id}`; }

// ---------------------------------------------------------------- Amber Shuffle
// 1. Songs you've heard in the last two weeks go to the back, so a shuffle plays everything
//    before it repeats (oldest-heard first among those).
// 2. Every artist's songs are spread evenly across the list, with a random offset (the method
//    Spotify published in 2014), and the same is done for albums within an artist. That avoids
//    the clusters real randomness produces, which feel "not random" to people.
// 3. A last pass keeps the same artist out of the next few songs and never plays the same album
//    twice in a row. Hidden songs are left out. "True random" in Settings turns all this off.
const RECENT_DAYS = 14;
function spread(items, keyOf) {
  // place each group's members at evenly spaced points (random offset + small jitter), then sort
  const groups = new Map();
  for (const it of items) { const k = keyOf(it) || it; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(it); }
  const placed = [];
  for (const g of groups.values()) {
    const n = g.length, off = Math.random() / n;
    g.forEach((it, i) => placed.push([off + i / n + (Math.random() - 0.5) * 0.2 / n, it]));
  }
  return placed.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
}
function dither(ids) {
  const t = (id) => S.byId.get(id);
  // within each artist, spread their albums first, then spread artists across the whole list
  const byArtist = new Map();
  for (const id of ids) { const k = t(id)?.ak || id; if (!byArtist.has(k)) byArtist.set(k, []); byArtist.get(k).push(id); }
  const order = [];
  for (const [k, g] of byArtist) order.push(...spread(shuffleArr(g), (id) => t(id)?.al).map((id) => ({ id, k })));
  // spread() needs each artist's songs kept in their album-spread order: sort is stable on position
  const groups = new Map();
  for (const x of order) { if (!groups.has(x.k)) groups.set(x.k, []); groups.get(x.k).push(x.id); }
  const placed = [];
  for (const g of groups.values()) { const n = g.length, off = Math.random() / n; g.forEach((id, i) => placed.push([off + i / n + (Math.random() - 0.5) * 0.2 / n, id])); }
  return placed.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
}
function separate(out) {
  const t = (id) => S.byId.get(id);
  const artists = new Set(out.map((id) => t(id)?.ak)).size;
  const gap = Math.min(4, Math.max(1, artists - 1));          // how many songs before an artist may return
  for (let i = 1; i < out.length; i++) {
    const clash = (id) => { const x = t(id); if (!x) return false; for (let b = 1; b <= gap && i - b >= 0; b++) { const y = t(out[i - b]); if (y && (y.ak === x.ak || (b === 1 && y.al === x.al))) return true; } return false; };
    if (!clash(out[i])) continue;
    for (let j = i + 1; j < Math.min(out.length, i + 40); j++) if (!clash(out[j])) { const [m] = out.splice(j, 1); out.splice(i, 0, m); break; }
  }
  return out;
}
export function smartShuffle(ids, firstId = null) {
  const pool = [...new Set(ids)].filter((id) => id !== firstId);
  const visible = pool.filter((id) => !S.hidden.has(id));
  const list = visible.length ? visible : pool;
  let out;
  if (S.state.settings?.freshShuffle === false) out = shuffleArr(list);
  else {
    const last = S.state.lastPlayed || {}, cutoff = Date.now() - RECENT_DAYS * 864e5;
    const fresh = list.filter((id) => !(last[id] > cutoff));
    const heard = list.filter((id) => last[id] > cutoff).sort((a, b) => last[a] - last[b]);
    // if almost everything was heard recently, just mix it all
    out = fresh.length >= Math.min(20, list.length * 0.3) ? [...dither(fresh), ...dither(heard).sort((a, b) => last[a] - last[b] + (Math.random() - 0.5) * 3 * 864e5)] : dither(list);
    out = separate(out);
  }
  return firstId ? [firstId, ...out] : out;
}

let listenAcc = 0, listenStart = 0, listenId = null, lastTick = 0;
let slowTimer = 0, seekTo = null, seekPending = null, lastTap = 0;   // see play() and seek()
function flushListen() { if (listenId) logListen(listenId, listenStart, listenAcc); listenId = null; listenAcc = 0; }
function load(id, { autoplay = true, at = 0 } = {}) {
  const t = S.byId.get(id); if (!t) return;
  endFade(); retried = null;
  flushListen(); listenId = id; listenStart = Date.now(); lastTick = 0;
  P.loopA = P.loopB = null; seekTo = seekPending = null; clearTimeout(slowTimer); P.loading = false;
  // long tracks (shows, mixes, 20-min jazz) resume where you stopped
  const saved = S.state.positions?.[id];
  if (!at && t.du > 600 && saved > 30 && saved < t.du - 30) { at = saved; toastFn(`Resuming at ${Math.floor(saved / 60)}:${String(Math.floor(saved % 60)).padStart(2, '0')}`); }
  P.current = id; P.time = at; P.duration = t.du || 0; counted = false;
  fading = false;
  const d = cur();
  other().pause();
  if (preloadedId === id && other().src.endsWith(srcFor(id)) && !other().error) {
    active = 1 - active; preloadedId = null;
    cur().currentTime = at;
  } else {
    d.src = srcFor(id);
    if (at) d.currentTime = at;
  }
  other().removeAttribute('src'); other().load(); preloadedId = null;
  applyRate();
  applyVolume();
  if (autoplay) play(); else { P.playing = false; }
  updateMediaSession(t);
  emit('track');
  prefetchAhead();
  saveSession();
}

// P.playing is what you asked for (the button flips the instant you tap it); the speaker catches up.
// Late signals from the audio engine never flip it back: a tap is final until the next tap.
export function play() {
  lastTap = Date.now();
  if (!P.current) { if (P.seq.length) return load(P.seq[Math.max(0, P.pos)]); return; }
  const d = cur();
  P.playing = true; emit('state');
  if (d.readyState < 3) slowSoon(d);
  d.play().then(() => {
    if (d !== cur()) return;
    if (!P.playing) { d.pause(); return; }            // you paused while it was starting
    settle();
  }).catch((e) => {
    if (d !== cur() || e?.name === 'AbortError') return;   // interrupted by your pause or a new song: nothing to undo
    if (!d.paused) return;
    P.playing = false; settle();
  });
  pushPosition();
}
export function pause() { lastTap = Date.now(); endFade(); cur().pause(); P.playing = false; settle(); saveSession(); pushPosition(); }
// the spinner only shows when the wait is long enough to notice, so quick taps never flicker it
function slowSoon(d) { clearTimeout(slowTimer); slowTimer = setTimeout(() => { if (d === cur() && P.playing && (d.paused || d.readyState < 3 || d.seeking)) { P.loading = true; emit('state'); } }, 450); }
function settle() { clearTimeout(slowTimer); if (P.loading) P.loading = false; emit('state'); }
// the lock screen and Control Center scrubber
let lastPush = 0;
function pushPosition(force = true) {
  if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
  if (!force && Date.now() - lastPush < 5000) return;
  lastPush = Date.now();
  const du = P.duration || cur().duration;
  try {
    navigator.mediaSession.playbackState = P.playing ? 'playing' : 'paused';
    if (isFinite(du) && du > 0) navigator.mediaSession.setPositionState({ duration: du, playbackRate: P.rate || 1, position: Math.max(0, Math.min(P.time || 0, du)) });
  } catch {}
}
function saveEverythingNow() {
  flushListen();
  if (P.current) S.state.session = { seq: P.seq.slice(0, 3000), order: P.order.slice(0, 3000), pos: P.pos, up: P.up, ctx: P.ctx, current: P.current, time: Math.floor(cur().currentTime || 0), shuffle: P.shuffle, repeat: P.repeat, playing: P.playing, savedAt: Date.now() };
  saveState(['session']); flushStateNow();
  if (listenId === null && P.current && P.playing) { listenId = P.current; listenStart = Date.now(); }
}
addEventListener('pagehide', saveEverythingNow);
addEventListener('beforeunload', saveEverythingNow);
window.amberSaveNow = saveEverythingNow; // the Mac app calls this just before quitting
setInterval(() => { if (listenAcc > 120) { const id = listenId; flushListen(); listenId = id; listenStart = Date.now(); } }, 60000);
export function toggle() { P.playing ? pause() : play(); }   // P.playing is your last tap, so quick taps alternate cleanly

// Watchdog: if the sound stalls in the middle of a song (a hiccup reading the file, the network or the
// Bluetooth route), pick up again exactly where it stopped instead of going silent.
let wdPos = -1, wdSince = 0;
setInterval(() => {
  const d = cur();
  // the buttons say playing but the speaker stopped on its own (a call, the system took the audio): show the truth
  if (P.playing && P.current && d.paused && !d.ended && !fading && d.src && Date.now() - lastTap > 2500 && !d.seeking) { P.playing = false; settle(); pushPosition(); }
  if (!P.playing || !P.current || d.paused || d.ended || fading || P.loopB != null) { wdPos = -1; wdSince = 0; return; }
  if (d.currentTime !== wdPos) { if (wdId !== P.current) { wdId = P.current; wdTries = 0; } wdPos = d.currentTime; wdSince = Date.now(); return; }
  const wait = 8000 * (1 + wdTries);
  if (wdSince && Date.now() - wdSince > wait && d.currentTime < (P.duration || Infinity) - 2) {
    wdSince = Date.now();
    // still downloading (slow connection)? let it finish instead of starting the download over
    if (d.networkState === 2 /* LOADING */ && wdTries === 0) { wdTries++; return; }
    if (wdTries >= 3 || wdId !== P.current) { if (wdId !== P.current) { wdId = P.current; wdTries = 0; } if (wdTries >= 3) return; }
    wdTries++;
    // light resume: same song, same spot, without counting it as a new play
    const at = d.currentTime, u = srcFor(P.current);
    d.src = u + (u.includes('?') ? '&' : '?') + 'w=' + Date.now();
    d.addEventListener('loadedmetadata', () => { try { d.currentTime = at; } catch {} d.play().catch(() => {}); }, { once: true });
    d.load();
  }
}, 1000);
let wdTries = 0, wdId = null;

function upcoming(n = 50) {
  const out = [...P.up.map((x) => ({ id: x, user: true }))];
  for (let i = P.pos + 1; i < P.seq.length && out.length < n; i++) out.push({ id: P.seq[i], user: false, idx: i });
  if (P.repeat === 'all') for (let i = 0; i <= P.pos && out.length < n; i++) out.push({ id: P.seq[i], user: false, idx: i });
  return out.slice(0, n);
}
export const getUpcoming = upcoming;

function nextId(peek = false) {
  let up = [...P.up], pos = P.pos;
  for (let guard = 0; guard < P.seq.length + up.length + 2; guard++) {
    let id;
    if (up.length) id = up.shift();
    else {
      pos++;
      if (pos >= P.seq.length && P.ctx?.type === 'surprise') { const more = surprisePicks(40); P.seq.push(...more); P.order.push(...more); }
      else if (pos >= P.seq.length && P.ctx?.type === 'radio') { const more = radioPicks(P.radioSeed || [P.current], 30, P.seq); P.seq.push(...more); P.order.push(...more); }
      else if (pos >= P.seq.length && P.repeat !== 'all' && !peek && S.state.settings?.autoplay !== false && P.current && P.ctx?.type !== 'stats') {
        // Autoplay: the list ended, so keep the music going with similar songs from your library
        const seed = [...P.seq.slice(-5)].filter(Boolean);
        const more = radioPicks(seed, 30, P.seq);
        if (more.length) {
          P.radioSeed = seed;
          P.ctx = { type: 'radio', id: 'auto', key: 'radio:auto', name: `Autoplay — more like ${P.ctx?.name || 'this'}` };
          P.seq.push(...more); P.order.push(...more);
          toastFn('Autoplay — keeping the music going with similar songs');
        }
      }
      if (pos >= P.seq.length) { if (P.repeat === 'all' && P.seq.length) pos = 0; else return null; }
      id = P.seq[pos];
    }
    if (isAvail(id)) {
      if (!peek) { P.up = up; P.pos = pos; }
      return id;
    }
  }
  return null;
}

export function next(auto = false) {
  if (auto && P.sleep?.mode === 'track') { cancelSleep(); pause(); cur().currentTime = 0; toastFn('Sleep timer — goodnight 🌙'); return; }
  if (auto && P.sleep?.mode === 'album') {
    const nxt = peekNext(); const a1 = S.byId.get(P.current)?.al, a2 = nxt && S.byId.get(nxt)?.al;
    if (a1 !== a2) { cancelSleep(); pause(); toastFn('Sleep timer — goodnight 🌙'); return; }
  }
  if (auto && P.repeat === 'one') { cur().currentTime = 0; play(); return; }
  // a skip in the first 30 seconds tells Amber you didn't want this song right now
  if (!auto && P.current && P.playing && cur().currentTime < 30 && (S.byId.get(P.current)?.du || 0) > 60) recordSkip(P.current);
  const id = nextId();
  if (!id) { pause(); cur().currentTime = 0; P.time = 0; emit('time'); return; }
  if (P.current) P.history.push(P.current);
  load(id);
}
export function prev() {
  if (cur().currentTime > 3 || !P.history.length && P.pos <= 0) { cur().currentTime = 0; return; }
  const id = P.history.pop();
  if (id) {
    // put current back in front of upcoming
    const i = P.seq.indexOf(id, Math.max(0, P.pos - 1));
    if (P.seq[P.pos - 1] === id) P.pos--;
    else if (P.current) P.up.unshift(P.current);
    load(id);
  } else if (P.pos > 0) { P.pos--; load(P.seq[P.pos]); }
}

export function playList(rawIds, start = 0, ctx = null, opts = {}) {
  const ids = rawIds.filter((id) => S.byId.has(id));
  if (!ids.length) return;
  // map the clicked row (index in the raw list) onto the filtered list, so stale entries can't shift it
  if (start >= 0 && start < rawIds.length) start = rawIds.slice(0, start).filter((id) => S.byId.has(id)).length;

  P.order = [...ids]; P.ctx = ctx; P.history = []; P.up = []; P.radioSeed = null;
  if (opts.shuffle != null) P.shuffle = opts.shuffle;
  let first = ids[start] ?? ids[0];
  if (P.shuffle) {
    const startId = start >= 0 && !opts.randomStart ? first : null;
    P.seq = smartShuffle(ids, startId); P.pos = 0;
  } else { P.seq = [...ids]; P.pos = Math.min(Math.max(0, start), ids.length - 1); }
  if (!isAvail(P.seq[P.pos])) { const n = nextId(); if (!n) { toastFn('None of these songs are available right now', 'offline'); return; } }
  recordContext(ctx);
  load(P.seq[P.pos]);
}
function dropPreload() {
  if (!preloadedId || fading) return;
  preloadedId = null; const o = other(); o.removeAttribute('src'); o.load();
}
export function playNext(ids) { dropPreload(); P.up.unshift(...ids); if (!P.current) next(); emit('queue'); saveSession(); }
export function addToQueue(ids) { dropPreload(); P.up.push(...ids); if (!P.current) next(); emit('queue'); saveSession(); }
export function removeUpcoming(item) {
  dropPreload();
  if (item.user) { const i = P.up.indexOf(item.id); if (i >= 0) P.up.splice(i, 1); }
  else if (item.idx != null) { P.seq.splice(item.idx, 1); if (item.idx < P.pos) P.pos--; }
  emit('queue'); saveSession();
}
export function jumpTo(item) {
  if (P.current) P.history.push(P.current);
  if (item.user) { const i = P.up.indexOf(item.id); P.up.splice(0, i + 1); }
  else { P.pos = item.idx; }
  load(item.id);
}
export function clearQueue() { dropPreload(); P.up = []; emit('queue'); saveSession(); }

export function toggleShuffle() {
  dropPreload();
  P.shuffle = !P.shuffle;
  if (P.current && P.order.length) {
    if (P.shuffle) { P.seq = smartShuffle(P.order, P.current); P.pos = 0; }
    else { P.seq = [...P.order]; P.pos = Math.max(0, P.seq.indexOf(P.current)); }
  }
  emit('state'); emit('queue'); saveSession();
}
export function cycleRepeat() { dropPreload(); P.repeat = { off: 'all', all: 'one', one: 'off' }[P.repeat]; emit('state'); saveSession(); }
// Seeking: the bar stays exactly where you let go while the audio catches up, and a burst of seeks
// (dragging, tapping along the bar) only fetches the last spot instead of every one on the way.
export function seek(t) {
  if (!P.current) return;
  const d = cur(), to = Math.max(0, Math.min(t, (P.duration || 1e9) - 0.25));
  P.time = to; seekTo = to; lastTick = to;
  if (d.seeking) seekPending = to; else { seekPending = null; try { d.currentTime = to; } catch {} }
  if (P.playing) slowSoon(d);
  emit('time'); pushPosition();
}
export function seekBy(d) { seek(cur().currentTime + d); }
export function setVolume(v) { P.volume = Math.max(0, Math.min(1, v)); P.muted = false; applyVolume(); emit('volume'); localStorage.setItem('amber.vol', P.volume); }
export function toggleMute() { P.muted = !P.muted; applyVolume(); emit('volume'); }

// ---------------------------------------------------------------- engine events
function wire(d) {
  d.addEventListener('seeked', () => {
    if (d !== cur()) return;
    if (seekPending != null && Math.abs(seekPending - d.currentTime) > 0.5) { const to = seekPending; seekPending = null; try { d.currentTime = to; } catch {} return; }
    seekPending = null; seekTo = null; P.time = d.currentTime; lastTick = d.currentTime;
    if (!P.playing && !d.paused) d.pause();
    settle(); emit('time');
  });
  d.addEventListener('timeupdate', () => {
    if (d !== cur()) return;
    if (seekTo != null && (d.seeking || Math.abs(d.currentTime - seekTo) > 1.5)) return;   // still moving to where you let go
    const dt = d.currentTime - lastTick; lastTick = d.currentTime;
    if (!d.paused && dt > 0 && dt < 2) listenAcc += dt / (P.rate || 1);
    if (P.loopB != null && d.currentTime >= P.loopB) { d.currentTime = P.loopA || 0; lastTick = d.currentTime; }
    const tr = S.byId.get(P.current);
    if (tr?.du > 600 && Math.abs(d.currentTime - (S.state.positions?.[P.current] || 0)) > 10) savePosition(P.current, d.currentTime > tr.du - 30 ? null : d.currentTime);
    // sound is coming out: make sure the buttons say so (covers any missed or out-of-order signal)
    if (!d.paused && P.loading && d.currentTime > 0) settle();   // sound is coming out: drop the spinner
    if (!d.paused && !P.playing) d.pause();                            // a late start after you paused: stop it
    P.time = d.currentTime;
    if (isFinite(d.duration) && d.duration > 0) P.duration = d.duration;
    emit('time'); pushPosition(false);
    if (!counted && (P.time > 30 || (P.duration && P.time > P.duration * 0.5))) { counted = true; const t = S.byId.get(P.current); if (t) recordPlay(t); }
    const remain = P.duration - P.time;
    const cf = +(S.state.settings?.crossfade || 0);
    if (P.loopB != null) return;
    if (remain < Math.max(20, cf + 8) && !preloadedId && P.repeat !== 'one') preloadNext();
    if (cf > 0 && !fading && remain <= cf && remain > 0.3 && preloadedId && !['track', 'album'].includes(P.sleep?.mode)) crossfade(cf);
  });
  d.addEventListener('ended', () => { if (d === cur() && !(fading && fadeFrom)) { if (fading) { fading = false; applyVolume(); } next(true); } });
  d.addEventListener('waiting', () => { if (d === cur() && P.playing) slowSoon(d); });
  d.addEventListener('canplay', () => { if (d === cur() && P.loading) settle(); });
  d.addEventListener('playing', () => { if (d !== cur()) return; failStreak = 0; if (!P.playing) { d.pause(); return; } settle(); });
  // started by something outside Amber (a headphone button the system handled itself): follow it
  d.addEventListener('play', () => { if (d === cur() && !P.playing && !d.paused && Date.now() - lastTap > 1500) { P.playing = true; emit('state'); pushPosition(); } });
  // paused by something outside Amber (a call, unplugging headphones): follow it, but never undo a play you just tapped
  d.addEventListener('pause', () => { if (d === cur() && d.paused && !(fading && fadeFrom) && !d.ended && P.playing && Date.now() - lastTap > 1500) { P.playing = false; settle(); pushPosition(); } });
  d.addEventListener('error', () => {
    if (d !== cur()) { if (preloadedId && !fading) { preloadedId = null; d.removeAttribute('src'); } return; }
    if (!d.src) return;
    const failed = P.current, at = d.currentTime || P.time || 0;
    // a blip (Wi-Fi, server restart, expired OneDrive link): retry this song once from the same spot
    if (retried !== failed) {
      retried = failed;
      setTimeout(() => {
        if (P.current !== failed) return;
        const u = srcFor(failed); d.src = u + (u.includes('?') ? '&' : '?') + 'r=' + Date.now(); d.load();
        d.addEventListener('loadedmetadata', () => { if (P.current === failed && at) d.currentTime = at; }, { once: true });
        if (P.playing) d.play().catch(() => {});
      }, 1200);
      return;
    }
    const t = S.byId.get(failed);
    // several songs in a row failing means the connection is down, not the songs: stop instead of racing through the whole list
    if (++failStreak >= 3) { failStreak = 0; P.playing = false; emit('state'); toastFn(S.status.mode === 'offline' ? 'You’re offline — play something you’ve downloaded, or try again when you’re connected' : 'Can’t reach your music right now — check your connection and press play to try again', 'offline'); return; }
    toastFn(`Couldn’t play “${t?.t || 'song'}” — ${S.status.mode === 'offline' ? 'you’re offline and it isn’t downloaded' : 'source unavailable'}`, 'offline');
    setTimeout(() => { if (P.current !== failed) return; const id = nextId(); if (id) load(id); else pause(); }, 600);
  });
}
decks.forEach(wire);

function preloadNext() {
  if (window.AmberSrc && !(+(S.state.settings?.crossfade || 0) > 0)) return;
  const id = peekNext();
  if (!id) return;
  preloadedId = id;
  const o = other(); o.src = srcFor(id); o.volume = 0; o.load();
}
function peekNext() {
  if (P.repeat === 'one') return null;
  const save = { up: [...P.up], pos: P.pos };
  const id = nextId(true);
  P.up = save.up; P.pos = save.pos;
  return id;
}

let fadeFrom = null;
function crossfade(sec) {
  const from = cur(), to = other();
  const target = P.muted ? 0 : P.volume * P.volume;
  if (peekNext() !== preloadedId) { dropPreload(); return; }
  const id = nextId();
  if (!id) return;
  fading = true; fadeFrom = from;
  if (P.current) P.history.push(P.current);
  flushListen(); listenId = id; listenStart = Date.now(); lastTick = 0;
  to.currentTime = 0; to.volume = 0; to.play().catch(() => {});
  active = 1 - active; preloadedId = null;
  const t = S.byId.get(id);
  P.current = id; P.duration = t.du || 0; P.time = 0; counted = false;
  updateMediaSession(t); emit('track'); prefetchAhead(); saveSession();
  const t0 = performance.now();
  const step = () => {
    if (fadeFrom !== from) return; // cancelled (pause / new song) — leave the volume alone
    const k = Math.min(1, (performance.now() - t0) / (sec * 1000));
    to.volume = target * Math.sin(k * Math.PI / 2);
    from.volume = target * Math.cos(k * Math.PI / 2);
    if (k < 1) requestAnimationFrame(step);
    else { endFade(); }
  };
  requestAnimationFrame(step);
}

function endFade() {
  if (!fadeFrom) return;
  const f = fadeFrom; fadeFrom = null;
  f.pause(); f.removeAttribute('src'); f.load(); fading = false; applyVolume();
}

function prefetchAhead() {
  if (S.status.mode === 'ssd') return;
  const ids = upcoming(3).map((x) => x.id);
  if (ids.length) fetch('/api/prefetch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) }).catch(() => {});
}

// ---------------------------------------------------------------- media keys / Now Playing
function updateMediaSession(t) {
  if (!('mediaSession' in navigator)) return;
  const al = t.album;
  try {
    // relative to the page (on the phone the app lives in a sub-folder, so "art/" would point nowhere)
    const artUrl = t.img ? new URL(`art/${t.img}.jpg`, document.baseURI).href : '';
    navigator.mediaSession.metadata = new MediaMetadata({
      title: t.t, artist: t.a, album: al?.name || '',
      artwork: artUrl ? [{ src: artUrl, sizes: '600x600', type: 'image/jpeg' }] : [],
    });
    // the phone supplies links iOS can fetch on its own (see phone.js)
    if (t.img && window.AmberArtFor) window.AmberArtFor(t.img).then((list) => {
      if (!list.length || P.current !== t.i) return;
      navigator.mediaSession.metadata = new MediaMetadata({ title: t.t, artist: t.a, album: al?.name || '', artwork: list });
    }).catch(() => {});
  } catch {}
  window.webkit?.messageHandlers?.amber?.postMessage({ type: 'nowPlaying', title: t.t, artist: t.a, album: al?.name || '', art: al?.art ? new URL(`art/${al.id}.jpg`, document.baseURI).href : '', duration: t.du });
}
if ('mediaSession' in navigator) {
  const ms = navigator.mediaSession;
  const h = { play, pause, nexttrack: () => next(), previoustrack: prev, seekto: (e) => seek(e.seekTime), ...(window.AmberPhone ? {} : { seekforward: () => seekBy(10), seekbackward: () => seekBy(-10) }) };
  for (const [k, f] of Object.entries(h)) { try { ms.setActionHandler(k, f); } catch {} }
}
// Native bridge (Amber.app) calls these for media keys / Control Center
window.amberRemote = { play, pause, toggle, next: () => next(), prev, seek };
export const nowTime = () => cur()?.currentTime || 0;
// pick up what was playing on your other device (its queue from that song on, at the same second)
export function resumeFrom(s) {
  const ids = (s.seq?.length ? s.seq : [s.current]).filter((id) => S.byId.has(id));
  if (!ids.includes(s.current)) ids.unshift(s.current);
  Object.assign(P, { seq: ids, order: ids.slice(), up: (s.up || []).filter((id) => S.byId.has(id)), ctx: s.ctx || null, pos: ids.indexOf(s.current), shuffle: !!s.shuffle });
  // if it was still playing over there, it has moved on since — start where it would be now
  const du = S.byId.get(s.current)?.du || 0;
  let at = (s.time || 0) + (s.playing ? Math.max(0, (Date.now() - (s.at || Date.now())) / 1000) : 0);
  if (du && at > du - 5) at = Math.max(0, du - 5);
  load(s.current, { autoplay: true, at });
}

// ---------------------------------------------------------------- session persistence
let sessT;
function saveSession() {
  clearTimeout(sessT);
  sessT = setTimeout(() => {
    S.state.session = { seq: P.seq.slice(0, 3000), order: P.order.slice(0, 3000), pos: P.pos, up: P.up, ctx: P.ctx, current: P.current, time: Math.floor(cur().currentTime || 0), shuffle: P.shuffle, repeat: P.repeat, playing: P.playing, savedAt: Date.now() };
    saveState(['session']);
  }, 800);
}
setInterval(() => { if (P.playing) saveSession(); }, 10000);

export function restoreSession() {
  const v = parseFloat(localStorage.getItem('amber.vol'));
  if (!isNaN(v)) P.volume = v;
  const s = S.state.session;
  if (!s || !s.current || !S.byId.has(s.current)) { applyVolume(); return; }
  const seq = s.seq || [];
  Object.assign(P, { seq: seq.filter((id) => S.byId.has(id)), order: (s.order || seq).filter((id) => S.byId.has(id)), up: (s.up || []).filter((id) => S.byId.has(id)), ctx: s.ctx, shuffle: !!s.shuffle, repeat: s.repeat || 'off' });
  const savedPos = s.pos >= 0 && s.pos < seq.length ? seq.slice(0, s.pos).filter((id) => S.byId.has(id)).length : -1;
  P.pos = seq[s.pos] === s.current ? savedPos : (P.seq.indexOf(s.current) >= 0 ? P.seq.indexOf(s.current) : Math.max(0, savedPos));
  load(s.current, { autoplay: false, at: s.time || 0 });
  applyVolume();
}


// ---------------------------------------------------------------- Surprise Me
export function surprisePicks(n) {
  const pool = S.tracks;
  const out = [], seen = new Set(P.seq.slice(-500));
  for (let guard = 0; out.length < n && guard < n * 50; guard++) {
    const t = pool[Math.floor(Math.random() * pool.length)];
    if (!t || seen.has(t.i) || S.hidden.has(t.i) || !isAvail(t.i) || t.du < 45) continue;
    seen.add(t.i); out.push(t.i);
  }
  return out;
}
export function surprise() {
  const ids = surprisePicks(40);
  if (!ids.length) { toastFn('Nothing is available to play right now', 'offline'); return null; }
  P.shuffle = false;
  playList(ids, 0, { type: 'surprise', id: 'all', key: 'surprise:all', name: 'Surprise Me' });
  return S.byId.get(ids[0]);
}

// ---------------------------------------------------------------- Album shuffle (whole albums, in order)
export function albumShuffle(albums, name = 'Album Shuffle') {
  const list = shuffleArr(albums.filter((a) => a.tracks.some((id) => isAvail(id))));
  if (!list.length) return toastFn('No albums available right now', 'offline');
  P.shuffle = false;
  playList(list.flatMap((a) => a.tracks), 0, { type: 'albumshuffle', id: 'x', key: 'albumshuffle:x', name });
  toastFn(`Album shuffle — starting with “${list[0].name}”`);
}

// ---------------------------------------------------------------- Practice: speed & A-B loop
function applyRate() { for (const d of decks) { d.preservesPitch = true; d.playbackRate = P.rate; } }
export function setRate(r) { P.rate = Math.round(Math.max(0.5, Math.min(1.5, r)) * 100) / 100; applyRate(); emit('practice'); }
export function setLoopPoint(which) {
  const t = cur().currentTime;
  if (which === 'A') { P.loopA = t; if (P.loopB != null && P.loopB <= t) P.loopB = null; }
  else if (which === 'B') { if (P.loopA == null) P.loopA = 0; if (t > P.loopA + 0.5) P.loopB = t; }
  emit('practice');
}
export function clearLoop() { P.loopA = P.loopB = null; emit('practice'); }

// ---------------------------------------------------------------- Sleep timer (fades out gently)
let sleepT = null;
export function setSleep(mode, minutes) {
  cancelSleep(true);
  if (mode === 'time') {
    P.sleep = { mode, at: Date.now() + minutes * 60e3 };
    sleepT = setInterval(() => {
      const left = P.sleep.at - Date.now();
      if (left <= 20000 && left > 0 && P.playing) { fading = true; cur().volume = (P.muted ? 0 : P.volume * P.volume) * (left / 20000); }
      if (left <= 0) { pause(); fading = false; cancelSleep(); applyVolume(); toastFn('Sleep timer — goodnight 🌙'); }
      emit('sleep');
    }, 500);
  } else P.sleep = { mode };
  emit('sleep');
}
export function cancelSleep(silent) { clearInterval(sleepT); sleepT = null; if (fading && P.sleep?.mode === 'time') { fading = false; applyVolume(); } P.sleep = null; if (!silent) emit('sleep'); }


// ---------------------------------------------------------------- Radio: similar songs from your own library
// Scores every song against the seed (artist, genre, era, collection) and picks a varied, weighted-random set.
export function radioPicks(seedIds, n = 30, exclude = []) {
  const seeds = seedIds.map((id) => S.byId.get(id)).filter(Boolean);
  if (!seeds.length) return [];
  const skip = new Set(exclude.slice(-400)); for (const t of seeds) skip.add(t.i);
  const artists = new Map(), genres = new Map(), albums = new Set(seeds.map((t) => t.al));
  for (const t of seeds) { artists.set(t.ak, (artists.get(t.ak) || 0) + 1); if (t.g) genres.set(t.g, (genres.get(t.g) || 0) + 1); }
  const years = seeds.map((t) => t.y).filter(Boolean); const yr = years.length ? years.reduce((a, b) => a + b, 0) / years.length : 0;
  const colls = new Set(seeds.map((t) => t.c));
  // artists like the seed's: from your compilations, your playlists and what you play back to back
  const simTo = new Map();
  for (const [a, cnt] of artists) {
    const share = Math.min(1, (cnt / seeds.length) * 2);
    for (const [b, sm] of similarArtists(a, 30)) simTo.set(b, Math.max(simTo.get(b) || 0, sm * share));
    // artists Deezer lists as related to this one (real-world similarity, not just your own habits)
    for (const [b, w] of S.related?.get(a) || []) simTo.set(b, Math.max(simTo.get(b) || 0, 0.55 * w * share + (simTo.get(b) || 0) * 0.5));
  }
  // artists whose Deezer "related" lists overlap the seed's: similar in the real world even with no direct link
  for (const [a, cnt] of artists) {
    const Ra = S.related?.get(a); if (!Ra || Ra.size < 3) continue;
    const share = Math.min(1, (cnt / seeds.length) * 2);
    for (const [b, Rb] of S.related) {
      if (b === a || Rb.size < 3) continue;
      let ov = 0; for (const k of Rb.keys()) if (Ra.has(k)) ov++;
      if (ov < 2) continue;
      const cos = ov / Math.sqrt(Ra.size * Rb.size);
      simTo.set(b, Math.max(simTo.get(b) || 0, Math.min(0.9, cos * 1.6) * share));
    }
  }
  // no genre on the seed (a YouTube download, say): borrow the genres of the artists it's linked to
  if (!genres.size) {
    const gw = new Map(); let tot = 0;
    for (const t of S.tracks) { const w = simTo.get(t.ak); if (w > 0.15 && t.g) { gw.set(t.g, (gw.get(t.g) || 0) + w); tot += w; } }
    for (const [g, w] of [...gw].sort((x, y) => y[1] - x[1]).slice(0, 3)) if (w / tot > 0.15) genres.set(g, (w / tot) * seeds.length);
  }
  const seedFx = meanSound(seeds);
  // a genre that covers a big part of the library ("Rock/Pop") says little on its own
  const gShare = new Map(); for (const g of genres.keys()) gShare.set(g, S.tracks.filter((x) => x.g === g).length / Math.max(1, S.tracks.length));
  const titleKey = (x) => (x.t || '').toLowerCase().replace(/\s*[([].*$/, '').replace(/[^a-z0-9]+/g, '');
  const seedTitles = new Set(seeds.map(titleKey));
  const seedInstr = seeds.some((t) => /\binstrumental\b/i.test(t.t));
  const recentCut = Date.now() - 3 * 864e5, lastPlayed = S.state.lastPlayed || {}, plays = S.state.plays || {};
  const scored = [];
  for (const t of S.tracks) {
    if (skip.has(t.i) || S.hidden.has(t.i) || !colls.has(t.c) || t.du < 45) continue;
    const sameArtist = artists.has(t.ak) && !/^various/.test(t.ak), sameGenre = t.g && genres.has(t.g);
    const sim = simTo.get(t.ak) || 0;
    const snd = seedFx && t.fx ? soundLike(seedFx, t.fx) : null;
    if (!sameArtist && !sameGenre && sim < 0.08) continue;
    if (seedTitles.has(titleKey(t))) continue;
    if (/bpm[_ ]?\d|_[a-g][♭#b]?_(major|minor)|\bstems?\b|\bbacking track\b|^track \d+$/i.test(t.t)) continue;   // practice files, not songs               // another copy of the song you started from
    const broad = sameGenre && (gShare.get(t.g) || 0) > 0.12;
    // only the (broad) genre in common: it has to actually sound like the song too
    if (!sameArtist && sim < 0.08 && broad && (snd == null || snd < 0.3)) continue;
    if (!sameArtist && sim < 0.08 && snd != null && snd < 0.22) continue;   // same genre on paper, but sounds nothing like it
    if (!seedInstr && /\b(instrumental|karaoke|backing|acapella|a cappella)\b/i.test(t.t)) continue; // must share the artist, the genre or a strong link — a matching year alone isn't "similar"
    let sc = 0;
    if (sameArtist) sc += 2.2;
    if (sameGenre) sc += (broad ? 0.9 : 2) * (genres.get(t.g) / seeds.length) + (broad ? 0.2 : 0.6);
    if (sim) sc += Math.min(3, sim * 4.5);
    // sounds like the song you started from (tempo, beat, energy, brightness): the biggest signal when we have it
    if (snd != null) sc += snd * 4 - 1.3;
    else if (seedFx) sc -= 0.3;                                // not measured yet: slightly behind ones we know match
    sc += songLove(t) * 1.2;                                  // what you love comes up more, what you skip less
    if (recentlySkipped(t.i)) sc -= 2.5;
    if ((lastPlayed[t.i] || 0) > recentCut) sc -= 0.8;        // keep it fresh
    if (!plays[t.i]) sc += 0.25;                              // and leave room for discovery
    if (yr && t.y) { const dy = Math.abs(t.y - yr); sc += dy <= 3 ? 0.8 : dy <= 8 ? 0.4 : dy > 20 ? -0.4 : 0; if (yr >= 2012) sc += dy <= 6 ? 0.7 : dy > 15 ? -0.9 : 0; } else if (yr >= 2015 && !t.y) sc -= 0.3;   // undated: usually an older CD   // album years are fuzzy (best-ofs), so a lighter touch
    if (albums.has(t.al)) sc -= 0.8;
    if (sc > 1.2 && isAvail(t.i)) scored.push([Math.pow(Math.random(), 1 / (sc * sc)), t]);   // squared: the best fits clearly win, with a little variety
  }
  scored.sort((a, b) => b[0] - a[0]);
  const out = [], perArtist = new Map();
  for (const [, t] of scored) {
    const c = perArtist.get(t.ak) || 0;
    if (c >= Math.max(2, Math.ceil(n / 8))) continue;
    perArtist.set(t.ak, c + 1); out.push(t.i);
    if (out.length >= n) break;
  }
  // Untagged music (no genre, one-off artists): fill up with songs from the same era, then anything, so it never just stops
  if (out.length < n) {
    const have = new Set(out);
    const pool = S.tracks.filter((t) => !skip.has(t.i) && !have.has(t.i) && !S.hidden.has(t.i) && colls.has(t.c) && t.du >= 45 && isAvail(t.i));
    const fit = (t) => {
      let v = seedFx && t.fx ? soundLike(seedFx, t.fx) * 3 : 0;
      if (t.g && genres.has(t.g)) v += 1.5;
      if (yr && t.y) v += Math.abs(t.y - yr) <= 6 ? 1 : Math.abs(t.y - yr) > 20 ? -0.6 : 0;
      return v + songLove(t) * 0.6 + Math.random() * 0.4;
    };
    const ranked = pool.map((t) => [fit(t), t]).sort((a, b) => b[0] - a[0]);
    const cap = new Map(); for (const i of out) { const ak = S.byId.get(i).ak; cap.set(ak, (cap.get(ak) || 0) + 1); }
    for (const [, t] of ranked) { if (out.length >= n) break; if ((cap.get(t.ak) || 0) >= 2) continue; cap.set(t.ak, (cap.get(t.ak) || 0) + 1); have.add(t.i); out.push(t.i); }
  }
  // spread artists apart
  for (let i = 1; i < out.length; i++) if (S.byId.get(out[i]).ak === S.byId.get(out[i - 1]).ak) { const j = out.findIndex((x, k) => k > i && S.byId.get(x).ak !== S.byId.get(out[i - 1]).ak); if (j > 0) [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
// radio stations made this session (so the radio page shows exactly what's playing)
export const radios = new Map();
export function makeRadio(seedIds, name) {
  const t = S.byId.get(seedIds[0]);
  const ids = [...(seedIds.length === 1 ? [seedIds[0]] : []), ...radioPicks(seedIds, 40)];
  if (!ids.length) return null;
  const rid = seedIds.length === 1 ? seedIds[0] : 'r' + Date.now().toString(36);
  radios.set(rid, { rid, name: name || `${t?.t || 'Song'} Radio`, seeds: seedIds.slice(0, 25), ids, seed: seedIds[0] });
  return rid;
}
export function radioFor(rid) {
  if (!radios.has(rid) && S.byId.has(rid)) makeRadio([rid]);   // e.g. after reopening the app on a radio page
  return radios.get(rid) || null;
}
export function startRadio(seedIds, name, rid = null) {
  rid = rid || makeRadio(seedIds, name);
  const r = rid && radios.get(rid);
  if (!r) { toastFn('Couldn’t find similar songs right now', 'offline'); return null; }
  P.shuffle = false;
  playList(r.ids, 0, { type: 'radio', id: rid, key: 'radio:' + rid, name: r.name });
  P.radioSeed = r.seeds.slice(0, 20);
  return rid;
}
