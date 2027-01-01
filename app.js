// Amber — app shell
import { armMore, clearMore, goRadio } from './ui.js';
import { radioFor, radios, makeRadio } from './player.js';
import { icon } from './icons.js';
import {
  S, on, loadLibrary, loadState, refreshStatus, refreshAvail, refreshPins, toggleLike, createPlaylist, addToPlaylist,
  playlist, esc, fmtTime, saveState, norm, setPinned, pinState, isAvail, movePlaylistTrack, mixes, toggleHidden,
  cds, mix, getLyrics, parseLrc, forgetLyrics,
} from './store.js';
import {
  P, onPlayer, toggle, next, prev, seek, seekBy, setVolume, toggleMute, toggleShuffle, cycleRepeat, getUpcoming,
  jumpTo, removeUpcoming, clearQueue, restoreSession, setToast, playList,
  surprise, albumShuffle, startRadio, setRate, setLoopPoint, clearLoop, setSleep, cancelSleep, nowTime, resumeFrom,
} from './player.js';
import {
  $, $$, go, toast, openMenu, closeMenu, albumArt, artistArt, collageArt, likedArt, collArt, trackArt, mixArt,
  fabClick, playCtx, lists, trackMenu, ctxMenu, refreshPlaying, renderVirtual, clearVirtual, contextIds,
  editPlaylist, prompt, ctxIsCurrent, albumsFor, saveMixAsPlaylist, setAlbumGenre, changeGenrePrompt, likeFx,
} from './ui.js';
import * as V from './views.js';

setToast(toast);
const isNative = !!window.webkit?.messageHandlers?.amber;
if (isNative) document.body.classList.add('native');
$('.surprise-btn .dice').innerHTML = icon('dice', 17);

// ================================================================= router
let route = { name: 'home', arg: '' };
function parse() {
  const rawHash = location.hash.slice(1) || '/home';
  const qi = rawHash.indexOf('?');
  const path = decodeURIComponent(qi < 0 ? rawHash : rawHash.slice(0, qi));
  const qs = qi < 0 ? '' : rawHash.slice(qi + 1); // URLSearchParams decodes this itself, so "R&B" survives
  const h = decodeURIComponent(rawHash);
  const parts = path.split('/').filter(Boolean);
  return { name: parts[0] || 'home', arg: parts.slice(1).join('/'), params: new URLSearchParams(qs || ''), raw: h };
}
function render(keepScroll = false) {
  route = parse();
  document.body.dataset.route = route.name;
  const wrap = $('#view-wrap');
  const y = wrap.scrollTop;
  clearVirtual(); clearMore();
  lists.clear();
  const v = $('#view');
  v.style.removeProperty('--hc');
  let html;
  if (!S.ready && !['settings'].includes(route.name)) html = V.emptyLibrary();
  else switch (route.name) {
    case 'home': html = V.home(); break;
    case 'search': html = V.searchView(route.params.get('q') || ''); break;
    case 'library': html = V.library(route.arg || 'albums', route.params); break;
    case 'album': html = V.album(route.arg); break;
    case 'artist': html = V.artist(route.arg); break;
    case 'playlist': html = V.playlistView(route.arg); break;
    case 'liked': html = V.liked(); break;
    case 'mix': html = V.mixView(route.arg); break;
    case 'radio': html = V.radioView(route.arg); break;
    case 'genre': html = V.genreView(route.arg); break;
    case 'collection': html = V.collectionView(route.arg); break;
    case 'downloads': html = V.downloads(); break;
    case 'settings': if (window.AmberPhone) { html = window.AmberPhone.settings(); break; } html = V.settings(); setTimeout(() => V.fillGenres(), 0); break;
    case 'stats': html = V.stats(route.arg || '30'); break;
    case 'genres': html = V.genresView(route.arg || 'corrected'); break;
    case 'mac': html = V.macView(); break;
    case 'made': html = V.madeView(route.arg || ''); break;
    default: html = V.notFound();
  }
  v.innerHTML = html;
  window.AmberPhone?.afterRender?.(route, v);   // lets the web versions add their own touches
  if (!keepScroll) { v.classList.remove('enter'); void v.offsetWidth; v.classList.add('enter'); }
  wrap.scrollTop = keepScroll ? y : 0;
  renderVirtual(true);
  armMore(v);
  onScroll();
  renderSidebar();
  const si = $('#search-input');
  if (route.name === 'search') { if (document.activeElement !== si) si.value = route.params.get('q') || ''; }
  else if (document.activeElement !== si) si.value = '';
}
addEventListener('hashchange', () => render());
const rerender = () => render(true);

// ================================================================= sidebar
let libFilter = 'all';
function renderSidebar() {
  const r = route.name;
  $('#side-nav').innerHTML = `
    <a href="#/home" class="${r === 'home' ? 'active' : ''}">${icon(r === 'home' ? 'homeFill' : 'home', 24)}<span>Home</span></a>
    <a href="#/search" class="${r === 'search' ? 'active' : ''}">${icon('search', 24)}<span>Search</span></a>
    <a href="#/stats" class="${r === 'stats' ? 'active' : ''}">${icon('chart', 24)}<span>Your Stats</span></a>`;
  const cur = route.raw;
  const row = (go, art, n, s, key, { round, drop, menu } = {}) => {
    const playing = key && ctxIsCurrent(key) && P.playing;
    return `<div class="side-row${cur === go ? ' active' : ''}${playing ? ' playing' : ''}" data-go="${go}" ${drop ? `data-drop="${drop}"` : ''} ${menu ? `data-menu="${esc(menu)}"` : ''} ${key ? `data-ctxrow="${esc(key)}"` : ''}>
      <div class="cov${round ? ' round' : ''}">${art}</div><div class="meta"><div class="n">${esc(n)}</div><div class="s">${s}</div></div>${playing ? '<span class="eq"><i></i><i></i><i></i><i></i></span>' : ''}</div>`;
  };
  const collCounts = {}; for (const t of S.tracks) collCounts[t.c] = (collCounts[t.c] || 0) + 1;
  const pls = S.state.playlists;
  const recentArtists = S.state.recent.filter((x) => x.type === 'artist').map((x) => S.artistByKey.get(x.id)).filter(Boolean).slice(0, 6);
  const recentAlbums = S.state.recent.filter((x) => x.type === 'album').map((x) => S.albumById.get(x.id)).filter(Boolean).slice(0, 8);
  const pinIcon = (ids) => pinState(ids) === 'done' ? icon('downloaded', 12) : '';
  const show = (k) => libFilter === 'all' || libFilter === k;
  let rows = '';
  if (show('playlists')) {
    rows += row('/liked', likedArt(true), 'Liked Songs', `${pinIcon([...S.likes])}Playlist • ${S.likes.size} songs`, 'liked');
    rows += pls.map((p) => row('/playlist/' + p.id, collageArt(p.tracks, p.id, true), p.name, `${pinIcon(p.tracks)}Playlist • ${p.tracks.length} songs`, 'playlist:' + p.id, { drop: p.id, menu: 'playlist:' + p.id })).join('');
    if (S.pins.size) rows += row('/downloads', `<div class="icon-tile" style="width:100%;height:100%;background:linear-gradient(135deg,#2bd2a3,#1a6f8a)">${icon('downloaded', 18)}</div>`, 'Downloaded', `${S.pins.size} songs on this Mac`, 'downloads');
  }
  if (libFilter === 'all') rows += `<div class="side-sec">Library</div>`;
  if (show('library')) {
    rows += row('/library/albums', `<div class="icon-tile" style="width:100%;height:100%;background:var(--elev)">${icon('disc', 20)}</div>`, 'Albums', `${S.albums.filter((a) => a.c === 'music').length.toLocaleString()} albums`, null);
    { const n = cds().list.length; if (n) rows += row('/library/cds', `<div class="icon-tile" style="width:100%;height:100%;background:linear-gradient(135deg,#2bb6a3,#1d5f8a)">${icon('disc', 20)}</div>`, 'CDs & Compilations', `${n.toLocaleString()} compilation CDs`, null); }
    rows += row('/library/artists', `<div class="icon-tile" style="width:100%;height:100%;background:var(--elev)">${icon('user', 20)}</div>`, 'Artists', `${S.artists.length.toLocaleString()} artists`, null, { round: true });
    rows += row('/library/songs', `<div class="icon-tile" style="width:100%;height:100%;background:var(--elev)">${icon('music', 20)}</div>`, 'Songs', `${(collCounts.music || 0).toLocaleString()} songs`, 'songs:all');
    rows += row('/library/genres', `<div class="icon-tile" style="width:100%;height:100%;background:var(--elev)">${icon('grid', 20)}</div>`, 'Genres', `${S.genres.length} genres`, null);
    const macN = S.tracks.reduce((n, t) => n + (t.mac ? 1 : 0), 0);
    if (macN) rows += row('/mac', `<div class="icon-tile" style="width:100%;height:100%;background:linear-gradient(135deg,#8e9eab,#3a4a5a)">${icon('laptop', 20)}</div>`, 'On This Mac', `${macN.toLocaleString()} files • play without the SSD`, 'mac:all');
  }
  if (show('collections')) {
    if (libFilter === 'all') rows += `<div class="side-sec">Collections</div>`;
    rows += Object.keys(S.collections).filter((k) => k !== 'music' && collCounts[k]).map((k) => row('/collection/' + k, collArt(k, true), S.collections[k], `Collection • ${collCounts[k]} items`, 'collection:' + k)).join('');
  }
  if (show('recent') && (recentAlbums.length || recentArtists.length)) {
    if (libFilter === 'all') rows += `<div class="side-sec">Recently played</div>`;
    rows += recentArtists.map((a) => row('/artist/' + encodeURIComponent(a.key), artistArt(a, true), a.name, 'Artist', 'artist:' + a.key, { round: true, menu: 'artist:' + a.key })).join('');
    rows += recentAlbums.map((a) => row('/album/' + a.id, albumArt(a, true), a.name, `${pinIcon(a.tracks)}Album • ${esc(a.artist)}`, 'album:' + a.id, { menu: 'album:' + a.id })).join('');
  }
  const chips = [['playlists', 'Playlists'], ['library', 'Library'], ['collections', 'Collections'], ['recent', 'Recent']];
  const lib = $('#side-lib');
  const scrollY = $('.side-scroll', lib)?.scrollTop || 0;
  lib.innerHTML = `<div class="side-lib-head"><a class="t" href="#/library/albums">${icon('library', 24)}<span>Your Library</span></a><button data-newplaylist title="Create playlist">${icon('plus', 20)}</button></div>
    <div class="chips">${chips.map(([k, n]) => `<button class="chip${libFilter === k ? ' on' : ''}" data-libchip="${k}">${n}</button>`).join('')}</div>
    <div class="side-scroll">${rows}</div>`;
  $('.side-scroll', lib).scrollTop = scrollY;
}

