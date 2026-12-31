// Amber — library model, user state, search, mixes
export const S = {
  ready: false, tracks: [], byId: new Map(), albums: [], albumById: new Map(),
  artists: [], artistByKey: new Map(), genres: [], collections: {},
  state: { likes: [], playlists: [], plays: {}, lastPlayed: {}, recent: [], pins: [], settings: {} },
  likes: new Set(), pins: new Set(), pinsDone: new Set(),
  status: { mode: 'ssd', ssd: true, cloud: {} }, avail: { all: true, set: null, except: null },
  listeners: new Set(),
};

export const emit = (what) => { for (const fn of S.listeners) fn(what); };
export const on = (fn) => S.listeners.add(fn);

export const norm = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const primaryArtist = (a) => (a || '').split(/\s+(?:feat\.?|ft\.?|featuring|avec|with|vs\.?|x)\s+|\s*;\s*|\s+\/\s+/i)[0].trim();
export const artistKey = (a) => norm(primaryArtist(a)).replace(/^the\s+/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const MUSIC = 'music';

export async function loadLibrary() {
  await loadLibraryNow();
  // work out mixes and Amber's playlists in a quiet moment, so opening Home later doesn't wait for it
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 400));
  if (S.ready) idle(() => { try { mixes(); madeLists(); } catch {} }, { timeout: 3000 });
}
async function loadLibraryNow() {
  mixMem = null; madeMem = null;
  const r = await fetch('/api/library');
  const lib = await r.json();
  if (lib.empty) { S.ready = false; S.empty = true; return; }
  S.collections = lib.collections;
  S.tracks = lib.tracks;
  S.byId = new Map(S.tracks.map((t) => [t.i, t]));
  S.albums = lib.albums;
  S.albumById = new Map(S.albums.map((a) => [a.id, a]));
  for (const t of S.tracks) {
    t.album = S.albumById.get(t.al);
    t.pa = primaryArtist(t.a);
    t.ak = artistKey(t.a);
    t.q = norm(`${t.t} ${t.a} ${t.album?.name || ''}`);
  }
  for (const a of S.albums) {
    a.img = a.ao ? 'o-' + a.id : a.id;   // a cover found online gets its own file name
    a.q = norm(`${a.name} ${a.artist}`);
    a.duration = a.tracks.reduce((n, id) => n + (S.byId.get(id)?.du || 0), 0);
    a.ak = artistKey(a.artist);
  }
  // each song's picture: its own cover when one was found online (songs from YouTube), else its album's
  for (const t of S.tracks) t.img = t.ta ? 't-' + t.i : t.album?.art ? t.album.img : null;
  S.artistInfo = new Map(Object.entries(lib.artistInfo || {}).map(([n, v]) => [artistKey(n), v]));
  // related artists (from Deezer), both ways round, as artist keys
  S.related = new Map();
  for (const [n, list] of Object.entries(lib.related || {})) {
    const k = artistKey(n);
    list.forEach((m, i) => {
      const b = artistKey(m); if (!b || b === k) return;
      const w = 1 - i / Math.max(40, list.length) * 0.6;   // the first ones are the closest
      for (const [x, y] of [[k, b], [b, k]]) { let mm = S.related.get(x); if (!mm) S.related.set(x, (mm = new Map())); mm.set(y, Math.max(mm.get(y) || 0, w)); }
    });
  }
  // Artists (music only, so podcasts/sfx don't clutter)
  const arts = new Map();
  for (const t of S.tracks) {
    if (t.c !== MUSIC || !t.ak || /^(unknown artist|various artists?|various|va)$/i.test(t.pa)) continue;
    let a = arts.get(t.ak);
    if (!a) { a = { key: t.ak, name: t.pa, tracks: [], albums: new Set(), names: new Map() }; arts.set(t.ak, a); }
    a.tracks.push(t.i); a.albums.add(t.al);
    a.names.set(t.pa, (a.names.get(t.pa) || 0) + 1);
  }
  for (const al of S.albums) if (al.c === MUSIC && arts.has(al.ak)) arts.get(al.ak).albums.add(al.id);
  S.artists = [...arts.values()].map((a) => {
    a.name = [...a.names.entries()].sort((x, y) => y[1] - x[1])[0][0];
    a.albums = [...a.albums].map((id) => S.albumById.get(id)).filter(Boolean);
    a.own = a.albums.filter((al) => al.ak === a.key);
    const withArt = (a.own.find((x) => x.art) || a.albums.find((x) => x.art));
    a.art = withArt ? withArt.img : null;
    a.info = S.artistInfo.get(a.key) || null;
    a.photo = a.info?.img || null;
    a.q = norm(a.name);
    delete a.names;
    return a;
  }).sort((x, y) => x.name.localeCompare(y.name));
  S.artistByKey = new Map(S.artists.map((a) => [a.key, a]));
  // Genres
  const g = new Map();
  for (const t of S.tracks) if (t.g && t.c === MUSIC) { if (!g.has(t.g)) g.set(t.g, []); g.get(t.g).push(t.i); }
  S.genres = [...g.entries()].map(([name, ids]) => ({ name, tracks: ids })).filter((x) => x.tracks.length >= 10).sort((a, b) => b.tracks.length - a.tracks.length);
  S.ready = true;
}

export async function loadState() {
  const st = await (await fetch('/api/state')).json();
  st.history ||= []; st.hidden ||= []; st.positions ||= {}; st.settings ||= {}; st.skips ||= {};
  S.state = st;
  S.likes = new Set(st.likes);
  S.pins = new Set(st.pins);
  S.hidden = new Set(st.hidden);
}
S.hidden = new Set();
export function toggleHidden(ids, hide) {
  mixMem = null; madeMem = null;   // hidden songs leave mixes and Amber playlists right away
  for (const id of ids) hide ? S.hidden.add(id) : S.hidden.delete(id);
  S.state.hidden = [...S.hidden]; saveState(['hidden']); emit('hidden');
}
// listening log: [trackId, startedAt(ms), secondsListened]
export function logListen(id, startedAt, secs) {
  if (!id || secs < 5) return;
  const row = [id, startedAt, Math.round(secs)];
  S.state.history.push(row);
  if (S.state.history.length > 120000) S.state.history.splice(0, S.state.history.length - 120000);
  pendingHistory.push(row); // only new rows are sent; the server appends them
  saveState([]);
}
export function savePosition(id, t) {
  if (t == null) delete S.state.positions[id]; else S.state.positions[id] = Math.floor(t);
  saveState(['positions']);
}
let saveT, pendingKeys = [];
let pendingHistory = [];
function buildBody() {
  const keys = pendingKeys, hist = pendingHistory;
  if (!keys.length && !hist.length) return null;
  const b = {}; for (const k of keys) b[k] = S.state[k];
  if (hist.length) b.historyAppend = hist;
  pendingKeys = []; pendingHistory = [];
  return { b, keys, hist };
}
export function saveState(keys = ['likes', 'playlists', 'plays', 'lastPlayed', 'recent', 'settings', 'session']) {
  pendingKeys = [...new Set([...pendingKeys, ...keys])];
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    const x = buildBody(); if (!x) return;
    fetch('/api/state', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(x.b) })
      .then((r) => { if (!r.ok) throw new Error(r.status); })
      .catch(() => { // server restarting? keep the changes and try again shortly
        pendingKeys = [...new Set([...x.keys, ...pendingKeys])]; pendingHistory = [...x.hist, ...pendingHistory];
        clearTimeout(saveT); saveT = setTimeout(() => saveState([]), 3000);
      });
  }, 300);
}
// Called when the window closes: send everything right now (keepalive survives the page going away)
export function flushStateNow() {
  clearTimeout(saveT);
  const x = buildBody(); if (!x) return;
  try { fetch('/api/state', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(x.b), keepalive: true }); } catch {}
}

