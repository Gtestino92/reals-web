// WEB-AUDIO-01-R / WEB-AUDIO-02: hold recording with Chromium's NATIVE getUserMedia on its fake audio device
// (--use-fake-device-for-media-stream), the real AudioComposer and chat CSS, real MediaRecorder bytes and the
// production byte preparation; the reservation is a recorder, nothing is uploaded. Permission states are set with
// CDP Browser.setPermission; `accept` runs Chromium's fake permission UI (prompts are accepted), `headless-prompt`
// leaves prompts to headless Chromium. Neither is Android's permission UI, a real microphone or a device.
// WEB-AUDIO-02 adds the upward lock (follow, commit, release without ending, explicit send/discard/review), the
// control's measured alignment with the resting microphone after a cancellation and after an error, and reduced
// motion. Screenshots (idle, recording with the lock affordance, left drag, upward drag, locked, discard; narrow,
// mobile, landscape, dark, desktop) go to artifacts/audio-gesture/.
// Usage: node tools/audio-native-browser.mjs [--url=http://127.0.0.1:5174] [--no-screenshots]
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { withIdentityChrome } from './identity-chrome.mjs';

const base = process.argv.find(arg => arg.startsWith('--url='))?.slice(6) ?? 'http://127.0.0.1:5174';
const screenshots = !process.argv.includes('--no-screenshots');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const out = 'artifacts/audio-gesture';
if (screenshots) mkdirSync(out, { recursive: true });
const FAKE_DEVICE = '--use-fake-device-for-media-stream';

