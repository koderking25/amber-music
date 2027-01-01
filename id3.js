// Amber for everyone: reads an MP3's tags (ID3v2.2/2.3/2.4 and ID3v1) and its length,
// a few small pieces at a time, so a song never has to be downloaded to be added to the library.
// read(offset, length) → Promise<Uint8Array> (fewer bytes at the end of the file is fine)

const GENRES = ('Blues|Classic Rock|Country|Dance|Disco|Funk|Grunge|Hip-Hop|Jazz|Metal|New Age|Oldies|Other|Pop|R&B|Rap|Reggae|Rock|Techno|Industrial|Alternative|Ska|Death Metal|Pranks|Soundtrack|Euro-Techno|Ambient|Trip-Hop|Vocal|Jazz+Funk|Fusion|Trance|Classical|Instrumental|Acid|House|Game|Sound Clip|Gospel|Noise|Alternative Rock|Bass|Soul|Punk|Space|Meditative|Instrumental Pop|Instrumental Rock|Ethnic|Gothic|Darkwave|Techno-Industrial|Electronic|Pop-Folk|Eurodance|Dream|Southern Rock|Comedy|Cult|Gangsta|Top 40|Christian Rap|Pop/Funk|Jungle|Native American|Cabaret|New Wave|Psychedelic|Rave|Showtunes|Trailer|Lo-Fi|Tribal|Acid Punk|Acid Jazz|Polka|Retro|Musical|Rock & Roll|Hard Rock|Folk|Folk-Rock|National Folk|Swing|Fast Fusion|Bebop|Latin|Revival|Celtic|Bluegrass|Avantgarde|Gothic Rock|Progressive Rock|Psychedelic Rock|Symphonic Rock|Slow Rock|Big Band|Chorus|Easy Listening|Acoustic|Humour|Speech|Chanson|Opera|Chamber Music|Sonata|Symphony|Booty Bass|Primus|Porn Groove|Satire|Slow Jam|Club|Tango|Samba|Folklore|Ballad|Power Ballad|Rhythmic Soul|Freestyle|Duet|Punk Rock|Drum Solo|A Cappella|Euro-House|Dance Hall|Goa|Drum & Bass|Club-House|Hardcore|Terror|Indie|BritPop|Afro-Punk|Polsk Punk|Beat|Christian Gangsta Rap|Heavy Metal|Black Metal|Crossover|Contemporary Christian|Christian Rock|Merengue|Salsa|Thrash Metal|Anime|J-Pop|Synthpop').split('|');

const CHUNK = 16384;
const synch = (b, i) => (b[i] & 0x7f) << 21 | (b[i + 1] & 0x7f) << 14 | (b[i + 2] & 0x7f) << 7 | (b[i + 3] & 0x7f);
const be32 = (b, i) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
const dec = {};
const decoder = (name) => (dec[name] ||= new TextDecoder(name));

function text(bytes, enc) {
  let s;
  if (enc === 0) s = decoder('latin1').decode(bytes);
  else if (enc === 1) {
    if (bytes[0] === 0xfe && bytes[1] === 0xff) s = decoder('utf-16be').decode(bytes.subarray(2));
    else if (bytes[0] === 0xff && bytes[1] === 0xfe) s = decoder('utf-16le').decode(bytes.subarray(2));
    else s = decoder('utf-16le').decode(bytes);
  } else if (enc === 2) s = decoder('utf-16be').decode(bytes);
  else s = decoder('utf-8').decode(bytes);
  // several values are separated by a null: keep them as "A / B" like most players show them
  return s.split('\u0000').map((x) => x.trim()).filter(Boolean).join(' / ').replace(/\s+/g, ' ').trim();
}
function genreName(g) {
  if (!g) return '';
  const m = g.match(/^\((\d+)\)(.*)$/);
  if (m) return m[2].trim() || GENRES[+m[1]] || '';
  if (/^\d+$/.test(g)) return GENRES[+g] || '';
  return g;
}
const num = (s) => parseInt(String(s || '').split('/')[0], 10) || 0;

