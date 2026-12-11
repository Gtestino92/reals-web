// Manual Windows Chrome check. Run after probe:audio:build.
import assert from 'node:assert/strict';
import { preview } from 'vite';
import { withIdentityChrome } from '../identity-chrome.mjs';

const server = await preview({ configFile: 'tools/physical-audio/vite.config.mjs' });
try {
  await withIdentityChrome(async ({ call, evaluate }) => {
    await call('Page.navigate', { url: 'http://127.0.0.1:4186' });
    for (const [width, source, mode] of [[375, 'microphone', 'production'], [390, 'synthetic', 'default']]) {
      await call('Emulation.setDeviceMetricsOverride', { width, height: 844, mobile: true, deviceScaleFactor: 2 });
      for (let i = 0; i < 50; i++) {
        if (await evaluate("Boolean(document.querySelector('#reset')?.onclick)")) break;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      await evaluate(`document.querySelector('#reset').click();
        document.querySelector('#source').value = '${source}';
        document.querySelector('#mode').value = '${mode}'`);
      await call('Runtime.evaluate', { expression: "document.querySelector('#start').click()", userGesture: true });
      assert.ok(await evaluate("document.querySelector('#report').disabled && document.querySelector('#original').disabled"));
      let result;
      for (let i = 0; i < 50; i++) {
        await new Promise(resolve => setTimeout(resolve, 500));
        result = await evaluate("JSON.parse(document.querySelector('#output').textContent)");
        if (result.status) break;
      }
      assert.equal(result.status, 'Inspection complete');
      assert.equal(result.phase, 'complete');
      assert.ok(await evaluate("!document.querySelector('#report').disabled"));
      assert.ok(result.bytes > 0);
      assert.ok(result.nativeDecode.seconds > 0);
      assert.ok(await evaluate("!document.querySelector('#original').disabled"));
      assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'));
      if (result.admission.accepted) assert.equal(result.playback, 'played');
      console.log({ width, source, mode, bytes: result.bytes, container: result.container,
        admission: result.admission, playback: result.playback, layout:result.layout });
    }
  }, { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
} finally { await server.close(); }
