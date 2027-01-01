// Amber on iPhone — touch behaviour. The shared app code was written for a mouse
// (hover to reveal, click to select, double-click to play, right-click for menus).
// This file translates that into the gestures people expect from a phone music app:
//   tap a song → it plays        long-press anything → its menu slides up
//   swipe a song right → queue   swipe the mini player → next / previous song
//   drag Now Playing down → close   swipe from the left edge → back
//   the header fades in with the page title as you scroll, pages slide in and out.
import { P, addToQueue, next, prev } from './player.js';
import { toast, closeMenu } from './ui.js';

const $ = (s, r = document) => r.querySelector(s);
const wrap = () => $('#view-wrap');
const LONG = 420;      // ms to hold for a long-press (iOS context menus open at about this point)
const SLOP = 10;       // px a finger may wander before a tap/hold becomes a scroll
let longFired = false;
// however long the finger stays down after a long-press, the lift mustn't tap an item in the sheet
document.addEventListener('touchend', () => { if (longFired) { longFired = false; suppressClick = Math.max(suppressClick, Date.now() + 350); } }, { capture: true, passive: true });
let suppressClick = 0; // swallow the click iOS sends after a long-press or swipe

// iOS only shows :active styles when the page listens for touches
document.addEventListener('touchstart', () => {}, { passive: true });

// ------------------------------------------------------------------ taps
document.addEventListener('click', (e) => {
  if (Date.now() < suppressClick) { e.preventDefault(); e.stopPropagation(); return; }
  // one tap on a song plays it (the Mac selects on click and plays on double-click)
  const row = e.target.closest('.trow');
  // like Spotify on a phone: tapping anywhere on a song plays it (the small artist/album names inside the
  // row are links on the Mac, but on a phone they're too easy to hit by accident — use the ⋯ menu for those)
  if (row && !e.target.closest('button, input')) {
    e.preventDefault();
    e.stopPropagation();
    if (row.classList.contains('unavail')) { toast('This song isn’t in your OneDrive yet, so it only plays on your Mac'); return; }
    if (row.classList.contains('playing') && P.current === row.dataset.id) { $('#player [data-fullplayer]')?.click(); return; }
    row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  }
}, true);

// ------------------------------------------------------------------ long-press → menu, swipe a song → queue
let hold = null;
const MENU_TARGETS = '.trow, [data-menu], [data-qi]';
document.addEventListener('touchstart', (e) => {
  if (e.touches.length !== 1) return;
  const t = e.touches[0];
  const el = e.target.closest(MENU_TARGETS);
  const row = e.target.closest('.trow');
  hold = { x: t.clientX, y: t.clientY, el, row, moved: false, swipe: false, t0: Date.now() };
  if (el && !e.target.closest('input, #fullplayer .fp-ctl')) {
    el.classList.add('pressing');
    hold.timer = setTimeout(() => {
      if (!hold || hold.moved) return;
      el.classList.remove('pressing');
      suppressClick = Date.now() + 700;
      el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: hold.x, clientY: hold.y }));
      hold = null; longFired = true;
      // once the sheet closes, un-highlight the song that was held
      const watch = setInterval(() => { if (!$('body > .menu')) { clearInterval(watch); for (const r of document.querySelectorAll('.trow.sel')) r.classList.remove('sel'); } }, 250);
    }, LONG);
  }
}, { passive: true });

document.addEventListener('touchmove', (e) => {
  if (!hold) return;
  const t = e.touches[0]; const dx = t.clientX - hold.x, dy = t.clientY - hold.y;
  if (!hold.moved && Math.hypot(dx, dy) > SLOP) {
    hold.moved = true; clearTimeout(hold.timer); hold.el?.classList.remove('pressing');
    // a mostly-sideways drag on a song row starts the swipe-to-queue gesture
    if (hold.row && dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.6 && hold.x > 28) hold.swipe = true;
  }
  if (hold.swipe) {
    const d = Math.max(0, Math.min(dx, 120));
    hold.row.style.transform = `translateX(${d}px)`; hold.row.style.transition = 'none';
    hold.row.classList.toggle('swipe-ready', d > 72);
  }
}, { passive: true });