const IDS = {
  TIT2: 'title', TT2: 'title', TPE1: 'artist', TP1: 'artist', TPE2: 'albumartist', TP2: 'albumartist',
  TALB: 'album', TAL: 'album', TRCK: 'track', TRK: 'track', TPOS: 'disc', TPA: 'disc',
  TYER: 'year', TYE: 'year', TDRC: 'year', TORY: 'oyear', TDOR: 'oyear', TCON: 'genre', TCO: 'genre', TLEN: 'len', TLE: 'len',
};

// MPEG audio frame header → length of the song (exact for VBR files with a Xing/Info/VBRI header)
const BR = {
  1: { 1: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448], 2: [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384], 3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320] },
  2: { 1: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160], 3: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] },
};
const SR = { 1: [44100, 48000, 32000], 2: [22050, 24000, 16000], 25: [11025, 12000, 8000] };
function mpegLength(b, audioBytes) {
  for (let i = 0; i + 4 < b.length; i++) {
    if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) continue;
    const verBits = (b[i + 1] >> 3) & 3, layerBits = (b[i + 1] >> 1) & 3;
    const bri = b[i + 2] >> 4, sri = (b[i + 2] >> 2) & 3, mono = (b[i + 3] >> 6) === 3;
    if (verBits === 1 || layerBits === 0 || bri === 0 || bri === 15 || sri === 3) continue;
    const ver = verBits === 3 ? 1 : verBits === 2 ? 2 : 25;
    const layer = 4 - layerBits;
    const kbps = BR[ver === 1 ? 1 : 2][layer][bri], rate = SR[ver][sri];
    const spf = layer === 1 ? 384 : layer === 3 && ver !== 1 ? 576 : 1152;
    const side = ver === 1 ? (mono ? 17 : 32) : (mono ? 9 : 17);
    const x = i + 4 + side;
    const tag = String.fromCharCode(b[x], b[x + 1], b[x + 2], b[x + 3]);
    if ((tag === 'Xing' || tag === 'Info') && x + 12 <= b.length && (b[x + 7] & 1)) {
      const frames = be32(b, x + 8);
      const dur = frames * spf / rate;
      return { dur, br: dur ? Math.round(audioBytes * 8 / dur / 1000) : kbps };
    }
    const v = i + 4 + 32;
    if (String.fromCharCode(b[v], b[v + 1], b[v + 2], b[v + 3]) === 'VBRI' && v + 18 <= b.length) {
      const frames = be32(b, v + 14);
      const dur = frames * spf / rate;
      return { dur, br: dur ? Math.round(audioBytes * 8 / dur / 1000) : kbps };
    }
    return { dur: kbps ? audioBytes * 8 / (kbps * 1000) : 0, br: kbps };
  }
  return { dur: 0, br: 0 };
}

