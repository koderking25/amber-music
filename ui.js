// Amber — UI toolkit
import { icon } from './icons.js';
import {
  S, esc, hashHue, fmtTime, isAvail, toggleLike, createPlaylist, addToPlaylist, removeFromPlaylist,
  playlist, mix, madeLists, setPinned, pinState, artistKey, emit, toggleHidden,
} from './store.js';
import { P, playList, playNext, addToQueue, toggle, albumShuffle, startRadio, setSleep, cancelSleep, radioFor } from './player.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const go = (path) => { if (location.hash !== '#' + path) location.hash = path; };

// ---------------------------------------------------------------- toasts / modals / menus
export function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.innerHTML = (kind === 'offline' ? icon('offline', 18) : '') + `<span>${esc(msg)}</span>`;
  $('#toasts').appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 260); }, kind === 'offline' ? 4200 : 2600);
}

export function prompt({ title, fields, ok = 'Save' }) {
  return new Promise((resolve) => {
    const layer = $('#modal-layer');
    layer.innerHTML = `<div class="modal-bg"><form class="modal"><h3>${esc(title)}</h3>
      ${fields.map((f, i) => `<label>${esc(f.label)}</label>${f.multiline ? `<textarea rows="3" name="f${i}" placeholder="${esc(f.placeholder || '')}">${esc(f.value || '')}</textarea>` : `<input name="f${i}" value="${esc(f.value || '')}" placeholder="${esc(f.placeholder || '')}">`}`).join('')}
      <div class="row"><button type="button" class="pill-btn" data-x>Cancel</button><button class="pill-btn solid">${esc(ok)}</button></div></form></div>`;
    const form = $('form', layer);
    const close = (v) => { layer.innerHTML = ''; resolve(v); };
    form.onsubmit = (e) => { e.preventDefault(); close(fields.map((_, i) => form[`f${i}`].value.trim())); };
    $('[data-x]', layer).onclick = () => close(null);
    $('.modal-bg', layer).onclick = (e) => { if (e.target.classList.contains('modal-bg')) close(null); };
    setTimeout(() => form.f0?.select(), 30);
  });
}
export function confirmBox(title, text, ok = 'Delete') {
  return new Promise((resolve) => {
    const layer = $('#modal-layer');
    layer.innerHTML = `<div class="modal-bg"><div class="modal"><h3>${esc(title)}</h3><p style="color:var(--text-2)">${esc(text)}</p>
      <div class="row"><button class="pill-btn" data-x>Cancel</button><button class="pill-btn accent" data-ok>${esc(ok)}</button></div></div></div>`;
    const close = (v) => { layer.innerHTML = ''; resolve(v); };
    $('[data-x]', layer).onclick = () => close(false);
    $('[data-ok]', layer).onclick = () => close(true);
  });
}

let menuEl = null;
export function closeMenu() { menuEl?.remove(); menuEl = null; }
export function openMenu(x, y, items) {
  closeMenu();
  menuEl = document.createElement('div');
  menuEl.className = 'menu';
  const render = (list) => {
    menuEl.innerHTML = list.map((it, i) => it === '-' ? '<hr>' : it.header ? `<div class="mh">${esc(it.header)}</div>`
      : it.scroll ? `<div class="scroll">${it.scroll.map((s, j) => `<button data-s="${i}:${j}">${icon(s.icon || 'list', 18)}<span>${esc(s.label)}</span></button>`).join('')}</div>`
      : `<button data-i="${i}">${icon(it.icon || 'more', 18)}<span>${esc(it.label)}</span>${it.sub ? `<span class="sub">${icon('chevronRight', 14)}</span>` : ''}</button>`).join('');
    menuEl.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.s) { const [i, j] = b.dataset.s.split(':').map(Number); closeMenu(); list[i].scroll[j].action(); return; }
      const it = list[+b.dataset.i];
      if (it.sub) { render(it.sub()); return; }
      closeMenu(); it.action?.();
    };
  };
  render(items);
  document.body.appendChild(menuEl);
  const r = menuEl.getBoundingClientRect();
  menuEl.style.left = Math.min(x, innerWidth - r.width - 10) + 'px';
  menuEl.style.top = Math.min(y, innerHeight - r.height - 10) + 'px';
}
addEventListener('mousedown', (e) => { if (menuEl && !menuEl.contains(e.target)) closeMenu(); });
addEventListener('blur', closeMenu);

