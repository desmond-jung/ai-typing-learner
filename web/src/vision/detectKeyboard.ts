// Finds the keyboard in a still picture.
//
// 1. Find small repeated shapes: keycaps (areas between gaps) and the letters
//    printed on them. Either may be missing: backlighting hides gaps, glare
//    hides letters.
// 2. Keys always sit on the same staggered grid, so guess how three
//    neighbouring shapes map to three neighbouring keys and grow that outward,
//    following slight bends (webcam lenses curve straight lines).
// 3. The grid alone can be off by a key or a row, or upside down. So compare
//    the picture under each letter key with that letter, for every candidate:
//    single letters are too blurry to trust, but 26 together are decisive.

import { applyH, fitHomography, LAYOUT, type Homography, type Pt } from './keyboardMap';

export interface Placement {
  /** Layout (key units) -> picture pixels. */
  h: Homography;
  /** Where each key is, in picture pixels, including lens bend. */
  keys: Record<string, Pt>;
  /** Keys (of 46) that line up with something in the picture. */
  matched: number;
  /** How well the printed letters agree: ~0 for a wrong placement. */
  read: number;
}
export interface KeyboardDetection extends Placement {
  /** 0..1: how much to trust it. */
  confidence: number;
  /** The best placement with the keyboard the other way up, if there is one. */
  flipped: Placement | null;
}

/** Letter pictures to compare with: for each letter, the same glyph at a few sizes (one key = KEY_PX). */
export interface Glyph {
  w: number;
  h: number;
  /** Zero mean, unit length. */
  data: Float32Array;
}
export type Glyphs = Record<string, Glyph[]>;
export const KEY_PX = 32;
/** The area searched for each letter: a bit more than a key, since legends can sit right at its edge. */
const CELL = 40;

interface Blob {
  x: number;
  y: number;
  w: number;
  h: number;
}
type Nearest = (x: number, y: number, maxD: number) => number;
/** Leftover offsets (pixels) at matched keys, smoothed over neighbours. */
type Bend = { k: Pt; d: Pt }[];
interface Fit {
  h: Homography;
  bend: Bend;
  matched: number;
  weight: number;
  blobs: Blob[];
  nearest: Nearest;
}

const UNIT: { k: string; p: Pt; letter: boolean }[] = Object.entries(LAYOUT)
  .filter(([k]) => k !== ' ' && k !== '\\')
  .map(([k, p]) => ({ k, p, letter: /[a-z]/.test(k) }));
const LETTERS = UNIT.filter((u) => u.letter);
const SEED_KEYS = UNIT.filter(({ p: [x, y] }) => y < 3 && x >= 2 && x <= 10).map((u) => u.p);
export const SHOWN_KEYS = [...'qwertyuiopasdfghjkl;zxcvbnm,./'];

// ---------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------

function integral(g: ArrayLike<number>, w: number, h: number): Float64Array {
  const s = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += g[y * w + x];
      s[(y + 1) * (w + 1) + x + 1] = s[y * (w + 1) + x + 1] + row;
    }
  }
  return s;
}

/** Connected areas brighter (sign 1) or darker (sign -1) than their surroundings. */
function findBlobs(g: ArrayLike<number>, sum: Float64Array, w: number, h: number, r: number, sign: number, margin: number, kind: 'cap' | 'letter'): Blob[] {
  const mask = new Uint8Array(w * h);
  const W = w + 1;
  for (let y = 0; y < h; y++) {
    const ya = Math.max(0, y - r);
    const yb = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const xa = Math.max(0, x - r);
      const xb = Math.min(w, x + r + 1);
      const mean = (sum[yb * W + xb] - sum[yb * W + xa] - sum[ya * W + xb] + sum[ya * W + xa]) / ((yb - ya) * (xb - xa));
      if (sign * (g[y * w + x] - mean) > margin) mask[y * w + x] = 1;
    }
  }
  const [minW, minH, maxW, maxH, fill] = kind === 'cap' ? [w / 110, w / 180, w / 9, w / 9, 0.35] : [2, w / 220, w / 26, w / 26, 0.15];
  const stack = new Int32Array(w * h);
  const out: Blob[] = [];
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] !== 1) continue;
    let n = 0;
    let area = 0;
    let xa = w, xb = 0, ya = h, yb = 0;
    stack[n++] = i;
    mask[i] = 2;
    while (n) {
      const p = stack[--n];
      const x = p % w;
      const y = (p / w) | 0;
      area++;
      if (x < xa) xa = x;
      if (x > xb) xb = x;
      if (y < ya) ya = y;
      if (y > yb) yb = y;
      if (x > 0 && mask[p - 1] === 1) (mask[p - 1] = 2), (stack[n++] = p - 1);
      if (x < w - 1 && mask[p + 1] === 1) (mask[p + 1] = 2), (stack[n++] = p + 1);
      if (y > 0 && mask[p - w] === 1) (mask[p - w] = 2), (stack[n++] = p - w);
      if (y < h - 1 && mask[p + w] === 1) (mask[p + w] = 2), (stack[n++] = p + w);
    }
    const bw = xb - xa + 1;
    const bh = yb - ya + 1;
    if (bw < minW || bh < minH || bw > maxW || bh > maxH || area < bw * bh * fill || bw / bh > 3.2 || bh / bw > (kind === 'cap' ? 2 : 6)) continue;
    out.push({ x: (xa + xb) / 2, y: (ya + yb) / 2, w: bw, h: bh });
  }
  return out;
}

