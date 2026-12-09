// WEB-AUDIO-01 hold-and-release recording with real Chromium input (emulated touch at 390 px, desktop
// mouse at 1440 px) against the real AudioComposer, Chrome's MediaRecorder on a synthetic oscillator
// stream (no microphone) and the production byte preparation. The reservation is a recorder: nothing is
// uploaded. The microphone permission is granted through CDP (holds record only once access is known; the
// undecided and blocked states are covered by audio-native-browser.mjs). Real browser events only; not
// evidence for Safari, iOS or physical devices. WEB-AUDIO-02: upward lock, release keeps recording, explicit send.
// Usage: node tools/audio-hold-browser.mjs [--url=http://127.0.0.1:5174]
import assert from 'node:assert/strict';
import { withIdentityChrome } from './identity-chrome.mjs';

const base = process.argv.find(arg => arg.startsWith('--url='))?.slice(6) ?? 'http://127.0.0.1:5174';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

await withIdentityChrome(async ({ call, evaluate }) => {
  for (const [width, height, input] of [[390, 844, 'touch'], [1440, 900, 'mouse']]) {
    const touch = input === 'touch';
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: touch });
    await call('Emulation.setTouchEmulationEnabled', touch ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
    const center = () => evaluate(`(()=>{const r=document.querySelector('[aria-label="Grabar audio"]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
    const pointer = async (type, x, y) => {
      if (touch) {
        const event = { pressed: 'touchStart', moved: 'touchMove', released: 'touchEnd', cancelled: 'touchCancel' }[type];
        await call('Input.dispatchTouchEvent', { type: event, touchPoints: type === 'released' || type === 'cancelled' ? [] : [{ x, y }] });
      } else {
        const event = { pressed: 'mousePressed', moved: 'mouseMoved', released: 'mouseReleased' }[type];
        await call('Input.dispatchMouseEvent', { type: event, x, y, button: 'left', buttons: type === 'released' ? 0 : 1, clickCount: type === 'moved' ? 0 : 1 });
      }
    };
    const mount = async () => {
      await call('Browser.setPermission', { permission: { name: 'microphone' }, setting: 'granted', origin: new URL(base).origin });
      await call('Page.navigate', { url: `${base}/` }); await sleep(1500);
      await evaluate(`(async()=>{
        const {default:React}=await import('/node_modules/.vite/deps/react.js'),{createRoot}=(await import('/node_modules/.vite/deps/react-dom_client.js')).default,{AudioComposer}=await import('/src/chat/AudioComposer.tsx');
        document.getElementById('root').style.display='none';const el=document.createElement('div');el.style.padding='200px 24px';document.body.append(el);
        window.log={permission:0,reserved:0,fulfilled:[],abandoned:0,clicks:0};
        // A touch pointerdown grants no user activation, so the synthetic source is started by an earlier real tap.
        document.addEventListener('click',()=>{window.ctx??=new AudioContext();void window.ctx.resume();},{capture:true,once:true});
        navigator.mediaDevices.getUserMedia=async()=>{log.permission++;const ctx=window.ctx,osc=ctx.createOscillator(),dest=ctx.createMediaStreamDestination();osc.connect(dest);osc.start();return dest.stream;};
        const policy={enabled:true,unavailableReason:null,maxDurationMillis:60000,maxFileSizeBytes:2097152,remainingMessages:5};
        createRoot(el).render(React.createElement(AudioComposer,{policy,disabled:false,onSend:()=>true,
          reserve:()=>{log.reserved++;return {fulfil:(file,duration)=>{log.fulfilled.push(duration);return 'queued';},abandon(){log.abandoned++;}};},onDirtyChange:()=>{},
          children:mic=>React.createElement('div',{className:'chat-composer-row'},React.createElement('textarea',{'aria-label':'Mensaje'}),mic)}));
        document.addEventListener('click',()=>log.clicks++,true);
        await new Promise(r=>setTimeout(r,300));
      })()`);
      await pointer('pressed', 5, 5); await pointer('released', 5, 5); await sleep(200);
      await evaluate(`window.ctx?.state==='running'?(log.clicks=0,true):Promise.reject(new Error('synthetic audio source not started'))`);
    };
    const state = () => evaluate(`({...log,timer:!!document.querySelector('[role=timer]'),release:document.body.innerText.includes('Soltá para enviar'),stop:!!document.querySelector('[aria-label="Detener"]'),
      status:document.querySelector('.chat-audio-composer > .chat-visually-hidden[role=status]')?.textContent??'',notice:!!document.querySelector('.chat-hold-notice'),alert:document.querySelector('[role=alert]')?.textContent??'',mic:!!document.querySelector('[aria-label="Grabar audio"]')})`);
    const until = async (predicate, ms = 4000) => { for (let waited = 0; waited < ms; waited += 100) { if (predicate(await state())) return; await sleep(100); } };
    const label = `${width}px ${input}`;

    await mount(); let { x, y } = await center();
    await pointer('pressed', x, y); await sleep(60); await pointer('released', x, y); await until(s => s.timer);
    let s = await state();
    assert(s.timer && s.stop && !s.release && s.permission === 1, `${label}: a tap starts one ordinary recording with explicit controls`);
    console.log(`PASS ${label}: tap → ordinary recording`);

    await mount(); ({ x, y } = await center());
    await pointer('pressed', x, y); await until(s => s.timer);
    s = await state(); assert(s.timer && s.release && !s.stop, `${label}: hold shows release guidance without explicit controls`);
    await sleep(1800); await pointer('released', x, y); await until(s => s.fulfilled.length || s.abandoned); await sleep(400);
    s = await state();
    assert.equal(s.reserved, 1, `${label}: one reservation`); assert.equal(s.fulfilled.length, 1, `${label}: one send`);
    assert(s.fulfilled[0] >= 1000, `${label}: admitted duration ${s.fulfilled[0]} ms meets the minimum`);
    assert(s.permission === 1 && !s.timer && s.mic, `${label}: no second recording from the compatibility click`);
    console.log(`PASS ${label}: hold ${s.fulfilled[0]} ms → one send (clicks observed: ${s.clicks})`);

    await mount(); ({ x, y } = await center());
    await pointer('pressed', x, y); await until(s => s.timer); await sleep(400); await pointer('released', x, y); await sleep(600);
    s = await state();
    assert(s.reserved === 0 && s.fulfilled.length === 0 && s.alert.includes('demasiado corto'), `${label}: a short hold is rejected without a reservation`);
    console.log(`PASS ${label}: short hold → rejected, nothing reserved`);

    await mount(); ({ x, y } = await center());
    await pointer('pressed', x, y); await until(s => s.timer); await sleep(1200);
    for (const dx of [-20, -50, -100]) { await pointer('moved', x + dx, y); await sleep(80); }
    s = await state(); assert(!s.timer && s.status.includes('descartada') && !s.notice, `${label}: slide commits cancellation (announced, no visible notice)`);
    await pointer('moved', x, y); await pointer('released', x, y); await sleep(600);
    s = await state(); assert(s.reserved === 0 && s.fulfilled.length === 0 && s.permission === 1, `${label}: release after cancellation never sends`);
    console.log(`PASS ${label}: slide to cancel → nothing sent`);

    await mount(); ({ x, y } = await center());
    await pointer('pressed', x, y); await until(s => s.timer); await sleep(1500);
    // Down and to the left, outside the control: no direction is chosen (an upward move past 80 px would lock).
    await pointer('moved', x - 30, y + 60); await pointer('released', x - 30, y + 60); await until(s => s.fulfilled.length || s.abandoned);
    s = await state(); assert(s.reserved === 1 && s.fulfilled.length === 1, `${label}: release outside the control is still the hold's release`);
    console.log(`PASS ${label}: release outside the control → one send`);

    // WEB-AUDIO-02: an upward drag past 80 px locks; the release keeps recording; an explicit send sends once.
    await mount(); ({ x, y } = await center());
    await pointer('pressed', x, y); await until(s => s.timer); await sleep(1300);
    for (const dy of [-30, -60, -90]) { await pointer('moved', x, y + dy); await sleep(60); }
    await pointer('released', x, y - 90); await sleep(1000);
    s = await state(); assert(s.timer && s.stop && s.reserved === 0 && s.permission === 1, `${label}: locked recording continues after the release`);
    const send = await evaluate(`(()=>{const r=document.querySelector('[aria-label="Enviar audio"]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
    await pointer('pressed', send.x, send.y); await sleep(50); await pointer('released', send.x, send.y); await until(s => s.fulfilled.length || s.abandoned);
    s = await state(); assert(s.reserved === 1 && s.fulfilled.length === 1 && s.fulfilled[0] >= 1000, `${label}: locked explicit send → one send`);
    console.log(`PASS ${label}: upward lock → release keeps recording → explicit send once (${s.fulfilled[0]} ms)`);

    if (touch) {
      await mount(); ({ x, y } = await center());
      await pointer('pressed', x, y); await until(s => s.timer); await sleep(1300); await pointer('cancelled', x, y); await sleep(600);
      s = await state(); assert(!s.timer && s.reserved === 0 && s.fulfilled.length === 0, `${label}: touchcancel interrupts without sending`);
      console.log(`PASS ${label}: touch cancel → nothing sent`);
    }
  }
});
