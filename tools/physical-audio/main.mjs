import { MP4_RECORDING_TYPES, recorderCandidates, startRecorder, microphoneFailure } from '../../src/chat/recording.ts';
import { admit, decode, hash, mime, policy } from './diagnostics.mjs';

const el = id => document.getElementById(id);
const support = Object.fromEntries(MP4_RECORDING_TYPES.map(type => {
  try { return [type, globalThis.MediaRecorder?.isTypeSupported?.(type) ?? null]; }
  catch { return [type, null]; }
}));
for (const type of MP4_RECORDING_TYPES) if (support[type]) el('mode').add(new Option(type, type));
const caps = { secure: isSecureContext, mediaRecorder: typeof MediaRecorder === 'function',
  microphone: typeof navigator.mediaDevices?.getUserMedia === 'function',
  synthetic: typeof globalThis.AudioContext?.prototype.createMediaStreamDestination === 'function', support };
function capabilityIssue() {
  if (!caps.secure) return 'Open this page over trusted HTTPS or on loopback.';
  if (!caps.mediaRecorder) return 'MediaRecorder is unavailable in this browser.';
  if (!caps[el('source').value]) return 'This recording source is unavailable. Select another source or browser.';
  return '';
}
// Export conventional software versions only. Never retain the full user-agent string.
function versions(ua = '') {
  const browser = /\b(Edg|FxiOS|Firefox|CriOS|Chrome|Version)\/(\d{1,3}(?:\.\d{1,4}){0,3})\b/g;
  const matches = [...ua.slice(0, 512).matchAll(browser)];
  const match = matches.find(m => m[1] === 'Edg') ?? matches[0];
  const os = /\b(iPhone OS|CPU OS|Android|Windows NT|Mac OS X) (\d{1,3}(?:[._]\d{1,4}){0,3})\b/.exec(ua.slice(0, 512));
  return { browser: match ? (match[1] === 'Version' ? 'Safari' : match[1]) + ' ' + match[2] : null,
    os: os ? os[1] + ' ' + os[2].replaceAll('_', '.') : null };
}
const fresh = () => ({ phase: 'capabilities', versions: versions(navigator.userAgent), revision: __REVISION__, capabilities: caps, policy,
  traceScope: 'Constructed candidates only. Constructor failures are unobservable.', attempts: [] });
