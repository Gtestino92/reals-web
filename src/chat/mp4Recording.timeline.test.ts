import { describe, expect, it } from 'vitest';
import { inspectAudio, prepareRecording } from './audio';
import { AudioFailure, type AdmissionCode, type AudioFailureKind } from './audioFailure';
import { aacConfig, box, chromeAndroidLayout, elst, fragmentedRecording, SAFARI_ELST, safariLayout, samplePayload, word, type FragmentedLayout } from './mp4Fragments.test-support';

// WEB-AUDIO-03: timing normalization of real MediaRecorder layouts, reproduced synthetically
// (structure and timing of the original Chrome Android and Safari recordings, filler payloads).
const maxSize = 2097152;
const failure = (run: () => unknown): [AudioFailureKind, AdmissionCode | undefined] | null => {
  try { run(); return null; } catch (error) { return error instanceof AudioFailure ? [error.kind, error.code] : null; }
};
const prepare = (layout: FragmentedLayout, maxDuration = 60000) => prepareRecording(fragmentedRecording(layout), maxDuration, maxSize);

// Structural reader for the finalized file (never searches encoded media bytes).
function child(bytes: ArrayBuffer, path: string[]) {
  const data = new Uint8Array(bytes), view = new DataView(bytes); let start = 0, end = data.length;
  for (const type of path) {
    let found = false;
    for (let pos = start; pos + 8 <= end;) {
      const size = view.getUint32(pos); if (size < 8) throw Error('Bad test box');
      if (String.fromCharCode(...data.slice(pos + 4, pos + 8)) === type) { start = pos + 8; end = pos + size; found = true; break; }
      pos += size;
    }
    if (!found) return null;
  }
  return { start, end, view };
}
const at = (bytes: ArrayBuffer, path: string[]) => { const found = child(bytes, path); if (!found) throw Error('Missing ' + path.join('/')); return found; };
const STBL = ['moov', 'trak', 'mdia', 'minf', 'stbl'];
/** Per-sample decode durations from stts, and the sample payloads located through stsz/stco. */
function finalized(bytes: ArrayBuffer) {
  const stts = at(bytes, [...STBL, 'stts']), stsz = at(bytes, [...STBL, 'stsz']), stco = at(bytes, [...STBL, 'stco']), v = stts.view;
  const deltas: number[] = [];
  for (let i = 0; i < v.getUint32(stts.start + 4); i++) deltas.push(...Array<number>(v.getUint32(stts.start + 8 + i * 8)).fill(v.getUint32(stts.start + 12 + i * 8)));
  const payloads: Uint8Array[] = []; let offset = v.getUint32(stco.start + 8);
  for (let i = 0; i < v.getUint32(stsz.start + 8); i++) { const size = v.getUint32(stsz.start + 12 + i * 4); payloads.push(new Uint8Array(bytes.slice(offset, offset + size))); offset += size; }
  const header = (path: string[]) => { const h = at(bytes, path); return { scale: h.view.getUint32(h.start + 12), duration: h.view.getUint32(h.start + (path.at(-1) === 'tkhd' ? 20 : 16)) }; };
  return { deltas, payloads, mdhd: header(['moov', 'trak', 'mdia', 'mdhd']), mvhd: header(['moov', 'mvhd']), tkhd: header(['moov', 'trak', 'tkhd']).duration };
}
/** Source decode times: each fragment starts at its tfdt. */
const sourceTimes = (layout: FragmentedLayout) => layout.fragments.flatMap(f => f.durations.map((_, i) => f.decode + f.durations.slice(0, i).reduce((n, d) => n + d, 0)));
const decodeTimes = (deltas: number[]) => deltas.map((_, i) => deltas.slice(0, i).reduce((n, d) => n + d, 0));
const fragments = (decodes: readonly number[], durations: readonly number[]): FragmentedLayout => ({ fragments: decodes.map(decode => ({ decode, durations })) });

