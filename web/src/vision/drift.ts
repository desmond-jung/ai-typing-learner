// Has the camera or keyboard moved since calibration?
//
// Calibration stores a small grey "look" of the keyboard, sampled through the
// key map so it is laid out in key units. Later pictures are sampled through
// the same map and compared: if nothing moved they line up. If they line up
// better some way to the side, or not at all, the map no longer fits.
// Comparing local contrast rather than brightness copes with lighting changes.

import type { HandFrame } from './fingerAttribution';
import { applyH, type KeyboardMap, type Pt } from './keyboardMap';

const PER_KEY = 8; // samples per key width
const X0 = 0; // the area compared, in key units: number row to space bar
const Y0 = -0.5;
const GW = 13 * PER_KEY;
const GH = 5 * PER_KEY;
const REACH_X = 28; // furthest shifts tried, in samples: 3.5 keys sideways, 1.5 up or down
const REACH_Y = 12;
const SKIP = 2; // comparing every second sample is plenty, and four times quicker
const PARTS = 3; // left, middle and right are compared separately, so a turn shows up too

/** GW x GH brightness values (0-255), or -1 where a hand or the picture's edge hid the spot. */
export type Look = number[];
export type Drift = 'ok' | 'moved' | 'lost' | 'unclear';

interface Grid {
  v: Float32Array;
  w: number;
  h: number;
}

/** Grey picture (`w` x `h`) sampled through the map, with `mx`, `my` extra samples at the sides. */
function sample(gray: ArrayLike<number>, w: number, h: number, map: KeyboardMap, hidden: (p: Pt) => boolean, mx: number, my: number): Grid {
  const gw = GW + 2 * mx;
  const gh = GH + 2 * my;
  const v = new Float32Array(gw * gh).fill(-1);
  for (let j = 0; j < gh; j++)
    for (let i = 0; i < gw; i++) {
      const p = applyH(map.h, [X0 + (i - mx + 0.5) / PER_KEY, Y0 + (j - my + 0.5) / PER_KEY]);
      const x = p[0] * h - 0.5;
      const y = p[1] * h - 0.5;
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      if (!(ix >= 0 && iy >= 0 && ix < w - 1 && iy < h - 1) || hidden(p)) continue;
      const a = x - ix;
      const b = y - iy;
      const k = iy * w + ix;
      v[j * gw + i] = (gray[k] * (1 - a) + gray[k + 1] * a) * (1 - b) + (gray[k + w] * (1 - a) + gray[k + w + 1] * a) * b;
    }
  return { v, w: gw, h: gh };
}

/** Each value minus the average of its surroundings (about one key across); NaN where hidden. */
function contrast({ v, w, h }: Grid): Float32Array {
  const r = PER_KEY >> 1;
  const sum = new Float64Array((w + 1) * (h + 1));
  const cnt = new Float64Array((w + 1) * (h + 1));
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const k = (j + 1) * (w + 1) + i + 1;
      const x = v[j * w + i];
      sum[k] = (x < 0 ? 0 : x) + sum[k - 1] + sum[k - w - 1] - sum[k - w - 2];
      cnt[k] = (x < 0 ? 0 : 1) + cnt[k - 1] + cnt[k - w - 1] - cnt[k - w - 2];
    }
  const out = new Float32Array(w * h).fill(NaN);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      if (v[j * w + i] < 0) continue;
      const a = Math.max(0, j - r) * (w + 1);
      const b = Math.min(h, j + r + 1) * (w + 1);
      const l = Math.max(0, i - r);
      const m = Math.min(w, i + r + 1);
      const box = (s: Float64Array) => s[b + m] - s[a + m] - s[b + l] + s[a + l];
      out[j * w + i] = v[j * w + i] - box(sum) / box(cnt);
    }
  return out;
}

export const takeLook = (gray: ArrayLike<number>, w: number, h: number, map: KeyboardMap, hidden: (p: Pt) => boolean = () => false): Look =>
  Array.from(sample(gray, w, h, map, hidden, 0, 0).v, Math.round);

export interface PartMatch {
  /** Correlation where the map says the keyboard is, and at the best shift found. */
  here: number;
  best: number;
  /** That best shift, in keys. */
  shift: number;
}