function endHold() {
  if (!hold) return;
  clearTimeout(hold.timer); hold.el?.classList.remove('pressing');
  if (hold.swipe) {
    const row = hold.row; const ready = row.classList.contains('swipe-ready');
    row.style.transition = 'transform .35s cubic-bezier(.2,.9,.3,1.2)'; row.style.transform = '';
    row.classList.remove('swipe-ready');
    setTimeout(() => { row.style.transition = ''; }, 400);
    if (ready && !row.classList.contains('unavail')) { addToQueue([row.dataset.id]); toast('Added to queue'); }
    suppressClick = Date.now() + 400;
  }
  hold = null;
}
document.addEventListener('touchend', endHold, { passive: true });
document.addEventListener('touchcancel', endHold, { passive: true });

// close a menu by tapping outside it, like an iOS sheet
document.addEventListener('touchstart', (e) => {
  if ($('body > .menu') && !e.target.closest('.menu')) { closeMenu(); suppressClick = Date.now() + 350; }
}, { passive: true, capture: true });

// ------------------------------------------------------------------ mini player: swipe to skip
{
  let s = null;
  document.addEventListener('touchstart', (e) => {
    const np = e.target.closest('#player');
    if (!np || e.target.closest('button')) return;
    s = { x: e.touches[0].clientX, y: e.touches[0].clientY, el: $('#player .np'), dx: 0 };
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!s) return;
    s.dx = e.touches[0].clientX - s.x;
    if (Math.abs(s.dx) > SLOP && Math.abs(s.dx) > Math.abs(e.touches[0].clientY - s.y)) {
      s.el.style.transition = 'none'; s.el.style.transform = `translateX(${s.dx * 0.9}px)`; s.el.style.opacity = String(1 - Math.min(Math.abs(s.dx) / 260, .6));
    }
  }, { passive: true });
  document.addEventListener('touchend', () => {
    if (!s) return; const { el, dx } = s; s = null;
    if (Math.abs(dx) > 70) {
      suppressClick = Date.now() + 400;
      el.style.transition = 'transform .18s ease-in, opacity .18s'; el.style.transform = `translateX(${Math.sign(dx) * 120}%)`; el.style.opacity = '0';
      setTimeout(() => { dx < 0 ? next() : prev(); }, 140);
      setTimeout(() => { if (el.isConnected && el.style.opacity === '0') { el.style.transition = 'transform .3s cubic-bezier(.2,.9,.3,1), opacity .3s'; el.style.transform = ''; el.style.opacity = ''; } }, 520);
    } else { el.style.transition = 'transform .3s cubic-bezier(.2,.9,.3,1.2), opacity .3s'; el.style.transform = ''; el.style.opacity = ''; if (Math.abs(dx) > SLOP) suppressClick = Date.now() + 300; }
  }, { passive: true });
}