// ---------------------------------------------------------------- covers & color
const phColors = (seed) => { const h = hashHue(seed); return `linear-gradient(135deg, hsl(${h} 55% 46%), hsl(${(h + 48) % 360} 62% 24%))`; };
const initials = (name) => (name || '?').replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '♪';
export function placeholder(name, seed, small = false) {
  return `<div class="ph${small ? ' sm' : ''}" style="background:${phColors(seed || name)}"><span>${esc(small ? initials(name) : name)}</span></div>`;
}
export function albumArt(al, small = false) {
  if (!al) return placeholder('♪', 'x', true);
  // a folder of mixed downloads: its own picture is just whatever the first file had embedded (often a
  // random YouTube thumbnail), so show four of its songs' real covers instead
  if (al.kind === 'folder' && !al.ao && al.tracks?.length >= 4) {
    const imgs = [];
    for (const id of al.tracks) { const t = S.byId.get(id); if (t?.ta && !imgs.includes(t.img)) { imgs.push(t.img); if (imgs.length === 4) break; } }
    if (imgs.length === 4) return `<div class="collage">${imgs.map((im) => `<img src="art/${im}_s.jpg" loading="lazy" decoding="async" alt="">`).join('')}</div>`;
  }
  return al.art ? `<img src="art/${al.img || al.id}${small ? '_s' : ''}.jpg" loading="lazy" decoding="async" alt="">` : placeholder(al.name, al.id, small);
}
export const trackArt = (t, small = true) => (t?.ta ? `<img src="art/${t.img}${small ? '_s' : ''}.jpg" loading="lazy" decoding="async" alt="">` : albumArt(t?.album, small));
export function artistArt(ar, small = false) {
  const im = ar?.photo || ar?.art;
  return im ? `<img src="art/${im}${small ? '_s' : ''}.jpg" loading="lazy" decoding="async" alt="">` : placeholder(ar?.name || '?', ar?.key, true);
}
export function collageArt(ids, seed, small = false, label = '') {
  const albums = []; const seen = new Set();
  for (const id of ids) {
    const t = S.byId.get(id), al = t?.album;
    if (t?.ta) { if (!seen.has(t.img)) { seen.add(t.img); albums.push({ song: t }); } }
    else if (al && al.art && !(al.kind === 'folder' && !al.ao) && !seen.has(al.id)) { seen.add(al.id); albums.push(al); }
    if (albums.length === 4) break;
  }
  if (albums.length >= 4) return `<div class="collage">${albums.map((a) => a.song ? trackArt(a.song, true) : albumArt(a, true)).join('')}</div>`;
  if (albums.length) return albums[0].song ? trackArt(albums[0].song, small) : albumArt(albums[0], small);
  return `<div class="ph${small ? ' sm' : ''}" style="background:${phColors(seed)}">${icon('music', small ? 20 : 54)}</div>`;
}
export function mixArt(m) {
  if (m.style === 'thisis') {
    // four album covers from the top songs, fanned out, like Spotify's
    const arts = [...new Set(m.tracks.map((id) => S.byId.get(id)?.album).filter((a) => a?.art).map((a) => a.img))].slice(0, 4);
    const name = m.name.replace(/^This Is /, '');
    return `<div class="mix-cover thisis" style="--c:${m.color}"><div class="fan">${arts.map((id, i) => `<img src="art/${id}_s.jpg" style="--i:${i};--n:${arts.length}" loading="lazy" alt="">`).join('')}</div><div class="ti-top">THIS IS</div><div class="lbl">${esc(name)}</div></div>`;
  }
  const t = m.tracks.map((id) => S.byId.get(id)).find((x) => x?.img);
  return `<div class="mix-cover" style="--c:${m.color}">${t ? `<img class="bgimg" src="art/${t.img}.jpg" loading="lazy" alt="">` : ''}<div class="kind">${esc(m.kind)}</div><div class="lbl">${esc(m.name)}</div><div class="bar"></div></div>`;
}
export function likedArt(small = false) {
  return `<div class="icon-tile" style="width:100%;height:100%;background:linear-gradient(135deg,#ffb23f,#ff5f6d 55%,#7b2ff7)">${icon('heartFill', small ? 18 : 64)}</div>`;
}
export const COLL_META = {
  music: { icon: 'disc', grad: 'linear-gradient(135deg,#ffb23f,#ff6a3d)' },
  creations: { icon: 'star', grad: 'linear-gradient(135deg,#ff5f9e,#7b2ff7)' },
  shows: { icon: 'radio', grad: 'linear-gradient(135deg,#21d4fd,#2152ff)' },
  sounds: { icon: 'wave', grad: 'linear-gradient(135deg,#2bd2a3,#0a7a5c)' },
  comedy: { icon: 'smile', grad: 'linear-gradient(135deg,#ffd54a,#ff8f1f)' },
  spiritual: { icon: 'moon', grad: 'linear-gradient(135deg,#3ea87a,#0f3d38)' },
  kids: { icon: 'baby', grad: 'linear-gradient(135deg,#7ee8fa,#ee6fb8)' },
};
export function collArt(key, small = false) {
  const m = COLL_META[key] || COLL_META.music;
  return `<div class="icon-tile" style="width:100%;height:100%;background:${m.grad}">${icon(m.icon, small ? 20 : 64)}</div>`;
}

const colorCache = new Map();
export function artColor(albumId) {
  if (!albumId) return Promise.resolve(null);
  if (colorCache.has(albumId)) return colorCache.get(albumId);
  const p = new Promise((resolve) => {
    const al = S.albumById.get(albumId);
    if (!al?.art) { const h = hashHue(al?.id || albumId); return resolve(`hsl(${h} 45% 32%)`); }
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = c.height = 24;
        const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, 24, 24);
        const d = x.getImageData(0, 0, 24, 24).data;
        let r = 0, g = 0, b = 0, w = 0;
        for (let i = 0; i < d.length; i += 4) {
          const R = d[i], G = d[i + 1], B = d[i + 2];
          const mx = Math.max(R, G, B), mn = Math.min(R, G, B);
          const sat = mx ? (mx - mn) / mx : 0; const lum = (mx + mn) / 510;
          const wt = 0.15 + sat * sat * 3 * (lum > 0.08 && lum < 0.92 ? 1 : 0.15);
          r += R * wt; g += G * wt; b += B * wt; w += wt;
        }
        r /= w; g /= w; b /= w;
        // normalise lightness into a rich, dark-ish header tone
        const [h, s, l] = rgbToHsl(r, g, b);
        resolve(`hsl(${Math.round(h)} ${Math.round(Math.min(78, s * 100 + 10))}% ${Math.round(Math.max(22, Math.min(40, l * 100)))}%)`);
      } catch { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = `art/${albumId}_s.jpg`;
  });
  colorCache.set(albumId, p);
  return p;
}
function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0, s = 0; const l = (mx + mn) / 2;
  if (mx !== mn) {
    const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60;
  }
  return [h, s, l];
}