// ================================================================= player bar
// Play/pause, shuffle and repeat only touch their own buttons: rebuilding the whole player for them
// swallowed taps that landed mid-rebuild and made the cover flicker.
function patchPlayer() {
  const root = $('#player');
  if (!root || root.dataset.track !== String(P.current)) return renderPlayer();
  for (const b of $$('[data-act="toggle"]')) {
    const big = !!b.closest('#fullplayer'), want = P.playing ? 'pause' : 'play';
    if (b.dataset.icon !== want) { b.innerHTML = icon(want, big ? 46 : 18); b.dataset.icon = want; }
    b.classList.toggle('loading', !!(P.loading && P.playing));
    b.setAttribute('aria-label', P.playing ? 'Pause' : 'Play');
  }
  for (const b of $$('#player [data-act="shuffle"]')) b.classList.toggle('on', !!P.shuffle);
  for (const b of $$('#player [data-act="repeat"]')) { b.classList.toggle('on', P.repeat !== 'off'); const w = P.repeat === 'one' ? 'repeat1' : 'repeat'; if (b.dataset.icon !== w) { b.innerHTML = icon(w, 18); b.dataset.icon = w; } }
}
function renderPlayer() {
  const t = S.byId.get(P.current);
  const vol = P.muted ? 0 : P.volume;
  $('#player').dataset.track = String(P.current);
  $('#player').innerHTML = `
    <div class="np">${t ? `<div class="cov" data-fullplayer title="Open Now Playing">${trackArt(t)}</div>
      <div class="meta"><div class="n1"><a href="#/album/${t.al}">${esc(t.t)}</a></div><div class="n2"><a href="#/artist/${encodeURIComponent(t.ak)}">${esc(t.a)}</a></div></div>
      <button class="heart cbtn${S.likes.has(t.i) ? ' on' : ''}" data-like="${t.i}">${icon(S.likes.has(t.i) ? 'heartFill' : 'heart', 18)}</button>` : ''}</div>
    <div class="ctrl">
      <div class="ctrl-btns">
        <button class="cbtn${P.shuffle ? ' on' : ''}" data-act="shuffle" title="Shuffle (S)">${icon('shuffle', 18)}</button>
        <button class="cbtn" data-act="prev" title="Previous (⌘←)">${icon('prev', 20)}</button>
        <button class="pp${P.loading && P.playing ? ' loading' : ''}" data-act="toggle" data-icon="${P.playing ? 'pause' : 'play'}" aria-label="${P.playing ? 'Pause' : 'Play'}" title="Play (Space)">${icon(P.playing ? 'pause' : 'play', 18)}</button>
        <button class="cbtn" data-act="next" title="Next (⌘→)">${icon('next', 20)}</button>
        <button class="cbtn${P.repeat !== 'off' ? ' on' : ''}" data-act="repeat" title="Repeat (R)">${icon(P.repeat === 'one' ? 'repeat1' : 'repeat', 18)}</button>
      </div>
      <div class="scrub-row"><span id="t-cur">${fmtTime(P.time)}</span><div class="bar" id="seekbar"><div class="track">${loopZone()}<div class="fill" style="width:${pct()}%"></div></div><div class="knob" style="left:${pct()}%"></div></div><span id="t-dur">${fmtTime(P.duration)}</span></div>
    </div>
    <div class="right-ctrls">
      ${t ? sourceBadge(t) : ''}
      <button class="cbtn tag${P.rate !== 1 || P.loopB != null ? ' on' : ''}${practiceOpen ? ' open' : ''}" data-act="practice" title="Speed & loop — slow down or loop part of a song">${icon(P.loopB != null ? 'loop' : 'speed', 18)}${P.rate !== 1 ? `<em>${P.rate}×</em>` : ''}</button>
      <button class="cbtn tag${P.sleep ? ' on' : ''}" data-act="sleep" title="Sleep timer">${icon('moon', 17)}<em id="sleep-left">${sleepLabel()}</em></button>
      <button class="cbtn${queueOpen ? ' on' : ''}" data-act="queue" title="Queue (Q)">${icon('queue', 18)}</button>
      <button class="cbtn" data-act="mute" title="Mute">${icon(vol === 0 ? 'mute' : vol < 0.5 ? 'volumeLow' : 'volume', 18)}</button>
      <div class="bar vol" id="volbar"><div class="track"><div class="fill" style="width:${vol * 100}%"></div></div><div class="knob" style="left:${vol * 100}%"></div></div>
      <button class="cbtn" data-fullplayer title="Full screen (F)">${icon('expand', 17)}</button>
    </div>`;
}
const pct = () => (P.duration ? Math.min(100, (P.time / P.duration) * 100) : 0);
const loopZone = () => {
  if (P.loopA == null || !P.duration) return '';
  const a = (P.loopA / P.duration) * 100, b = P.loopB != null ? (P.loopB / P.duration) * 100 : a + 0.6;
  return `<div class="loop-zone${P.loopB == null ? ' half' : ''}" style="left:${a}%;width:${Math.max(0.6, b - a)}%"></div>`;
};
function sleepLabel() {
  if (!P.sleep) return '';
  if (P.sleep.mode === 'track') return 'song';
  if (P.sleep.mode === 'album') return 'album';
  const m = Math.max(0, Math.ceil((P.sleep.at - Date.now()) / 60e3)); return m + 'm';
}
// ---- practice popover (speed + A-B loop)
let practiceOpen = false;
function renderPractice() {
  let el = $('#practice-pop');
  if (!practiceOpen) { el?.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'practice-pop'; document.body.appendChild(el); }
  const btn = $('#player [data-act="practice"]');
  if (btn) { const r = btn.getBoundingClientRect(); el.style.right = Math.max(12, innerWidth - r.right - 120) + 'px'; }
  const f = (s) => (s == null ? '–:––' : fmtTime(s));
  el.innerHTML = `<div class="pp-head"><b>Speed & loop</b><small>Learn a riff, slow a solo, loop the best part</small></div>
    <div class="pp-sec"><div class="pp-row"><span>Speed</span><b>${P.rate.toFixed(2)}×</b></div>
      <input type="range" class="slider" min="0.5" max="1.5" step="0.05" value="${P.rate}" data-rate>
      <div class="pp-presets">${[0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5].map((r) => `<button class="${r === P.rate ? 'on' : ''}" data-setrate="${r}">${r}×</button>`).join('')}</div>
      <small class="muted">Pitch stays the same.</small></div>
    <div class="pp-sec"><div class="pp-row"><span>A–B loop</span><b>${f(P.loopA)} → ${f(P.loopB)}</b></div>
      <div class="pp-loop"><button data-loop="A">Set A here</button><button data-loop="B" ${P.loopA == null ? '' : ''}>Set B here</button><button data-loop="clear" ${P.loopA == null ? 'disabled' : ''}>Clear</button></div>
      <small class="muted">Press <span class="code">A</span> to set the start, again for the end.</small></div>`;
}
function sourceBadge(t) {
  if (S.pinsDone.has(t.i) || t.mac || (t.mp && S.status.mode !== 'ssd')) return `<span class="src-badge mac" title="Playing the original file from this Mac">${icon('laptop', 12)} Mac</span>`;
  if (S.status.mode === 'ssd') return `<span class="src-badge" title="Playing the original file from your SSD">${icon('drive', 12)} SSD</span>`;
  if (S.status.mode === 'cloud') return `<span class="src-badge cloud" title="Streaming the original file from OneDrive">${icon('cloud', 12)} OneDrive</span>`;
  return `<span class="src-badge mac" title="Playing from this Mac">${icon('laptop', 12)} Mac</span>`;
}
function updateTime() {
  if (dragging) return;
  const p = pct();
  for (const bar of $$('#seekbar, #fp-seek')) {
    const f = $('.fill', bar), k = $('.knob', bar);
    // glide between ticks while playing; jump straight there after a seek or a new song
    if (f) bar.classList.toggle('snap', !P.playing || Math.abs(p - (parseFloat(f.style.width) || 0)) > 1.5);
    if (f) f.style.width = p + '%'; if (k) k.style.left = p + '%';
  }
  for (const el of $$('#t-cur, #fp-cur')) el.textContent = fmtTime(P.time);
  for (const el of $$('#t-dur')) el.textContent = fmtTime(P.duration);
  const r = $('#fp-rem'); if (r) r.textContent = '-' + fmtTime(Math.max(0, P.duration - P.time));
  syncLyrics();
  if (pv && isPhone()) tickPreview();
}

// scrubbing (seek + volume), shared by bar & full player
let dragging = null;
addEventListener('pointerdown', (e) => {
  const bar = e.target.closest('#seekbar, #fp-seek, #volbar, #fp-vol');
  if (!bar) return;
  e.preventDefault();
  dragging = bar; bar.classList.add('drag');
  const isVol = bar.id.includes('vol');
  const live = () => (bar.isConnected ? bar : document.getElementById(bar.id)) || bar;
  const set = (ev) => {
    const b = live(), r = $('.track', b).getBoundingClientRect();
    if (!r.width) return P.duration ? P.time / P.duration : 0;
    const k = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
    $('.fill', b).style.width = k * 100 + '%'; $('.knob', b).style.left = k * 100 + '%'; b.classList.add('drag');
    if (isVol) setVolume(k);
    else { const c = bar.id === 'fp-seek' ? $('#fp-cur') : $('#t-cur'); if (c) c.textContent = fmtTime(k * P.duration); }
    return k;
  };
  let k = isVol ? P.volume : (P.duration ? P.time / P.duration : 0);
  k = set(e);
  const move = (ev) => { k = set(ev); };
  const up = (ev) => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
    live().classList.remove('drag'); dragging = null;
    if (!isVol && ev.type !== 'pointercancel') seek(k * P.duration);
    if (isVol) renderPlayer();
  };
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
});

// ================================================================= queue panel
let queueOpen = false;
function renderQueue() {
  const panel = $('#queue-panel');
  panel.hidden = !queueOpen;
  if (!queueOpen) return;
  const keep = $('.q-scroll', panel)?.scrollTop || 0;
  panel.innerHTML = `<div class="q-head"><h3>Queue</h3><button class="cbtn" data-act="queue">${icon('close', 18)}</button></div><div class="q-scroll">${queueBody()}</div>`;
  if (keep) $('.q-scroll', panel).scrollTop = keep;
}
function queueBody() {
  const t = S.byId.get(P.current);
  const up = getUpcoming(80);
  const user = up.filter((x) => x.user), rest = up.filter((x) => !x.user);
  const qrow = (x, i) => { const tr = S.byId.get(x.id); if (!tr) return ''; return `<div class="q-row${isAvail(x.id) ? '' : ' unavail'}" data-qi="${i}"><div class="cov">${trackArt(tr)}</div><div class="meta"><div class="n1">${esc(tr.t)}</div><div class="n2">${esc(tr.a)}</div></div><button class="x" data-qx="${i}" title="Remove">${icon('close', 16)}</button></div>`; };
  window.__q = up;
  return `${t ? `<div class="q-sec">Now playing</div><div class="q-row now" data-go="/album/${t.al}" data-closefull><div class="cov">${trackArt(t)}</div><div class="meta"><div class="n1">${esc(t.t)}</div><div class="n2">${esc(t.a)}</div></div></div>` : '<div class="empty" style="padding:40px 10px">Nothing playing yet</div>'}
    ${user.length ? `<div class="q-sec">Next in queue<button data-clearqueue>Clear</button></div>${user.map((x) => qrow(x, up.indexOf(x))).join('')}` : ''}
    ${rest.length ? `<div class="q-sec">Next from: ${esc(P.ctx?.name || 'your music')}</div>${rest.map((x) => qrow(x, up.indexOf(x))).join('')}` : ''}`;
}

