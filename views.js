// Amber — pages
import { progressive, radioArt } from './ui.js';
import { icon } from './icons.js';
import {
  S, esc, fmtLong, fmtTime, greeting, mixes, mix, madeLists, thisIsFor, search, playlist, daySeed, shuffleArr, pinState, setPinned,
  hashHue, norm, saveState, refreshStatus, addToPlaylist, createPlaylist, movePlaylistTrack, isAvail, cds, similarArtists,
} from './store.js';
import {
  $, go, albumArt, trackArt, artistArt, collageArt, mixArt, likedArt, collArt, COLL_META, artColor, fab, albumCard, artistCard,
  mixCard, playlistCard, collCard, shelf, trackList, virtualList, trackRow, registerList, contextIds, toast,
  editPlaylist, artistOrder, prompt,
} from './ui.js';
import { P, radioFor } from './player.js';

const view = () => $('#view');
const setWash = (c) => { view().style.setProperty('--wash', c || '#2a1f10'); };
const setHeader = (c) => { $('#main').style.setProperty('--hdr', c || '#18181c'); };
const seededRand = (seed) => { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
const MUSIC = 'music';

function heroColor(albumId, el) {
  artColor(S.albumById.get(albumId)?.img || albumId).then((c) => { if (c) { el.style.setProperty('--hc', c); setHeader(c); } });
}

function actions(key, ids, { shuffle = true, download = true, extra = '' } = {}) {
  const ps = pinState(ids);
  return `<div class="actions">${fab(key, 24)}
    ${shuffle ? `<button class="act-btn sm${P.ctx?.key === key && P.shuffle ? ' on' : ''}" data-shuffle="${esc(key)}" title="Shuffle">${icon('shuffle', 26)}</button>` : ''}
    ${download && ids.length ? `<button class="act-btn sm ${ps !== 'none' ? 'on' : ''} ${ps === 'progress' ? 'progress' : ''}" data-pin="${esc(key)}" title="${ps === 'none' ? 'Download to Mac (play without SSD or internet)' : 'Remove download'}">${icon(ps === 'none' ? 'download' : 'downloaded', 28)}</button>` : ''}
    <button class="act-btn sm" data-menu="${esc(key)}" title="More">${icon('more', 26)}</button>${extra}</div>`;
}

// "Find in playlist": filters the rows on this page as you type (⌘F)
const findBox = (type) => `<label class="find-in" title="Find in ${esc(String(type).toLowerCase())} (⌘F)">${icon('search', 16)}<input data-findin placeholder="Find in ${esc(String(type).toLowerCase())}" spellcheck="false"></label>`;

// ================================================================= HOME
export function home() {
  setWash('#3a2810'); setHeader('#24190c');
  const recent = S.state.recent.map(recentItem).filter(Boolean);
  const quick = [{ key: 'liked', name: 'Liked Songs', art: likedArt(true), go: '/liked' }, ...recent.slice(0, 7)];
  if (quick.length < 8) {
    const r = seededRand(daySeed());
    const extra = shuffleArr(S.albums.filter((a) => a.c === MUSIC && a.art && a.kind === 'album'), r).slice(0, 8 - quick.length);
    quick.push(...extra.map((a) => ({ key: 'album:' + a.id, name: a.name, art: albumArt(a, true), go: '/album/' + a.id })));
  }
  const mx = mixes();
  const daily = mx.filter((m) => m.kind === 'Daily Mix' || m.kind === 'Mix');
  const decades = mx.filter((m) => m.kind === 'Decade');
  const recentAdded = S.albums.filter((a) => a.c === MUSIC).sort((a, b) => b.added - a.added).slice(0, 24);
  const rnd = seededRand(daySeed() + 7);
  const rediscover = shuffleArr(S.albums.filter((a) => a.c === MUSIC && a.kind === 'album' && a.art), rnd).slice(0, 24);
  const plays = S.state.plays;
  const topArtists = [...S.artists].map((a) => ({ a, s: a.tracks.reduce((n, id) => n + (plays[id] || 0), 0) * 3 + a.tracks.length + (a.art ? 5 : 0) }))
    .sort((x, y) => y.s - x.s).slice(0, 24).map((x) => x.a);
  const collCounts = {};
  for (const t of S.tracks) collCounts[t.c] = (collCounts[t.c] || 0) + 1;
  const topGenres = [...S.genres].slice(0, 3);
  const banner = statusBanner();

  return `<div class="bg-wash"></div><div class="page-top">
  <div class="pad"><h1 class="h1">${greeting()}</h1>
  <div class="quick">${quick.map((q) => `<div class="qtile" data-go="${q.go}" data-ctxrow="${esc(q.key)}" ${q.key !== 'liked' ? `data-menu="${esc(q.key)}"` : ''}><div class="cov">${q.art}</div><div class="n">${esc(q.name)}</div>${fab(q.key, 16)}</div>`).join('')}</div></div>
  ${banner}
  <div class="pad"><div class="action-strip">
    <button class="act-card surprise" data-surprise><span class="ic">${icon('dice', 26)}</span><span><b>Surprise Me</b><small>Any song from all ${S.tracks.length.toLocaleString()}</small></span></button>
    <button class="act-card albumshuf" data-albumshuffle="music"><span class="ic">${icon('albums', 26)}</span><span><b>Album Shuffle</b><small>Random albums, played start to finish</small></span></button>
    <a class="act-card stats" href="#/stats"><span class="ic">${icon('chart', 26)}</span><span><b>Your Stats</b><small>Your own Wrapped — any day of the year</small></span></a>
  </div></div>
  ${shelf('Made for you', daily.map(mixCard).join(''), { sub: 'Mixes from your own collection — they keep their order until you refresh them' })}
  ${recent.length ? shelf('Recently played', recent.slice(0, 20).map((r) => r.card).join('')) : ''}
  ${(() => { const ti = topArtists.map((a) => thisIsFor(a.key)).filter(Boolean).slice(0, 16); return ti.length ? shelf('This Is', ti.map(mixCard).join(''), { sub: 'The essential tracks of your top artists', more: '/made/thisis' }) : ''; })()}
  ${(() => { const ml = madeLists().filter((m) => m.style === 'ess' && m.kind !== 'Decade' && m.kind !== 'Mood'); return ml.length ? shelf('Playlists by Amber', ml.map(mixCard).join(''), { sub: 'Built from your own collection', more: '/made' }) : ''; })()}
  ${(() => { const ml = madeLists().filter((m) => m.kind === 'Mood'); return ml.length ? shelf('Moods & moments', ml.map(mixCard).join(''), { sub: 'A playlist for every mood', more: '/made/moods' }) : ''; })()}
  ${(() => { const d = cds(); return d.series.length ? shelf('Your CD shelf', d.series.slice(0, 16).map(seriesCard).join(''), { sub: 'Compilations and series, kept together', more: '/library/cds' }) : ''; })()}
  ${shelf('Recently added', recentAdded.map((a) => albumCard(a)).join(''), { more: '/library/albums?sort=added' })}
  ${shelf('Your collections', Object.keys(S.collections).filter((k) => collCounts[k]).map((k) => collCard(k, collCounts[k])).join(''), { sub: 'Music, your creations, shows and sounds — kept apart' })}
  ${shelf('Your top artists', topArtists.map(artistCard).join(''), { more: '/library/artists' })}
  ${shelf('Rediscover your CDs', rediscover.map((a) => albumCard(a)).join(''), { sub: 'Albums picked for today' })}
  ${decades.length ? shelf('Through the decades', [...madeLists().filter((m) => m.kind === 'Decade'), ...decades].map(mixCard).join('')) : ''}
  ${topGenres.map((g) => {
    const al = shuffleArr([...new Set(g.tracks.map((id) => S.byId.get(id)?.al))].map((id) => S.albumById.get(id)).filter((a) => a?.art), seededRand(daySeed() + hashHue(g.name))).slice(0, 20);
    return shelf(g.name, al.map((a) => albumCard(a)).join(''), { sub: 'More of what you have', more: '/genre/' + encodeURIComponent(g.name) });
  }).join('')}
  </div>`;
}
function recentItem(r) {
  const key = `${r.type}:${r.id}`;
  switch (r.type) {
    case 'album': { const a = S.albumById.get(r.id); return a && { key, name: a.name, art: albumArt(a, true), go: '/album/' + a.id, card: albumCard(a) }; }
    case 'artist': { const a = S.artistByKey.get(r.id); return a && { key, name: a.name, art: artistArt(a, true), go: '/artist/' + encodeURIComponent(a.key), card: artistCard(a) }; }
    case 'playlist': { const p = playlist(r.id); return p && { key, name: p.name, art: collageArt(p.tracks, p.id, true), go: '/playlist/' + p.id, card: playlistCard(p) }; }
    case 'mix': { const m = mix(r.id); return m && { key, name: m.name, art: mixArt(m), go: '/mix/' + m.id, card: mixCard(m) }; }
    case 'genre': return { key, name: r.id, art: `<div class="ph sm" style="background:hsl(${hashHue(r.id)} 55% 40%)">${icon('music', 20)}</div>`, go: '/genre/' + encodeURIComponent(r.id), card: '' };
    case 'collection': return S.collections[r.id] && { key, name: S.collections[r.id], art: collArt(r.id, true), go: '/collection/' + r.id, card: collCard(r.id, contextIds(key).length) };
    case 'liked': return null;
    default: return null;
  }
}
function statusBanner() {
  const st = S.status;
  if (st.everyone) return '';   // Amber for everyone always streams from OneDrive: nothing to explain
  if (st.mode === 'cloud') return `<div class="banner" style="margin-top:26px">${icon('cloud', 26)}<div class="meta"><b>Streaming from OneDrive</b><span>Your SSD isn’t connected, so Amber is playing your original files straight from OneDrive.</span></div></div>`;
  if (st.mode === 'offline') return `<div class="banner" style="margin-top:26px">${icon('laptop', 26)}<div class="meta"><b>Playing from this Mac</b><span>No SSD and no internet — songs you’ve downloaded or played recently still work. Everything else is greyed out.</span></div><a class="pill-btn" href="#/downloads">Downloaded</a></div>`;
  if (st.ssd && !st.cloud?.connected) return `<div class="banner" style="margin-top:26px">${icon('cloud', 26)}<div class="meta"><b>Listen without your SSD</b><span>Connect OneDrive once and Amber will stream your music from the cloud whenever the SSD isn’t plugged in.</span></div><a class="pill-btn accent" href="#/settings">Set up</a></div>`;
  return '';
}

// ================================================================= SEARCH
let lastQ = '';
const route_only = () => new URLSearchParams(location.hash.split('?')[1] || '').get('only') || '';
export function searchView(q) {
  setWash('#1d2433'); setHeader('#161a22');
  lastQ = q || '';
  if (!q) return browse();
  const r = search(q);
  const only = route_only();
  if (r && only) for (const k of ['songs', 'artists', 'albums', 'playlists']) if (k !== only) r[k] = [];
  if (r && only) r.top = null;
  const chips = r ? `<div class="pad search-chips">${[['', 'All'], ['songs', 'Songs'], ['artists', 'Artists'], ['albums', 'Albums'], ['playlists', 'Playlists']].map(([k, n]) => `<a class="chip${(only || '') === k ? ' on' : ''}" href="#/search?q=${encodeURIComponent(q)}${k ? '&only=' + k : ''}">${n}</a>`).join('')}</div>` : '';
  if (!r || (!r.songs.length && !r.artists.length && !r.albums.length && !r.playlists.length)) {
    return `<div class="page-top pad"><div class="empty">${icon('search', 54)}<div class="big">No results for “${esc(q)}”</div><div>Check the spelling, or try fewer or different keywords.</div></div></div>`;
  }
  const top = r.top;
  let topHtml = '';
  if (top) {
    const x = top.x;
    const conf = {
      artist: () => ({ art: `<div class="art round">${artistArt(x)}</div>`, t: x.name, tag: 'Artist', s: '', go: '/artist/' + encodeURIComponent(x.key), key: 'artist:' + x.key }),
      album: () => ({ art: `<div class="art">${albumArt(x)}</div>`, t: x.name, tag: 'Album', s: x.artist, go: '/album/' + x.id, key: 'album:' + x.id }),
      song: () => ({ art: `<div class="art">${trackArt(x, false)}</div>`, t: x.t, tag: 'Song', s: x.a, go: '/album/' + x.al, key: 'track:' + x.i }),
      // your own playlists live at /playlist/…, Amber's (This Is, mixes, Greatest Hits…) at /mix/…
      playlist: () => x.kind
        ? ({ art: `<div class="art">${mixArt(x)}</div>`, t: x.name, tag: x.kind === 'Mix' || x.kind === 'Decade' ? 'Mix' : 'Playlist', s: 'Amber', go: '/mix/' + x.id, key: 'mix:' + x.id })
        : ({ art: `<div class="art">${collageArt(x.tracks, x.id)}</div>`, t: x.name, tag: 'Playlist', s: `${x.tracks.length} songs`, go: '/playlist/' + x.id, key: 'playlist:' + x.id }),
    }[top.kind]();
    topHtml = `<div><h2 class="h2" style="margin-bottom:14px">Top result</h2><div class="top-result" data-go="${conf.go}">${conf.art}<div class="t">${esc(conf.t)}</div><div class="s">${conf.s ? `<span>${esc(conf.s)}</span>` : ''}<span class="tag">${conf.tag}</span></div>${fab(conf.key, 22)}</div></div>`;
  }
  // the player works with song IDs: search returns whole song records, so hand it their IDs
  const songIds = r.songs.map((t) => t.i);
  const sKey = registerList(songIds, 'search:' + q);
  if (only === 'songs') return `<div class="page-top">${chips}${trackList(songIds, 'search:' + q)}</div>`;
  return `<div class="page-top">${chips}
    ${r.songs.length || topHtml ? `<div class="pad search-top">${topHtml}`: '<div style="display:none">'}
      <div><h2 class="h2" style="margin-bottom:14px">Songs</h2><div class="mini-list tracks no-album">${r.songs.slice(0, 5).map((t, i) => trackRow(t, i, sKey, { mode: 'mini' })).join('')}</div></div>
    </div>
    ${r.artists.length ? shelf('Artists', r.artists.map(artistCard).join('')) : ''}
    ${r.albums.length ? shelf('Albums', r.albums.map((a) => albumCard(a)).join('')) : ''}
    ${r.playlists.length ? shelf('Playlists', r.playlists.map((p) => p.kind ? mixCard(p) : playlistCard(p)).join('')) : ''}
    ${r.songs.length > 5 ? `<section class="shelf"><div class="pad shelf-head"><h2 class="h2">All matching songs</h2></div>${trackList(songIds, 'search:' + q)}</section>` : ''}
  </div>`;
}
function browse() {
  const tile = (name, color, art, go) => `<div class="gtile" data-go="${go}" style="background:${color}">${esc(name)}${art || ''}</div>`;
  const gArt = (g) => { const al = g.tracks.map((id) => S.byId.get(id)?.album).find((a) => a?.art); return al ? `<img src="art/${al.img}_s.jpg" alt="">` : ''; };
  const collCounts = {}; for (const t of S.tracks) collCounts[t.c] = (collCounts[t.c] || 0) + 1;
  const rq = S.state.recentSearches || [];
  const made = madeLists();
  return `<div class="page-top pad">
    ${rq.length ? `<h2 class="h2" style="margin:0 0 10px">Recent searches</h2><div class="recent-q">${rq.map((q) => `<a class="chip" href="#/search?q=${encodeURIComponent(q)}">${icon('clock', 14)} ${esc(q)}<span class="x" data-rmq="${esc(q)}" title="Remove">✕</span></a>`).join('')}<button class="chip" data-clearq>Clear all</button></div>` : ''}
    <h1 class="h1"${rq.length ? ' style="margin-top:26px"' : ''}>Browse all</h1>
    ${made.length ? `<h2 class="h2" style="margin:26px 0 14px">Playlists by Amber</h2>
    <div class="tiles">${[['This Is', '/made/thisis', 'linear-gradient(135deg,#ff6a3d,#c2417a)'], ['Essentials', '/made/ess', 'linear-gradient(135deg,#7b61ff,#2152ff)'], ['Decades', '/made/decades', 'linear-gradient(135deg,#d4a017,#ff8a3d)'], ['Moods', '/made/moods', 'linear-gradient(135deg,#e94e77,#7b61ff)'], ['CDs & Compilations', '/library/cds', 'linear-gradient(135deg,#2bb6a3,#1d5f8a)'], ['Made for you', '/made/mixes', 'linear-gradient(135deg,#2bd2a3,#0a7a5c)']].map(([n, g, c]) => `<div class="gtile" data-go="${g}" style="background:${c}">${n}</div>`).join('')}</div>` : ''}
    <h2 class="h2" style="margin:26px 0 14px">Collections</h2>
    <div class="tiles">${Object.keys(S.collections).filter((k) => collCounts[k]).map((k) => `<div class="gtile" data-go="/collection/${k}" style="background:${COLL_META[k].grad}">${esc(S.collections[k])}<div style="position:absolute;right:14px;bottom:12px;opacity:.85">${icon(COLL_META[k].icon, 46)}</div></div>`).join('')}</div>
    <h2 class="h2" style="margin:30px 0 14px">Genres</h2>
    <div class="tiles">${S.genres.map((g) => tile(g.name, `hsl(${hashHue(g.name)} 58% 38%)`, gArt(g), '/genre/' + encodeURIComponent(g.name))).join('')}</div>
    <h2 class="h2" style="margin:30px 0 14px">Decades</h2>
    <div class="tiles">${made.filter((m) => m.kind === 'Decade').map((m) => tile(m.name.replace('All Out ', ''), m.color, '', '/mix/' + m.id)).join('')}</div>
  </div>`;
}

// ================================================================= LIBRARY
const libTabs = [['playlists', 'Playlists'], ['albums', 'Albums'], ['cds', 'CDs'], ['artists', 'Artists'], ['songs', 'Songs'], ['genres', 'Genres']];
export function library(tab = 'albums', params) {
  setWash('#22201c'); setHeader('#1a1917');
  const chips = `<div class="filters">${libTabs.map(([k, n]) => `<a class="chip${k === tab ? ' on' : ''}" href="#/library/${k}">${n}</a>`).join('')}</div>`;
  let body = '';
  if (tab === 'albums') {
    const sort = params.get('sort') || S.state.settings.sort_albums || 'name';
    const f = params.get('f') || '';
    let list = S.albums.filter((a) => a.c === MUSIC);
    if (f) { const nf = norm(f); list = list.filter((a) => a.q.includes(nf)); }
    const cmp = { name: (a, b) => a.name.localeCompare(b.name), artist: (a, b) => a.artist.localeCompare(b.artist) || a.name.localeCompare(b.name), added: (a, b) => b.added - a.added, year: (a, b) => (b.year || 0) - (a.year || 0) }[sort];
    list.sort(cmp);
    body = `<div class="toolbar"><input class="filter-in" data-libfilter value="${esc(f)}" placeholder="Filter ${list.length} albums">
      <div class="seg">${[['name', 'A–Z'], ['artist', 'Artist'], ['added', 'Recently added'], ['year', 'Year']].map(([k, n]) => `<button class="${k === sort ? 'on' : ''}" data-libsort="${k}">${n}</button>`).join('')}</div></div>
      <div class="grid" style="margin-top:14px">${progressive(list, (a) => albumCard(a))}</div>`;
  } else if (tab === 'artists') {
    const f = params.get('f') || '';
    let list = S.artists.filter((a) => a.tracks.length >= 1);
    if (f) { const nf = norm(f); list = list.filter((a) => a.q.includes(nf)); }
    body = `<div class="toolbar"><input class="filter-in" data-libfilter value="${esc(f)}" placeholder="Filter ${list.length} artists"></div>
      <div class="grid" style="margin-top:14px">${progressive(list, artistCard)}</div>`;
  } else if (tab === 'songs') {
    const sortKey = params.get('sort') || S.state.settings.sort_songs || 't', dir = +(params.get('dir') || 1);
    const f = params.get('f') || '';
    let list = S.tracks.filter((t) => t.c === MUSIC);
    if (f) { const nf = norm(f); list = list.filter((t) => t.q.includes(nf)); }
    const get = { t: (t) => t.t, al: (t) => t.album?.name || '', g: (t) => t.g || '', du: (t) => t.du, ad: (t) => -t.ad }[sortKey] || ((t) => t.t);
    list.sort((a, b) => { const x = get(a), y = get(b); return (typeof x === 'number' ? x - y : x.localeCompare(y)) * dir; });
    const ids = list.map((t) => t.i);
    body = `<div class="toolbar"><input class="filter-in" data-libfilter value="${esc(f)}" placeholder="Filter ${ids.length.toLocaleString()} songs">
      <div class="seg">${[['t', 'Title'], ['ad', 'Recently added'], ['du', 'Length']].map(([k, n]) => `<button class="${k === sortKey ? 'on' : ''}" data-libsort="${k}">${n}</button>`).join('')}</div>
      <div style="margin-left:auto;display:flex;gap:10px"><button class="pill-btn accent" data-playids="songs">${icon('play', 14)} Play</button><button class="pill-btn" data-playids="songs" data-shuf="1">${icon('shuffle', 16)} Shuffle</button></div></div>
      ${virtualList(ids, 'songs:all', { sort: { key: sortKey, dir } })}`;
    window.__songsIds = ids;
  } else if (tab === 'genres') {
    body = `<div class="tiles" style="margin-top:14px">${S.genres.map((g) => { const al = g.tracks.map((id) => S.byId.get(id)?.album).find((a) => a?.art); return `<div class="gtile" data-go="/genre/${encodeURIComponent(g.name)}" style="background:hsl(${hashHue(g.name)} 58% 38%)">${esc(g.name)}<div style="font:600 13px var(--font);opacity:.8;margin-top:6px">${g.tracks.length} songs</div>${al ? `<img src="art/${al.img}_s.jpg" alt="">` : ''}</div>`; }).join('')}</div>`;
  } else if (tab === 'cds') {
    body = cdsBody(params);
  } else if (tab === 'playlists') {
    body = `<div class="grid" style="margin-top:14px">
      <div class="card" data-newplaylist><div class="art"><div class="icon-tile" style="width:100%;height:100%;background:var(--elev)">${icon('plus', 56)}</div></div><div class="t">New playlist</div><div class="s">Make it yours</div></div>
      <div class="card" data-go="/liked"><div class="art">${likedArt()}${fab('liked')}</div><div class="t">Liked Songs</div><div class="s">${S.likes.size} songs</div></div>
      ${S.state.playlists.map(playlistCard).join('')}${mixes().map(mixCard).join('')}</div>`;
  }
  return `<div class="bg-wash"></div><div class="page-top pad"><h1 class="h1">Your Library</h1>${chips}${body}</div>`;
}

// ================================================================= ALBUM
export function album(id) {
  const al = S.albumById.get(id);
  if (!al) return notFound();
  const key = 'album:' + id;
  const tracks = al.tracks.map((x) => S.byId.get(x)).filter(Boolean);
  const discs = new Set(tracks.map((t) => t.d || 1));
  const multi = discs.size > 1;
  let list = '';
  if (multi) {
    const lk = registerList(al.tracks, key, {});
    const head = `<div class="tracks album">${(() => '')()}`;
    let cur = null, html = '';
    tracks.forEach((t, i) => {
      if ((t.d || 1) !== cur) { cur = t.d || 1; html += `<div class="disc-h">${icon('disc', 18)} Disc ${cur}</div>`; }
      html += trackRow(t, i, lk, { mode: 'album', num: t.n || i + 1, albumArtist: al.artist });
    });
    list = head + html + '</div>';
  } else {
    const lk = registerList(al.tracks, key, {});
    list = `<div class="tracks album">${tracks.map((t, i) => trackRow(t, i, lk, { mode: 'album', num: al.kind === 'album' ? (t.n || i + 1) : i + 1, albumArtist: al.artist })).join('')}</div>`;
  }
  const ar = S.artistByKey.get(al.ak);
  const more = ar ? ar.own.filter((x) => x.id !== al.id) : [];
  const typeLabel = al.c !== MUSIC ? S.collections[al.c] : al.kind === 'singles' ? 'Singles · On this Mac' : al.kind === 'album' ? (tracks.length <= 3 ? 'Single' : 'Album') : 'Collection';
  setTimeout(() => heroColor(al.id, view()), 0);
  return `<div class="hero"><div class="hero-art">${albumArt(al)}</div><div class="hero-meta">
      <div class="hero-type">${esc(typeLabel)}</div>
      <h1 class="hero-title${al.name.length > 28 ? ' long' : ''}">${esc(al.name)}</h1>
      <div class="hero-sub">${ar ? `<a href="#/artist/${encodeURIComponent(ar.key)}"><b>${esc(al.artist)}</b></a>` : `<b>${esc(al.artist)}</b>`}
        ${al.year ? `<span class="dotsep">${al.year}</span>` : ''}<span class="dotsep">${tracks.length} song${tracks.length === 1 ? '' : 's'}, ${fmtLong(al.duration)}</span>${al.genre ? `<span class="dotsep">${esc(al.genre)}</span>` : ''}</div></div></div>
    ${actions(key, al.tracks)}
    ${list}
    <div class="pad" style="color:var(--text-3);font-size:12.5px;margin-top:22px">${al.year ? `Released ${al.year} • ` : ''}${tracks.length} songs • Original MP3 files</div>
    ${more.length ? shelf(`More by ${al.artist}`, more.map((a) => albumCard(a, a.year ? String(a.year) : 'Album')).join(''), { more: ar ? '/artist/' + encodeURIComponent(ar.key) : null }) : ''}`;
}

// ================================================================= ARTIST
export function artist(key) {
  const ar = S.artistByKey.get(key);
  if (!ar) return notFound();
  const ck = 'artist:' + key;
  const order = artistOrder(ar);
  const popular = order.slice(0, 10);
  const lk = registerList(order, ck, {});
  const appears = ar.albums.filter((a) => a.ak !== key);
  const own = [...ar.own].sort((a, b) => (b.year || 0) - (a.year || 0));
  const albums = own.filter((a) => a.tracks.length > 3), singles = own.filter((a) => a.tracks.length <= 3);
  const arts = ar.albums.filter((a) => a.art).slice(0, 6);
  const info = ar.info || {}, photo = ar.photo;
  const fans = info.fans ? (info.fans >= 1e6 ? (info.fans / 1e6).toFixed(info.fans >= 1e7 ? 0 : 1) + 'M' : info.fans >= 1e3 ? Math.round(info.fans / 1e3) + 'K' : String(info.fans)) : '';
  const similar = similarArtists(key, 40).map(([k]) => S.artistByKey.get(k)).filter((a) => a && a.key !== key && a.tracks.length >= 2).slice(0, 16);
  const sub = `${ar.tracks.length} song${ar.tracks.length === 1 ? '' : 's'} in your library • ${own.length} album${own.length === 1 ? '' : 's'}${appears.length ? ` • on ${appears.length} compilation${appears.length === 1 ? '' : 's'}` : ''}`;
  setTimeout(() => artColor(photo || ar.art).then((c) => c && (view().style.setProperty('--hc', c), setHeader(c))), 0);
  const hero = photo
    ? `<div class="artist-banner"><div class="ab-img" style="background-image:url(art/${photo}.jpg)"></div><div class="ab-shade"></div>
        <div class="ab-meta pad"><div class="hero-type">${icon('check', 14)} Artist</div>
        <h1 class="ab-name${ar.name.length > 18 ? ' long' : ''}">${esc(ar.name)}</h1>
        <div class="hero-sub">${fans ? `<b>${fans}</b> fans on Deezer • ` : ''}${sub}</div></div></div>`
    : `<div class="hero artist-hero">
      ${ar.art ? `<div class="backdrop" style="background-image:url(art/${ar.art}.jpg)"></div>` : `<div class="backdrop" style="background:hsl(${hashHue(key)} 50% 30%)"></div>`}
      ${arts.length >= 3 ? `<div class="backdrop-grid">${[...arts, ...arts].slice(0, 6).map((a) => `<img src="art/${a.img}_s.jpg" alt="">`).join('')}</div>` : ''}
      <div class="hero-art round" style="width:200px;height:200px">${artistArt(ar)}</div>
      <div class="hero-meta"><div class="hero-type">${icon('check', 14)} Artist in your library</div>
      <h1 class="hero-title${ar.name.length > 22 ? ' long' : ''}">${esc(ar.name)}</h1>
      <div class="hero-sub">${sub}</div></div></div>`;
  const about = info.bio || photo ? `<section class="pad about-artist"><h2 class="h2" style="margin-bottom:14px">About</h2>
      <div class="about-card${photo ? ' has-img' : ''}" onclick="this.classList.toggle('open')">${photo ? `<div class="ac-img" style="background-image:url(art/${photo}.jpg)"></div>` : ''}
        <div class="ac-body">${fans ? `<div class="ac-fans"><b>${fans}</b> fans on Deezer</div>` : ''}${info.about ? `<div class="ac-about">${esc(info.about)}</div>` : ''}
        ${info.bio ? `<p>${esc(info.bio)}</p>` : ''}${info.wiki ? `<a class="ac-more" href="${esc(info.wiki)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">Read more on Wikipedia ${icon('chevronRight', 14)}</a>` : ''}</div></div></section>` : '';
  return `${hero}
    ${actions(ck, order)}
    <section class="pad"><h2 class="h2" style="margin-bottom:12px">Popular</h2></section>
    <div class="tracks no-album" data-popular>${popular.slice(0, 5).map((id, i) => trackRow(S.byId.get(id), i, lk, { mode: 'noalbum' })).join('')}</div>
    ${popular.length > 5 ? `<div class="pad" style="margin-top:8px"><button class="pill-btn" data-morepop="${esc(key)}">See more</button></div>` : ''}
    ${(() => { const ti = thisIsFor(key); const radio = `<div class="card" data-radio-artist="${esc(key)}"><div class="art"><div class="mix-cover" style="--c:hsl(${hashHue(key)} 45% 35%)">${photo || ar.art ? `<img class="bgimg" src="art/${photo || ar.art}.jpg" alt="">` : ''}<div class="kind">Radio</div><div class="lbl">${esc(ar.name)} Radio</div><div class="bar"></div></div></div><div class="t">${esc(ar.name)} Radio</div><div class="s">Similar songs from your library</div></div>`; return shelf('Artist playlists', (ti ? mixCard(ti) : '') + radio); })()}
    ${albums.length ? shelf('Albums', albums.map((a) => albumCard(a, `${a.year || ''}${a.year ? ' • ' : ''}Album`)).join('')) : ''}
    ${singles.length ? shelf('Singles & EPs', singles.map((a) => albumCard(a, `${a.year || ''}${a.year ? ' • ' : ''}Single`)).join('')) : ''}
    ${appears.length ? shelf('Appears on', appears.map((a) => albumCard(a, a.artist)).join('')) : ''}
    ${similar.length ? shelf('Fans also like', similar.map(artistCard).join(''), { sub: 'Artists that share your CDs and playlists' }) : ''}
    ${about}
    ${order.length > 10 ? `<section class="shelf"><div class="pad shelf-head"><h2 class="h2">All songs</h2></div>${trackList(order, ck, { mode: 'noalbum', head: true })}</section>` : ''}`;
}
export function morePopular(key) {
  const ar = S.artistByKey.get(key); if (!ar) return;
  const order = artistOrder(ar);
  const lk = registerList(order, 'artist:' + key, {});
  const el = $('[data-popular]'); if (el) el.innerHTML = order.slice(0, 10).map((id, i) => trackRow(S.byId.get(id), i, lk, { mode: 'noalbum' })).join('');
  $('[data-morepop]')?.remove();
}

// ================================================================= PLAYLIST / LIKED / MIX / GENRE / COLLECTION / DOWNLOADS
function listPage({ key, ids, title, type, art, sub, desc, color, editable, extraActions, empty, mode = 'full', virtual }) {
  if (color) setTimeout(() => { view().style.setProperty('--hc', color); setHeader(color); }, 0);
  const dur = ids.reduce((n, id) => n + (S.byId.get(id)?.du || 0), 0);
  return `<div class="hero"><div class="hero-art"${editable ? ` data-editpl="${editable}" style="cursor:pointer"` : ''}>${art}</div><div class="hero-meta">
      <div class="hero-type">${esc(type)}</div>
      <h1 class="hero-title${title.length > 24 ? ' long' : ''}"${editable ? ` data-editpl="${editable}" style="cursor:pointer"` : ''}>${esc(title)}</h1>
      ${desc ? `<div class="hero-desc">${esc(desc)}</div>` : ''}
      <div class="hero-sub">${sub ? `<b>${esc(sub)}</b>` : ''}<span class="${sub ? 'dotsep' : ''}">${ids.length.toLocaleString()} song${ids.length === 1 ? '' : 's'}${dur ? `, ${fmtLong(dur)}` : ''}</span></div></div></div>
    ${actions(key, ids, { extra: (extraActions || '') + (ids.length > 8 && !virtual ? findBox(/album/i.test(type) ? 'album' : 'playlist') : '') })}
    ${ids.length ? (virtual ? virtualList(ids, key) : trackList(ids, key, { mode, sortable: !!editable })) : (empty || '')}`;
}
export function playlistView(id) {
  const pl = playlist(id);
  if (!pl) return notFound();
  const suggestions = pl.tracks.length < 30 ? suggest(pl) : [];
  const sKey = registerList(suggestions, 'suggest');
  setTimeout(() => {
    const first = pl.tracks.map((x) => S.byId.get(x)?.album).find((a) => a?.art);
    if (first) heroColor(first.id, view()); else { view().style.setProperty('--hc', `hsl(${hashHue(pl.id)} 40% 30%)`); setHeader(`hsl(${hashHue(pl.id)} 40% 24%)`); }
  }, 0);
  return listPage({
    key: 'playlist:' + id, ids: pl.tracks, title: pl.name, type: 'Playlist', art: collageArt(pl.tracks, pl.id), desc: pl.desc,
    sub: 'You', editable: id,
    empty: `<div class="pad empty" style="padding:30px 20px 10px;text-align:left">${icon('music', 40)}<div class="big" style="margin-top:10px">Let’s find something for your playlist</div><div>Right-click any song → <b>Add to playlist</b>, or drag songs onto it in the sidebar.</div></div>`,
  }) + (suggestions.length ? `<section class="shelf"><div class="pad shelf-head"><div><div class="sub">Based on what’s in this playlist</div><h2 class="h2">Recommended</h2></div><button class="pill-btn" data-refreshsuggest>${icon('refresh', 16)} Refresh</button></div>
    <div class="tracks no-album">${suggestions.map((sid, i) => trackRow(S.byId.get(sid), i, sKey, { mode: 'noalbum' }).replace('<div class="end">', `<div class="end"><button class="pill-btn" data-addto="${id}" data-tid="${sid}">Add</button>`)).join('')}</div></section>` : '');
}
function suggest(pl) {
  const genres = new Map(), arts = new Set(pl.tracks.map((id) => S.byId.get(id)?.ak));
  for (const id of pl.tracks) { const g = S.byId.get(id)?.g; if (g) genres.set(g, (genres.get(g) || 0) + 1); }
  const have = new Set(pl.tracks);
  let pool = S.tracks.filter((t) => t.c === MUSIC && !have.has(t.i) && (genres.has(t.g) || arts.has(t.ak)));
  if (!pool.length) pool = S.tracks.filter((t) => t.c === MUSIC && !have.has(t.i));
  return shuffleArr(pool).slice(0, 10).map((t) => t.i);
}
export function liked() {
  const ids = [...S.likes].reverse();
  return listPage({
    key: 'liked', ids, title: 'Liked Songs', type: 'Playlist', art: likedArt(), sub: 'You', color: '#5b2d6e',
    empty: `<div class="pad empty">${icon('heart', 54)}<div class="big">Songs you like will appear here</div><div>Save songs by tapping the heart icon.</div></div>`,
  });
}
export function radioView(id) {
  const r = radioFor(id);
  if (!r) return notFound();
  const seed = S.byId.get(r.seed);
  const desc = r.seeds.length === 1 && seed ? `Songs that sound like “${seed.t}” by ${seed.a}, and artists like ${seed.a} — all from your library.` : 'Songs that sound like these, and artists like them — all from your library.';
  const extraActions = `<button class="pill-btn" data-radio-new="${esc(id)}" title="Pick a fresh set of songs">${icon('refresh', 16)} New picks</button>`;
  return listPage({ key: 'radio:' + id, ids: r.ids, title: r.name, type: 'Radio', art: radioArt(r), desc, sub: 'Amber', color: '#3a2c5e', extraActions });
}
export function mixView(id) {
  const m = mix(id);
  if (!m) return notFound();
  const saved = S.state.playlists.find((p) => p.fromMix === id + '@' + ((S.state.mixGen || {})[id] || 0));
  const extraActions = saved
    ? `<a class="pill-btn save-mix done" href="#/playlist/${saved.id}">${icon('check', 16)} Saved as “${esc(saved.name)}”</a>`
    : `<button class="pill-btn save-mix" data-savemix="${esc(id)}" title="Keep these songs, in this exact order, as a playlist">${icon('plus', 16)} Save as playlist</button>`;
  return listPage({ key: 'mix:' + id, ids: m.tracks, title: m.name, type: m.kind, art: mixArt(m), desc: m.desc, sub: 'Amber', color: m.color, extraActions });
}
export function genreView(name) {
  const g = S.genres.find((x) => x.name === name);
  if (!g) return notFound();
  const albums = [...new Set(g.tracks.map((id) => S.byId.get(id)?.al))].map((id) => S.albumById.get(id)).filter(Boolean).sort((a, b) => (b.art - a.art) || a.name.localeCompare(b.name));
  const color = `hsl(${hashHue(name)} 55% 34%)`;
  setTimeout(() => { view().style.setProperty('--hc', color); setHeader(color); }, 0);
  return `<div class="hero"><div class="hero-art"><div class="ph" style="background:linear-gradient(135deg,hsl(${hashHue(name)} 60% 50%),hsl(${(hashHue(name) + 50) % 360} 60% 22%))"><span>${esc(name)}</span></div></div>
    <div class="hero-meta"><div class="hero-type">Genre</div><h1 class="hero-title">${esc(name)}</h1><div class="hero-sub">${g.tracks.length.toLocaleString()} songs • ${albums.length} albums</div></div></div>
    ${actions('genre:' + name, g.tracks, { download: false })}
    ${shelf('Albums', albums.slice(0, 40).map((a) => albumCard(a)).join(''))}
    <section class="shelf"><div class="pad shelf-head"><h2 class="h2">Songs</h2></div>${virtualList(g.tracks, 'genre:' + name)}</section>`;
}
export function collectionView(key) {
  const name = S.collections[key];
  if (!name) return notFound();
  const albums = S.albums.filter((a) => a.c === key).sort((a, b) => a.name.localeCompare(b.name));
  const ids = albums.flatMap((a) => a.tracks);
  const meta = COLL_META[key];
  const color = { music: '#7a4512', creations: '#5a2a7a', shows: '#1a3a7a', sounds: '#0f5a46', comedy: '#7a5a10', spiritual: '#14473c', kids: '#6a3a6a' }[key];
  setTimeout(() => { view().style.setProperty('--hc', color); setHeader(color); }, 0);
  const desc = { creations: 'Your own songs, covers, mixes and projects.', shows: 'Morning shows, radio shows, podcasts and announcements.', sounds: 'Sound effects, soundscapes, stems and practice audio.', comedy: 'Sketches and stand-up.', spiritual: 'Recitations.', kids: 'Songs and lullabies for little ones.', music: 'Every album from your CDs.' }[key];
  return `<div class="hero"><div class="hero-art">${collArt(key)}</div><div class="hero-meta"><div class="hero-type">Collection</div><h1 class="hero-title">${esc(name)}</h1><div class="hero-desc">${esc(desc || '')}</div><div class="hero-sub">${albums.length} folders • ${ids.length} items</div></div></div>
    ${actions('collection:' + key, ids)}
    ${key === 'music' ? '' : `<section class="pad"><h2 class="h2" style="margin:6px 0 16px">Folders</h2><div class="grid">${progressive(albums, (a) => albumCard(a, `${a.tracks.length} item${a.tracks.length === 1 ? '' : 's'}`))}</div></section>`}
    <section class="shelf"><div class="pad shelf-head"><h2 class="h2">Everything</h2></div>${ids.length > 400 ? virtualList(ids, 'collection:' + key) : trackList(ids, 'collection:' + key)}</section>`;
}
// Everything found in this Mac's own folders, sorted into the same collections as the SSD
export function macView() {
  const albums = S.albums.filter((a) => a.mac);
  const ids = albums.flatMap((a) => a.tracks);
  setTimeout(() => { view().style.setProperty('--hc', '#3a4a5a'); setHeader('#3a4a5a'); }, 0);
  const order = ['music', 'creations', 'shows', 'sounds', 'comedy', 'spiritual', 'kids'];
  const groups = order.map((k) => [k, albums.filter((a) => a.c === k).sort((x, y) => (y.kind === 'singles') - (x.kind === 'singles') || x.artist.localeCompare(y.artist) || x.name.localeCompare(y.name))]).filter(([, l]) => l.length);
  const icloud = ids.filter((i) => S.byId.get(i)?.ic).length;
  return `<div class="hero"><div class="hero-art"><div class="icon-tile" style="width:100%;height:100%;background:linear-gradient(135deg,#8e9eab,#3a4a5a)">${icon('laptop', 72)}</div></div><div class="hero-meta"><div class="hero-type">Library</div><h1 class="hero-title">On This Mac</h1>
    <div class="hero-desc">MP3s found in your Mac's own folders (Downloads, Desktop, Documents, Music…). They play straight from the file — no SSD or internet needed${icloud ? `, except ${icloud} still in iCloud Drive` : ''}. Code projects and app files are left out.</div>
    <div class="hero-sub">${ids.length.toLocaleString()} files • ${albums.length} groups • songs you also have on CD are merged into the CD version</div></div></div>
    ${actions('mac:all', ids, { download: false })}
    ${groups.map(([k, l]) => shelf(S.collections[k], l.map((a) => albumCard(a, a.kind === 'singles' ? `${a.artist} • ${a.tracks.length} song${a.tracks.length === 1 ? '' : 's'}` : `${a.tracks.length} item${a.tracks.length === 1 ? '' : 's'}`)).join(''), { sub: { music: 'Singles grouped by artist', creations: 'Your recordings, covers and demos', shows: 'Voice clips, shows and podcasts', sounds: 'Sound effects, loops and backing tracks' }[k] || '' })).join('')}
    <section class="shelf"><div class="pad shelf-head"><h2 class="h2">Everything</h2></div>${trackList(ids, 'mac:all')}</section>`;
}
export function downloads() {
  const ids = [...S.pins];
  const st = S.status.cache || {};
  const gb = (b) => (b / 1e9).toFixed(b > 1e10 ? 0 : 1);
  return listPage({
    key: 'downloads', ids, title: 'Downloaded', type: 'On this Mac', art: `<div class="icon-tile" style="width:100%;height:100%;background:linear-gradient(135deg,#2bd2a3,#1a6f8a)">${icon('downloaded', 64)}</div>`,
    sub: `${gb(st.pinnedBytes || 0)} GB`, color: '#0f4a46', desc: 'These play anywhere — no SSD, no internet. Download any album or playlist with the ⬇ button.',
    empty: `<div class="pad empty">${icon('download', 54)}<div class="big">Nothing downloaded yet</div><div>Tap ⬇ on any album or playlist to keep it on this Mac.</div></div>`,
  });
}

// ================================================================= SETTINGS
export function settings() {
  setWash('#22201c'); setHeader('#1a1917');
  const st = S.status;
  const c = st.cloud || {};
  const cache = st.cache || {};
  const gb = (b) => (b / 1e9).toFixed(1);
  const cfg = S.state.settings || {};
  const v = c.verify;
  const scanning = st.scan && !['idle', 'done', 'error'].includes(st.scan.phase);
  return `<div class="bg-wash"></div><div class="page-top pad" style="max-width:860px">
    <h1 class="h1">Settings</h1>

    <div class="settings-card"><h3>${icon('drive', 22)} Where your music plays from</h3>
      <p>Amber always plays your <b>original MP3 files</b> — never re-compressed. It picks the best source automatically:</p>
      <div class="rowx"><div><b>1. Downloads on this Mac</b><p>Works with no SSD and no internet.</p></div><span class="src-badge mac">${gb(cache.pinnedBytes || 0)} GB</span></div>
      <div class="rowx"><div><b>2. Your SSD</b><p>Instant, when your drive is plugged in.</p></div><span class="src-badge">${st.ssd ? 'Connected' : 'Not connected'}</span></div>
      <div class="rowx"><div><b>3. OneDrive (remote)</b><p>${c.connected ? `Connected${c.account ? ` — ${esc(c.account)}` : ''}. Used whenever the SSD isn’t plugged in.` : 'Stream from OneDrive whenever the SSD isn’t plugged in. Sign in once with your Microsoft account.'}</p></div>
        ${c.connected ? `<button class="pill-btn" data-cloud="logout">Disconnect</button>` : `<button class="pill-btn accent" data-cloud="login">${c.login?.state === 'waiting' ? 'Waiting for sign-in…' : 'Connect OneDrive'}</button>`}</div>
      ${c.login?.state === 'waiting' ? `<p style="margin-top:6px">A Microsoft sign-in page should have opened in your browser. ${c.login.url ? `If not, <a style="color:var(--accent);text-decoration:underline" href="${esc(c.login.url)}" target="_blank">open it here</a>.` : ''}</p>` : ''}
      ${c.login?.state === 'error' ? `<p style="color:#ff9f8a;margin-top:6px">Sign-in didn’t finish: ${esc(c.login.error)}</p>` : ''}
      ${c.connected ? `<div class="rowx"><div><b>OneDrive check</b><p>${v?.state === 'running' ? 'Checking which songs are in OneDrive…' : v?.state === 'done' ? `${v.matched.toLocaleString()} of ${v.total.toLocaleString()} songs are in OneDrive${v.missing ? ` — <b style="color:#ffb23f">${v.missing} only on the SSD</b>` : ' ✓'}` : v?.state === 'error' ? 'Check failed: ' + esc(v.error) : 'Not checked yet'}</p></div><button class="pill-btn" data-cloud="verify">${icon('refresh', 16)} Check</button></div>` : ''}
    </div>

    <div class="settings-card"><h3>${icon('laptop', 22)} Offline storage</h3>
      <p>Songs you stream from OneDrive are kept in a small cache, so replays are instant and they still play with no internet.${cfg.autoCacheLikes !== false ? ' Liked songs are kept longest.' : ''}</p>
      <div class="rowx"><div><b>Cache size</b><p>${gb(cache.bytes || 0)} GB used of ${cfg.cacheGB || 3} GB</p><div class="meter" style="width:260px"><i style="width:${Math.min(100, (cache.bytes || 0) / ((cfg.cacheGB || 3) * 1e9) * 100)}%"></i></div></div>
        <div style="display:flex;align-items:center;gap:12px"><input type="range" class="slider" min="1" max="20" step="1" value="${cfg.cacheGB || 3}" data-setting="cacheGB"><b data-out="cacheGB">${cfg.cacheGB || 3} GB</b></div></div>
      <div class="rowx"><div><b>Keep liked songs offline longer</b></div><button class="switch${cfg.autoCacheLikes !== false ? ' on' : ''}" data-toggle="autoCacheLikes"></button></div>
      <div class="rowx"><div><b>Downloads</b><p>${S.pins.size} songs • ${gb(cache.pinnedBytes || 0)} GB${st.downloads?.queued ? ` • ${st.downloads.queued} waiting` : ''}</p></div><a class="pill-btn" href="#/downloads">View</a></div>
      <div class="rowx"><div><b>Clear cache</b><p>Downloads are kept.</p></div><button class="pill-btn" data-clearcache>Clear</button></div>
    </div>

    <div class="settings-card"><h3>${icon('wave', 22)} Playback</h3>
      <div class="rowx"><div><b>Smart Shuffle</b><p>Plays songs you haven't heard in the last two weeks first, spreads each artist and album evenly through the list, and keeps the same artist from coming back for a few songs. Turn off for plain random.</p></div><button class="switch${cfg.freshShuffle !== false ? ' on' : ''}" data-toggle="freshShuffle"></button></div>
      <div class="rowx"><div><b>Hidden from shuffle & mixes</b><p>${S.hidden.size ? `${S.hidden.size} song${S.hidden.size === 1 ? '' : 's'} won't come up in shuffle, Surprise Me or mixes (they still play when you pick them).` : 'Right-click any song → “Hide from shuffle & mixes” to stop it coming up.'}</p></div>${S.hidden.size ? '<button class="pill-btn" data-unhideall>Show all again</button>' : ''}</div>
      <div class="rowx"><div><b>Autoplay</b><p>When an album or playlist ends, keep playing similar songs from your library instead of stopping.</p></div><button class="switch${cfg.autoplay !== false ? ' on' : ''}" data-toggle="autoplay"></button></div>
      <div class="rowx"><div><b>Crossfade</b><p>Blend songs into each other.</p></div><div style="display:flex;align-items:center;gap:12px"><input type="range" class="slider" min="0" max="12" step="1" value="${cfg.crossfade || 0}" data-setting="crossfade"><b data-out="crossfade">${cfg.crossfade ? cfg.crossfade + ' s' : 'Off'}</b></div></div>
    </div>

    <div class="settings-card"><h3>${icon('grid', 22)} Genres</h3>
      <div class="rowx"><div><b>Use genres checked online</b><p>Each album was looked up on Apple Music, with Deezer as a second opinion. Only verified matches are used. Your MP3 files are never changed — switch this off to go back to your original tags.</p><p id="genre-status" class="muted">Loading…</p></div><button class="switch${cfg.onlineGenres !== false ? ' on' : ''}" data-toggle="onlineGenres" data-reloadlib></button></div>
      <div class="rowx"><div><b>Review changes</b><p>See every album whose genre changed, and keep the original for any you disagree with.</p></div><a class="pill-btn" href="#/genres">Review</a></div>
    </div>

    <div class="settings-card"><h3>${icon('library', 22)} Library</h3>
      <div><span class="stat"><b>${S.tracks.length.toLocaleString()}</b><span>songs</span></span><span class="stat"><b>${S.albums.length.toLocaleString()}</b><span>albums & folders</span></span><span class="stat"><b>${S.artists.length.toLocaleString()}</b><span>artists</span></span><span class="stat"><b>${st.library?.dupes || 0}</b><span>duplicates hidden</span></span></div>
      <div class="rowx" style="margin-top:12px"><div><b>Rescan your music</b><p>${scanning ? `Scanning… ${st.scan.phase} ${st.scan.done}/${st.scan.total}` : `${st.scan?.phase === 'error' && st.scan.error ? `Last scan didn’t finish: ${esc(st.scan.error)}. ` : ''}Last scanned ${st.library?.scannedAt ? new Date(st.library.scannedAt).toLocaleString() : 'never'}. Amber rescans the SSD whenever it’s plugged in, and this Mac’s folders every time it opens.${st.ssd ? '' : ' Without the SSD, a rescan only re-reads this Mac.'}`}</p></div><button class="pill-btn" data-rescan>${icon('refresh', 16)} Rescan</button></div>
    </div>

    <div class="settings-card"><h3>${icon('sparkle', 22)} Keyboard shortcuts</h3>
      <p style="columns:2;line-height:2">
        <span class="code">Space</span> Play / pause<br><span class="code">⌘ →</span> Next song<br><span class="code">⌘ ←</span> Previous song<br><span class="code">→ / ←</span> Seek 10 s<br>
        <span class="code">⌘ ↑ / ↓</span> Volume<br><span class="code">⌘ K</span> or <span class="code">/</span> Search<br><span class="code">L</span> Like current song<br><span class="code">Q</span> Show queue<br><span class="code">F</span> Full-screen player<br><span class="code">S</span> Shuffle  <span class="code">R</span> Repeat<br><span class="code">G</span> Surprise Me<br><span class="code">[ / ]</span> Slower / faster<br><span class="code">A</span> Set loop A, then B</p>
    </div>
    <p style="color:var(--text-3);font-size:12.5px;margin-top:20px">Amber — your music, preserved. Your files never leave your SSD and OneDrive; there is no account, no subscription and nothing that can be taken away.</p>
  </div>`;
}

// ---------------------------------------------------------------- Stats ("Wrapped", any day)
export function stats(range = '30') {
  setWash('#2b1d3d'); setHeader('#1e1530');
  const hist = S.state.history || [];
  const days = range === 'all' ? Infinity : +range;
  const since = range === 'year' ? new Date(new Date().getFullYear(), 0, 1).getTime() : Date.now() - days * 864e5;
  const rows = hist.filter((h) => h[1] >= since && S.byId.has(h[0]));
  const tabs = [['7', 'Last 7 days'], ['30', 'Last 4 weeks'], ['year', 'This year'], ['all', 'All time']];
  const head = `<div class="bg-wash"></div><div class="page-top"><div class="pad">
    <div class="stats-hero"><div class="eyebrow">Your stats</div><h1 class="h1 big">Your listening, <span class="grad">any day you want</span></h1>
    <p class="muted">Spotify gives you Wrapped once a year. Amber keeps count every day — all on your Mac, never uploaded.</p>
    <div class="chips" style="margin-top:14px">${tabs.map(([k, n]) => `<a class="chip${k === range ? ' on' : ''}" href="#/stats/${k}">${n}</a>`).join('')}</div></div></div>`;
  if (!rows.length) return head + `<div class="pad"><div class="empty-card">${icon('chart', 40)}<h3>Nothing here yet</h3><p>Play some music and your top songs, artists, albums and listening habits will show up here.</p><button class="pill-btn primary" data-surprise>${icon('dice', 16)} Surprise me</button></div></div></div>`;
  const secs = rows.reduce((n, h) => n + h[2], 0);
  const by = (keyFn) => { const m = new Map(); for (const h of rows) { const k = keyFn(S.byId.get(h[0])); if (!k) continue; const e = m.get(k) || { k, secs: 0, n: 0 }; e.secs += h[2]; e.n++; m.set(k, e); } return [...m.values()].sort((a, b) => b.secs - a.secs); };
  const songs = by((t) => t.i), artists = by((t) => t.ak), albums = by((t) => t.al), genres = by((t) => t.g);
  const hours = Array(24).fill(0); for (const h of rows) hours[new Date(h[1]).getHours()] += h[2];
  const maxH = Math.max(...hours, 1);
  const dayset = new Set(rows.map((h) => new Date(h[1]).toDateString()));
  let streak = 0; for (let d = new Date(); dayset.has(d.toDateString()); d.setDate(d.getDate() - 1)) streak++;
  const topHour = hours.indexOf(Math.max(...hours));
  const hourName = (h) => (h === 0 ? '12 am' : h < 12 ? h + ' am' : h === 12 ? '12 pm' : h - 12 + ' pm');
  const persona = topHour >= 22 || topHour < 4 ? 'Night owl 🦉' : topHour < 10 ? 'Early riser 🌅' : topHour < 17 ? 'Daytime listener ☀️' : 'Evening unwinder 🌆';
  const ar = artists.slice(0, 6).map((e, i) => { const a = S.artistByKey.get(e.k); const t = S.tracks.find((x) => x.ak === e.k); const name = a?.name || t?.pa || e.k;
    return `<div class="stat-artist" ${a ? `data-go="/artist/${encodeURIComponent(e.k)}"` : ''}><div class="cov round">${a ? artistArt(a) : ''}</div><div class="rank">${i + 1}</div><b>${esc(name)}</b><small>${Math.round(e.secs / 60).toLocaleString()} min</small></div>`; }).join('');
  const topIds = songs.slice(0, 50).map((e) => e.k);
  const songRows = songs.slice(0, 10).map((e, i) => { const t = S.byId.get(e.k); return `<div class="stat-song" data-playids="${topIds.join(',')}" data-start="${i}"><span class="rank">${i + 1}</span><div class="cov">${trackArt(t, true)}</div><div class="meta"><b>${esc(t.t)}</b><small>${esc(t.a)}</small></div><span class="muted">${e.n} play${e.n === 1 ? '' : 's'}</span></div>`; }).join('');
  const alb = albums.slice(0, 8).map((e) => S.albumById.get(e.k)).filter(Boolean).map((a) => albumCard(a)).join('');
  return head + `<div class="pad">
    <div class="stat-tiles">
      <div class="stat-tile"><b>${Math.round(secs / 60).toLocaleString()}</b><span>minutes listened</span></div>
      <div class="stat-tile"><b>${songs.length.toLocaleString()}</b><span>different songs</span></div>
      <div class="stat-tile"><b>${artists.length.toLocaleString()}</b><span>artists</span></div>
      <div class="stat-tile"><b>${streak}</b><span>day streak</span></div>
    </div>
    <h2 class="h2">Top artists</h2><div class="stat-artists">${ar}</div>
    <div class="stat-cols">
      <div><div class="h2-row"><h2 class="h2">Top songs</h2><button class="pill-btn" data-savetop="${topIds.join(',')}" data-savetopname="${esc(tabs.find((t) => t[0] === range)[1])}">${icon('plus', 15)} Save top ${Math.min(50, topIds.length)} as playlist</button></div>${songRows}</div>
      <div><h2 class="h2">When you listen</h2><div class="hours">${hours.map((v, h) => `<div class="hbar${h === topHour ? ' top' : ''}" title="${hourName(h)} — ${Math.round(v / 60)} min"><i style="height:${Math.max(3, (v / maxH) * 100)}%"></i></div>`).join('')}</div>
        <div class="hours-axis"><span>12 am</span><span>6 am</span><span>12 pm</span><span>6 pm</span><span>11 pm</span></div>
        <div class="persona"><span>You're a</span><b>${persona}</b><small>Most of your listening happens around ${hourName(topHour)}</small></div>
        <h2 class="h2" style="margin-top:26px">Top genres</h2>${genres.slice(0, 5).map((e) => `<div class="gbar"><span>${esc(e.k)}</span><div><i style="width:${(e.secs / genres[0].secs) * 100}%"></i></div></div>`).join('')}</div>
    </div>
  </div>
  ${alb ? shelf('Top albums', alb) : ''}</div>`;
}

export function madeView(tab = '') {
  setWash('#2a1f3a'); setHeader('#1c1626');
  const made = madeLists(), mx = mixes();
  const groups = {
    thisis: ['This Is', 'The essential tracks of every artist with enough songs in your library', made.filter((m) => m.style === 'thisis').sort((a, b) => b.weight - a.weight)],
    moods: ['Moods & Moments', 'A playlist for every mood — chill, party, love songs, long songs and more', made.filter((m) => m.kind === 'Mood')],
    ess: ['Essentials', 'The biggest songs of each genre — and of your whole collection', made.filter((m) => m.style === 'ess' && m.kind !== 'Decade' && m.kind !== 'Mood')],
    decades: ['Decades', 'Ranked hits and daily-shuffled mixes, decade by decade', [...made.filter((m) => m.kind === 'Decade'), ...mx.filter((m) => m.kind === 'Decade')]],
    mixes: ['Made for you', 'Mixes from your collection', mx.filter((m) => m.kind !== 'Decade')],
  };
  const keys = tab && groups[tab] ? [tab] : Object.keys(groups);
  const chips = `<div class="filters">${[['', 'All'], ...Object.entries(groups).map(([k, g]) => [k, g[0]])].map(([k, n]) => `<a class="chip${k === (tab || '') ? ' on' : ''}" href="#/made${k ? '/' + k : ''}">${n}</a>`).join('')}</div>`;
  return `<div class="bg-wash"></div><div class="page-top pad"><h1 class="h1">Playlists by Amber</h1>
    <div class="sub" style="margin:6px 0 14px;color:var(--text-2)">Made only from music you own. They refresh on their own as you listen — save any of them to keep it exactly as it is.</div>${chips}
    ${keys.map((k) => { const [n, sub, list] = groups[k]; return list.length ? `<h2 class="h2" style="margin:28px 0 4px">${n}</h2><div style="color:var(--text-3);font-size:13px;margin-bottom:12px">${esc(sub)} · ${list.length}</div><div class="grid">${(tab ? list : list.slice(0, 12)).map(mixCard).join('')}</div>${!tab && list.length > 12 ? `<a class="more" href="#/made/${k}" style="display:inline-block;margin-top:10px">Show all ${list.length}</a>` : ''}` : ''; }).join('')}
  </div>`;
}
export function notFound() {
  return `<div class="page-top pad"><div class="empty">${icon('music', 54)}<div class="big">This page isn’t here</div><div>It may have been removed or renamed.</div><div style="margin-top:20px"><a class="pill-btn" href="#/home">Go home</a></div></div></div>`;
}
export function emptyLibrary() {
  const ssd = S.status.ssd;
  return `<div class="page-top pad"><div class="empty">${icon('disc', 60)}<div class="big">${ssd ? 'Building your library…' : 'Plug in your SSD to build your library'}</div><div>${ssd ? 'Reading tags and artwork from your SSD. This takes about a minute the first time.' : 'Amber needs to scan your music once. After that, your library is always available on this Mac.'}</div></div></div>`;
}

// ---------------------------------------------------------------- Genre review
let genreData = null, genreTab = 'corrected';
export function genresView(tab = 'corrected') {
  genreTab = tab;
  setWash('#16283a'); setHeader('#11202e');
  setTimeout(fillGenres, 0);
  return `<div class="bg-wash"></div><div class="page-top"><div class="pad">
    <div class="stats-hero"><div class="eyebrow">Genres</div><h1 class="h1 big">Genre check</h1>
    <p class="muted" style="font-size:14px;color:var(--text-2)">Every album was cross-referenced with Apple Music and Deezer. Changes only apply to Amber — your files keep their original tags.</p>
    <div id="genre-head" style="margin-top:14px"></div></div></div>
    <div class="pad" id="genre-list"><div class="muted">Loading…</div></div></div>`;
}
// live progress bar + time left
const fmtLeft = (sec) => { const m = Math.round(sec / 60); if (m < 1) return 'less than a minute'; if (m < 60) return `${m} min`; const h = Math.floor(m / 60), r = m % 60; return `${h} hr${r ? ` ${r} min` : ''}`; };
function genreProgress(d) {
  if (!d.running) return '';
  const pct = d.total ? (d.done / d.total) * 100 : 0;
  const e = d.eta;
  let line;
  if (!e) line = 'Measuring speed…';
  else if (e.stalled) line = 'Paused — your Mac was asleep or offline. It carries on by itself.';
  else { const end = new Date(Date.now() + e.seconds * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); line = `About ${fmtLeft(e.seconds)} left · done around ${end}`; }
  return `<div class="gprog${e?.stalled ? ' stalled' : ''}"><div class="gprog-top"><b>${d.done.toLocaleString()} of ${d.total.toLocaleString()} albums checked</b><span>${pct.toFixed(0)}%</span></div>
    <div class="gprog-bar"><i style="width:${pct.toFixed(2)}%"></i></div><small>${line}</small></div>`;
}
let genreTimer = null;
function watchGenres() {
  if (genreTimer) return;
  genreTimer = setInterval(async () => {
    const box = $('#genre-progress');
    if (!box) { clearInterval(genreTimer); genreTimer = null; return; }
    const d = await (await fetch('/api/genres')).json().catch(() => null); if (!d) return;
    if (!d.running) { clearInterval(genreTimer); genreTimer = null; return fillGenres(); } // finished → show final results
    box.innerHTML = genreProgress(d);
  }, 8000);
}
export async function fillGenres() {
  const head = $('#genre-head'), list = $('#genre-list'), st = $('#genre-status');
  genreData = await (await fetch('/api/genres')).json();
  if (genreData?.counts?.corrected == null) { if ($('#genre-status')) $('#genre-status').textContent = 'The genre check runs on your Mac.'; return; }
  const c = genreData.counts;
  const prog = genreData.running ? `Checking online… ${genreData.done.toLocaleString()} of ${genreData.total.toLocaleString()} albums` : genreData.finishedAt ? `Checked ${c.checked.toLocaleString()} albums on ${new Date(genreData.finishedAt).toLocaleDateString()}` : 'Not checked yet';
  const counts = `${c.corrected.toLocaleString()} corrected · ${(c.suggested || 0).toLocaleString()} suggestions · ${c.confirmed.toLocaleString()} confirmed · ${c.notFound.toLocaleString()} not found online`;
  if (st) st.innerHTML = genreData.running ? `<div id="genre-progress">${genreProgress(genreData)}</div><span>${counts}</span>` : `${esc(prog)} · ${counts}`;
  if (genreData.running) watchGenres();
  if (!head || !list) return;
  const rows = genreData.rows;
  const tabs = [
    ['corrected', 'Corrected', (r) => !r.override && r.final !== r.orig && !r.renameOnly && r.auto],
    ['suggested', 'Suggestions', (r) => !r.override && r.final !== r.orig && !r.auto && r.confidence === 'medium'],
    ['mine', 'Your choices', (r) => !!r.override],
    ['confirmed', 'Confirmed', (r) => !r.override && (r.final === r.orig || r.renameOnly) && r.confidence === 'high'],
    ['kept', 'Kept your tag', (r) => ['low', 'kept'].includes(r.confidence)],
    ['none', 'Not found online', (r) => r.confidence === 'none'],
  ];
  head.innerHTML = `${genreData.running ? `<div id="genre-progress">${genreProgress(genreData)}</div><p class="muted" style="margin:8px 0 10px">The rest are applied automatically when it finishes — you can keep using Amber meanwhile.</p>` : `<p class="muted" style="margin-bottom:10px">${prog}</p>`}
    <div class="chips" style="padding:0">${tabs.map(([k, n, f]) => `<a class="chip${k === genreTab ? ' on' : ''}" href="#/genres/${k}">${n} · ${rows.filter(f).length.toLocaleString()}</a>`).join('')}</div>`;
  const f = tabs.find((t) => t[0] === genreTab)?.[2] || tabs[0][2];
  const sel = rows.filter(f).sort((a, b) => (a.artist || '').localeCompare(b.artist || ''));
  if (!sel.length) { list.innerHTML = `<div class="empty-card">${icon('grid', 36)}<h3>Nothing here</h3></div>`; return; }
  list.innerHTML = `<div class="genre-rows">${sel.slice(0, 1500).map((r) => {
    const al = S.albumById.get(r.id);
    const shownNow = r.override && r.override !== 'original' ? r.override : r.override === 'original' ? r.orig : r.final;
    const btn = r.override
      ? `<button class="pill-btn" data-genreset="" data-album="${r.id}" title="Go back to the automatic result">Undo my choice</button>`
      : r.final !== r.orig && r.auto
        ? `<button class="pill-btn" data-genreset="original" data-album="${r.id}">Keep “${esc(r.orig || 'none')}”</button>`
        : r.final !== r.orig ? `<button class="pill-btn" data-genreset="${esc(r.final)}" data-album="${r.id}">Use “${esc(r.final)}”</button>` : '';
    return `<div class="genre-row"><div class="cov" ${al ? `data-go="/album/${r.id}"` : ''}>${al ? albumArt(al, true) : ''}</div>
      <div class="meta"><b>${esc(r.name)}</b><small>${esc(r.artist)}</small></div>
      <div class="gchange"><span class="old">${esc(r.orig || 'none')}</span>${r.final !== r.orig || r.override ? `<span class="arrow">→</span><span class="new">${esc(shownNow || '—')}</span>` : '<span class="ok">✓</span>'}<small>${esc(r.override ? 'your choice' : r.reason)}${r.apple ? ` · ${esc(r.apple)}` : ''}</small></div>
      <div class="gbtns">${btn}<button class="pill-btn" data-genrechange="${r.id}" title="Pick a genre yourself">Change…</button></div></div>`;
  }).join('')}</div>${sel.length > 1500 ? `<p class="muted">Showing 1,500 of ${sel.length.toLocaleString()}.</p>` : ''}`;
}


// ================================================================= CDs & compilations
function seriesCard(se) {
  const withArt = se.items.find((x) => x.al.art) || se.items[0];
  return `<div class="card" data-go="/library/cds?s=${encodeURIComponent(se.key)}"><div class="art">${albumArt(withArt.al)}<span class="cd-count">${se.items.length}</span></div><div class="t">${esc(se.name)}</div><div class="s">${se.items.length} CDs</div></div>`;
}
function cdsBody(params) {
  const d = cds();
  const cat = params.get('cat') || '', sk = params.get('s') || '';
  if (!d.list.length) return `<div class="empty" style="margin-top:40px">${icon('disc', 54)}<div class="big">No compilations found</div></div>`;
  const chip = (k, n, c) => `<a class="chip${k === cat && !sk ? ' on' : ''}" href="#/library/cds${k ? '?cat=' + k : ''}">${esc(n)}${c != null ? `<span style="opacity:.6;margin-left:5px">${c}</span>` : ''}</a>`;
  const chips = `<div class="filters" style="margin-top:6px">${chip('', 'All')}${d.series.length ? chip('series', 'Series', d.series.length) : ''}${d.cats.map((c) => chip(c.key, c.name, c.items.length)).join('')}</div>`;
  const grid = (items) => `<div class="grid" style="margin-top:14px">${items.map((x) => albumCard(x.al)).join('')}</div>`;
  const intro = `<div style="color:var(--text-2);margin:2px 0 10px">${d.list.length.toLocaleString()} compilation CDs — various-artists albums sorted by style, with numbered series kept together.</div>`;
  if (sk) {
    const se = d.series.find((x) => x.key === sk);
    if (!se) return intro + chips + `<div class="empty">This series isn’t here any more.</div>`;
    const ids = se.items.flatMap((x) => x.al.tracks);
    return `${chips}<div style="display:flex;align-items:center;gap:14px;margin-top:18px"><a class="pill-btn" href="#/library/cds?cat=series">${icon('chevronLeft', 16)} Series</a><h2 class="h2" style="margin:0">${esc(se.name)}</h2><span style="color:var(--text-3)">${se.items.length} CDs · ${ids.length} songs</span></div>${grid(se.items)}`;
  }
  if (cat === 'series') return intro + chips + `<div class="grid" style="margin-top:14px">${d.series.map(seriesCard).join('')}</div>`;
  if (cat) { const c = d.cats.find((x) => x.key === cat); return intro + chips + (c ? grid(c.items) : ''); }
  // overview: series first, then a shelf per style (shelves bring their own padding, so undo the page's)
  const sh = (title, inner, more) => `<div class="cd-shelf">${shelf(title, inner, { more })}</div>`;
  return intro + chips
    + (d.series.length ? sh('Series', d.series.slice(0, 20).map(seriesCard).join(''), '/library/cds?cat=series') : '')
    + d.cats.map((c) => sh(c.name, c.items.slice(0, 20).map((x) => albumCard(x.al)).join(''), '/library/cds?cat=' + c.key)).join('');
}
