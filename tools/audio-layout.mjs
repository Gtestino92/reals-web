// ---- Independent ISO-BMFF reader (bounded; throws on malformed input). ----
const u32 = (b, p) => { if (p < 0 || p + 4 > b.length) throw Error('read outside the file'); return b.readUInt32BE(p); };
const u64 = (b, p) => u32(b, p) * 4294967296 + u32(b, p + 4);
function children(b, start, end) {
  const list = [];
  for (let pos = start; pos < end;) {
    const size = u32(b, pos), type = b.toString('latin1', pos + 4, pos + 8);
    if (size < 8 || pos + size > end) throw Error(`malformed ${type}`);
    list.push({ type, start: pos + 8, end: pos + size }); pos += size;
  }
  return list;
}
const only = (list, type) => { const found = list.filter(x => x.type === type); if (found.length !== 1) throw Error(`expected one ${type}`); return found[0]; };
const path = (b, types, start = 0, end = b.length) => types.reduce((box, type) => only(children(b, box.start, box.end), type), { start, end });

function editList(b, trak) {
  const edits = children(b, trak.start, trak.end).filter(box => box.type === 'edts');
  if (!edits.length) return null;
  const elst = path(b, ['elst'], edits[0].start, edits[0].end);
  const version = b[elst.start], count = u32(b, elst.start + 4);
  const entries = [];
  const width = version === 1 ? 20 : 12;
  if (version > 1 || elst.end - elst.start !== 8 + count * width) throw Error('Unsupported edit list');
  for (let p = elst.start + 8; p < elst.end; p += width) {
    entries.push({ duration: version ? String(b.readBigUInt64BE(p)) : u32(b, p),
      mediaTime: version ? String(b.readBigInt64BE(p + 8)) : b.readInt32BE(p + 4),
      rateFixed16: b.readInt32BE(p + width - 4) });
  }
  return { version, entries };
}

/** Native fragmented recording: samples with their tfdt-based decode times, fragment gaps and edit list. */
export function nativeLayout(b) {
  if (b.length >= 4 && b.readUInt32BE(0) === 0x1a45dfa3) return { container: 'webm' };
  const top = children(b, 0, b.length), trex = path(b, ['moov', 'mvex', 'trex']), trak = path(b, ['moov', 'trak']);
  const samples = [], fragments = [];
  for (const moof of top.filter(x => x.type === 'moof')) {
    const traf = path(b, ['traf'], moof.start, moof.end), parts = children(b, traf.start, traf.end), tfhd = only(parts, 'tfhd'), tfdt = only(parts, 'tfdt');
    const flags = u32(b, tfhd.start) & 0xffffff; let p = tfhd.start + 8, base = moof.start - 8, duration = u32(b, trex.start + 12), size = u32(b, trex.start + 16);
    if (flags & 1) { base = u64(b, p); p += 8; } if (flags & 2) p += 4; if (flags & 8) { duration = u32(b, p); p += 4; } if (flags & 16) { size = u32(b, p); p += 4; }
    let time = b[tfdt.start] === 1 ? u64(b, tfdt.start + 4) : u32(b, tfdt.start + 4); const decode = time; let offset = null, count = 0;
    for (const run of parts.filter(x => x.type === 'trun')) {
      const rf = u32(b, run.start) & 0xffffff, n = u32(b, run.start + 4); let q = run.start + 8;
      if (rf & 1) { offset = base + b.readInt32BE(q); q += 4; } if (rf & 4) q += 4;
      for (let i = 0; i < n; i++) {
        const d = rf & 0x100 ? u32(b, q) : duration; if (rf & 0x100) q += 4; const s = rf & 0x200 ? u32(b, q) : size; if (rf & 0x200) q += 4;
        if (rf & 0x400) q += 4; if (rf & 0x800) q += 4;
        if (offset === null || !s || !d || offset < 0 || offset + s > b.length) throw Error('Unsupported sample addressing');
        samples.push({ time, duration: d, payload: b.subarray(offset, offset + s) }); time += d; offset += s; count++;
      }
    }
    fragments.push({ offset: moof.start - 8, decode, end: time, count });
  }
  if (!samples.length) throw Error('No inspectable fragmented samples');
  const gaps = fragments.slice(1).map((f, i) => f.decode - fragments[i].end);
  const edits = editList(b, trak);
  return { container: 'mp4', fragments: fragments.length, boundaries: fragments, counts: fragments.map(f => f.count),
    gaps, edts: edits !== null, edits, first: fragments[0].decode, samples };
}
/** Finalized file: samples located through stsz/stco, decode times from stts, header durations, edit list. */
export function finalLayout(b) {
  const top = children(b, 0, b.length); if (top.some(x => x.type === 'moof')) throw Error('admitted file is still fragmented');
  const stbl = ['moov', 'trak', 'mdia', 'minf', 'stbl'], stts = path(b, [...stbl, 'stts']), stsz = path(b, [...stbl, 'stsz']), stco = path(b, [...stbl, 'stco']), mdhd = path(b, ['moov', 'trak', 'mdia', 'mdhd']);
  if (b[mdhd.start] !== 0 || u32(b, stco.start + 4) !== 1 || u32(b, stsz.start + 4) !== 0) throw Error('Unsupported final sample table');
  const deltas = []; for (let i = 0; i < u32(b, stts.start + 4); i++) for (let n = u32(b, stts.start + 8 + i * 8); n > 0; n--) deltas.push(u32(b, stts.start + 12 + i * 8));
  const samples = []; let offset = u32(b, stco.start + 8), time = 0;
  for (let i = 0; i < u32(b, stsz.start + 8); i++) { const s = u32(b, stsz.start + 12 + i * 4); samples.push({ time, payload: b.subarray(offset, offset + s) }); time += deltas[i]; offset += s; }
  const trak = path(b, ['moov', 'trak']), edts = children(b, trak.start, trak.end).some(x => x.type === 'edts');
  return { samples, deltas, scale: u32(b, mdhd.start + 12), duration: u32(b, mdhd.start + 16), edts, edits: editList(b, trak) };
}