// ================================================================= full player (Apple Music style)
let fpOpen = false, fpTab = 'next', fpShown = null;
function openFull() {
  if (!P.current) return;
  // draw only what's visible during the slide-up; the long Up Next list fills in once it has finished
  fpOpen = true; fpLight = true; const el = $('#fullplayer'); el.classList.remove('closing'); el.classList.add('opening'); renderFull(); el.hidden = false;
  setTimeout(() => el.classList.remove('opening'), 700);
  clearTimeout(fpFill); fpFill = setTimeout(() => { fpLight = false; const l = $('#fullplayer .fp-list'); if (fpOpen && l) { l.innerHTML = fpPanel(S.byId.get(P.current)); l.classList.toggle('lyr-mode', fpTab === 'lyrics'); } }, 520);
}
let fpLight = false, fpFill = 0;
function closeFull() {
  if (!fpOpen) return;
  fpOpen = false; fpShown = null; clearTimeout(fpFill); const el = $('#fullplayer'); el.classList.add('closing');
  setTimeout(() => { if (!fpOpen) { el.hidden = true; el.innerHTML = ''; el.classList.remove('closing'); } }, 420);
}
function renderFull() {
  if (!fpOpen) return;
  const t = S.byId.get(P.current); if (!t) return closeFull();
  const prevShown = fpShown; fpShown = P.current;
  const al = t.album;
  const bg = t.img ? `url(art/${t.img}.jpg)` : `linear-gradient(135deg, hsl(${(al?.id || 'x').charCodeAt(0) * 7 % 360} 60% 40%), #111)`;
  const vol = P.muted ? 0 : P.volume;
  const keep = { inner: $('#fullplayer .fp-inner')?.scrollTop || 0, list: $('#fullplayer .fp-list')?.scrollTop || 0 };
  $('#fullplayer').innerHTML = `
    <div class="fp-bg">${[0, 1, 2].map(() => `<div class="blob" style="background-image:${bg}"></div>`).join('')}</div><div class="fp-shade"></div>
    <button class="fp-close" data-closefull title="Close (Esc)">${icon('chevronDown', 22)}</button>${isPhone() ? `<div class="fp-top">${fpTopHtml()}</div>` : ''}
    <div class="fp-inner">
      <div class="fp-left">
        <div class="fp-lyrhead"><div class="la">${t.img ? `<img src="art/${t.img}_s.jpg" alt="">` : albumArt(al, true)}</div>
          <div class="meta"><div class="fp-t">${esc(t.t)}</div><div class="fp-a">${esc(t.a)}</div></div>
          <button class="cbtn heart${S.likes.has(t.i) ? ' on' : ''}" data-like="${t.i}">${icon(S.likes.has(t.i) ? 'heartFill' : 'heart', 24)}</button>
          <button class="cbtn" data-fpmenu>${icon('more', 24)}</button></div>
        <div class="fp-art${P.playing ? '' : ' paused'}" id="fp-art">${t.img ? `<img class="lo" src="art/${t.img}_s.jpg" alt=""><img class="hi" src="art/${t.img}.jpg" decoding="async" alt="" onload="this.classList.add('ok')">` : albumArt(al)}</div>${isPhone() ? '<button class="fp-lyrline" data-fplyr hidden></button>' : ''}
        <div class="fp-ctl">
          <div class="fp-title-row"><div class="meta"><div class="fp-t">${esc(t.t)}</div><div class="fp-a"><a href="#/artist/${encodeURIComponent(t.ak)}" data-closefull>${esc(t.a)}</a> — <a href="#/album/${t.al}" data-closefull>${esc(al?.name || '')}</a></div></div>
            <button class="cbtn heart${S.likes.has(t.i) ? ' on' : ''}" data-like="${t.i}" style="color:rgba(255,255,255,.85)">${icon(S.likes.has(t.i) ? 'heartFill' : 'heart', 26)}</button>
            <button class="cbtn" data-fpmenu style="color:rgba(255,255,255,.85)">${icon('more', 26)}</button></div>
          <div class="scrub-row"><div class="bar" id="fp-seek" style="width:100%"><div class="track">${loopZone()}<div class="fill" style="width:${pct()}%"></div></div><div class="knob" style="left:${pct()}%"></div></div>
            <div class="times"><span id="fp-cur">${fmtTime(P.time)}</span><span id="fp-rem">-${fmtTime(P.duration - P.time)}</span></div></div>
          <div class="fp-btns">
            <button class="cbtn mini${P.shuffle ? ' on' : ''}" data-act="shuffle">${icon('shuffle', 22)}</button>
            <button class="cbtn mid" data-act="prev">${icon('prev', 34)}</button>
            <button class="cbtn big${P.loading && P.playing ? ' loading' : ''}" data-act="toggle" data-icon="${P.playing ? 'pause' : 'play'}" aria-label="${P.playing ? 'Pause' : 'Play'}">${icon(P.playing ? 'pause' : 'play', 46)}</button>
            <button class="cbtn mid" data-act="next">${icon('next', 34)}</button>
            <button class="cbtn mini${P.repeat !== 'off' ? ' on' : ''}" data-act="repeat">${icon(P.repeat === 'one' ? 'repeat1' : 'repeat', 22)}</button>
          </div>
          <div class="fp-extra"><button class="cbtn${fpTab === 'lyrics' ? ' on' : ''}" data-fplyr title="Lyrics">${icon('lyrics', 22)}</button><button class="cbtn${fpTab === 'next' && !document.body.classList.contains('phone') ? ' on' : ''}" data-fpqueue title="Up Next">${icon('list', 22)}</button></div>
          <div class="fp-vol">${icon('volumeLow', 18)}<div class="bar" id="fp-vol" style="flex:1"><div class="track"><div class="fill" style="width:${vol * 100}%"></div></div><div class="knob" style="left:${vol * 100}%"></div></div>${icon('volume', 18)}</div>
        </div>
      </div>
      <div class="fp-right">
        <div class="fp-tabs"><button class="${fpTab === 'next' ? 'on' : ''}" data-fptab="next">Up Next</button><button class="${fpTab === 'lyrics' ? 'on' : ''}" data-fptab="lyrics">Lyrics</button><button class="${fpTab === 'info' ? 'on' : ''}" data-fptab="info">About</button></div>
        <div class="fp-list${fpTab === 'lyrics' ? ' lyr-mode' : ''}">${fpLight ? '' : fpPanel(t)}</div>
      </div>${isPhone() ? '<div class="fp-cards"></div>' : ''}
    </div>`;
  $('#fullplayer').classList.toggle('lyrics-on', fpTab === 'lyrics');
  const inner = $('#fullplayer .fp-inner'), list = $('#fullplayer .fp-list');
  if (inner) inner.scrollTop = keep.inner; if (list) list.scrollTop = keep.list;
  if (isPhone()) {
    // while Now Playing slides up, keep the page light; the cards arrive once the movement is done
    if (fpLight) setTimeout(() => { if (fpOpen && !$('#fullplayer .fp-cards').childElementCount) fillCards(S.byId.get(P.current)); }, 560); else fillCards(t);
    prevFor(t);
    // the header gets the cover's colour behind it once you scroll down to the cards
    const top = $('#fullplayer .fp-top');
    inner?.addEventListener('scroll', () => { const on = inner.scrollTop > 24; if (top && top.classList.contains('solid') !== on) top.classList.toggle('solid', on); }, { passive: true });
    top?.classList.toggle('solid', (inner?.scrollTop || 0) > 24);
  }
  // a new song: the cover slides in from the side you skipped towards
  if (prevShown && prevShown !== P.current) { const art = $('#fp-art'); art?.style.setProperty('--from', (window.__skipDir || 1) > 0 ? '40%' : '-40%'); art?.classList.add('art-in'); }
  window.__skipDir = 0;
  paintGlow(t);
}
// next/previous while Now Playing is open: change only what differs (cover, words, heart) instead of
// rebuilding the whole screen, so a skip is one smooth movement; the long Up Next list follows a moment later
function updateFull() {
  const t = S.byId.get(P.current), fp = $('#fullplayer');
  if (!t || !$('#fp-art', fp)) return renderFull();
  fpShown = P.current;
  const al = t.album, art = $('#fp-art', fp);
  art.innerHTML = t.img ? `<img class="lo" src="art/${t.img}_s.jpg" alt=""><img class="hi" src="art/${t.img}.jpg" decoding="async" alt="" onload="this.classList.add('ok')">` : albumArt(al);
  art.style.transition = art.style.transform = art.style.opacity = '';
  art.style.setProperty('--from', (window.__skipDir || 1) > 0 ? '40%' : '-40%');
  art.classList.remove('art-in'); void art.offsetWidth; art.classList.add('art-in');
  art.classList.toggle('paused', !P.playing);
  window.__skipDir = 0;
  const meta = $('.fp-title-row .meta', fp);
  if (meta) {
    meta.innerHTML = `<div class="fp-t">${esc(t.t)}</div><div class="fp-a"><a href="#/artist/${encodeURIComponent(t.ak)}" data-closefull>${esc(t.a)}</a> — <a href="#/album/${t.al}" data-closefull>${esc(al?.name || '')}</a></div>`;
    meta.classList.remove('meta-in'); void meta.offsetWidth; meta.classList.add('meta-in');
  }
  const heart = $('.fp-title-row [data-like]', fp);
  if (heart) { const on = S.likes.has(t.i); heart.dataset.like = t.i; heart.classList.toggle('on', on); heart.innerHTML = icon(on ? 'heartFill' : 'heart', 26); }
  lyr = null;
  syncFullButtons(); updateTime();
  if (isPhone()) { const top = $('.fp-top', fp); if (top) top.innerHTML = fpTopHtml(); prevFor(t); const lh = $('.fp-lyrhead', fp); if (lh) { $('.la', lh).innerHTML = t.img ? `<img src="art/${t.img}_s.jpg" alt="">` : albumArt(al, true); $('.meta', lh).innerHTML = `<div class="fp-t">${esc(t.t)}</div><div class="fp-a">${esc(t.a)}</div>`; const h = $('[data-like]', lh); if (h) { const on = S.likes.has(t.i); h.dataset.like = t.i; h.classList.toggle('on', on); h.innerHTML = icon(on ? 'heartFill' : 'heart', 24); } } }
  clearTimeout(fpFill); fpFill = setTimeout(() => { if (isPhone() && fpOpen) fillCards(S.byId.get(P.current)); const l = $('#fullplayer .fp-list'); if (fpOpen && l) { l.innerHTML = fpPanel(S.byId.get(P.current)); l.classList.toggle('lyr-mode', fpTab === 'lyrics'); } }, 380);
  paintGlow(t, true);
}
// soft colour background behind Now Playing: the cover drawn at 12×12 pixels and stretched, which looks
// like a heavy blur but costs nothing to draw (a live blur filter made the screen stutter)
function paintGlow(t, cross = false) {
  const bg = $('#fullplayer .fp-bg'); if (!bg || !t?.img) return;
  const img = new Image(); img.src = `art/${t.img}_s.jpg`;
  img.decode().then(() => {
    if (!bg.isConnected) return;
    const c = document.createElement('canvas'); c.width = c.height = 12;
    const g = c.getContext('2d'); g.filter = 'saturate(1.6)'; g.drawImage(img, 0, 0, 12, 12);
    c.className = 'fp-glow';
    if (!cross) return bg.replaceChildren(c);
    // crossfade from the old colours to the new ones
    const old = [...bg.children]; bg.appendChild(c); setTimeout(() => old.forEach((o) => o.remove()), 700);
  }).catch(() => {});
}
// small updates without redrawing the whole big player
function syncFullButtons() {
  const sh = $('#fullplayer [data-act="shuffle"]'); if (sh) sh.classList.toggle('on', !!P.shuffle);
  const rp = $('#fullplayer [data-act="repeat"]'); if (rp) { rp.classList.toggle('on', P.repeat !== 'off'); rp.innerHTML = icon(P.repeat === 'one' ? 'repeat1' : 'repeat', 22); }
  const a = $('#fp-art'); if (a) a.classList.toggle('paused', !P.playing);
  patchPlayer();
}
function fpPanel(t) { return fpTab === 'next' ? queueBody() : fpTab === 'lyrics' ? lyricsPanel(t) : fpInfo(t); }
// ---- lyrics, Apple Music–style with an Amber twist: big bold lines, the sung line lit and filling with
// a warm glow as it's sung, the others soft and slightly out of focus, the list gliding up in a gentle
// staggered wave, breathing dots during instrumental breaks. Tap a line to jump there.
function setFpTab(tab) {
  if (tab === fpTab) return;
  const go = () => { fpTab = tab; renderFull(); };
  const phone = document.body.classList.contains('phone');
  if (phone && document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(go);
  else go();
}
let lyr = null, lyrIdx = -1, lyrUserScroll = 0, lyrRaf = 0;
function lyricsPanel(t) {
  lyr = null; lyrIdx = -1;
  setTimeout(() => fillLyrics(t), 0);
  return `<div class="lyrics" data-lyr="${t.i}"><div class="lyr-msg"><span class="lyr-dots"><i></i><i></i><i></i></span></div></div>`;
}
const gapHtml = '<span class="lyr-dots"><i></i><i></i><i></i></span>';
let lyrAiT = 0;
async function fillLyrics(t, tries = 0) {
  const r = await getLyrics(t);
  clearTimeout(lyrAiT);
  // the Mac is timing this song by listening right now: ask again in a little while and show the result
  if (r.aiPending && tries < 10) lyrAiT = setTimeout(() => {
    if (!$(`#fullplayer .lyrics[data-lyr="${t.i}"]`)) return;
    forgetLyrics(t.i);
    getLyrics(t).then((n) => { if (n.ai || !n.aiPending) fillLyrics(t, 99); else fillLyrics(t, tries + 1); });
  }, 15000);
  const el = $(`#fullplayer .lyrics[data-lyr="${t.i}"]`); if (!el) return;
  let lines = r.synced ? parseLrc(r.synced) : null;
  if (lines?.length) {
    // lyrics lined up with your recording also say when each line's singing ends: fill at that pace
    if (Array.isArray(r.ends) && r.ends.length === lines.length) lines.forEach((l, i) => { l.e = r.ends[i]; });
    // timed by listening (the AI on the Mac): when each word is sung, so the fill moves word by word
    if (Array.isArray(r.words) && r.words.length === lines.length) lines.forEach((l, i) => { l.wt = wordMarks(l.text, r.words[i]); });
    // an instrumental intro gets the breathing dots too
    if (lines[0].t > 5) lines.unshift({ t: 0.4, text: '' });
    const du = t.du || P.duration || 0;
    lyr = lines.map((l, i) => {
      const nx = lines[i + 1]?.t ?? Math.max(l.t + 4, du || l.t + 4);
      const span = Math.max(0.6, nx - l.t);
      const guess = Math.min(span * 0.9, 1.4 + l.text.length * 0.11);
      const fill = !l.text ? span : l.e > l.t ? Math.max(0.5, Math.min(span, l.e - l.t)) : guess;
      return { t: l.t, end: nx, fill, gap: !l.text, wt: l.wt, e: l.e };
    });
    lyrIdx = -1;
    el.dataset.synced = '1';
    el.innerHTML = lines.map((l, i) => `<p data-t="${l.t}" data-i="${i}"${l.text ? '' : ' class="gap"'}>${l.text ? `<span>${esc(l.text)}</span>` : gapHtml}</p>`).join('') + `<div class="lyr-src">Lyrics from LRCLIB${r.ai ? ' · timed word by word to your recording' : r.matched ? ' · timed to your recording' : ''}${r.aiPending ? ' · <span class="lyr-ai">fine-tuning to your recording…</span>' : ''}</div>`;
    syncLyrics(true); lyrLoop();
  } else if (r.plain) el.innerHTML = `<div class="lyr-plain">${r.plain.split(/\n/).map((x) => `<p>${esc(x) || '&nbsp;'}</p>`).join('')}</div><div class="lyr-src">Lyrics from LRCLIB · not timed to the music</div>`;
  else el.innerHTML = `<div class="lyr-msg">${r.instrumental ? `<b>Instrumental</b>Nothing to sing along to — just enjoy the music.` : r.offline ? `<b>You're offline</b>Lyrics need an internet connection the first time you open them.` : `<b>No lyrics yet</b>We couldn't find lyrics for this song.`}</div>`;
}
// where each sung word sits in its line (share of the characters), with the time it's sung
const nWord = (w) => w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '');
function wordMarks(text, times) {
  if (!Array.isArray(times) || !text) return null;
  const out = []; let k = 0;
  const re = /\S+/g; let m;
  while ((m = re.exec(text))) { if (!nWord(m[0])) continue; if (k >= times.length) break; out.push({ t: times[k++], c0: m.index / text.length, c1: (m.index + m[0].length) / text.length }); }
  return out.length && k === times.length ? out : null;
}
function wordFill(L, now) {
  const w = L.wt; if (now < w[0].t) return 0;
  let k = 0; while (k + 1 < w.length && w[k + 1].t <= now) k++;
  const tn = k + 1 < w.length ? w[k + 1].t : (L.e > w[k].t ? L.e : w[k].t + 0.6);
  const f = Math.max(0, Math.min(1, (now - w[k].t) / Math.max(0.12, Math.min(tn - w[k].t, 0.9))));
  const to = k + 1 < w.length ? w[k + 1].c0 : 1;
  return Math.min(1, w[k].c0 + f * (to - w[k].c0));
}
function lyrLoop() {
  cancelAnimationFrame(lyrRaf); clearTimeout(lyrRaf);
  const tick = () => {
    if (!lyr || !fpOpen || fpTab !== 'lyrics') return;
    if (P.playing) syncLyrics();
    lyrRaf = P.playing ? requestAnimationFrame(tick) : setTimeout(() => requestAnimationFrame(tick), 250);
  };
  lyrRaf = requestAnimationFrame(tick);
}
function syncLyrics(jump = false) {
  if (!lyr || !fpOpen || fpTab !== 'lyrics') return;
  const el = $('#fullplayer .lyrics[data-synced]'); if (!el) return;
  const now = nowTime() + 0.15;
  let i = -1; for (let k = 0; k < lyr.length && lyr[k].t <= now; k++) i = k;
  const ps = el.children;
  const free = Date.now() - lyrUserScroll < 3000;
  el.classList.toggle('free', free);
  // the line being sung fills from left to right (across wrapped rows too)
  const cur = ps[i];
  if (cur) { const L = lyr[i]; const p = L.wt ? wordFill(L, now) : Math.max(0, Math.min(1, (now - L.t) / L.fill)); cur.style.setProperty('--p', (p * 100).toFixed(1) + '%'); cur.style.setProperty('--pp', p.toFixed(3)); cur.classList.toggle('ending', L.gap && L.end - now < 0.6); }
  if (i === lyrIdx && !jump) return;
  const prev = lyrIdx; lyrIdx = i;
  if (ps[prev]) { ps[prev].classList.remove('on', 'ending'); ps[prev].style.removeProperty('--p'); }
  if (cur) cur.classList.add('on');
  // focus: lines further from the one being sung are softer
  const lo = Math.max(0, Math.min(i, prev < 0 ? i : prev) - 8), hi = Math.min(lyr.length, Math.max(i, prev) + 14);
  for (let k = jump ? 0 : lo; k < (jump ? lyr.length : hi); k++) {
    const d = Math.min(4, Math.abs(k - i));
    const p = ps[k]; if (!p) continue;
    p.dataset.d = k === i ? 0 : d; p.classList.toggle('past', k < i);
  }
  const box = $('#fullplayer .fp-list'); if (!box || free) return;
  const anchor = cur || ps[0]; if (!anchor) return;
  const target = Math.max(0, box.scrollTop + anchor.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight * (document.body.classList.contains('phone') ? 0.22 : 0.3));
  const delta = target - box.scrollTop;
  if (Math.abs(delta) < 2) return;
  box.scrollTop = target;
  if (jump || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  // the gentle wave: every visible line starts where it was and glides into place, lower lines a beat later
  const from = Math.max(0, i - 6), to = Math.min(ps.length, i + 14);
  for (let k = from; k < to; k++) {
    const p = ps[k]; if (!p || p.tagName !== 'P') continue;
    // if it was still gliding from the last line change, start from where it is right now (no jump)
    let carry = 0;
    for (const x of p.getAnimations?.() || []) if (x.id === 'wave') { const m = new DOMMatrixReadOnly(getComputedStyle(p).transform); carry = m.m42 || 0; x.cancel(); }
    const a = p.animate([{ transform: `translateY(${delta + carry}px)` }, { transform: 'translateY(0)' }], { duration: 820, delay: Math.max(0, k - i + 1) * 42, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards' });
    a.id = 'wave';
  }
}
for (const ev of ['wheel', 'touchmove']) addEventListener(ev, (e) => { if (e.target.closest?.('.lyrics')) lyrUserScroll = Date.now(); }, { passive: true });

// ---- "Continue from your Mac / iPhone": pick up what was playing on your other device
let handoffSess = null;
function checkHandoff() {
  const phone = document.body.classList.contains('phone');
  const s = phone ? S.state.macSession : S.state.phoneSession;
  if (!s?.current || !S.byId.has(s.current) || P.playing) return hideHandoff();
  const mine = S.state.session?.savedAt || 0;
  const seen = +localStorage.getItem('amber.handoff') || 0;
  if (s.at <= mine + 5000 || s.at <= seen || Date.now() - s.at > 3 * 864e5) return hideHandoff();
  if (P.current === s.current && Math.abs((P.time || 0) - (s.time || 0)) < 15) return hideHandoff();
  handoffSess = s;
  const t = S.byId.get(s.current);
  let el = $('#handoff');
  if (!el) { el = document.createElement('div'); el.id = 'handoff'; document.body.appendChild(el); }
  el.innerHTML = `<div class="ho-art">${trackArt(t)}</div><div class="ho-meta"><div class="ho-k">${icon(phone ? 'laptop' : 'music', 13)} Continue from your ${phone ? 'Mac' : 'iPhone'}</div><div class="ho-t">${esc(t.t)} · ${esc(t.a)}</div></div>
    <button class="ho-play" data-handoff title="Play">${icon('play', 18)}</button><button class="ho-x" data-handoff-x title="Not now">${icon('close', 16)}</button>`;
  requestAnimationFrame(() => el.classList.add('in'));
}
function hideHandoff(dismiss = false) {
  if (dismiss && handoffSess) localStorage.setItem('amber.handoff', String(handoffSess.at));
  const el = $('#handoff'); if (!el) return;
  el.classList.remove('in'); setTimeout(() => { if (!el.classList.contains('in')) el.remove(); }, 400);
  if (dismiss) handoffSess = null;
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(checkHandoff, 1200); });

// ================================================================= phone Now Playing (Spotify-style)
const isPhone = () => document.body.classList.contains('phone');
const CTX_LABEL = { album: 'Album', artist: 'Artist', playlist: 'Playlist', liked: 'Playlist', mix: 'Mix', genre: 'Genre', collection: 'Collection', search: 'Search', downloads: 'Downloads', mac: 'Your Mac', radio: 'Radio', songs: 'Your library', suggest: 'Recommended' };
function fpTopHtml() {
  const c = P.ctx || {};
  const type = c.type || (c.key || '').split(':')[0];
  const id = c.id ?? (c.key || '').split(':').slice(1).join(':');
  const href = { album: `#/album/${id}`, artist: `#/artist/${encodeURIComponent(id)}`, playlist: `#/playlist/${id}`, liked: '#/liked', mix: `#/mix/${id}`, genre: `#/genre/${encodeURIComponent(id)}`, collection: `#/collection/${id}`, downloads: '#/downloads', mac: '#/mac' }[type];
  const name = c.name || ctxNameFor(c.key) || 'Your music';
  return `<button class="cbtn" data-closefull aria-label="Close">${icon('chevronDown', 26)}</button>
    <${href ? `a href="${href}" data-closefull` : 'div'} class="fp-from"><div class="k">Playing from ${esc((CTX_LABEL[type] || 'your library').toLowerCase())}</div><div class="n">${esc(name)}</div></${href ? 'a' : 'div'}>
    <button class="cbtn" data-fpmenu aria-label="More">${icon('more', 24)}</button>`;
}
function npNext() {
  const up = getUpcoming(3);
  if (!up.length) return '<div class="npq-empty">Nothing queued — Amber will keep playing songs like this one.</div>';
  return up.map((x) => { const tr = S.byId.get(x.id); return tr ? `<div class="npq-row" data-npjump="${tr.i}"><div class="cov">${trackArt(tr)}</div><div class="meta"><div class="n1">${esc(tr.t)}</div><div class="n2">${esc(tr.a)}</div></div></div>` : ''; }).join('');
}
const fmtFans = (n) => (n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n));
function fillCards(t) {
  const box = $('#fullplayer .fp-cards'); if (!box || !t) return;
  const al = t.album, ar = S.artistByKey.get(t.ak), info = ar?.info || {}, photo = ar?.photo || ar?.art;
  const plays = S.state.plays?.[t.i] || 0, last = S.state.lastPlayed?.[t.i];
  let first = 0; for (const [id, ts] of S.state.history || []) if (id === t.i) { first = ts; break; }
  const d = (ts) => new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const src = S.state.pins?.includes?.(t.i) ? 'Downloaded to this phone' : S.status.mode === 'ssd' ? 'Playing from your SSD' : S.status.mode === 'cloud' ? 'Streaming from your OneDrive' : 'Playing from this device';
  const story = plays ? `You've played this <b>${plays} time${plays === 1 ? '' : 's'}</b>${first ? ` — first on ${d(first)}` : ''}.` : `First time hearing this one${S.likes.has(t.i) ? '' : ' — tap ♥ if it lands'}.`;
  box.innerHTML = `
    <div class="np-card np-lyr" data-npl="${t.i}" hidden><div class="np-h"><span>Lyrics preview</span><button class="np-pill" data-fplyr>Show lyrics</button></div><div class="npl-win"><div class="npl-lines"></div></div></div>
    ${ar ? `<a class="np-card np-artist" href="#/artist/${encodeURIComponent(ar.key)}" data-closefull>
      <div class="npa-img${photo ? '' : ' none'}" ${photo ? `style="background-image:url(art/${photo}.jpg)"` : ''}><span>About the artist</span></div>
      <div class="npa-body"><div class="npa-row"><div><div class="npa-name">${esc(ar.name)}</div><div class="npa-sub">${info.fans ? `${fmtFans(info.fans)} fans on Deezer · ` : ''}${ar.tracks.length} song${ar.tracks.length === 1 ? '' : 's'} in your library</div></div><span class="np-pill ghost">View artist</span></div>
      ${info.bio ? `<p>${esc(info.bio)}</p>` : ''}</div></a>` : ''}
    <div class="np-card np-queue"><div class="np-h"><span>Next in queue</span><button class="np-link" data-npq>Open queue</button></div><div class="npq-body">${npNext()}</div></div>
    <div class="np-card np-you"><div class="np-h"><span>You &amp; this song</span>${icon('sparkle', 18)}</div>
      <div class="npy-story">${story}${last && plays > 1 ? ` Last played ${d(last)}.` : ''}</div>
      <div class="npy-grid">
        <div><span>Album</span><a href="#/album/${t.al}" data-closefull>${esc(al?.name || '—')}</a></div>
        ${t.y || al?.year ? `<div><span>Year</span>${esc(String(t.y || al?.year))}</div>` : ''}
        ${t.g ? `<div><span>Genre</span>${esc(t.g)}</div>` : ''}
        <div><span>Sound</span>${t.br ? `Original MP3 · ${t.br} kbps` : 'Original MP3'}</div>
      </div>
      <div class="npy-src">${icon(S.status.mode === 'ssd' ? 'drive' : S.status.mode === 'cloud' ? 'cloud' : 'downloaded', 14)} ${src}</div></div>`;
  getLyrics(t).then((res) => {
    const c = $(`#fullplayer .np-lyr[data-npl="${t.i}"]`); if (!c) return;
    const lines = res.synced ? parseLrc(res.synced).filter((l) => l.text) : res.plain ? res.plain.split('\n').filter(Boolean).slice(0, 8).map((text) => ({ t: -1, text })) : null;
    if (!lines?.length) return;
    $('.npl-lines', c).innerHTML = lines.map((l) => `<p>${esc(l.text)}</p>`).join('');
    c.dataset.synced = res.synced ? '1' : ''; c.hidden = false;
    if (pv?.id === t.i) { pv.card = c; pv.cardIdx = -2; tickPreview(); }
  });
}
// the synced line under the cover and the scrolling lyrics card
let pv = null;
function prevFor(t) {
  const ll = $('#fullplayer .fp-lyrline'); if (ll && ll.hidden) ll.innerHTML = '';
  pv = { id: t.i, lines: null, idx: -2, card: null, cardIdx: -2 };
  getLyrics(t).then((res) => {
    if (pv?.id !== t.i) return;
    if (!res.synced) { const l2 = $('#fullplayer .fp-lyrline'); if (l2 && !l2.hidden) { l2.classList.remove('show'); setTimeout(() => { if (!l2.classList.contains('show')) { l2.hidden = true; l2.innerHTML = ''; } }, 360); } return; }
    pv.lines = parseLrc(res.synced).filter((l) => l.text);
    tickPreview();
  });
}
function tickPreview() {
  if (!pv?.lines || !fpOpen) return;
  const now = nowTime() + 0.15;
  let i = -1; for (let k = 0; k < pv.lines.length && pv.lines[k].t <= now; k++) i = k;
  const ll = $('#fullplayer .fp-lyrline');
  if (ll && i !== pv.idx) {
    pv.idx = i;
    const a = pv.lines[i], b = pv.lines[i + 1];
    if (!a && !b) { ll.classList.remove('show'); setTimeout(() => { if (!ll.classList.contains('show')) ll.hidden = true; }, 360); }
    else { if (ll.hidden) { ll.hidden = false; void ll.offsetWidth; } ll.classList.add('show'); ll.innerHTML = `<span class="cur">${a ? esc(a.text) : '♪'}</span>${b ? `<span class="nx">${esc(b.text)}</span>` : ''}`; ll.classList.remove('roll'); void ll.offsetWidth; ll.classList.add('roll'); }
  }
  const c = pv.card;
  if (c?.isConnected && c.dataset.synced && i !== pv.cardIdx) {
    pv.cardIdx = i;
    const ps = $('.npl-lines', c).children;
    for (let k = 0; k < ps.length; k++) ps[k].className = k < i ? 'sung' : k === i ? 'on' : '';
    const target = ps[Math.max(0, i - 1)];
    if (target) $('.npl-lines', c).style.transform = `translateY(${-(i > 0 ? target.offsetTop - ps[0].offsetTop : 0)}px)`;
  }
}

function fpInfo(t) {
  const al = t.album;
  const row = (k, v) => (v ? `<h4>${k}</h4><div>${esc(v)}</div>` : '');
  return `<div class="fp-info">${row('Song', t.t)}${row('Artist', t.a)}${row('Album', al?.name)}${row('Year', t.y || al?.year || '')}${row('Genre', t.g)}${row('Quality', t.br ? `Original MP3 • ${t.br} kbps` : 'Original MP3')}${row('Played', `${S.state.plays[t.i] || 0} time${(S.state.plays[t.i] || 0) === 1 ? '' : 's'}`)}${row('Playing from', P.ctx?.name || '')}</div>`;
}

// ================================================================= player events
let lastTrack = null;
let lastPost = 0;
const postState = () => { lastPost = Date.now(); window.webkit?.messageHandlers?.amber?.postMessage({ type: 'state', playing: P.playing, time: P.time }); };
onPlayer((w) => {
  if (w === 'state' && P.playing && handoffSess) hideHandoff();
  if (w === 'practice') {
    const sl = $('#practice-pop [data-rate]');
    if (sl && document.activeElement === sl) { $('#practice-pop .pp-row b').textContent = P.rate.toFixed(2) + '×'; for (const b of $$('[data-setrate]')) b.classList.toggle('on', +b.dataset.setrate === P.rate); }
    else renderPractice();
    renderPlayer(); for (const bar of $$('#seekbar .track, #fp-seek .track')) { $('.loop-zone', bar)?.remove(); bar.insertAdjacentHTML('afterbegin', loopZone()); } return; }
  if (w === 'sleep') { const el = $('#sleep-left'); const lbl = sleepLabel(); if (el && el.textContent !== lbl) renderPlayer(); else if (!el) renderPlayer(); return; }
  if (w === 'time') { if (isNative && Date.now() - lastPost > 5000) postState(); return updateTime(); }
  if (isNative && (w === 'state' || w === 'track')) postState();
  if (w === 'track' || (w === 'volume' && !dragging)) renderPlayer();
  else if (w === 'state') patchPlayer();
  if (w === 'track' || w === 'queue' || w === 'state') { if (queueOpen) renderQueue(); }
  if (w === 'track' || w === 'state') {
    for (const b of $$('[data-shuffle]')) b.classList.toggle('on', ctxIsCurrent(b.dataset.shuffle) && P.shuffle);
    refreshPlaying();
    if (fpOpen) {
      // redraw whenever the song on screen isn't the one playing (a 'state' signal can arrive before 'track')
      if (P.current !== fpShown) (fpShown ? updateFull() : renderFull());
      else syncFullButtons();
    }
    lastTrack = P.current;
    document.title = P.current && P.playing ? `${S.byId.get(P.current)?.t} • ${S.byId.get(P.current)?.a}` : 'Amber';
    renderSidebarPlaying();
  }
  if (w === 'queue' && fpOpen && fpTab === 'next' && !fpLight) {
    if (isPhone()) { const c = $('#fullplayer .np-queue'), b = c && $('.npq-body', c); if (b) b.innerHTML = c.classList.contains('open') ? queueBody() : npNext(); }
    else { const l = $('.fp-list'); if (l) l.innerHTML = queueBody(); }
  }
  if (w === 'volume' && fpOpen) { const b = $('#fp-vol'); if (b && !dragging) { const v = P.muted ? 0 : P.volume; $('.fill', b).style.width = v * 100 + '%'; $('.knob', b).style.left = v * 100 + '%'; } }
});
function renderSidebarPlaying() {
  for (const r of $$('.side-row[data-ctxrow]')) {
    const on = ctxIsCurrent(r.dataset.ctxrow) && P.playing;
    r.classList.toggle('playing', on);
    const eq = $('.eq', r);
    if (on && !eq) r.insertAdjacentHTML('beforeend', '<span class="eq"><i></i><i></i><i></i><i></i></span>');
    if (!on && eq) eq.remove();
  }
}

on((what) => {
  if (what === 'handoff') checkHandoff();
  if (what === 'likes') { renderPlayer(); for (const b of $$('[data-like]')) { const on = S.likes.has(b.dataset.like); b.classList.toggle('on', on); b.innerHTML = icon(on ? 'heartFill' : 'heart', b.closest('#fullplayer') ? 26 : b.closest('#player') ? 18 : 16); } if (route.name === 'liked') rerender(); else renderSidebar(); }
  if (what === 'playlists') { renderSidebar(); if (route.name === 'playlist' || route.name === 'library') rerender(); }
  if (what === 'pins') { renderSidebar(); if (['album', 'playlist', 'liked', 'downloads', 'mix', 'artist', 'collection'].includes(route.name)) refreshPinButtons(); }
  if (what === 'avail') { if (S.ready) rerender(); }
  if (what === 'status') { renderSourcePill(); if (route.name === 'settings') settingsRefresh(); }
  if (what === 'route') rerender();
  if (what === 'reloadLibrary') { refreshStatus().then(maybeReloadLibrary); }
  if (what === 'hidden') refreshPlaying();
});
function refreshPinButtons() {
  for (const b of $$('[data-pin]')) {
    const ps = pinState(contextIds(b.dataset.pin));
    b.classList.toggle('on', ps !== 'none'); b.classList.toggle('progress', ps === 'progress');
    b.innerHTML = icon(ps === 'none' ? 'download' : 'downloaded', 28);
  }
  for (const row of $$('.trow')) {
    const n2 = $('.n2', row); const has = n2?.querySelector('.i:first-child');
    const done = S.pinsDone.has(row.dataset.id);
    if (n2 && done && !n2.innerHTML.includes('M12 7.5v8')) n2.insertAdjacentHTML('afterbegin', icon('downloaded', 13));
  }
}
function renderSourcePill() {
  const m = S.status.mode;
  const pill = $('#source-pill');
  pill.className = 'source-pill ' + m;
  pill.innerHTML = `<span class="dot"></span>${m === 'ssd' ? 'SSD connected' : m === 'cloud' ? 'Streaming from OneDrive' : 'Offline — this Mac'}`;
  pill.title = m === 'ssd' ? 'Playing original files from your drive' : m === 'cloud' ? 'SSD not connected — streaming original files from OneDrive' : 'No SSD or internet — downloaded & recently played songs only';
}

// ================================================================= global events (delegation)
document.addEventListener('click', async (e) => {
  const el = e.target;
  const a = (sel) => el.closest(sel);
  let x;
  if ((x = a('[data-fab]'))) { e.stopPropagation(); return fabClick(x.dataset.fab); }
  if ((x = a('[data-shuffle]'))) {
    const key = x.dataset.shuffle;
    // Already playing this list → just shuffle (or unshuffle) what comes next; the current song keeps playing.
    if (ctxIsCurrent(key) && P.current) { toggleShuffle(); toast(P.shuffle ? 'Shuffle on — the current song keeps playing' : 'Shuffle off — back to the original order'); return; }
    const r = playCtx(key, { shuffle: true, randomStart: true, start: -1 });
    toast('Shuffle on');
    return r;
  }
  if ((x = a('[data-pin]'))) {
    const ids = contextIds(x.dataset.pin); const ps = pinState(ids);
    await setPinned(ids, ps === 'none');
    toast(ps === 'none' ? `Downloading ${ids.length} song${ids.length === 1 ? '' : 's'} to this Mac` : 'Removed from downloads');
    return;
  }
  if ((x = a('[data-like]'))) { e.stopPropagation(); const rect = x.getBoundingClientRect(); const on = toggleLike(x.dataset.like); likeFx(x, on, rect); if (!document.body.classList.contains('phone')) toast(on ? 'Added to Liked Songs' : 'Removed from Liked Songs'); return; }
  if ((x = a('[data-rowplay]'))) {
    const row = x.closest('.trow'); const l = lists.get(row.dataset.list);
    if (P.current === row.dataset.id) return toggle();
    return playFromList(l, +row.dataset.idx);
  }
  if ((x = a('[data-rowmenu]'))) { const row = x.closest('.trow'); const r = x.getBoundingClientRect(); return openTrackMenu(row, r.left - 200, r.bottom + 4); }
  if ((x = a('.act-btn[data-menu]'))) { e.stopPropagation(); const r = x.getBoundingClientRect(); return ctxMenu(x.dataset.menu, r.left, r.bottom + 6); }
  if ((x = a('[data-savemix]'))) return saveMixAsPlaylist(x.dataset.savemix);
  if ((x = a('[data-genreset]'))) { await setAlbumGenre(x.dataset.album, x.dataset.genreset || null); return V.fillGenres(); }
  if ((x = a('[data-genrechange]'))) { await changeGenrePrompt(x.dataset.genrechange); return V.fillGenres(); }
  if ((x = a('[data-radio-artist]'))) { const ar = S.artistByKey.get(x.dataset.radioArtist); if (ar) goRadio(ar.tracks.slice(0, 25), `${ar.name} Radio`); return; }
  if ((x = a('[data-radio-new]'))) { const r = radioFor(x.dataset.radioNew); if (r) { radios.delete(r.rid); const rid = makeRadio(r.seeds, r.name); startRadio(r.seeds, r.name, rid); if (rid !== r.rid) location.hash = '#/radio/' + encodeURIComponent(rid); else rerender(); toast('New picks'); } return; }
  if ((x = a('[data-rmq]'))) { e.preventDefault(); e.stopPropagation(); S.state.recentSearches = (S.state.recentSearches || []).filter((q) => q !== x.dataset.rmq); saveState(['recentSearches']); render(true); return; }
  if ((x = a('[data-clearq]'))) { S.state.recentSearches = []; saveState(['recentSearches']); render(true); return; }
  if ((x = a('[data-surprise]'))) {
    const btn = $('.surprise-btn'); btn?.classList.remove('roll'); void btn?.offsetWidth; btn?.classList.add('roll');
    const t = surprise(); if (t) toast(`🎲 ${t.t} — ${t.a}`);
    return;
  }
  if ((x = a('[data-albumshuffle]'))) { const k = x.dataset.albumshuffle; return albumShuffle(k === 'music' ? S.albums.filter((al) => al.c === 'music' && al.kind === 'album' && al.tracks.length >= 4) : albumsFor(contextIds(k))); }
  if ((x = a('[data-setrate]'))) { setRate(+x.dataset.setrate); return; }
  if ((x = a('[data-loop]'))) { const w = x.dataset.loop; if (w === 'clear') clearLoop(); else setLoopPoint(w); return; }
  if ((x = a('.stat-song[data-playids]'))) { const ids = x.dataset.playids.split(','); return playList(ids, +x.dataset.start, { type: 'stats', id: 'top', key: 'stats:top', name: 'Your top songs' }); }
  if ((x = a('[data-savetop]'))) { const pl = createPlaylist(`My top songs — ${x.dataset.savetopname}`, x.dataset.savetop.split(',')); toast(`Saved “${pl.name}”`); return go('/playlist/' + pl.id); }
  if ((x = a('[data-unhideall]'))) { toggleHidden([...S.hidden], false); toast('Everything can come up in shuffle again'); return rerender(); }
  if (practiceOpen && !a('#practice-pop')) { practiceOpen = false; renderPractice(); renderPlayer(); if (a('[data-act="practice"]')) return; }
  if ((x = a('[data-act]'))) {
    const act = x.dataset.act;
    if (act === 'practice') { practiceOpen = !practiceOpen; renderPractice(); renderPlayer(); return; }
    if (act === 'sleep') {
      const r = x.getBoundingClientRect();
      const mk = (label, fn) => ({ label, icon: 'moon', action: () => { fn(); renderPlayer(); } });
      return openMenu(r.left - 150, r.top - 330, [
        ...(P.sleep ? [{ label: 'Turn off sleep timer', icon: 'close', action: () => { cancelSleep(); toast('Sleep timer off'); renderPlayer(); } }, '-'] : []),
        ...[5, 15, 30, 45, 60, 90].map((m) => mk(`${m} minutes`, () => { setSleep('time', m); toast(`Music will fade out in ${m} minutes`); })),
        '-',
        mk('End of this song', () => { setSleep('track'); toast('Stopping after this song'); }),
        mk('End of this album', () => { setSleep('album'); toast('Stopping at the end of this album'); }),
      ]);
    }
    if (act === 'toggle') toggle(); else if (act === 'next') { window.__skipDir = 1; next(); } else if (act === 'prev') { window.__skipDir = -1; prev(); }
    else if (act === 'shuffle') { toggleShuffle(); } else if (act === 'repeat') cycleRepeat(); else if (act === 'mute') toggleMute();
    else if (act === 'queue') { queueOpen = !queueOpen; renderQueue(); renderPlayer(); }
    return;
  }
  if ((x = a('[data-fullplayer]'))) return openFull();
  if ((x = a('[data-closefull]'))) { closeFull(); if (x.dataset.go) return go(x.dataset.go); if (x.tagName !== 'A') return; }
  if ((x = a('[data-fptab]'))) return setFpTab(x.dataset.fptab);
  if (a('[data-fplyr]')) return setFpTab(fpTab === 'lyrics' ? 'next' : 'lyrics');
  if (a('[data-fpqueue]')) { if (isPhone()) { if (fpTab === 'lyrics') setFpTab('next'); setTimeout(() => { const c = $('#fullplayer .np-queue'); if (c && !c.classList.contains('open')) $('[data-npq]', c)?.click(); c?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 80); return; } setFpTab('next'); return; }
  if ((x = a('[data-handoff]'))) { const s = handoffSess; hideHandoff(true); if (s) { resumeFrom(s); toast('Picked up where you left off'); } return; }
  if (a('[data-handoff-x]')) return hideHandoff(true);
  if ((x = a('[data-npjump]'))) { const up = getUpcoming(10); const it = up.find((u) => u.id === x.dataset.npjump); if (it) jumpTo(it); return; }
  if (a('[data-npq]')) { const c = $('#fullplayer .np-queue'); if (c) { c.classList.toggle('open'); const b = $('.npq-body', c); if (b) b.innerHTML = c.classList.contains('open') ? queueBody() : npNext(); $('[data-npq]', c).textContent = c.classList.contains('open') ? 'Show less' : 'Open queue'; } return; }
  if ((x = a('.lyrics[data-synced] p[data-t]'))) { lyrUserScroll = 0; seek(+x.dataset.t); if (!P.playing) toggle(); return; }
  if ((x = a('[data-fpmenu]'))) { const r = x.getBoundingClientRect(); return trackMenu([P.current], r.left - 180, r.top - 300); }
  if ((x = a('[data-qx]'))) { e.stopPropagation(); return removeUpcoming(window.__q[+x.dataset.qx]); }
  if ((x = a('[data-qi]'))) return jumpTo(window.__q[+x.dataset.qi]);
  if ((x = a('[data-clearqueue]'))) return clearQueue();
  if ((x = a('[data-scroll]'))) { const row = x.closest('.shelf').querySelector('.row-scroll'); row.scrollBy({ left: +x.dataset.scroll * row.clientWidth * 0.85 }); return; }
  if ((x = a('[data-libchip]'))) { libFilter = libFilter === x.dataset.libchip ? 'all' : x.dataset.libchip; return renderSidebar(); }
  if ((x = a('[data-newplaylist]'))) { const pl = createPlaylist(); go('/playlist/' + pl.id); setTimeout(() => editPlaylist(pl.id), 250); return; }
  if ((x = a('[data-editpl]'))) return editPlaylist(x.dataset.editpl);
  if ((x = a('[data-addto]'))) { addToPlaylist(x.dataset.addto, [x.dataset.tid]); toast('Added to playlist'); return; }
  if ((x = a('[data-refreshsuggest]'))) return rerender();
  if ((x = a('[data-morepop]'))) return V.morePopular(x.dataset.morepop);
  if ((x = a('[data-libsort]'))) { S.state.settings['sort_' + (route.arg || 'albums')] = x.dataset.libsort; saveState(['settings']); const p = new URLSearchParams(route.params); if (p.get('sort') === x.dataset.libsort && route.arg === 'songs') p.set('dir', String(-(+(p.get('dir') || 1)))); else { p.set('sort', x.dataset.libsort); p.delete('dir'); } location.hash = `/library/${route.arg || 'albums'}?${p}`; return; }
  if ((x = a('[data-sort]')) && route.name === 'library') { const p = new URLSearchParams(route.params); const k = x.dataset.sort; if (p.get('sort') === k) p.set('dir', String(-(+(p.get('dir') || 1)))); else { p.set('sort', k); p.delete('dir'); } location.hash = `/library/songs?${p}`; return; }
  if ((x = a('[data-playids]'))) { const ids = window.__songsIds || []; return playList(ids, x.dataset.shuf ? -1 : 0, { type: 'songs', id: 'all', key: 'songs:all', name: 'Songs' }, { shuffle: !!x.dataset.shuf, randomStart: !!x.dataset.shuf }); }
  if ((x = a('[data-cloud]'))) return cloudAction(x.dataset.cloud);
  if ((x = a('[data-toggle]'))) {
    const k = x.dataset.toggle; S.state.settings[k] = !(S.state.settings[k] !== false); saveState(['settings']); x.classList.toggle('on', S.state.settings[k]);
    if (x.dataset.reloadlib != null) { setTimeout(() => refreshStatus().then(maybeReloadLibrary).then(() => V.fillGenres()), 900); toast(S.state.settings[k] ? 'Using genres checked online' : 'Back to your original genre tags'); }
    return;
  }
  if ((x = a('[data-clearcache]'))) { await fetch('/api/cache/clear', { method: 'POST' }); toast('Cache cleared'); refreshStatus(); return; }
  if ((x = a('[data-rescan]'))) { await fetch('/api/scan', { method: 'POST' }); toast(S.status.ssd ? 'Rescanning your SSD and this Mac…' : 'Rescanning this Mac…'); watchScan(); return; }
  if ((x = a('#source-pill'))) return go('/settings');
  if ((x = a('.trow'))) return selectRow(x, e);
  if ((x = a('[data-go]')) && !a('a, button')) return go(x.dataset.go);
});
document.addEventListener('dblclick', (e) => {
  const row = e.target.closest('.trow'); if (!row || e.target.closest('button, a')) return;
  playFromList(lists.get(row.dataset.list), +row.dataset.idx);
});
document.addEventListener('contextmenu', (e) => {
  const row = e.target.closest('.trow');
  if (row) { e.preventDefault(); if (!row.classList.contains('sel')) selectRow(row, {}); return openTrackMenu(row, e.clientX, e.clientY); }
  const m = e.target.closest('[data-menu]');
  if (m) { e.preventDefault(); return ctxMenu(m.dataset.menu, e.clientX, e.clientY); }
  const q = e.target.closest('[data-qi]');
  if (q) { e.preventDefault(); return trackMenu([window.__q[+q.dataset.qi].id], e.clientX, e.clientY); }
  if (!e.target.closest('input, textarea')) e.preventDefault();
});
document.addEventListener('input', (e) => {
  if (e.target.matches('[data-rate]')) { setRate(+e.target.value); return; }
  const el = e.target;
  if (el.id === 'search-input') {
    const q = el.value;
    clearTimeout(window.__st);
    clearTimeout(window.__rq);
    if (q.trim().length >= 2) window.__rq = setTimeout(() => { const v = q.trim(); S.state.recentSearches = [v, ...(S.state.recentSearches || []).filter((x) => x.toLowerCase() !== v.toLowerCase() && !v.toLowerCase().startsWith(x.toLowerCase()))].slice(0, 10); saveState(['recentSearches']); }, 1800);
    window.__st = setTimeout(() => { const only = route.name === 'search' && route.params.get('only'); const h = '/search' + (q ? '?q=' + encodeURIComponent(q) + (only ? '&only=' + encodeURIComponent(only) : '') : ''); if (route.name === 'search') { history.replaceState(null, '', '#' + h); render(true); } else location.hash = h; }, 90);
  }
  if (el.dataset.findin != null) {
    const q = norm(el.value).trim(); let shown = 0;
    for (const row of $$('#view .tracks .trow')) {
      const t = S.byId.get(row.dataset.id); const hay = t ? `${t.q} ${norm(t.album?.name || '')}` : norm(row.textContent);
      const hit = !q || q.split(/\s+/).every((w) => hay.includes(w));
      row.style.display = hit ? '' : 'none'; if (hit) shown++;
    }
    el.closest('.find-in')?.classList.toggle('none', !!q && !shown);
  }
  if (el.dataset.libfilter != null) {
    clearTimeout(window.__lf);
    window.__lf = setTimeout(() => {
      const p = new URLSearchParams(route.params); el.value ? p.set('f', el.value) : p.delete('f');
      history.replaceState(null, '', `#/library/${route.arg || 'albums'}?${p}`); route = parse();
      const pos = el.selectionStart; render(true);
      const ni = document.querySelector('[data-libfilter]'); if (ni) { ni.focus(); ni.setSelectionRange(pos, pos); }
    }, 160);
  }
  if (el.dataset.setting) {
    const k = el.dataset.setting; const v = +el.value; S.state.settings[k] = v; saveState(['settings']);
    const out = $(`[data-out="${k}"]`); if (out) out.textContent = k === 'crossfade' ? (v ? v + ' s' : 'Off') : v + ' GB';
  }
});
$('#search-input').addEventListener('focus', () => { if (route.name !== 'search') go('/search'); });
$('#nav-back').innerHTML = icon('chevronLeft', 18); $('#nav-fwd').innerHTML = icon('chevronRight', 18);
$('#nav-back').onclick = () => history.back(); $('#nav-fwd').onclick = () => history.forward();
$('.search-ico').innerHTML = icon('search', 20);

function playFromList(l, idx) {
  if (!l) return;
  const t = S.byId.get(l.ids[idx]);
  if (!isAvail(t?.i)) return toast('This song isn’t available right now — connect the SSD or go online', 'offline');
  const [type, ...rest] = (l.ctxKey || 'queue:').split(':');
  playList(l.ids, idx, { type, id: rest.join(':'), key: l.ctxKey, name: ctxNameFor(l.ctxKey) });
}
function ctxNameFor(key) {
  const [type, ...rest] = (key || '').split(':'); const id = rest.join(':');
  return { album: () => S.albumById.get(id)?.name, artist: () => S.artistByKey.get(id)?.name, playlist: () => playlist(id)?.name, liked: () => 'Liked Songs', search: () => `“${id}”`, genre: () => id, collection: () => S.collections[id], downloads: () => 'Downloaded', mac: () => 'On This Mac', songs: () => 'Songs', mix: () => mix(id)?.name, suggest: () => 'Recommended' }[type]?.() || '';
}

// selection
let anchor = null;
function selectRow(row, e) {
  const rows = $$(`.trow[data-list="${row.dataset.list}"]`);
  if (e.shiftKey && anchor && anchor.dataset.list === row.dataset.list) {
    const a = +anchor.dataset.idx, b = +row.dataset.idx;
    for (const r of rows) { const i = +r.dataset.idx; r.classList.toggle('sel', i >= Math.min(a, b) && i <= Math.max(a, b)); }
  } else if (e.metaKey || e.ctrlKey) { row.classList.toggle('sel'); anchor = row; }
  else { for (const r of $$('.trow.sel')) r.classList.remove('sel'); row.classList.add('sel'); anchor = row; }
}
function openTrackMenu(row, x, y) {
  const sel = $$('.trow.sel').filter((r) => r.dataset.list === row.dataset.list);
  const ids = sel.length > 1 && sel.includes(row) ? sel.map((r) => r.dataset.id) : [row.dataset.id];
  trackMenu(ids, x, y, { listKey: row.dataset.list, idx: +row.dataset.idx });
}

// drag & drop: songs/albums → sidebar playlists, reorder inside playlists
let dragIds = null, dragFrom = null;
document.addEventListener('dragstart', (e) => {
  const row = e.target.closest('.trow');
  const card = e.target.closest('[data-drag]');
  if (row) {
    const sel = $$('.trow.sel').filter((r) => r.dataset.list === row.dataset.list);
    dragIds = sel.includes(row) && sel.length > 1 ? sel.map((r) => r.dataset.id) : [row.dataset.id];
    const l = lists.get(row.dataset.list); dragFrom = l?.ctxKey?.startsWith('playlist:') ? { pl: l.ctxKey.slice(9), idx: +row.dataset.idx } : null;
  } else if (card) dragIds = contextIds(card.dataset.drag);
  else return;
  e.dataTransfer.effectAllowed = 'copyMove';
  e.dataTransfer.setData('text/plain', `${dragIds.length} song${dragIds.length === 1 ? '' : 's'}`);
  const ghost = document.createElement('div');
  ghost.textContent = dragIds.length === 1 ? (S.byId.get(dragIds[0])?.t || '') : `${dragIds.length} songs`;
  Object.assign(ghost.style, { position: 'fixed', top: '-100px', padding: '8px 14px', background: '#f5f5f7', color: '#000', borderRadius: '8px', font: '600 13px -apple-system' });
  document.body.appendChild(ghost); e.dataTransfer.setDragImage(ghost, 10, 10); setTimeout(() => ghost.remove(), 0);
});
document.addEventListener('dragover', (e) => {
  if (!dragIds) return;
  const t = e.target.closest('[data-drop], .trow');
  if (t?.dataset.drop || (dragFrom && t?.classList.contains('trow'))) { e.preventDefault(); $$('.drop').forEach((x) => x !== t && x.classList.remove('drop')); t.classList.add('drop'); }
});
document.addEventListener('dragleave', (e) => { e.target.closest?.('.drop')?.classList.remove('drop'); });
document.addEventListener('drop', (e) => {
  const t = e.target.closest('[data-drop], .trow');
  $$('.drop').forEach((x) => x.classList.remove('drop'));
  if (!dragIds || !t) return;
  e.preventDefault();
  if (t.dataset.drop) { const n = addToPlaylist(t.dataset.drop, dragIds); toast(n ? `Added to ${playlist(t.dataset.drop)?.name}` : 'Already in that playlist'); }
  else if (dragFrom && t.classList.contains('trow')) { movePlaylistTrack(dragFrom.pl, dragFrom.idx, +t.dataset.idx); }
});
document.addEventListener('dragend', () => { dragIds = null; dragFrom = null; $$('.drop').forEach((x) => x.classList.remove('drop')); });

// keyboard
document.addEventListener('keydown', (e) => {
  const typing = e.target.closest?.('input, textarea');
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') { const fi = $('[data-findin]') || $('[data-libfilter]'); e.preventDefault(); if (fi) { fi.focus(); fi.select(); } else { $('#search-input').focus(); $('#search-input').select(); } return; }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#search-input').focus(); $('#search-input').select(); return; }
  if (e.key === 'Escape') { closeMenu(); if ($('#modal-layer').innerHTML) { $('#modal-layer').innerHTML = ''; return; } if (fpOpen) return closeFull(); if (typing) e.target.blur(); return; }
  if (typing) return;
  if (e.key === ' ') { e.preventDefault(); toggle(); }
  else if (e.key === 'ArrowRight' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); next(); }
  else if (e.key === 'ArrowLeft' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); prev(); }
  else if (e.key === 'ArrowRight') seekBy(10);
  else if (e.key === 'ArrowLeft') seekBy(-10);
  else if (e.key === 'ArrowUp' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); setVolume(P.volume + 0.08); }
  else if (e.key === 'ArrowDown' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); setVolume(P.volume - 0.08); }
  else if (e.key === '/') { e.preventDefault(); $('#search-input').focus(); }
  else if (e.key.toLowerCase() === 'l' && P.current) { const on = toggleLike(P.current); likeFx($$(`#fullplayer [data-like="${P.current}"], #player [data-like="${P.current}"]`).find((b) => b.getBoundingClientRect().width > 0), on); toast(on ? 'Added to Liked Songs' : 'Removed from Liked Songs'); }
  else if (e.key.toLowerCase() === 'q') { queueOpen = !queueOpen; renderQueue(); renderPlayer(); }
  else if (e.key.toLowerCase() === 'f') fpOpen ? closeFull() : openFull();
  else if (e.key.toLowerCase() === 'g') $('[data-surprise]')?.click();
  else if (e.key === '[') setRate(P.rate - 0.05);
  else if (e.key === ']' && !(e.metaKey || e.ctrlKey)) setRate(P.rate + 0.05);
  else if (e.key.toLowerCase() === 'a' && P.current) { if (P.loopA == null || P.loopB != null) { clearLoop(); setLoopPoint('A'); toast('Loop start set — press A again for the end'); } else { setLoopPoint('B'); toast('Looping this part — press A to start a new loop'); } }
  else if (e.key.toLowerCase() === 's') toggleShuffle();
  else if (e.key.toLowerCase() === 'r') cycleRepeat();
  else if ((e.metaKey || e.ctrlKey) && e.key === '[') history.back();
  else if ((e.metaKey || e.ctrlKey) && e.key === ']') history.forward();
});