/** The biggest group of similar-sized shapes. Letters vary in width (I, W), so only their height counts. */
function mainGroup(blobs: Blob[], spread: number, kind: 'cap' | 'letter'): Blob[] {
  let best: Blob[] = [];
  const like = (a: number, b: number) => a > b / spread && a < b * spread;
  for (const b of blobs.length > 400 ? blobs.filter((_, i) => i % 3 === 0) : blobs) {
    const g = blobs.filter((c) => like(c.h, b.h) && (kind === 'letter' || like(c.w, b.w)));
    if (g.length > best.length) best = g;
  }
  return best;
}

/** Nearest-shape lookup; maxD must be at most `cell`. */
function makeIndex(blobs: Blob[], cell: number): Nearest {
  const m = new Map<number, number[]>();
  const id = (x: number, y: number) => Math.floor(x / cell) * 4096 + Math.floor(y / cell);
  blobs.forEach((b, i) => {
    const k = id(b.x, b.y);
    const a = m.get(k);
    if (a) a.push(i);
    else m.set(k, [i]);
  });
  return (x, y, maxD) => {
    let best = -1;
    let bd = maxD * maxD;
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const i of m.get(id(x + dx * cell, y + dy * cell)) ?? []) {
          const d = (blobs[i].x - x) ** 2 + (blobs[i].y - y) ** 2;
          if (d < bd) (bd = d), (best = i);
        }
    return best;
  };
}

// ---------------------------------------------------------------------------
// Grid
// ---------------------------------------------------------------------------

/** The picture-space size of one key: right and down vectors. */
function axes(h: Homography, [x, y]: Pt): [Pt, Pt] {
  const a = applyH(h, [x - 0.5, y]);
  const b = applyH(h, [x + 0.5, y]);
  const c = applyH(h, [x, y - 0.5]);
  const d = applyH(h, [x, y + 0.5]);
  return [[b[0] - a[0], b[1] - a[1]], [d[0] - c[0], d[1] - c[1]]];
}
const pitchAt = (h: Homography, p: Pt): number => {
  const [r, d] = axes(h, p);
  return Math.min(Math.hypot(...r), Math.hypot(...d));
};

/** Could a camera really see a keyboard like this? Rejects squashed, sheared, mirrored or wildly tapering fits. */
export function plausible(h: Homography, w: number, height: number): boolean {
  let small = Infinity;
  let big = 0;
  let inside = 0;
  for (const { p } of LETTERS) {
    const [r, d] = axes(h, p);
    const rl = Math.hypot(...r);
    const dl = Math.hypot(...d);
    const turn = (r[0] * d[1] - r[1] * d[0]) / (rl * dl);
    if (!(turn > 0.7) || dl / rl < 0.28 || dl / rl > 2) return false;
    small = Math.min(small, rl);
    big = Math.max(big, rl);
    const [x, y] = applyH(h, p);
    if (x > 0 && y > 0 && x < w && y < height) inside++;
  }
  return small > w / 130 && big < w / 8 && big < small * 2.6 && inside >= 20;
}

/** Fit in unit-scale coordinates (pixels make the equations badly conditioned). */
export function fitPixels(pairs: [Pt, Pt][], scale: number): Homography | null {
  const h = fitHomography(pairs.map(([a, b]) => [[a[0] / 10, a[1] / 10], [b[0] / scale, b[1] / scale]]));
  if (!h) return null;
  return [(h[0] * scale) / 10, (h[1] * scale) / 10, h[2] * scale, (h[3] * scale) / 10, (h[4] * scale) / 10, h[5] * scale, h[6] / 10, h[7] / 10];
}