// ------------------------------------------------------------------ Now Playing: drag down to close
// The sheet follows the finger exactly (drawn once per screen refresh), the page behind brightens as it
// goes, and on release it carries on at the speed you flicked — or springs back if you didn't go far.
{
  let s = null, raf = 0;
  const fpEl = () => $('#fullplayer');
  const paint = () => {
    raf = 0; if (!s?.on) return;
    const y = s.dy >= 0 ? s.dy : s.dy / 4;                       // a little give if pulled upwards
    s.fp.style.transform = `translate3d(0, ${y}px, 0)`;
    document.body.style.setProperty('--fpdim', String(.55 * Math.max(0, 1 - y / innerHeight)));
  };
  document.addEventListener('touchstart', (e) => {
    const fp = e.target.closest('#fullplayer'); if (!fp || fp.hidden || fp.classList.contains('closing') || e.touches.length !== 1) return;
    if (e.target.closest('.bar, .scrub-row, input, .fp-list')) return;   // progress/volume bars (and the times beside them) and the queue list keep their own gestures
    const inner = $('.fp-inner', fp); if (inner && inner.scrollTop > 0) return;
    const t = e.touches[0];
    s = { fp, inner, y0: t.clientY, x0: t.clientX, dy: 0, on: false, dir: null, pts: [[t.clientY, e.timeStamp]] };
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!s) return;
    const t = e.touches[0], dy = t.clientY - s.y0, dx = t.clientX - s.x0;
    if (!s.dir) {
      if (Math.hypot(dx, dy) < 8) return;
      s.dir = dy > 0 && dy > Math.abs(dx) * 1.2 ? 'down' : 'other';
      if (s.dir !== 'down') { s = null; return; }
      s.on = true; s.y0 = t.clientY; // start from here so the sheet doesn't jump by the dead zone
      s.fp.classList.add('fp-dragging'); document.body.classList.add('fp-drag');
      s.fp.style.animation = 'none'; s.fp.style.transition = 'none';
    }
    e.cancelable && e.preventDefault();
    s.dy = t.clientY - s.y0;
    s.pts.push([t.clientY, e.timeStamp]); if (s.pts.length > 6) s.pts.shift();
    if (!raf) raf = requestAnimationFrame(paint);
  }, { passive: false });
  const end = () => {
    if (!s) return; const st = s; s = null; if (!st.on) return;
    cancelAnimationFrame(raf); raf = 0;
    const { fp } = st; document.body.classList.remove('fp-drag');
    // speed over the last few moves, not the whole drag
    const a = st.pts[0], b = st.pts[st.pts.length - 1], v = (b[0] - a[0]) / Math.max(1, b[1] - a[1]);   // px per ms
    const y = Math.max(0, st.dy);
    if ((y > innerHeight * 0.25 && v > -0.1) || (v > 0.8 && y > 40)) {
      suppressClick = Date.now() + 400;
      const left = innerHeight - y, ms = Math.round(Math.max(170, Math.min(380, left / Math.max(v, 1.4))));
      fp.style.transition = `transform ${ms}ms cubic-bezier(.2,.75,.3,1)`; fp.style.transform = 'translate3d(0, 100%, 0)';
      document.body.style.setProperty('--fpdim', '0');
      setTimeout(() => {
        fp.classList.add('swiped'); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        setTimeout(() => { fp.classList.remove('swiped', 'fp-dragging'); fp.style.transition = fp.style.transform = fp.style.animation = ''; document.body.style.removeProperty('--fpdim'); }, 450);
      }, ms);
    } else {
      fp.style.transition = 'transform .45s cubic-bezier(.32,.72,0,1)'; fp.style.transform = 'translate3d(0, 0, 0)';
      document.body.style.removeProperty('--fpdim');
      setTimeout(() => { fp.classList.remove('fp-dragging'); fp.style.transition = fp.style.transform = fp.style.animation = ''; }, 460);
    }
  };
  document.addEventListener('touchend', end, { passive: true });
  document.addEventListener('touchcancel', end, { passive: true });
}

// ------------------------------------------------------------------ swipe from the left edge → back
{
  let s = null;
  document.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    if (t.clientX > 22 || !$('#fullplayer').hidden || $('body > .menu') || history.length < 2 || isRoot()) return;
    s = { x: t.clientX, y: t.clientY, dx: 0, el: wrap() };
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!s) return; s.dx = Math.max(0, e.touches[0].clientX - s.x);
    if (s.dx > SLOP) { s.el.style.transition = 'none'; s.el.style.transform = `translateX(${s.dx}px)`; s.el.style.boxShadow = '-12px 0 30px rgba(0,0,0,.5)'; }
  }, { passive: true });
  document.addEventListener('touchend', () => {
    if (!s) return; const { el, dx } = s; s = null;
    if (dx > innerWidth * 0.33) {
      suppressClick = Date.now() + 400; navDir = 'back-swiped';
      el.style.transition = 'transform .2s ease-out'; el.style.transform = 'translateX(100%)';
      setTimeout(() => { history.back(); }, 180);
    } else { el.style.transition = 'transform .3s cubic-bezier(.2,.9,.3,1)'; el.style.transform = ''; setTimeout(() => { el.style.boxShadow = ''; }, 300); }
  }, { passive: true });
}

