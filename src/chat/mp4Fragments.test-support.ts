// Synthetic fragmented MP4/AAC recordings with the box structure and timing of real MediaRecorder output
// (WEB-AUDIO-03). Sample payloads are deterministic filler bytes, not audio and not derived from any
// recording: these fixtures test container admission and timing tables, never decoding.

export interface Fragment {
  /** tfdt base media decode time. */
  readonly decode: number;
  /** One decode duration per sample, in media ticks. */
  readonly durations: readonly number[];
  /** Split the fragment's samples into this many trun boxes (Safari writes several). */
  readonly runs?: number;
}

export interface FragmentedLayout {
  readonly fragments: readonly Fragment[];
  readonly mediaScale?: number;
  readonly movieScale?: number;
  /** Version-1 mvhd/tkhd/mdhd/tfdt/trun (Chrome) or version 0 headers with a version-1 tfdt (Safari). */
  readonly chrome?: boolean;
  /** AudioSpecificConfig bytes; default AAC-LC 48 kHz mono. */
  readonly config?: readonly number[];
  /** Complete `edts` box contents (children), or a list of `elst` payloads, one box each. */
  readonly edts?: Uint8Array;
  /** Samples whose duration equals it omit per-sample durations (tfhd default, as Safari writes). */
  readonly defaultDuration?: number;
}

const join = (...parts: Uint8Array[]) => {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0; for (const part of parts) { result.set(part, offset); offset += part.length; } return result;
};
export const word = (value: number) => { const bytes = new Uint8Array(4); new DataView(bytes.buffer).setUint32(0, value); return bytes; };
const long = (value: number) => join(word(Math.floor(value / 4294967296)), word(value % 4294967296));
const text = (value: string) => new TextEncoder().encode(value);
export const box = (name: string, ...parts: Uint8Array[]) => { const payload = join(...parts); return join(word(payload.length + 8), text(name), payload); };

/** Deterministic filler: sample `index` has 4-8 bytes, each a function of its position only. */
export const samplePayload = (index: number) => Uint8Array.from({ length: 4 + (index % 5) }, (_, j) => (index * 31 + j * 7 + 1) & 0xff);

/** An `elst` box: version 0 (32-bit) or 1 (64-bit) entries of [segment duration, media time, rate]. */
export function elst(entries: readonly (readonly [number, number, number])[], version: 0 | 1 = 0, flags = 0, count = entries.length) {
  const body = entries.map(([segment, media, rate]) => version === 1
    ? join(long(segment), media < 0 ? new Uint8Array(8).fill(0xff) : long(media), word(rate))
    : join(word(segment), word(media < 0 ? 0xffffffff : media), word(rate)));
  return box('elst', word(version * 0x1000000 + flags), word(count), ...body);
}

/** AAC-LC AudioSpecificConfig: object type 2, sampling-frequency index, channel configuration, 1024-sample frames. */
export const aacConfig = (frequencyIndex: number, channels: number, objectType = 2) =>
  [(objectType << 3) | (frequencyIndex >> 1), ((frequencyIndex & 1) << 7) | (channels << 3)] as const;

