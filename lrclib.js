// Lyrics from LRCLIB (lrclib.net): a free, open lyrics database with time-synced lyrics.
// Used by the Mac engine (which keeps a copy on disk) and by the iPhone app (which keeps one in the browser).
const clean = (s) => String(s || '').replace(/\s*[([][^)\]]*(lyrics?|official|video|audio|remaster|explicit|visuali[sz]er|hd|hq|4k)[^)\]]*[)\]]/gi, '').replace(/\s+/g, ' ').trim();
const primary = (a) => String(a || '').split(/\s+(?:feat\.?|ft\.?|featuring|avec|with|vs\.?|x)\s+|\s*;\s*|\s+\/\s+|\s*,\s*/i)[0].trim();
const get = async (url) => { const r = await fetch(url, { signal: AbortSignal.timeout(12000) }); return r.ok ? r.json() : null; };
export async function lookupLyrics({ a, t, d }) {
  const artist = primary(a), track = clean(t);
  if (!artist || !track) return { none: true };
  const q = new URLSearchParams({ artist_name: artist, track_name: track });
  if (d) q.set('duration', String(Math.round(d)));
  let x = await get('https://lrclib.net/api/get?' + q).catch(() => null);
  if (!x || (!x.syncedLyrics && !x.plainLyrics && !x.instrumental)) {
    const list = (await get('https://lrclib.net/api/search?' + new URLSearchParams({ track_name: track, artist_name: artist }))) || [];
    x = list.filter((y) => !d || Math.abs((y.duration || 0) - d) <= 6).sort((p, r) => (r.syncedLyrics ? 1 : 0) - (p.syncedLyrics ? 1 : 0))[0] || null;
  }
  if (!x) return { none: true };
  return { synced: x.syncedLyrics || '', plain: x.plainLyrics || '', instrumental: !!x.instrumental };
}

// all the timed versions people have submitted (close to the song's length), best guesses first
export async function lyricCandidates({ a, t, d }) {
  const artist = primary(a), track = clean(t);
  if (!artist || !track) return [];
  const q = new URLSearchParams({ artist_name: artist, track_name: track }); if (d) q.set('duration', String(Math.round(d)));
  const out = [], seen = new Set();
  const add = (x) => { if (!x || seen.has(x.id)) return; seen.add(x.id); out.push(x); };
  add(await get('https://lrclib.net/api/get?' + q).catch(() => null));
  const list = (await get('https://lrclib.net/api/search?' + new URLSearchParams({ track_name: track, artist_name: artist })).catch(() => null)) || [];
  for (const x of list) if (!d || Math.abs((x.duration || 0) - d) <= 8) add(x);
  return out;
}