// ------------------------------------------------------------------ page transitions (push from the right, pop back to the left)
const ROOTS = ['#/home', '#/search', '#/made', '#/library/playlists', '#/settings'];
const isRoot = () => ROOTS.includes(location.hash) || location.hash.startsWith('#/library');
const stack = [location.hash];
let navDir = null;
// works out which way the page moved; called when the page content changes, so it doesn't matter who saw the URL change first
function decide() {
  const h = location.hash, top = stack[stack.length - 1]; if (h === top) return null;
  const base = (x) => (x || '').split('?')[0];
  if (navDir !== 'back-swiped' && base(h) === base(top) && /^#\/(search|library)/.test(h)) { stack[stack.length - 1] = h; navDir = null; return null; }
  let dir = navDir; navDir = null;
  if (dir !== 'back-swiped') {
    if (stack.length > 1 && stack[stack.length - 2] === h) dir = 'back';
    else if (ROOTS.includes(h) || h.startsWith('#/search') || h.startsWith('#/library')) dir = 'tab';
    else dir = 'push';
  }
  if (dir === 'push') stack.push(h);
  else if (dir === 'tab') { stack.length = 0; stack.push(h); }
  else { stack.pop(); if (stack[stack.length - 1] !== h) { stack.length = 0; stack.push(h); } }
  return dir;
}
new MutationObserver(() => {
  const dir = decide(); hdr(true); if (!dir) return;
  const el = wrap();
  el.style.transition = 'none'; el.style.boxShadow = ''; el.style.willChange = 'transform, opacity';
  el.style.transform = dir === 'push' ? 'translate3d(30%, 0, 0)' : dir === 'back' ? 'translate3d(-20%, 0, 0)' : dir === 'back-swiped' ? 'translate3d(-8%, 0, 0)' : 'translate3d(0, 8px, 0)';
  el.style.opacity = dir === 'tab' ? '0' : '.5';
  requestAnimationFrame(() => requestAnimationFrame(() => {
    el.style.transition = dir === 'tab' ? 'transform .3s cubic-bezier(.32,.72,0,1), opacity .22s ease-out' : 'transform .44s cubic-bezier(.32,.72,0,1), opacity .3s ease-out';
    el.style.transform = ''; el.style.opacity = '';
    setTimeout(() => { el.style.willChange = ''; }, 480);
  }));
}).observe($('#view'), { childList: true });

// ------------------------------------------------------------------ header: solid with the page title once you scroll past the top
const bar = $('#topbar');
const title = document.createElement('div'); title.className = 'phone-title'; bar.insertBefore(title, $('.top-right', bar));
let metr = null, hdrQ = false; const last = {};
const setIf = (k, v, fn) => { if (last[k] !== v) { last[k] = v; fn(v); } };
function measure() {
  const el = wrap(), y = el.scrollTop;
  const big = $('#view .hero-title, #view .h1, #view .page-title');
  metr = { head: bar.getBoundingClientRect().height, B: big ? big.getBoundingClientRect().bottom + y : 120, art: $('#view .hero .hero-art') };
  const hc = $('#view .hero') && getComputedStyle($('#view .hero')).getPropertyValue('--hc');
  bar.style.setProperty('--hc', hc || '#2a2a2a');
  title.textContent = big?.textContent?.trim() || '';
  for (const k in last) delete last[k];
}
// scroll work is batched into one update per screen refresh and only touches what changed
function hdr(remeasure = false) {
  if (remeasure || !metr) measure();
  const y = wrap().scrollTop, { head, B, art } = metr;
  const clamp = (v) => Math.max(0, Math.min(1, v));
  const p = clamp((y - (B - head - 60)) / 60);
  setIf('p', p.toFixed(2), (v) => { document.body.style.setProperty('--hdro', v); document.body.classList.toggle('hdr-on', +v > .6); });
  setIf('t', clamp((y - (B - head)) / 24).toFixed(2), (v) => { title.style.opacity = v; });
  if (art) { const k = Math.min(1, Math.max(0, y / 260)); setIf('a', k.toFixed(3), () => { art.style.transform = `translate3d(0, ${k * 30}px, 0) scale(${1 - k * 0.25})`; art.style.opacity = String(1 - k * 0.9); }); }
}
wrap().addEventListener('scroll', () => { if (hdrQ) return; hdrQ = true; requestAnimationFrame(() => { hdrQ = false; hdr(); }); }, { passive: true });
addEventListener('resize', () => hdr(true));
hdr(true);

// ------------------------------------------------------------------ colour from the cover (mini player, Now Playing), like Spotify
import { onPlayer } from './player.js';
import { S } from './store.js';
const tint = new Map();
async function coverColour(al) {
  if (!al?.art) return null;
  if (tint.has(al.id)) return tint.get(al.id);
  try {
    const img = new Image(); img.src = `art/${al.id}_s.jpg`; await img.decode();
    const c = document.createElement('canvas'); c.width = c.height = 12; const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, 12, 12); const d = g.getImageData(0, 0, 12, 12).data;
    // pick the most colourful bright-enough pixels rather than a muddy average
    let best = null, score = -1;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], gg = d[i + 1], b = d[i + 2], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
      const s = (mx - mn) * (mx > 40 ? 1 : .2) + mx * .15;
      if (s > score) { score = s; best = [r, gg, b]; }
    }
    // keep it dark enough for white text
    const k = Math.min(1, 150 / Math.max(...best));
    const col = `rgb(${best.map((v) => Math.round(v * k)).join(',')})`;
    tint.set(al.id, col); return col;
  } catch { tint.set(al.id, null); return null; }
}
let lastTint = null;
async function retint() {
  const t = S.byId.get(P.current); if (!t || t.al === lastTint) return; lastTint = t.al;
  const col = await coverColour(t.album);
  document.body.style.setProperty('--mini', col || '#3a3a3a');
}
onPlayer((ev) => { if (ev === 'track' || ev === 'state') retint(); });
retint();