describe('fragment boundary timing (Chrome Android)', () => {
  it('keeps contiguous fragmented recordings unchanged in timing', () => {
    const layout = fragments([0, 10240, 20480], Array<number>(10).fill(1024)), result = prepare(layout), out = finalized(result.bytes);
    expect(out.deltas).toEqual(Array<number>(30).fill(1024)); expect(out.mdhd).toEqual({ scale: 48000, duration: 30720 });
    expect(result.duration).toBe(640); expect(child(result.bytes, ['moov', 'trak', 'edts'])).toBeNull();
  });
  it('absorbs the observed 681/682-tick boundary gaps while keeping every sample, payload and decode time', () => {
    const layout = chromeAndroidLayout(), source = fragmentedRecording(layout), result = prepareRecording(source, 60000, maxSize), out = finalized(result.bytes);
    expect(layout.fragments.map(f => f.durations.reduce((n, d) => n + d, 0))).toEqual([1023318, 1023318, 100272]);
    expect(out.payloads).toHaveLength(2098);
    out.payloads.forEach((payload, i) => expect(payload).toEqual(samplePayload(i)));
    expect(decodeTimes(out.deltas)).toEqual(sourceTimes(layout));
    // Only the two boundary samples change: 1008 + 681 and 1008 + 682.
    const changed = out.deltas.flatMap((d, i) => d === layout.fragments.flatMap(f => f.durations)[i] ? [] : [[i, d]]);
    expect(changed).toEqual([[999, 1689], [1999, 1690]]);
    expect(out.mdhd).toEqual({ scale: 48000, duration: 2148271 });
    expect(out.mvhd).toEqual({ scale: 1000, duration: 44756 }); expect(out.tkhd).toBe(44756);
    expect(result.duration).toBe(44756); expect(inspectAudio(result.bytes, 60000, maxSize)).toBe(44756);
    // Codec configuration is copied byte-for-byte.
    const stsd = (bytes: ArrayBuffer) => { const s = at(bytes, [...STBL, 'stsd']); return new Uint8Array(bytes.slice(s.start, s.end)); };
    expect(stsd(result.bytes)).toEqual(stsd(source));
  });
  it('enforces the duration limit on the gap-preserving timeline, not on the declared durations alone', () => {
    // Declared durations sum to 44,728 ms; the source timeline is 44,756 ms.
    expect(failure(() => prepare(chromeAndroidLayout(), 30000))).toEqual(['too-long', 'duration']);
    expect(failure(() => prepare(chromeAndroidLayout(), 44750))).toEqual(['too-long', 'duration']);
    expect(prepare(chromeAndroidLayout(), 44756).duration).toBe(44756);
  });
  it('admits a gap of exactly one AAC frame and rejects one tick more', () => {
    const durations = Array<number>(10).fill(900);
    expect(finalized(prepare(fragments([0, 9000 + 1024], durations)).bytes).deltas[9]).toBe(900 + 1024);
    expect(failure(() => prepare(fragments([0, 9000 + 1025], durations)))).toEqual(['format', 'fragment-timing']);
  });
  it('derives the frame bound from the codec and the media timescale, never assuming 48 kHz ticks', () => {
    const durations = Array<number>(10).fill(15);
    // 48 kHz audio in a 1000 Hz timescale: one frame lasts 21.33 ticks.
    const ms = (gap: number): FragmentedLayout => ({ mediaScale: 1000, fragments: [{ decode: 0, durations }, { decode: 150 + gap, durations }] });
    expect(prepare(ms(21)).bytes.byteLength).toBeGreaterThan(0);
    expect(failure(() => prepare(ms(22)))).toEqual(['format', 'fragment-timing']);
    // 44.1 kHz audio in its own timescale.
    const cd = (gap: number): FragmentedLayout => ({ mediaScale: 44100, config: aacConfig(4, 1), fragments: [{ decode: 0, durations: Array<number>(10).fill(900) }, { decode: 9000 + gap, durations: Array<number>(10).fill(900) }] });
    expect(finalized(prepare(cd(1024)).bytes).deltas[9]).toBe(1924);
    expect(failure(() => prepare(cd(1025)))).toEqual(['format', 'fragment-timing']);
  });
  it('rejects gaps that would make the timeline longer than the encoded frames', () => {
    // Every declared duration is already a full frame, so any gap would invent time.
    expect(failure(() => prepare(fragments([0, 10241], Array<number>(10).fill(1024))))).toEqual(['format', 'fragment-timing']);
    // Many small gaps, each within one frame, that add up beyond the frames' nominal duration.
    const decodes = Array.from({ length: 8 }, (_, i) => i * (10 * 1020 + 200));
    expect(failure(() => prepare(fragments(decodes, Array<number>(10).fill(1020))))).toEqual(['format', 'fragment-timing']);
  });
  it.each([
    ['overlapping', [0, 1023999 - 2000]],
    ['backwards', [0, 1023999, 500]],
    ['repeated', [0, 0]],
  ] as const)('rejects %s fragment decode times', (_case, decodes) => {
    expect(failure(() => prepare(fragments(decodes, chromeAndroidLayout().fragments[0]?.durations ?? [])))).toEqual(['format', 'fragment-timing']);
  });
  it('admits gaps only for AAC-LC, while exact continuity stays codec-independent', () => {
    const durations = Array<number>(10).fill(900), he = aacConfig(3, 1, 5);
    expect(failure(() => prepare({ config: he, fragments: [{ decode: 0, durations }, { decode: 9100, durations }] }))).toEqual(['format', 'fragment-timing']);
    expect(prepare({ config: he, fragments: [{ decode: 0, durations }, { decode: 9000, durations }] }).duration).toBe(375);
  });
  it('rejects decode times beyond exact integer range and malformed sample ranges', () => {
    const bytes = fragmentedRecording(fragments([0, 9000], Array<number>(10).fill(900))), view = new DataView(bytes);
    const moofs: number[] = []; for (let pos = 0; pos < bytes.byteLength; pos += view.getUint32(pos)) if (String.fromCharCode(...new Uint8Array(bytes, pos + 4, 4)) === 'moof') moofs.push(pos);
    const tfdt = (moof: number) => at(bytes.slice(moof), ['moof', 'traf', 'tfdt']).start + moof;
    const huge = bytes.slice(0); new DataView(huge).setUint32(tfdt(moofs[1] ?? 0) + 4, 0xffffffff);
    expect(failure(() => prepareRecording(huge, 60000, maxSize))).toEqual(['format', 'fragment-timing']);
    const outside = bytes.slice(0), run = at(outside.slice(moofs[1] ?? 0), ['moof', 'traf', 'trun']).start + (moofs[1] ?? 0);
    new DataView(outside).setInt32(run + 8, 0x7ffffff0);
    expect(failure(() => prepareRecording(outside, 60000, maxSize))).toEqual(['format', 'sample-table']);
  });
});

