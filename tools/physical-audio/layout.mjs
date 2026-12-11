import { nativeLayout } from '../audio-layout.mjs';

// The existing independent reader uses Node Buffer accessors. Supply just its read-only
// operations over the browser buffer, with a work budget for unsupported layouts.
class LayoutBytes extends Uint8Array {
  constructor(buffer) {
    super(buffer);
    this.view = new DataView(buffer);
    this.remaining = 100000;
  }
  tick() { if (--this.remaining < 0) throw RangeError(); }
  readUInt32BE(p) { this.tick(); return this.view.getUint32(p); }
  readInt32BE(p) { this.tick(); return this.view.getInt32(p); }
  readBigUInt64BE(p) { this.tick(); return this.view.getBigUint64(p); }
  readBigInt64BE(p) { this.tick(); return this.view.getBigInt64(p); }
  toString(_encoding, start, end) {
    return String.fromCharCode(...new Uint8Array(this.buffer,start,end-start));
  }
  subarray(start, end) {
    this.tick();
    return new Uint8Array(this.buffer,start,end-start);
  }
}
export function fragments(buffer) {
  try {
    const result = nativeLayout(new LayoutBytes(buffer));
    if (!result.samples) return { status: 'outside fragmented MP4 reader' };
    return { count: result.fragments, samples: result.samples.length, firstDecode: result.first,
      firstGaps: result.gaps.slice(0,12), edits: result.edits?.entries.slice(0,4) ?? [] };
  } catch { return { status: 'outside fragmented MP4 reader' }; }
}