let report = fresh(), original, normalized, active;
const urls = new Map();
function render(message) {
  el('status').textContent = message;
  el('start').disabled = Boolean(active || original || capabilityIssue());
  el('stop').disabled = active?.recorder?.state !== 'recording';
  for (const id of ['source','mode','duration']) el(id).disabled = Boolean(active || original);
  el('report').disabled = Boolean(active);
  el('original').disabled = Boolean(active) || !original;
  el('normalized').disabled = Boolean(active) || !normalized;
  el('output').textContent = JSON.stringify(report, null, 2);
}
function retire(s) {
  const { recorder, stream, tone, context, player, playUrl, finishPlay, timer } = s;
  Object.assign(s, { recorder:null, stream:null, tone:null, context:null, player:null, playUrl:null, finishPlay:null, timer:null });
  let clean = true;
  function release(action) {
    try { action(); } catch { clean = false; }
  }
  clearTimeout(timer);
  if (recorder) {
    recorder.ondataavailable = recorder.onstop = recorder.onerror = null;
    release(() => { if (recorder.state !== 'inactive') recorder.stop(); });
  }
  for (const track of stream?.getTracks() ?? []) {
    track.onended = null;
    release(() => track.stop());
  }
  if (tone) { release(() => tone.stop()); release(() => tone.disconnect()); }
  if (context) release(() => { void context.close().catch(() => {}); });
  if (player) {
    player.ontimeupdate = player.onerror = null;
    release(() => player.pause());
    release(() => player.removeAttribute('src'));
    release(() => player.load());
  }
  if (playUrl) release(() => URL.revokeObjectURL(playUrl));
  finishPlay?.('interrupted');
  return clean;
}
function finish(s, message) {
  if (active !== s) return;
  active = null;
  if (!retire(s)) report.cleanup = 'Resource retirement failed';
  report.phase = message === 'Inspection complete' ? 'complete' : 'incomplete';
  report.status = message;
  render(message);
}
function stop() {
  const s = active;
  if (s?.recorder?.state !== 'recording') return;
  clearTimeout(s.timer);
  s.stopTime = performance.now();
  s.timer = setTimeout(() => finish(s, 'Recorder stop timed out'), 4000);
  render('Finishing recording');
  try { s.recorder.stop(); } catch { finish(s, 'Recorder stop failed'); }
}
async function playback(s) {
  s.playUrl = URL.createObjectURL(normalized);
  const player = s.player = new Audio(s.playUrl);
  player.muted = true;
  return new Promise(resolve => {
    s.finishPlay = resolve;
    player.onerror = () => resolve('failed');
    player.ontimeupdate = () => { if (player.currentTime > 0) resolve('played'); };
    player.play().catch(() => resolve('blocked or failed'));
  });
}
async function inspect(s, chunks) {
  if (active !== s) return;
  const data = s.report;
  data.elapsedMs = Math.round((s.stopTime ?? performance.now()) - s.started);
  data.recorderMime = mime(s.recorder.mimeType);
  original = new Blob(chunks, { type: s.recorder.mimeType });
  data.blobMime = mime(original.type);
  data.bytes = original.size;
  if (!retire(s)) return finish(s, 'Capture retirement failed');
  data.phase = 'inspecting';
  render('Inspecting recording');
  s.timer = setTimeout(() => finish(s, 'Inspection timed out'), 15000);
  const bytes = await original.arrayBuffer();
  if (active !== s) return;
  normalized = admit(bytes, data);
  render('Checking decoding');
  const originalSha256 = await hash(bytes);
  if (active !== s) return;
  data.originalSha256 = originalSha256;
  if (globalThis.AudioContext) {
    s.context = new AudioContext();
    const nativeDecode = await decode(s.context, bytes);
    if (active !== s) return;
    data.nativeDecode = nativeDecode;
  } else data.nativeDecode = { status: 'Web Audio unavailable' };
  if (normalized) {
    const finalBytes = await normalized.arrayBuffer();
    if (active !== s) return;
    const normalizedSha256 = await hash(finalBytes);
    if (active !== s) return;
    data.normalizedSha256 = normalizedSha256;
    const normalizedDecode = s.context ? await decode(s.context, finalBytes) : data.nativeDecode;
    if (active !== s) return;
    data.normalizedDecode = normalizedDecode;
    const played = await playback(s);
    if (active !== s) return;
    data.playback = played;
  }
  finish(s, 'Inspection complete');
}
async function start() {
  if (active || original || capabilityIssue()) return;
  report = fresh();
  report.recordingId = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
  report.phase = 'acquiring';
  const s = active = { report };
  const source = report.source = el('source').value;
  const mode = report.scenario = el('mode').value;
  const target = report.targetMs = Number(el('duration').value) * 1000;
  const candidates = report.requested = mode === 'production' ? recorderCandidates() : mode === 'default' ? [{}] : [{ mimeType: mode }];
  let stage = 'acquisition';
  render('Preparing source');
  try {
    if (source === 'microphone') {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      if (active !== s) { stream.getTracks().forEach(t => t.stop()); return; }
      s.stream = stream;
    } else {
      s.context = new AudioContext();
      const dest = s.context.createMediaStreamDestination();
      s.stream = dest.stream;
      s.tone = s.context.createOscillator();
      const gain = s.context.createGain();
      gain.gain.value = 0.05;
      s.tone.connect(gain).connect(dest);
      s.tone.start();
      await s.context.resume();
      if (active !== s) return;
    }
    stage = 'initialization';
    const chunks = [];
    let bytes = 0;
    report.chunks = { count: 0, first: [] };
    s.recorder = startRecorder(s.stream, candidates, (r, options) => {
      report.attempts.push(options);
      r.ondataavailable = ({ data }) => {
        if (active !== s || s.recorder !== r) return;
        bytes += data.size;
        if (bytes > policy.maxBytes * 2 || chunks.length >= 1024) return finish(s, 'Capture safety cap exceeded');
        chunks.push(data);
        report.chunks.count++;
        if (chunks.length <= 12) report.chunks.first.push({ bytes: data.size, mime: mime(data.type) });
      };
      r.onerror = () => { if (s.recorder === r) finish(s, 'Recorder interrupted'); };
      r.onstop = () => {
        if (s.recorder === r) void inspect(s, chunks).catch(() => finish(s, 'Inspection failed'));
      };
    });
    const captureStream = s.stream;
    for (const track of captureStream.getTracks()) {
      track.onended = () => { if (s.stream === captureStream) finish(s, 'Source interrupted'); };
    }
    s.started = performance.now();
    s.timer = setTimeout(stop, Math.min(target, 29500));
    report.phase = 'recording';
    render('Recording');
  } catch (error) {
    finish(s, stage === 'acquisition' && source === 'microphone' ? microphoneFailure(error) : stage);
  }
}
function releaseUrl(url) { clearTimeout(urls.get(url)); urls.delete(url); URL.revokeObjectURL(url); }
function reset() {
  if (active) finish(active, 'Discarded');
  for (const url of urls.keys()) releaseUrl(url);
  original = normalized = null; report = fresh(); render(capabilityIssue() || 'Ready');
}
async function save(kind) {
  if (active) return;
  const snapshot = report;
  const blob = kind === 'report' ? new Blob([JSON.stringify(report,null,2)], { type:'application/json' }) :
    kind === 'original' ? original : normalized;
  if (!blob) return;
  const extensions = { mp4:'mp4', webm:'webm', ogg:'ogg', adts:'aac' };
  const ext = kind === 'report' ? 'json' : kind === 'normalized' ? 'mp4' : extensions[report.container] ?? 'bin';
  const name = 'reals-' + (report.recordingId ?? 'capabilities') + '-' + kind + '.' + ext;
  try {
    if (el('method').value === 'share') {
      const file = new File([blob], name, { type: blob.type });
      if (!navigator.canShare?.({ files:[file] })) throw Error();
      await navigator.share({ files:[file] });
      return;
    }
    const link = document.createElement('a');
    if (!('download' in link)) throw Error();
    for (const url of urls.keys()) releaseUrl(url);
    link.href = URL.createObjectURL(blob); link.download = name;
    const url = link.href;
    urls.set(url, setTimeout(() => releaseUrl(url), 60000));
    document.body.append(link); link.click(); link.remove();
  } catch { if (report === snapshot) render('Export canceled or unavailable. Select Download and press the artifact button to try a download. You can also copy the visible report.'); }
}
el('method').value = navigator.canShare ? 'share' : 'download';
el('source').onchange = () => render(capabilityIssue() || 'Ready');
el('start').onclick = start; el('stop').onclick = stop; el('reset').onclick = reset;
for (const kind of ['original','normalized','report']) el(kind).onclick = () => save(kind);
function interrupt() { if (active) finish(active, 'Interrupted by page lifecycle'); }
document.addEventListener('visibilitychange', () => { if (document.hidden) interrupt(); });
window.addEventListener('pagehide', interrupt);
render(capabilityIssue() || 'Ready');
