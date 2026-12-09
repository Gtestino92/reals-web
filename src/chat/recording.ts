import { AudioFailure, errorName, type AudioFailureKind } from './audioFailure';
import type { MicrophonePermission } from './microphonePermission';

/**
 * Static recording capability, evaluated during rendering. It never requests permission and never
 * probes formats: `MediaRecorder.isTypeSupported` is only a negotiation hint (see `recorderCandidates`).
 * Insecure contexts hide `navigator.mediaDevices`, so that cause is reported first.
 */
export function recordingCapability(): 'insecure' | 'unsupported' | null {
  if (globalThis.isSecureContext === false) return 'insecure';
  if (typeof MediaRecorder !== 'function') return 'unsupported';
  return typeof navigator.mediaDevices?.getUserMedia === 'function' ? null : 'unsupported';
}

export interface RecorderCandidate { readonly mimeType?: string; readonly audioBitsPerSecond?: number }
/** Canonical upload is audio-only MP4/AAC. `audio/aac` (raw ADTS) and WebM/Ogg are not MP4 and are not requested. */
export const MP4_RECORDING_TYPES = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4'] as const;
const AUDIO_BITS_PER_SECOND = 64_000;

/** true/false when the browser answers; null when the probe is missing or throws. */
function advertised(type: string): boolean | null {
  try {
    return typeof MediaRecorder.isTypeSupported === 'function' ? MediaRecorder.isTypeSupported(type) === true : null;
  } catch {
    return null;
  }
}

/**
 * Bounded, deterministic recorder configurations in preference order:
 * MP4 types the browser advertises, then MP4 types it could not answer for (each with the
 * established 64 kbit/s bitrate first, then without a bitrate), and finally the browser's native
 * defaults. A type the browser explicitly refuses is skipped. The native default may produce
 * any container: the recorded bytes, not the configuration, decide admission.
 */
export function recorderCandidates(): RecorderCandidate[] {
  const probed = MP4_RECORDING_TYPES.map(mimeType => ({ mimeType, supported: advertised(mimeType) }));
  const ordered = [...probed.filter(p => p.supported === true), ...probed.filter(p => p.supported === null)];
  return [...ordered.flatMap(({ mimeType }) => [{ mimeType, audioBitsPerSecond: AUDIO_BITS_PER_SECOND }, { mimeType }]), {}];
}

/** Failures attributable to the requested options: only these move on to the next candidate. */
const OPTION_FAILURES = new Set(['NotSupportedError', 'TypeError']);

/**
 * Detach a candidate that never became the recording and stop it if it partly started.
 * Returns whether it is provably inactive; only then may another candidate use the same stream.
 */
function retire(recorder: MediaRecorder): boolean {
  recorder.ondataavailable = null; recorder.onerror = null; recorder.onstop = null;
  try {
    if (recorder.state !== 'inactive') recorder.stop();
    return recorder.state === 'inactive';
  } catch {
    return false;
  }
}

const live = (stream: MediaStream) => stream.getTracks().some(track => track.readyState !== 'ended');

/**
 * Start exactly one recorder on an already acquired stream, trying candidates in order.
 * `wire` installs the handlers before `start()` and learns which configuration it serves (diagnostics only); a failed candidate is detached and stopped
 * without releasing the shared stream, which stays owned by the caller. Only constructor or
 * synchronous `start()` option failures fall back; security, state and stream failures stop
 * negotiation. Nothing is retried once a recorder reports the `recording` state, and negotiation
 * aborts (`initialization`) when a failed candidate cannot be shown to be inactive, so two recorders
 * never share the stream. The caller then releases every track; nothing requests permission again.
 */
export function startRecorder(stream: MediaStream, candidates: readonly RecorderCandidate[], wire: (recorder: MediaRecorder, candidate: RecorderCandidate) => void): MediaRecorder {
  for (const candidate of candidates) {
    if (!live(stream)) throw new AudioFailure('interrupted');
    let recorder: MediaRecorder | null = null;
    try {
      recorder = new MediaRecorder(stream, candidate);
      wire(recorder, candidate);
      recorder.start();
      if (recorder.state === 'recording') return recorder;
    } catch (error) {
      const retired = !recorder || retire(recorder);
      if (!OPTION_FAILURES.has(errorName(error))) throw new AudioFailure(errorName(error) === 'InvalidStateError' ? 'interrupted' : 'initialization');
      if (!retired) throw new AudioFailure('initialization');
      continue;
    }
    if (!retire(recorder)) throw new AudioFailure('initialization');
  }
  throw new AudioFailure('initialization');
}

/**
 * Map a getUserMedia rejection by its standard DOMException name. A `NotAllowedError` is refined by the
 * permission state read after the rejection (never by its localized message): blocked in site settings, refused
 * by the system despite site permission, or a prompt that was dismissed or could not be shown.
 */
export function microphoneFailure(error: unknown, permission: MicrophonePermission = 'unknown'): AudioFailureKind {
  switch (errorName(error)) {
    case 'NotAllowedError': return permission === 'denied' ? 'blocked' : permission === 'granted' ? 'system' : 'permission';
    case 'SecurityError': return 'policy';
    case 'NotFoundError': case 'OverconstrainedError': case 'NotReadableError': case 'AbortError': return 'device';
    default: return 'microphone';
  }
}