/** One Chromium session: helpers bound to its CDP connection. */
function session({ call, evaluate }) {
  let input = 'touch';
  const viewport = async (width, height, kind, dark = false, reduced = false) => {
    input = kind;
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: kind === 'touch' });
    await call('Emulation.setTouchEmulationEnabled', kind === 'touch' ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }, { name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }] });
  };
  const pointer = async (type, x, y) => {
    if (input === 'touch') {
      const event = { pressed: 'touchStart', moved: 'touchMove', released: 'touchEnd', cancelled: 'touchCancel' }[type];
      await call('Input.dispatchTouchEvent', { type: event, touchPoints: type === 'released' || type === 'cancelled' ? [] : [{ x, y }] });
    } else {
      const event = { pressed: 'mousePressed', moved: 'mouseMoved', released: 'mouseReleased' }[type];
      await call('Input.dispatchMouseEvent', { type: event, x, y, button: 'left', buttons: type === 'released' ? 0 : 1, clickCount: type === 'moved' ? 0 : 1 });
    }
  };
  const center = selector => evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  const tap = async selector => { const { x, y } = await center(selector); await pointer('pressed', x, y); await sleep(50); await pointer('released', x, y); };
  const permission = setting => call('Browser.setPermission', { permission: { name: 'microphone' }, setting, origin: new URL(base).origin });
  /** The real composer in a chat-like composer form, with the app's tokens and chat CSS. */
  const mount = async ({ maxDurationMillis = 60000 } = {}) => {
    await call('Page.navigate', { url: `${base}/` }); await sleep(1500);
    await evaluate(`(async()=>{
      await import('/src/styles/tokens.css'); await import('/src/styles/global.css'); await import('/src/chat/chat.css');
      const {default:React}=await import('/node_modules/.vite/deps/react.js'),{createRoot}=(await import('/node_modules/.vite/deps/react-dom_client.js')).default;
      const {AudioComposer}=await import('/src/chat/AudioComposer.tsx'),{ChatIcon}=await import('/src/chat/ChatIcon.tsx');
      document.getElementById('root').style.display='none';
      const host=document.createElement('div');host.className='first-chat';host.style.cssText='position:fixed;inset:0';document.body.append(host);
      const native=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      window.log={requests:0,granted:0,rejections:[],tracks:[],reserved:0,fulfilled:[],abandoned:0};
      navigator.mediaDevices.getUserMedia=constraints=>{log.requests++;return native(constraints).then(stream=>{log.granted++;log.tracks.push(...stream.getTracks());return stream;},error=>{log.rejections.push(error.name);throw error;});};
      const policy={enabled:true,unavailableReason:null,maxDurationMillis:${maxDurationMillis},maxFileSizeBytes:2097152,remainingMessages:5};
      const h=React.createElement;
      // Like the chat screen: a full-height .first-chat (its own scroll container) with the composer at the bottom
      // and the timeline's space above it, where the lock affordance rises.
      createRoot(host).render(h('form',{className:'chat-composer',style:{marginTop:'auto'},onSubmit:e=>e.preventDefault()},h(AudioComposer,{policy,disabled:false,onSend:()=>true,
        reserve:()=>{log.reserved++;return {fulfil:(file,duration)=>{log.fulfilled.push(duration);return 'queued';},abandon(){log.abandoned++;}};},onDirtyChange:()=>{},
        children:mic=>h('div',{className:'chat-composer-row'},h('textarea',{'aria-label':'Mensaje',placeholder:'Mensaje',rows:1,defaultValue:'Borrador sin enviar'}),mic,h('button',{type:'submit',className:'chat-icon-button chat-send','aria-label':'Enviar mensaje',disabled:true},h(ChatIcon,{name:'send'})))})));
      await new Promise(r=>setTimeout(r,400));
    })()`);
  };
  const state = () => evaluate(`(async()=>({requests:log.requests,granted:log.granted,rejections:log.rejections,reserved:log.reserved,fulfilled:log.fulfilled,abandoned:log.abandoned,
    live:log.tracks.filter(t=>t.readyState!=='ended').length,permission:(await navigator.permissions.query({name:'microphone'})).state,
    timer:document.querySelector('[role=timer]')?.textContent??null,stop:!!document.querySelector('[aria-label="Detener"]'),stage:document.querySelector('.chat-hold-strip')?.dataset.stage??null,
    dx:document.querySelector('.chat-hold-strip')?.style.getPropertyValue('--hold-dx')??null,status:[...document.querySelectorAll('[role=status]')].map(e=>e.textContent).join(' | '),
    alert:document.querySelector('.chat-audio-composer [role=alert]')?.textContent??'',draft:document.querySelector('textarea')?.value??null,pressed:document.querySelector('.chat-microphone')?.hasAttribute('data-pressed')??null,
    micCenter:(()=>{const r=document.querySelector('.chat-microphone')?.getBoundingClientRect();return r&&{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};})(),
    controlCenter:(()=>{const r=document.querySelector('.chat-hold-control')?.getBoundingClientRect();return r&&{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2),size:Math.round(r.width)};})(),
    hintRight:Math.round(document.querySelector('.chat-hold-slide')?.getBoundingClientRect().right??0),controlLeft:Math.round(document.querySelector('.chat-hold-control')?.getBoundingClientRect().left??0),
    dy:document.querySelector('.chat-hold-strip')?.style.getPropertyValue('--hold-dy')??null,locked:!!document.querySelector('.chat-recording-locked'),
    lockedAnimation:(()=>{const e=document.querySelector('.chat-recording-locked');return e?getComputedStyle(e).animationName:null;})(),
    lock:(()=>{const r=document.querySelector('.chat-hold-lock')?.getBoundingClientRect();return r&&{x:Math.round(r.x+r.width/2),bottom:Math.round(r.bottom),top:Math.round(r.top)};})(),
    announced:document.querySelector('.chat-audio-composer > .chat-visually-hidden[role=status]')?.textContent??'',
    visibleNotice:[...document.querySelectorAll('.chat-audio-composer p, .chat-audio-composer [role=status]')].filter(e=>!e.closest('.chat-visually-hidden')).map(e=>e.textContent).join(' | '),
    preview:document.body.innerText.includes('Audio listo para enviar'),scrolled:scrollY!==0||document.scrollingElement.scrollHeight>innerHeight}))()`);
  const until = async (predicate, ms = 5000) => { for (let waited = 0; waited < ms; waited += 50) { const s = await state(); if (predicate(s)) return s; await sleep(50); } return state(); };
  const shot = async name => {
    if (!screenshots) return;
    const { data } = await call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(`${out}/${name}.png`, Buffer.from(data, 'base64'));
  };
  /** Keep exit stages on screen for a capture: only the composer's 200/220 ms exit timers are lengthened. */
  const holdExitsForCapture = () => evaluate(`(()=>{const t=window.setTimeout;window.setTimeout=(f,ms,...a)=>t(f,ms===200||ms===220?4000:ms,...a);})()`);
  return { viewport, pointer, center, tap, permission, mount, state, until, shot, holdExitsForCapture };
}