// scroll: sticky topbar color + virtual list
const wrap = $('#view-wrap');
function onScroll() {
  $('#topbar').classList.toggle('solid', wrap.scrollTop > 40);
  renderVirtual();
}
wrap.addEventListener('scroll', () => requestAnimationFrame(onScroll), { passive: true });
addEventListener('resize', () => renderVirtual(true));

// ================================================================= cloud actions & status polling
async function cloudAction(what) {
  if (what === 'login') {
    const r = await (await fetch('/api/cloud/login', { method: 'POST' })).json();
    toast('Sign in to Microsoft in the browser window that opened');
    pollFast(90);
  } else if (what === 'logout') {
    await fetch('/api/cloud/logout', { method: 'POST' }); toast('OneDrive disconnected');
  } else if (what === 'verify') {
    await fetch('/api/cloud/verify', { method: 'POST' }); toast('Checking your OneDrive…'); pollFast(120);
  }
  refreshStatus();
}
function pollFast(n) { let i = 0; const t = setInterval(() => { refreshStatus(); if (++i > n) clearInterval(t); }, 2000); }
let lastScanAt = 0;
let scanWatch = null;
async function watchScan() {
  if (scanWatch) return; // one watcher at a time
  scanWatch = setInterval(async () => {
    await refreshStatus();
    const sc = S.status.scan || {};
    if (route.name === 'settings') settingsRefresh();
    if (sc.phase === 'done' || sc.phase === 'idle' || sc.phase === 'error' || !S.status.ssd) {
      clearInterval(scanWatch); scanWatch = null;
      if (sc.phase === 'error') toast('The scan stopped — is the SSD still plugged in?', 'offline');
      await maybeReloadLibrary();
    }
  }, 1500);
}
// Settings refreshes itself for status changes, but never while you're dragging a slider or typing
let lastSettingsStatus = '';
function settingsRefresh() {
  const k = JSON.stringify(S.status); if (k === lastSettingsStatus) return; // nothing changed
  if (dragging || document.activeElement?.matches?.('#view input, #view textarea') || document.querySelector('#view input[type=range]:active')) return;
  lastSettingsStatus = k; rerender(true);
}
async function maybeReloadLibrary() {
  const at = S.status.library?.scannedAt ? `${S.status.library.scannedAt}:${S.status.library.rev || 0}` : 0;
  if (at && at !== lastScanAt) {
    const first = !S.ready;
    lastScanAt = at;
    const before = S.tracks.length + ':' + S.albums.length;
    await loadLibrary();
    if (first) { restoreSession(); renderPlayer(); }
    render(true);
    if (!first && before !== S.tracks.length + ':' + S.albums.length) toast('Library updated');
  }
}