export function fragmentedRecording(layout: FragmentedLayout): ArrayBuffer {
  const chrome = layout.chrome ?? true, mediaScale = layout.mediaScale ?? 48000, movieScale = layout.movieScale ?? (chrome ? 1000 : 600);
  const config = layout.config ?? aacConfig(3, 1);
  const header = (version: 0 | 1, scale: number, extra: Uint8Array) => version === 1
    ? join(word(0x1000000), long(0), long(0), word(scale), long(0), extra)
    : join(word(0), word(0), word(0), word(scale), word(0), extra);
  const v = chrome ? 1 : 0;
  const mvhd = box('mvhd', header(v, movieScale, join(word(0x10000), new Uint8Array([1, 0, 0, 0]), new Uint8Array(8), new Uint8Array(36), new Uint8Array(24), word(2))));
  const tkhd = box('tkhd', v === 1
    ? join(word(0x1000003), long(0), long(0), word(1), word(0), long(0), new Uint8Array(52), word(0), word(0))
    : join(word(1), word(0), word(0), word(1), word(0), word(0), new Uint8Array(52), word(0), word(0)));
  const mdhd = box('mdhd', header(v, mediaScale, word(0x55c40000)));
  const hdlr = box('hdlr', word(0), word(0), text('soun'), new Uint8Array(12), text('SoundHandler\0'));
  const descriptor = (tag: number, ...parts: Uint8Array[]) => { const body = join(...parts); return join(new Uint8Array([tag, 0x80, 0x80, 0x80, body.length]), body); };
  const esds = box('esds', word(0), descriptor(3, new Uint8Array([0, 0, 0]), descriptor(4, new Uint8Array([0x40, 0x15, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), descriptor(5, Uint8Array.from(config)))));
  const mp4a = box('mp4a', new Uint8Array(6), new Uint8Array([0, 1]), new Uint8Array(8), new Uint8Array([0, 1, 0, 16]), new Uint8Array(4), word(mediaScale * 65536 % 4294967296), ...(chrome ? [box('btrt', word(0), word(64000), word(64000))] : []), esds);
  const empty = (name: string, size = 8) => box(name, new Uint8Array(size));
  const stbl = box('stbl', box('stsd', word(0), word(1), mp4a), empty('stts'), empty('stsc'), empty('stsz', 12), empty('stco'));
  const minf = box('minf', box('smhd', new Uint8Array(8)), box('dinf', box('dref', word(0), word(1), box('url ', word(1)))), stbl);
  const trak = box('trak', tkhd, ...(layout.edts ? [box('edts', layout.edts)] : []), box('mdia', mdhd, hdlr, minf));
  const moov = box('moov', mvhd, trak, box('mvex', box('trex', word(0), word(1), word(1), word(0), word(0), word(0))));
  const ftyp = chrome ? box('ftyp', text('isom'), word(0x200), text('isomiso6iso2mp41')) : box('ftyp', text('iso5'), word(1), text('isomiso5hlsfcmfc'));
  let index = 0, sequence = 0;
  const parts = [ftyp, moov];
  for (const fragment of layout.fragments) {
    const first = index, samples = fragment.durations.map((_, i) => samplePayload(first + i)); index += samples.length;
    const runCount = fragment.runs ?? 1, per = Math.ceil(samples.length / runCount);
    const omit = layout.defaultDuration !== undefined && fragment.durations.every(d => d === layout.defaultDuration);
    const tfhd = omit ? box('tfhd', word(0x020018), word(1), word(layout.defaultDuration ?? 0), word(6)) : box('tfhd', word(0x020020), word(1), word(0x2000000));
    const tfdt = box('tfdt', word(0x1000000), long(fragment.decode));
    const runs = (offsets: number[]) => offsets.map((offset, r) => {
      const slice = fragment.durations.slice(r * per, (r + 1) * per);
      const entries = slice.map((d, i) => omit ? word(samples[r * per + i]?.length ?? 0) : join(word(d), word(samples[r * per + i]?.length ?? 0)));
      return box('trun', word((chrome ? 0x1000000 : 0) + (omit ? 0x201 : 0x301)), word(slice.length), word(offset), ...entries);
    });
    const counts = Array.from({ length: runCount }, (_, r) => fragment.durations.slice(r * per, (r + 1) * per).length).filter(Boolean);
    const moofFor = (offsets: number[]) => box('moof', box('mfhd', word(0), word(++sequence)), box('traf', tfhd, tfdt, ...runs(offsets)));
    const size = moofFor(counts.map(() => 0)).length; sequence--;
    const offsets: number[] = []; let cursor = size + 8;
    counts.forEach((_, r) => { offsets.push(cursor); cursor += samples.slice(r * per, (r + 1) * per).reduce((n, s) => n + s.length, 0); });
    parts.push(moofFor(offsets), box('mdat', ...samples));
  }
  return join(...parts).slice().buffer;
}

/** Fixture A's structure: Chrome Android, AAC-LC 48 kHz mono, fragments of 1000/1000/98 samples, tfdt 0/1023999/2047999. */
export function chromeAndroidLayout(): FragmentedLayout {
  // Per fragment of 1000: 666 samples of 1023 ticks, 333 of 1024, a final 1008 (sum 1023318), as in the original.
  const full = Array.from({ length: 1000 }, (_, i) => i === 999 ? 1008 : i % 3 === 2 ? 1024 : 1023);
  const tail = [...Array<number>(33).fill(1024), ...Array<number>(64).fill(1023), 1008];
  return { fragments: [{ decode: 0, durations: full }, { decode: 1023999, durations: full }, { decode: 2047999, durations: tail }] };
}

/** The original Safari elst payload: version 0, one entry, segment duration 0, media time 2112, rate 1.0. */
export const SAFARI_ELST = elst([[0, 2112, 0x10000]]);

/** Fixture B's structure: Safari, AAC-LC 48 kHz stereo, one fragment, 26 trun boxes (25 of 46 samples, one of 25), tfdt 64, edit list. */
export function safariLayout(edts: Uint8Array | null = SAFARI_ELST): FragmentedLayout {
  return { chrome: false, config: aacConfig(3, 2), defaultDuration: 1024, ...(edts ? { edts } : {}),
    fragments: [{ decode: 64, durations: Array<number>(1175).fill(1024), runs: 26 }] };
}
