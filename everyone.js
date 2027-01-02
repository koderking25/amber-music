// Amber for everyone — your own music, from your own OneDrive, in a browser, on a phone or as a Mac app.
// There's no server: this file signs you in to Microsoft, builds your library from your OneDrive (scanner.js),
// answers the app's /api/* requests itself, and keeps likes, playlists and plays in sync between your
// devices through Amber's own folder in your OneDrive (Apps/Amber). Songs stream straight from OneDrive (sw.js).
import { lookupLyrics } from './lrclib.js';
import { scanLibrary, coverFiles, hid, SCAN_V } from './scanner.js';

const BASE = new URL('./', location.href).href;
const AUTH = 'https://login.microsoftonline.com/consumers/oauth2/v2.0';
// Files.Read.All lets Amber see folders other people shared with you (it still only reads them)
const SCOPES_OLD = 'openid offline_access User.Read Files.Read Files.ReadWrite.AppFolder';
const SCOPES_WIDE = 'openid offline_access User.Read Files.Read Files.Read.All Files.ReadWrite.AppFolder';
const enc = (p) => p.split('/').map(encodeURIComponent).join('/');
// where a song lives: a path in your OneDrive, or "@id/<drive>/<item>" for one in a folder someone shared with you
const itemPath = (op) => op.startsWith('@id/') ? (([d, ...r]) => `/drives/${encodeURIComponent(d)}/items/${encodeURIComponent(r.join('/'))}`)(op.slice(4).split('/')) : `/me/drive/root:/${enc(op)}`;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LS = {
  get: (k, d = null) => { try { const v = localStorage.getItem('amberx.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('amberx.' + k, JSON.stringify(v)); } catch {} },
  del: (k) => localStorage.removeItem('amberx.' + k),
};
// test mode (on this computer only): a token is put in by hand and Amber's own folder is kept in the browser
const TEST = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && (new URLSearchParams(location.search).has('test') || LS.get('test'));
if (TEST) LS.set('test', 1);
// people who signed in before shared folders worked keep the permissions they agreed to, until they ask to see shared folders
if (LS.get('tok')?.refresh && !LS.get('scope')) LS.set('scope', SCOPES_OLD);
const scopes = () => LS.get('scope') || SCOPES_WIDE;
const canSeeShared = () => TEST ? !LS.get('testNoShare') : scopes().includes('Files.Read.All');
const clientId = () => (window.AMBER_CONFIG?.clientId || '').trim();
// in test mode a stand-in for OneDrive on this computer answers instead (no account involved)
const GRAPH = TEST ? 'http://127.0.0.1:47852/v1.0' : 'https://graph.microsoft.com/v1.0';
if (TEST && !LS.get('tok')) LS.set('tok', { access: 'test', exp: Date.now() + 365 * 864e5, refresh: null });
const MOBILE = matchMedia('(max-width: 820px)').matches || (navigator.maxTouchPoints > 1 && matchMedia('(pointer: coarse)').matches);

// ------------------------------------------------------------------ a small key/value store the service worker can read too
const idb = () => new Promise((ok, no) => { const r = indexedDB.open('amberx', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function kvSet(k, v) { const db = await idb(); return new Promise((ok) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = ok; t.onerror = ok; }); }
async function kvGet(k) { const db = await idb(); return new Promise((ok) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); }); }

// ------------------------------------------------------------------ Microsoft sign-in (PKCE: no passwords or secrets ever pass through Amber)
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function signIn(silent = false, wide = false) {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const st = b64url(crypto.getRandomValues(new Uint8Array(12)));
  const scope = wide ? SCOPES_WIDE : scopes();
  LS.set('pkce', { verifier, state: st, silent, scope });
  const q = new URLSearchParams({ client_id: clientId(), response_type: 'code', redirect_uri: BASE, scope, code_challenge: challenge, code_challenge_method: 'S256', state: st, response_mode: 'query' });
  if (silent) q.set('prompt', 'none'); else if (!wide) q.set('prompt', 'select_account');
  const hint = LS.get('who'); if (hint && (silent || wide)) q.set('login_hint', hint);
  location.href = `${AUTH}/authorize?${q}`;
}
// the streaming worker renews the sign-in itself with this, because a locked iPhone freezes this page
const saveAuth = (rt) => rt ? kvSet('auth', { rt, cid: clientId(), url: `${AUTH}/token`, scope: scopes() }) : null;
async function tokenCall(params) {
  const r = await fetch(`${AUTH}/token`, { signal: AbortSignal.timeout(20000), method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: clientId(), scope: scopes(), ...params }) });
  const j = await r.json();
  if (!r.ok) throw Object.assign(new Error(j.error_description || j.error || 'sign-in failed'), { code: j.error });
  if (params.scope) LS.set('scope', params.scope);
  const tok = { access: j.access_token, exp: Date.now() + (j.expires_in - 120) * 1000, refresh: j.refresh_token || LS.get('tok')?.refresh };
  LS.set('tok', tok); await kvSet('token', { access: tok.access, exp: tok.exp }); await saveAuth(tok.refresh);
  return tok;
}
async function finishRedirect() {
  const q = new URLSearchParams(location.search);
  if (!q.has('code') && !q.has('error')) return null;
  const pk = LS.get('pkce'); LS.del('pkce');
  history.replaceState(null, '', BASE + location.hash);
  if (q.has('error')) return { error: q.get('error'), silent: pk?.silent };
  if (!pk || pk.state !== q.get('state')) return { error: 'state_mismatch' };
  await tokenCall({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: BASE, code_verifier: pk.verifier, ...(pk.scope ? { scope: pk.scope } : {}) });
  return { ok: true };
}
let refreshing = null;
async function token() {
  { const t0 = LS.get('tok'); if (!(t0?.access && t0.exp > Date.now())) { const k = await kvGet('token'), a = await kvGet('auth'); if (k?.access && k.exp > Date.now()) { LS.set('tok', { ...t0, access: k.access, exp: k.exp, refresh: a?.rt || t0?.refresh }); return k.access; } } }
  const t = LS.get('tok');
  if (t?.access && (t.exp > Date.now() || TEST)) return t.access;
  if (!t?.refresh || !navigator.onLine) return t?.access || null;
  refreshing ||= tokenCall({ grant_type: 'refresh_token', refresh_token: t.refresh }).catch((e) => { if (e.code === 'invalid_grant') LS.set('tok', { ...t, refresh: null }); return null; }).finally(() => { refreshing = null; });
  return (await refreshing)?.access || null;
}
async function graph(path, opts = {}) {
  const tk = await token(); if (!tk) throw new Error('signed-out');
  return fetch(path.startsWith('http') ? path : GRAPH + path, { signal: AbortSignal.timeout(opts.body ? 120000 : 30000), ...opts, headers: { Authorization: 'Bearer ' + tk, ...(opts.headers || {}) } });
}

// ------------------------------------------------------------------ Amber's own folder in your OneDrive (Apps/Amber)
// get(name) → { etag, size, url } | null      put(name, blob|string, { ifMatch }) → { etag } (throws 'conflict' on 412)
const APP = '/me/drive/special/approot';
const Store = TEST ? (() => {
  const mem = async () => (await kvGet('teststore')) || {};
  let chain = Promise.resolve();
  return {
    async get(name) { const m = await mem(); const v = m[name]; return v ? { etag: v.etag, size: v.blob.size, url: URL.createObjectURL(v.blob) } : null; },
    put(name, body, o = {}) { return (chain = chain.then(() => this.put1(name, body, o), () => this.put1(name, body, o))); },   // one at a time
    async put1(name, body, o = {}) { const m = await mem(); if (o.ifMatch && m[name] && m[name].etag !== o.ifMatch) throw new Error('conflict'); const etag = 'e' + Date.now() + Math.random(); m[name] = { etag, blob: body instanceof Blob ? body : new Blob([body]) }; await kvSet('teststore', m); return { etag }; },
  };
})() : {
  async get(name) {
    const r = await graph(`${APP}:/${enc(name)}?select=eTag,size,@microsoft.graph.downloadUrl`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`OneDrive said ${r.status}`);
    const j = await r.json(); return { etag: j.eTag, size: j.size, url: j['@microsoft.graph.downloadUrl'] };
  },
  async put(name, body, o = {}) {
    const blob = body instanceof Blob ? body : new Blob([body]);
    const cond = o.ifMatch ? { 'If-Match': o.ifMatch } : {};
    if (blob.size < 3.5e6) {
      const r = await graph(`${APP}:/${enc(name)}:/content`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', ...cond }, body: blob });
      if (r.status === 412) throw new Error('conflict');
      if (!r.ok) throw new Error(`saving ${name}: ${r.status}`);
      return { etag: (await r.json()).eTag };
    }
    // bigger files go up in pieces
    const s = await graph(`${APP}:/${enc(name)}:/createUploadSession`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...cond }, body: JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': 'replace' } }) });
    if (s.status === 412) throw new Error('conflict');
    if (!s.ok) throw new Error(`saving ${name}: ${s.status}`);
    const { uploadUrl } = await s.json();
    const PART = 320 * 1024 * 10;   // a multiple of 320 KB, as OneDrive asks
    let last;
    for (let a = 0; a < blob.size; a += PART) {
      const b = Math.min(blob.size, a + PART);
      last = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Range': `bytes ${a}-${b - 1}/${blob.size}` }, body: blob.slice(a, b) });
      if (!last.ok && last.status !== 202) throw new Error(`saving ${name}: ${last.status}`);
    }
    return { etag: (await last.json().catch(() => ({}))).eTag };
  },
};
async function storeJSON(name, { gz = false } = {}) {
  const m = await Store.get(name); if (!m) return null;
  const r = await fetch(m.url, { cache: 'no-store' }); if (!r.ok) throw new Error(`reading ${name}: ${r.status}`);
  const blob = await r.blob();
  return { etag: m.etag, data: gz ? await gunzipJSON(blob) : JSON.parse(await blob.text()) };
}
const gunzipJSON = async (blob) => new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).json();
const gzipJSON = async (obj) => new Response(new Blob([JSON.stringify(obj)]).stream().pipeThrough(new CompressionStream('gzip'))).blob();

// files kept on this device so Amber opens instantly and works offline
async function localPut(name, blob) { await (await caches.open('amberx-data')).put(BASE + '__data/' + name, new Response(blob)); }
async function localGet(name) { const r = await (await caches.open('amberx-data')).match(BASE + '__data/' + name); return r ? r.blob() : null; }

// ------------------------------------------------------------------ library
let LIB = null, libStats = null, pathOf = new Map(), libRev = 0, config = LS.get('config', null);
function useLibrary(data) {
  const p = new Map(); for (const t of data.tracks) if (t.op) p.set(t.i, t.op);
  pathOf = p;
  libStats = { ...(data.stats || {}), artists: data.artists?.length || new Set((data.tracks || []).map((t) => t.aa || t.a)).size, scannedAt: data.scannedAt, rev: ++libRev };
  LIB = JSON.stringify(data);
}

// ------------------------------------------------------------------ your likes, playlists and plays, the same on every device
const LOCAL_KEYS = ['recent', 'settings', 'session', 'positions', 'recentSearches', 'mixCache', 'mixGen', 'pins'];
const SHARED_KEYS = ['likes', 'playlists', 'plays', 'lastPlayed', 'hidden', 'skips', 'history'];
const DEFAULTS = { likes: [], playlists: [], plays: {}, lastPlayed: {}, recent: [], pins: [], history: [], hidden: [], positions: {}, mixCache: null, settings: { crossfade: 0, shuffleMode: 'fresh' }, session: null, skips: {} };
let remote = LS.get('remote', {});          // the shared copy, as last read from OneDrive
let remoteTag = LS.get('remoteTag', null);
let view = {};
let pending = LS.get('pending', []);          // changes made here that OneDrive doesn't have yet
const local = LS.get('local', {});
function applyOps(s, ops) {
  for (const [k, a, b, c] of ops) {
    if (k === 'like') { if (!s.likes.includes(a)) s.likes.push(a); }
    else if (k === 'unlike') s.likes = s.likes.filter((x) => x !== a);
    else if (k === 'pl') { const i = s.playlists.findIndex((p) => p.id === a.id); if (i >= 0) s.playlists[i] = a; else s.playlists.push(a); }
    else if (k === 'pldel') s.playlists = s.playlists.filter((p) => p.id !== a);
    else if (k === 'play') { s.plays[a] = (s.plays[a] || 0) + (b || 1); if (c) s.lastPlayed[a] = Math.max(s.lastPlayed[a] || 0, c); }
    else if (k === 'hide') { if (!s.hidden.includes(a)) s.hidden.push(a); }
    else if (k === 'unhide') s.hidden = s.hidden.filter((x) => x !== a);
    else if (k === 'hist') { s.history.push(a); if (s.history.length > 6000) s.history.splice(0, s.history.length - 5000); }
    else if (k === 'skip') { const o = (s.skips ||= {})[a] || [0, 0]; s.skips[a] = [Math.max(o[0], b || 1), Math.max(o[1], c || 0)]; }
  }
}
function sharedOf(src) { const s = {}; for (const k of SHARED_KEYS) s[k] = structuredClone(src?.[k] ?? DEFAULTS[k]); return s; }
function mergedState() {
  const s = { ...structuredClone(DEFAULTS), ...sharedOf(remote), ...structuredClone(local) };
  applyOps(s, pending);
  s.settings = { ...DEFAULTS.settings, ...(local.settings || {}) };
  return s;
}
function diff(k, nv) {
  const ov = view[k], ops = [];
  if (k === 'likes' || k === 'hidden') {
    const o = new Set(ov || []), n = new Set(nv || []);
    for (const id of n) if (!o.has(id)) ops.push([k === 'likes' ? 'like' : 'hide', id]);
    for (const id of o) if (!n.has(id)) ops.push([k === 'likes' ? 'unlike' : 'unhide', id]);
  } else if (k === 'playlists') {
    const o = new Map((ov || []).map((p) => [p.id, JSON.stringify(p)]));
    for (const p of nv || []) if (o.get(p.id) !== JSON.stringify(p)) ops.push(['pl', p]);
    const n = new Set((nv || []).map((p) => p.id));
    for (const id of o.keys()) if (!n.has(id)) ops.push(['pldel', id]);
  } else if (k === 'skips') {
    for (const [id, v] of Object.entries(nv || {})) { const o = (ov || {})[id]; if (!o || v[0] > o[0]) ops.push(['skip', id, v[0], v[1]]); }
  } else if (k === 'plays') {
    for (const [id, n] of Object.entries(nv || {})) { const d = n - ((ov || {})[id] || 0); if (d > 0) ops.push(['play', id, d, view.lastPlayedNext?.[id]]); }
  }
  return ops;
}
let syncT = null, syncing = null;
function queueOps(ops) {
  if (!ops.length) return;
  pending.push(...ops); LS.set('pending', pending);
  clearTimeout(syncT); syncT = setTimeout(() => syncState(), 1500);
}
// read the shared copy; if this device has changes, add them and save it back (retrying if another device saved first)
async function syncState() {
  if (syncing) return syncing;
  syncing = (async () => {
    if (!navigator.onLine) return false;
    let changed = false;
    for (let attempt = 0; attempt < 4; attempt++) {
      const cur = await storeJSON('state.json').catch(() => undefined);
      if (cur === undefined) return false;
      const base = cur?.data || {};
      if ((cur?.etag || null) !== remoteTag) changed = true;
      if (!pending.length) { remote = sharedOf(base); remoteTag = cur?.etag || null; break; }
      const next = sharedOf(base); const sent = pending.slice(); applyOps(next, sent);
      next.savedAt = Date.now();
      try {
        const r = await Store.put('state.json', JSON.stringify(next), cur ? { ifMatch: cur.etag } : {});
        remote = sharedOf(next); remoteTag = r.etag || null;
        pending = pending.slice(sent.length); changed = true;
        LS.set('lastSync', Date.now());
        break;
      } catch (e) { if (e.message !== 'conflict') { clearTimeout(syncT); syncT = setTimeout(() => syncState(), 60000); break; } }
    }
    LS.set('remote', remote); LS.set('remoteTag', remoteTag); LS.set('pending', pending);
    return changed;
  })().finally(() => { syncing = null; });
  return syncing;
}
async function pullState() {
  const changed = await syncState();
  if (!changed) return;
  const store = await import('./store.js');
  const s = mergedState();
  const what = SHARED_KEYS.filter((k) => JSON.stringify(store.S.state[k]) !== JSON.stringify(s[k]));
  for (const k of SHARED_KEYS) { store.S.state[k] = s[k]; view[k] = structuredClone(s[k]); }
  store.S.likes = new Set(s.likes); store.S.hidden = new Set(s.hidden);
  for (const k of ['likes', 'playlists', 'hidden']) if (what.includes(k)) store.emit(k);
}

// ------------------------------------------------------------------ the app's /api, answered here
let scanState = { phase: 'done' };
async function handleApi(url, init) {
  const p = new URL(url, location.href).pathname.replace(/^.*\/api\//, '/api/');
  const method = (init?.method || 'GET').toUpperCase();
  const body = init?.body ? JSON.parse(init.body) : null;
  const J = (o) => new Response(JSON.stringify(o), { headers: { 'Content-Type': 'application/json' } });
  if (p === '/api/library') return LIB ? new Response(LIB, { headers: { 'Content-Type': 'application/json' } }) : J({ empty: true });
  if (p === '/api/state' && method === 'GET') { const s = mergedState(); view = structuredClone(s); return J(s); }
  if (p === '/api/state' && method === 'PUT') {
    const ops = [];
    if (body.lastPlayed) view.lastPlayedNext = body.lastPlayed;
    for (const k of ['likes', 'playlists', 'plays', 'hidden', 'skips']) if (k in body) { ops.push(...diff(k, body[k])); view[k] = structuredClone(body[k]); }
    if ('lastPlayed' in body) view.lastPlayed = body.lastPlayed;
    for (const row of body.historyAppend || []) ops.push(['hist', row]);
    let lc = false; for (const k of LOCAL_KEYS) if (k in body) { local[k] = body[k]; lc = true; }
    if (lc) LS.set('local', local);
    queueOps(ops);
    return J({ ok: true });
  }
  if (p === '/api/status') return J(status());
  if (p === '/api/scan' && method === 'POST') { rescan(); return J({ ok: true }); }
  if (p.startsWith('/api/lyrics/')) {   // synced lyrics from LRCLIB, kept on this device
    const u = new URL(url, location.href), id = p.split('/').pop(), key = BASE + 'lyrics/' + id;
    const c = await caches.open('amberx-lyrics');
    const hit = await c.match(key);
    if (hit) { const old = await hit.json(); if (!old.none || Date.now() - old.at < 14 * 864e5) return J(old); }
    try {
      const r = { ...(await lookupLyrics({ a: u.searchParams.get('a'), t: u.searchParams.get('t'), d: +u.searchParams.get('d') || 0 })), at: Date.now() };
      await c.put(key, new Response(JSON.stringify(r)));
      return J(r);
    } catch { return J({ none: true, offline: true }); }
  }
  if (p === '/api/available') return J(navigator.onLine ? { all: true, except: [] } : { all: false, ids: [...downloaded] });
  if (p === '/api/pin') { setPins(body.ids, body.pinned); return J({ ok: true }); }
  if (p === '/api/pins') { const pins = local.pins || []; return J({ pins, done: pins.filter((i) => downloaded.has(i)), queued: dlQueue.slice(), active: dlActive }); }
  if (p === '/api/prefetch') { warm(body?.ids || []); return J({ ok: true }); }
  if (p === '/api/genres') return J({ running: false, done: 0, total: 0, finishedAt: 0, enabled: true, rows: [], counts: {} });
  return J({ ok: true });
}
function status() {
  const on = navigator.onLine;
  return { ssd: false, phone: true, everyone: true, mode: on ? 'cloud' : 'offline', cloud: { installed: true, connected: true, online: on, account: LS.get('who') || '' },
    scan: scanState, library: libStats, stateRev: 0,
    downloads: { queued: dlQueue.length, active: dlActive, failed: 0, pinned: (local.pins || []).length },
    cache: { bytes: 0, pinnedBytes: dlBytes, budget: 0 } };
}

// ------------------------------------------------------------------ downloads (kept on this device, played by the service worker)
let downloaded = new Set(), dlQueue = [], dlActive = 0, dlBytes = 0;
async function scanDownloads() { const c = await caches.open('amberx-audio'); downloaded = new Set((await c.keys()).map((r) => r.url.split('/').pop())); }
function setPins(ids, on) {
  const pins = new Set(local.pins || []);
  for (const id of ids) on ? pins.add(id) : pins.delete(id);
  local.pins = [...pins]; LS.set('local', local);
  if (on) { for (const id of ids) if (!downloaded.has(id) && !dlQueue.includes(id)) dlQueue.push(id); pumpDownloads(); }
  else caches.open('amberx-audio').then((c) => Promise.all(ids.map((id) => c.delete(BASE + 'audio/' + id).then(() => downloaded.delete(id)))));
}
const dlTries = new Map();
async function pumpDownloads() {
  while (dlActive < 2 && dlQueue.length && navigator.onLine) {
    const id = dlQueue.shift(); dlActive++;
    (async () => {
      try {
        const op = pathOf.get(id); if (!op) return;
        const url = (await (await graph(`${itemPath(op)}?select=@microsoft.graph.downloadUrl`)).json())['@microsoft.graph.downloadUrl'];
        const a = await fetch(url); if (!a.ok) throw new Error(a.status);
        const blob = await a.blob();
        await (await caches.open('amberx-audio')).put(BASE + 'audio/' + id, new Response(blob, { headers: { 'Content-Type': blob.type || 'audio/mpeg', 'Content-Length': String(blob.size) } }));
        downloaded.add(id); dlBytes += blob.size;
      } catch { dlTries.set(id, (dlTries.get(id) || 0) + 1); if (dlTries.get(id) < 3) setTimeout(() => { if (!downloaded.has(id) && !dlQueue.includes(id)) { dlQueue.push(id); pumpDownloads(); } }, 30000 * dlTries.get(id)); }
      finally { dlActive--; pumpDownloads(); }
    })();
  }
}
function warm(ids) {
  const items = ids.map((id) => ({ id, op: pathOf.get(id) })).filter((x) => x.op && !downloaded.has(x.id));
  if (items.length) navigator.serviceWorker?.controller?.postMessage({ type: 'resolve', items });
}

// ------------------------------------------------------------------ building the library
// covers go to Apps/Amber/art (so every device has them) and straight into this device's cache
async function putArt(albumId, key, { big, small }) {
  const c = await caches.open('amberx-art');
  await c.put(BASE + 'art/' + albumId + '.jpg', new Response(big, { headers: { 'Content-Type': 'image/jpeg' } }));
  await c.put(BASE + 'art/' + albumId + '_s.jpg', new Response(small, { headers: { 'Content-Type': 'image/jpeg' } }));
  await Store.put(`art/${albumId}.jpg`, big); await Store.put(`art/${albumId}_s.jpg`, small);
  artKeys[albumId] = key;
}
let artKeys = {};
async function buildLibrary(onProgress) {
  const prev = await localGet('scan.json.gz').then((b) => b && gunzipJSON(b)).catch(() => null) || (await storeJSON('scan.json.gz', { gz: true }).catch(() => null))?.data || null;
  artKeys = prev?.art || {};
  const st = mergedState();
  const keepIds = new Set([...(st.likes || []), ...(local.pins || []), ...(st.playlists || []).flatMap((p) => p.tracks || [])]);
  const { lib, cache } = await scanLibrary({
    graph, folders: config.folders, prev, keepIds, onProgress,
    onCheckpoint: (c) => gzipJSON(c).then((b) => localPut('scan.json.gz', b)).catch(() => {}),
    hasArt: async (id, key) => artKeys[id] === key,
    putArt,
  });
  cache.art = artKeys;
  const libGz = await gzipJSON(lib), scanGz = await gzipJSON(cache);
  await localPut('library.json.gz', libGz); await localPut('scan.json.gz', scanGz);
  await Store.put('library.json.gz', libGz);
  Store.put('scan.json.gz', scanGz).catch(() => {});
  config.scannedAt = lib.scannedAt; config.scanV = SCAN_V; LS.set('config', config);
  await Store.put('amber.json', JSON.stringify(config));
  return lib;
}
let rescanning = null;
function rescan() {
  if (rescanning) return rescanning;
  rescanning = buildLibrary((p) => { scanState = p; })
    .then((lib) => { useLibrary(lib); scanState = { phase: 'done', at: Date.now() }; })
    .catch((e) => { scanState = { phase: 'error', error: e.message }; })
    .finally(() => { rescanning = null; });
  return rescanning;
}

// ------------------------------------------------------------------ screens shown before the app
const MS_LOGO = '<svg width="18" height="18" viewBox="0 0 21 21" aria-hidden="true"><path fill="#f25022" d="M0 0h10v10H0z"/><path fill="#7fba00" d="M11 0h10v10H11z"/><path fill="#00a4ef" d="M0 11h10v10H0z"/><path fill="#ffb900" d="M11 11h10v10H11z"/></svg>';
function screen(html, cls = '') {
  let el = $('#phone-gate');
  if (!el) { el = document.createElement('div'); el.id = 'phone-gate'; el.setAttribute('role', 'main'); document.body.appendChild(el); }
  el.className = 'x ' + cls;
  el.innerHTML = `<div class="x-blobs" aria-hidden="true"><i></i><i></i><i></i></div><div class="pg-in">${html}</div>`;
  el.querySelector('h1,h2,button')?.focus?.({ preventScroll: true });
  return el;
}
// the welcome page's picture: a record, three album covers and a little Now Playing card, all drawn in CSS
const HERO_ART = `<div class="x-art" aria-hidden="true">
  <div class="x-vinyl"><span class="pg-logo"></span></div>
  <div class="x-cover c1"><b>Late Night<br>Drive</b></div>
  <div class="x-cover c2"><b>Sunday<br>Records</b></div>
  <div class="x-cover c3"><b>Kitchen<br>Dance Party</b></div>
  <div class="x-np"><div class="x-eq"><i></i><i></i><i></i><i></i></div><div><b>The one you sing in the shower</b><span>Your library · 🎤 lyrics on</span></div></div>
</div>`;
function welcome(msg = '') {
  const iosTab = installKind() === 'ios';
  const el = screen(`<div class="x-hero">
    <div class="x-copy">
      <div class="x-brand"><span class="pg-logo" aria-hidden="true"></span>Amber</div>
      <h1 tabindex="-1">Your music.<br><em>Actually yours.</em></h1>
      <p class="x-lede">Streaming apps rent you songs. Amber plays the ones you already own, straight from your OneDrive, with synced lyrics, mixes and radio. 🎧</p>
      <div class="x-cta">
        <button class="x-btn x-primary" id="pg-ms">${MS_LOGO}<span>Sign in with Microsoft</span></button>
        <button class="x-btn x-ghost" disabled aria-disabled="true">Google Drive · coming soon 🚧</button>
      </div>
      ${msg ? `<p class="pg-err" role="alert">⚠️ ${esc(msg)}</p>` : ''}
      ${iosTab ? `<button class="x-link" data-x-install>📲 On iPhone? Add Amber to your Home Screen first, then sign in there. Saves you doing it twice.</button>` : ''}
      <ul class="x-feats" aria-label="What you get">
        <li><span aria-hidden="true">🎤</span> Lyrics that keep up</li><li><span aria-hidden="true">📻</span> Radio from any song</li>
        <li><span aria-hidden="true">🔀</span> Mixes that don’t reshuffle on you</li><li><span aria-hidden="true">📴</span> Plays offline</li><li><span aria-hidden="true">💸</span> No ads, no subscription</li>
      </ul>
      <details class="x-fine"><summary>🔒 The fine print (it’s short, promise)</summary><p>There’s no Amber server, so there’s nowhere for your stuff to leak to. Your music streams straight from your OneDrive to this device. Amber only <b>reads</b> your music, never changes or deletes it, and keeps its own notes (your library, likes and playlists) in one folder of your OneDrive called Apps/Amber.</p></details>
    </div>
    ${HERO_ART}
  </div>`, 'x-welcome');
  el.querySelector('#pg-ms').addEventListener('click', () => signIn(false));
}
// progress screens update in place, so the record keeps spinning and screen readers aren't re-read the page
const TIPS = ['Tap ♥ on anything and it follows you to every device.', 'Mixes keep their order until you hit refresh. No surprise reshuffles.',
  'Download a playlist and it plays on a plane ✈️', '“Surprise Me” picks one song from your whole library. Feeling brave?',
  'Song radio finds songs in your library that sound like the one you love.', 'Lyrics light up in time with the song 🎤 Karaoke rules apply.'];
function loadingScreen(text, pct, sub = '', o = {}) {
  let el = $('#phone-gate.x-load');
  if (!el) {
    el = screen(`<div class="x-loadbox">
      <div class="x-vinyl big" aria-hidden="true"><span class="pg-logo"></span></div>
      ${o.step ? `<p class="x-step">${esc(o.step)}</p>` : ''}
      <h1 tabindex="-1" class="x-ltitle">${esc(o.title || 'Amber')}</h1>
      <p class="x-phase" aria-live="polite"></p>
      <div class="x-pct" aria-hidden="true"><b></b><span class="x-when"></span></div>
      <div class="pg-bar" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="100"><i></i></div>
      <p class="x-sub"></p>
      <p class="x-note2"></p>
      <p class="x-tip" aria-hidden="true"></p>
    </div>`, 'x-load');
  }
  const q = (s) => el.querySelector(s);
  if (q('.x-phase').textContent !== text) q('.x-phase').textContent = text;
  const bar = q('.pg-bar'), n = pct == null ? null : Math.floor(pct * 100);
  bar.classList.toggle('busy', pct == null);
  if (pct == null) { bar.removeAttribute('aria-valuenow'); bar.firstChild.style.width = ''; }
  else { bar.setAttribute('aria-valuenow', n); bar.firstChild.style.width = Math.max(1, pct * 100).toFixed(1) + '%'; }
  bar.setAttribute('aria-valuetext', [n == null ? null : `${n} percent`, o.when].filter(Boolean).join(', ') || 'Working');
  q('.x-pct').hidden = n == null && !o.when;
  q('.x-pct b').textContent = n == null ? '' : n + '%';
  q('.x-when').textContent = o.when || '';
  q('.x-sub').textContent = sub;
  q('.x-note2').textContent = o.note || '';
  q('.x-tip').textContent = o.tips ? '💡 ' + TIPS[Math.floor(Date.now() / 7000) % TIPS.length] : '';
}
// choose where your music is: your own folders, or ones other people shared with you
const SHARED = { kind: 'shared', id: null, path: '', name: 'Shared with you' };
async function folderPicker() {
  return new Promise((done) => {
    const resume = LS.get('pickResume'); LS.del('pickResume');
    let stack = [{ id: null, path: '', name: 'OneDrive' }];
    const chosen = new Map((resume?.chosen || config?.folders || []).filter((f) => f.id).map((f) => [f.id, f]));
    if (resume) stack.push(SHARED);
    const goLabel = () => chosen.size ? `Let’s go with ${chosen.size} folder${chosen.size === 1 ? '' : 's'} →` : 'Tick a folder to start';
    const crumb = (f, i) => i === 0 ? '☁️ ' + esc(f.name) : f.kind === 'shared' ? '👥 ' + esc(f.name) : esc(f.name);
    // Amber needs one more permission to read folders shared with you: ask Microsoft, then come back here
    const askWide = () => { LS.set('pickResume', { chosen: [...chosen.values()] }); signIn(false, true); };
    const render = async () => {
      const cur = stack[stack.length - 1];
      const el = screen(`<div class="x-picker">
        <p class="x-step">Step 1 of 2</p>
        <h2 tabindex="-1">Where do you keep the good stuff? 🎶</h2>
        <p class="x-lede">Tick the folders with your music. Amber peeks inside every folder within them, so no need to tidy up first.</p>
        <nav class="x-crumbs" aria-label="Folder path">${stack.map((f, i) => i === stack.length - 1 ? `<span aria-current="location">${crumb(f, i)}</span>` : `<button data-crumb="${i}">${crumb(f, i)}</button><span aria-hidden="true">›</span>`).join('')}</nav>
        <div class="pg-list" id="pg-list" aria-busy="true"><div class="pg-spin" aria-hidden="true"></div></div>
        <div class="x-pickfoot">
          <button class="x-btn x-primary" id="pg-go" ${chosen.size ? '' : 'disabled'}>${goLabel()}</button>
          <button class="x-btn x-ghost" id="pg-all">🕵️ Just search my whole OneDrive</button>
        </div>
        <p class="pg-small">Changed your mind later? Settings › Change folders.</p></div>`, 'x-pick');
      el.querySelector('#pg-all').onclick = () => done([{ id: null, path: '', name: 'OneDrive' }]);
      el.querySelector('#pg-go').onclick = () => done([...chosen.values()]);
      el.querySelector('.x-crumbs').onclick = (e) => { const c = e.target.closest('[data-crumb]'); if (c) { stack = stack.slice(0, +c.dataset.crumb + 1); render(); } };
      const list = el.querySelector('#pg-list');
      let kids = [], failed = false, locked = false;
      try {
        if (cur.kind === 'shared') {
          if (!canSeeShared()) locked = true;
          else {
            const r = await graph('/me/drive/sharedWithMe?$top=200');
            if (r.status === 401 || r.status === 403) locked = true;
            else if (!r.ok) throw new Error(r.status);
            else kids = ((await r.json()).value || []).filter((x) => x.remoteItem?.folder).map((x) => ({
              id: x.remoteItem.id, name: x.name || x.remoteItem.name, drive: x.remoteItem.parentReference?.driveId,
              count: x.remoteItem.folder.childCount, from: x.remoteItem.shared?.owner?.user?.displayName || x.remoteItem.createdBy?.user?.displayName || '',
            })).filter((k) => k.drive);
          }
        } else {
          const url = cur.drive ? `/drives/${encodeURIComponent(cur.drive)}/items/${encodeURIComponent(cur.id)}/children?$select=id,name,folder,remoteItem&$top=999`
            : cur.id ? `/me/drive/items/${cur.id}/children?$select=id,name,folder,remoteItem&$top=999` : '/me/drive/root/children?$select=id,name,folder,remoteItem&$top=999';
          const r = await graph(url);
          if (cur.drive && (r.status === 401 || r.status === 403)) locked = true;
          else if (!r.ok) throw new Error(r.status);
          else kids = ((await r.json()).value || []).map((x) =>
            x.folder ? { id: x.id, name: x.name, drive: cur.drive, count: x.folder.childCount }
            // a shared folder you added to your files (“Add shortcut to My files”)
            : x.remoteItem?.folder && x.remoteItem.parentReference?.driveId ? { id: x.remoteItem.id, name: x.name, drive: x.remoteItem.parentReference.driveId, count: x.remoteItem.folder.childCount, shortcut: true }
            : null).filter(Boolean);
        }
        kids.sort((a, b) => a.name.localeCompare(b.name));
      } catch { failed = true; }
      list.removeAttribute('aria-busy');
      const musicy = (n) => /music|musique|songs|audio|mp3|itunes|cd|album/i.test(n);
      const row = (k) => {
        const path = cur.path ? `${cur.path}/${k.name}` : k.name, on = chosen.has(k.id);
        const d = `data-path="${esc(path)}" data-name="${esc(k.name)}" data-drive="${esc(k.drive || '')}"`;
        const icon = k.drive && (k.shortcut || cur.kind === 'shared') ? '👥' : musicy(k.name) ? '🎵' : '📁';
        const from = k.from ? `<span class="x-from">from ${esc(k.from)}</span>` : '';
        return `<div class="pg-row${on ? ' on' : ''}"><label><input type="checkbox" data-pick="${esc(k.id)}" ${d} ${on ? 'checked' : ''}><span class="x-fold" aria-hidden="true">${icon}</span><span class="x-fname">${esc(k.name)}${from}</span></label>${k.count ? `<button class="pg-open" data-open="${esc(k.id)}" ${d} aria-label="Open ${esc(k.name)}">›</button>` : ''}</div>`;
      };
      // at the top of your OneDrive: a way in to the folders people shared with you
      const sharedDoor = !cur.id && !cur.kind && !failed ? `<div class="pg-row pg-door"><button class="pg-doorbtn" data-shared><span class="x-fold" aria-hidden="true">👥</span><span class="x-fname">Shared with you<span class="x-from">Folders family and friends shared with you</span></span><span class="pg-chev" aria-hidden="true">›</span></button></div>` : '';
      list.innerHTML = locked
        ? `<div class="x-empty x-lock"><p>🔑 To play music someone shared with you, Amber needs Microsoft’s OK to read shared folders. It only ever reads them. It never changes or deletes anything.</p><button class="x-btn x-primary x-sm" data-wide style="margin-top:14px">👍 Let Amber read shared folders</button></div>`
        : failed ? `<p class="x-empty">😬 Couldn’t reach OneDrive. Check your connection and give it another go.<br><button class="x-btn x-ghost x-sm" data-retry style="margin-top:12px">🔄 Try again</button></p>`
        : sharedDoor + (kids.length ? kids.map(row).join('')
          : `<p class="x-empty">${cur.kind === 'shared' ? '📭 Nothing shared with you yet. Once someone shares a music folder with your Microsoft account, it shows up here. (Sometimes it takes a minute.)' : '🦗 Nothing but crickets. No folders in here.'}</p>`);
      list.onclick = (e) => {
        if (e.target.closest('[data-retry]')) { render(); return; }
        if (e.target.closest('[data-wide]')) { askWide(); return; }
        if (e.target.closest('[data-shared]')) { stack.push(SHARED); render(); return; }
        const op = e.target.closest('[data-open]');
        if (op) { stack.push({ id: op.dataset.open, path: op.dataset.path, name: op.dataset.name, drive: op.dataset.drive || undefined }); render(); }
      };
      list.onchange = (e) => {
        const cb = e.target.closest('[data-pick]'); if (!cb) return;
        if (cb.checked && cb.dataset.drive && !canSeeShared()) { cb.checked = false; askWide(); return; }
        if (cb.checked) chosen.set(cb.dataset.pick, { id: cb.dataset.pick, path: cb.dataset.path, name: cb.dataset.name, ...(cb.dataset.drive ? { drive: cb.dataset.drive } : {}) }); else chosen.delete(cb.dataset.pick);
        cb.closest('.pg-row').classList.toggle('on', cb.checked);
        const go = el.querySelector('#pg-go'); go.disabled = !chosen.size; go.textContent = goLabel();
      };
      if (resume && cur.kind === 'shared') el.querySelector('h2')?.focus();
    };
    render();
  });
}
const PHASE = { finding: '🔍 Rummaging through your folders', reading: '🕵️ Figuring out who sings what', organizing: '📚 Putting every album back on the right shelf', artwork: '🖼️ Blowing the dust off your album covers', done: '✨ Done' };
// How far along the whole job is. Reading the songs is most of the work, so it gets most of the bar.
const WEIGHT = { finding: [0, 0.05], reading: [0.05, 0.85], organizing: [0.85, 0.87], artwork: [0.87, 1] };
// Time left comes from how fast the last minute went (not since the start, which included listing
// the whole OneDrive), and it's smoothed so the number doesn't jump around.
const est = { phase: null, t: 0, samples: [], left: null, rate: null };
function speed(p) {
  const now = Date.now();
  if (est.phase !== p.phase) Object.assign(est, { phase: p.phase, t: now, samples: [] });
  est.samples.push([now, p.done]);
  while (est.samples.length > 2 && now - est.samples[0][0] > 60000) est.samples.shift();
  const [t0, d0] = est.samples[0], secs = (now - t0) / 1000;
  if (secs < 8 || p.done - d0 < 10) return null;   // too early to tell
  const r = (p.done - d0) / secs;
  est.rate = est.rate == null ? r : est.rate * 0.7 + r * 0.3;
  return est.rate;
}
function niceTime(s) {
  if (s < 50) return 'Less than a minute left';
  const m = Math.round(s / 60);
  if (m < 60) return `About ${m} minute${m === 1 ? '' : 's'} left`;
  const h = Math.floor(m / 60), mm = Math.round((m % 60) / 5) * 5;
  return `About ${h} hour${h === 1 ? '' : 's'}${mm ? ` ${mm} min` : ''} left`;
}
function scanScreen(p) {
  const [a, b] = WEIGHT[p.phase] || [0, 1];
  const part = p.total ? Math.min(1, p.done / p.total) : 0;
  const overall = p.phase === 'finding' ? null : a + (b - a) * part;
  const rate = speed(p);
  let left = null;
  if (rate && p.total && (p.phase === 'reading' || p.phase === 'artwork')) {
    left = (p.total - p.done) / rate;
    // covers still to come after the songs: about one album per 12 songs, fetched at a similar speed
    if (p.phase === 'reading') left += (p.total / 12) / rate;
    est.left = est.left == null ? left : est.left * 0.8 + left * 0.2;   // smooth it
    left = est.left;
  } else if (p.phase !== est.lastPhase) est.left = null;
  est.lastPhase = p.phase;
  const count = p.phase === 'finding' ? `${p.done.toLocaleString()} files found so far`
    : p.phase === 'reading' ? `${p.done.toLocaleString()} of ${p.total.toLocaleString()} songs`
    : p.phase === 'artwork' && p.total ? `${p.done.toLocaleString()} of ${p.total.toLocaleString()} albums` : '';
  const when = p.phase === 'finding' ? 'Counting your songs first…' : p.phase === 'organizing' ? 'Almost there…'
    : left != null ? niceTime(left) : 'Working out the time left…';
  loadingScreen(`${PHASE[p.phase] || 'Working'}…`, overall, count, { step: 'Step 2 of 2', title: 'Building your library', tips: true, when,
    note: 'First time only. You can use your computer meanwhile, but keep this tab open and don’t let the computer sleep.' });
}

// ------------------------------------------------------------------ installing Amber as an app
let installEvent = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; refreshInstall(); });
addEventListener('appinstalled', () => { installEvent = null; LS.set('installed', 1); refreshInstall(); });
const UA = navigator.userAgent;
const IS_IOS = /iPhone|iPad|iPod/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1);
const IS_MAC = /Macintosh/.test(UA) && !IS_IOS;
const IS_SAFARI = /Safari\//.test(UA) && !/Chrome|Chromium|CriOS|FxiOS|EdgiOS|Edg\//.test(UA);
const FORCE_KIND = TEST && new URLSearchParams(location.search).get('kind');   // test mode: preview another device's install steps
function installKind() {
  if (FORCE_KIND) return FORCE_KIND;
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone || window.webkit?.messageHandlers?.amber || LS.get('installed')) return null;
  if (installEvent) return 'prompt';
  if (IS_IOS) return IS_SAFARI ? 'ios' : 'ios-other';
  if (IS_MAC) return IS_SAFARI ? 'mac-safari' : 'mac';
  return 'other';
}
const INSTALL_PITCH = {
  prompt: 'One click and Amber gets its own window, icon and media keys. No App Store involved.',
  ios: 'Put Amber on your Home Screen. It opens full screen, like a real app, because it basically is one.',
  'ios-other': 'Put Amber on your Home Screen. It opens full screen, like a real app, because it basically is one.',
  'mac-safari': 'Give Amber its own Dock icon and window, and keep playing with the browser closed.',
  mac: 'Give Amber its own Dock icon and window, and keep playing with the browser closed.',
  other: 'Give Amber its own icon and window, so it’s one tap away.',
};
const SHARE_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>';
const MAC_STEPS = `<li><b>Download</b> <a class="x-btn x-primary x-sm" href="Amber-for-Mac.zip" download>🍎 Amber for Mac</a></li>
  <li>Open the zip and drag <b>Amber</b> into <b>Applications</b>.</li>
  <li>The first time, macOS says it can’t check Amber (it isn’t from the App Store yet). Open <b>System Settings › Privacy &amp; Security</b>, scroll down and choose <b>Open Anyway</b>. Just once, promise.</li>`;