function bendAt(bend: Bend, [x, y]: Pt): Pt {
  let sx = 0, sy = 0, sw = 0.4; // the constant pulls towards "no bend" where there's little evidence
  for (const { k, d } of bend) {
    const r = ((k[0] - x) ** 2 + (k[1] - y) ** 2) / 4;
    if (r > 6) continue;
    const w = Math.exp(-r);
    sx += w * d[0];
    sy += w * d[1];
    sw += w;
  }
  return [sx / sw, sy / sw];
}
const locate = (h: Homography, bend: Bend, p: Pt): Pt => {
  const a = applyH(h, p);
  const b = bendAt(bend, p);
  return [a[0] + b[0], a[1] + b[1]];
};

/** Repeatedly match keys to shapes and refit, reaching further from `from` each round. */
function grow(h: Homography, from: Pt, reaches: number[], tol: number, blobs: Blob[], nearest: Nearest, w: number): Fit | null {
  let H = h;
  let bend: Bend = [];
  let pairs: { u: (typeof UNIT)[number]; at: Pt }[] = [];
  for (const reach of reaches) {
    pairs = [];
    for (const u of UNIT) {
      if (Math.abs(u.p[0] - from[0]) > reach) continue;
      const [px, py] = locate(H, bend, u.p);
      const i = nearest(px, py, Math.min(w / 20, pitchAt(H, u.p) * tol));
      if (i >= 0) pairs.push({ u, at: [blobs[i].x, blobs[i].y] });
    }
    if (pairs.length < 8 || pairs.length < 0.45 * UNIT.filter((u) => Math.abs(u.p[0] - from[0]) <= reach).length) return null;
    const next = fitPixels(pairs.map(({ u, at }) => [u.p, at]), w);
    if (!next) return null;
    H = next;
    bend = pairs.map(({ u, at }) => {
      const p = applyH(H, u.p);
      return { k: u.p, d: [at[0] - p[0], at[1] - p[1]] };
    });
  }
  return { h: H, bend, matched: pairs.length, weight: pairs.reduce((s, { u }) => s + (u.letter ? 1 : 0.5), 0), blobs, nearest };
}

const OUTWARD = [3, 4, 5, 6.5, 8, 20, 20, 20];
const keyShift = (a: Homography, b: Homography) => {
  const p = applyH(a, LAYOUT.g);
  const q = applyH(b, LAYOUT.g);
  const r = applyH(b, LAYOUT.t);
  const s = applyH(a, LAYOUT.t);
  return Math.max(Math.hypot(p[0] - q[0], p[1] - q[1]), Math.hypot(r[0] - s[0], r[1] - s[1])) / pitchAt(a, LAYOUT.g);
};

function distinct(fits: Fit[], max: number): Fit[] {
  const out: Fit[] = [];
  for (const f of fits.sort((a, b) => b.weight - a.weight)) {
    if (out.length >= max) break;
    if (!out.some((o) => keyShift(o.h, f.h) < 0.4)) out.push(f);
  }
  return out;
}

