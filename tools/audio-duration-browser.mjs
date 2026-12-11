// WEB-AUDIO-03: native MediaRecorder recordings at real durations through the real AudioComposer and the production
// byte preparation (Chromium's fake audio device, a generated tone: no microphone, no personal audio). The
// reservation is a recorder; nothing is uploaded. For each scenario the harness keeps the native recorder chunks
// and the admitted file, then checks with its own box parser (independent of src/chat/mp4Recording.ts): one
// reservation and one send, the admitted duration, every encoded sample payload unchanged and in order, each
// sample's decode time preserved, and the fragment layout Chromium produced (boundary gaps, edit lists). The
// admitted file is fully decoded with Chromium's own decoder (decodeAudioData) and loaded in a media element.
// Durations: ~5/15/25 s sends, the 30 s policy limit, and a 60 s test policy limit, ordinary and locked.
// Desktop Chromium is not Android Chrome or Safari: if it does not produce their fragment layouts, that is reported
// and the synthetic fixtures in src/chat/mp4Fragments.test-support.ts remain the deterministic coverage.
// Usage: node tools/audio-duration-browser.mjs [--url=http://127.0.0.1:5174] [--quick]
import { nativeLayout, finalLayout } from './audio-layout.mjs';
import assert from 'node:assert/strict';
import { withIdentityChrome } from './identity-chrome.mjs';

