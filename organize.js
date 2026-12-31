// Amber — how a pile of song files becomes a tidy library: real titles and artists from tags, file and
// folder names; duplicates merged; albums made from folders; songs sorted into Music, Shows, Sounds…
// Shared by the Mac app (scan.js reads the files, then calls organize) and the web app (which reads
// tags straight from OneDrive). No file access here, so it runs the same in Node and in a browser.
import path from './path.js';

// YouTube-style names: "Artist - Song (Official Lyric Video) 4 (1)" → "Song" by "Artist"
const KEEP_PAREN = /(part\b|pt\.|interlude|intro\b|outro|\bno\.?\s*\d|\bvol\.?\s*\d|\bop\.?\s*\d|instrumental|acoustic|cover|live|remix|extended|sped|slowed|piano|violin|guitar|reprise|acapella|a cappella|karaoke|demo|version|\bmix\b|\bedit\b|clean|theme|solo|feat|ft\.)/i;
const JUNK_PAREN = /(official|lyric|lyrics|letra|\baudio\b|video|visualizer|\b\d{2,3}k\b|\bhq\b|\bhd\b|high quality|sheet music|tab link|read desc|no copyright|free download|\.com|tuberipper|y2mate|ytmp3|savefrom)/i;
// uploader/label names converters put in the artist tag. HARD ones are never artists; SOFT ones only if you have them on CD ("TV Girl", "Owl City")
const CHANNEL_HARD = /(\bmusic$|records?$|vevo|lyrics|channel|ramen|bgm|clavier|beats$|\bofficial$)/i;
const CHANNEL_SOFT = /(\btv\b|city$|vibes?$|guide$|\bmedia$|^official\b)/i;
// " 4" / " 2" that macOS/browsers add to re-downloads — but not real numbers like "Pt. 1", "No 3", "Op 25 No 1", "Vol 2"
const COPY_NUM = /(?<!\b(?:pt\.?|part|no\.?|nº|op\.?|opus|vol\.?|volume|chapter|chap\.?|symphony|movement|mvt\.?|act|book|track|disc|cd|level|day|episode|ep\.?|season|#))(\s+[1-4])+\s*$/i;
function macClean(s) {
  let n = decodeOD(s || '');
  n = n.replace(/\(clean\s*-\s*lyrics\)/gi, '(Clean)').replace(/-imported$/i, '');
  for (let k = 0; k < 3; k++) {
    n = n.replace(/\s*\(\d\)\s*$/, '').replace(COPY_NUM, '').replace(/\s+copy$/i, '').replace(/[_\s-]+\d{2,3}\s?kb?p?s?$/i, '');   // "_128k" from download sites
  }
  n = n.replace(/\s*[([{][^)\]}]*[)\]}]/g, (m) => (JUNK_PAREN.test(m) && !/(instrumental|acoustic|cover|live|remix|extended|sped|clean|radio edit|piano|violin)/i.test(m) ? '' : m));
  n = n.replace(/\s*[_|]\s*lyrics\b.*$/i, '').replace(/\s+lyrics\s*$/i, '');
  n = n.replace(/^[\s_@]+/, '').replace(/_\s+/g, ' ').replace(/\s+_/g, ' ').replace(/__+/g, ' ');
  for (let k = 0; k < 2; k++) n = n.replace(/\s*\(\d\)\s*$/, '').replace(COPY_NUM, '');
  return n.replace(/\s+/g, ' ').trim();
}
function splitDash(s) { return s.split(/\s+[-–—]\s*|\s*[-–—]\s+/).map((x) => x.trim()).filter(Boolean); }
// A downloaded video's audio (not a CD track): "(Lyrics)", "(Official Audio)", "(128k)"… and no track number
const RIP_PAREN = /[([{][^)\]}]*(lyric|official|\baudio\b|video|visualizer|\d{2,3}k\b|\bhq\b|\bhd\b|tuberipper|\.com)[^)\]}]*[)\]}]/i;
export function isRip(r) {
  const t = r.tags || {};
  if (t.bad || t.track) return false;
  return RIP_PAREN.test(t.title || '') || RIP_PAREN.test(path.basename(r.file)) || /[_\s-]\d{2,3}k\.\w+$/i.test(path.basename(r.file)) || CHANNEL_HARD.test(t.artist || '');
}
function macFilename(file) {
  const rawName = path.basename(file).replace(/\.mp3$/i, '');
  const base = macClean(rawName);
  const raw = splitDash(base);
  const parts = raw.map((x) => x.replace(/^[_\s@\u200b\u2060]+|[_\s]+$/g, '').trim()).filter(Boolean);
  // "Video Title - Channel (128k)": a converter that appends the uploader
  const conv = /\(\d{2,3}k\)/i.test(rawName);
  if (parts.length >= 2) return { artist: parts[0], title: parts[1], parts, rightTagged: /^[_@\u200b\u2060]/.test(raw[1] || ''), leftTagged: /^[\s_]*@/.test(rawName), conv, base };
  return { artist: '', title: base, parts, conv, base };
}
const words = (s) => s.split(/\s+/).filter(Boolean).length;
const parenOf = (s) => (s.match(/\s*[([{].*$/) || [''])[0].trim();
const baseOf = (s) => s.replace(/\s*[([{].*$/, '').trim();

// ---------------------------------------------------------------- text helpers
export const CACHE_V = 2;
export const num = (v) => (typeof v === 'number' ? v : (v && typeof v === 'object' ? v.no || 0 : parseInt(v) || 0)) || 0;
const GENERIC = /^(media|for upload|audio|audio files|bounces?|exports?|mixdown|mp3s?|untitled folder|new folder|final|finals|output|renders?|music|songs)$/i;
export const norm2 = (s) => (s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
export const clean = (s) => (typeof s === 'string' ? s.replace(/\u0000/g, '').replace(/\s+/g, ' ').trim() : '') || '';

export function decodeOD(s) { // OneDrive escapes ":" etc. in local names as &#x3a;
  return s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function tidyName(s) {
  let n = decodeOD(s);
  n = n.replace(/\s*\((?:youtube|official (?:music )?video|official audio|lyrics?|audio|hq|hd)\)/gi, '');
  n = n.replace(/\s*\(\d\)$/, '').replace(/\s+copy$/i, '');
  if (!n.includes(' ') && n.includes('_')) n = n.replace(/_/g, ' ');
  return n.trim();
}

function parseFilename(file) {
  let base = tidyName(path.basename(file).replace(/\.mp3$/i, ''));
  const r = { title: base, artist: '', track: 0, year: 0 };
  let m = base.match(/^(\d{1,3})\s*[-.)_]\s*(.+)$/);
  if (m && !/^\d{4}$/.test(m[1])) { r.track = +m[1]; base = m[2]; }
  m = base.match(/^((?:19|20)\d{2})\s*-\s*(.+)$/);
  if (m) { r.year = +m[1]; base = m[2]; }
  const parts = base.split(/\s+-\s+/).map((x) => x.trim()).filter(Boolean);
  if (parts.length >= 3) { r.artist = parts[0]; r.title = parts[1]; }
  else if (parts.length === 2) {
    // "Artist - Title" vs "Title - Artist" (e.g. youtube rips "Song - Oasis")
    r.artist = parts[0]; r.title = parts[1];
  } else r.title = base;
  return r;
}

// Tags written in a legacy code page (e.g. Thai TIS-620) read back as Latin-1 garbage
const NON_LATIN = /[^\u0000-\u024F\u2000-\u206F]/;
function looksMojibake(s) {
  if (!s) return false;
  const hi = [...s].filter((c) => c >= '\u00A1' && c <= '\u00FF').length;
  const ascii = (s.match(/[a-zA-Z]/g) || []).length;
  return hi >= 3 && hi / (hi + ascii) > 0.5;
}
function fixText(tag, fallback) {
  if (!looksMojibake(tag)) return tag;
  if (fallback && NON_LATIN.test(fallback)) return fallback;
  const thai = [...tag].map((c) => { const k = c.charCodeAt(0); return k >= 0xA1 && k <= 0xFB ? String.fromCharCode(k + 0x0D60) : c; }).join('');
  return thai;
}
const GENERIC_TITLE = /^(track|piste|audiotrack|titre|pista|title)\s*\d*$/i;

function folderArtistAlbum(dir) {
  const name = decodeOD(path.basename(dir));
  const m = name.match(/^(.+?)\s+-\s+(.+)$/);
  return m ? { artist: m[1].trim(), album: m[2].trim() } : { artist: '', album: name };
}

export function primaryArtist(a) {
  if (!a) return '';
  return a.split(/\s+(?:feat\.?|ft\.?|featuring|avec|with|vs\.?|x)\s+|\s*;\s*|\s+\/\s+/i)[0].trim();
}

function titleCase(g) {
  return g.replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
}
function normGenre(g) {
  g = clean(g);
  if (!g || /^\(?\d+\)?$/.test(g) || /^(other|unknown|genre|misc|none)$/i.test(g)) return '';
  g = g.replace(/^\(\d+\)/, '');
  const map = { 'hip-hop': 'Hip-Hop', 'hip hop': 'Hip-Hop', 'rap': 'Hip-Hop', 'r&b': 'R&B', 'rnb': 'R&B',
    'soundtrack': 'Soundtrack', 'bande originale': 'Soundtrack', 'variété française': 'Variété Française',
    'variete francaise': 'Variété Française', 'chanson française': 'Chanson Française', 'new age': 'New Age',
    'electronic': 'Electronic', 'electronica': 'Electronic', 'dance': 'Dance', 'house': 'House' };
  return map[g.toLowerCase()] || (g === g.toUpperCase() || g === g.toLowerCase() ? titleCase(g) : g);
}

// ---------------------------------------------------------------- collections
// Keeps sound/speech/your own stuff from cluttering the music library.
export const COLLECTIONS = {
  music: 'Music',
  creations: 'My Creations',
  shows: 'Shows & Podcasts',
  sounds: 'Sounds & SFX',
  comedy: 'Comedy',
  spiritual: 'Quran',
  kids: 'Kids',
};


// ---------------------------------------------------------------- artwork
const ART_PREF = [/^folder\.jpe?g$/i, /^cover\.(jpe?g|png)$/i, /^front\.(jpe?g|png)$/i, /#front#/i,
  /albumart.*large/i, /front/i, /cover/i];

export function pickFolderImage(dir, imgs, sizeOf = () => 0) {
  const list = imgs.get(dir);
  if (!list) return null;
  for (const re of ART_PREF) { const f = list.find((n) => re.test(n)); if (f) return path.join(dir, f); }
  const cands = list.filter((n) => !/back|small|disc|cd\b|inlay|tray/i.test(n));
  if (!cands.length) return null;
  let best = null, bestSize = 0;
  for (const n of cands) {
    const s = sizeOf(path.join(dir, n)) || 0; if (s > bestSize) { best = n; bestSize = s; }
  }
  return best ? path.join(dir, best) : null;
}


export const majority = (arr) => {
  const c = new Map();
  for (const v of arr) if (v) c.set(v, (c.get(v) || 0) + 1);
  let best = '', n = 0;
  for (const [k, v] of c) if (v > n) { best = k; n = v; }
  return { value: best, count: n };
};

// raw: [{ file, size, mtime, tags, mac?, ic? }] in priority order (the copy that should win comes first)
// o: { keepIds, log, home, odRoot, ssdRoot, trackId(r), albumId(dir), folderImage(dir),
//      collectionFor(rel, hasArtist) → 'music' | 'shows' | …, macCollection? (the same, for loose files on a Mac) }
export function organize(raw, o) {
  const seen = new Map();
  const tracks = [];
  let dupes = 0;
  // artists you already have — used to fix "Song - Artist" names on the Mac
  // YouTube/lyric-video downloads on the SSD: their artist tag is usually the uploader ("7clouds", "Lost Panda")
  for (const r of raw) if (r && !r.mac && isRip(r)) r.rip = true;
  const knownArtists = new Set(), knownName = new Map();
  for (const r of raw) if (r && !r.mac && !r.rip && r.tags.artist) {
    const pa = primaryArtist(r.tags.artist), k = norm2(pa); knownArtists.add(k);
    if (!knownName.has(k) && pa && pa !== pa.toLowerCase()) knownName.set(k, pa);
  }
  knownArtists.name = knownName;
  // songs in your likes, playlists and downloads are never merged away
  const keepIds = o.keepIds || new Set();
  // which different songs each name starts ("Bruno Mars - A", "Bruno Mars - B" → Bruno Mars is an artist)
  const macLeft = new Map(), pairs = new Set();
  for (const r of raw) if (r?.mac || r?.rip) {
    const m = macFilename(r.file); if (!m.artist) continue;
    const k = norm2(m.artist), v = norm2(baseOf(m.title));
    if (!macLeft.has(k)) macLeft.set(k, new Set());
    macLeft.get(k).add(v); pairs.add(k + '|' + v);
  }
  knownArtists.macLeft = macLeft; knownArtists.pairs = pairs;
  for (const r of raw) {
    if (!r || r.tags.bad && r.size < 1024 && !r.ic) continue;
    if (r.mac) { const tr = macTrack(r, knownArtists); if (tr) addTrack(tr, r); continue; }
    const t = r.tags.bad ? {} : r.tags;
    const fn = parseFilename(r.file);
    const dir = path.dirname(r.file);
    const fa = folderArtistAlbum(dir);
    let title = fixText(t.title, fn.title) || fn.title;
    let artist = fixText(t.artist, fn.artist) || fn.artist;
    if (GENERIC_TITLE.test(title) && fn.title && !GENERIC_TITLE.test(fn.title) && norm2(fn.title) !== norm2(fa.album)) title = fn.title;
    title = title.replace(/^[\s\-–—_.]+/, '').trim();
    // a song named after its album is a title track ("Back in Black") — only fall back to "Track N" when there's no real title tag
    if (!title || (!t.title && (norm2(title) === norm2(fa.album) || norm2(title) === norm2(decodeOD(path.basename(dir)))))) title = `Track ${t.track || fn.track || ''}`.trim();
    if (/^(artist|various|artiste)$/i.test(artist)) artist = '';
    // ID3 treats "/" as "several artists", so "AC/DC" gets read back as just "AC".
    // When the file or folder name shows the full name (AC-DC, ACDC), put the slash back.
    if (artist && !artist.includes('/') && artist.length <= 12) {
      const m = `${path.basename(r.file)} ${path.basename(dir)}`.match(new RegExp('(?:^|[^\\p{L}])' + artist.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[-_/ ]?(\\p{Lu}{1,6})(?=$|[^\\p{L}])', 'u'));
      if (m && m[1] && (fn.artist || fa.artist || '').replace(/[^\p{L}]/gu, '').toUpperCase() === (artist + m[1]).replace(/[^\p{L}]/gu, '').toUpperCase()) artist = `${artist}/${m[1]}`;
    }
    if (artist && title.toLowerCase().startsWith(artist.toLowerCase()) && /^\s*-/.test(title.slice(artist.length))) title = title.slice(artist.length).replace(/^\s*-\s*/, '');
    // youtube style "Song - Artist" with artist tag missing: keep filename split as-is
    if (!artist && fa.artist) artist = fa.artist;
    if (r.rip) { const n = ripNames(r, knownArtists); title = n.title; if (n.artist) artist = n.artist; }
    const key = `${r.size}|${title.toLowerCase()}`;
    if (seen.has(key)) { dupes++; seen.get(key).alt.push(r.file); continue; }
    const inOD = r.file.startsWith(o.odRoot + '/');
    const rel = inOD ? r.file.slice(o.odRoot.length + 1) : path.relative(o.ssdRoot, r.file);
    const tr = {
      i: o.trackId(r), t: title, a: artist || 'Unknown Artist', aa: t.albumartist || '',
      alb: t.album || '', n: t.track || fn.track || 0, d: t.disc || 0,
      du: t.dur || 0, y: t.year || fn.year || 0, g: normGenre(t.genre), br: t.br || 0,
      s: r.size, m: r.mtime, p: r.file, o: inOD ? rel : null,
      c: (() => { const c = o.collectionFor(rel, r.rip ? !!artist : !!t.artist); return r.rip && c === 'creations' && artist ? 'music' : c; })(), dir, alt: [], ...(r.rip ? { rip: 1 } : {}),
    };
    seen.set(key, tr);
    tracks.push(tr);
  }
  function addTrack(tr, r) {
    const key = `${r.size}|${tr.t.toLowerCase()}`;
    const have = seen.get(key);
    if (have) { dupes++; have.alt.push(r.file); if (!have.mac && !r.ic && !have.mp) have.mp = r.file; return; }
    seen.set(key, tr); tracks.push(tr);
  }
  function macTrack(r, known) {
    const t = r.tags.bad ? {} : r.tags;
    const { artist, title, coverOf } = ripNames(r, known);
    const rel = '~/' + path.relative(o.home, r.file);
    const c = (o.macCollection || o.collectionFor)(rel, !!artist || coverOf);
    return {
      i: o.trackId(r), t: title, a: artist || 'Unknown Artist', aa: '', alb: clean(t.album || ''), n: t.track || 0, d: t.disc || 0,
      du: t.dur || 0, y: t.year || 0, g: normGenre(t.genre), br: t.br || 0, s: r.size, m: r.mtime, p: r.file, o: null,
      c, dir: path.dirname(r.file), alt: [], mac: 1, ...(r.ic ? { ic: 1 } : {}),
    };
  }
  // Who really sings a downloaded song: from "Artist - Song (Lyrics)" names, never the uploader's channel
  function ripNames(r, known) {
    const t = r.tags.bad ? {} : r.tags;
    let fm = macFilename(r.file);
    if (t.title && fm.artist) { const ft = macFilename('/' + t.title.replace(/\//g, ' ') + '.mp3'); if (ft.artist && norm2(ft.base) === norm2(fm.base)) fm = { ...ft, conv: fm.conv }; }
    let artist = '', title = '', coverOf = false;
    // is this name an artist you have? (on a CD, or starting other songs on the Mac).
    // `except`: ignore the song this very file is about, so a file can't vouch for itself
    const isKnown = (name, except) => {
      const ks = [name, primaryArtist(name), name.split(/\s*[&,]\s*/)[0]].map(norm2).filter(Boolean);
      return ks.some((k) => known.has(k) || [...(known.macLeft.get(k) || [])].some((v) => v !== except));
    };
    if (fm.artist) {
      const [left, mid, ...rest] = fm.parts;
      artist = left; title = mid;
      if (/^(?:(?:violin|piano|guitar|acoustic)\s+)?cover\b/i.test(mid)) { artist = ''; title = `${left} (${mid})`; coverOf = true; }
      else {
        const rb = baseOf(mid);
        const mirror = known.pairs.has(norm2(rb) + '|' + norm2(left)); // another file says "rb - left"
        const listOfNames = /[&,]|\bfeat\b|\bft\.|\bx\b/i.test(left);
        // "Song - Artist": swap on any strong clue
        const swap = (fm.conv && fm.parts.length === 2) // "Title - Channel (128k)"
          || fm.rightTagged // "Song - @Artist"
          || /[([](?:radio edit|remix|edit|version|remaster|live|acoustic|instrumental|extended)/i.test(left) // a title, not a name
          || (() => {
            const leftK = isKnown(left, norm2(rb)), rightK = isKnown(rb, norm2(left));
            if (leftK) return false; // left starts other songs too → it's the artist
            if (rightK) return true;
            if (mirror) return !!parenOf(mid); // "A - B" and "B - A (Piano Version)": the version tag sits with the song
            return !listOfNames && words(left) >= 5 && words(rb) <= 3;
          })();
        if (swap && rb) {
          artist = rb;
          const extra = [parenOf(mid).replace(/^[([{]|[)\]}]$/g, ''), ...(fm.conv ? [] : rest)].filter(Boolean);
          title = left + (extra.length ? ` (${extra.join(', ')})` : '');
        }
      }
    } else {
      title = macClean(fixText(t.title, '')) || fm.title;
      artist = clean(t.artist);
      // converters often put the uploader's channel in the artist tag; only trust it if it's an artist you have
      if (artist && (CHANNEL_HARD.test(artist) || !isKnown(artist, false) || (CHANNEL_SOFT.test(artist) && !known.has(norm2(primaryArtist(artist)))))) artist = '';
      // the title tag often holds "Artist – Song" (or "Fun.: Song")
      const tp = splitDash(title);
      if (tp.length >= 2 && words(tp[0]) <= 4) { artist = tp[0]; title = tp.slice(1).join(' - '); }
      else { const m = title.match(/^([^:]{2,24}):\s+(.+)$/); if (!artist && m && words(m[1]) <= 2) { artist = m[1]; title = m[2]; } }
    }
    title = title.replace(/^[\s\-–—_.]+/, '').trim() || fm.base || 'Untitled';
    if (artist) {
      const handle = /^[@_]/.test(artist) || fm.leftTagged || fm.rightTagged;
      artist = artist.replace(/^[@_\s]+/, '');
      if (handle && /^[A-Z][a-z]+(?:[A-Z][a-z]+)+$/.test(artist)) artist = artist.replace(/([a-z])([A-Z])/g, '$1 $2'); // @BillieEilish → Billie Eilish
      artist = known.name.get(norm2(artist)) || artist; // "@BillieEilish" → "Billie Eilish", "coldplay" → "Coldplay"
      const lead = new RegExp('^' + artist.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*[:\\-–—]\\s*', 'i');
      title = title.replace(lead, '') || title; // "Paramore: The Only Exception" → "The Only Exception"
    }
    return { artist, title, coverOf };
  }

  // --- the same song twice (YouTube re-downloads, "(Lyrics)" vs "(Official Audio)", or already on a CD):
  // keep the best copy; a CD original on the SSD always wins, and remembers the Mac copy so it plays without the SSD
  const songKey = (tr) => norm2(primaryArtist(tr.a)) + '|' + norm2(tr.t.replace(/\s*[([{][^)\]}]*[)\]}]/g, (m) => (KEEP_PAREN.test(m) && !/feat|ft\./i.test(m) ? m : '')));
  const cdByKey = new Map();
  for (const tr of tracks) if (!tr.mac && !tr.rip && tr.c === 'music' && tr.a !== 'Unknown Artist') { const k = songKey(tr); if (!cdByKey.has(k)) cdByKey.set(k, tr); }
  const macByKey = new Map();
  const drop = new Set();
  for (const tr of tracks) {
    if (!(tr.mac || tr.rip) || tr.c !== 'music' || tr.a === 'Unknown Artist') continue;
    const k = songKey(tr);
    const cd = cdByKey.get(k);
    if (cd) { if (keepIds.has(tr.i)) continue; drop.add(tr); if (tr.mac && !tr.ic && !cd.mp) cd.mp = tr.p; continue; }
    const other = macByKey.get(k);
    if (!other) { macByKey.set(k, tr); continue; }
    // the SSD copy wins (it's also in OneDrive) and remembers a Mac copy; then a real file over an iCloud one, then quality
    const better = (x, y) => (!x.mac - !y.mac) || (!x.ic - !y.ic) || (x.br - y.br) || (x.s - y.s);
    const [keep, lose] = better(tr, other) > 0 ? [tr, other] : [other, tr];
    if (keepIds.has(lose.i)) { macByKey.set(k, keep); continue; }
    drop.add(lose); macByKey.set(k, keep);
    if (!keep.mac && lose.mac && !lose.ic && !keep.mp) keep.mp = lose.p;
  }
  if (drop.size) { dupes += drop.size; for (let i = tracks.length - 1; i >= 0; i--) if (drop.has(tracks[i])) tracks.splice(i, 1); }
  o.log(`${tracks.length} unique tracks (${dupes} duplicates hidden)`);

  // --- Mac songs that aren't part of a real album: singles by artist; sounds/clips by folder
  const macDirAlbum = new Map();
  for (const tr of tracks) if (tr.mac) { if (!macDirAlbum.has(tr.dir)) macDirAlbum.set(tr.dir, []); macDirAlbum.get(tr.dir).push(tr); }
  const LOOSE = new Set([o.home, ...['Downloads', 'Desktop', 'Documents', 'Music', 'Movies'].map((d) => path.join(o.home, d))]);
  for (const [dir, list] of macDirAlbum) {
    const albTag = majority(list.map((x) => x.alb));
    const realAlbum = list.length >= 3 && albTag.value && albTag.count >= list.length * 0.6;
    if (realAlbum) continue;
    for (const tr of list) {
      if (tr.c === 'music') tr.grp = 'mac-singles|' + (tr.a === 'Unknown Artist' ? '' : norm2(primaryArtist(tr.a)));
      else if (LOOSE.has(dir) || /\/Music\/Media/.test(dir)) tr.grp = `mac-${tr.c}|${path.basename(dir)}`;
    }
  }

  // --- albums = folders
  const byDir = new Map();
  for (const tr of tracks) { const g = tr.grp || tr.dir; if (!byDir.has(g)) byDir.set(g, []); byDir.get(g).push(tr); }
  const albums = [];
  const LOOSE_NAME = { sounds: 'Sound Effects', shows: 'Voice Clips & Shows', creations: 'Recordings & Ideas' };
  for (const [dir, list] of byDir) {
    if (dir.startsWith('mac-')) { // synthetic groups for loose files on the Mac
      const [kind, rest] = dir.split('|');
      const c = kind.slice(4) === 'singles' ? 'music' : kind.slice(4);
      const arTag = majority(list.map((x) => primaryArtist(x.a)));
      const artist = c === 'music' ? (rest ? arTag.value : 'Various Artists') : 'You';
      const name = c === 'music' ? (rest ? `${artist} · Singles` : 'Loose Songs') : `${LOOSE_NAME[c] || 'Files'} · ${rest || 'Mac'}`;
      list.sort((x, y) => x.t.localeCompare(y.t, undefined, { numeric: true }));
      const id = o.albumId(dir);
      albums.push({
        id, name, artist, year: majority(list.map((x) => x.y)).value || 0, genre: majority(list.map((x) => x.g)).value || '',
        c, kind: c === 'music' ? 'singles' : 'folder', tracks: list.map((x) => x.i), added: Math.max(...list.map((x) => x.m)),
        dir, img: null, emb: list.filter((x) => !x.ic).slice(0, 4).map((x) => x.p), art: false, mac: 1, syn: 1,
      });
      for (const x of list) x.al = id;
      continue;
    }
    const fa = folderArtistAlbum(dir);
    const albTag = majority(list.map((x) => x.alb));
    const isAlbum = albTag.value && albTag.count >= list.length * 0.5;
    let name = isAlbum ? albTag.value : fa.album;
    // Multi-disc folders: keep a disc hint so "CD 1"/"CD 2" don't look identical
    const discHint = decodeOD(path.basename(dir)).match(/\b(?:cd|disc|disque)\s*(\d+)\b|\((\d) of \d\)/i);
    if (discHint && !/\b(cd|disc|disque)\s*\d|\(\d of \d\)/i.test(name)) name += ` (Disc ${discHint[1] || discHint[2]})`;
    const aaTag = majority(list.map((x) => x.aa));
    const arTag = majority(list.map((x) => primaryArtist(x.a)));
    let artist;
    if (aaTag.value && aaTag.count >= list.length * 0.5) artist = aaTag.value;
    else if (arTag.value && arTag.count >= list.length * 0.6) artist = arTag.value;
    else if (fa.artist && !/^(various|va|compilation)/i.test(fa.artist) && list.length <= 40) artist = fa.artist;
    else artist = 'Various Artists';
    if (/^various artists?$/i.test(artist)) artist = 'Various Artists';
    if (!isAlbum && GENERIC.test(name)) name = decodeOD(path.basename(path.dirname(dir))) + ' · ' + name;
    const coll = majority(list.map((x) => x.c)).value;
    list.sort((x, y) => (x.d - y.d) || (x.n - y.n) || x.p.localeCompare(y.p, undefined, { numeric: true }));
    const id = o.albumId(dir);
    const year = majority(list.map((x) => x.y)).value || 0;
    const genre = majority(list.map((x) => x.g)).value || '';
    const added = Math.max(...list.map((x) => x.m));
    albums.push({
      id, name: name || 'Untitled', artist, year, genre, c: coll, kind: isAlbum ? 'album' : 'folder',
      tracks: list.map((x) => x.i), added, dir, img: o.folderImage(dir),
      emb: list.filter((x) => !x.ic).slice(0, 3).map((x) => x.p), art: false, ...(list.every((x) => x.mac) ? { mac: 1 } : {}),
    });
    for (const x of list) x.al = id;
  }

  // --- same-named albums by same artist (e.g. many "Coran" volumes): use folder names
  const nameCount = new Map();
  for (const a of albums) { const k = (a.name + '|' + a.artist).toLowerCase(); nameCount.set(k, (nameCount.get(k) || 0) + 1); }
  for (const a of albums) {
    if (!a.syn && nameCount.get((a.name + '|' + a.artist).toLowerCase()) > 1) {
      const f = decodeOD(path.basename(a.dir));
      if (f.toLowerCase() !== a.name.toLowerCase()) a.name = f.replace(/^\d+\s*/, (m) => m.trim() + ' · ');
    }
  }
  // Your own untagged recordings
  for (const tr of tracks) if (tr.a === 'Unknown Artist' && (tr.c === 'creations' || tr.c === 'shows' || tr.c === 'sounds')) tr.a = 'You';
  for (const a of albums) if (a.artist === 'Unknown Artist' || (a.c !== 'music' && a.artist === 'Various Artists' && a.kind === 'folder')) {
    const arts = new Set(a.tracks.map((id) => tracks.find((t) => t.i === id)?.a));
    if (arts.size === 1 && arts.has('You')) a.artist = 'You';
  }
  return { tracks, albums, dupes };
}
