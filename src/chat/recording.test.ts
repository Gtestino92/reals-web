import { afterEach, expect, it, vi } from 'vitest';
import { AudioFailure } from './audioFailure';
import { microphoneFailure, recorderCandidates, recordingCapability, startRecorder } from './recording';

afterEach(() => { vi.unstubAllGlobals(); Reflect.deleteProperty(navigator, 'mediaDevices'); });
const withMicrophone = () => Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn() } });
const bitrate = 64000, codec = 'audio/mp4;codecs=mp4a.40.2';

it('derives capability from real APIs, never from the user agent or a format probe', () => {
  const probe = vi.fn(() => false);
  vi.stubGlobal('MediaRecorder', Object.assign(function Recorder() {}, { isTypeSupported: probe }));
  withMicrophone();
  expect(recordingCapability()).toBeNull(); expect(probe).not.toHaveBeenCalled();
  vi.stubGlobal('isSecureContext', false); expect(recordingCapability()).toBe('insecure');
  vi.unstubAllGlobals(); vi.stubGlobal('MediaRecorder', undefined); expect(recordingCapability()).toBe('unsupported');
  vi.stubGlobal('MediaRecorder', function Recorder() {}); Reflect.deleteProperty(navigator, 'mediaDevices');
  expect(recordingCapability()).toBe('unsupported');
});

it.each([
  ['both MP4 types advertised', (type: string) => type.startsWith('audio/mp4'), [{ mimeType: codec, audioBitsPerSecond: bitrate }, { mimeType: codec }, { mimeType: 'audio/mp4', audioBitsPerSecond: bitrate }, { mimeType: 'audio/mp4' }, {}]],
  ['only generic MP4 advertised', (type: string) => type === 'audio/mp4', [{ mimeType: 'audio/mp4', audioBitsPerSecond: bitrate }, { mimeType: 'audio/mp4' }, {}]],
  ['no MP4 type advertised', () => false, [{}]],
  ['probe throws', () => { throw new Error('probe'); }, [{ mimeType: codec, audioBitsPerSecond: bitrate }, { mimeType: codec }, { mimeType: 'audio/mp4', audioBitsPerSecond: bitrate }, { mimeType: 'audio/mp4' }, {}]],
] as const)('orders a bounded candidate list when %s', (_case, probe, expected) => {
  vi.stubGlobal('MediaRecorder', { isTypeSupported: probe });
  expect(recorderCandidates()).toEqual(expected);
});

it('tries advertised MP4 types before types the probe could not answer for', () => {
  vi.stubGlobal('MediaRecorder', { isTypeSupported: (type: string) => { if (type === codec) throw new Error('probe'); return true; } });
  expect(recorderCandidates().map(c => c.mimeType ?? null)).toEqual(['audio/mp4', 'audio/mp4', codec, codec, null]);
});

it('requests only MP4 types or the native default, never another named format', () => {
  vi.stubGlobal('MediaRecorder', {});
  for (const candidate of recorderCandidates()) expect(candidate.mimeType === undefined || candidate.mimeType.startsWith('audio/mp4')).toBe(true);
});

class Fake {
  static refuse: (options: MediaRecorderOptions) => string | null = () => null;
  state: RecordingState = 'inactive';
  ondataavailable: unknown = null; onerror: unknown = null; onstop: unknown = null;
  stop = vi.fn(() => { this.state = 'inactive'; });
  constructor(_stream: MediaStream, readonly options: MediaRecorderOptions) { const name = Fake.refuse(options); if (name) throw new DOMException('synthetic', name); }
  start() { this.state = 'recording'; }
}
const stream = (ended = false) => ({ getTracks: () => [{ readyState: ended ? 'ended' : 'live' }] }) as unknown as MediaStream;

it('wires each candidate before start() and returns the first recorder that is actually recording', () => {
  Fake.refuse = options => options.audioBitsPerSecond ? 'NotSupportedError' : null;
  vi.stubGlobal('MediaRecorder', Fake);
  const wired: unknown[] = [], served: unknown[] = [];
  const recorder = startRecorder(stream(), [{ mimeType: codec, audioBitsPerSecond: bitrate }, { mimeType: codec }, {}], (r, candidate) => { wired.push(r); served.push(candidate); });
  expect((recorder as unknown as Fake).options).toEqual({ mimeType: codec });
  expect(wired).toEqual([recorder]); expect(recorder.state).toBe('recording');
  // The wired configuration is the one that started (diagnostics name it).
  expect(served).toEqual([{ mimeType: codec }]);
});

