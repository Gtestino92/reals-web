import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createServer as createVite } from 'vite';
import { withIdentityChrome } from './identity-chrome.mjs';

const frontend = await createVite({
  configFile: false, envDir: false, server: { host: '127.0.0.1', port: 0, hmr: false },
});
const counts = { OPTIONS: 0, GET: 0 };
let frontendOrigin;
let revoked = false;
const api = createServer((req, res) => {
  if (req.url !== '/api/me' || req.headers.origin !== frontendOrigin) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader('Access-Control-Allow-Origin', frontendOrigin);
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') {
    counts.OPTIONS++;
    res.writeHead(204, {
      'Access-Control-Allow-Methods': 'GET',
      'Access-Control-Allow-Headers': 'Authorization, X-Firebase-AppCheck',
      'Access-Control-Max-Age': '600',
    }).end();
    return;
  }
  assert.equal(req.method, 'GET');
  counts.GET++;
  const owner = ['alpha', 'beta'].find(id => req.headers.authorization === 'Bearer ' + id);
  const allowed = owner && !revoked && req.headers['x-firebase-appcheck'] === 'fixture';
  res.writeHead(allowed ? 200 : 403, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(allowed ? { owner, sequence: counts.GET } : { code: 'ACCESS_DENIED' }));
});

try {
  await frontend.listen();
  frontendOrigin = frontend.resolvedUrls.local[0].replace(/\/$/, '');
  await new Promise(resolve => api.listen(0, '127.0.0.1', resolve));
  const apiOrigin = 'http://127.0.0.1:' + api.address().port;
  await withIdentityChrome(async ({ call, evaluate }) => {
    await call('Page.navigate', { url: frontendOrigin });
    await evaluate(`(async () => {
      const { ApiClient } = await import('/src/auth/api.ts');
      const client = new ApiClient(undefined, undefined, async () => 'fixture', { name: 'dev', apiOrigin: ${JSON.stringify(apiOrigin)} });
      window.readOwner = id => client.request('/me', new AbortController().signal, { getIdToken: async () => id });
    })()`);
    const start = performance.now();
    for (const [index, id] of ['alpha', 'alpha', 'beta'].entries()) {
      assert.ok(await evaluate(`readOwner('${id}').then(r => r.owner === '${id}' && r.sequence === ${index + 1})`));
    }
    revoked = true;
    assert.ok(await evaluate("readOwner('beta').then(() => false, e => e.status === 403 && e.code === 'ACCESS_DENIED')"));
    assert.deepEqual(counts, { OPTIONS: 1, GET: 4 });
    assert.equal(await evaluate('caches.keys().then(keys => keys.length)'), 0);
    assert.equal(await evaluate('navigator.serviceWorker.getRegistrations().then(items => items.length)'), 0);
    console.log({ ...counts, elapsedMs: Math.round(performance.now() - start) });
  });
} finally {
  await frontend.close();
  if (api.listening) await new Promise(resolve => api.close(resolve));
}
