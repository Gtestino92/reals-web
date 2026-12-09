import { expect, it } from 'vitest';
import { inspectAudio, prepareRecording } from './audio';
import { admittedAudioFixture } from './audio.test-support';
import { AudioFailure, type AudioFailureKind } from './audioFailure';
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
