// Amber for everyone — service worker: keeps the app working offline and streams audio + covers from OneDrive.
//  • app files: served from cache, refreshed in the background (the app opens with no signal)
//  • audio/ID?o=path: a downloaded copy if there is one, otherwise streamed from OneDrive (range by range, so seeking is instant)
//  • art/ID.jpg: album covers from Amber's own folder (Apps/Amber/art), cached for good
const VERSION = '20270101193419';
const SHELL = `amberx-shell-${VERSION}`;
const BASE = new URL('./', self.registration.scope).href;
const SHELL_FILES = ['./', 'index.html', 'everyone.js', 'scanner.js', 'id3.js', 'organize.js', 'path.js', 'touch.js', 'phone.css', 'everyone.css', 'config.js', 'app.js', 'store.js', 'ui.js', 'views.js', 'player.js', 'icons.js', 'lrclib.js', 'styles.css', 'favicon.svg', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];
const enc = (p) => p.split('/').map(encodeURIComponent).join('/');
const TYPES = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg' };
const typeFor = (p) => TYPES[(p.split('.').pop() || '').toLowerCase()] || 'audio/mpeg';

self.addEventListener('install', (e) => { e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('amberx-shell-') && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

// ---- token: written by the page into IndexedDB; if it's stale, ask an open page for a fresh one
const idb = () => new Promise((ok, no) => { const r = indexedDB.open('amberx', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function kvGet(k) { const db = await idb(); return new Promise((ok) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); }); }
let askN = 0; const waiting = new Map();
self.addEventListener('message', (e) => {
  const d = e.data || {};
  if (d.type === 'token' && waiting.has(d.id)) { waiting.get(d.id)(d.token); waiting.delete(d.id); }
  if (d.type === 'resolve') (d.items || []).forEach((it, i) => { downloadUrl(it.op).then((item) => { if (i < 2 && item?.url) warmHead(it.id, item); }).catch(() => {}); });
});
async function kvSet(k, v) { const db = await idb(); return new Promise((ok) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = ok; t.onerror = ok; }); }
// Renew the sign-in right here. The page can't help when it's frozen, which iPhone does to it when
// the screen is locked and the music is paused, so asking it made lock-screen play hang until unlock.
let renewing = null;
async function renew() {
  const a = await kvGet('auth'); if (!a?.rt) return null;
  try {
    const r = await fetch(a.url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: a.cid, scope: a.scope, grant_type: 'refresh_token', refresh_token: a.rt }) });
    const j = await r.json(); if (!r.ok || !j.access_token) return null;
    const t = { access: j.access_token, exp: Date.now() + (j.expires_in - 120) * 1000 };
    await kvSet('token', t); if (j.refresh_token) await kvSet('auth', { ...a, rt: j.refresh_token });
    return t.access;
  } catch { return null; }
}
async function token() {
  const t = await kvGet('token');
  if (t?.access && t.exp > Date.now()) return t.access;
  const got = await (renewing ||= renew().finally(() => { renewing = null; }));
  if (got) return got;
  for (const c of await self.clients.matchAll()) {
    const id = ++askN;
    const ans = await new Promise((ok) => { waiting.set(id, ok); c.postMessage({ type: 'need-token', id }); setTimeout(() => ok(null), 3000); });
    if (ans) return ans;
  }
  return t?.access || null;
}
// returns { url, size } — the size matters: OneDrive doesn't let web apps read Content-Range,
// so the worker writes that header itself (iPhone refuses audio without it)
// path: a file in your OneDrive, or "@app/…" for one in Amber's own folder
async function graphItem(path) {
  const tk = await token(); if (!tk) throw new Error('no token');
  // "@id/<drive>/<item>": a song in a folder someone shared with you
  const where = path.startsWith('@app/') ? `me/drive/special/approot:/${enc(path.slice(5))}`
    : path.startsWith('@id/') ? (([d, ...r]) => `drives/${encodeURIComponent(d)}/items/${encodeURIComponent(r.join('/'))}`)(path.slice(4).split('/'))
    : `me/drive/root:/${enc(path)}`;
  const base = (await kvGet('graphBase')) || 'https://graph.microsoft.com/v1.0';
  const r = await fetch(`${base}/${where}?select=size,@microsoft.graph.downloadUrl`, { headers: { Authorization: 'Bearer ' + tk } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('graph ' + r.status);
  const j = await r.json(); return { url: j['@microsoft.graph.downloadUrl'], size: j.size || 0 };
}
const graphMeta = async (path) => (await graphItem(path))?.url || null;
// pre-signed download links last about an hour; keep them 40 minutes
const urls = new Map();
async function downloadUrl(op, force = false) {
  const hit = urls.get(op);
  if (!force && hit && hit.exp > Date.now()) return hit.item;
  if (!force && hit?.p) return hit.p;
  const p = graphItem(op).then((item) => { if (item?.url) urls.set(op, { item, exp: Date.now() + 40 * 60e3 }); else urls.delete(op); return item; }).catch((e) => { urls.delete(op); throw e; });
  urls.set(op, { exp: 0, p });
  return p;
}

// ---- a full cached file, sliced for whatever range the player asks for
async function sliced(resp, req) {
  const blob = await resp.blob();
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '');
  const type = resp.headers.get('Content-Type') || 'audio/mpeg';
  if (!m) return new Response(blob, { status: 200, headers: { 'Content-Type': type, 'Content-Length': String(blob.size), 'Accept-Ranges': 'bytes' } });
  let a = m[1] === '' ? blob.size - Number(m[2]) : Number(m[1]);
  let b = m[1] !== '' && m[2] !== '' ? Number(m[2]) : blob.size - 1;
  a = Math.max(0, a); b = Math.min(blob.size - 1, b);
  return new Response(blob.slice(a, b + 1), { status: 206, headers: { 'Content-Type': type, 'Content-Length': String(b - a + 1), 'Content-Range': `bytes ${a}-${b}/${blob.size}`, 'Accept-Ranges': 'bytes' } });
}

// the opening of upcoming songs, so pressing next starts playing straight away
const HEAD = 640 * 1024;
async function warmHead(id, item) {
  const c = await caches.open('amberx-head'), key = BASE + 'head/' + id;
  if (await c.match(key)) return;
  const r = await fetch(item.url, { headers: { Range: `bytes=0-${HEAD - 1}` } });
  if (!r.ok) return;
  const blob = await r.blob();
  if (r.status !== 206 && blob.size > HEAD * 2) return;            // server ignored the range: don't keep a whole file here
  await c.put(key, new Response(blob, { headers: { 'X-Size': String(item.size || 0) } }));
  const keys = await c.keys(); for (const k of keys.slice(0, Math.max(0, keys.length - 8))) await c.delete(k);
}
async function fromHead(id, range) {
  const m = /bytes=(\d+)-(\d*)/.exec(range || ''); if (!m) return null;
  const hit = await (await caches.open('amberx-head')).match(BASE + 'head/' + id); if (!hit) return null;
  const size = Number(hit.headers.get('X-Size')) || 0, blob = await hit.blob();
  const a = Number(m[1]); if (!size || a >= blob.size) return null;
  const b = Math.min(m[2] === '' ? blob.size - 1 : Number(m[2]), blob.size - 1, size - 1);
  return new Response(blob.slice(a, b + 1), { status: 206, headers: { 'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${a}-${b}/${size}`, 'Content-Length': String(b - a + 1) } });
}
async function audio(req, url) {
  const id = url.pathname.split('/').pop();
  const hit = await (await caches.open('amberx-audio')).match(BASE + 'audio/' + id);
  if (hit) return sliced(hit, req);
  const head = await fromHead(id, req.headers.get('range')).catch(() => null);
  if (head) return head;
  const op = (url.searchParams.get('o') || '').replace(/\?r=\d+$/, '');
  if (!op) return new Response('not on OneDrive', { status: 404 });
  const range = req.headers.get('range');
  for (let attempt = 0; attempt < 2; attempt++) {
    let item;
    try { item = await downloadUrl(op, attempt > 0); } catch { if (attempt) return new Response('stream failed', { status: 502 }); continue; }
    if (!item?.url) return new Response('not found', { status: 404 });
    const size = item.size;
    // work out the byte range ourselves (OneDrive hides Content-Range from web apps)
    let a = 0, b = size - 1;
    const m = /bytes=(\d*)-(\d*)/.exec(range || '');
    if (m) { if (m[1] === '') { a = Math.max(0, size - Number(m[2])); } else { a = Number(m[1]); if (m[2] !== '') b = Math.min(size - 1, Number(m[2])); } }
    const r = await fetch(item.url, { headers: m ? { Range: `bytes=${a}-${b}` } : {} });
    if (r.ok) {
      const h = new Headers({ 'Content-Type': typeFor(op), 'Accept-Ranges': 'bytes' });
      if (r.status === 206 || m) {
        const len = Number(r.headers.get('Content-Length')) || (b - a + 1);
        const end = Math.min(size - 1, a + len - 1);
        h.set('Content-Range', `bytes ${a}-${end}/${size}`); h.set('Content-Length', String(end - a + 1));
        return new Response(r.body, { status: 206, headers: h });
      }
      h.set('Content-Length', String(size || r.headers.get('Content-Length') || ''));
      return new Response(r.body, { status: 200, headers: h });
    }
    if (![401, 403, 404, 410].includes(r.status)) return new Response('stream failed', { status: 502 });
  }
  return new Response('stream failed', { status: 502 });
}

// covers: ask OneDrive in small groups so a page full of albums doesn't fire hundreds of calls at once
let active = 0; const q = [];
const slot = () => new Promise((ok) => { if (active < 6) { active++; ok(); } else q.push(ok); });
const free = () => { active--; const n = q.shift(); if (n) { active++; n(); } };
async function art(req, url) {
  const cache = await caches.open('amberx-art');
  const key = BASE + 'art/' + url.pathname.split('/').pop();
  const hit = await cache.match(key);
  if (hit) return hit;
  await slot();
  try {
    if (await kvGet('test')) {   // test mode keeps Amber's folder in the browser
      const v = ((await kvGet('teststore')) || {})['art/' + url.pathname.split('/').pop()];
      if (!v) return new Response('', { status: 404 });
      const resp = new Response(v.blob, { headers: { 'Content-Type': 'image/jpeg' } }); cache.put(key, resp.clone()); return resp;
    }
    const dl = await graphMeta(`@app/art/${url.pathname.split('/').pop()}`);
    if (!dl) return new Response('', { status: 404 });
    const r = await fetch(dl);
    if (!r.ok) return new Response('', { status: 404 });
    const blob = await r.blob();
    const resp = new Response(blob, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=31536000' } });
    cache.put(key, resp.clone());
    return resp;
  } catch { return new Response('', { status: 503 }); }
  finally { free(); }
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== 'GET') return;
  const rel = url.href.slice(BASE.length);
  if (rel.startsWith('audio/')) return e.respondWith(audio(e.request, url));
  if (rel.startsWith('art/')) return e.respondWith(art(e.request, url));
  // app files: cache first, update in the background
  e.respondWith((async () => {
    const c = await caches.open(SHELL);
    const hit = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => null);
    return hit || (await net) || (await c.match('index.html')) || new Response('Offline', { status: 503 });
  })());
});
