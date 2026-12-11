// WEB-UPDATE-01 safe automatic updates in real Chromium against two real production builds of this
// working tree. Each build carries its own deployed identity (synthetic Pages metadata, synthetic
// Firebase config) and its own /version.json. A local static server plays the host: it can "deploy"
// build B while a tab still runs build A, or keep serving A's entry document (a stale edge) while the
// marker already says B. A restrictive CSP on the served page keeps the browser from contacting
// Firebase, reCAPTCHA or any backend. Real reloads; not evidence for Safari, iOS or installed PWAs.
// Usage (Windows Node, Chrome installed): node tools/update-browser.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withIdentityChrome } from './identity-chrome.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const temp = mkdtempSync(join(tmpdir(), 'reals-update-browser-'));
const SHA = { A: 'a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1', B: 'b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2' };

function build(name) {
  const dist = join(temp, name);
  execFileSync(process.execPath, [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--outDir', dist, '--logLevel', 'error'], {
    cwd: root, windowsHide: true, timeout: 120_000,
    env: {
      ...process.env, NODE_ENV: 'production', CF_PAGES: '1', CF_PAGES_BRANCH: 'development', CF_PAGES_COMMIT_SHA: SHA[name],
      VITE_REALS_ENVIRONMENT: 'dev', VITE_API_BASE_URL: 'https://reals-backend-dev.up.railway.app',
      VITE_FIREBASE_API_KEY: 'synthetic-key', VITE_FIREBASE_AUTH_DOMAIN: 'synthetic.firebaseapp.com', VITE_FIREBASE_PROJECT_ID: 'synthetic',
      VITE_FIREBASE_APP_ID: 'synthetic-app-id', VITE_FIREBASE_APP_CHECK_PROVIDER: 'enterprise', VITE_FIREBASE_APP_CHECK_SITE_KEY: 'synthetic-site-key',
      VITE_FIREBASE_APP_CHECK_DEBUG: 'false', VITE_LOCAL_FIREBASE_EMAIL_AUTO_VERIFICATION: 'false', VITE_ENFORCE_TAB_OWNERSHIP: 'false',
    },
  });
  const marker = JSON.parse(readFileSync(join(dist, 'version.json'), 'utf8'));
  assert.equal(marker.environment, 'dev'); assert.ok(marker.build.startsWith(`${SHA[name]}-`));
  return { dist, build: marker.build };
}

const builds = { A: build('A'), B: build('B') };
assert.notEqual(builds.A.build, builds.B.build);
// What the host serves: the entry document and the marker can diverge to model a stale edge.
const host = { entry: 'A', marker: 'A', markerRequests: 0 };
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };
const csp = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'";
const server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://local').pathname);
  if (path === '/version.json') {
    host.markerRequests++;
    response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(readFileSync(join(builds[host.marker].dist, 'version.json'))); return;
  }
  // Hashed assets of both builds stay available, as on Pages; everything else falls back to the SPA entry.
  for (const name of path === '/' ? [] : [host.entry, host.entry === 'A' ? 'B' : 'A']) {
    const file = normalize(join(builds[name].dist, path));
    if (file.startsWith(builds[name].dist) && existsSync(file) && !file.endsWith('index.html')) {
      response.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' });
      response.end(readFileSync(file)); return;
    }
  }
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': csp });
  response.end(readFileSync(join(builds[host.entry].dist, 'index.html')));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const results = [];
const pass = (name, detail = '') => { results.push(name); console.log(`PASS ${name}${detail ? ` (${detail})` : ''}`); };

