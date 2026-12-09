import { AudioFailure, type AudioFailureKind } from './audioFailure';
import { flattenRecording } from './mp4Recording';

// Conservative ISO-BMFF admission check. The server still performs final validation.
// Uploads must have populated stsz/stsc and stco or co64; recording fragments are finalized first.
// Every field is read inside its own box; failures are typed (see audioFailure.ts).
export function inspectAudio(bytes: ArrayBuffer, maxDuration: number, maxSize: number): number {
  const v = new DataView(bytes), b = new Uint8Array(bytes);
  const fail = (kind: AudioFailureKind = 'malformed'): never => { throw new AudioFailure(kind); };
  if (!b.length) return fail('empty');
  if (b.length > maxSize) return fail('too-large');
  const container = mp4Container(b);
  if (container !== 'mp4') return fail(container);
  const u32 = (p: number) => v.getUint32(p);
  const u64 = (p: number, kind: AudioFailureKind) => { const n = u32(p) * 4294967296 + u32(p + 4); return Number.isSafeInteger(n) ? n : fail(kind); };
  const text = (p: number, n: number) => String.fromCharCode(...b.slice(p,p+n));
  interface Box { type: string; start: number; end: number }
  const boxes = (start: number, end: number): Box[] => {
    const result: Box[] = [];
    while (start < end) {
      if (start + 8 > end) return fail();
      const size = u32(start), type = text(start+4,4);
      if (size < 8 || start + size > end) return fail();
      result.push({ type, start: start+8, end: start+size }); start += size;
    }
    return result;
  };
  const sized = (box: Box, length: number) => { if (box.end - box.start < length) fail(); return box; };
  const top = boxes(0,b.length);
  if (top.some(x => x.type === 'moof')) return fail('format');
  const ftyp = top.find(x => x.type === 'ftyp'), moov = top.find(x => x.type === 'moov'), mdat = top.filter(x => x.type === 'mdat');
  if (!ftyp || !moov || !['M4A ','M4B ','mp42','mp41','isom','iso2'].some(brand => text(ftyp.start,ftyp.end-ftyp.start).includes(brand))) return fail('format');
  if (!mdat.length) return fail('empty');
  const tracks = boxes(moov.start,moov.end).filter(x => x.type === 'trak');
  if (tracks.length !== 1) return fail('format');
  const track = tracks[0]; if (!track) return fail();
  const mdia = boxes(track.start,track.end).find(x => x.type === 'mdia'); if (!mdia) return fail();
  const children = boxes(mdia.start,mdia.end), hdlr = children.find(x => x.type === 'hdlr'), mdhd = children.find(x => x.type === 'mdhd'), minf = children.find(x => x.type === 'minf');
  if (!hdlr || !mdhd || !minf) return fail();
  if (text(sized(hdlr,12).start+8,4) !== 'soun') return fail('format');
  // mdhd version 0 (32-bit times) or version 1 (64-bit times), as ISO/IEC 14496-12 and the backend inspector allow.
  const version = b[mdhd.start];
  if (version !== 0 && version !== 1) return fail();
  sized(mdhd, version === 1 ? 36 : 24);
  const scale = u32(mdhd.start + (version === 1 ? 20 : 12)), duration = version === 1 ? u64(mdhd.start+24,'too-long') : u32(mdhd.start+16);
  if (!scale || !duration) return fail();
  // Exact for every admissible value: maxDuration*scale < 2^53, and any duration whose product
  // with 1000 could lose precision already exceeds that bound.
  if (duration*1000 > maxDuration*scale) return fail('too-long');
  const stbl = boxes(minf.start,minf.end).find(x => x.type === 'stbl'); if (!stbl) return fail();
  const tables = boxes(stbl.start,stbl.end), stsd = tables.find(x => x.type === 'stsd'), stsz = tables.find(x => x.type === 'stsz'), stsc = tables.find(x => x.type === 'stsc');
  const offsets = tables.filter(x => x.type === 'stco' || x.type === 'co64'), chunks = offsets[0];
  if (!stsd || !stsz || !stsc || !chunks || offsets.length !== 1) return fail();
  if (!u32(sized(stsc,8).start+4) || !u32(sized(chunks,8).start+4) || !u32(sized(stsz,12).start+8)) return fail('empty');
  // Every declared chunk offset must fit inside the table (as the backend requires); no allocation by declared count.
  // count <= 2^32-1, so count*8 stays far below 2^53.
  const chunkCount = u32(chunks.start+4), chunkEntry = chunks.type === 'co64' ? 8 : 4;
  if (8 + chunkCount*chunkEntry > chunks.end - chunks.start) return fail();
  const entries = boxes(sized(stsd,8).start+8,stsd.end), entry = entries[0];
  if (entries.length !== 1 || !entry || entry.type !== 'mp4a') return fail('format');
  const esds = boxes(entry.start+28,entry.end).find(x => x.type === 'esds'); if (!esds) return fail('format');
  let aac = false, config = false;
  const descriptors = (start: number, end: number) => {
    while (start < end) {
      const tag = b[start++]; let length = 0, done = false;
      for (let i=0;i<4;i++) { const n = b[start++]; if (n === undefined) return fail(); length = (length<<7) | (n&127); if (!(n&128)) { done=true; break; } }
      if (!done || start+length>end) return fail();
      if (tag === 3) descriptors(start+3,start+length);
      if (tag === 4) { aac = length >= 13 && b[start] === 0x40; descriptors(start+13,start+length); }
      if (tag === 5) config = length > 0 && [2,5,29].includes((b[start] ?? 0)>>>3);
      start+=length;
    }
  };
  descriptors(esds.start+4,esds.end);
  if (!aac || !config) return fail('format');
  const fixedSize = u32(stsz.start+4), sampleSize = fixedSize || u32(sized(stsz,16).start+12);
  const chunk = chunks.type === 'co64' ? u64(chunks.start+8,'malformed') : u32(chunks.start+8);
  if (!sampleSize) return fail('empty');
  if (!mdat.some(x => chunk >= x.start && chunk+sampleSize <= x.end)) return fail();
  return Math.ceil(duration*1000/scale);
}