/** Distinct good fits for one set of shapes. */
function fitLayout(blobs: Blob[], w: number, h: number): Fit[] {
  const nearest = makeIndex(blobs, w / 20);
  const cx = blobs.reduce((s, b) => s + b.x, 0) / blobs.length;
  const cy = blobs.reduce((s, b) => s + b.y, 0) / blobs.length;
  const seeds = [...blobs].sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy)).slice(0, 16);

  // Guesses: seed shape = some key, its side neighbour = the next key, a shape in the next row = a key below.
  const guesses: { h: Homography; key: Pt; n: number }[] = [];
  for (const s of seeds) {
    const near = blobs
      .filter((b) => b !== s && Math.hypot(b.x - s.x, b.y - s.y) < w / 8)
      .sort((a, b) => Math.hypot(a.x - s.x, a.y - s.y) - Math.hypot(b.x - s.x, b.y - s.y))
      .slice(0, 10);
    for (const side of near.filter((b) => Math.abs(b.y - s.y) < Math.abs(b.x - s.x) * 0.7).slice(0, 4)) {
      const vx = side.x - s.x;
      const vy = side.y - s.y;
      const len = Math.hypot(vx, vy);
      if (len < w / 130) continue;
      for (const below of near) {
        const dx = below.x - s.x;
        const dy = below.y - s.y;
        const cross = vx * dy - vy * dx; // > 0: the next row, for a picture that isn't mirrored
        if (below === side || cross < len * len * 0.28 || cross > len * len * 2) continue;
        for (const key of SEED_KEYS)
          for (const { p: target } of UNIT) {
            const ox = target[0] - key[0];
            if (target[1] !== key[1] + 1 || Math.abs(ox) > 0.8) continue;
            const ux = dx - ox * vx;
            const uy = dy - ox * vy;
            const H: Homography = [vx, ux, s.x - key[0] * vx - key[1] * ux, vy, uy, s.y - key[0] * vy - key[1] * uy, 0, 0];
            let n = 0;
            const tol = Math.min(len, Math.hypot(ux, uy)) * 0.25;
            for (const { p } of UNIT) {
              if (Math.abs(p[0] - key[0]) > 3 || Math.abs(p[1] - key[1]) > 2) continue;
              if (nearest(H[0] * p[0] + H[1] * p[1] + H[2], H[3] * p[0] + H[4] * p[1] + H[5], tol) >= 0) n++;
            }
            if (n >= 8) guesses.push({ h: H, key, n });
          }
      }
    }
  }
  guesses.sort((a, b) => b.n - a.n);
  const fits: Fit[] = [];
  const seen = new Set<string>(); // different seeds often lead to the same placement
  const left = { true: 28, false: 28 }; // guesses to follow up, each way up
  for (const g of guesses) {
    const up = g.h[4] < 0 ? 'true' : 'false';
    if (!left[up]) continue;
    const step = Math.hypot(g.h[0], g.h[3]) * 0.6;
    const id = [LAYOUT.g, LAYOUT.t].flatMap((k) => applyH(g.h, k)).map((v) => Math.round(v / step)).join();
    if (seen.has(id)) continue;
    seen.add(id);
    left[up]--;
    const f = grow(g.h, g.key, OUTWARD, 0.3, blobs, nearest, w);
    if (f && f.matched >= 16 && plausible(f.h, w, h)) fits.push(f);
  }
  return distinct(fits, 6);
}

// ---------------------------------------------------------------------------
// Letters
// ---------------------------------------------------------------------------

const ALPHABET = [...'qwertyuiopasdfghjklzxcvbnm'];
const SHUFFLES = [0, 5, 11, 17]; // 0 = the right letters

/**
 * How well the picture under the letter keys matches the letters, minus how well
 * it matches the same letters shuffled (so plain texture scores ~0). Legends sit
 * in the same spot on every key, so the match maps of all keys are averaged
 * before looking for the best spot.
 */
