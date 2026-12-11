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
const fresh = () => ({ revision: __REVISION__, capabilities: caps, policy,
  traceScope: 'Constructed candidates only. Constructor failures are unobservable.', attempts: [] });
let report = fresh(), original, normalized, active;
const urls = new Map();
function render(message) {
  el('status').textContent = message;
  el('start').disabled = Boolean(active || original || capabilityIssue());
  el('stop').disabled = active?.recorder?.state !== 'recording';
  for (const id of ['source','mode','duration']) el(id).disabled = Boolean(active || original);
  el('original').disabled = !original;
  el('normalized').disabled = !normalized;
  el('output').textContent = JSON.stringify(report, null, 2);
}
function retire(s) {
  clearTimeout(s.timer);
  const r = s.recorder;
  if (r) {
    r.ondataavailable = r.onstop = r.onerror = null;
    if (r.state !== 'inactive') r.stop();
  }
  for (const track of s.stream?.getTracks() ?? []) { track.onended = null; track.stop(); }
  s.stream = s.recorder = null;
  if (s.tone) { s.tone.stop(); s.tone.disconnect(); s.tone = null; }
  if (s.context) { void s.context.close().catch(() => {}); s.context = null; }
  if (s.player) {
    s.player.pause(); s.player.ontimeupdate = s.player.onerror = null;
    s.player.removeAttribute('src'); s.player.load(); URL.revokeObjectURL(s.playUrl);
    s.finishPlay?.('interrupted'); s.player = null;
  }
}
function finish(s, message) {
  if (active !== s) return;
  active = null;
  retire(s);
  report.status = message;
  render(message);
}
function stop() {
  const s = active;
  if (s?.recorder?.state !== 'recording') return;
  clearTimeout(s.timer);
  s.stopTime = performance.now();
  s.recorder.stop();
  s.timer = setTimeout(() => finish(s, 'Recorder stop timed out'), 4000);
  render('Finishing recording');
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
  retire(s);
  render('Original available. Inspecting recording.');
  s.timer = setTimeout(() => finish(s, 'Inspection timed out'), 15000);
  const bytes = await original.arrayBuffer();
  if (active !== s) return;
  normalized = admit(bytes, data);
  render('Checking decoding');
  data.originalSha256 = await hash(bytes);
  if (active !== s) return;
  if (globalThis.AudioContext) {
    s.context = new AudioContext();
    data.nativeDecode = await decode(s.context, bytes);
  } else data.nativeDecode = { status: 'Web Audio unavailable' };
  if (active !== s) return;
  if (normalized) {
    const finalBytes = await normalized.arrayBuffer();
    data.normalizedSha256 = await hash(finalBytes);
    if (active !== s) return;
    data.normalizedDecode = s.context ? await decode(s.context, finalBytes) : data.nativeDecode;
    if (active !== s) return;
    data.playback = await playback(s);
  }
  finish(s, 'Inspection complete');
}
async function start() {
  if (active || original || capabilityIssue()) return;
  report = fresh();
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
      r.onerror = () => finish(s, 'Recorder interrupted');
      r.onstop = () => inspect(s, chunks).catch(() => finish(s, 'Inspection failed'));
    });
    for (const track of s.stream.getTracks()) track.onended = () => finish(s, 'Source interrupted');
    s.started = performance.now();
    s.timer = setTimeout(stop, Math.min(target, 29500));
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
  const blob = kind === 'report' ? new Blob([JSON.stringify(report,null,2)], { type:'application/json' }) :
    kind === 'original' ? original : normalized;
  if (!blob) return;
  const extensions = { mp4:'mp4', webm:'webm', ogg:'ogg', adts:'aac' };
  const ext = kind === 'report' ? 'json' : kind === 'normalized' ? 'mp4' : extensions[report.container] ?? 'bin';
  const name = 'reals-' + (report.source ?? 'capabilities') + '-' + kind + '.' + ext;
  try {
    const file = new File([blob], name, { type: blob.type });
    if (navigator.canShare?.({ files:[file] })) { await navigator.share({ files:[file] }); return; }
    const link = document.createElement('a');
    if (!('download' in link)) throw Error();
    for (const url of urls.keys()) releaseUrl(url);
    link.href = URL.createObjectURL(blob); link.download = name;
    const url = link.href;
    urls.set(url, setTimeout(() => releaseUrl(url), 60000));
    document.body.append(link); link.click(); link.remove();
  } catch { render('Export canceled or unavailable. Retry in a browser with file sharing or downloads. The report can also be copied below.'); }
}
el('source').onchange = () => render(capabilityIssue() || 'Ready');
el('start').onclick = start; el('stop').onclick = stop; el('reset').onclick = reset;
for (const kind of ['original','normalized','report']) el(kind).onclick = () => save(kind);
function interrupt() { if (active) finish(active, 'Interrupted by page lifecycle'); }
document.addEventListener('visibilitychange', () => { if (document.hidden) interrupt(); });
window.addEventListener('pagehide', interrupt);
render(capabilityIssue() || 'Ready');