function installSteps(kind) {
  if (kind === 'ios') return `<ol class="x-steps"><li>Tap <b>Share</b> <span class="x-key">${SHARE_ICON}</span> in Safari’s toolbar.</li><li>Scroll down and tap <b>Add to Home Screen</b> <span class="x-key">➕</span></li><li>Tap <b>Add</b>. Done! Amber now lives on your Home Screen 🏠</li></ol><p class="x-note">Then open Amber from your Home Screen. You may need to sign in once more there (Apple’s rules, not ours 🤷).</p>`;
  if (kind === 'ios-other') return `<p>Apple only lets <b>Safari</b> add apps to the Home Screen 🙄 Open this page in Safari, then tap Share › Add to Home Screen.</p><button class="x-btn x-ghost x-sm" data-x-copy>🔗 Copy the link</button>`;
  if (kind === 'mac-safari') return `<p class="x-or">The quick way</p><ol class="x-steps"><li>In Safari’s menu bar, choose <b>File › Add to Dock…</b></li><li>Click <b>Add</b>. Amber appears in your Dock 🎉</li></ol><p class="x-or">Or get the Mac app</p><ol class="x-steps">${MAC_STEPS}</ol>`;
  if (kind === 'mac') return `<ol class="x-steps">${MAC_STEPS}</ol><p class="x-note">Using Chrome or Edge? You can also choose <b>Install Amber</b> from the browser’s menu.</p>`;
  return `<p>Open your browser’s menu (⋮ or ⋯) and choose <b>Install app</b> or <b>Add to Home screen</b>.</p>`;
}
async function installNow() {
  const kind = installKind();
  if (kind === 'prompt') { installEvent.prompt(); const r = await installEvent.userChoice.catch(() => null); if (r?.outcome === 'accepted') { installEvent = null; LS.set('installed', 1); refreshInstall(); } return; }
  let d = $('#x-sheet');
  if (!d) { d = document.createElement('dialog'); d.id = 'x-sheet'; d.setAttribute('aria-labelledby', 'x-sheet-h'); document.body.appendChild(d); }
  d.innerHTML = `<div class="x-sheet-in"><button class="x-close" data-x-close aria-label="Close">✕</button>
    <div class="x-sheet-top"><span class="pg-logo" aria-hidden="true"></span><div><h2 id="x-sheet-h">Install Amber 📲</h2><p>${esc(INSTALL_PITCH[kind] || INSTALL_PITCH.other)}</p></div></div>
    ${installSteps(kind)}</div>`;
  d.onclick = async (e) => {
    if (e.target === d || e.target.closest('[data-x-close]')) d.close();
    if (e.target.closest('[data-x-copy]')) { await navigator.clipboard?.writeText(location.href.split('#')[0]).catch(() => {}); e.target.closest('[data-x-copy]').textContent = '✅ Copied — now paste it into Safari'; }
  };
  d.showModal();
}
function installCard(where) {
  const kind = installKind(); if (!kind) return '';
  return `<section class="x-install ${where}" aria-labelledby="x-inst-${where}">
    <span class="pg-logo" aria-hidden="true"></span>
    <div class="x-inst-txt"><h2 id="x-inst-${where}">Amber looks even better as an app 📲</h2><p>${esc(INSTALL_PITCH[kind])}</p></div>
    <div class="x-inst-btns"><button class="x-btn x-primary x-sm" data-x-install>${kind === 'prompt' ? 'Install' : 'Show me how'}</button>${where === 'home' ? '<button class="x-btn x-ghost x-sm" data-x-nope>Not now</button>' : ''}</div>
  </section>`;
}
function refreshInstall() {
  const pill = $('#x-install'); if (pill) pill.hidden = !installKind();
  if (!installKind()) document.querySelectorAll(".x-install-wrap, .x-install").forEach((c) => c.remove());
}

