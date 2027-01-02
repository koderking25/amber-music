// Amber for everyone: builds your library straight from your OneDrive, in the browser.
//  1. list every music file in the folders you chose (and the cover pictures next to them)
//  2. read each song's tags: just its first few KB, a few songs at a time
//  3. sort it all into artists, albums and collections, with the same rules as the Mac app (organize.js)
//  4. make each album's cover from a folder picture or the one inside its songs
// Nothing is changed in your OneDrive except Amber's own folder (Apps/Amber).
import { readTags, readPicture } from './id3.js';
import { organize, pickFolderImage, COLLECTIONS as MAC_COLLECTIONS } from './organize.js';

export const SCAN_V = 2;   // 2: song details are read again (version 1 couldn't get download links, so many songs had none)
const AUDIO = /\.(mp3|m4a|aac|wav|flac|ogg|opus)$/i;
const TAGGED = /\.mp3$/i;
const IMG = /\.(jpe?g|png)$/i;

// what each collection is called for everyone (the Mac app's names fit one person's folders)
export const COLLECTIONS = { ...MAC_COLLECTIONS, creations: 'My Recordings', shows: 'Podcasts & Audiobooks', sounds: 'Sounds', spiritual: 'Spiritual' };
// which collection a file belongs in, from its folders and name. Anything else is music: people pick music folders.
export function collectionFor(rel, hasArtist) {
  const r = rel.toLowerCase();
  if (/(podcast|audiobook|audio book|livre audio|h[öo]rbuch|audiolibro|\/episodes?\b|lecture|sermon|interview|radio show|morning show)/.test(r)) return 'shows';
  if (/(sound ?effects?|\bsfx\b|ringtones?|sonneries?|\bsamples?\b|\bloops?\b|foley|ambien(ce|t)|white noise|notification sounds|game sounds)/.test(r)) return 'sounds';
  if (/(comedy|stand.?up|humou?r|sketch(es)?\b)/.test(r)) return 'comedy';
  if (/(\bkids\b|children|enfants|comptines|nursery|lullab|berceuse|\bbaby\b|kinder)/.test(r)) return 'kids';
  if (/(quran|qur'an|coran|recitation|tilawa|bible reading)/.test(r)) return 'spiritual';
  if (/(voice memos?|\/recordings?\/|my recordings|enregistrements?|\/bounces?\/|\/stems\/|mixdown)/.test(r)) return 'creations';
  return 'music';
}

// short, stable ids (the same file always gets the same id, even if it's renamed or moved)
export function hid(s) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const b = new Uint8Array(8); new DataView(b.buffer).setUint32(0, h1 >>> 0); new DataView(b.buffer).setUint32(4, h2 >>> 0);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
}

// ---------------------------------------------------------------- OneDrive
// graph(path, opts) → fetch Response, signed in (from everyone.js)
async function graphJSON(graph, path, opts) {
  for (let attempt = 0; ; attempt++) {
    const r = await graph(path, opts);
    if (r.ok) return r.json();
    if ((r.status === 429 || r.status >= 500) && attempt < 5) { await sleep((Number(r.headers.get('Retry-After')) || 2 ** attempt) * 1000); continue; }
    throw new Error(`OneDrive said ${r.status}`);
  }
}

// files in folders someone shared with you live in their OneDrive: file id → that drive
const driveOf = new Map();
const itemUrl = (id) => driveOf.has(id) ? `/drives/${encodeURIComponent(driveOf.get(id))}/items/${encodeURIComponent(id)}` : `/me/drive/items/${id}`;
// every file under a folder: [{ id, name, size, mtime, path }] with paths relative to the top of your OneDrive
// (for a shared folder: relative to the folder itself, starting with its name)
async function listFolder(graph, folder, onPage) {
  const out = [];
  const sel = '$select=id,name,size,file,folder,parentReference,lastModifiedDateTime,deleted&$top=1000';
  const shared = !!folder.drive;
  let url = shared ? `/drives/${encodeURIComponent(folder.drive)}/items/${encodeURIComponent(folder.id)}/delta?${sel}`
    : folder.id ? `/me/drive/items/${folder.id}/delta?${sel}` : `/me/drive/root/delta?${sel}`;
  const paths = new Map();   // folder id → path (in case a page doesn't carry parentReference.path)
  if (folder.id) paths.set(folder.id, folder.path || '');
  while (url) {
    const j = await graphJSON(graph, url);
    for (const it of j.value || []) {
      if (it.deleted) continue;
      const pref = it.parentReference || {};
      // the shared folder itself (its path in the owner's OneDrive means nothing here)
      if (shared && it.id.toLowerCase() === String(folder.id).toLowerCase()) { paths.set(it.id, folder.path || folder.name || ''); continue; }
      let parent = !shared && pref.path != null ? pref.path.replace(/^\/drive\/root:?/, '').replace(/^\//, '') : paths.get(pref.id);
      if (parent == null) parent = '';
      const p = parent ? `${parent}/${it.name}` : it.name;
      if (it.folder) { paths.set(it.id, it.root ? '' : p); continue; }
      if (!it.file) continue;
      if (AUDIO.test(it.name) || IMG.test(it.name)) {
        if (shared) driveOf.set(it.id, folder.drive);
        out.push({ id: it.id, name: it.name, size: it.size || 0, mtime: Date.parse(it.lastModifiedDateTime) || 0, path: p });
      }
    }
    onPage?.(out.length);
    url = j['@odata.nextLink'] || null;
  }
  return out;
}

// pre-signed download links for up to 20 files per request (they last about an hour)
async function downloadUrls(graph, ids) {
  const res = new Map();
  for (let attempt = 0; attempt < 4 && ids.some((id) => !res.has(id)); attempt++) {
    const want = ids.filter((id) => !res.has(id));
    const body = { requests: want.map((id, k) => ({ id: String(k), method: 'GET', url: `${itemUrl(id)}?$select=id,size,content.downloadUrl` })) };
    let j;
    try { j = await graphJSON(graph, '/$batch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); } catch { await sleep(1500 * (attempt + 1)); continue; }
    let wait = 0;
    for (const r of j.responses || []) {
      const id = want[+r.id];
      const link = r.body?.['@microsoft.graph.downloadUrl'] || r.body?.['@content.downloadUrl'];
      if (r.status === 200 && link) res.set(id, link);
      else if (r.status === 404) res.set(id, null);
      else if (r.status === 429) wait = Math.max(wait, Number(r.headers?.['Retry-After']) || 2);
    }
    if (wait) await sleep(wait * 1000);
  }
  return res;
}

// read bytes [offset, offset+length) of a file from its download link
function reader(url, size) {
  return async (offset, length) => {
    const end = Math.min(size ? size - 1 : offset + length - 1, offset + length - 1);
    if (end < offset) return new Uint8Array(0);
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await fetch(url, { headers: { Range: `bytes=${offset}-${end}` }, signal: AbortSignal.timeout(30000) });
        if (!r.ok) throw new Error('read ' + r.status);
        if (r.status === 206 || !r.body) return new Uint8Array(await r.arrayBuffer());
        // the server sent the whole file: keep only the part we asked for
        const rd = r.body.getReader(); const parts = []; let got = 0;
        while (got < end + 1) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; }
        rd.cancel().catch(() => {});
        const all = new Uint8Array(got); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
        return all.subarray(offset, end + 1);
      } catch (e) { if (attempt >= 2) throw e; await sleep(800 * (attempt + 1)); }
    }
  };
}

// ---------------------------------------------------------------- covers
async function resize(blob, max, quality) {
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  let canvas;
  if (typeof OffscreenCanvas !== 'undefined') canvas = new OffscreenCanvas(w, h);
  else { canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; }
  const ctx = canvas.getContext('2d'); ctx.drawImage(bmp, 0, 0, w, h); bmp.close?.();
  if (canvas.convertToBlob) return canvas.convertToBlob({ type: 'image/jpeg', quality });
  return new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', quality));
}
export async function coverFiles(blob) {
  const big = await resize(blob, 600, 0.82);
  const small = await resize(big, 160, 0.75);
  return { big, small };
}

// ---------------------------------------------------------------- the scan
// opts: { graph, folders: [{ id, path }], prev (last scan's cache), keepIds, onProgress({ phase, done, total }),
//         hasArt(albumId, key) → bool, putArt(albumId, key, { big, small }) }
export async function scanLibrary(opts) {
  const { graph, folders, keepIds = new Set(), onProgress = () => {} } = opts;
  const prev = opts.prev?.v === SCAN_V ? opts.prev.items || {} : {};
  const P = { phase: 'finding', done: 0, total: 0 };
  const tell = () => onProgress({ ...P });
  tell();

  // 1. list
  driveOf.clear();
  const seenIds = new Set(), files = [];
  for (const f of folders) {
    const list = await listFolder(graph, f, (n) => { P.done = files.length + n; tell(); });
    for (const it of list) if (!seenIds.has(it.id)) { seenIds.add(it.id); files.push(it); }
  }
  const audio = files.filter((f) => AUDIO.test(f.name));
  const imgs = new Map(), imgByPath = new Map();
  for (const f of files) if (IMG.test(f.name)) {
    const dir = '/' + f.path.split('/').slice(0, -1).join('/');
    if (!imgs.has(dir)) imgs.set(dir, []);
    imgs.get(dir).push(f.name); imgByPath.set('/' + f.path, f);
  }

  // 2. tags (only for songs that are new or changed since last time)
  const items = {};
  const todo = [];
  for (const f of audio) {
    const old = prev[f.id];
    if (old && old.s === f.size && old.m === f.mtime && old.t && !old.retry) items[f.id] = { ...old, p: f.path };
    else if (!TAGGED.test(f.name)) items[f.id] = { p: f.path, s: f.size, m: f.mtime, t: { bad: true } };
    else todo.push(f);
  }
  Object.assign(P, { phase: 'reading', done: audio.length - todo.length, total: audio.length }); tell();
  let lastSave = Date.now();
  const links = new Map();   // file id → { u: download link, at } (links last about an hour)
  const groups = []; for (let i = 0; i < todo.length; i += 20) groups.push(todo.slice(i, i + 20));
  await pool(groups, 6, async (g) => {   // 6 groups × 4 songs = 24 songs read at once
    const urls = await downloadUrls(graph, g.map((f) => f.id));
    for (const [id, u] of urls) if (u) links.set(id, { u, at: Date.now() });
    await pool(g, 4, async (f) => {
      const url = urls.get(f.id);
      let rec = { p: f.path, s: f.size, m: f.mtime, t: { bad: true }, retry: 1 };   // couldn't read it: try again next scan
      if (url) {
        try {
          const { tags, pic } = await readTags(reader(url, f.size), f.size);
          rec = { p: f.path, s: f.size, m: f.mtime, t: tags, ...(pic ? { pic } : {}) };
        } catch {}
      }
      items[f.id] = rec;
      P.done++; if (P.done % 25 === 0 || P.done === P.total) tell();
      if (opts.onCheckpoint && Date.now() - lastSave > 60000) { lastSave = Date.now(); opts.onCheckpoint({ v: SCAN_V, at: lastSave, items: { ...items } }); }
    });
  });

  // 3. organize, exactly like the Mac app does
  Object.assign(P, { phase: 'organizing', done: 0, total: 0 }); tell();
  const byFile = new Map();
  const raw = Object.entries(items).map(([id, it]) => {
    const r = { id, file: '/' + it.p, size: it.s, mtime: it.m, tags: it.t || { bad: true }, ...(driveOf.has(id) ? { q: `@id/${driveOf.get(id)}/${id}` } : {}) };
    byFile.set(r.file, { id, it }); return r;
  });
  raw.sort((a, b) => (/possible duplicates/i.test(a.file) - /possible duplicates/i.test(b.file)) || a.file.localeCompare(b.file));
  const sizeOf = (p) => imgByPath.get(p)?.size || 0;
  const { tracks, albums, dupes } = organize(raw, {
    keepIds, log: () => {}, home: '/\u0000no-home', odRoot: '', ssdRoot: '/',
    trackId: (r) => hid('od:' + r.id), albumId: (dir) => hid('album:' + dir),
    folderImage: (dir) => pickFolderImage(dir, imgs, sizeOf), collectionFor,
  });

  // 4. covers: a picture in the folder first, else the one inside the album's first songs
  const artJobs = albums.filter((a) => a.img || a.emb?.length);
  Object.assign(P, { phase: 'artwork', done: 0, total: artJobs.length }); tell();
  const fresh = (id) => { const l = links.get(id); return l && Date.now() - l.at < 40 * 60e3 ? l.u : undefined; };
  const urlFor = async (id) => { let u = fresh(id); if (u === undefined) { const m = await downloadUrls(graph, [id]); u = m.get(id) || null; if (u) links.set(id, { u, at: Date.now() }); } return u; };
  {   // links for every cover we'll need, 20 per request, before starting
    const want = new Set();
    for (const al of artJobs) {
      if (al.img) { const f = imgByPath.get(al.img); if (f) want.add(f.id); }
      const hit = (al.emb || []).map((file) => byFile.get(file)).find((h) => h?.it.pic); if (hit) want.add(hit.id);
    }
    const ids = [...want].filter((id) => fresh(id) === undefined), chunks = [];
    for (let i = 0; i < ids.length; i += 20) chunks.push(ids.slice(i, i + 20));
    await pool(chunks, 4, async (c) => { const m = await downloadUrls(graph, c).catch(() => new Map()); for (const [id, u] of m) if (u) links.set(id, { u, at: Date.now() }); });
  }
  await pool(artJobs, 8, async (al) => {
    try {
      const key = al.img || (al.emb || []).join('|');
      if (await opts.hasArt?.(al.id, key)) { al.art = true; return; }
      let blob = null;
      if (al.img) {
        const f = imgByPath.get(al.img);
        if (f && f.size < 15e6) { const u = await urlFor(f.id); if (u) { const r = await fetch(u); if (r.ok) blob = await r.blob(); } }
      }
      for (const file of al.emb || []) {
        if (blob) break;
        const hit = byFile.get(file); if (!hit?.it.pic) continue;
        const u = await urlFor(hit.id); if (!u) continue;
        blob = await readPicture(reader(u, hit.it.s), hit.it.pic).catch(() => null);
      }
      if (!blob) return;
      const files = await coverFiles(blob);
      await opts.putArt?.(al.id, key, files);
      al.art = true;
    } catch {} finally { P.done++; tell(); }
  });

  // the library, in the same shape the Mac app publishes for the phone
  const fileOf = new Map(raw.map((r) => [hid('od:' + r.id), r]));
  const lib = {
    version: 1, scannedAt: Date.now(), collections: COLLECTIONS, everyone: 1, phone: 1,
    albums: albums.map(({ dir, img, emb, syn, ...a }) => a),
    tracks: tracks.map(({ dir, alt, pic, alb, grp, rip, p, o, s, m, mp, ...t }) => ({ ...t, ad: m, od: 1, op: fileOf.get(t.i)?.q || fileOf.get(t.i)?.file.slice(1) || o })),
    stats: { files: audio.length, tracks: tracks.length, dupes, albums: albums.length },
    artistInfo: {}, related: {},
  };
  P.phase = 'done'; tell();
  return { lib, cache: { v: SCAN_V, at: Date.now(), items } };
}