// ---------------------------------------------------------------- contexts (what a play button plays)
// start a radio and take you to its page (closing Now Playing if it's open)
export function goRadio(seedIds, name) {
  const rid = startRadio(seedIds, name);
  if (!rid) return;
  if (document.body.classList.contains('fp-on')) document.querySelector('#fullplayer [data-closefull]')?.click();
  location.hash = '#/radio/' + encodeURIComponent(rid);
}
export function radioArt(r) {
  const t = S.byId.get(r.seed), img = t?.ta ? t.img : t?.album?.art ? (t.album.img || t.album.id) : null;
  const hue = [...(r.seed || 'x')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  return `<div class="mix-cover radio" style="--c:hsl(${hue} 45% 32%)">${img ? `<img class="bgimg" src="art/${img}.jpg" loading="lazy" alt="">` : ''}<div class="kind">${icon('radio', 14)} Radio</div><div class="lbl">${esc(r.name.replace(/ Radio$/, ''))}</div><div class="bar"></div></div>`;
}
export function contextIds(key) {
  const [type, ...rest] = key.split(':'); const id = rest.join(':');
  switch (type) {
    case 'album': return S.albumById.get(id)?.tracks || [];
    case 'artist': { const a = S.artistByKey.get(id); return a ? artistOrder(a) : []; }
    case 'playlist': return playlist(id)?.tracks || [];
    case 'liked': return [...S.likes].reverse();
    case 'mix': return mix(id)?.tracks || [];
    case 'genre': return S.genres.find((g) => g.name === id)?.tracks || [];
    case 'collection': return S.albums.filter((a) => a.c === id).sort((a, b) => a.name.localeCompare(b.name)).flatMap((a) => a.tracks);
    case 'downloads': return [...S.pins];
    case 'songs': return S.tracks.filter((t) => t.c === 'music').map((t) => t.i);
    case 'mac': return S.albums.filter((a) => a.mac).flatMap((a) => a.tracks);
    case 'track': return [id];
    case 'radio': return radioFor(id)?.ids || [];
    default: return [];
  }
}
export function contextName(key) {
  const [type, ...rest] = key.split(':'); const id = rest.join(':');
  switch (type) {
    case 'album': return S.albumById.get(id)?.name;
    case 'artist': return S.artistByKey.get(id)?.name;
    case 'playlist': return playlist(id)?.name;
    case 'liked': return 'Liked Songs';
    case 'mix': return mix(id)?.name;
    case 'genre': return id;
    case 'collection': return S.collections[id];
    case 'downloads': return 'Downloaded';
    case 'mac': return 'On This Mac';
    case 'radio': return radioFor(id)?.name || 'Radio';
    default: return '';
  }
}
export function artistOrder(a) {
  const plays = S.state.plays;
  const own = a.own.flatMap((al) => al.tracks.filter((id) => artistKey(S.byId.get(id)?.a) === a.key));
  const rest = a.tracks.filter((id) => !own.includes(id));
  return [...own, ...rest].sort((x, y) => (plays[y] || 0) - (plays[x] || 0));
}
export function playCtx(key, opts = {}) {
  const ids = opts.ids || contextIds(key);
  const [type, ...rest] = key.split(':');
  const shuf = opts.shuffle ?? P.shuffle;
  playList(ids, opts.start ?? (shuf ? -1 : 0), { type, id: rest.join(':'), key, name: contextName(key) }, shuf && opts.start == null ? { randomStart: true, ...opts } : opts);
}
export const ctxIsCurrent = (key) => P.ctx?.key === key;
export function fabClick(key, opts = {}) {
  if (ctxIsCurrent(key) && P.current) toggle(); else playCtx(key, opts);
}
export const fab = (key, size = 22) => `<button class="play-fab" data-fab="${esc(key)}" title="Play">${icon(ctxIsCurrent(key) && P.playing ? 'pause' : 'play', size)}</button>`;

// ---------------------------------------------------------------- cards
export function albumCard(al, sub) {
  const ids = al.tracks;
  return `<div class="card" data-go="/album/${al.id}" data-menu="album:${al.id}" draggable="true" data-drag="album:${al.id}">
    <div class="art">${albumArt(al)}${fab('album:' + al.id)}${pinState(ids) === 'done' ? `<span class="badge-dl">${icon('downloaded', 18)}</span>` : ''}</div>
    <div class="t">${esc(al.name)}</div><div class="s">${esc(sub ?? `${al.year ? al.year + ' • ' : ''}${al.artist}`)}</div></div>`;
}
export function artistCard(ar) {
  return `<div class="card round" data-go="/artist/${encodeURIComponent(ar.key)}" data-menu="artist:${esc(ar.key)}">
    <div class="art">${artistArt(ar)}${fab('artist:' + ar.key)}</div><div class="t">${esc(ar.name)}</div><div class="s">Artist</div></div>`;
}
export function mixCard(m) {
  return `<div class="card" data-go="/mix/${m.id}"><div class="art">${mixArt(m)}${fab('mix:' + m.id)}</div><div class="t">${esc(m.name)}</div><div class="s">${esc(m.desc)}</div></div>`;
}
export function playlistCard(pl) {
  return `<div class="card" data-go="/playlist/${pl.id}" data-menu="playlist:${pl.id}"><div class="art">${collageArt(pl.tracks, pl.id)}${fab('playlist:' + pl.id)}</div><div class="t">${esc(pl.name)}</div><div class="s">Playlist • ${pl.tracks.length} songs</div></div>`;
}
export function collCard(key, count) {
  return `<div class="card" data-go="/collection/${key}"><div class="art">${collArt(key)}${fab('collection:' + key)}</div><div class="t">${esc(S.collections[key])}</div><div class="s">${count} items</div></div>`;
}
export function shelf(title, inner, { more, sub, id } = {}) {
  return `<section class="shelf pad">
    <div class="shelf-head"><div>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}<h2 class="h2">${esc(title)}</h2></div>
    <div style="display:flex;gap:14px;align-items:center">${more ? `<a class="more" href="#${more}">Show all</a>` : ''}
    <div class="shelf-nav"><button data-scroll="-1">${icon('chevronLeft', 16)}</button><button data-scroll="1">${icon('chevronRight', 16)}</button></div></div></div>
    <div class="row-scroll"${id ? ` id="${id}"` : ''}>${inner}</div></section>`;
}

// ---------------------------------------------------------------- track rows
export const lists = new Map();
let listSeq = 0;
export function registerList(ids, ctxKey, extra = {}) {
  const key = 'l' + (++listSeq);
  lists.set(key, { ids, ctxKey, ...extra });
  return key;
}

const eqHtml = () => `<span class="eq${P.playing ? '' : ' paused'}"><i></i><i></i><i></i><i></i></span>`;
export function trackRow(t, i, listKey, { mode = 'full', num, showArt = true, albumArtist } = {}) {
  if (!t) return '';
  const playing = P.current === t.i;
  const avail = isAvail(t.i);
  const liked = S.likes.has(t.i);
  const dl = S.pinsDone.has(t.i);
  const showArtist = mode !== 'album' || (albumArtist && t.a !== albumArtist && t.pa !== albumArtist);
  const artistLink = `<a href="#/artist/${encodeURIComponent(t.ak)}">${esc(t.a)}</a>`;
  return `<div class="trow${playing ? ' playing' : ''}${avail ? '' : ' unavail'}" data-id="${t.i}" data-list="${listKey}" data-idx="${i}"${num != null ? ` data-num="${num}"` : ''} draggable="true" style="${mode === 'virtual' ? `top:${i * 56}px` : ''}" ${avail ? '' : 'title="Not available right now — connect the SSD or go online"'}>
    <div class="num"><span class="n">${playing ? eqHtml() : (num ?? i + 1)}</span><button class="pbtn" data-rowplay>${icon(playing && P.playing ? 'pause' : 'play', 16)}</button></div>
    <div class="ti">${showArt && mode !== 'album' ? `<div class="cov">${trackArt(t)}</div>` : ''}<div class="tt"><div class="n1">${esc(t.t)}</div>${showArtist || dl ? `<div class="n2">${dl ? icon('downloaded', 13) : ''}${showArtist ? artistLink : ''}</div>` : ''}</div></div>
    ${mode === 'full' || mode === 'virtual' ? `<div class="cell"><a href="#/album/${t.al}">${esc(t.album?.name || '')}</a></div><div class="cell">${t.g ? esc(t.g) : t.y || ''}</div>` : ''}
    ${mode === 'noalbum' ? `<div class="cell"><a href="#/album/${t.al}">${esc(t.album?.name || '')}</a></div>` : ''}
    <div class="end"><button class="heart${liked ? ' on' : ''}" data-like="${t.i}" title="${liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}">${icon(liked ? 'heartFill' : 'heart', 16)}</button><span>${fmtTime(t.du)}</span><button class="more" data-rowmenu>${icon('more', 16)}</button></div>
  </div>`;
}
export function trackHead(mode = 'full', sort) {
  const s = (k, label) => sort ? `<div class="sortable${sort.key === k ? ' sorted' : ''}" data-sort="${k}">${label}${sort.key === k ? icon(sort.dir > 0 ? 'chevronDown' : 'chevronDown', 12, sort.dir > 0 ? '' : 'flip') : ''}</div>` : `<div>${label}</div>`;
  if (mode === 'album') return `<div class="thead"><div style="text-align:right">#</div>${s('t', 'Title')}<div style="text-align:right">${icon('clock', 16)}</div></div>`;
  if (mode === 'noalbum') return `<div class="thead"><div style="text-align:right">#</div>${s('t', 'Title')}${s('al', 'Album')}<div style="display:flex;justify-content:flex-end">${icon('clock', 16)}</div></div>`;
  return `<div class="thead"><div style="text-align:right">#</div>${s('t', 'Title')}${s('al', 'Album')}${s('g', 'Genre')}<div style="display:flex;justify-content:flex-end" data-sort="du" class="${sort ? 'sortable' : ''}">${icon('clock', 16)}</div></div>`;
}
export function trackList(ids, ctxKey, opts = {}) {
  const key = registerList(ids, ctxKey, opts);
  const mode = opts.mode || 'full';
  const rows = ids.map((id, i) => trackRow(S.byId.get(id), i, key, opts)).join('');
  return `<div class="tracks ${mode === 'album' ? 'album' : mode === 'noalbum' ? 'no-album' : ''}">${opts.head === false ? '' : trackHead(mode)}${rows}</div>`;
}

// Virtualized list for huge sets (all songs, genres…)
let activeV = null;
export function virtualList(ids, ctxKey, opts = {}) {
  const key = registerList(ids, ctxKey, opts);
  activeV = { key, ids, opts, last: '' };
  return `<div class="tracks">${opts.head === false ? '' : trackHead('full', opts.sort)}<div class="vlist" data-vlist="${key}" style="height:${ids.length * 56}px"></div></div>`;
}
export function renderVirtual(force = false) {
  if (!activeV) return;
  const el = document.querySelector(`[data-vlist="${activeV.key}"]`);
  if (!el) { activeV = null; return; }
  const wrap = $('#view-wrap');
  const top = el.getBoundingClientRect().top - wrap.getBoundingClientRect().top;
  const start = Math.max(0, Math.floor(-top / 56) - 12);
  const end = Math.min(activeV.ids.length, Math.ceil((-top + wrap.clientHeight) / 56) + 12);
  const sig = `${start}-${end}`;
  if (!force && sig === activeV.last) return;
  activeV.last = sig;
  let h = '';
  for (let i = start; i < end; i++) h += trackRow(S.byId.get(activeV.ids[i]), i, activeV.key, { mode: 'virtual' });
  el.innerHTML = h;
}
export const clearVirtual = () => { activeV = null; };

// Update "now playing" indicators without re-rendering pages
export function refreshPlaying() {
  for (const row of $$('.trow')) {
    const on = row.dataset.id === P.current;
    if (on !== row.classList.contains('playing') || on) {
      row.classList.toggle('playing', on);
      const n = $('.num .n', row);
      if (n) n.innerHTML = on ? eqHtml() : (row.dataset.num || (+row.dataset.idx + 1));
      const pb = $('.pbtn', row); if (pb) pb.innerHTML = icon(on && P.playing ? 'pause' : 'play', 16);
    }
  }
  for (const b of $$('[data-fab]')) {
    const on = ctxIsCurrent(b.dataset.fab) && P.playing;
    b.classList.toggle('is-playing', on);
    b.innerHTML = icon(on ? 'pause' : 'play', b.closest('.actions') ? 24 : b.closest('.qtile') ? 16 : 22);
    b.closest('.card, .qtile')?.classList.toggle('playing', on);
  }
  for (const r of $$('[data-ctxrow]')) r.classList.toggle('playing', ctxIsCurrent(r.dataset.ctxrow));
}

// ---------------------------------------------------------------- context menus
export function trackMenu(ids, x, y, { listKey, idx } = {}) {
  const t = S.byId.get(ids[0]);
  const list = listKey ? lists.get(listKey) : null;
  const inPlaylist = list?.ctxKey?.startsWith('playlist:') ? list.ctxKey.slice(9) : null;
  const allLiked = ids.every((id) => S.likes.has(id));
  const allPinned = ids.every((id) => S.pins.has(id));
  const items = [
    { label: 'Play next', icon: 'queue', action: () => { playNext(ids); toast(ids.length > 1 ? `${ids.length} songs will play next` : 'Playing next'); } },
    { label: 'Add to queue', icon: 'list', action: () => { addToQueue(ids); toast(ids.length > 1 ? `Added ${ids.length} songs to queue` : 'Added to queue'); } },
    { label: ids.length > 1 ? 'Start radio from these' : 'Start song radio', icon: 'radio', action: () => goRadio(ids, ids.length > 1 ? 'Your Radio' : null) },
    '-',
    { label: 'Add to playlist', icon: 'plus', sub: () => playlistSub(ids) },
    { label: allLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs', icon: allLiked ? 'heartFill' : 'heart', action: () => { for (const id of ids) if (S.likes.has(id) === allLiked) toggleLike(id); toast(allLiked ? 'Removed from Liked Songs' : 'Added to Liked Songs'); } },
    { label: allPinned ? 'Remove download' : 'Download to Mac', icon: allPinned ? 'downloaded' : 'download', action: () => { setPinned(ids, !allPinned); toast(allPinned ? 'Removed from downloads' : 'Downloading for offline listening'); } },
  ];
  const allHidden = ids.every((id) => S.hidden.has(id));
  items.push({ label: allHidden ? 'Allow in shuffle & mixes' : 'Hide from shuffle & mixes', icon: 'eyeOff', action: () => { toggleHidden(ids, !allHidden); toast(allHidden ? 'Will come up in shuffle again' : `Won't come up in shuffle, Surprise Me or mixes`); } });
  if (inPlaylist && idx != null && ids.length === 1) items.push({ label: 'Remove from this playlist', icon: 'trash', action: () => { removeFromPlaylist(inPlaylist, idx); emit('route'); } });
  if (t && ids.length === 1) {
    items.push('-');
    if (S.artistByKey.has(t.ak)) items.push({ label: 'Go to artist', icon: 'user', action: () => go('/artist/' + encodeURIComponent(t.ak)) });
    items.push({ label: 'Go to album', icon: 'disc', action: () => go('/album/' + t.al) });
    items.push({ label: 'Song info', icon: 'sparkle', action: () => songInfo(t) });
    if (window.AmberPhone && t.i === P.current) items.push({ label: P.sleep ? 'Sleep timer (on)' : 'Sleep timer', icon: 'moon', sub: () => [
      ...[15, 30, 45, 60].map((m) => ({ label: `${m} minutes`, action: () => { setSleep('time', m); toast(`Music stops in ${m} minutes`); } })),
      { label: 'End of this song', action: () => { setSleep('track'); toast('Music stops after this song'); } },
      { label: 'End of this album', action: () => { setSleep('album'); toast('Music stops after this album'); } },
      ...(P.sleep ? [{ label: 'Turn off', action: () => { cancelSleep(); toast('Sleep timer off'); } }] : []),
    ] });
    const pls = S.state.playlists.filter((p) => p.tracks.includes(t.i));
    if (pls.length) items.push({ label: `In ${pls.length} playlist${pls.length > 1 ? 's' : ''}`, icon: 'list', sub: () => pls.map((p) => ({ label: p.name, icon: 'music', action: () => go('/playlist/' + p.id) })) });
  }
  openMenu(x, y, items);
}
function playlistSub(ids) {
  return [
    { label: 'New playlist', icon: 'plus', action: async () => {
      const r = await prompt({ title: 'New playlist', fields: [{ label: 'Name', value: '', placeholder: 'My playlist' }], ok: 'Create' });
      if (r) { const pl = createPlaylist(r[0] || undefined, ids); toast(`Added to ${pl.name}`); }
    } },
    ...(S.state.playlists.length ? ['-', { scroll: S.state.playlists.map((pl) => ({ label: pl.name, icon: 'music', action: () => { const n = addToPlaylist(pl.id, ids); toast(n ? `Added to ${pl.name}` : `Already in ${pl.name}`); } })) }] : []),
  ];
}
const madeIds = () => new Set(madeLists().map((m) => m.id));
export function ctxMenu(key, x, y) {
  const [type, ...rest] = key.split(':'); const id = rest.join(':');
  const ids = contextIds(key);
  const pinned = pinState(ids) !== 'none';
  const items = [
    { label: 'Play', icon: 'play', action: () => playCtx(key) },
    { label: 'Shuffle', icon: 'shuffle', action: () => playCtx(key, { shuffle: true, randomStart: true, start: -1 }) },
    ...(['artist', 'album', 'playlist', 'liked', 'mix'].includes(type) && ids.length ? [{ label: type === 'artist' ? 'Start artist radio' : 'Start radio', icon: 'radio', action: () => goRadio(ids.slice(0, 25), `${contextName(key)} Radio`) }] : []),
    ...(['artist', 'genre', 'collection', 'songs'].includes(type) ? [{ label: 'Album shuffle', icon: 'albums', action: () => albumShuffle(albumsFor(ids), 'Album Shuffle') }] : []),
    { label: 'Play next', icon: 'queue', action: () => { playNext(ids); toast('Playing next'); } },
    { label: 'Add to queue', icon: 'list', action: () => { addToQueue(ids); toast(`Added ${ids.length} songs to queue`); } },
    '-',
    { label: 'Add to playlist', icon: 'plus', sub: () => playlistSub(ids) },
    { label: pinned ? 'Remove download' : 'Download to Mac', icon: pinned ? 'downloaded' : 'download', action: () => { setPinned(ids, !pinned); toast(pinned ? 'Removed from downloads' : `Downloading ${ids.length} songs`); } },
  ];
  if (type === 'album') {
    const al = S.albumById.get(id);
    if (al && S.artistByKey.has(al.ak)) items.push('-', { label: 'Go to artist', icon: 'user', action: () => go('/artist/' + encodeURIComponent(al.ak)) });
  }
  if (type === 'album' && !window.AmberPhone) items.push({ label: 'Change genre…', icon: 'grid', action: () => changeGenrePrompt(id) });
  if (type === 'mix') {
    items.push('-', { label: 'Save as playlist', icon: 'plus', action: () => saveMixAsPlaylist(id) });
    if (!mix(id)?.live && !madeIds().has(id)) items.push({ label: 'Refresh mix (new songs)', icon: 'shuffle', action: async () => { const { refreshMix } = await import('./store.js'); refreshMix(id); toast('New songs picked for this mix'); if (location.hash.includes('/mix/' + id)) dispatchEvent(new HashChangeEvent('hashchange')); } });
  }
  if (type === 'playlist') items.push('-', { label: 'Rename', icon: 'edit', action: () => editPlaylist(id) }, { label: 'Delete playlist', icon: 'trash', action: () => removePlaylist(id) });
  openMenu(x, y, items);
}
export async function editPlaylist(id) {
  const pl = playlist(id); if (!pl) return;
  const r = await prompt({ title: 'Edit details', fields: [{ label: 'Name', value: pl.name }, { label: 'Description', value: pl.desc, multiline: true, placeholder: 'Add an optional description' }] });
  if (r) { const { renamePlaylist } = await import('./store.js'); renamePlaylist(id, r[0] || pl.name, r[1]); }
}
export async function removePlaylist(id) {
  const pl = playlist(id); if (!pl) return;
  if (await confirmBox('Delete playlist?', `This will delete “${pl.name}”. Your songs stay in your library.`)) {
    const { deletePlaylist } = await import('./store.js'); deletePlaylist(id);
    if (location.hash.includes(id)) go('/home');
    toast('Playlist deleted');
  }
}
export function songInfo(t) {
  const layer = $('#modal-layer');
  const row = (k, v) => v ? `<div style="display:flex;gap:16px;padding:6px 0;border-top:1px solid var(--line)"><span style="width:110px;color:var(--text-2)">${k}</span><span style="flex:1;word-break:break-word">${esc(v)}</span></div>` : '';
  layer.innerHTML = `<div class="modal-bg"><div class="modal"><div style="display:flex;gap:16px;align-items:center;margin-bottom:16px"><div style="width:84px;height:84px;border-radius:8px;overflow:hidden;flex:none">${albumArt(t.album)}</div><div><h3 style="margin:0">${esc(t.t)}</h3><div style="color:var(--text-2)">${esc(t.a)}</div></div></div>
    ${row('Album', t.album?.name)}${row('Album artist', t.album?.artist)}${row('Track', t.n ? `${t.n}${t.d ? ` (disc ${t.d})` : ''}` : '')}${row('Year', t.y || '')}${row('Genre', t.g0 != null && t.g0 !== t.g ? `${t.g} (your tag said “${t.g0 || 'none'}”; ${t.album?.gwhy || 'checked online'})` : t.g)}${row('Duration', fmtTime(t.du))}${row('Quality', t.br ? `MP3 • ${t.br} kbps (original file)` : 'MP3 (original file)')}${row('Collection', S.collections[t.c])}${row('Plays', String(S.state.plays[t.i] || 0))}${row('Where it lives', t.mac ? `On this Mac — ${t.loc || ''}${t.ic ? ' (in iCloud Drive: needs internet the first time it plays)' : ''}` : t.mp ? `Your SSD, with a copy on this Mac (${t.loc}) — plays without the SSD` : t.od ? 'Your SSD and OneDrive' : 'Only on your SSD')}${row('Offline', t.mac || t.mp ? 'Always — it’s on this Mac' : S.pinsDone.has(t.i) ? 'Downloaded to this Mac' : 'Streams from SSD / OneDrive')}
    <div class="row"><button class="pill-btn solid" data-x>Done</button></div></div></div>`;
  $('[data-x]', layer).onclick = () => { layer.innerHTML = ''; };
  $('.modal-bg', layer).onclick = (e) => { if (e.target.classList.contains('modal-bg')) layer.innerHTML = ''; };
}

export const albumsFor = (ids) => [...new Set(ids.map((id) => S.byId.get(id)?.al))].map((id) => S.albumById.get(id)).filter(Boolean);

// Freeze today's mix: same songs, same order, as a normal playlist that never reshuffles.
export function saveMixAsPlaylist(id) {
  const m = mix(id); if (!m) return;
  const tag = id + '@' + ((S.state.mixGen || {})[id] || 0);
  const existing = S.state.playlists.find((p) => p.fromMix === tag);
  if (existing) { toast(`Already saved as “${existing.name}”`); return go('/playlist/' + existing.id); }
  const date = new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const pl = createPlaylist(`${m.name} — ${date}`, [...m.tracks]);
  pl.fromMix = tag;
  pl.desc = `Saved from ${m.name} on ${date}. ${m.desc || ''}`.trim();
  emit('playlists'); import('./store.js').then(({ saveState }) => saveState(['playlists']));
  toast(`Saved “${pl.name}” — ${pl.tracks.length} songs, same order`);
  go('/playlist/' + pl.id);
}

// ---------------------------------------------------------------- genres (overlay; files are never changed)
export async function setAlbumGenre(albumId, genre) {
  await fetch('/api/genres/override', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ album: albumId, genre }) });
  emit('reloadLibrary');
}
export async function changeGenrePrompt(albumId) {
  const al = S.albumById.get(albumId); if (!al) return;
  const r = await prompt({ title: `Genre for “${al.name}”`, fields: [{ label: 'Genre', value: al.genre || '', placeholder: S.genres.slice(0, 6).map((g) => g.name).join(', ') }], ok: 'Save' });
  if (!r) return;
  const g = (r[0] || '').trim();
  if (!g) return;
  await setAlbumGenre(albumId, g === (al.genre0 ?? al.genre) && al.genre0 != null ? 'original' : g);
  toast(`“${al.name}” is now ${g}`);
}


