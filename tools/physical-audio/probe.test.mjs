import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { Blob, File } from 'node:buffer';
import { admittedAudioFixture } from '../../src/chat/audio.test-support';
import { policy } from './diagnostics.mjs';

const html = readFileSync('tools/physical-audio/index.html','utf8');
const el = id => document.getElementById(id);
const output = () => JSON.parse(el('output').textContent);
const track = {readyState:'live',stop:vi.fn()};
const stream = {getTracks:()=>[track]};
let permission, recorder, bytes, share, closed;
class Recorder {
  static isTypeSupported() { return true; }
  constructor() { recorder = this; }
  state = 'inactive';
  mimeType = 'audio/mp4';
  start() { this.state='recording'; }
  stop() {
    this.state='inactive';
    this.ondataavailable?.({data:new Blob([bytes],{type:this.mimeType})});
    this.onstop?.();
  }
}
const boot = () => import('./main.mjs');
beforeEach(() => {
  vi.resetModules();
  document.body.innerHTML = html;
  bytes = admittedAudioFixture();
  permission = vi.fn().mockResolvedValue(stream);
  share = vi.fn().mockResolvedValue(undefined);
  closed = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('Blob',Blob); vi.stubGlobal('File',File);
  vi.stubGlobal('__REVISION__','test'); vi.stubGlobal('isSecureContext',true);
  vi.stubGlobal('MediaRecorder',Recorder);
  vi.stubGlobal('navigator',{mediaDevices:{getUserMedia:permission},canShare:()=>true,share});
  vi.stubGlobal('AudioContext',class {
    createMediaStreamDestination(){return {stream}}
    createOscillator(){return {start(){},stop(){},disconnect(){},connect:()=>({connect(){}})}}
    createGain(){return {gain:{}}}
    async resume(){}
    close=closed;
    async decodeAudioData(){return {duration:1,sampleRate:48000,numberOfChannels:1}}
  });
  vi.stubGlobal('Audio',class {
    currentTime=1;
    async play(){this.ontimeupdate()}
    pause(){} removeAttribute(){} load(){}
  });
  Object.defineProperties(URL,{createObjectURL:{configurable:true,value:vi.fn(()=> 'blob:test')},revokeObjectURL:{configurable:true,value:vi.fn()}});
});
afterEach(()=>{el('reset')?.click();vi.useRealTimers();vi.unstubAllGlobals()});
it.each([true,false])('preserves original and exports safe report, accepted=%s',async accepted=>{
  if(!accepted) bytes=new Uint8Array([26,69,223,163]).buffer;
  await boot(); await el('start').onclick(); el('stop').click();
  await vi.waitFor(()=>expect(output().status).toBe('Inspection complete'));
  expect(output().admission.accepted).toBe(accepted);
  await el('original').onclick();
  expect(new Uint8Array(await share.mock.calls[0][0].files[0].arrayBuffer())).toEqual(new Uint8Array(bytes));
  expect(el('normalized').disabled).toBe(!accepted);
  if(accepted){await el('normalized').onclick();expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test')}
  await el('report').onclick();
  const json=await share.mock.calls.at(-1)[0].files[0].text();
  expect(output().phase).toBe('complete');
  for (const [payload] of share.mock.calls) expect(payload.files[0].name).toContain(output().recordingId);
  expect(JSON.parse(json)).toEqual(output());expect(json.length).toBeLessThan(4096);
  expect(json).not.toMatch(/base64|payload|deviceId/);
});
it.each(['insecure','unsupported'])('explains %s',async reason=>{
  if(reason==='insecure')vi.stubGlobal('isSecureContext',false);else vi.stubGlobal('MediaRecorder',undefined);
  await boot();expect(el('start').disabled).toBe(true);expect(el('status').textContent).toMatch(/HTTPS|unavailable/);
});
it('categorizes permission denial',async()=>{
  permission.mockRejectedValue(new DOMException('private','NotAllowedError'));
  await boot();await el('start').onclick();expect(output().status).toBe('permission');expect(el('output').textContent).not.toContain('private');
});
it('releases late permission and excludes overlapping starts',async()=>{
  let grant;permission.mockImplementation(()=>new Promise(r=>grant=r));
  await boot();const first=el('start').onclick();await el('start').onclick();el('reset').click();grant(stream);await first;
  expect(permission).toHaveBeenCalledTimes(1);expect(track.stop).toHaveBeenCalled();expect(output().attempts).toEqual([]);
});
it('retires stream after constructor failure without inventing an attempt',async()=>{
  vi.stubGlobal('MediaRecorder',class {constructor(){throw Error('private')}});
  await boot();await el('start').onclick();expect(output().status).toBe('initialization');expect(output().attempts).toEqual([]);expect(track.stop).toHaveBeenCalled();
});
it('interrupts synthetic capture without microphone permission',async()=>{
  await boot();el('source').value='synthetic';await el('start').onclick();window.dispatchEvent(new Event('pagehide'));
  expect(permission).not.toHaveBeenCalled();expect(closed).toHaveBeenCalled();expect(recorder.ondataavailable).toBeNull();expect(el('original').disabled).toBe(true);
});
it('bounds retained chunks',async()=>{
  await boot();await el('start').onclick();recorder.ondataavailable({data:{size:policy.maxBytes*2+1}});
  expect(output().status).toMatch(/cap exceeded/);expect(recorder.onstop).toBeNull();
});
it('requests stop at the selected duration',async()=>{
  vi.useFakeTimers();await boot();await el('start').onclick();vi.advanceTimersByTime(5000);
  expect(recorder.state).toBe('inactive');expect(track.stop).toHaveBeenCalled();
});
it('retires a download URL on discard',async()=>{
  navigator.canShare=()=>false;
  const click=vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
  try {
    await boot();el('method').value='download';await el('report').onclick();
    expect(click).toHaveBeenCalledOnce();el('reset').click();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test');
  } finally {click.mockRestore()}
});

it.each(['timeout', 'interruption'])('finalizes inspection on %s and ignores late decoding', async cause => {
  let resolveDecode;
  AudioContext.prototype.decodeAudioData = () => new Promise(resolve => { resolveDecode = resolve; });
  vi.useFakeTimers();
  await boot();
  await el('start').onclick();
  expect(output().phase).toBe('recording');
  expect(el('report').disabled).toBe(true);
  const lateEvents = [recorder.onerror, recorder.onstop, track.onended];
  el('stop').click();
  for (const event of lateEvents) event();
  await vi.waitFor(() => expect(resolveDecode).toBeTypeOf('function'));
  expect(output().phase).toBe('inspecting');
  for (const kind of ['report', 'original', 'normalized']) {
    expect(el(kind).disabled).toBe(true);
    await el(kind).onclick();
  }
  expect(share).not.toHaveBeenCalled();
  if (cause === 'timeout') await vi.advanceTimersByTimeAsync(15000);
  else window.dispatchEvent(new Event('pagehide'));
  const final = output();
  expect(final.phase).toBe('incomplete');
  expect(final.status).toBe(cause === 'timeout' ? 'Inspection timed out' : 'Interrupted by page lifecycle');
  resolveDecode({duration:1, sampleRate:48000, numberOfChannels:1});
  await vi.advanceTimersByTimeAsync(0);
  expect(el('original').disabled).toBe(false);
  expect(el('report').disabled).toBe(false);
  await el('report').onclick();
  expect(JSON.parse(await share.mock.calls[0][0].files[0].text())).toEqual(final);
});
it('retains a captured original after an inspection exception', async () => {
  vi.stubGlobal('AudioContext', class { constructor() { throw Error('private'); } });
  await boot(); await el('start').onclick(); el('stop').click();
  await vi.waitFor(() => expect(output().status).toBe('Inspection failed'));
  expect(output().phase).toBe('incomplete');
  expect(el('original').disabled).toBe(false);
  expect(el('report').disabled).toBe(false);
});
it('retires synthetic resources despite a throwing recorder stop and permits another attempt', async () => {
  vi.useFakeTimers();
  const tone = {stop:vi.fn(), disconnect:vi.fn(), start:vi.fn(), connect:()=>({connect(){}})};
  AudioContext.prototype.createOscillator = () => tone;
  await boot(); el('source').value='synthetic'; await el('start').onclick();
  const previous = output().recordingId;
  recorder.stop = () => { throw Error('private'); };
  el('stop').click();
  expect(output().status).toBe('Recorder stop failed');
  expect(el('report').disabled).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
  expect(recorder.onstop).toBeNull();
  expect(track.stop).toHaveBeenCalledOnce();
  expect(closed).toHaveBeenCalledOnce();
  expect(tone.stop).toHaveBeenCalledOnce();
  expect(tone.disconnect).toHaveBeenCalledOnce();
  el('reset').click();
  await el('start').onclick();
  expect(output().recordingId).not.toBe(previous);
  expect(output().phase).toBe('recording');
});
it('downloads only after an explicit choice following share cancellation', async () => {
  share.mockRejectedValue(new DOMException('private','AbortError'));
  const click = vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
  try {
    await boot(); await el('report').onclick();
    expect(click).not.toHaveBeenCalled();
    el('method').value='download'; await el('report').onclick();
    expect(click).toHaveBeenCalledOnce();
  } finally { click.mockRestore(); }
});
