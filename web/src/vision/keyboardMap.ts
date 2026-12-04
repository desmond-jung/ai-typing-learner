// Where each key is in the camera image.
//
// Calibration measures fingertip positions at known key presses. Because keys
// sit on a regular staggered grid, a projective transform (homography) from
// standard keyboard-layout coordinates to image coordinates can be fitted from
// a handful of measured keys, which then predicts every key's position.
//
// Image coordinates here are the raw (un-mirrored) MediaPipe normalized
// coordinates with x multiplied by the frame aspect ratio, so distances are
// isotropic.

export type Pt = [number, number];

/** Standard staggered QWERTY layout, in key units (x = column, y = row). */
const ROWS: [string, number, number][] = [
  ['`1234567890-=', 0, 0],
  ["qwertyuiop[]\\", 1.5, 1],
  ["asdfghjkl;'", 1.75, 2],
  ['zxcvbnm,./', 2.25, 3],
];
export const LAYOUT: Record<string, Pt> = { ' ': [6.75, 4] };
for (const [keys, x0, y] of ROWS) [...keys].forEach((k, i) => (LAYOUT[k] = [x0 + i, y]));

const SHIFTED: Record<string, string> = {
  '~': '`', '!': '1', '@': '2', '#': '3', $: '4', '%': '5', '^': '6', '&': '7', '*': '8', '(': '9', ')': '0',
  _: '-', '+': '=', '{': '[', '}': ']', '|': '\\', ':': ';', '"': "'", '<': ',', '>': '.', '?': '/',
};
/** The physical key a character is typed on (lowercase / unshifted). */
export const baseKey = (c: string) => SHIFTED[c] ?? c.toLowerCase();

export type Homography = number[]; // 8 params, h22 = 1

export function applyH(h: Homography, [x, y]: Pt): Pt {
  const w = h[6] * x + h[7] * y + 1;
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
}

/** Solve A x = b (n×n) by Gaussian elimination with partial pivoting. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/** Least-squares homography from >= 4 point pairs (layout -> image). */
export function fitHomography(pairs: [Pt, Pt][]): Homography | null {
  if (pairs.length < 4) return null;
  const AtA = Array.from({ length: 8 }, () => new Array(8).fill(0));
  const Atb = new Array(8).fill(0);
  const add = (row: number[], rhs: number) => {
    for (let i = 0; i < 8; i++) {
      Atb[i] += row[i] * rhs;
      for (let j = 0; j < 8; j++) AtA[i][j] += row[i] * row[j];
    }
  };
  for (const [[x, y], [u, v]] of pairs) {
    add([x, y, 1, 0, 0, 0, -x * u, -y * u], u);
    add([0, 0, 0, x, y, 1, -x * v, -y * v], v);
  }
  return solve(AtA, Atb);
}

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export interface KeyboardMap {
  h: Homography;
  /** Measured key centres (from calibration). */
  measured: Record<string, Pt>;
  /** Approximate distance between neighbouring keys in image units. */
  keyPitch: number;
  /** Median fit error in key widths (how well the grid matches the measurements). */
  errorKeys: number;
  aspect: number;
  /**
   * Added to every position. A map made from a picture marks the keycaps, but tracked
   * fingertips sit a little above them, so they appear shifted; learned from typing.
   */
  offset?: Pt;
}

/**
 * Fits the keyboard grid to measured key positions, dropping outliers (a
 * press where the wrong finger was used, a tracking glitch) and refitting.
 */
export function buildKeyboardMap(measured: Record<string, Pt>, aspect: number): KeyboardMap | null {
  let keys = Object.keys(measured).filter((k) => LAYOUT[k]);
  let h: Homography | null = null;
  for (let pass = 0; pass < 2; pass++) {
    h = fitHomography(keys.map((k) => [LAYOUT[k], measured[k]]));
    if (!h) return null;
    const res = keys.map((k) => dist(applyH(h!, LAYOUT[k]), measured[k]));
    const cut = Math.max(median(res) * 2.5, 1e-3);
    const kept = keys.filter((_, i) => res[i] <= cut);
    if (kept.length === keys.length || kept.length < 6) break;
    keys = kept;
  }
  if (!h) return null;
  const keyPitch = dist(applyH(h, LAYOUT.f), applyH(h, LAYOUT.g));
  const errorKeys = median(keys.map((k) => dist(applyH(h!, LAYOUT[k]), measured[k]))) / (keyPitch || 1);
  return { h, measured, keyPitch, errorKeys, aspect };
}

/** Predicted image position of the key a character is typed on. */
export function keyPosition(map: KeyboardMap, char: string): Pt | null {
  const k = baseKey(char);
  const p = map.measured[k] ?? (LAYOUT[k] ? applyH(map.h, LAYOUT[k]) : null);
  return p && map.offset ? [p[0] + map.offset[0], p[1] + map.offset[1]] : p;
}

/** A keyboard map from a layout placed on a picture (pixels, `height` tall; `aspect` = width / height).
 * `keys` are the exact key positions, which follow lens bend that `h` alone can't. */
export function mapFromPicture(h: Homography, keys: Record<string, Pt>, height: number, aspect: number): KeyboardMap {
  const scaled: Homography = [h[0] / height, h[1] / height, h[2] / height, h[3] / height, h[4] / height, h[5] / height, h[6], h[7]];
  const measured = Object.fromEntries(Object.entries(keys).map(([k, [x, y]]): [string, Pt] => [k, [x / height, y / height]]));
  return { h: scaled, measured, keyPitch: dist(applyH(scaled, LAYOUT.f), applyH(scaled, LAYOUT.g)), errorKeys: 0, aspect, offset: [0, 0] };
}

/** Axis-aligned crop of the keyboard in the camera frame (fractions of width / height, 0–1).
 * Pads enough to keep resting hands in view without the rest of the desk. */
export function keyboardCrop(map: KeyboardMap, padKeys = 1.4): { x: number; y: number; w: number; h: number } {
  const box: Pt[] = [
    [-0.6 - padKeys, -0.6 - padKeys],
    [14.6 + padKeys, -0.6 - padKeys],
    [14.6 + padKeys, 4.6 + padKeys],
    [-0.6 - padKeys, 4.6 + padKeys],
  ];
  const pts: Pt[] = box.map((p) => applyH(map.h, p));
  for (const k of Object.keys(LAYOUT)) {
    const p = keyPosition(map, k);
    if (p) pts.push(p);
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [ix, iy] of pts) {
    const x = ix / map.aspect;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, iy);
    maxY = Math.max(maxY, iy);
  }
  const pad = 0.03;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(1, maxX + pad);
  maxY = Math.min(1, maxY + pad);
  return { x: minX, y: minY, w: Math.max(0.08, maxX - minX), h: Math.max(0.08, maxY - minY) };
}