it.each([
  ['SecurityError', 'initialization'],
  ['InvalidStateError', 'interrupted'],
] as const)('stops negotiating after a %s and reports %s', (name, kind) => {
  Fake.refuse = () => name; vi.stubGlobal('MediaRecorder', Fake);
  const attempts: unknown[] = [];
  Fake.refuse = options => { attempts.push(options); return name; };
  expect(() => startRecorder(stream(), [{ mimeType: codec }, {}], () => {})).toThrow(expect.objectContaining({ kind }));
  expect(attempts).toHaveLength(1);
});

it('reports exhaustion as an initialization failure and an ended stream as an interruption', () => {
  Fake.refuse = () => 'NotSupportedError'; vi.stubGlobal('MediaRecorder', Fake);
  expect(() => startRecorder(stream(), [{ mimeType: codec }, {}], () => {})).toThrow(new AudioFailure('initialization'));
  Fake.refuse = () => null;
  expect(() => startRecorder(stream(true), [{}], () => {})).toThrow(new AudioFailure('interrupted'));
});

it.each([
  ['NotAllowedError', 'permission'], ['SecurityError', 'policy'],
  ['NotFoundError', 'device'], ['OverconstrainedError', 'device'], ['NotReadableError', 'device'], ['AbortError', 'device'],
  ['TypeError', 'microphone'], ['', 'microphone'],
] as const)('maps a getUserMedia %s to %s by name', (name, kind) => {
  expect(microphoneFailure(name ? new DOMException('localized text', name) : 'opaque')).toBe(kind);
});

it.each([
  ['denied', 'blocked'], ['granted', 'system'], ['prompt', 'permission'], ['unknown', 'permission'],
] as const)('refines a NotAllowedError by the %s permission state', (state, kind) => {
  expect(microphoneFailure(new DOMException('localized text', 'NotAllowedError'), state)).toBe(kind);
  // Other failures do not depend on the permission state.
  expect(microphoneFailure(new DOMException('localized text', 'NotFoundError'), state)).toBe('device');
});

/** A candidate that starts recording, then throws an option failure from start(). */
class Partial extends Fake {
  static attempts: MediaRecorderOptions[] = [];
  static stopBehaviour: 'stops' | 'throws' | 'stays-active' = 'stops';
  constructor(stream: MediaStream, options: MediaRecorderOptions) { super(stream, options); Partial.attempts.push(options); }
  override start() { this.state = 'recording'; if (Partial.attempts.length === 1) throw new DOMException('synthetic', 'NotSupportedError'); }
  override stop = vi.fn(() => {
    if (Partial.stopBehaviour === 'throws') throw new DOMException('synthetic', 'InvalidStateError');
    if (Partial.stopBehaviour === 'stops') this.state = 'inactive';
  });
}

it.each(['throws', 'stays-active'] as const)('aborts negotiation when a partly started candidate %s on stop, constructing no later candidate', behaviour => {
  Fake.refuse = () => null; Partial.attempts = []; Partial.stopBehaviour = behaviour; vi.stubGlobal('MediaRecorder', Partial);
  const recorders: Partial[] = [];
  expect(() => startRecorder(stream(), [{ mimeType: codec }, {}], r => { recorders.push(r as unknown as Partial); })).toThrow(new AudioFailure('initialization'));
  expect(Partial.attempts).toEqual([{ mimeType: codec }]);
  // Handlers are detached before the cleanup attempt, whatever its outcome.
  expect(recorders[0]?.stop).toHaveBeenCalledTimes(1); expect(recorders[0]?.ondataavailable).toBeNull(); expect(recorders[0]?.onstop).toBeNull(); expect(recorders[0]?.onerror).toBeNull();
});

it('continues on the same stream when a partly started candidate is safely retired', () => {
  Fake.refuse = () => null; Partial.attempts = []; Partial.stopBehaviour = 'stops'; vi.stubGlobal('MediaRecorder', Partial);
  const recorder = startRecorder(stream(), [{ mimeType: codec }, {}], () => {});
  expect(Partial.attempts).toEqual([{ mimeType: codec }, {}]); expect((recorder as unknown as Partial).options).toEqual({});
});
