// Checks what a photo reveals about how it was taken. A stored place is only passed on roughly rounded.

function readTiff(v, base) {
  const little = v.getUint16(base) === 0x4949;
  const u16 = (o) => v.getUint16(base + o, little);
  const u32 = (o) => v.getUint32(base + o, little);
  const tags = (at) => {
    const out = new Map();
    const n = u16(at);
    for (let i = 0; i < n; i++) {
      const o = at + 2 + i * 12;
      out.set(u16(o), { count: u32(o + 4), at: o + 8 });
    }
    return out;
  };
  const text = (t) => {
    if (!t) return '';
    const from = base + (t.count > 4 ? u32(t.at) : t.at);
    let s = '';
    for (let i = 0; i < t.count - 1; i++) s += String.fromCharCode(v.getUint8(from + i));
    return s.replace(/\0/g, '').trim();
  };
  const main = tags(u32(4));
  const exif = main.has(0x8769) ? tags(u32(main.get(0x8769).at)) : new Map();
  const gps = main.has(0x8825) ? tags(u32(main.get(0x8825).at)) : new Map();
  const maker = text(main.get(0x010f));
  const model = text(main.get(0x0110));
  // Rounded to half degrees, so about 50 km: enough for the map, too coarse for an address.
  const half = (tag, ref, minus) => {
    const from = base + u32(gps.get(tag).at);
    const [d, m, s] = [0, 1, 2].map((i) => v.getUint32(from + i * 8, little) / (v.getUint32(from + i * 8 + 4, little) || 1));
    const sign = gps.has(ref) && String.fromCharCode(v.getUint8(gps.get(ref).at)) === minus ? -1 : 1;
    return Math.round((d + m / 60 + s / 3600) * 2) / 2 * sign;
  };
  return {
    place: gps.has(2) && gps.has(4) ? { lat: half(2, 1, 'S'), lon: half(4, 3, 'W') } : null,
    device: model.startsWith(maker) ? model : `${maker} ${model}`.trim(),
    time: text(exif.get(0x9003)) || text(main.get(0x0132)),
  };
}

export function readExif(buffer) {
  const none = { place: null, device: '', time: '' };
  const v = new DataView(buffer);
  try {
    if (v.getUint16(0) === 0xffd8) {
      let o = 2;
      while (o < v.byteLength - 4 && v.getUint8(o) === 0xff) {
        const kind = v.getUint8(o + 1);
        if (kind === 0xda) break;
        if (kind === 0xe1 && v.getUint32(o + 4) === 0x45786966) return readTiff(v, o + 10);
        o += 2 + v.getUint16(o + 2);
      }
    } else if (v.getUint32(0) === 0x89504e47) {
      let o = 8;
      while (o < v.byteLength - 8) {
        if (v.getUint32(o + 4) === 0x65584966) return readTiff(v, o + 8);
        o += 12 + v.getUint32(o);
      }
    }
  } catch (err) {
    if (!(err instanceof RangeError)) throw err; // damaged metadata counts as none
  }
  return none;
}
