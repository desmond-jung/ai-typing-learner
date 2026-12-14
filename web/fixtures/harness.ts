// Turns fixture pictures (real PNG stills, or drawn ones described in the manifest) into what
// the keyboard search works on, the same way the calibration screen does.

import { readFileSync } from 'node:fs';
import { applyH, LAYOUT, type Homography } from '../src/vision/keyboardMap';
import { readPng } from './png';

/** The calibration screen searches pictures this wide. */
export const WIDTH = 1280;

export interface Shot {
  w: number;
  h: number;
  /** Brightness, and the darkest of red/green/blue (as the app uses). */
  channels: Float32Array[];
}

export interface Synthetic {
  /** Layout (key units) -> picture pixels, in a 1280 x 720 picture. */
  board: Homography | null;
  /** Brightness multiplier, for a darker or brighter room. */
  light?: number;
}

export interface FixtureCase {
  id: string;
  notes?: string;
  /** A PNG next to the manifest, or a drawn picture. */
  file?: string;
  synthetic?: Synthetic;
  expect: {
    /** "either": no expectation, but if it is found, the other checks apply. */
    found: boolean | 'either';
    framing?: 'ok' | 'clipped' | 'small';
    minConfidence?: number;
    maxConfidence?: number;
  };
  /** Compare with another case's keyboard as calibrated: did it move? */
  drift?: { from: string; expect: 'ok' | 'moved' | 'lost' | 'unclear' | 'not-ok' };
}

/** Load a real picture, scaled to the search width. */
export function loadPicture(path: string): Shot {
  const { w, h, rgba } = readPng(readFileSync(path));
  const H = Math.round((WIDTH * h) / w);
  const gray = new Float32Array(WIDTH * H);
  const dark = new Float32Array(WIDTH * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < WIDTH; x++) {
      // nearest neighbour is plenty: stills are usually saved at 1280 already
      const i = (Math.min(h - 1, Math.floor((y * h) / H)) * w + Math.min(w - 1, Math.floor((x * w) / WIDTH))) * 4;
      gray[y * WIDTH + x] = 0.3 * rgba[i] + 0.59 * rgba[i + 1] + 0.11 * rgba[i + 2];
      dark[y * WIDTH + x] = Math.min(rgba[i], rgba[i + 1], rgba[i + 2]);
    }
  return { w: WIDTH, h: H, channels: [gray, dark] };
}

/** Dark keycaps with a different mark on each, on a light board, with noise. */
export function drawPicture({ board, light = 1 }: Synthetic): Shot {
  const W = WIDTH;
  const H = 720;
  const g = new Float32Array(W * H).fill(150);
  if (board) {
    const caps: [number, number, number, string][] = [];
    for (const [k, [x, y]] of Object.entries(LAYOUT)) if (k !== ' ' && k !== '\\') caps.push([x, y, 1, k]);
    caps.push([13.5, 0, 2, '⌫'], [0.25, 1, 1.5, '⇥'], [13.75, 1, 1.5, '\\'], [0.375, 2, 1.75, '⇪'], [13.375, 2, 2.25, '⏎'], [0.625, 3, 2.25, '⇧'], [13.125, 3, 2.75, '⇧']);
    caps.push([6.375, 4, 6.25, ' ']);
    for (const [cx, cy, cw, k] of caps)
      for (let v = -0.5; v < 0.5; v += 0.01)
        for (let u = -cw / 2; u < cw / 2; u += 0.01) {
          const [px, py] = applyH(board, [cx + u, cy + v]).map(Math.round);
          if (px < 0 || py < 0 || px >= W || py >= H) continue;
          const inCap = Math.abs(u) < cw / 2 - 0.09 && Math.abs(v) < 0.41;
          const code = k.charCodeAt(0);
          const mark = Math.abs(u) < 0.22 && Math.abs(v) < 0.22 && (code >> ((u > 0 ? 1 : 0) + (v > 0 ? 2 : 0))) & 1;
          g[py * W + px] = inCap ? (mark ? 190 : 45) : 170;
        }
  }
  let seed = 5;
  const gray = g.map((v) => v * light + ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 14);
  return { w: W, h: H, channels: [gray, gray] };
}
