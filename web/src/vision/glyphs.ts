import { KEY_PX, type Glyph, type Glyphs } from './detectKeyboard';

/** Draws each letter the way keycaps print them, at the sizes legends usually are. */
export function makeGlyphs(): Glyphs {
  const c = document.createElement('canvas');
  c.width = c.height = 160;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  const out: Glyphs = {};
  const S = 120; // drawn large, then averaged down
  for (const k of 'abcdefghijklmnopqrstuvwxyz') {
    x.fillStyle = '#000';
    x.fillRect(0, 0, 160, 160);
    x.fillStyle = '#fff';
    x.font = `500 ${S}px Arial, Helvetica, sans-serif`;
    x.textBaseline = 'alphabetic';
    x.fillText(k.toUpperCase(), 10, 130);
    const px = x.getImageData(0, 0, 160, 160).data;
    const cap = S * 0.716; // Arial capital height
    const width = x.measureText(k.toUpperCase()).width;
    out[k] = [0.17, 0.23, 0.31, 0.41].map((size): Glyph => {
      const scale = cap / (size * KEY_PX);
      const pad = 1.5;
      const w = Math.round(width / scale + 2 * pad - 1);
      const h = Math.round(size * KEY_PX + 2 * pad);
      const data = new Float32Array(w * h);
      for (let Y = 0; Y < h; Y++)
        for (let X = 0; X < w; X++) {
          let s = 0;
          let n = 0;
          for (let j = -0.2; j < 1.2; j += 0.14)
            for (let i = -0.2; i < 1.2; i += 0.14) {
              const u = Math.round(10 + width / 2 + (X + i - w / 2) * scale);
              const v = Math.round(130 - cap + (Y + j - pad) * scale);
              s += u >= 0 && v >= 0 && u < 160 && v < 160 ? px[4 * (v * 160 + u)] : 0;
              n++;
            }
          data[Y * w + X] = s / n;
        }
      const mean = data.reduce((a, b) => a + b, 0) / data.length;
      const norm = Math.sqrt(data.reduce((a, b) => a + (b - mean) ** 2, 0));
      return { w, h, data: data.map((v) => (v - mean) / norm) };
    });
  }
  return out;
}