// ------------------------------------------------------------------ Settings
window.AmberPhone = {
  afterRender(route, v) {
    refreshInstall();
    // a friendly install card at the very end of Home: it sits in the page, never on top of it
    if (route.name === 'home' && Date.now() - (LS.get('installNope') || 0) > 14 * 864e5) {
      const html = installCard('home'); if (html) (v.querySelector('.page-top') || v).insertAdjacentHTML('beforeend', `<div class="pad x-install-wrap">${html}</div>`);
    }
  },
  settings() {
    const lastSync = LS.get('lastSync');
    const mb = (b) => (b / 1e6).toFixed(0) + ' MB';
    const sc = scanState, scanning = sc.phase && !['done', 'error'].includes(sc.phase);
    const folders = (config?.folders || []).map((f) => `<span class="x-chip">${f.id ? (f.drive ? '👥 ' : '📁 ') + esc(f.name || f.path) : '☁️ Your whole OneDrive'}</span>`).join('');
    const n = (x) => (x || 0).toLocaleString();
    const st = libStats || {};
    const ago = (t) => { if (!t) return 'never'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString(); };
    const card = (ico, title, body, cls = '') => `<section class="set-card x-card ${cls}"><div class="x-card-h"><span class="x-ico" aria-hidden="true">${ico}</span><h2>${title}</h2></div>${body}</section>`;
    const kind = installKind();
    return `<div class="bg-wash"></div><div class="page-top pad x-set">
      <header class="x-set-head"><h1 class="h1">Settings</h1><p>The control room 🎛️ Nothing in here can touch your actual music. Promise.</p></header>
      <div class="x-grid">
      ${card('🎵', 'Your music', `<div class="x-stats"><div><b>${n(st.tracks)}</b><span>songs</span></div><div><b>${n(st.albums)}</b><span>albums</span></div><div><b>${n(st.artists)}</b><span>artists</span></div></div>
        <div class="x-chips"><span class="x-muted">From</span> ${folders || '—'}</div>
        <p class="x-muted" aria-live="polite">${scanning ? `${PHASE[sc.phase] || 'Working'}… ${sc.total ? `${n(sc.done)} of ${n(sc.total)}` : ''}` : sc.phase === 'error' ? `😬 The last check didn’t finish (${esc(sc.error)}).` : `Last checked ${ago(config?.scannedAt)}. New songs show up by themselves once a day.`}</p>
        <div class="set-row"><button class="pill-btn" data-x-rescan ${scanning ? 'disabled' : ''}>🔄 Look for new music</button><button class="pill-btn" data-x-folders ${scanning ? 'disabled' : ''}>📁 Change folders</button></div>`, 'x-wide')}
      ${card('🔁', 'Your devices', `<p class="x-status ${pending.length ? 'wait' : 'ok'}"><i aria-hidden="true"></i>${pending.length ? `${pending.length} change${pending.length === 1 ? '' : 's'} waiting to sync` : 'All synced ✨'}${lastSync ? ` · ${ago(lastSync)}` : ''}</p>
        <p class="x-muted">Likes, playlists and plays follow you to every phone, computer and Mac where you sign in${LS.get('who') ? ` as <b>${esc(LS.get('who'))}</b>` : ''}.</p>
        <div class="set-row"><button class="pill-btn" data-x-sync>Sync now</button></div>`)}
      ${card('📥', 'Downloads', `<p><b class="x-big">${n(downloaded.size)}</b> song${downloaded.size === 1 ? '' : 's'} saved on this device${dlBytes ? ` · ${mb(dlBytes)}` : ''}</p>
        <p class="x-muted">${downloaded.size ? 'Ready for planes, trains and dodgy Wi-Fi ✈️' : 'Tap ⬇ on any album or playlist to keep it for when you’re offline.'}</p>
        <div class="set-row"><a class="pill-btn" href="#/downloads">See downloads</a></div>`)}
      ${kind ? card('📲', 'Install Amber', `<p class="x-muted">${esc(INSTALL_PITCH[kind])}</p><div class="set-row"><button class="pill-btn x-hot" data-x-install>${kind === 'prompt' ? 'Install Amber' : 'Show me how'}</button>${IS_MAC && kind !== 'mac' ? '<a class="pill-btn" href="Amber-for-Mac.zip" download>🍎 Mac app</a>' : ''}</div>`) : card('📲', 'Installed', '<p class="x-muted">You’re using the Amber app. Look at you, all organised 😎</p>')}
      ${card('🔒', 'Privacy', `<p class="x-muted">Amber has no server, so there’s literally nowhere for your data to leak to. Music streams straight from your OneDrive to this device. Amber only reads your music and writes to its own folder, Apps/Amber. Lyrics come from LRCLIB and covers from Apple’s iTunes catalogue, looked up by song name.</p>`, 'x-wide')}
      </div>
      <footer class="x-set-foot"><button class="pill-btn x-out" data-x-signout>👋 Sign out</button><p>Made with ♥ for people who still own their music.</p></footer>
    </div>`;
  },
};
document.addEventListener('click', async (e) => {
  const np = e.target.closest('body.phone #player .np');
  if (np && !e.target.closest('button') && !e.target.closest('[data-fullplayer]')) { e.preventDefault(); np.querySelector('[data-fullplayer]')?.click(); return; }
  const ui = () => import('./ui.js');
  if (e.target.closest('[data-x-install]')) { installNow(); return; }
  if (e.target.closest('[data-x-nope]')) { LS.set('installNope', Date.now()); (e.target.closest('.x-install-wrap') || e.target.closest('.x-install'))?.remove(); (await ui()).toast?.('No worries. It’s in Settings if you change your mind 👍'); return; }
  if (e.target.closest('[data-x-signout]')) { LS.del('tok'); LS.del('scope'); LS.del('config'); LS.del('remote'); LS.del('remoteTag'); await kvSet('token', null); await kvSet('auth', null); for (const k of await caches.keys()) if (/^amberx-(data|art|lyrics)/.test(k)) await caches.delete(k); location.href = BASE; }
  if (e.target.closest('[data-x-sync]')) { await pullState(); (await ui()).toast?.(pending.length ? 'Couldn’t reach OneDrive — will try again soon' : 'Synced'); }
  if (e.target.closest('[data-x-rescan]')) { rescan(); (await ui()).toast?.('Looking for new music — you can keep listening'); setTimeout(() => dispatchEvent(new HashChangeEvent('hashchange')), 300); }
  if (e.target.closest('[data-x-folders]')) { const f = await folderPicker(); config.folders = f; config.scanV = 0; LS.set('config', config); location.reload(); }
});