// Run 1: fake permission UI (a prompt is accepted at once) on the fake device.
await withIdentityChrome(async cdp => {
  const s = session(cdp);
  for (const [width, height, kind] of [[390, 844, 'touch'], [1440, 900, 'mouse']]) {
    const label = `${width}px ${kind}`;
    await s.viewport(width, height, kind);

    // Undecided permission: a hold never prompts under the finger; explicit enabling does, and prepares one stream.
    await s.permission('prompt'); await s.mount();
    let { x, y } = await s.center('[aria-label="Grabar audio"]');
    await s.pointer('pressed', x, y); await sleep(500);
    let st = await s.state();
    assert(st.requests === 0 && st.timer === null && st.status.includes('primero abrí el micrófono por 10 segundos'), `${label}: undecided hold offers enabling without a request`);
    await s.pointer('released', x, y); await sleep(800);
    st = await s.state(); assert(st.requests === 0 && st.reserved === 0 && !st.stop, `${label}: releasing that press records nothing (no ordinary recording from its click)`);
    await s.tap('.chat-microphone-enable button');
    st = await s.until(v => v.status.includes('Micrófono abierto'));
    // The next gesture consumes the prepared stream even with a one-time grant.
    assert(st.requests === 1 && st.granted === 1 && st.live === 1 && st.timer === null, `${label}: enabling: one native request, granted, stream ready (${JSON.stringify({ r: st.requests, live: st.live, p: st.permission })})`);
    console.log(`PASS ${label}: undecided → hold offers enabling → native grant, one prepared track (reported state after: ${st.permission})`);

    // Granted: native hold, drag, release outside the control.
    ({ x, y } = await s.center('[aria-label="Grabar audio"]'));
    await s.pointer('pressed', x, y);
    st = await s.state(); assert(st.pressed, `${label}: pressed feedback at once`);
    await s.until(v => v.timer !== null); await sleep(250); st = await s.state(); // after the 160 ms grow
    assert(st.requests === 1 && st.stage === 'active' && st.draft === 'Borrador sin enviar', `${label}: native hold recording with the draft kept`);
    // Measured against the resting microphone as it is now: this press removed the «Micrófono abierto» notice
    // above the row, so the microphone moved after the press (WEB-AUDIO-02 geometry ownership).
    assert(Math.abs(st.controlCenter.x - st.micCenter.x) <= 1 && Math.abs(st.controlCenter.y - st.micCenter.y) <= 1 && st.controlCenter.size === 64, `${label}: enlarged control centered on the resting microphone (${JSON.stringify(st.controlCenter)} vs mic ${JSON.stringify(st.micCenter)}, pressed at ${x},${y})`);
    console.log(`  ${label}: first hold after enabling: microphone moved ${y - st.micCenter.y} px when the notice cleared; control on it`);
    // Movements stay relative to where the finger pressed.
    assert(st.hintRight <= st.controlLeft && st.controlLeft - st.hintRight <= 8, `${label}: cancel hint immediately left of the control`);
    await sleep(650);
    for (const dx of [-15, -35, -55]) { await s.pointer('moved', x + dx, y); await sleep(60); }
    st = await s.state();
    assert(st.dx === '-55px' && st.timer !== null, `${label}: control follows the finger (${st.dx})`);
    const dragged = st.controlCenter.x;
    assert(Math.abs(dragged - (x - 55)) <= 1, `${label}: the control itself moved with the finger (${dragged} vs ${x - 55})`);
    await s.pointer('moved', x - 20, y); await sleep(60); st = await s.state(); assert(st.dx === '-20px', `${label}: drag is reversible before the threshold (${st.dx}, timer ${st.timer})`);
    // Inside the 12 px dead zone nothing follows.
    await s.pointer('moved', x - 8, y); await sleep(60); st = await s.state(); assert(st.dx === '0px', `${label}: dead zone (${st.dx})`);
    // Outside the control, down and slightly left: no direction is chosen, so it stays release-to-send (an upward
    // movement past the lock threshold would lock instead, WEB-AUDIO-02).
    await sleep(700); await s.pointer('moved', x - 30, y + 60); await s.pointer('released', x - 30, y + 60);
    st = await s.state(); assert(st.reserved === 1 && (st.stage === 'release' || st.stage === null), `${label}: release outside the control reserves at once (stage ${st.stage})`);
    st = await s.until(v => v.fulfilled.length || v.abandoned);
    assert(st.fulfilled.length === 1 && st.fulfilled[0] >= 1000 && st.live === 0, `${label}: one native send of ${st.fulfilled[0]} ms, microphone released`);
    st = await s.until(v => v.stage === null); assert(st.stage === null && st.draft === 'Borrador sin enviar', `${label}: resting composer restored with its draft`);
    console.log(`PASS ${label}: native hold → drag follows finger → release outside → one send (${st.fulfilled[0]} ms)`);

    // The next hold reacquires from the recent capture with permission still undecided.
    // Slide cancellation: trash, nothing reserved, release afterwards inert.
    await sleep(800); ({ x, y } = await s.center('[aria-label="Grabar audio"]'));
    await s.pointer('pressed', x, y); await s.until(v => v.timer !== null); await sleep(1200);
    for (const dx of [-30, -60, -85]) { await s.pointer('moved', x + dx, y); await sleep(40); }
    st = await s.state(); assert(st.timer === null && (st.stage === 'discard' || st.stage === null) && st.live === 0, `${label}: slide commits the discard (stage ${st.stage})`);
    await s.pointer('moved', x, y); await s.pointer('released', x, y); await sleep(600);
    st = await s.state();
    assert(st.reserved === 1 && st.fulfilled.length === 1 && st.announced.includes('descartada') && !st.visibleNotice.includes('No se envió'), `${label}: cancelled hold reserves and sends nothing, with no visible notice (${st.visibleNotice})`);
    console.log(`PASS ${label}: slide → discard, nothing sent, no visible notice`);

    assert(st.requests === 2, `${label}: consecutive hold makes one new request without explicit preparation`);
    await s.permission('granted');
    // An immediate second hold after the cancellation: the control is centered on the actual resting microphone.
    ({ x, y } = await s.center('[aria-label="Grabar audio"]'));
    await s.pointer('pressed', x, y); await s.until(v => v.timer !== null); await sleep(250); st = await s.state();
    assert(Math.abs(st.controlCenter.x - st.micCenter.x) <= 1 && Math.abs(st.controlCenter.y - st.micCenter.y) <= 1, `${label}: second hold after cancel aligned (${JSON.stringify(st.controlCenter)} vs mic ${JSON.stringify(st.micCenter)})`);
    await sleep(900); await s.pointer('released', x, y); await s.until(v => v.fulfilled.length === 2); await s.until(v => v.stage === null);
    // After an error above the row (a hold released too early), the next hold is aligned with the row as it is
    // once that error is cleared, not as it was at the press.
    ({ x, y } = await s.center('[aria-label="Grabar audio"]'));
    await sleep(800); await s.pointer('pressed', x, y); await s.until(v => v.timer !== null); await sleep(150); await s.pointer('released', x, y);
    st = await s.until(v => v.alert.includes('demasiado corto')); const errored = st.micCenter;
    await sleep(800); await s.pointer('pressed', errored.x, errored.y); await s.until(v => v.timer !== null); await sleep(250); st = await s.state();
    assert(st.alert === '' && Math.abs(st.controlCenter.x - st.micCenter.x) <= 1 && Math.abs(st.controlCenter.y - st.micCenter.y) <= 1, `${label}: hold after an error aligned (control ${JSON.stringify(st.controlCenter)}, mic ${JSON.stringify(st.micCenter)}, at press ${JSON.stringify(errored)})`);
    await sleep(900); await s.pointer('released', errored.x, errored.y); await s.until(v => v.fulfilled.length === 3); await s.until(v => v.stage === null);
    console.log(`PASS ${label}: re-hold after cancel and after an error → control on the resting microphone (mic moved ${errored.y - st.micCenter.y} px)`);

    // Upward lock: the control and its lock affordance follow the finger; the lock keeps the same recording.
    await sleep(800); ({ x, y } = await s.center('[aria-label="Grabar audio"]'));
    const before = await s.state();
    await s.pointer('pressed', x, y); await s.until(v => v.timer !== null); await sleep(250); st = await s.state();
    assert(st.lock && Math.abs(st.lock.x - st.controlCenter.x) <= 1 && st.lock.bottom <= st.controlCenter.y - 32, `${label}: lock affordance immediately above the control (${JSON.stringify(st.lock)})`);
    for (const dy of [-15, -30]) { await s.pointer('moved', x, y + dy); await sleep(60); }
    st = await s.state();
    assert(st.dy === '-30px' && Math.abs(st.controlCenter.y - (y - 30)) <= 1 && Math.abs(st.controlCenter.x - x) <= 1 && !st.locked, `${label}: the control follows upward (${st.dy}, ${JSON.stringify(st.controlCenter)})`);
    await s.pointer('moved', x, y - 5); await sleep(60); st = await s.state(); assert(st.dy === '0px' && !st.locked, `${label}: upward drag reversible (${st.dy})`);
    for (const dy of [-30, -60, -85]) { await s.pointer('moved', x, y + dy); await sleep(60); }
    st = await s.state();
    assert(st.locked && st.stage === null && st.reserved === before.reserved && st.live === 1 && st.requests === before.requests + 1, `${label}: lock committed on the same recording (${JSON.stringify({ locked: st.locked, live: st.live, requests: st.requests })})`);
    await s.pointer('released', x, y - 85); const lockedTimer = (await s.state()).timer; await sleep(1300);
    st = await s.state();
    assert(st.locked && st.timer !== lockedTimer && st.live === 1 && st.reserved === before.reserved, `${label}: release keeps recording (${lockedTimer} → ${st.timer})`);
    await s.tap('[aria-label="Enviar audio"]'); st = await s.until(v => v.fulfilled.length === before.fulfilled.length + 1);
    assert(st.reserved === before.reserved + 1 && !st.locked && st.live === 0, `${label}: locked explicit send → one send of ${st.fulfilled.at(-1)} ms`);
    console.log(`PASS ${label}: lock affordance → upward follow → lock → release keeps recording → explicit send once`);
    for (const [control, check, what] of [
      ['Cancelar grabación', v => !v.locked && v.live === 0, 'discard'],
      ['Detener', v => v.preview && v.live === 0, 'review'],
    ]) {
      await sleep(800); ({ x, y } = await s.center('[aria-label="Grabar audio"]'));
      await s.pointer('pressed', x, y); await s.until(v => v.timer !== null); await sleep(1100);
      for (const dy of [-30, -60, -85]) { await s.pointer('moved', x, y + dy); await sleep(40); }
      await s.pointer('released', x, y - 85); await sleep(900);
      const reserved = (await s.state()).reserved;
      await s.tap(`[aria-label="${control}"]`); st = await s.until(check);
      assert(check(st) && st.reserved === reserved, `${label}: locked ${what} (${JSON.stringify({ locked: st.locked, live: st.live, preview: st.preview })})`);
      if (what === 'discard') assert(st.announced.includes('descartada'), `${label}: locked discard announced`);
      if (what === 'review') await s.tap('[aria-label="Eliminar grabación"]');
      console.log(`PASS ${label}: lock → explicit ${what}, nothing sent`);
    }

    // Tap keeps the ordinary flow with explicit controls.
    await sleep(800); await s.tap('[aria-label="Grabar audio"]'); st = await s.until(v => v.stop);
    assert(st.stop && st.stage === null, `${label}: a tap is an ordinary recording`);
    await s.tap('[aria-label="Cancelar grabación"]'); await sleep(300);
    console.log(`PASS ${label}: tap → ordinary recording`);

    // Duration limit: one automatic send with the return animation; the later release does nothing.
    // A new document: the earlier acquisition is not remembered, so the state itself must be granted.
    await s.permission('granted'); await s.mount({ maxDurationMillis: 3000 }); ({ x, y } = await s.center('[aria-label="Grabar audio"]'));
    await s.pointer('pressed', x, y); st = await s.until(v => v.reserved === 1, 6000);
    assert(st.reserved === 1 && (st.stage === 'release' || st.stage === null), `${label}: limit sends once (stage ${st.stage})`);
    await sleep(500); await s.pointer('released', x, y); await sleep(600);
    st = await s.until(v => v.fulfilled.length || v.abandoned); st = await s.state();
    assert(st.reserved === 1 && st.fulfilled.length === 1 && st.requests === 1 && st.live === 0, `${label}: the later release neither sends nor records again`);
    console.log(`PASS ${label}: duration limit → one send (${st.fulfilled[0]} ms), later release inert`);

    // Blocked: nothing is requested by a tap or a hold.
    await s.permission('denied'); await s.mount();
    await s.tap('[aria-label="Grabar audio"]'); await sleep(400);
    ({ x, y } = await s.center('[aria-label="Grabar audio"]')); await s.pointer('pressed', x, y); await sleep(500); await s.pointer('released', x, y); await sleep(300);
    st = await s.state();
    assert(st.requests === 0 && st.alert.includes('bloqueado para Reals') && st.alert.includes('no se solicitó'), `${label}: blocked permission is never requested (${st.alert})`);
    console.log(`PASS ${label}: blocked → no request, site-settings guidance`);
    await s.permission('granted');
  }

  // Reduced motion: exits are immediate and the locked row does not animate; the drag still follows the finger.
  for (const [width, height, kind] of [[390, 844, 'touch'], [1440, 900, 'mouse']]) {
    const label = `${width}px ${kind} reduced motion`;
    await s.viewport(width, height, kind, false, true); await s.permission('granted'); await s.mount();
    let { x, y } = await s.center('[aria-label="Grabar audio"]');
    await s.pointer('pressed', x, y); await s.until(v => v.timer !== null); await sleep(1300);
    await s.pointer('moved', x, y - 40); await sleep(60); let st = await s.state();
    assert(st.dy === '-40px' && Math.abs(st.controlCenter.y - (y - 40)) <= 1, `${label}: drag still follows (${st.dy})`);
    await s.pointer('moved', x, y); await sleep(60); await s.pointer('released', x, y); st = await s.state();
    assert(st.stage === null && st.reserved === 1, `${label}: release exit is immediate (stage ${st.stage})`);
    await sleep(900); ({ x, y } = await s.center('[aria-label="Grabar audio"]'));
    await s.pointer('pressed', x, y); await s.until(v => v.timer !== null); await sleep(1100);
    for (const dy of [-30, -60, -85]) { await s.pointer('moved', x, y + dy); await sleep(40); }
    st = await s.state(); assert(st.locked && st.lockedAnimation === 'none', `${label}: locked row without animation (${st.lockedAnimation})`);
    await s.pointer('released', x, y - 85); await sleep(900); await s.tap('[aria-label="Cancelar grabación"]'); await sleep(300);
    console.log(`PASS ${label}: immediate exits, unanimated lock, drag still follows`);
  }

  // Screenshots (exit stages held on screen for the capture); no document scrolling during the upward drag.
  for (const [name, width, height, kind, dark] of [['narrow', 320, 640, 'touch', false], ['mobile', 390, 844, 'touch', false], ['mobile-landscape', 844, 390, 'touch', false], ['mobile-dark', 390, 844, 'touch', true], ['desktop', 1440, 900, 'mouse', false]]) {
    await s.viewport(width, height, kind, dark); await s.permission('granted'); await s.mount(); await s.holdExitsForCapture();
    await s.shot(`${name}-1-idle`);
    let { x, y } = await s.center('[aria-label="Grabar audio"]');
    await s.pointer('pressed', x, y); await s.until(v => v.timer !== null); await sleep(1300); await s.shot(`${name}-2-recording`);
    await s.pointer('moved', x - 50, y); await sleep(150); await s.shot(`${name}-3-dragged`);
    await s.pointer('moved', x, y); await sleep(60);
    await s.pointer('moved', x, y - 45); await sleep(150); await s.shot(`${name}-4-dragged-up`);
    assert(!(await s.state()).scrolled, `${name}: the upward drag does not scroll the document`);
    await s.pointer('moved', x, y - 85); await sleep(80); await s.pointer('released', x, y - 85); await sleep(400); await s.shot(`${name}-5-locked`);
    await s.tap('[aria-label="Cancelar grabación"]'); await sleep(900);
    ({ x, y } = await s.center('[aria-label="Grabar audio"]'));
    await s.pointer('pressed', x, y); await s.until(v => v.timer !== null); await sleep(1300);
    await s.pointer('moved', x - 50, y); await sleep(60); await s.pointer('moved', x - 85, y); await sleep(110); await s.shot(`${name}-6-discard`);
    await s.pointer('released', x - 85, y); await sleep(200);
  }
  if (screenshots) console.log(`Screenshots: ${out}/`);
}, { args: [FAKE_DEVICE, '--use-fake-ui-for-media-stream'] });

// Run 2: no fake permission UI. Records what headless Chromium does with a prompt it cannot show; this is
// not Android's permission UI and proves nothing about it.
await withIdentityChrome(async cdp => {
  const s = session(cdp);
  await s.viewport(390, 844, 'touch'); await s.permission('prompt'); await s.mount();
  await s.tap('[aria-label="Grabar audio"]');
  const st = await s.until(v => v.alert !== '' || v.timer !== null || v.status.includes('Esperando'), 3000);
  console.log(`OBSERVED headless prompt: ${JSON.stringify({ requests: st.requests, rejections: st.rejections, permissionAfter: st.permission, alert: st.alert, recording: st.timer !== null, status: st.status })}`);
  assert(st.live === 0 || st.timer !== null, 'no live microphone without a recording');
}, { args: [FAKE_DEVICE] });