const base = process.argv.find(arg => arg.startsWith('--url='))?.slice(6) ?? 'http://127.0.0.1:5174';
const quick = process.argv.includes('--quick');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** One Chromium session bound to its CDP connection. */
function session({ call, evaluate }) {
  const tap = async selector => {
    const { x, y } = await center(selector);
    await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await sleep(50);
    await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const touch = (type, x, y) => call('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const center = selector => evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  const mount = async maxDurationMillis => {
    await call('Page.navigate', { url: `${base}/` }); await sleep(1500);
    await evaluate(`(async()=>{
      await import('/src/styles/tokens.css'); await import('/src/styles/global.css'); await import('/src/chat/chat.css');
      const {default:React}=await import('/node_modules/.vite/deps/react.js'),{createRoot}=(await import('/node_modules/.vite/deps/react-dom_client.js')).default;
      const {AudioComposer}=await import('/src/chat/AudioComposer.tsx');
      document.getElementById('root').style.display='none';
      const host=document.createElement('div');host.className='first-chat';host.style.cssText='position:fixed;inset:0';document.body.append(host);
      window.log={reserved:0,fulfilled:[],abandoned:0,files:[],native:[],mimes:[]};
      // Keep each native recorder's own chunks beside the composer's handler (diagnostic copy only).
      const Native=window.MediaRecorder;
      window.MediaRecorder=class extends Native{constructor(stream,options){super(stream,options);const chunks=[];log.native.push(chunks);log.mimes.push({requested:options?.mimeType??'',actual:this.mimeType});this.addEventListener('dataavailable',e=>chunks.push(e.data));}};
      const policy={enabled:true,unavailableReason:null,maxDurationMillis:${maxDurationMillis},maxFileSizeBytes:2097152,remainingMessages:5};
      const h=React.createElement;
      createRoot(host).render(h('form',{className:'chat-composer',style:{marginTop:'auto'},onSubmit:e=>e.preventDefault()},h(AudioComposer,{policy,disabled:false,onSend:()=>true,
        reserve:()=>{log.reserved++;return {fulfil:(file,duration)=>{log.fulfilled.push(duration);log.files.push(file);return 'queued';},abandon(){log.abandoned++;}};},onDirtyChange:()=>{},
        children:mic=>h('div',{className:'chat-composer-row'},h('textarea',{'aria-label':'Mensaje',rows:1}),mic)})));
      await new Promise(r=>setTimeout(r,400));
    })()`);
  };
  const state = () => evaluate(`({reserved:log.reserved,fulfilled:log.fulfilled,abandoned:log.abandoned,timer:document.querySelector('[role=timer]')?.textContent??null,
    locked:!!document.querySelector('.chat-recording-locked'),alert:document.querySelector('[role=alert]')?.textContent??''})`);
  const until = async (predicate, ms) => { for (let waited = 0; waited < ms; waited += 100) { const s = await state(); if (predicate(s)) return s; await sleep(100); } return state(); };
  /** Native chunks and admitted file as bytes, plus Chromium's own full decode and media-element duration. */
  const evidence = () => evaluate(`(async()=>{
    const b64=async blob=>{const bytes=new Uint8Array(await blob.arrayBuffer());let s='';for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(s);};
    const file=log.files[0],native=new Blob(log.native.at(-1));
    const context=new OfflineAudioContext(1,1,48000),decoded=await context.decodeAudioData(await file.arrayBuffer());
    const url=URL.createObjectURL(file),media=new Audio();media.preload='metadata';
    const element=await new Promise(resolve=>{media.onloadedmetadata=()=>resolve(media.duration);media.onerror=()=>resolve('error '+media.error?.code);media.src=url;});
    URL.revokeObjectURL(url);
    return {native:await b64(native),file:await b64(file),type:file.type,mime:log.mimes.at(-1),decoded:{seconds:decoded.duration,frames:decoded.length,rate:decoded.sampleRate,channels:decoded.numberOfChannels},element};
  })()`);
  return { tap, touch, center, mount, state, until, evidence };
}

const scenarios = [
  { name: 'ordinary ~5 s', mode: 'ordinary', policy: 30000, seconds: 5 },
  { name: 'ordinary ~15 s', mode: 'ordinary', policy: 30000, seconds: 15 },
  { name: 'ordinary ~25 s', mode: 'ordinary', policy: 30000, seconds: 25 },
  { name: 'locked ~25 s', mode: 'locked', policy: 30000, seconds: 25 },
  { name: 'ordinary 30 s limit', mode: 'ordinary', policy: 30000, seconds: null },
  { name: 'locked 30 s limit', mode: 'locked', policy: 30000, seconds: null },
  { name: 'ordinary 60 s test limit', mode: 'ordinary', policy: 60000, seconds: null },
  { name: 'locked 60 s test limit', mode: 'locked', policy: 60000, seconds: null },
].filter(s => !quick || s.name.includes('~5') || s.name.includes('locked 30'));

const results = [];
await withIdentityChrome(async cdp => {
  const s = session(cdp);
  await cdp.call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await cdp.call('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp.call('Browser.setPermission', { permission: { name: 'microphone' }, setting: 'granted', origin: new URL(base).origin });
  for (const scenario of scenarios) {
    await s.mount(scenario.policy);
    const started = Date.now();
    if (scenario.mode === 'ordinary') await s.tap('[aria-label="Grabar audio"]');
    else {
      const { x, y } = await s.center('[aria-label="Grabar audio"]');
      await s.touch('touchStart', x, y); await s.until(v => v.timer !== null, 5000); await sleep(250);
      for (const dy of [20, 45, 70, 85]) { await s.touch('touchMove', x, y - dy); await sleep(60); }
      await s.touch('touchEnd', x, y - 85);
    }
    let st = await s.until(v => v.timer !== null, 5000);
    assert(st.timer !== null && (scenario.mode !== 'locked' || st.locked), `${scenario.name}: recording started (${JSON.stringify(st)})`);
    if (scenario.seconds !== null) { await sleep(scenario.seconds * 1000 - (Date.now() - started)); await s.tap('[aria-label="Enviar audio"]'); }
    st = await s.until(v => v.fulfilled.length || v.abandoned || v.alert, scenario.policy + 10000);
    const elapsed = (Date.now() - started) / 1000;
    await sleep(1500); st = await s.state(); // a duplicate send would arrive meanwhile
    assert(st.alert === '' && st.abandoned === 0, `${scenario.name}: admitted without an error (${st.alert})`);
    assert(st.reserved === 1 && st.fulfilled.length === 1, `${scenario.name}: exactly one reservation and one send (${JSON.stringify(st)})`);
    const ev = await s.evidence(), native = Buffer.from(ev.native, 'base64'), file = Buffer.from(ev.file, 'base64');
    const source = nativeLayout(native); assert(source.container === 'mp4', `${scenario.name}: native MP4 (${source.container})`);
    const out = finalLayout(file);
    assert(ev.type === 'audio/mp4' && out.samples.length === source.samples.length, `${scenario.name}: every sample kept (${source.samples.length} Ã¢â€ â€™ ${out.samples.length})`);
    assert(out.samples.every((x, i) => x.payload.equals(source.samples[i].payload)), `${scenario.name}: encoded payloads unchanged and in order`);
    assert(out.samples.every((x, i) => x.time === source.samples[i].time - source.first), `${scenario.name}: every decode time preserved`);
    const end = source.samples.at(-1).time + source.samples.at(-1).duration - source.first;
    assert(out.duration === end && st.fulfilled[0] === Math.ceil(out.duration * 1000 / out.scale), `${scenario.name}: admitted duration is the source timeline (${out.duration} ticks, ${st.fulfilled[0]} ms)`);
    if (scenario.seconds === null) assert(st.fulfilled[0] <= scenario.policy && st.fulfilled[0] >= scenario.policy - 1500, `${scenario.name}: automatic send at the limit (${st.fulfilled[0]} ms)`);
    assert(Math.abs(ev.decoded.seconds - out.samples.length * 1024 / out.scale) < 0.05 && typeof ev.element === 'number', `${scenario.name}: Chromium decodes the whole file (${JSON.stringify(ev.decoded)}, element ${ev.element})`);
    const result = { scenario: scenario.name, elapsed: elapsed.toFixed(1), admittedMs: st.fulfilled[0], nativeBytes: native.length, admittedBytes: file.length, mime: ev.mime, fragments: source.fragments, counts: source.counts.join('/'),
      gaps: source.gaps.join('/') || 'none', edts: source.edts, decodedSeconds: ev.decoded.seconds.toFixed(3), elementSeconds: typeof ev.element === 'number' ? ev.element.toFixed(3) : ev.element };
    results.push(result);
    console.log(`PASS ${scenario.name}: ${JSON.stringify(result)}`);
  }
}, { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });

const gapped = results.filter(r => r.gaps !== 'none' && r.gaps.split('/').some(g => g !== '0'));
console.log(gapped.length
  ? `Chromium produced fragment boundary gaps in ${gapped.length} scenario(s): ${gapped.map(r => `${r.scenario} (${r.gaps})`).join('; ')}`
  : 'LIMITATION: desktop Chromium produced no fragment boundary gap; the Android layout is covered by the synthetic fixture tests only.');
