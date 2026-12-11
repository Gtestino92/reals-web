import { fragments } from './layout.mjs';
import { detectContainer, prepareRecording } from '../../src/chat/audio.ts';
import { AudioFailure, admissionCode, admissionDetail } from '../../src/chat/audioFailure.ts';

// Backend chat-audio configuration defaults (application.yml); the live policy normally arrives by API.
export const policy = { durationMs: 60000, maxBytes: 2 * 1024 * 1024 };
export function mime(value) {
  return /^audio\/(?:mp4|aac|ogg|webm|wav|mpeg)(?:;\s*codecs="?([a-z0-9.,-]{1,32})"?)?$/i.test(value) ? value : value ? 'other' : '';
}

// Independent shallow ISO box walk. Only known box names and counts leave this function.
export function layout(bytes) {
  const view = new DataView(bytes), counts = {};
  for (let pos = 0, n = 0; pos < view.byteLength;) {
    if (pos + 8 > view.byteLength || ++n > 4096) return { status: 'unsupported layout' };
    const size = view.getUint32(pos);
    if (size < 8 || size > view.byteLength - pos) return { status: 'unsupported layout' };
    const type = String.fromCharCode(...new Uint8Array(bytes, pos + 4, 4));
    const key = ['ftyp','moov','moof','mdat','free','sidx','mfra'].includes(type) ? type : 'other';
    counts[key] = (counts[key] ?? 0) + 1;
    pos += size;
  }
  return counts.moov ? { status: 'top-level boxes only', counts } : { status: 'unsupported layout' };
}
export function admit(bytes, report) {
  report.container = detectContainer(bytes);
  report.layout = layout(bytes);
  if (report.container === 'mp4') report.layout.fragmented = fragments(bytes);
  try {
    const prepared = prepareRecording(bytes, policy.durationMs, policy.maxBytes);
    report.admission = { accepted: true, durationMs: prepared.duration };
    return new Blob([prepared.bytes], { type: 'audio/mp4' });
  } catch (error) {
    if (!(error instanceof AudioFailure)) throw error;
    report.admission = { accepted: false, kind: error.kind, code: admissionCode(error),
      detail: admissionDetail(error, { requested: report.attempts.at(-1)?.mimeType, actual: report.recorderMime,
        bytes: bytes.byteLength, container: report.container }) };
    return null;
  }
}
export async function hash(bytes) {
  if (!globalThis.crypto?.subtle) return null;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('');
}
export async function decode(context, bytes) {
  try {
    const audio = await context.decodeAudioData(bytes.slice(0));
    return { seconds: audio.duration, sampleRate: audio.sampleRate, channels: audio.numberOfChannels };
  } catch { return { status: 'decode unavailable or failed' }; }
}