// "Playing from …" above the cover on Now Playing
new MutationObserver(() => {
  const fp = $('#fullplayer'); if (fp.hidden || $('.fp-top', fp) || !$('.fp-inner', fp)) return;
  const name = P.ctx?.name; if (!name) return;
  const kind = { album: 'Playing from album', artist: 'Playing from artist', playlist: 'Playing from playlist', mix: 'Playing from mix', search: 'Playing from search', radio: 'Playing radio', liked: 'Playing from' }[P.ctx?.type] || 'Playing from';
  const el = document.createElement('div'); el.className = 'fp-top';
  el.innerHTML = `<small></small><b></b>`; el.firstChild.textContent = kind; el.lastChild.textContent = name;
  fp.appendChild(el);
}).observe($('#fullplayer'), { childList: true });

// ------------------------------------------------------------------ menu sheets get a header naming what they're for (cover + title), like Spotify
let menuSource = null;
document.addEventListener('contextmenu', (e) => { menuSource = e.target.closest('.trow, [data-menu], [data-qi]'); }, true);
document.addEventListener('click', (e) => { const b = e.target.closest('[data-rowmenu], .act-btn[data-menu], [data-fpmenu]'); if (b) menuSource = b.closest('.trow') || (b.matches('[data-fpmenu]') ? b : null) || document.querySelector('#view .hero'); }, true);
const PHONE_WORDS = [[/Download to Mac/g, 'Download'], [/ to this Mac/g, ' to this iPhone'], [/Remove download from Mac/g, 'Remove download']];
const rewrite = (root) => { const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) for (const [a, b] of PHONE_WORDS) if (a.test(n.data)) n.data = n.data.replace(a, b); };
new MutationObserver((muts) => {
  for (const m of muts) for (const el of m.addedNodes) {
    if (!(el instanceof HTMLElement)) continue;
    if (el.classList.contains('menu')) {
      rewrite(el);
      const src = menuSource; menuSource = null; if (!src || el.querySelector('.sheet-head')) continue;
      let img = null, t1 = '', t2 = '';
      if (src.matches('[data-fpmenu]')) { const t = S.byId.get(P.current); img = $('#fullplayer .fp-art img'); t1 = t?.t; t2 = t?.a; }
      else if (src.classList.contains('trow')) { img = $('.cov img', src); t1 = $('.n1', src)?.textContent; t2 = $('.n2', src)?.textContent; if (!img) { const t = S.byId.get(src.dataset.id); t2 = t?.a; img = $('#view .hero-art img'); } }
      else if (src.classList.contains('hero')) { img = $('.hero-art img', src); t1 = $('.hero-title', src)?.textContent; t2 = $('.hero-sub', src)?.textContent; }
      else { img = $('img', src); t1 = $('.t, .n', src)?.textContent; t2 = $('.s', src)?.textContent; }
      if (!t1) continue;
      const h = document.createElement('div'); h.className = 'sheet-head';
      h.innerHTML = `<div class="sh-cov"></div><div class="sh-t"><b></b><span></span></div>`;
      if (img) h.firstChild.appendChild(img.cloneNode());
      h.querySelector('b').textContent = t1.trim(); h.querySelector('span').textContent = (t2 || '').trim();
      el.prepend(h);
    }
  }
}).observe(document.body, { childList: true });
new MutationObserver(() => rewrite($('#toasts'))).observe($('#toasts'), { childList: true, subtree: true });


