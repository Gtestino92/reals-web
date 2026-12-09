import { AudioFailure, type AdmissionCode, type AudioFailureKind } from './audioFailure';

// Flatten a single-track fragmented AAC recording into ordinary M4A sample tables.
// Encoded samples and codec configuration are copied byte-for-byte, never decoded
// or transcoded. Unsupported layouts fail closed; audio.ts validates the result.
// Failures are typed: truncated boxes are `malformed`, size limits `too-large`, missing samples
// `empty`, and every unsupported but well-formed layout `format`; each also names a structural
// `AdmissionCode` for diagnostics. Timeline rules (WEB-AUDIO-03, docs/first-chat-review.md#audio-admission-policy):
// - Every sample keeps its source decode time, relative to the first fragment's decode time.
// - A positive gap between fragments (Chrome Android: 681/682 ticks every 1000 frames) is added to
//   the previous fragment's final sample delta. Each gap is at most one AAC-LC frame, and the whole
//   timeline may not exceed the frames' nominal duration, so no silence is invented. Overlapping or
//   backwards fragments are rejected, never clamped.
// - A single normal-rate edit of a fragmented recording (Safari: duration 0, media time 2112, first
//   decode time 64) is encoder-priming compensation. It is rewritten as an explicit edit over the
//   finalized media, with the movie timescale set to the media timescale so it is exact. Any other
//   edit list is rejected. `mdhd` keeps the full media duration (priming included), which is what the
//   backend admits, so the duration limit can never be bypassed through the edit.

/** Sampling frequencies indexed by the AudioSpecificConfig samplingFrequencyIndex (ISO/IEC 14496-3). */
const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350] as const;
/** PCM samples in one AAC-LC frame (GASpecificConfig frameLengthFlag 0). */
const AAC_FRAME_SAMPLES = 1024n;
/** Largest admitted priming skip, in AAC frames: Apple's 2112 samples, with or without its initial decode offset. */
const MAX_PRIMING_FRAMES = 3n;
const SAFE_SAMPLES = 100000;

/** AAC-LC frame timing: one frame lasts `1024 * scale / rate` media ticks, compared exactly. */
interface FrameTiming { readonly rate: bigint; readonly scale: bigint }
/** `ticks` <= `frames` AAC-LC frames, without rounding the frame duration. */
const withinFrames = (ticks: number, frames: bigint, frame: FrameTiming) => BigInt(ticks) * frame.rate <= frames * AAC_FRAME_SAMPLES * frame.scale;

