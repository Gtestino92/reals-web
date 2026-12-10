import { expect, it } from 'vitest';
import { detectContainer, inspectAudio, prepareRecording } from './audio';
import { admittedAudioFixture } from './audio.test-support';
import { admissionDetail, AudioFailure, type AudioFailureKind } from './audioFailure';
const kind = (run: () => unknown): AudioFailureKind | null => { try { run(); return null; } catch (error) { return error instanceof AudioFailure ? error.kind : null; } };
it.each([new Uint8Array(),new Uint8Array([0x1a,0x45,0xdf,0xa3]),new TextEncoder().encode('not mp4'),new Uint8Array(16)])('rejects empty, WebM, renamed, and malformed bytes',b=>{expect(()=>inspectAudio(b.buffer,60000,2097152)).toThrow();});
it('rejects oversized bytes before inspection',()=>{expect(()=>inspectAudio(new ArrayBuffer(100),60000,99)).toThrow();});
it('rejects fragmented output even if labeled MP4',()=>{const b=new ArrayBuffer(8),v=new DataView(b);v.setUint32(0,8);new Uint8Array(b).set(new TextEncoder().encode('moof'),4);expect(()=>inspectAudio(b,60000,2097152)).toThrow();});
it('uses actual container duration and size rather than recording UI elapsed time',()=>{
  expect(inspectAudio(admittedAudioFixture(1500),60000,2097152)).toBe(1500);
  expect(()=>inspectAudio(admittedAudioFixture(60001),60000,2097152)).toThrow();
  expect(()=>inspectAudio(admittedAudioFixture(),60000,10)).toThrow();
});
it.each([
  ['empty', new Uint8Array(), 'empty'],
  ['WebM', new Uint8Array([0x1a,0x45,0xdf,0xa3,0,0,0,0,0,0]), 'format'],
  ['Ogg', new TextEncoder().encode('OggS\0\u0002\0\0\0\0'), 'format'],
  ['truncated MP4', new Uint8Array(admittedAudioFixture().slice(0,60)), 'malformed'],
] as const)('classifies %s output by its bytes, never by a MIME label',(_case,bytes,expected)=>{
  expect(kind(()=>prepareRecording(bytes.slice().buffer,60000,2097152))).toBe(expected);
});
it('classifies limits separately from container failures',()=>{
  expect(kind(()=>prepareRecording(admittedAudioFixture(),60000,10))).toBe('too-large');
  expect(kind(()=>prepareRecording(admittedAudioFixture(60001),60000,2097152))).toBe('too-long');
});
it('admits standard version-1 media headers and 64-bit chunk offsets with the same limits',()=>{
  for (const layout of [{mediaHeaderVersion:1},{chunkOffsets:'co64'},{mediaHeaderVersion:1,chunkOffsets:'co64'}] as const) {
    expect(inspectAudio(admittedAudioFixture(1500,layout),60000,2097152)).toBe(1500);
    expect(kind(()=>inspectAudio(admittedAudioFixture(60001,layout),60000,2097152))).toBe('too-long');
  }
  // A 64-bit duration beyond exact integer range can never be admitted.
  const huge=admittedAudioFixture(1000,{mediaHeaderVersion:1}), view=new DataView(huge), mdhd=new Uint8Array(huge).findIndex((_,i,b)=>String.fromCharCode(...b.slice(i,i+4))==='mdhd');
  view.setUint32(mdhd+4+24,0xffffffff);expect(kind(()=>inspectAudio(huge,60000,2097152))).toBe('too-long');
});
it('rejects malformed version-1 headers, out-of-range chunk offsets and unknown header versions',()=>{
  const at=(bytes: ArrayBuffer, type: string)=>new Uint8Array(bytes).findIndex((_,i,b)=>String.fromCharCode(...b.slice(i,i+4))===type)+4;
  // Version 1 declared on a 24-byte (version-0 sized) header.
  const shortV1=admittedAudioFixture();new Uint8Array(shortV1)[at(shortV1,'mdhd')]=1;expect(kind(()=>inspectAudio(shortV1,60000,2097152))).toBe('malformed');
  const unknown=admittedAudioFixture();new Uint8Array(unknown)[at(unknown,'mdhd')]=2;expect(kind(()=>inspectAudio(unknown,60000,2097152))).toBe('malformed');
  // co64 offset pointing outside the media data.
  const outside=admittedAudioFixture(1000,{chunkOffsets:'co64'});new DataView(outside).setUint32(at(outside,'co64')+8,1);expect(kind(()=>inspectAudio(outside,60000,2097152))).toBe('malformed');
  const unsafe=admittedAudioFixture(1000,{chunkOffsets:'co64'});new DataView(unsafe).setUint32(at(unsafe,'co64')+8,0xffffffff);expect(kind(()=>inspectAudio(unsafe,60000,2097152))).toBe('malformed');
});
it('admits a valid leading free-space box before ftyp through inspection and preparation',()=>{
  const bytes=admittedAudioFixture(1500,{leadingFree:16});
  expect(String.fromCharCode(...new Uint8Array(bytes).slice(4,8))).toBe('free');
  expect(inspectAudio(bytes,60000,2097152)).toBe(1500);
  const prepared=prepareRecording(bytes,60000,2097152);
  expect(prepared.duration).toBe(1500); expect(prepared.bytes).toBe(bytes);
  // The leading box does not relax limits or the chunk-offset check.
  expect(kind(()=>prepareRecording(bytes,1000,2097152))).toBe('too-long');
  const wrong=admittedAudioFixture(1000,{leadingFree:16}), at=new Uint8Array(wrong).findIndex((_,i,b)=>String.fromCharCode(...b.slice(i,i+4))==='stco')+4;
  new DataView(wrong).setUint32(at+8,new DataView(wrong).getUint32(at+8)-24);expect(kind(()=>inspectAudio(wrong,60000,2097152))).toBe('malformed');
});
it('never accepts bytes merely because they contain the string ftyp',()=>{
  const text=new TextEncoder();
  for (const bytes of [text.encode('garbage ftypM4A isom payload'), text.encode('\0\0\0\u0010mdatftypM4A isom'), new Uint8Array([...new Uint8Array(admittedAudioFixture()).slice(8)])]) {
    expect(kind(()=>prepareRecording(bytes.slice().buffer,60000,2097152))).toBe('format');
    expect(kind(()=>inspectAudio(bytes.slice().buffer,60000,2097152))).toBe('format');
  }
  // A significant box before ftyp, and a box stream that breaks after a free-space box.
  const moovFirst=new Uint8Array(admittedAudioFixture()); moovFirst.set(text.encode('moov'),4);
  expect(kind(()=>prepareRecording(moovFirst.buffer,60000,2097152))).toBe('format');
  const broken=new Uint8Array([0,0,0,8,...text.encode('free'),0xff,0xff,0xff,0xff,...text.encode('ftyp')]);
  expect(kind(()=>prepareRecording(broken.buffer,60000,2097152))).toBe('malformed');
});
it.each(['stco','co64'] as const)('rejects a %s table whose declared count exceeds its physical entries, even with a valid first offset',table=>{
  const layout={chunkOffsets:table}, at=(bytes: ArrayBuffer)=>new Uint8Array(bytes).findIndex((_,i,b)=>String.fromCharCode(...b.slice(i,i+4))===table)+4;
  const valid=admittedAudioFixture(1000,layout); expect(inspectAudio(valid,60000,2097152)).toBe(1000);
  for (const count of [2, 0xffffffff]) {
    const truncated=admittedAudioFixture(1000,layout); new DataView(truncated).setUint32(at(truncated)+4,count);
    expect(kind(()=>inspectAudio(truncated,60000,2097152))).toBe('malformed');
  }
  const none=admittedAudioFixture(1000,layout); new DataView(none).setUint32(at(none)+4,0);
  expect(kind(()=>inspectAudio(none,60000,2097152))).toBe('empty');
});
const code = (run: () => unknown) => { try { run(); return null; } catch (error) { return error instanceof AudioFailure ? error.code : null; } };
it('names a structural code for each admission failure category (WEB-AUDIO-03)',()=>{
  const webm=new Uint8Array([0x1a,0x45,0xdf,0xa3,0,0,0,0,0,0]).buffer;
  expect(code(()=>prepareRecording(webm,60000,2097152))).toBe('container');
  expect(code(()=>prepareRecording(new ArrayBuffer(0),60000,2097152))).toBe('empty');
  expect(code(()=>prepareRecording(admittedAudioFixture(),60000,10))).toBe('size');
  expect(code(()=>prepareRecording(admittedAudioFixture(60001),60000,2097152))).toBe('duration');
  expect(code(()=>prepareRecording(admittedAudioFixture().slice(0,60),60000,2097152))).toBe('structure');
  const video=admittedAudioFixture(), at=new Uint8Array(video).findIndex((_,i,b)=>String.fromCharCode(...b.slice(i,i+4))==='soun');
  new Uint8Array(video).set(new TextEncoder().encode('vide'),at); expect(code(()=>prepareRecording(video,60000,2097152))).toBe('track');
  const codec=admittedAudioFixture(), entry=new Uint8Array(codec).findIndex((_,i,b)=>String.fromCharCode(...b.slice(i,i+4))==='mp4a');
  new Uint8Array(codec).set(new TextEncoder().encode('Opus'),entry); expect(code(()=>prepareRecording(codec,60000,2097152))).toBe('codec');
});
it.each([
  ['mp4', admittedAudioFixture()],
  ['webm', new Uint8Array([0x1a,0x45,0xdf,0xa3,1]).buffer],
  ['ogg', new TextEncoder().encode('OggS\0').slice().buffer],
  ['adts', new Uint8Array([0xff,0xf1,0x50,0x80]).buffer],
  ['vacío', new ArrayBuffer(0)],
  ['desconocido', new TextEncoder().encode('RIFF....WAVE').slice().buffer],
] as const)('labels a %s recording for diagnostics from its first bytes only',(label,bytes)=>{
  expect(detectContainer(bytes)).toBe(label);
});
it('formats a bounded technical detail that never echoes unexpected text',()=>{
  const failure=new AudioFailure('format','edit-list');
  expect(admissionDetail(failure,{requested:'audio/mp4;codecs=mp4a.40.2',actual:'audio/mp4',container:'mp4',bytes:783285}))
    .toBe('Detalle técnico: admisión edit-list · pedido audio/mp4;codecs=mp4a.40.2 · grabador audio/mp4 · contenedor mp4 · 783285 bytes');
  // Native default configuration, a missing recorder label, and an unexpected exception carry no message text.
  expect(admissionDetail(new Error('secret device name'),{actual:''})).toBe('Detalle técnico: admisión sin código · pedido predeterminado · grabador sin tipo');
  expect(admissionDetail(new AudioFailure('malformed'),{actual:'audio/mp4\u0000\u00e9'.repeat(2)})).toBe('Detalle técnico: admisión malformed · pedido predeterminado · grabador sin tipo');
});