// ================================================================= the like animation
// A little magic: the heart pops, a warm ring blooms out and sparkles scatter — all drawn in a layer
// above the page with the Web Animations API, so it never jank-ifies scrolling or gets cut off.
export function likeFx(btn, on, rect) {
  // the tapped button may have just been redrawn (player bar, Now Playing), so find the live one by id at the same spot
  const id = btn?.dataset?.like; rect ||= btn?.getBoundingClientRect();
  if (id && (!btn.isConnected)) {
    let best = null, bd = 1e9;
    for (const b of document.querySelectorAll(`[data-like="${CSS.escape(id)}"]`)) { const r = b.getBoundingClientRect(); if (!r.width) continue; const dd = Math.hypot(r.left - rect.left, r.top - rect.top); if (dd < bd) { bd = dd; best = b; } }
    if (best) { btn = best; rect = best.getBoundingClientRect(); }
  }
  if (!rect || !rect.width) return;
  if (btn?.isConnected) { btn.classList.remove('pop', 'unpop'); void btn.offsetWidth; btn.classList.add(on ? 'pop' : 'unpop'); setTimeout(() => btn.classList.remove('pop', 'unpop'), 800); }
  if (!on) return;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  try { navigator.vibrate?.(10); } catch {}
  const r = rect, cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const size = Math.max(26, Math.min(r.width, r.height));
  const layer = document.createElement('div'); layer.className = 'fx-layer';
  layer.style.cssText = `left:${cx}px;top:${cy}px`;
  // a warm flash right behind the heart
  const glow = document.createElement('i'); glow.className = 'fx-glow'; glow.style.width = glow.style.height = size * 2.2 + 'px'; layer.appendChild(glow);
  glow.animate([{ transform: 'translate(-50%,-50%) scale(.3)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: .9, offset: .25 }, { transform: 'translate(-50%,-50%) scale(1.3)', opacity: 0 }], { duration: 700, easing: 'ease-out', fill: 'forwards' });
  // two rings blooming outward
  for (const [k, d] of [[2.8, 0], [4, 90]]) {
    const ring = document.createElement('i'); ring.className = 'fx-ring'; ring.style.width = ring.style.height = size * k + 'px'; layer.appendChild(ring);
    ring.animate([{ transform: 'translate(-50%,-50%) scale(.15)', opacity: 1 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 0 }], { duration: 650, delay: d, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' });
  }
  const colors = ['#ffd36b', '#ffb23f', '#ff8a5c', '#ff6fa3', '#fff6e0', '#ffe08f', '#ffc9e0'];
  const n = calm ? 8 : 18;
  for (let k = 0; k < n; k++) {
    const star = k % 3 !== 1, p = document.createElement('i');
    p.className = star ? 'fx-star' : 'fx-dot';
    const col = colors[k % colors.length];
    p.style.setProperty('--c', col);
    const sz = star ? 11 + Math.random() * 9 : 5 + Math.random() * 4;
    p.style.width = p.style.height = sz + 'px';
    layer.appendChild(p);
    const ang = (k / n) * Math.PI * 2 + (Math.random() - .5) * .6, dist = size * (1.5 + Math.random() * 1.4);
    const x = Math.cos(ang) * dist, y = Math.sin(ang) * dist, rot = (Math.random() - .5) * 300;
    p.animate([
      { transform: 'translate(-50%,-50%) translate(0,0) scale(.1) rotate(0deg)', opacity: 0 },
      { transform: `translate(-50%,-50%) translate(${x * .6}px,${y * .6}px) scale(1.2) rotate(${rot * .5}deg)`, opacity: 1, offset: .3 },
      { transform: `translate(-50%,-50%) translate(${x * .9}px,${y * .9 - 2}px) scale(1) rotate(${rot * .8}deg)`, opacity: 1, offset: .6 },
      { transform: `translate(-50%,-50%) translate(${x}px,${y + 10}px) scale(.2) rotate(${rot}deg)`, opacity: 0 },
    ], { duration: 900 + Math.random() * 350, delay: 30 + Math.random() * 90, easing: 'cubic-bezier(.12,.7,.3,1)', fill: 'both' });
  }
  document.body.appendChild(layer);
  setTimeout(() => layer.remove(), 1600);
}

// ---- long grids: draw what's on screen first, add the rest as you scroll (keeps big pages instant)
const moreSets = new Map(); let moreN = 0, moreIO = null;
export function progressive(items, fn, first = 48) {
  if (items.length <= first + 24) return items.map(fn).join('');
  const k = 'm' + (++moreN); moreSets.set(k, { items, fn, at: first });
  return items.slice(0, first).map(fn).join('') + `<i class="more-sentinel" data-more="${k}"></i>`;
}
export function armMore(root = document) {
  moreIO ||= new IntersectionObserver((es) => {
    for (const e of es) {
      if (!e.isIntersecting) continue;
      const el = e.target, s = moreSets.get(el.dataset.more);
      moreIO.unobserve(el);
      if (!s || !el.isConnected) continue;
      const next = s.items.slice(s.at, s.at + 96); s.at += next.length;
      el.insertAdjacentHTML('beforebegin', next.map(s.fn).join(''));
      if (s.at >= s.items.length) { el.remove(); moreSets.delete(el.dataset.more); } else moreIO.observe(el);
    }
  }, { root: document.getElementById('view-wrap'), rootMargin: '1500px 0px' });
  for (const el of root.querySelectorAll('.more-sentinel')) moreIO.observe(el);
}
export function clearMore() { moreSets.clear(); moreIO?.disconnect(); }