/** How each third of the keyboard lines up with the stored look; null where too little of it is visible. */
export function matchParts(look: Look, gray: ArrayLike<number>, w: number, h: number, map: KeyboardMap, hidden: (p: Pt) => boolean = () => false): (PartMatch | null)[] {
  const ref = contrast({ v: Float32Array.from(look), w: GW, h: GH });
  const grid = sample(gray, w, h, map, hidden, REACH_X, REACH_Y);
  const now = contrast(grid);
  return Array.from({ length: PARTS }, (_, part) => {
    const i0 = Math.floor((part * GW) / PARTS);
    const i1 = Math.floor(((part + 1) * GW) / PARTS);
    const need = ((i1 - i0) * GH * 0.35) / SKIP ** 2;
    const at = (dx: number, dy: number): number | null => {
      let n = 0, a = 0, b = 0, aa = 0, bb = 0, ab = 0;
      for (let j = 0; j < GH; j += SKIP)
        for (let i = i0; i < i1; i += SKIP) {
          const p = ref[j * GW + i];
          const q = now[(j + REACH_Y + dy) * grid.w + i + REACH_X + dx];
          if (p !== p || q !== q) continue;
          n++, (a += p), (b += q), (aa += p * p), (bb += q * q), (ab += p * q);
        }
      if (n < need) return null;
      const va = aa - (a * a) / n;
      const vb = bb - (b * b) / n;
      return va > n && vb > n ? (ab - (a * b) / n) / Math.sqrt(va * vb) : 0;
    };
    if (at(0, 0) === null) return null;
    let here = -1;
    let best = -1;
    let shift = 0;
    for (let dy = -REACH_Y; dy <= REACH_Y; dy++)
      for (let dx = -REACH_X; dx <= REACH_X; dx++) {
        const d = Math.hypot(dx, dy);
        const s = at(dx, dy);
        if (s === null) continue;
        if (d <= 2) here = Math.max(here, s); // within a quarter of a key is as good as still
        if (s > best) (best = s), (shift = d / PER_KEY);
      }
    return { here, best, shift };
  });
}

export function judge(parts: (PartMatch | null)[]): Drift {
  const seen = parts.filter((p): p is PartMatch => !!p);
  if (!seen.length) return 'unclear';
  const most = (test: (p: PartMatch) => boolean) => seen.filter(test).length * 2 > seen.length;
  // Keys look alike, so a move of exactly one key still matches well where it was; only slightly better at the true spot.
  if (most((p) => p.shift > 0.3 && p.best > 0.5 && p.best - p.here > 0.025)) return 'moved';
  if (seen.every((p) => p.here > 0.55)) return 'ok';
  return seen.length === PARTS && most((p) => p.here < 0.35) ? 'lost' : 'unclear';
}

// ---------- in the browser ----------

const W = 640;
let scratch: CanvasRenderingContext2D | null = null;

/** A picture or video frame as a small grey image. */
export function grayOf(src: CanvasImageSource, aspect: number): { gray: Float32Array; w: number; h: number } {
  scratch ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const h = Math.round(W / aspect);
  if (scratch.canvas.width !== W || scratch.canvas.height !== h) (scratch.canvas.width = W), (scratch.canvas.height = h);
  scratch.drawImage(src, 0, 0, W, h);
  const px = scratch.getImageData(0, 0, W, h).data;
  const gray = new Float32Array(W * h);
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = 0.3 * px[j] + 0.59 * px[j + 1] + 0.11 * px[j + 2];
  return { gray, w: W, h };
}

/** Is this spot covered by a tracked hand or the forearm behind it? */
export function behindHands(frame: HandFrame | undefined, map: KeyboardMap): (p: Pt) => boolean {
  const spots: Pt[] = [];
  for (const { lm } of frame?.hands ?? []) {
    const at = (i: number): Pt => [lm[i][0] * map.aspect, lm[i][1]];
    for (let i = 0; i < 21; i++) spots.push(at(i));
    const [wrist, knuckle] = [at(0), at(9)];
    for (const k of [-0.5, 0.4, 0.8, 1.2, 1.6, 2]) spots.push([wrist[0] + k * (wrist[0] - knuckle[0]), wrist[1] + k * (wrist[1] - knuckle[1])]);
  }
  const r2 = (1.1 * map.keyPitch) ** 2;
  return (p) => spots.some((s) => (s[0] - p[0]) ** 2 + (s[1] - p[1]) ** 2 < r2);
}