function readLetters(g: ArrayLike<number>, w: number, h: number, H: Homography, bend: Bend, glyphs: Glyphs): number {
  const cells: { k: string; cell: Float32Array }[] = [];
  for (const { k, p } of LETTERS) {
    const cell = new Float32Array(CELL * CELL);
    const [bx, by] = bendAt(bend, p);
    let off = 0;
    for (let y = 0; y < CELL; y++)
      for (let x = 0; x < CELL; x++) {
        const q = applyH(H, [p[0] + (x + 0.5 - CELL / 2) / KEY_PX, p[1] + (y + 0.5 - CELL / 2) / KEY_PX]);
        const px = q[0] + bx;
        const py = q[1] + by;
        const ix = Math.floor(px);
        const iy = Math.floor(py);
        if (ix < 0 || iy < 0 || ix >= w - 1 || iy >= h - 1) {
          off++;
          continue;
        }
        const fx = px - ix;
        const fy = py - iy;
        const i = iy * w + ix;
        cell[y * CELL + x] = (g[i] * (1 - fx) + g[i + 1] * fx) * (1 - fy) + (g[i + w] * (1 - fx) + g[i + w + 1] * fx) * fy;
      }
    if (off <= 80) cells.push({ k, cell });
  }
  if (cells.length < 18) return 0;

  // Keep only what differs from key to key: the caps' shared outline would drown the letters.
  const area = CELL * CELL;
  for (const { cell } of cells) {
    const m = cell.reduce((x, v) => x + v, 0) / area;
    for (let i = 0; i < area; i++) cell[i] -= m;
  }
  const shared = new Float32Array(area);
  for (const { cell } of cells) for (let i = 0; i < area; i++) shared[i] += cell[i] / cells.length;
  for (const { cell } of cells) {
    let sq = 0;
    for (let i = 0; i < area; i++) sq += (cell[i] -= shared[i]) ** 2;
    const sd = Math.sqrt(sq / area) + 1.5; // the constant mutes flat, noisy keys
    for (let i = 0; i < area; i++) cell[i] = Math.max(-3, Math.min(3, cell[i] / sd)) / CELL;
  }

  let best = -1;
  const COLS = CELL / 2;
  for (let size = 0; size < glyphs.a.length; size++) {
    const rows = Math.floor((CELL - glyphs.a[size].h) / 2) + 1;
    // Legends are centred on some keyboards and left-aligned on others.
    const centred = SHUFFLES.map(() => new Float32Array(rows * COLS));
    const left = SHUFFLES.map(() => new Float32Array(rows * COLS));
    for (const { k, cell } of cells)
      for (let si = 0; si < SHUFFLES.length; si++) {
        const t = glyphs[ALPHABET[(ALPHABET.indexOf(k) + SHUFFLES[si]) % 26]][size];
        const half = Math.round(t.w / 4); // in steps of 2 px
        for (let oy = 0; oy < rows; oy++)
          for (let o = 0; 2 * o + t.w <= CELL; o++) {
            let dot = 0;
            for (let y = 0; y < t.h; y++) {
              const row = (oy * 2 + y) * CELL + 2 * o;
              const tr = y * t.w;
              for (let x = 0; x < t.w; x++) dot += cell[row + x] * t.data[tr + x];
            }
            left[si][oy * COLS + o] += dot;
            if (o + half < COLS) centred[si][oy * COLS + o + half] += dot;
          }
      }
    for (const maps of [centred, left])
      for (const sign of [1, -1]) {
        const peak = maps.map((m) => m.reduce((x, v) => Math.max(x, sign * v), 0) / cells.length);
        best = Math.max(best, peak[0] - (peak[1] + peak[2] + peak[3]) / 3);
      }
  }
  return best;
}

/**
 * Is the space bar where this fit says it is? A space bar is smooth in the middle
 * with separate keys either side (bare desk is smooth all the way along).
 * 1 = clearly below the letters, -1 = clearly above them (upside down), 0 = can't tell.
 */
function spaceBar(g: ArrayLike<number>, w: number, h: number, H: Homography): number {
  const rough = (y: number, x0: number, x1: number) => {
    const vals: number[] = [];
    for (let x = x0; x <= x1; x += 0.05) {
      let s = 0;
      let n = 0;
      for (const dy of [-0.2, -0.1, 0, 0.1, 0.2]) {
        const [px, py] = applyH(H, [x, y + dy]);
        const ix = Math.round(px);
        const iy = Math.round(py);
        if (ix < 0 || iy < 0 || ix >= w || iy >= h) continue;
        s += g[iy * w + ix];
        n++;
      }
      if (n) vals.push(s / n);
    }
    if (vals.length < (x1 - x0) * 14) return null; // mostly outside the picture
    let d = 0;
    for (let i = 4; i < vals.length; i++) d += Math.abs(vals[i] - vals[i - 4]);
    return d / vals.length;
  };
  const keys = rough(2, 1.5, 10);
  if (!keys) return 0;
  const bar = (y: number) => {
    const middle = rough(y, 4.3, 8.3);
    const ends = Math.max(rough(y, -0.3, 3.2) ?? 0, rough(y, 9.3, 12.5) ?? 0);
    return middle === null ? 0 : Math.max(0, 1 - middle / (keys + 0.3)) * Math.min(1, (1.6 * ends) / keys);
  };
  return bar(4) - bar(-1);
}

// ---------------------------------------------------------------------------
// Putting it together
// ---------------------------------------------------------------------------

/** h applied to (sx*x + dx, sy*y + dy). */
function relabel(h: Homography, sx: number, dx: number, sy: number, dy: number): Homography {
  const k = h[6] * dx + h[7] * dy + 1;
  return [h[0] * sx, h[1] * sy, h[0] * dx + h[1] * dy + h[2], h[3] * sx, h[4] * sy, h[3] * dx + h[4] * dy + h[5], h[6] * sx, h[7] * sy].map((v) => v / k);
}

