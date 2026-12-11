import { recordingCapability, recorderCandidates, startRecorder } from '../src/chat/recording.ts';
import { detectContainer, prepareRecording } from '../src/chat/audio.ts';
import { AudioFailure, admissionCode, admissionDetail } from '../src/chat/audioFailure.ts';

const types = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'];
window.capabilities = {
  userAgent: navigator.userAgent, secureContext: isSecureContext, recordingCapability: recordingCapability(),
  mediaRecorder: typeof MediaRecorder === 'function', mediaDevices: Boolean(navigator.mediaDevices),
  getUserMedia: typeof navigator.mediaDevices?.getUserMedia === 'function',
  syntheticAudio: typeof globalThis.AudioContext?.prototype.createMediaStreamDestination === 'function',
  isTypeSupported: Object.fromEntries(types.map(type => {
    try { return [type, globalThis.MediaRecorder?.isTypeSupported?.(type) ?? null]; }
    catch (error) { return [type, { error: String(error) }]; }
  })),
};

async function bounded(promise, ms) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error('Timed out after ' + ms + ' ms')), ms);
    })]);
  } finally { clearTimeout(timer); }
}

async function decode(context, bytes) {
  try {
    const audio = await bounded(context.decodeAudioData(bytes.slice(0)), 8000);
    return { seconds: audio.duration, rate: audio.sampleRate, channels: audio.numberOfChannels };
  } catch (error) { return { error: String(error) }; }
}

async function playback(bytes) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mp4' }));
  const audio = new Audio(url);
  audio.muted = true;
  try {
    await bounded(audio.play(), 5000);
    await bounded(new Promise(resolve => {
      audio.ontimeupdate = () => { if (audio.currentTime > 0) resolve(); };
    }), 3000);
    return { seconds: audio.duration, playedSeconds: audio.currentTime };
  } catch (error) { return { error: String(error) }; }
  finally { audio.pause(); audio.removeAttribute('src'); audio.load(); URL.revokeObjectURL(url); }
}

async function save(kind, bytes) {
  const reader = new FileReader();
  const encoded = new Promise((resolve, reject) => {
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(reader.error);
  });
  reader.readAsDataURL(new Blob([bytes]));
  await window.saveAudio(kind, await encoded);
}

async function run({ targetMs, policyMs, maxBytes, nativeDefault }) {
  const result = { attempts: [] };
  let context, destination, oscillator, recorder, timer;
  let stage = 'native-recording';
  try {
    context = new AudioContext();
    await bounded(context.resume(), 5000);
    oscillator = context.createOscillator();
    const gain = context.createGain();
    gain.gain.value = 0.05;
    destination = context.createMediaStreamDestination();
    oscillator.connect(gain).connect(destination);
    oscillator.start();
    const chunks = [];
    const stopped = new Promise((resolve, reject) => {
      recorder = startRecorder(destination.stream, nativeDefault ? [{}] : recorderCandidates(), (candidate, options) => {
        result.attempts.push(options);
        result.requested = options;
        candidate.ondataavailable = event => chunks.push(event.data);
        candidate.onstop = resolve;
        candidate.onerror = event => reject(event.error || Error('MediaRecorder error'));
      });
    });
    const start = performance.now();
    timer = setTimeout(() => { if (recorder?.state === 'recording') recorder.stop(); }, targetMs);
    await bounded(stopped, targetMs + 5000);
    result.elapsedMs = performance.now() - start;
    result.recorderMime = recorder.mimeType;
    result.chunkMime = chunks[0]?.type ?? null;
    const blob = new Blob(chunks, { type: recorder.mimeType });
    result.blobMime = blob.type;
    const bytes = await blob.arrayBuffer();
    stage = 'harness';
    await save('native', bytes);
    result.container = detectContainer(bytes);
    result.nativeDecode = await decode(context, bytes);
    let prepared;
    try {
      prepared = prepareRecording(bytes, policyMs, maxBytes);
    } catch (error) {
      if (!(error instanceof AudioFailure)) throw error;
      result.admission = { accepted: false, kind: error.kind, code: admissionCode(error),
        detail: admissionDetail(error, { requested: result.requested.mimeType, actual: result.recorderMime,
          bytes: bytes.byteLength, container: result.container }) };
      return result;
    }
    result.admission = { accepted: true, durationMs: prepared.duration };
    await save('normalized', prepared.bytes);
    result.normalizedDecode = await decode(context, prepared.bytes);
    result.playback = await playback(prepared.bytes);
  } catch (error) {
    result.failure = { stage, error: String(error), kind: error instanceof AudioFailure ? error.kind : undefined };
  } finally {
    clearTimeout(timer);
    if (recorder?.state === 'recording') recorder.stop();
    destination?.stream.getTracks().forEach(track => track.stop());
    oscillator?.disconnect();
    await context?.close();
  }
  return result;
}

document.querySelector('button').onclick = () => {
  window.finished = run(window.scenario);
};