export async function refreshStatus() {
  try {
    const st = await (await fetch('/api/status')).json();
    const prevMode = S.status.mode;
    // likes/playlists changed outside this window (merged from the phone): pick them up
    if (S.stateRev != null && st.stateRev != null && st.stateRev !== S.stateRev) reloadShared();
    S.stateRev = st.stateRev;
    S.status = st;
    if (st.mode !== prevMode || !S.availLoaded) await refreshAvail();
    emit('status');
  } catch {}
}
async function reloadShared() {
  try {
    const st = await (await fetch('/api/state')).json();
    for (const k of ['likes', 'playlists', 'plays', 'lastPlayed', 'hidden', 'skips', 'phoneSession', 'macSession']) if (k in st) S.state[k] = st[k];
    S.likes = new Set(S.state.likes); S.hidden = new Set(S.state.hidden || []);
    emit('likes'); emit('playlists'); emit('hidden'); emit('handoff');
  } catch {}
}
export async function refreshAvail() {
  const a = await (await fetch('/api/available')).json();
  S.avail = { all: a.all, set: a.ids ? new Set(a.ids) : null, except: a.except ? new Set(a.except) : null };
  S.availLoaded = true;
  emit('avail');
}
export const isAvail = (id) => S.avail.all ? !(S.avail.except?.has(id)) : !!S.avail.set?.has(id);

