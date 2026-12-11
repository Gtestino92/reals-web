import { mkdir, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

// Install playwright-core@1.66.0 in an isolated prefix (see workflow).
const require = createRequire(path.resolve(process.env.PROBE_PREFIX || '.', 'package.json'));
const directory = path.resolve(process.env.PROBE_OUTPUT || 'artifacts/webkit-audio-probe');
const report = { platform: os.platform(), release: os.release(), arch: os.arch(), status: 'harness-error' };
const types = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'];

// Runs inside the loopback document. The click calls resume() during user activation.
function installProbe(types) {
  const support = {};
  const errors = [];
  for (const type of types) {
    try {
      support[type] = globalThis.MediaRecorder?.isTypeSupported?.(type) ?? null;
    } catch (error) {
      support[type] = null;
      errors.push({ stage: 'isTypeSupported', type, error: String(error) });
    }
  }
  const caps = {
    userAgent: navigator.userAgent, secureContext: isSecureContext,
    mediaRecorder: typeof MediaRecorder === 'function', mediaDevices: Boolean(navigator.mediaDevices),
    getUserMedia: typeof navigator.mediaDevices?.getUserMedia === 'function',
    syntheticAudio: typeof globalThis.AudioContext?.prototype.createMediaStreamDestination === 'function',
    isTypeSupported: support, errors,
  };
  document.querySelector('button').onclick = () => { window.recording = record(); };
  async function record() {
    let context, oscillator, gain, destination, recorder, resumeTimer, stopTimer, deadline;
    const result = { requestedMimeType: null, errors: [] };
    let stage = 'initialization';
    try {
      context = new AudioContext();
      await Promise.race([context.resume(), new Promise((_, reject) => {
        resumeTimer = setTimeout(() => reject(Error('AudioContext resume timed out')), 5000);
      })]);
      clearTimeout(resumeTimer);
      oscillator = context.createOscillator();
      gain = context.createGain();
      gain.gain.value = 0.05;
      destination = context.createMediaStreamDestination();
      oscillator.connect(gain).connect(destination);
      oscillator.start();
      const candidates = types.slice(0, 2).filter(type => support[type]);
      for (const type of [...candidates, null]) {
        result.requestedMimeType = type;
        try {
          recorder = new MediaRecorder(destination.stream, type ? { mimeType: type, audioBitsPerSecond: 64000 } : {});
          recorder.start();
          break;
        } catch (error) {
          result.errors.push({ stage, type, error: String(error) });
          if (!type || !['NotSupportedError', 'TypeError'].includes(error.name)) throw error;
        }
      }
      stage = 'recording';
      const started = performance.now();
      const chunks = [];
      await new Promise((resolve, reject) => {
        recorder.ondataavailable = event => chunks.push(event.data);
        recorder.onerror = event => reject(event.error || Error('MediaRecorder error'));
        recorder.onstop = resolve;
        stopTimer = setTimeout(() => { if (recorder.state !== 'inactive') recorder.stop(); }, 5000);
        deadline = setTimeout(() => reject(Error('stop event timed out')), 10000);
      });
      result.elapsedMs = performance.now() - started;
      result.recorderMimeType = recorder.mimeType;
      result.blobMimeType = chunks[0]?.type ?? null;
      const blob = new Blob(chunks, { type: result.blobMimeType || '' });
      if (!blob.size) throw Error('Empty recording');
      const bytes = await blob.arrayBuffer();
      result.bytes = Array.from(new Uint8Array(bytes));
      stage = 'decode';
      let decodeTimer;
      try {
        const decoded = await Promise.race([context.decodeAudioData(bytes), new Promise((_, reject) => {
          decodeTimer = setTimeout(() => reject(Error('decode timed out')), 8000);
        })]);
        result.decodedSeconds = decoded.duration;
      } finally {
        clearTimeout(decodeTimer);
      }
      result.status = 'decoded';
    } catch (error) {
      result.status = stage + '-error';
      result.errors.push({ stage, error: String(error) });
    } finally {
      clearTimeout(resumeTimer);
      clearTimeout(stopTimer);
      clearTimeout(deadline);
      if (recorder && recorder.state !== 'inactive') recorder.stop();
      destination?.stream.getTracks().forEach(track => track.stop());
      oscillator?.disconnect();
      gain?.disconnect();
      await context?.close();
    }
    return result;
  }
  return caps;
}

let browser, timer;
await mkdir(directory, { recursive: true });
try {
  report.playwright = require('playwright-core/package.json').version;
  if (report.playwright !== '1.66.0') throw Error('Expected playwright-core 1.66.0');
  browser = await require('playwright-core').webkit.launch({ timeout: 20000 });
  report.webkit = browser.version();
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  const url = 'http://127.0.0.1/';
  await page.route(url, route => route.fulfill({ contentType: 'text/html', body: '<button>Record tone</button>' }));
  await page.goto(url);
  const caps = await page.evaluate(installProbe, types);
  report.capabilities = caps;
  if (!caps.secureContext) throw Error('Loopback document is insecure');
  if (caps.mediaRecorder && caps.syntheticAudio) {
    await page.getByRole('button').click();
    const { bytes, status, ...recording } = await Promise.race([
      page.evaluate(() => window.recording),
      new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Browser probe timed out')), 30000); }),
    ]);
    report.recording = recording;
    if (bytes) {
      const data = Buffer.from(bytes);
      recording.byteCount = data.length;
      recording.signatureHex = data.subarray(0, 16).toString('hex');
      recording.container = data.toString('ascii', 4, 8) === 'ftyp' ? 'mp4'
        : recording.signatureHex.startsWith('1a45dfa3') ? 'ebml' : 'unknown';
      recording.file = 'tone.' + ({ mp4: 'mp4', ebml: 'webm', unknown: 'bin' }[recording.container]);
      const file = path.join(directory, recording.file);
      await writeFile(file, data);
      // The MP4 signature alone cannot establish the codec chosen by a native default.
      if (process.platform === 'darwin') {
        const info = spawnSync('/usr/bin/afinfo', [file], { encoding: 'utf8', timeout: 5000 });
        recording.afinfo = { status: info.status, stdout: info.stdout, stderr: info.stderr, error: info.error?.message };
      }
    }
    report.status = status;
    if (status !== 'decoded') process.exitCode = 1;
  } else {
    report.status = 'unsupported';
  }
} catch (error) {
  report.error = String(error);
  process.exitCode = 1;
} finally {
  clearTimeout(timer);
  await writeFile(path.join(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
  await browser?.close();
}