// ------------------------------------------------------------------ start
(async () => {
  if (MOBILE) document.body.classList.add('phone');
  document.body.classList.add('everyone');
  const fitScreen = () => {
    if (!MOBILE) return;
    const portrait = innerHeight >= innerWidth, sc = window.screen;
    const full = portrait ? Math.max(sc.height, sc.width) : Math.min(sc.height, sc.width);
    const gap = full - innerHeight, fix = navigator.standalone && gap > 0 && gap < 90;
    document.documentElement.style.setProperty('--app-h', fix ? full + 'px' : '100%');
    document.documentElement.style.setProperty('--app-gap', fix ? gap + 'px' : '0px');
  };
  fitScreen(); addEventListener('resize', fitScreen);
  if (!('serviceWorker' in navigator)) return welcome('This browser can’t run Amber. Try Safari, Chrome, Edge or Firefox.');
  {
    const hadWorker = !!navigator.serviceWorker.controller, t0 = Date.now();
    let updatePending = false;
    const applyUpdate = async () => { const pl = await import('./player.js').catch(() => null); if (!pl?.P?.playing && !rescanning && !$('#phone-gate')) location.reload(); };
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!hadWorker) return; updatePending = true; if (Date.now() - t0 < 5000) location.reload(); else applyUpdate(); });
    document.addEventListener('visibilitychange', async () => { if (document.visibilityState !== 'visible') return; if (updatePending) return applyUpdate(); (await navigator.serviceWorker.getRegistration())?.update().catch(() => {}); });
    try { const reg = await navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' }); if (hadWorker) reg.update().catch(() => {}); }
    catch (e) { return welcome(`Amber couldn’t start its player (${e.message}). Try reloading the page.`); }
    if (!navigator.serviceWorker.controller) await new Promise((ok) => { navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true }); setTimeout(ok, 3000); });
    navigator.serviceWorker.addEventListener('message', async (e) => { if (e.data?.type === 'need-token') e.source?.postMessage({ type: 'token', id: e.data.id, token: await token() }); });
  }
  try {
    const r = await finishRedirect();
    if (r?.error && !((r.silent || LS.get('pickResume')) && LS.get('tok')?.access)) return welcome(r.silent ? '' : r.error === 'access_denied' ? 'Sign-in was cancelled.' : `Sign-in didn’t finish (${r.error}).`);
  } catch (e) { return welcome(e.message); }
  if (!clientId() && !TEST) return welcome('This copy of Amber isn’t set up for Microsoft sign-in yet.');
  let tk = await token();
  if (!tk && navigator.onLine) { if (LS.get('tok')?.refresh === null && LS.get('who')) return signIn(true); return welcome(); }
  if (!LS.get('who') && tk) graph('/me?$select=userPrincipalName,mail').then((r) => r.json()).then((j) => j.userPrincipalName && LS.set('who', j.userPrincipalName)).catch(() => {});
  await kvSet('token', { access: tk, exp: LS.get('tok')?.exp || 0 }); await saveAuth(LS.get('tok')?.refresh);
  if (TEST) { await kvSet('test', 1); await kvSet('graphBase', GRAPH); }

  try {
    // this device's copy first (opens instantly, works offline), then OneDrive's
    let libBlob = await localGet('library.json.gz');
    if (!config && navigator.onLine) { loadingScreen('📚 Opening your library…'); config = (await storeJSON('amber.json').catch(() => null))?.data || null; if (config) LS.set('config', config); }
    if (!libBlob && config && navigator.onLine) {
      const m = await Store.get('library.json.gz');
      if (m) { loadingScreen('📥 Fetching your library. First time on this device only.'); const r = await fetch(m.url); if (r.ok) { libBlob = await r.blob(); await localPut('library.json.gz', libBlob); } }
    }
    if (!config) {   // first time: choose folders, then build the library
      const folders = await folderPicker();
      config = { folders, created: Date.now() }; LS.set('config', config);
    }
    if (LS.get('pickResume')) { const f = await folderPicker(); config.folders = f; config.scanV = 0; LS.set('config', config); return location.reload(); }
    if (libBlob) useLibrary(await gunzipJSON(libBlob));
    else {
      const t0 = Date.now();
      scanScreen({ phase: 'finding', done: 0, total: 0 });
      const lib = await buildLibrary((p) => scanScreen(p));
      useLibrary(lib);
      if (!lib.tracks.length) { config = null; LS.del('config'); return welcome('No songs in those folders 🤔 Amber plays MP3, M4A, AAC, WAV, FLAC and OGG files. Try another folder?'); }
    }
  } catch (e) {
    if (e.message === 'signed-out') return welcome();
    return welcome(`Couldn’t open your library: ${e.message}`);
  }
  await syncState().catch(() => {});
  await scanDownloads();

  window.AmberSrc = (id) => `audio/${id}?o=${encodeURIComponent(pathOf.get(id) || '')}`;
  const realFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const u = typeof input === 'string' ? input : input.url;
    if (/^\/api\//.test(u) || u.startsWith(location.origin + '/api/')) return handleApi(u, init);
    return realFetch(input, init);
  };
  $('#phone-gate')?.remove();
  await import('./app.js');
  if (MOBILE) await import('./touch.js');
  if (location.hash === '' || location.hash === '#/') location.hash = '/home';
  for (const id of local.pins || []) if (!downloaded.has(id) && !dlQueue.includes(id)) dlQueue.push(id);
  pumpDownloads();
  // new music: look again once a day while Amber is open
  // and straight away (in the background) if this library was made by an older scanner that missed song details
  if (navigator.onLine && (config.scanV !== SCAN_V || Date.now() - (config.scannedAt || 0) > 20 * 3600e3)) setTimeout(() => rescan(), config.scanV !== SCAN_V ? 5000 : 15000);
  setInterval(() => { if (document.visibilityState === 'visible') pullState(); }, 20000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pullState(); else syncState(); });
  addEventListener('online', () => { syncState(); pumpDownloads(); });
})();