try {
  await withIdentityChrome(async ({ call, evaluate }) => {
    await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await call('Emulation.setFocusEmulationEnabled', { enabled: true });
    // Which build the document runs: its entry script is unique per build.
    const entryScript = name => readFileSync(join(builds[name].dist, 'index.html'), 'utf8').match(/<script type="module" crossorigin src="([^"]+)"/)[1];
    const running = () => evaluate(`document.querySelector('script[type=module]').getAttribute('src')`);
    const mark = () => evaluate(`(window.__sameDocument = true)`);
    const sameDocument = () => evaluate(`window.__sameDocument === true`);
    const text = () => evaluate('document.body.innerText');
    const attempt = () => evaluate(`sessionStorage.getItem('reals:update-attempt:v1')`);
    const open = async () => {
      await call('Page.navigate', { url: `${origin}/` });
      for (let i = 0; i < 100 && !(await evaluate(`!!document.querySelector('input[type=email], input[autocomplete=email], input[name=email]') || /Email/.test(document.body.innerText)`)); i++) await sleep(100);
      assert.match(await text(), /Ingresar/, 'the synthetic build reaches the login screen');
      await mark();
    };
    const setEmail = value => evaluate(`(()=>{const input=[...document.querySelectorAll('input')].find(i=>i.type==='email'||i.autocomplete==='email');
      input.focus();const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(input,${JSON.stringify(value)});
      input.dispatchEvent(new Event('input',{bubbles:true}));return input.value;})()`);
    const until = async (condition, ms, message) => {
      const end = Date.now() + ms;
      while (Date.now() < end) { try { if (await condition()) return; } catch { /* navigating */ } await sleep(250); }
      assert.fail(message);
    };

    // 1. Same identity: checks run, nothing reloads.
    Object.assign(host, { entry: 'A', marker: 'A', markerRequests: 0 });
    await open(); assert.equal(await running(), entryScript('A'));
    await until(async () => host.markerRequests > 0, 25_000, 'the initial version check runs after stabilisation');
    await sleep(5_000);
    assert.equal(await sameDocument(), true); assert.doesNotMatch(await text(), /nueva versión/);
    pass('same build: checked, no notice, no reload', `${host.markerRequests} marker read(s)`);

    // 2. Blocked, then safe: a deploy lands while the login holds typed input.
    Object.assign(host, { entry: 'A', marker: 'A', markerRequests: 0 });
    await open(); await setEmail('fixture@example.test');
    assert.equal(await evaluate(`(() => {
      const field = document.createElement('textarea');
      field.id = field.name = 'g-recaptcha-response';
      field.style.display = 'none';
      field.defaultValue = 'fixture';
      document.body.append(field);
      return !document.getElementById('root').contains(field) && !field.getClientRects().length &&
        getComputedStyle(field).display === 'none';
    })()`), true, 'the external App Check fixture reproduces the hosted DOM');
    Object.assign(host, { entry: 'B', marker: 'B' });
    await until(async () => /Hay una nueva versión de Reals\. Se actualizará cuando termines lo que estás haciendo\./.test(await text()), 25_000, 'the pending notice appears');
    await sleep(7_000);
    assert.equal(await sameDocument(), true, 'typed login input blocks the reload');
    assert.equal(await setEmail('fixture@example.test'), 'fixture@example.test');
    pass('blocked: pending notice shown, typed input kept, no reload for 7 s');
    await setEmail('');
    await until(async () => !(await sameDocument()), 10_000, 'the cleared, untouched login reloads');
    await until(async () => (await running()) === entryScript('B'), 10_000, 'the reloaded document runs build B');
    await sleep(500);
    assert.equal(await attempt(), null, 'the installed update clears its attempt record');
    assert.doesNotMatch(await text(), /nueva versión/);
    pass('safe: reloaded once into build B; attempt record cleared');
    await mark(); await sleep(5_000); assert.equal(await sameDocument(), true);
    pass('after the update: no further reload');

    // 3. Stale edge: the marker says B but the entry document is still A. One reload, never a loop.
    Object.assign(host, { entry: 'A', marker: 'A', markerRequests: 0 });
    await evaluate(`sessionStorage.clear()`); await open();
    host.marker = 'B';
    await until(async () => !(await sameDocument()), 30_000, 'the first attempt reloads');
    await until(async () => (await running()) === entryScript('A'), 10_000, 'the stale entry still runs build A');
    await mark();
    await until(async () => /no pudimos cargarla automáticamente/.test(await text()), 25_000, 'the failed attempt is reported');
    await sleep(7_000);
    assert.equal(await sameDocument(), true, 'no automatic retry for the same target');
    assert.deepEqual(JSON.parse(await attempt()), { target: builds.B.build, from: builds.A.build });
    pass('stale entry: one reload, then a manual notice and no loop');
  });
} finally {
  server.close(); rmSync(temp, { recursive: true, force: true });
}
console.log(`${results.length} PASS`);
