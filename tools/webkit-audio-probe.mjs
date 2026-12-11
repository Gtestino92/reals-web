import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { finalLayout, nativeLayout } from './audio-layout.mjs';

const runtime = createRequire(path.resolve(process.env.PROBE_PREFIX || '.', 'package.json'));
const directory = path.resolve(process.env.PROBE_OUTPUT || 'artifacts/webkit-audio-probe');
const report = { platform: os.platform(), release: os.release(), arch: os.arch(), scenarios: [], status: 'harness-error' };
const scenarios = [5000, 15000, 25000, 29500, 59500, 5000].map((targetMs, index) => ({
  name: index === 5 ? 'native-default' : 'production-' + targetMs, nativeDefault: index === 5,
  targetMs, policyMs: targetMs > 30000 ? 60000 : 30000, maxBytes: 2 * 1024 * 1024,
}));

async function saveFile(row, kind, encoded) {
  if (!['native', 'normalized'].includes(kind)) throw Error('Unknown recording artifact');
  const data = Buffer.from(encoded, 'base64');
  const file = row.name + '/' + (kind === 'native' ? 'native.bin' : 'normalized.mp4');
  await writeFile(path.join(directory, file), data);
  row[kind] = { file, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') };
  if (process.platform === 'darwin') {
    const info = spawnSync('/usr/bin/afinfo', [path.join(directory, file)], { timeout: 5000, encoding: 'utf8' });
    row[kind].afinfo = { status: info.status, stdout: info.stdout, stderr: info.stderr, error: info.error?.message };
  }
}

async function inspect(row) {
  if (!row.native || row.container !== 'mp4') return;
  try {
    const { samples, ...source } = nativeLayout(await readFile(path.join(directory, row.native.file)));
    row.inspection = source;
    if (!row.normalized) return;
    const out = finalLayout(await readFile(path.join(directory, row.normalized.file)));
    row.inspection.normalizedEditList = out.edits;
    row.inspection.payloadsPreserved = samples.length === out.samples.length &&
      samples.every((s, i) => s.payload.equals(out.samples[i].payload));
    row.inspection.timingPreserved = samples.length === out.samples.length &&
      samples.every((s, i) => out.samples[i].time === s.time - source.first) &&
      out.duration === samples.at(-1).time + samples.at(-1).duration - source.first;
  } catch (error) { row.inspectionLimitation = String(error); }
}

function outcome(row) {
  if (row.failure) return row.failure.stage + '-error';
  if (!row.admission.accepted) return 'admission-rejected';
  if (row.nativeDecode.error || row.normalizedDecode.error) return 'decoder-error';
  if (row.playback.error) return 'playback-error';
  if (row.inspection?.payloadsPreserved === false || row.inspection?.timingPreserved === false) return 'sample-mismatch';
  return 'accepted';
}

let browser;
await mkdir(directory, { recursive: true });
try {
  report.playwright = runtime('playwright-core/package.json').version;
  if (report.playwright !== '1.66.0') throw Error('Expected playwright-core 1.66.0');
  const vitePaths = [path.dirname(runtime.resolve('playwright-core/package.json')), process.cwd()];
  const { build } = await import(pathToFileURL(runtime.resolve('vite', { paths: vitePaths })).href);
  const [bundle] = await build({ configFile: false, publicDir: false, build: { write: false,
    lib: { entry: 'tools/webkit-audio-entry.mjs', name: 'AudioProbe', formats: ['iife'] } } });
  browser = await runtime('playwright-core').webkit.launch({ timeout: 20000 });
  report.webkit = browser.version();
  for (const scenario of scenarios) {
    const row = { ...scenario };
    const page = await browser.newPage();
    let timeout;
    try {
      page.setDefaultTimeout(8000);
      const url = 'http://127.0.0.1/';
      await page.route(url, route => route.fulfill({ contentType: 'text/html', body: '<button>Record tone</button>' }));
      await page.goto(url);
      await page.addScriptTag({ content: bundle.output[0].code });
      report.capabilities = await page.evaluate(() => window.capabilities);
      if (!report.capabilities.secureContext) throw Error('Insecure loopback document');
      if (!report.capabilities.mediaRecorder || !report.capabilities.syntheticAudio) {
        report.status = 'unsupported';
        break;
      }
      await mkdir(path.join(directory, row.name), { recursive: true });
      await page.exposeFunction('saveAudio', (kind, encoded) => saveFile(row, kind, encoded));
      await page.evaluate(value => { window.scenario = value; }, scenario);
      await page.getByRole('button').click();
      Object.assign(row, await Promise.race([page.evaluate(() => window.finished),
        new Promise((_, reject) => { timeout = setTimeout(() => reject(Error('Browser scenario timed out')), scenario.targetMs + 45000); })]));
      await inspect(row);
      row.status = outcome(row);
    } catch (error) {
      row.status = 'harness-error';
      row.error = String(error);
    } finally {
      clearTimeout(timeout);
      await page.close();
    }
    report.scenarios.push(row);
    await writeFile(path.join(directory, 'report.json'), JSON.stringify(report, null, 2));
  }
  if (report.status !== 'unsupported') {
    report.status = report.scenarios.every(row => row.status === 'accepted') ? 'passed' : 'failed';
  }
  if (report.status === 'failed') process.exitCode = 1;
} catch (error) {
  report.error = String(error);
  process.exitCode = 1;
} finally {
  const summary = [report.status, ...report.scenarios.map(row => [row.name, row.status, row.admission?.detail,
    row.inspectionLimitation, row.failure?.error, row.error].filter(Boolean).join(' | ')), report.error].filter(Boolean).join('\n');
  console.log(summary);
  await writeFile(path.join(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  await writeFile(path.join(directory, 'summary.txt'), summary + '\n');
  await browser?.close();
}