// ---------------------------------------------------------------- likes / playlists / pins
export function toggleLike(id) {
  if (S.likes.has(id)) S.likes.delete(id); else S.likes.add(id);
  S.state.likes = [...S.likes];
  saveState(['likes']); emit('likes');
  return S.likes.has(id);
}
const uid = () => Math.random().toString(36).slice(2, 10);
export function createPlaylist(name, tracks = []) {
  const pl = { id: uid(), name: name || `My Playlist #${S.state.playlists.length + 1}`, tracks: [...tracks], created: Date.now(), updated: Date.now(), desc: '' };
  S.state.playlists.unshift(pl); saveState(['playlists']); emit('playlists');
  return pl;
}
export const playlist = (id) => S.state.playlists.find((p) => p.id === id);
export function addToPlaylist(id, tracks) {
  const pl = playlist(id); if (!pl) return 0;
  const have = new Set(pl.tracks); const add = tracks.filter((t) => !have.has(t));
  pl.tracks.push(...add); pl.updated = Date.now(); saveState(['playlists']); emit('playlists');
  return add.length;
}
export function removeFromPlaylist(id, idx) {
  const pl = playlist(id); if (!pl) return;
  pl.tracks.splice(idx, 1); pl.updated = Date.now(); saveState(['playlists']); emit('playlists');
}
export function renamePlaylist(id, name, desc) {
  const pl = playlist(id); if (!pl) return;
  if (name != null) pl.name = name; if (desc != null) pl.desc = desc; saveState(['playlists']); emit('playlists');
}
export function deletePlaylist(id) {
  S.state.playlists = S.state.playlists.filter((p) => p.id !== id); saveState(['playlists']); emit('playlists');
}
export function movePlaylistTrack(id, from, to) {
  const pl = playlist(id); if (!pl) return;
  const [x] = pl.tracks.splice(from, 1); pl.tracks.splice(to, 0, x); saveState(['playlists']); emit('playlists');
}
export async function setPinned(ids, pinned) {
  for (const id of ids) pinned ? S.pins.add(id) : S.pins.delete(id);
  S.state.pins = [...S.pins]; emit('pins');
  await fetch('/api/pin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids, pinned }) });
  refreshPins();
}
export async function refreshPins() {
  try {
    const r = await (await fetch('/api/pins')).json();
    S.pins = new Set(r.pins); S.pinsDone = new Set(r.done); S.pinsQueued = r.queued.length + r.active;
    emit('pins');
    if (S.pinsQueued) setTimeout(refreshPins, 2000);
  } catch {}
}
export const pinState = (ids) => {
  if (!ids.length) return 'none';
  let p = 0, d = 0; for (const id of ids) { if (S.pins.has(id)) p++; if (S.pinsDone.has(id)) d++; }
  if (p < ids.length) return 'none';
  return d === ids.length ? 'done' : 'progress';
};

// ---------------------------------------------------------------- plays & recents
export function recordPlay(t) {
  S.state.plays[t.i] = (S.state.plays[t.i] || 0) + 1;
  S.state.lastPlayed[t.i] = Date.now();
  saveState(['plays', 'lastPlayed']);
}
export function recordContext(ctx) {
  if (!ctx || !ctx.type || ctx.type === 'queue' || ctx.type === 'search' || ctx.type === 'songs') return;
  const r = S.state.recent.filter((x) => !(x.type === ctx.type && x.id === ctx.id));
  r.unshift({ type: ctx.type, id: ctx.id, ts: Date.now() });
  S.state.recent = r.slice(0, 40); saveState(['recent']); emit('recent');
}

// ---------------------------------------------------------------- search
export function search(q, limit = 50) {
  const nq = norm(q).trim();
  if (!nq) return null;
  const words = nq.split(/\s+/);
  const score = (hay, name) => {
    let s = 0;
    for (const w of words) {
      const i = hay.indexOf(w);
      if (i < 0) return 0;
      s += i === 0 ? 6 : hay[i - 1] === ' ' ? 4 : 1;
    }
    if (name === nq) s += 30; else if (name.startsWith(nq)) s += 12;
    return s;
  };
  const top = (arr, getHay, getName, n, boost = () => 0) => {
    const out = [];
    for (const x of arr) { const s = score(getHay(x), getName(x)); if (s) out.push([s + boost(x), x]); }
    out.sort((a, b) => b[0] - a[0]);
    return out.slice(0, n);
  };
  const plays = S.state.plays;
  const songs = top(S.tracks, (t) => t.q, (t) => norm(t.t), limit, (t) => Math.min(8, (plays[t.i] || 0)) + (S.likes.has(t.i) ? 4 : 0));
  const artists = top(S.artists, (a) => a.q, (a) => a.q, 12, (a) => Math.min(10, a.tracks.length / 20));
  const albums = top(S.albums, (a) => a.q, (a) => norm(a.name), 18, (a) => (a.art ? 2 : 0));
  // your playlists match by name or by a song inside them; Amber's playlists by name
  const plHay = (p) => norm(p.name + ' ' + (p.desc || '')) + ' \u0001 ' + p.tracks.map((id) => S.byId.get(id)?.q || '').join(' ');
  const mine = top(S.state.playlists, (p) => norm(p.name), (p) => norm(p.name), 8, () => 3);
  const inside = nq.length >= 3 ? S.state.playlists.filter((p) => !mine.some((m) => m[1] === p) && words.every((w) => plHay(p).includes(w))).map((p) => [1, p]) : [];
  const made = top([...mixes(), ...madeLists()], (m) => norm(m.name), (m) => norm(m.name), 10, (m) => (m.style === 'thisis' ? 2 : 0));
  const playlists = [...mine, ...made, ...inside].slice(0, 14);
  const cand = [
    artists[0] && { kind: 'artist', s: artists[0][0] + 3, x: artists[0][1] },
    albums[0] && { kind: 'album', s: albums[0][0] + 1, x: albums[0][1] },
    songs[0] && { kind: 'song', s: songs[0][0], x: songs[0][1] },
    playlists[0] && { kind: 'playlist', s: playlists[0][0] + 2, x: playlists[0][1] },
  ].filter(Boolean).sort((a, b) => b.s - a.s);
  return { top: cand[0] || null, songs: songs.map((x) => x[1]), artists: artists.map((x) => x[1]), albums: albums.map((x) => x[1]), playlists: playlists.map((x) => x[1]) };
}

// ---------------------------------------------------------------- mixes ("Made for you")
function seeded(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
export function shuffleArr(arr, rnd = Math.random) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export const daySeed = () => { const d = new Date(); return d.getFullYear() * 1000 + d.getMonth() * 40 + d.getDate(); };
const MIX_COLORS = ['#ff8a3d', '#e94e77', '#7b61ff', '#2bb6a3', '#3d8bff', '#d4a017', '#c2417a', '#4caf50'];

// Mixes are made once and then kept exactly as they are — same songs, same order, every day —
// until you choose "Refresh mix". (On Repeat is the exception: it's a live ranking of your most-played songs.)
const slug = (x) => norm(x).replace(/[^a-z0-9]+/g, '-');
let mixMem = null;
function buildMixes() {
  const plays = S.state.plays;
  const ok = (id) => !S.hidden.has(id);
  const gen = S.state.mixGen || {};                       // bumped by "Refresh mix" to pick a new set
  const seedFor = (id, base) => seeded(base + (gen[id] || 0) * 104729);
  const out = [];
  const onRepeat = Object.entries(plays).sort((a, b) => b[1] - a[1]).map((x) => x[0]).filter((id) => S.byId.has(id) && ok(id)).slice(0, 50);
  if (onRepeat.length >= 8) out.push({ id: 'repeat', name: 'On Repeat', kind: 'Mix', tracks: onRepeat, color: '#ffb23f', desc: 'The songs you can\u2019t stop playing', live: true });
  const cutoff = Date.now() - 60 * 864e5;
  const forgotten = Object.entries(plays).filter(([id, n]) => n >= 3 && (S.state.lastPlayed[id] || 0) < cutoff && S.byId.has(id) && ok(id)).map((x) => x[0]);
  if (forgotten.length >= 10) out.push({ id: 'forgotten', name: 'Forgotten Favourites', kind: 'Mix', tracks: shuffleArr(forgotten, seedFor('forgotten', 3)).slice(0, 50), color: '#c2417a', desc: 'Songs you used to love and haven\u2019t heard in months' });
  const T = taste();
  const topG = [...S.genres].sort((a, b) => (T.genre.get(b.name) || 0) - (T.genre.get(a.name) || 0) || b.tracks.length - a.tracks.length).slice(0, 8);
  topG.forEach((g) => {
    const id = 'g-' + slug(g.name);
    const rnd = seedFor(id, hashHue(g.name) * 7919);
    const pool = g.tracks.filter((tid) => ok(tid) && !recentlySkipped(tid)).map((tid) => [Math.pow(rnd(), 1 / (1 + Math.max(0, songLove(S.byId.get(tid))) * 3)), tid]).sort((a, b) => b[0] - a[0]).map((x) => x[1]);
    const pick = spreadArtists(capArtist(pool, 3).slice(0, 50));
    out.push({ id, name: `${g.name} Mix`, kind: 'Mix', tracks: pick, color: MIX_COLORS[hashHue(g.name) % MIX_COLORS.length], genre: g.name });
  });
  for (const d of [1950, 1960, 1970, 1980, 1990, 2000, 2010]) {
    const ids = S.tracks.filter((t) => t.c === MUSIC && t.y >= d && t.y < d + 10 && ok(t.i)).map((t) => t.i);
    if (ids.length >= 30) out.push({ id: 'dec' + d, name: `${String(d).slice(2)}s Mix`, kind: 'Decade', tracks: shuffleArr(ids, seedFor('dec' + d, d)).slice(0, 60), color: MIX_COLORS[(d / 10) % MIX_COLORS.length], desc: `The best of the ${d}s from your shelves` });
  }
  // ---- Your Mix 1–6, like Spotify's Daily Mixes: each is one corner of your taste — favourites from a
  // group of artists you love, blended with similar artists (from your compilations, playlists and
  // listening sessions) that you play less.
  const fav = [...T.artist.entries()].filter(([k, v]) => v > 0 && S.artistByKey.has(k)).sort((a, b) => b[1] - a[1]).slice(0, 40).map((x) => x[0]);
  const domG = new Map();
  const domGenre = (ak) => { if (domG.has(ak)) return domG.get(ak); const c = new Map(); for (const tid of S.artistByKey.get(ak)?.tracks || []) { const g = S.byId.get(tid)?.g; if (g) c.set(g, (c.get(g) || 0) + 1); } const g = [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || ''; domG.set(ak, g); return g; };
  const used = new Set(); let mixN = 0;
  for (const lead of fav) {
    if (used.has(lead) || mixN >= 6) continue;
    const g = domGenre(lead);
    const cluster = [lead, ...fav.filter((k) => k !== lead && !used.has(k) && (artistSim(lead, k) > 0.12 || (g && domGenre(k) === g)))].slice(0, 6);
    cluster.forEach((k) => used.add(k));
    const near = new Map();
    for (const a of cluster) for (const [b, sm] of similarArtists(a, 25)) if (!cluster.includes(b) && S.artistByKey.has(b)) near.set(b, Math.max(near.get(b) || 0, sm));
    if (g) for (const ar of S.artists) if (!cluster.includes(ar.key) && !near.has(ar.key) && near.size < 25 && domGenre(ar.key) === g && ar.tracks.length >= 3) near.set(ar.key, 0.05);
    const id = 'daily' + (mixN + 1), rnd = seedFor(id, 4242 + mixN * 31);
    const pickFrom = (aks, favour) => { const pool = []; for (const a of aks) for (const tid of S.artistByKey.get(a)?.tracks || []) { const t = S.byId.get(tid); if (!t || !ok(tid) || t.du < 45 || recentlySkipped(tid)) continue; pool.push([Math.pow(rnd(), 1 / (1 + Math.max(0, songLove(t)) * favour)), tid]); } return pool.sort((a, b) => b[0] - a[0]).map((x) => x[1]); };
    const familiar = capArtist(pickFrom(cluster, 4), 7).slice(0, 30);
    const discover = capArtist(pickFrom([...near.keys()].sort((a, b) => near.get(b) - near.get(a)).slice(0, 15), 1), 3).slice(0, 20);
    const tracks = spreadArtists(blend(familiar, discover));
    if (tracks.length < 15) continue;
    mixN++;
    out.push({ id, name: `Your Mix ${mixN}`, kind: 'Mix', auto: true, tracks, color: MIX_COLORS[(mixN * 3) % MIX_COLORS.length] });
  }
  // ---- Discover Amber (like Discover Weekly): songs you've never played, by artists similar to your favourites
  if (fav.length >= 3) {
    const near = new Map(), top = new Set(fav.slice(0, 10));
    for (const a of fav.slice(0, 20)) for (const [b, sm] of similarArtists(a, 30)) if (!top.has(b) && S.artistByKey.has(b)) near.set(b, (near.get(b) || 0) + sm);
    const rnd = seedFor('discover-amber', 777);
    const pool = [];
    for (const [b, w] of near) for (const tid of S.artistByKey.get(b).tracks) { const t = S.byId.get(tid); if (!plays[tid] && ok(tid) && t.du >= 60 && !recentlySkipped(tid)) pool.push([Math.pow(rnd(), 1 / (0.2 + w)), tid]); }
    const tracks = spreadArtists(capArtist(pool.sort((a, b) => b[0] - a[0]).map((x) => x[1]), 2).slice(0, 30));
    if (tracks.length >= 15) out.push({ id: 'discover-amber', name: 'Discover Amber', kind: 'Mix', tracks, color: '#3d8bff', desc: 'Songs you\u2019ve never played, by artists like the ones you love' });
    // ---- Hidden Gems: the songs by your favourite artists that you've never played
    const rnd2 = seedFor('gems', 991), gems = [];
    for (const a of fav.slice(0, 25)) for (const tid of S.artistByKey.get(a).tracks) { const t = S.byId.get(tid); if (!plays[tid] && !S.likes.has(tid) && ok(tid) && t.du >= 60) gems.push([rnd2(), tid]); }
    const gt = spreadArtists(capArtist(gems.sort((a, b) => b[0] - a[0]).map((x) => x[1]), 3).slice(0, 40));
    if (gt.length >= 15) out.push({ id: 'gems', name: 'Hidden Gems', kind: 'Mix', tracks: gt, color: '#c2417a', desc: 'Songs by your favourite artists that you haven\u2019t played yet' });
  }
  const unplayed = S.tracks.filter((t) => t.c === MUSIC && !plays[t.i] && ok(t.i));
  out.push({ id: 'discover', name: 'Rediscover', kind: 'Mix', tracks: shuffleArr(unplayed, seedFor('discover', 11)).slice(0, 60).map((t) => t.i), color: '#7b61ff', desc: 'Songs from your CDs you\u2019ve never played in Amber' });
  return out;
}
const artistsDesc = (ids) => [...new Set(ids.map((id) => S.byId.get(id)?.pa).filter(Boolean))].slice(0, 3).join(', ') + ' and more';
export function mixes() {
  if (mixMem) return mixMem;
  const kept = new Map((S.state.mixCache?.list || []).map((m) => [m.id, m]));
  let changed = !S.state.mixCache?.kept;
  const out = buildMixes().map((m) => {
    const k = kept.get(m.id);
    if (!m.live && k?.tracks?.length) {
      // keep the saved songs and order; drop only songs that are gone or hidden
      const tracks = k.tracks.filter((id) => S.byId.has(id) && !S.hidden.has(id));
      if (tracks.length >= Math.min(8, m.tracks.length)) m = { ...m, tracks };
      else changed = true;
    } else if (!m.live) changed = true;
    if (m.genre || m.auto) m.desc = artistsDesc(m.tracks);
    return m;
  });
  if (changed) { S.state.mixCache = { kept: true, list: out.filter((m) => !m.live).map(({ id, tracks }) => ({ id, tracks })) }; saveState(['mixCache']); }
  mixMem = out;
  return out;
}
// "Refresh mix": a new set of songs for one mix (the rest stay as they are)
export function refreshMix(id) {
  S.state.mixGen = { ...(S.state.mixGen || {}), [id]: ((S.state.mixGen || {})[id] || 0) + 1 };
  const fresh = buildMixes().find((m) => m.id === id);
  const list = (S.state.mixCache?.list || []).filter((m) => m.id !== id);
  if (fresh && !fresh.live) list.push({ id, tracks: fresh.tracks });
  S.state.mixCache = { kept: true, list };
  saveState(['mixCache', 'mixGen']);
  mixMem = null;
  return mixes().find((m) => m.id === id);
}
export const mix = (id) => mixes().find((m) => m.id === id) || madeLists().find((m) => m.id === id);

// ---------------------------------------------------------------- playlists by Amber
// "This Is", genre Essentials, Greatest Hits, Recently Added, Replay. Built from what you
// own: a song that turns up on several of your CDs (best-ofs, compilations) counts as a hit.
const songKeyOf = (t) => norm(t.t).replace(/\s*[([].*?[)\]]/g, '').replace(/[^a-z0-9]+/g, '') + '|' + t.ak;
let madeMem = null;
export function madeLists() {
  const sig = `${S.tracks.length}|${S.hidden.size}|${S.state.playlists.length}`;
  if (madeMem && madeMem.sig === sig) return madeMem.list;
  const plays = S.state.plays, inPl = new Map();
  for (const p of S.state.playlists) for (const id of p.tracks) inPl.set(id, (inPl.get(id) || 0) + 1);
  // one entry per song, however many CDs it is on
  const songs = new Map();
  for (const t of S.tracks) {
    if (t.c !== MUSIC || S.hidden.has(t.i) || /^track \d+$/i.test(t.t) || /bpm[_ ]?\d|_[a-g][♭#b]?_(major|minor)|\bstems?\b|\bbacking track\b/i.test(t.t)) continue;
    const k = songKeyOf(t);
    let s = songs.get(k);
    if (!s) songs.set(k, (s = { k, ids: [], albums: new Set(), plays: 0, liked: false, pl: 0 }));
    s.ids.push(t.i); s.albums.add(t.al);
    s.plays += plays[t.i] || 0; s.liked ||= S.likes.has(t.i); s.pl += inPl.get(t.i) || 0;
  }
  const live = /\b(live|demo|remix|instrumental|karaoke|edit)\b/i;
  for (const s of songs.values()) {
    // play the studio version from the artist's own album when there is one
    const vs = s.ids.map((id) => S.byId.get(id));
    const best = vs.find((t) => !live.test(t.t) && t.album?.ak === t.ak) || vs.find((t) => !live.test(t.t)) || vs[0];
    s.id = best.i; s.t = best; s.hits = s.albums.size;
    const onBestOf = vs.some((t) => /greatest|best of|\bhits\b|essential|collection|\bgold\b|anthology|singles/i.test(t.album?.name || ''));
    s.score = (s.hits - 1) * 4 + (onBestOf ? 3 : 0) + Math.min(s.plays, 30) + (s.liked ? 5 : 0) + s.pl * 2 + (live.test(best.t) ? -3 : 0);
    s.tie = hashHue(s.k); // ties are broken in a fixed-but-random order (not A–Z) that never changes
  }
  const all = [...songs.values()];
  const byScore = (a, b) => b.score - a.score || b.hits - a.hits || a.tie - b.tie;
  // spread a ranked list so the same album/artist doesn't come up twice in a row
  const interleave = (ranked, keyFn, lead = 5) => {
    const out = ranked.slice(0, lead), rest = ranked.slice(lead);
    while (rest.length) {
      const last = out.length ? keyFn(out[out.length - 1]) : null;
      const i = rest.findIndex((x) => keyFn(x) !== last);
      out.push(...rest.splice(i < 0 ? 0 : i, 1));
    }
    return out;
  };
  const pickCapped = (ranked, keyFn, cap, n) => {
    const used = new Map(), out = [];
    for (const s of ranked) { const k = keyFn(s); if ((used.get(k) || 0) >= cap) continue; used.set(k, (used.get(k) || 0) + 1); out.push(s); if (out.length >= n) break; }
    return out;
  };
  const out = [];
  // This Is [artist]
  const byArtist = new Map();
  for (const s of all) { const a = s.t.ak; if (a) (byArtist.get(a) || byArtist.set(a, []).get(a)).push(s); }
  for (const ar of S.artists) {
    const list = byArtist.get(ar.key) || [];
    if (list.length < 15 || !ar.own.length) continue;
    const ranked = list.sort(byScore);
    const n = Math.max(15, Math.min(40, Math.round(list.length * 0.25)));
    // at least one from every album first, then the best of the rest, max 4 per album
    const firsts = [], seen = new Set();
    for (const s of ranked) if (!seen.has(s.t.al)) { seen.add(s.t.al); firsts.push(s); }
    const cap = Math.max(4, Math.ceil(n / Math.max(1, seen.size)));
    const picked = pickCapped([...new Set([...firsts.slice(0, Math.ceil(n / 2)), ...ranked])], (s) => s.t.al, cap, n);
    const uniq = [...new Set(picked)].sort(byScore);
    const tracks = interleave(uniq, (s) => s.t.al).map((s) => s.id);
    out.push({ id: 'this-' + slug(ar.key), name: `This Is ${ar.name}`, kind: 'This Is', style: 'thisis', artist: ar.key, tracks,
      color: `hsl(${hashHue(ar.key)} 55% 42%)`, desc: `This is ${ar.name}. The essential tracks, all in one playlist.`, weight: list.length + ranked.slice(0, 10).reduce((n, s) => n + s.plays, 0) * 3 });
  }
  // [Genre] Essentials
  for (const g of S.genres.slice(0, 16)) {
    const gs = all.filter((s) => s.t.g === g.name).sort(byScore);
    if (gs.length < 30) continue;
    const tracks = interleave(pickCapped(gs, (s) => s.t.ak, 2, 50), (s) => s.t.ak).map((s) => s.id);
    out.push({ id: 'ess-' + slug(g.name), name: `${g.name} Essentials`, kind: 'Essentials', style: 'ess', tracks, color: MIX_COLORS[hashHue(g.name) % MIX_COLORS.length], desc: `The biggest ${g.name} songs on your shelves` });
  }
  // decades as ranked "hits" lists (the daily decade mixes stay shuffled)
  for (const d of [1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020]) {
    const ds = all.filter((s) => s.t.y >= d && s.t.y < d + 10).sort(byScore);
    if (ds.length < 40) continue;
    const tracks = interleave(pickCapped(ds, (s) => s.t.ak, 2, 60), (s) => s.t.ak).map((s) => s.id);
    out.push({ id: 'allout' + d, name: `All Out ${String(d).slice(2)}s`, kind: 'Decade', style: 'ess', tracks, color: MIX_COLORS[(d / 10) % MIX_COLORS.length], desc: `The biggest songs of the ${d}s you own` });
  }
  // Greatest Hits of your collection
  const hits = all.filter((s) => s.hits >= 2).sort(byScore);
  if (hits.length >= 20) out.push({ id: 'greatest', name: 'Your Greatest Hits', kind: 'Playlist', style: 'ess', tracks: interleave(pickCapped(hits, (s) => s.t.ak, 2, 100), (s) => s.t.ak).map((s) => s.id), color: '#d4a017', desc: 'The songs that turn up on the most of your CDs' });
  // Moods & moments — by genre, title words or length, ranked like the Essentials
  const albumOf = (t) => t.album?.name || '';
  const MOODS = [
    ['mood-chill', 'Chill Lounge', '#2bb6a3', 'Slow down: lounge, ambient and new age from your shelves', (t) => /new age|lounge|ambient|chill|easy listening|relax/i.test(t.g || '')],
    ['mood-jazz', 'Jazz Café', '#d4a017', 'Smoky, easy jazz and blues', (t) => /jazz|blues|swing|bossa/i.test(t.g || '')],
    ['mood-party', 'Dance Party', '#e94e77', 'Disco, house and dance-floor fillers', (t) => /dance|house|disco|club|techno|electro/i.test(t.g || '')],
    ['mood-rock', 'Rock Classics', '#c2417a', 'The big rock songs from before 2000', (t) => /rock/i.test(t.g || '') && t.y && t.y < 2000],
    ['mood-movies', 'Movie Magic', '#7b61ff', 'Soundtracks and film themes', (t) => /soundtrack|film|score|musical/i.test(t.g || '') || /motion picture|soundtrack|bande originale/i.test(albumOf(t))],
    ['mood-world', 'World Tour', '#ff8a3d', 'Latin, oriental, African and more from around the world', (t) => /world|latin|oriental|african|arab|marocain|reggae|indian|flamenco|salsa|ra[iï]\b/i.test(t.g || '')],
    ['mood-french', 'French Café', '#3d8bff', 'Chanson and French pop', (t) => /french|chanson|vari[eé]t[eé]/i.test(t.g || '')],
    ['mood-rnb', 'Hip-Hop & R&B', '#4caf50', 'Beats, rhymes and soul', (t) => /rap|hip.?hop|r&b|rnb|soul|funk/i.test(t.g || '')],
    ['mood-classical', 'Classical Calm', '#8e7cc3', 'Peaceful classical pieces', (t) => /classical|baroque|opera/i.test(t.g || '')],
    ['mood-love', 'Love Songs', '#e94e77', 'Songs about love, in every language', (t) => /\b(love|lover|amour|amor|amore|heart|coeur|cœur|kiss|darling)\b/i.test(t.t)],
    ['mood-xmas', 'Christmas', '#c62828', 'Festive songs from your collection', (t) => /christmas|no[eë]l\b|xmas|santa|jingle|sleigh|snowman|reindeer|mistletoe/i.test(t.t + ' ' + albumOf(t))],
    ['mood-live', 'Live & Unplugged', '#795548', 'Concert recordings and acoustic versions', (t, s) => s.ids.some((id) => { const v = S.byId.get(id); return /\blive\b|unplugged|acoustic|in concert|en concert/i.test(v.t + ' ' + albumOf(v)); })],
    ['mood-long', 'Deep Listening', '#37474f', 'Long songs to get lost in — 7 minutes and up', (t) => t.du >= 420 && t.du < 1800],
    ['mood-quick', 'Quick Hits', '#ff7043', 'Short and sweet — every song under 3 minutes', (t) => t.du >= 80 && t.du < 180],
  ];
  for (const [id, name, color, desc, pred] of MOODS) {
    const list = all.filter((s) => pred(s.t, s)).sort(byScore);
    if (list.length < 25) continue;
    out.push({ id, name, kind: 'Mood', style: 'ess', tracks: interleave(pickCapped(list, (s) => s.t.ak, 2, 60), (s) => s.t.ak).map((s) => s.id), color, desc });
  }
  // One-Hit Wonders: artists you own exactly one song by
  const ohw = S.artists.filter((a) => a.tracks.length === 1 && !S.hidden.has(a.tracks[0]) && S.byId.get(a.tracks[0])?.du >= 90).map((a) => a.tracks[0]).sort((x, y) => hashHue(x) - hashHue(y));
  if (ohw.length >= 25) out.push({ id: 'mood-ohw', name: 'One-Hit Wonders', kind: 'Mood', style: 'ess', tracks: ohw.slice(0, 80), color: '#00897b', desc: 'Artists you own exactly one song by' });
  // Recently Added (last 60 days)
  const recent = S.tracks.filter((t) => t.ad && t.ad > Date.now() - 60 * 864e5 && !S.hidden.has(t.i)).sort((a, b) => b.ad - a.ad || (a.album?.name || '').localeCompare(b.album?.name || '') || (a.n || 0) - (b.n || 0));
  if (recent.length >= 5) out.push({ id: 'added', name: 'Recently Added', kind: 'Playlist', style: 'ess', tracks: recent.slice(0, 200).map((t) => t.i), color: '#2bb6a3', desc: 'Everything new in your library from the last 60 days' });
  // Replay [year] — your most-played songs, from the listening log
  const yr = new Date().getFullYear(), cnt = new Map();
  for (const [id, ts] of S.state.history || []) if (new Date(ts).getFullYear() === yr && S.byId.has(id)) cnt.set(id, (cnt.get(id) || 0) + 1);
  if (cnt.size >= 10) out.push({ id: 'replay' + yr, name: `Replay ${yr}`, kind: 'Replay', style: 'ess', tracks: [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 100).map((x) => x[0]), color: '#e94e77', desc: `Your top songs of ${yr}, updated as you listen` });
  madeMem = { sig, list: out };
  return out;
}
export const thisIsFor = (artistKey) => madeLists().find((m) => m.artist === artistKey);

export function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export const fmtTime = (s) => { s = Math.max(0, Math.floor(s || 0)); const m = Math.floor(s / 60); return `${m}:${String(s % 60).padStart(2, '0')}`; };
export const fmtLong = (s) => { const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h ? `${h} hr ${m} min` : `${m} min`; };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const hashHue = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 360; };


// ================================================================= Taste: what you actually love
// Like Spotify, Amber learns from what you do, not only from what you own. Songs you finish count for
// them, songs you skip in the first 30 seconds count against them, likes and playlists count most, and
// recent listening counts more than old. Artists that turn up together — on the same compilation CD, in
// the same playlist of yours, or played back to back — are treated as similar, the way Spotify learns
// "similar" from millions of playlists.
const VARIOUS = /^(unknown artist|various artists?|various|va|divers|artistes divers|compilation)?$/;
let tasteMem = null;
export function recordSkip(id) {
  const sk = (S.state.skips ||= {});
  sk[id] = [((sk[id] || [])[0] || 0) + 1, Date.now()];
  const keys = Object.keys(sk);
  if (keys.length > 4000) keys.sort((a, b) => sk[a][1] - sk[b][1]).slice(0, keys.length - 4000).forEach((k) => delete sk[k]);
  saveState(['skips']);
}
export function taste() {
  const h = S.state.history || [];
  const sig = `${S.tracks.length}|${h.length >> 3}|${S.likes.size}|${S.state.playlists.length}|${S.state.playlists.reduce((n, p) => n + p.tracks.length, 0)}|${Object.keys(S.state.skips || {}).length}`;
  if (tasteMem && tasteMem.sig === sig) return tasteMem;
  const now = Date.now(), DAY = 864e5;
  const track = new Map(), artist = new Map(), genre = new Map();
  const add = (m, k, v) => { if (k) m.set(k, (m.get(k) || 0) + v); };
  const seen = new Set();
  for (const [id, ts, secs] of h) {
    const t = S.byId.get(id); if (!t) continue; seen.add(id);
    const done = t.du ? Math.min(1, secs / t.du) : 0.5;
    const w = (done >= 0.8 ? 1 : done >= 0.4 ? 0.5 : secs < 30 ? -0.4 : 0.1) * Math.pow(0.5, (now - ts) / (60 * DAY));
    add(track, id, w); add(artist, t.ak, w); add(genre, t.g, w);
  }
  for (const [id, n] of Object.entries(S.state.plays || {})) {   // older plays, from before the listening log
    if (seen.has(id)) continue; const t = S.byId.get(id); if (!t) continue;
    const w = Math.min(n, 10) * 0.25; add(track, id, w); add(artist, t.ak, w * 0.6); add(genre, t.g, w * 0.4);
  }
  for (const [id, [n, last]] of Object.entries(S.state.skips || {})) {
    const t = S.byId.get(id); if (!t) continue;
    const w = -0.8 * Math.min(n, 5) * Math.pow(0.5, (now - last) / (90 * DAY));
    add(track, id, w); add(artist, t.ak, w * 0.2); add(genre, t.g, w * 0.1);
  }
  for (const id of S.likes) { const t = S.byId.get(id); if (t) { add(track, id, 3); add(artist, t.ak, 1.5); add(genre, t.g, 0.8); } }
  for (const p of S.state.playlists) for (const id of p.tracks) { const t = S.byId.get(id); if (t) { add(track, id, 1); add(artist, t.ak, 0.4); add(genre, t.g, 0.25); } }
  for (const k of [...artist.keys()]) if (VARIOUS.test(k)) artist.delete(k);
  // artist ↔ artist links
  const co = new Map();
  const link = (a, b, w) => { if (a === b) return; let m = co.get(a); if (!m) co.set(a, (m = new Map())); m.set(b, (m.get(b) || 0) + w); };
  const group = (aks, w) => { const u = [...new Set(aks)].filter((k) => k && !VARIOUS.test(k)).slice(0, 40); if (u.length < 2) return; const each = w / Math.sqrt(u.length); for (const a of u) for (const b of u) link(a, b, each); };
  for (const al of S.albums) if (al.c === MUSIC && al.tracks.length >= 4) { const aks = al.tracks.map((id) => S.byId.get(id)?.ak); if (new Set(aks).size >= 3) group(aks, 1); }
  for (const p of S.state.playlists) group(p.tracks.map((id) => S.byId.get(id)?.ak), 2);
  let prev = null;
  for (const [id, ts, secs] of h) {
    const t = S.byId.get(id);
    if (!t || secs < 30 || VARIOUS.test(t.ak)) { prev = null; continue; }
    if (prev && ts - prev.end < 30 * 60e3 && prev.ak !== t.ak) { link(prev.ak, t.ak, 0.3); link(t.ak, prev.ak, 0.3); }
    prev = { ak: t.ak, end: ts + secs * 1000 };
  }
  const tot = new Map(); for (const [a, m] of co) { let s = 0; for (const v of m.values()) s += v; tot.set(a, s); }
  let maxA = 1, maxT = 1; for (const v of artist.values()) maxA = Math.max(maxA, v); for (const v of track.values()) maxT = Math.max(maxT, v);
  tasteMem = { sig, track, artist, genre, co, tot, maxA, maxT };
  return tasteMem;
}
// how alike two artists are, 0…1
export function artistSim(a, b) {
  if (!a || !b) return 0; if (a === b) return 1;
  const T = taste(), w = T.co.get(a)?.get(b);
  return w ? Math.min(1, (w / Math.sqrt((T.tot.get(a) || 1) * (T.tot.get(b) || 1))) * 3) : 0;
}
export function similarArtists(ak, n = 15) {
  const m = taste().co.get(ak); if (!m) return [];
  return [...m.keys()].map((b) => [b, artistSim(ak, b)]).sort((x, y) => y[1] - x[1]).slice(0, n);
}
// how much you like a song, about -1…1 (0 = no opinion yet)
export function songLove(t) {
  if (!t) return 0;
  const T = taste();
  return Math.max(-1, Math.min(1, (T.track.get(t.i) || 0) / Math.max(2, T.maxT * 0.5) + ((T.artist.get(t.ak) || 0) / T.maxA) * 0.5));
}
export const recentlySkipped = (id) => { const s = S.state.skips?.[id]; return !!s && s[0] >= 2 && Date.now() - s[1] < 45 * 864e5; };
// list helpers for the mixes
function capArtist(ids, cap) { const n = new Map(), out = []; for (const id of ids) { const a = S.byId.get(id)?.ak; const c = n.get(a) || 0; if (c >= cap) continue; n.set(a, c + 1); out.push(id); } return out; }
function blend(a, b) { const out = []; let i = 0, j = 0; while (i < a.length || j < b.length) { for (let k = 0; k < 3 && i < a.length; k++) out.push(a[i++]); for (let k = 0; k < 2 && j < b.length; k++) out.push(b[j++]); } return out; }
function spreadArtists(ids) {
  const out = [], rest = [...ids];
  while (rest.length) {
    const last = out.slice(-2).map((id) => S.byId.get(id)?.ak);
    let i = rest.findIndex((id) => !last.includes(S.byId.get(id)?.ak));
    out.push(...rest.splice(i < 0 ? 0 : i, 1));
  }
  return out;
}

// ================================================================= CDs & compilations
// Every various-artists CD (and multi-artist CDs not tagged that way), sorted into a shelf by style,
// with numbered series (Buddha-Bar, Café del Mar, NRJ…) kept together.
const CD_CATS = [
  ['lounge', 'Lounge & Chill', /new age|lounge|ambient|chill|easy/i, /buddha|caf[eé] del mar|lounge|chill|\bzen\b|relax|\bspa\b|h[oô]tel|costes|saint-germain|essential elements|ambiance|nirvana|galaxy/i],
  ['soundtracks', 'Soundtracks', /soundtrack|film|score|musical/i, /motion picture|soundtrack|bande originale|\bost\b|forrest gump|lion king|moulin rouge|\bfilms?\b|movie/i],
  ['dance', 'Dance & Club', /dance|house|disco|club|techno|electro/i, /dance|disco|\bnrj\b|club|floor|party|clubbing/i],
  ['jazz', 'Jazz & Blues', /jazz|blues|swing|bossa/i, /jazz|blues/i],
  ['world', 'World', /world|latin|oriental|african|arab|marocain|reggae|indian|flamenco/i, /latino?|arabia|india|africa|orient|sahara|barrio|salsa|tango|brazil|cuba|lambada/i],
  ['french', 'French', /french|chanson|vari/i, /fran[cç]ais|chanson|qu[eé]bec|paris|ind[eé]tendances/i],
  ['rnb', 'Hip-Hop & R&B', /rap|hip|r&b|rnb|soul|funk/i, /r ?& ?b|\brap\b|hip.?hop|soul|funk/i],
  ['classical', 'Classical', /classical|baroque|opera/i, /classi|mozart|bach|op[eé]ra|symphon/i],
  ['rock', 'Rock & Pop', /rock|pop/i, /rock|\bpop\b|hits|love generation|^now\b/i],
];
export const CD_CAT_NAMES = Object.fromEntries([...CD_CATS.map((c) => [c[0], c[1]]), ['other', 'More compilations']]);
function seriesOf(name) {
  let b = name.split(/\s+[-–:]\s+|\s*\(|\s*\[/)[0].trim();
  b = b.replace(/\s+(vol(ume)?\.?\s*\S+|cd\s*\d+|disc\s*\d+|compil\b.*|part\s*\d+)\b.*$/i, '');
  b = b.replace(/[\s.]+\d+([\s-]\d+)?\s*$/, '').replace(/\s+[IVX]{1,5}\s*$/, '').replace(/\s+vol\.?\S*$/i, '').trim();
  b = b.replace(/[\s,;:.\-–]+$/, '');
  return b || name;
}
let cdMem = null;
export function cds() {
  const sig = `${S.albums.length}|${S.tracks.length}`;
  if (cdMem && cdMem.sig === sig) return cdMem;
  const list = [];
  for (const al of S.albums) {
    if (al.c !== MUSIC || al.kind === 'singles') continue;
    const tr = al.tracks.map((id) => S.byId.get(id)).filter(Boolean);
    if (tr.length < 3) continue;
    const various = /^(various|va$|divers|artistes divers|compilation)/i.test(al.artist || '');
    const distinct = new Set(tr.map((t) => t.ak)).size;
    if (!various && !(tr.length >= 6 && distinct >= Math.max(4, tr.length * 0.6))) continue;
    const gc = new Map(); for (const t of tr) if (t.g) gc.set(t.g, (gc.get(t.g) || 0) + 1);
    const g = [...gc.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    const cat = CD_CATS.find((c) => c[3].test(al.name)) || CD_CATS.find((c) => g && c[2].test(g));
    list.push({ al, cat: cat ? cat[0] : 'other', series: seriesOf(al.name) });
  }
  const byName = (a, b) => a.al.name.localeCompare(b.al.name, undefined, { numeric: true });
  const groups = new Map();
  for (const x of list) { const k = norm(x.series).replace(/[^a-z0-9]+/g, ' ').trim(); if (!groups.has(k)) groups.set(k, { key: k.replace(/ /g, '-'), name: x.series, items: [] }); groups.get(k).items.push(x); }
  const series = [...groups.values()].filter((s) => s.items.length >= 2).sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name));
  for (const s of series) s.items.sort(byName);
  const cats = Object.entries(CD_CAT_NAMES).map(([key, name]) => ({ key, name, items: list.filter((x) => x.cat === key).sort((a, b) => a.series.localeCompare(b.series) || byName(a, b)) })).filter((c) => c.items.length);
  cdMem = { sig, list, series, cats };
  return cdMem;
}


// ================================================================= Lyrics
const lyrMem = new Map();
export function getLyrics(t) {
  if (!t) return Promise.resolve({ none: true });
  if (lyrMem.has(t.i)) return lyrMem.get(t.i);
  const p = fetch(`/api/lyrics/${t.i}?` + new URLSearchParams({ a: t.a || '', t: t.t || '', d: String(Math.round(t.du || 0)) }))
    .then((r) => r.json()).catch(() => ({ none: true, offline: true }));
  lyrMem.set(t.i, p);
  p.then((r) => { if (r.offline) lyrMem.delete(t.i); });
  return p;
}
export const forgetLyrics = (id) => lyrMem.delete(id);
export function parseLrc(s) {
  const out = [];
  for (const line of String(s || '').split(/\r?\n/)) {
    const tags = [...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!tags.length) continue;
    const text = line.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of tags) out.push({ t: +m[1] * 60 + +m[2], text });
  }
  return out.sort((a, b) => a.t - b.t);
}

// how alike two songs sound, 0…1, from what the Mac measured in the files: tempo (half/double time
// counts as close), how strong the beat is, brightness, loud-vs-soft movement, loudness, stereo width
export function soundLike(a, b) {
  if (!a || !b) return null;
  const [t1, b1, l1, d1, h1, w1] = a, [t2, b2, l2, d2, h2, w2] = b;
  const lt = Math.abs(Math.log2(t1 / t2)), dt = Math.min(lt, Math.abs(lt - 1) + 0.08);
  const z = (dt / 0.09) ** 2 + ((b1 - b2) / 0.22) ** 2 + (Math.log((h1 + 0.02) / (h2 + 0.02)) / 0.45) ** 2
    + ((d1 - d2) / 4.5) ** 2 + ((l1 - l2) / 7) ** 2 + ((w1 - w2) / 0.12) ** 2;
  return Math.exp(-z / 6);
}
export function meanSound(list) {
  const fx = list.map((t) => t?.fx).filter(Boolean); if (!fx.length) return null;
  const m = [0, 0, 0, 0, 0, 0];
  for (const f of fx) for (let i = 0; i < 6; i++) m[i] += (i === 0 ? Math.log2(f[0]) : f[i]) / fx.length;
  m[0] = 2 ** m[0]; return m;
}