describe('edit lists (Safari)', () => {
  it('starts from the exact source edit list', () => {
    expect(Array.from(SAFARI_ELST.slice(8), b => b.toString(16).padStart(2, '0')).join('')).toBe('0000000000000001000000000000084000010000');
  });
  it('converts the priming edit into an exact finalized edit over unchanged samples', () => {
    const layout = safariLayout(), source = fragmentedRecording(layout), result = prepareRecording(source, 60000, maxSize), out = finalized(result.bytes);
    expect(out.payloads).toHaveLength(1175);
    out.payloads.forEach((payload, i) => expect(payload).toEqual(samplePayload(i)));
    expect(out.deltas).toEqual(Array<number>(1175).fill(1024));
    // Media keeps the priming frames; presentation skips 2112 - 64 = 2048 ticks and covers the rest exactly.
    expect(out.mdhd).toEqual({ scale: 48000, duration: 1203200 });
    expect(out.mvhd).toEqual({ scale: 48000, duration: 1201152 }); expect(out.tkhd).toBe(1201152);
    const list = at(result.bytes, ['moov', 'trak', 'edts', 'elst']);
    expect(new Uint8Array(result.bytes.slice(list.start, list.end))).toEqual(new Uint8Array([...word(0), ...word(1), ...word(1201152), ...word(2048), ...word(0x10000)]));
    // The admitted duration is the full media duration, as the backend computes it: never shorter than presentation.
    expect(result.duration).toBe(25067); expect(inspectAudio(result.bytes, 60000, maxSize)).toBe(25067);
    expect(failure(() => prepareRecording(source, 25066, maxSize))).toEqual(['too-long', 'duration']);
  });
  it('places the edit between the track header and the media, as ISO/IEC 14496-12 orders them', () => {
    const result = prepare(safariLayout()), trak = at(result.bytes, ['moov', 'trak']), types: string[] = [];
    for (let pos = trak.start; pos < trak.end; pos += trak.view.getUint32(pos)) types.push(String.fromCharCode(...new Uint8Array(result.bytes, pos + 4, 4)));
    expect(types).toEqual(['tkhd', 'edts', 'mdia']);
  });
  it('accepts the same edit in a version-1 box and drops an identity edit', () => {
    expect(finalized(prepare(safariLayout(elst([[0, 2112, 0x10000]], 1))).bytes).mvhd.duration).toBe(1201152);
    const identity = prepare(safariLayout(elst([[0, 64, 0x10000]])));
    expect(child(identity.bytes, ['moov', 'trak', 'edts'])).toBeNull(); expect(finalized(identity.bytes).mvhd.scale).toBe(600);
  });
  it('keeps recordings without an edit list unchanged', () => {
    const out = finalized(prepare(safariLayout(null)).bytes);
    expect(out.mdhd.duration).toBe(1203200); expect(out.mvhd).toEqual({ scale: 600, duration: 15040 });
  });
  it.each([
    ['double rate', elst([[0, 2112, 0x20000]])],
    ['fractional rate', elst([[0, 2112, 0x18000]])],
    ['empty edit', elst([[0, -1, 0x10000]])],
    ['explicit segment duration', elst([[15015, 2112, 0x10000]])],
    ['two entries', elst([[0, 2112, 0x10000], [0, 2112, 0x10000]])],
    ['entry count beyond the box', elst([[0, 2112, 0x10000]], 0, 0, 2)],
    ['zero entries', elst([], 0, 0, 0)],
    ['flags', elst([[0, 2112, 0x10000]], 0, 1)],
    ['unknown version', (() => { const b = elst([[0, 2112, 0x10000]]); b[8] = 2; return b; })()],
    ['truncated entry', (() => { const b = elst([[0, 2112, 0x10000]]); const t = b.slice(0, -2); new DataView(t.buffer).setUint32(0, t.length); return t; })()],
    ['media time before the first sample', elst([[0, 32, 0x10000]])],
    ['a skip longer than encoder priming', elst([[0, 64 + 3 * 1024 + 1, 0x10000]])],
    ['a skip beyond the media', elst([[0, 64 + 1175 * 1024, 0x10000]])],
    ['a second child box', box('free')],
  ] as const)('rejects an edit list with %s', (_case, edits) => {
    const contents = _case === 'a second child box' ? new Uint8Array([...SAFARI_ELST, ...edits]) : edits;
    expect(failure(() => prepare(safariLayout(contents)))).toEqual(['format', 'edit-list']);
  });
  it('rejects more than one edit box and edits on configurations without known frame timing', () => {
    const twice = fragmentedRecording(safariLayout()), data = new Uint8Array(twice), trak = at(twice, ['moov', 'trak']);
    let edts = 0; for (let pos = trak.start; pos < trak.end; pos += trak.view.getUint32(pos)) if (String.fromCharCode(...data.slice(pos + 4, pos + 8)) === 'edts') edts = pos;
    const size = trak.view.getUint32(edts), copy = data.slice(edts, edts + size);
    const grown = new Uint8Array([...data.slice(0, edts), ...copy, ...data.slice(edts)]), view = new DataView(grown.buffer);
    // Grow moov and trak; trun data offsets are relative to each moof, which moves as a whole.
    view.setUint32(at(twice, ['moov']).start - 8, view.getUint32(at(twice, ['moov']).start - 8) + size);
    view.setUint32(trak.start - 8, view.getUint32(trak.start - 8) + size);
    expect(failure(() => prepareRecording(grown.buffer, 60000, maxSize))).toEqual(['format', 'edit-list']);
    expect(failure(() => prepare({ ...safariLayout(), config: aacConfig(3, 2, 5) }))).toEqual(['format', 'edit-list']);
  });
});