// ------------------------------------------------------------------ Now Playing: swipe the cover to change song
{
  let s = null;
  document.addEventListener('touchstart', (e) => {
    const art = e.target.closest('#fullplayer #fp-art'); if (!art) return;
    s = { x: e.touches[0].clientX, y: e.touches[0].clientY, art, dx: 0, on: false, t0: Date.now() };
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (!s) return;
    const dx = e.touches[0].clientX - s.x, dy = e.touches[0].clientY - s.y;
    if (!s.on && Math.abs(dx) > SLOP && Math.abs(dx) > Math.abs(dy) * 1.3) s.on = true;
    if (!s.on) { if (Math.abs(dy) > SLOP) s = null; return; }
    e.cancelable && e.preventDefault();
    s.dx = dx; s.art.style.transition = 'none';
    s.art.style.transform = `translate3d(${dx}px, 0, 0) rotate(${dx / 60}deg)`; s.art.style.opacity = String(1 - Math.min(.5, Math.abs(dx) / 600));
  }, { passive: false });
  document.addEventListener('touchend', () => {
    if (!s) return; const { art, dx, on, t0 } = s; s = null; if (!on) return;
    suppressClick = Date.now() + 350;
    const fast = Math.abs(dx) > 40 && Math.abs(dx) / (Date.now() - t0) > 0.5;
    if (Math.abs(dx) > 90 || fast) {
      window.__skipDir = dx < 0 ? 1 : -1;
      art.style.transition = 'transform .18s ease-in, opacity .18s'; art.style.transform = `translate3d(${dx < 0 ? -innerWidth : innerWidth}px, 0, 0)`; art.style.opacity = '0';
      setTimeout(() => (window.__skipDir > 0 ? next() : prev()), 120);
      setTimeout(() => { if (art.isConnected && art.style.opacity === '0') { art.style.transition = 'transform .32s cubic-bezier(.2,.9,.3,1), opacity .3s'; art.style.transform = ''; art.style.opacity = ''; } }, 520);
    } else { art.style.transition = 'transform .3s cubic-bezier(.2,.9,.3,1.2), opacity .3s'; art.style.transform = ''; art.style.opacity = ''; }
  }, { passive: true });
}
{
  let lastId = null;
  onPlayer((w) => {
    if (w !== 'track' || P.current === lastId) return;
    const first = lastId == null; lastId = P.current; if (first) return;
    const top = $('#fullplayer .fp-top b'); if (top && P.ctx?.name) top.textContent = P.ctx.name;
    const np = $('#player .np .meta'); if (!np) return;
    np.classList.remove('np-in'); void np.offsetWidth; np.classList.add('np-in');
  });
}


// dim the page behind Now Playing while it's open (and while it's sliding in or out)
{
  const fp = $('#fullplayer');
  const sync = () => document.body.classList.toggle('fp-on', !fp.hidden && !fp.classList.contains('closing'));
  new MutationObserver(sync).observe(fp, { attributes: true, attributeFilter: ['hidden', 'class'] });
}
// pictures fade in once they've loaded (a broken one is shown anyway so nothing stays invisible)
document.addEventListener('load', (e) => { if (e.target.tagName === 'IMG') e.target.classList.add('ld'); }, true);
document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.classList.add('ld'); }, true);
setInterval(() => { for (const im of document.querySelectorAll('#view img:not(.ld)')) if (im.complete) im.classList.add('ld'); }, 800);
// pictures already in memory show at once (no fade on every redraw, e.g. while typing a search)
new MutationObserver((muts) => {
  for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) for (const im of (n.tagName === 'IMG' ? [n] : n.querySelectorAll('img'))) if (im.complete && im.naturalWidth) im.classList.add('ld');
}).observe($('#view'), { childList: true, subtree: true });