export async function readTags(read, size) {
  const tags = {};
  let pic = null, tagEnd = 0;
  let buf = await read(0, CHUNK), bufAt = 0;
  // make sure bytes [pos, pos+n) are in buf (only ever moving forward)
  const need = async (pos, n) => {
    if (pos >= bufAt && pos + n <= bufAt + buf.length) return true;
    if (size && pos >= size) return false;
    const upTo = tagEnd + 4096 - pos;   // the rest of the tag plus the first audio frame, when that's not far
    const got = await read(pos, Math.max(n, CHUNK, pos < tagEnd && upTo <= 98304 ? upTo : 0));
    buf = got; bufAt = pos;
    return got.length >= Math.min(n, size ? size - pos : n);
  };
  const at = (pos) => buf[pos - bufAt];
  if (buf.length >= 10 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
    const ver = buf[3], flags = buf[5];
    const tsize = synch(buf, 6);
    tagEnd = 10 + tsize + (flags & 0x10 ? 10 : 0);
    let pos = 10;
    if (flags & 0x40 && ver >= 3) { // extended header
      const n = ver === 4 ? synch(buf, 10) : be32(buf, 10) + 4;
      pos += n;
    }
    const hl = ver === 2 ? 6 : 10;
    while (pos + hl < 10 + tsize) {
      if (!(await need(pos, hl))) break;
      if (at(pos) === 0) break; // padding
      let id, fsize, fflags = 0;
      if (ver === 2) {
        id = String.fromCharCode(at(pos), at(pos + 1), at(pos + 2));
        fsize = (at(pos + 3) << 16) + (at(pos + 4) << 8) + at(pos + 5);
      } else {
        id = String.fromCharCode(at(pos), at(pos + 1), at(pos + 2), at(pos + 3));
        const sb = [at(pos + 4), at(pos + 5), at(pos + 6), at(pos + 7)];
        fsize = ver === 4 ? synch(sb, 0) : be32(sb, 0);
        fflags = (at(pos + 8) << 8) + at(pos + 9);
      }
      if (!/^[A-Z0-9]{3,4}$/.test(id) || fsize <= 0 || fsize > tsize) break;
      let start = pos + hl, len = fsize;
      if (ver === 4 && (fflags & 0x0001)) { start += 4; len -= 4; }   // data length indicator
      const skip = ver === 4 ? (fflags & 0x000c) : ver === 3 ? (fflags & 0x00c0) : 0;   // compressed / encrypted
      const key = IDS[id];
      if (key && !skip && len < 8192 && len > 1) {
        if (await need(start, len)) {
          const raw = buf.subarray(start - bufAt, start - bufAt + len);
          const v = text(raw.subarray(1), raw[0]);
          if (v && !tags[key]) tags[key] = v;
        }
      } else if ((id === 'APIC' || id === 'PIC') && !skip && !pic) {
        pic = { pos: start, len, v2: ver === 2 };
      }
      pos += hl + fsize;
    }
  }
  const out = {
    title: tags.title || '', artist: tags.artist || '', albumartist: tags.albumartist || '', album: tags.album || '',
    track: num(tags.track), disc: num(tags.disc), year: parseInt(tags.year || tags.oyear || '', 10) || 0,
    genre: genreName(tags.genre || ''), dur: 0, br: 0,
  };
  // ID3v1 at the very end, for older files with no ID3v2 tag
  if (!out.title && !out.artist && size > 128) {
    try {
      const t = await read(size - 128, 128);
      if (t.length === 128 && t[0] === 0x54 && t[1] === 0x41 && t[2] === 0x47) {
        const s = (a, b) => decoder('latin1').decode(t.subarray(a, b)).replace(/\u0000.*$/, '').trim();
        out.title = s(3, 33); out.artist = s(33, 63); out.album = s(63, 93); out.year = parseInt(s(93, 97), 10) || 0;
        if (t[125] === 0 && t[126]) out.track = t[126];
        out.genre = GENRES[t[127]] || '';
      }
    } catch {}
  }
  // length: from TLEN when it looks right, otherwise from the first audio frame
  const audioBytes = Math.max(0, (size || 0) - tagEnd);
  try {
    if (await need(tagEnd, 4096)) {
      const m = mpegLength(buf.subarray(tagEnd - bufAt, tagEnd - bufAt + 4096), audioBytes);
      out.dur = Math.round(m.dur); out.br = m.br;
    }
  } catch {}
  const tlen = parseInt(tags.len || '', 10);
  if ((!out.dur || out.dur > 6 * 3600) && tlen > 1000) out.dur = Math.round(tlen / 1000);
  return { tags: out, pic };
}

// the embedded cover, as a Blob (or null)
export async function readPicture(read, pic) {
  if (!pic || pic.len > 8e6) return null;
  const b = await read(pic.pos, pic.len);
  if (b.length < pic.len * 0.98) return null;
  const enc = b[0];
  let i = 1, mime;
  if (pic.v2) { const f = decoder('latin1').decode(b.subarray(1, 4)).toLowerCase(); mime = f === 'png' ? 'image/png' : 'image/jpeg'; i = 4; }
  else { const z = b.indexOf(0, 1); mime = decoder('latin1').decode(b.subarray(1, z)).toLowerCase() || 'image/jpeg'; i = z + 1; }
  i += 1; // picture type
  // description, ended by one null (two for UTF-16)
  if (enc === 1 || enc === 2) { while (i + 1 < b.length && !(b[i] === 0 && b[i + 1] === 0)) i += 2; i += 2; }
  else { while (i < b.length && b[i] !== 0) i++; i += 1; }
  const data = b.subarray(i);
  if (data.length < 100) return null;
  if (!/^image\//.test(mime)) mime = data[0] === 0x89 ? 'image/png' : 'image/jpeg';
  return new Blob([data], { type: mime });
}