/** ISO-BMFF free-space boxes that may precede `ftyp` (ISO/IEC 14496-12 §8.1.2). */
const LEADING_FREE_SPACE = new Set(['free', 'skip']);
/**
 * Bounded structural signature check: walk top-level box headers (never payload bytes) until `ftyp`.
 * Only free-space boxes may come before it, as `ftyp` must precede every significant box.
 * Headers that are not a box stream from the start (WebM, Ogg, ADTS, PCM, text) are another format;
 * a box stream that breaks after a valid free-space box is malformed.
 */
function mp4Container(b: Uint8Array): 'mp4' | 'format' | 'malformed' {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let start = 0; start < b.length;) {
    const size = start + 8 <= b.length ? v.getUint32(start) : 0;
    const type = size ? String.fromCharCode(...b.subarray(start+4,start+8)) : '';
    if (size < 8 || start + size > b.length || !/^[\x20-\x7e]{4}$/.test(type)) return start ? 'malformed' : 'format';
    if (type === 'ftyp') return 'mp4';
    if (!LEADING_FREE_SPACE.has(type)) return 'format';
    start += size;
  }
  return 'format';
}

/**
 * Admit recorded bytes regardless of the MIME label the browser reported: size first, then the
 * structural container check, lossless fragment finalization and structural inspection. Never transcodes.
 */
export function prepareRecording(bytes: ArrayBuffer, maxDuration: number, maxSize: number) {
  if (!bytes.byteLength) throw new AudioFailure('empty');
  if (bytes.byteLength > maxSize) throw new AudioFailure('too-large');
  const container = mp4Container(new Uint8Array(bytes));
  if (container !== 'mp4') throw new AudioFailure(container);
  const fileBytes = flattenRecording(bytes,maxSize);
  return { bytes: fileBytes, duration: inspectAudio(fileBytes,maxDuration,maxSize) };
}