const toPlacement = (f: Fit, read: number): Placement => ({
  h: f.h,
  keys: Object.fromEntries(SHOWN_KEYS.map((k) => [k, locate(f.h, f.bend, LAYOUT[k])])),
  matched: f.matched,
  read,
});

/** Every set of shapes worth trying, across channels (e.g. brightness, whiteness). */
function* shapeSets(channels: ArrayLike<number>[], w: number, h: number): Generator<Blob[]> {
  for (const g of channels) {
    const sum = integral(g, w, h);
    for (const sign of [1, -1]) {
      for (const r of [w / 70, w / 42, w / 24])
        for (const margin of [1.5, 7]) {
          const blobs = findBlobs(g, sum, w, h, Math.round(r), sign, margin, 'cap');
          const a = mainGroup(blobs, 1.45, 'cap');
          const b = mainGroup(blobs, 2, 'cap'); // steep angles, where far keys look half the size
          if (a.length >= 18) yield a;
          if (b.length >= 18 && b.length > a.length * 1.15) yield b;
        }
      for (const margin of [9, 20]) {
        const a = mainGroup(findBlobs(g, sum, w, h, Math.round(w / 80), sign, margin, 'letter'), 1.5, 'letter');
        if (a.length >= 18) yield a;
      }
    }
  }
}

export function detectKeyboard(channels: ArrayLike<number>[], w: number, h: number, glyphs: Glyphs | null): KeyboardDetection | null {
  const pool: Fit[] = [];
  for (const blobs of shapeSets(channels, w, h)) pool.push(...fitLayout(blobs, w, h));
  if (!pool.length) return null;

  // The same grid with its labels moved by a key or a row, or turned upside down.
  const base = distinct(pool, 8);
  const moved: Fit[] = [];
  for (const f of base)
    for (const s of [1, -1])
      for (const row of [-1, 0, 1])
        for (const col of [-2, -1, 0, 1, 2]) {
          if (s === 1 && row === 0 && col === 0) continue;
          const start = relabel(f.h, s, (s === 1 ? 0 : 12.75) + col + row * 0.4, s, (s === 1 ? 0 : 4) + row);
          const m = plausible(start, w, h) ? grow(start, LAYOUT.g, [4, 7, 20, 20], 0.4, f.blobs, f.nearest, w) : null;
          if (m && m.matched >= 14 && plausible(m.h, w, h)) moved.push(m);
        }

  const all = distinct([...base, ...moved], 60).map((f) => {
    const read = glyphs ? Math.max(...channels.map((g) => readLetters(g, w, h, f.h, f.bend, glyphs))) : 0;
    const space = Math.max(-1, Math.min(1, spaceBar(channels[0], w, h, f.h)));
    return { f, read, score: f.weight / 36 + 25 * Math.max(0, read) + 0.15 * space };
  });
  all.sort((a, b) => b.score - a.score);
  const top = all[0];
  const up = (f: Fit) => applyH(f.h, [6, 3])[1] < applyH(f.h, [6, 1])[1];
  const other = all.find((c) => up(c.f) !== up(top.f));
  const clear = (x: number, from: number, to: number) => Math.min(1, Math.max(0, (x - from) / (to - from)));
  const lead = top.score - (all[1]?.score ?? 0);
  return {
    ...toPlacement(top.f, top.read),
    confidence: clear(top.f.weight, 12, 26) * (0.2 + 0.8 * clear(lead, 0.05, 0.5)),
    flipped: other ? toPlacement(other.f, other.read) : null,
  };
}

/**
 * Snap a roughly placed layout onto the keys near it (after the user drags it).
 * Returns null when the keys there are too unclear, or it would jump to other keys.
 */
export function snapToKeys(channels: ArrayLike<number>[], w: number, h: number, start: Homography): Placement | null {
  if (!plausible(start, w, h)) return null;
  let best: Fit | null = null;
  for (const blobs of shapeSets(channels, w, h)) {
    const f = grow(start, LAYOUT.g, [20, 20, 20, 20, 20], 0.4, blobs, makeIndex(blobs, w / 20), w);
    if (!f || f.weight < 20 || (best && best.weight >= f.weight) || !plausible(f.h, w, h)) continue;
    const moved = LETTERS.map(({ p }) => {
      const a = applyH(start, p);
      const b = locate(f.h, f.bend, p);
      return Math.hypot(a[0] - b[0], a[1] - b[1]) / pitchAt(start, p);
    });
    if (Math.max(...moved) < 0.75) best = f;
  }
  return best && toPlacement(best, 0);
}
