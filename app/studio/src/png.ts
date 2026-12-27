// Minimal grayscale PNG encoder (stored deflate, no compression library): pure, so masks are built the same in
// the browser, in tests and in exported files.
let CRC: Uint32Array | null = null;
export function crc32(bytes: Uint8Array, start = 0, end = bytes.length): number {
  if (!CRC) {
    CRC = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; }
  }
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** 8-bit grayscale pixels (row-major) -> PNG bytes. */
export function encodeGrayPng(width: number, height: number, pixels: Uint8Array): Uint8Array {
  const raw = new Uint8Array((width + 1) * height);
  for (let y = 0; y < height; y++) { raw[y * (width + 1)] = 0; raw.set(pixels.subarray(y * width, (y + 1) * width), y * (width + 1) + 1); }
  const blocks = Math.max(1, Math.ceil(raw.length / 65535));
  const zlen = 2 + raw.length + blocks * 5 + 4;
  const chunkLen = (n: number) => 12 + n;
  const out = new Uint8Array(8 + chunkLen(13) + chunkLen(zlen) + chunkLen(0));
  const dv = new DataView(out.buffer);
  out.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
  let p = 8;
  const chunk = (type: string, len: number, fill: (at: number) => void) => {
    dv.setUint32(p, len); for (let i = 0; i < 4; i++) out[p + 4 + i] = type.charCodeAt(i);
    fill(p + 8);
    dv.setUint32(p + 8 + len, crc32(out, p + 4, p + 8 + len));
    p += 12 + len;
  };
  chunk("IHDR", 13, (at) => { dv.setUint32(at, width); dv.setUint32(at + 4, height); out.set([8, 0, 0, 0, 0], at + 8); });
  chunk("IDAT", zlen, (at) => {
    out[at] = 0x78; out[at + 1] = 0x01;
    let q = at + 2;
    for (let b = 0; b < blocks; b++) {
      const s = b * 65535, n = Math.min(65535, raw.length - s);
      out[q] = b === blocks - 1 ? 1 : 0;
      dv.setUint16(q + 1, n, true); dv.setUint16(q + 3, ~n & 0xffff, true);
      out.set(raw.subarray(s, s + n), q + 5);
      q += 5 + n;
    }
    let a = 1, b2 = 0;
    for (let i = 0; i < raw.length; i++) { a = (a + raw[i]) % 65521; b2 = (b2 + a) % 65521; }
    dv.setUint32(q, ((b2 << 16) | a) >>> 0);
  });
  chunk("IEND", 0, () => {});
  return out;
}

export function pngDataUrl(width: number, height: number, pixels: Uint8Array): string {
  const bytes = encodeGrayPng(width, height, pixels);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return "data:image/png;base64," + btoa(s);
}