// ================================================================= boot
(async function boot() {
  const ls = document.createElement('div'); ls.className = 'loading-screen'; ls.innerHTML = '<div class="logo"></div>'; document.body.appendChild(ls);
  try {
    await Promise.all([loadState(), refreshStatus()]);
    await loadLibrary();
    lastScanAt = S.status.library?.scannedAt ? `${S.status.library.scannedAt}:${S.status.library.rev || 0}` : 0;
    await refreshAvail();
    refreshPins();
  } catch (e) { console.error(e); }
  renderSourcePill();
  restoreSession();
  renderPlayer();
  render();
  setTimeout(checkHandoff, 1500);
  requestAnimationFrame(() => { ls.style.opacity = '0'; setTimeout(() => ls.remove(), 500); });
  setInterval(async () => {
    const prevMode = S.status.mode;
    await refreshStatus();
    if (S.status.mode !== prevMode) {
      const m = S.status.mode;
      toast(m === 'ssd' ? 'SSD connected — playing from your drive' : m === 'cloud' ? 'SSD disconnected — streaming from OneDrive' : 'Offline — playing from this Mac', m === 'offline' ? 'offline' : '');
      renderPlayer();
    }
    const sc = S.status.scan;
    if (sc && sc.phase === 'done') maybeReloadLibrary();
    if (!S.ready && S.status.ssd) watchScan();
  }, 4000);
})();