export function flattenRecording(bytes: ArrayBuffer, maxSize: number): ArrayBuffer {
  const data = new Uint8Array(bytes), view = new DataView(bytes);
  const fail = (code: AdmissionCode, kind: AudioFailureKind = 'format'): never => { throw new AudioFailure(kind, code); };
  if (!data.length) return fail('empty', 'empty');
  if (data.length > maxSize) return fail('size', 'too-large');
  const u32 = (p: number) => { if (p < 0 || p + 4 > data.length) return fail('structure', 'malformed'); return view.getUint32(p); };
  const u64 = (p: number, code: AdmissionCode) => { const n = u32(p) * 4294967296 + u32(p + 4); if (!Number.isSafeInteger(n)) return fail(code); return n; };
  const word = (n: number, code: AdmissionCode = 'sample-table') => { if (!Number.isInteger(n) || n < 0 || n > 0xffffffff) return fail(code); const out = new Uint8Array(4); new DataView(out.buffer).setUint32(0,n); return out; };
  const join = (parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n,p) => n+p.length,0)); let offset=0; for (const p of parts) { out.set(p,offset); offset+=p.length; } return out; };
  const box = (type: string, ...parts: Uint8Array[]) => { const body=join(parts); return join([word(body.length+8,'size'),new TextEncoder().encode(type),body]); };
  interface Box { type: string; offset: number; start: number; end: number }
  const boxes = (start: number, end: number): Box[] => {
    const result: Box[] = [];
    while (start < end) {
      if (start+8 > end) return fail('structure', 'malformed');
      const size=u32(start), type=String.fromCharCode(...data.subarray(start+4,start+8));
      if (size<8 || start+size>end) return fail('structure', 'malformed');
      result.push({type,offset:start,start:start+8,end:start+size}); start+=size;
    }
    return result;
  };
  const one = (list: Box[], type: string, code: AdmissionCode = 'structure') => { const matches=list.filter(b=>b.type===type); if (matches.length!==1 || !matches[0]) return fail(code); return matches[0]; };
  const raw = (b: Box) => data.slice(b.offset,b.end);
  const body = (b: Box) => data.slice(b.start,b.end);
  // Chrome uses version-1 headers even for short recordings. Emit version 0
  // (bounded duration/size) while retaining track ID, timescale and layout fields.
  const header = (b: Box, track = false) => {
    if (data[b.start]===0) { if (b.end-b.start<24) return fail('structure'); return body(b); }
    if (data[b.start]!==1 || b.end-b.start<36) return fail('structure');
    return join([word(u32(b.start)&0xffffff),word(0),word(0),data.slice(b.start+20,b.start+24),...(track?[data.slice(b.start+24,b.start+28)]:[]),word(0),data.slice(b.start+(track?36:32),b.end)]);
  };
  const top=boxes(0,data.length);
  if (!top.some(b=>b.type==='moof')) return bytes;
  const moov=one(top,'moov'), movie=boxes(moov.start,moov.end), trak=one(movie,'trak','track');
  const track=boxes(trak.start,trak.end), tkhd=one(track,'tkhd'), mdia=one(track,'mdia');
  const media=boxes(mdia.start,mdia.end), mdhd=one(media,'mdhd'), hdlr=one(media,'hdlr'), minf=one(media,'minf');
  if (hdlr.end-hdlr.start<12 || String.fromCharCode(...data.subarray(hdlr.start+8,hdlr.start+12))!=='soun') return fail('track');
  const editTime = sourceEdit(track.filter(b=>b.type==='edts'));
  const trackHeader=header(tkhd,true), mediaHeader=header(mdhd);
  const trackView=new DataView(trackHeader.buffer), mediaView=new DataView(mediaHeader.buffer);
  const mediaInfo=boxes(minf.start,minf.end), stbl=one(mediaInfo,'stbl'), tables=boxes(stbl.start,stbl.end), stsd=one(tables,'stsd');
  if (stsd.end-stsd.start<8 || u32(stsd.start+4)!==1) return fail('codec');
  const codec=one(boxes(stsd.start+8,stsd.end),'mp4a','codec');
  if (codec.end!==stsd.end || codec.end-codec.start<28 || boxes(codec.start+28,codec.end).some(b=>!['esds','btrt'].includes(b.type))) return fail('codec');
  const dinf=one(mediaInfo,'dinf'), dref=one(boxes(dinf.start,dinf.end),'dref');
  if (dref.end-dref.start<8 || u32(dref.start+4)!==1) return fail('sample-table');
  const url=one(boxes(dref.start+8,dref.end),'url ','sample-table');
  if (url.end-url.start<4 || u32(url.start)!==1) return fail('sample-table');
  const mvex=one(movie,'mvex'), trex=one(boxes(mvex.start,mvex.end),'trex');
  if (trex.end-trex.start!==24 || u32(trex.start)!==0 || u32(trex.start+4)!==trackView.getUint32(12) || u32(trex.start+8)!==1) return fail('track');
  const trackId=u32(trex.start+4), scale=mediaView.getUint32(12);
  if (!scale) return fail('duration');
  const frame=frameTiming(codec, scale);
  const samples: Uint8Array[] = [], sizes: number[] = [], durations: number[] = [];
  let duration=0, gaps=0, payloadSize=0, first: number | null=null, decodeEnd: number | null=null, lastDataEnd=0;
  for (const moof of top.filter(b=>b.type==='moof')) {
    const traf=one(boxes(moof.start,moof.end),'traf'), fragments=boxes(traf.start,traf.end), tfhd=one(fragments,'tfhd'), tfdt=one(fragments,'tfdt','fragment-timing');
    if (tfhd.end-tfhd.start<8 || data[tfhd.start]!==0 || fragments.some(b=>!['tfhd','tfdt','trun'].includes(b.type))) return fail('structure');
    if (u32(tfhd.start+4)!==trackId) return fail('track');
    const flags=u32(tfhd.start)&0xffffff;
    if (flags & 0x010000) return fail('fragment-timing');
    if (flags & ~0x02003b) return fail('sample-table');
    let pos=tfhd.start+8, base=moof.offset, defaultDuration=u32(trex.start+12), defaultSize=u32(trex.start+16);
    if (flags&1) { base=u64(pos,'sample-table'); pos+=8; }
    if (flags&2) { if (u32(pos)!==1) return fail('codec'); pos+=4; }
    if (flags&8) { defaultDuration=u32(pos); pos+=4; }
    if (flags&16) { defaultSize=u32(pos); pos+=4; }
    if (flags&32) pos+=4;
    if (pos!==tfhd.end) return fail('structure');
    if (tfdt.end-tfdt.start!==(data[tfdt.start]===1?12:8) || ![0,1].includes(data[tfdt.start] ?? -1)) return fail('fragment-timing');
    const decode=data[tfdt.start]===1?u64(tfdt.start+4,'fragment-timing'):u32(tfdt.start+4);
    if (first===null) first=decode;
    else if (decodeEnd!==null && decode!==decodeEnd) {
      // A bounded positive gap extends the previous fragment's final sample, so every later sample keeps its decode time.
      const gap=decode-decodeEnd, previous=durations.length-1, extended=(durations[previous] ?? 0)+gap;
      if (gap<0 || previous<0 || !frame || !withinFrames(gap,1n,frame) || extended>0xffffffff) return fail('fragment-timing');
      durations[previous]=extended; duration+=gap; gaps+=gap;
    }
    let fragmentDuration=0, dataEnd: number | null=null;
    const runs=fragments.filter(b=>b.type==='trun'); if (!runs.length) return fail('sample-table');
    for (const run of runs) {
      if (run.end-run.start<8 || ![0,1].includes(data[run.start] ?? -1)) return fail('structure');
      const runFlags=u32(run.start)&0xffffff, count=u32(run.start+4);
      if (runFlags&~0xf05 || !count || sizes.length+count>SAFE_SAMPLES) return fail('sample-table');
      let cursor=run.start+8;
      let offset: number | null=dataEnd;
      if (runFlags&1) { u32(cursor); offset=base+view.getInt32(cursor); cursor+=4; }
      if (runFlags&4) cursor+=4;
      if (offset===null) return fail('sample-table');
      for (let i=0;i<count;i++) {
        const ticks=runFlags&0x100?u32(cursor):defaultDuration; if (runFlags&0x100) cursor+=4;
        const size=runFlags&0x200?u32(cursor):defaultSize; if (runFlags&0x200) cursor+=4;
        if (runFlags&0x400) cursor+=4;
        if (runFlags&0x800) { if (u32(cursor)!==0) return fail('fragment-timing'); cursor+=4; }
        const sampleOffset=offset;
        if (!ticks) return fail('fragment-timing');
        if (!size || sampleOffset<lastDataEnd || !top.some(b=>b.type==='mdat' && sampleOffset>=b.start && sampleOffset+size<=b.end)) return fail('sample-table');
        payloadSize+=size; if (payloadSize>maxSize) return fail('size','too-large');
        samples.push(data.slice(offset,offset+size)); sizes.push(size); durations.push(ticks);
        offset+=size; lastDataEnd=offset; fragmentDuration+=ticks;
      }
      if (cursor!==run.end) return fail('structure');
      dataEnd=offset;
    }
    duration+=fragmentDuration; decodeEnd=decode+fragmentDuration;
    if (duration>0xffffffff || !Number.isSafeInteger(decodeEnd)) return fail('duration');
  }
  if (!samples.length || first===null) return fail('empty','empty');
  // Gaps only restore the declared timing towards the frames' nominal duration; they never add time the samples cannot fill.
  if (gaps && (!frame || !withinFrames(duration,BigInt(samples.length),frame))) return fail('fragment-timing');
  // Priming skip in the finalized media timeline, whose first sample decodes at 0.
  const skip=editTime===null ? 0 : editTime-first;
  if (editTime!==null && (!frame || skip<0 || skip>=duration || !withinFrames(skip,MAX_PRIMING_FRAMES,frame))) return fail('edit-list');
  const ftyp=box('ftyp',new TextEncoder().encode('M4A '),word(0),new TextEncoder().encode('isommp42'));
  const times: number[]=[];
  for (const ticks of durations) { if (times.length && times[times.length-1]===ticks) times[times.length-2]=(times[times.length-2] ?? 0)+1; else times.push(1,ticks); }
  const table=box('stbl',raw(stsd),box('stts',word(0),word(times.length/2),join(times.map(n=>word(n,'fragment-timing')))),
    box('stsc',word(0),word(1),word(1),word(samples.length),word(1)),box('stsz',word(0),word(0),word(sizes.length),join(sizes.map(n=>word(n)))),box('stco',word(0),word(1),word(ftyp.length+8)));
  mediaView.setUint32(16,duration);
  const mvhd=one(movie,'mvhd'), movieHeader=header(mvhd), movieView=new DataView(movieHeader.buffer), sourceScale=movieView.getUint32(12); if (!sourceScale) return fail('duration');
  // An edit is exact in the media timescale, so the movie adopts it; without one the source movie timescale is kept.
  if (skip) movieView.setUint32(12,scale);
  const movieTicks=skip ? duration-skip : Math.ceil(duration*sourceScale/scale);
  const edit=skip ? [box('edts',box('elst',word(0),word(1),word(movieTicks,'edit-list'),word(skip,'edit-list'),word(0x00010000)))] : [];
  word(movieTicks,'duration'); movieView.setUint32(16,movieTicks); trackView.setUint32(20,movieTicks);
  const flattened=join([ftyp,box('mdat',join(samples)),box('moov',box('mvhd',movieHeader),box('trak',box('tkhd',trackHeader),...edit,box('mdia',box('mdhd',mediaHeader),raw(hdlr),box('minf',...mediaInfo.filter(b=>b.type!=='stbl').map(raw),table))))]);
  if (flattened.length>maxSize) return fail('size','too-large');
  return flattened.buffer;

  /**
   * Media time at which presentation starts, from the only supported source edit list: one `elst` with one
   * normal-rate entry, a non-negative media time and a zero segment duration (the whole fragmented media).
   * No edit list means presentation starts at the first sample. Every other layout is rejected.
   */
  function sourceEdit(list: Box[]): number | null {
    if (!list.length) return null;
    const children = list.length === 1 && list[0] ? boxes(list[0].start, list[0].end) : [], elst = children[0];
    if (children.length !== 1 || !elst || elst.type !== 'elst') return fail('edit-list');
    const version = data[elst.start], wide = version === 1, entry = elst.start + 8;
    if ((version !== 0 && !wide) || (u32(elst.start) & 0xffffff) !== 0 || elst.end - elst.start !== (wide ? 28 : 20) || u32(elst.start + 4) !== 1) return fail('edit-list');
    const segment = wide ? u64(entry, 'edit-list') : u32(entry);
    const mediaTime = wide ? view.getInt32(entry + 8) * 4294967296 + u32(entry + 12) : view.getInt32(entry + 4);
    if (segment !== 0 || !Number.isSafeInteger(mediaTime) || mediaTime < 0 || u32(entry + (wide ? 16 : 8)) !== 0x00010000) return fail('edit-list');
    return mediaTime;
  }

  /** AAC-LC frame timing from the sample entry's AudioSpecificConfig; null for any other configuration. */
  function frameTiming(entry: Box, mediaScale: number): FrameTiming | null {
    const esds = boxes(entry.start + 28, entry.end).filter(b => b.type === 'esds');
    const found: { config?: readonly [number, number] } = {};
    // ES_Descriptor (3) → DecoderConfigDescriptor (4, MPEG-4 audio 0x40) → DecoderSpecificInfo (5), at most three levels.
    const walk = (start: number, end: number, depth: number): void => {
      while (start < end && depth < 3 && !found.config) {
        const tag = data[start++]; let length = 0, more = true;
        for (let i = 0; i < 4 && more; i++) { if (start >= end) return; const n = data[start++] ?? 0; length = length * 128 + (n & 127); more = (n & 128) !== 0; }
        if (more || start + length > end) return;
        if (tag === 3 && length >= 3) walk(start + 3, start + length, depth + 1);
        else if (tag === 4 && length >= 13 && data[start] === 0x40) walk(start + 13, start + length, depth + 1);
        else if (tag === 5 && length >= 2) found.config = [data[start] ?? 0, data[start + 1] ?? 0];
        start += length;
      }
    };
    if (esds.length === 1 && esds[0] && esds[0].end - esds[0].start >= 4) walk(esds[0].start + 4, esds[0].end, 0);
    if (!found.config) return null;
    const [high, low] = found.config, rate = AAC_RATES[((high & 7) << 1) | (low >> 7)];
    // Object type 2 (AAC-LC), a tabulated sampling frequency and 1024-sample frames.
    return high >> 3 === 2 && rate !== undefined && !(low & 4) ? { rate: BigInt(rate), scale: BigInt(mediaScale) } : null;
  }
}
