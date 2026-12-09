// Audio composer mode-switch focus (M9-R) with real Chromium input and MediaRecorder on a synthetic
// oscillator stream (no microphone). Renders the real AudioComposer from the running Vite server (5174).
// Usage: node tools/audio-composer-focus-browser.mjs [--url=http://127.0.0.1:5174] [--before]
// --before records the observed focus without asserting (for a baseline checkout).
import assert from 'node:assert/strict';
import { withIdentityChrome } from './identity-chrome.mjs';

const base = process.argv.find(arg => arg.startsWith('--url='))?.slice(6) ?? 'http://127.0.0.1:5174';
const before = process.argv.includes('--before');
const results = [];
await withIdentityChrome(async ({ call, evaluate }) => {
  for (const [width, height, mobile] of [[390, 844, true], [1440, 900, false]]) {
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    await call('Emulation.setTouchEmulationEnabled', mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
    for (const input of mobile ? ['keyboard', 'mouse', 'touch'] : ['keyboard', 'mouse']) {
      await call('Page.navigate', { url: `${base}/` }); await new Promise(r => setTimeout(r, 1500));
      await evaluate(`(async()=>{
        const {default:React}=await import('/node_modules/.vite/deps/react.js'),{createRoot}=(await import('/node_modules/.vite/deps/react-dom_client.js')).default,{AudioComposer}=await import('/src/chat/AudioComposer.tsx');
        document.getElementById('root').style.display='none';const el=document.createElement('div');document.body.append(el);
        navigator.mediaDevices.getUserMedia=async()=>{const ctx=new AudioContext();await ctx.resume();const osc=ctx.createOscillator(),dest=ctx.createMediaStreamDestination();osc.connect(dest);osc.start();return dest.stream;};
        window.sent=0;const policy={enabled:true,unavailableReason:null,maxDurationMillis:60000,maxFileSizeBytes:2097152,remainingMessages:2};
        createRoot(el).render(React.createElement(AudioComposer,{policy,disabled:false,onSend:()=>{window.sent++;return true;},reserve:()=>({fulfil:()=>'queued',abandon(){}}),onDirtyChange:()=>{},
          children:mic=>React.createElement('div',null,React.createElement('textarea',{'aria-label':'Mensaje'}),mic)}));
        await new Promise(r=>setTimeout(r,300));
      })()`);
      const active = () => evaluate(`document.activeElement===document.body?'<body>':(document.activeElement.getAttribute('aria-label')??document.activeElement.tagName)`);
      const center = name => evaluate(`(()=>{const r=document.querySelector('[aria-label="${name}"]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
      const press = async name => {
        if (input === 'keyboard') {
          await evaluate(`document.querySelector('[aria-label="${name}"]').focus()`);
          for (const type of ['keyDown', 'keyUp']) await call('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : undefined });
        } else if (input === 'mouse') {
          const { x, y } = await center(name);
          for (const type of ['mousePressed', 'mouseReleased']) await call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
        } else {
          const { x, y } = await center(name);
          await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
          await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        }
      };
      const wait = async selector => { for (let i = 0; i < 60; i++) { if (await evaluate(`!!document.querySelector('${selector}')`)) return true; await new Promise(r => setTimeout(r, 100)); } return false; };
      const row = { width, input };
      await press('Grabar audio'); row.recording = await wait('[role=timer]'); await new Promise(r => setTimeout(r, 1300)); row.afterRecord = await active();
      await press('Detener'); row.preview = await wait('[aria-label="Vista previa del audio"]'); await new Promise(r => setTimeout(r, 200)); row.afterStop = await active();
      if (row.preview) { await press('Enviar audio'); await new Promise(r => setTimeout(r, 300)); row.afterSend = await active(); row.sent = await evaluate('window.sent'); }
      results.push(row);
      if (!before) {
        const label = `${width}px ${input}`;
        assert(row.recording && row.preview, `${label}: recording and preview`);
        assert.equal(row.afterRecord, 'Detener', `${label}: focus after starting`);
        assert.equal(row.afterStop, 'Enviar audio', `${label}: focus after stopping`);
        assert.equal(row.afterSend, 'Grabar audio', `${label}: focus after sending`);
        assert.equal(row.sent, 1, `${label}: one send`);
        console.log(`PASS ${label}`);
      }
    }
  }
});
if (before) console.log(JSON.stringify(results));
