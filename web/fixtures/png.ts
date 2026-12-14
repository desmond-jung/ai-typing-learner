// A small PNG reader (8-bit, not interlaced), so the fixture runner needs no extra packages.
// The calibration screen's "Save picture" button saves exactly this kind of file.

import { inflateSync } from 'node:zlib';

export interface Picture {
  w: number;
  h: number;
  /** RGBA, 4 bytes a pixel. */
  rgba: Uint8Array;
}

export function readPng(buf: Uint8Array): Picture {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (view.getUint32(0) !== 0x89504e47) throw new Error('Not a PNG file');
  let w = 0, h = 0, depth = 0, type = 0, interlace = 0;
  const data: Uint8Array[] = [];
  let palette: Uint8Array | null = null;
  for (let at = 8; at < buf.length; ) {
    const len = view.getUint32(at);
    const kind = String.fromCharCode(...buf.subarray(at + 4, at + 8));
    const body = buf.subarray(at + 8, at + 8 + len);
    if (kind === 'IHDR') {
      const v = new DataView(body.buffer, body.byteOffset, body.byteLength);
      (w = v.getUint32(0)), (h = v.getUint32(4)), (depth = body[8]), (type = body[9]), (interlace = body[12]);
    } else if (kind === 'PLTE') palette = body;
    else if (kind === 'IDAT') data.push(body);
    else if (kind === 'IEND') break;
    at += 12 + len;
  }
  if (depth !== 8 || interlace) throw new Error('Only 8-bit, non-interlaced PNGs are supported; re-save the picture');
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type as 0 | 2 | 3 | 4 | 6];
  if (!channels) throw new Error(`Unsupported PNG colour type ${type}`);
  const raw = inflateSync(Buffer.concat(data));
  const stride = w * channels;
  const px = new Uint8Array(h * stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? px[y * stride + x - channels] : 0;
      const b = y ? px[(y - 1) * stride + x] : 0;
      const c = x >= channels && y ? px[(y - 1) * stride + x - channels] : 0;
      const pred = filter === 1 ? a : filter === 2 ? b : filter === 3 ? (a + b) >> 1 : filter === 4 ? paeth(a, b, c) : 0;
      px[y * stride + x] = (line[x] + pred) & 255;
    }
  }
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const s = px.subarray(i * channels, (i + 1) * channels);
    const [r, g, b, al] =
      type === 0 ? [s[0], s[0], s[0], 255] : type === 4 ? [s[0], s[0], s[0], s[1]] : type === 2 ? [s[0], s[1], s[2], 255] : type === 6 ? [s[0], s[1], s[2], s[3]] : [palette![s[0] * 3], palette![s[0] * 3 + 1], palette![s[0] * 3 + 2], 255];
    rgba.set([r, g, b, al], i * 4);
  }
  return { w, h, rgba };
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}
