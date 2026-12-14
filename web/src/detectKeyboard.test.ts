import { describe, expect, it } from 'vitest';
import { expectedFingers, type FingerName, type Hand } from './typing/fingerMap';
import type { Keystroke } from './typing/test';
import { learnOffset, shouldSwapHands } from './vision/calibration';
import { detectKeyboard, plausible, snapToKeys } from './vision/detectKeyboard';
import { attributeFinger, type HandFrame } from './vision/fingerAttribution';
import { applyH, keyPosition, LAYOUT, mapFromPicture, type Homography, type Pt } from './vision/keyboardMap';
import { placementFraming } from './vision/framing';
import { SURE_DETECTION } from './vision/readiness';

const W = 960;
const H = 540;

/** Draws a keyboard (dark caps, light gaps) through `h`, with mild noise. */
function draw(h: Homography): Float32Array {
  const caps: [number, number, number][] = []; // centre x, row, width
  for (const [k, [x, y]] of Object.entries(LAYOUT)) if (k !== ' ' && k !== '\\') caps.push([x, y, 1]);
  caps.push([13.5, 0, 2], [0.25, 1, 1.5], [13.75, 1, 1.5], [0.375, 2, 1.75], [13.375, 2, 2.25], [0.625, 3, 2.25], [13.125, 3, 2.75]);
  caps.push([0.125, 4, 1.25], [1.375, 4, 1.25], [2.625, 4, 1.25], [6.375, 4, 6.25], [10.1, 4, 1.25], [11.4, 4, 1.25], [12.6, 4, 1.25], [13.9, 4, 1.25]);
  const g = new Float32Array(W * H).fill(150);
  for (let x = -0.7; x < 14.8; x += 0.012)
    for (let y = -0.7; y < 4.7; y += 0.012) {
      const on = caps.some(([cx, cy, w]) => Math.abs(x - cx) < w / 2 - 0.09 && Math.abs(y - cy) < 0.41);
      const [px, py] = applyH(h, [x, y]).map(Math.round);
      if (px >= 0 && py >= 0 && px < W && py < H) g[py * W + px] = on ? 45 : 170;
    }
  let seed = 7;
  return g.map((v) => v + ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 16);
}
const worst = (a: Homography, b: Homography) =>
  Math.max(...[...'qpaz/lg'].map((k) => Math.hypot(applyH(a, LAYOUT[k])[0] - applyH(b, LAYOUT[k])[0], applyH(a, LAYOUT[k])[1] - applyH(b, LAYOUT[k])[1])));

const ABOVE: Homography = [44, 3, 150, 1, 43, 180, 0, 0.004];
const FACING: Homography = [-46, 2, 800, 1, -34, 370, 0, 0.03]; // webcam on the screen, looking back at the typist

// Drawing and searching whole pictures takes a few seconds on a busy machine.
describe('finding the keyboard in a picture', { timeout: 30000 }, () => {
  it('finds it the right way up, from above and from a webcam facing the typist', () => {
    for (const h of [ABOVE, FACING]) {
      const d = detectKeyboard([draw(h)], W, H, null)!;
      expect(d.matched).toBeGreaterThan(40); // no letters on these, so confidence stays low
      expect(worst(d.h, h)).toBeLessThan(6); // pixels; keys are about 40 wide
    }
  });

  it('is not sure of itself without letters to read, so the person is asked to check', () => {
    const d = detectKeyboard([draw(ABOVE)], W, H, null)!;
    expect(d.confidence).toBeLessThan(SURE_DETECTION);
  });

  it('never reports a board cut off at the edge as fully framed', () => {
    const cut: Homography = [44, 3, -90, 1, 43, 180, 0, 0.004]; // the left few keys are out of the picture
    const d = detectKeyboard([draw(cut)], W, H, null);
    if (d) expect(placementFraming(d.h, W, H).framing).toBe('clipped');
  });

  it('finds nothing in a picture without a keyboard', () => {
    expect(detectKeyboard([new Float32Array(W * H).map((_, i) => 100 + ((i * 7919) % 31))], W, H, null)).toBeNull();
  });

  it('snaps a roughly placed layout, but not onto the wrong keys', () => {
    const g = draw(ABOVE);
    const nudge = (dx: number): Homography => [ABOVE[0] * 1.01, ABOVE[1], ABOVE[2] + dx, ABOVE[3], ABOVE[4], ABOVE[5] + 8, 0, ABOVE[7]];
    expect(worst(snapToKeys([g], W, H, nudge(6))!.h, ABOVE)).toBeLessThan(5);
    expect(snapToKeys([new Float32Array(W * H).fill(90)], W, H, ABOVE)).toBeNull();
  });
});

describe('plausible placements', () => {
  it('rejects shapes no keyboard could have', () => {
    expect(plausible(ABOVE, W, H)).toBe(true);
    expect(plausible(FACING, W, H)).toBe(true);
    expect(plausible([44, 3, 150, 1, 4, 180, 0, 0], W, H)).toBe(false); // rows collapsed into one line
    expect(plausible([-44, 3, 700, 1, 43, 180, 0, 0], W, H)).toBe(false); // mirrored
    expect(plausible([44, 3, 900, 1, 43, 180, 0, 0], W, H)).toBe(false); // mostly off the picture
  });
});

describe('calibrating from a picture', () => {
  const aspect = W / H;
  const map = mapFromPicture(FACING, {}, H, aspect);

  it('places keys in camera coordinates and knows which hand is which', () => {
    const f = applyH(FACING, LAYOUT.f);
    expect(keyPosition(map, 'F')![0]).toBeCloseTo(f[0] / H);
    expect(shouldSwapHands(map, true)).toBe(false); // facing the typist, mirrored: already right
    expect(shouldSwapHands(mapFromPicture(ABOVE, {}, H, aspect), true)).toBe(true);
    expect(shouldSwapHands(mapFromPicture(ABOVE, {}, H, aspect), false)).toBe(false);
  });

  it('learns that fingertips appear above the keycaps, even with wrong fingers', () => {
    const TIP: Record<FingerName, number> = { thumb: 4, index: 8, middle: 12, ring: 16, pinky: 20 };
    const HOME: Record<Hand, Partial<Record<FingerName, string>>> = { Left: { pinky: 'a', ring: 's', middle: 'd', index: 'f' }, Right: { index: 'j', middle: 'k', ring: 'l', pinky: ';' } };
    const shift: Pt = [0.1 * map.keyPitch, -0.7 * map.keyPitch];
    const text = 'thequickbrownfoxjumpsoverthelazydogagain';
    const finger = (c: string) => (c === 'e' ? 'Left:index' : expectedFingers(c)[0]); // e always with the wrong finger
    const frames: HandFrame[] = [];
    const strokes: Keystroke[] = [];
    [...text].forEach((c, i) => {
      const t = 1000 + i * 300;
      strokes.push({ t, kind: 'char', word: 0, pos: i, expected: c, typed: c, correct: true });
      for (let dt = -150; dt < 150; dt += 33) {
        frames.push({
          t: t + dt,
          hands: (['Left', 'Right'] as Hand[]).map((side) => {
            const at = (k: string): [number, number, number] => {
              const p = keyPosition({ ...map, offset: shift }, k)!;
              return [p[0] / aspect, p[1], 0];
            };
            const lm = Array.from({ length: 21 }, () => at(side === 'Left' ? 'd' : 'k'));
            lm[0] = [lm[9][0], lm[9][1] - 0.3, 0];
            for (const [f, k] of Object.entries(HOME[side])) lm[TIP[f as FingerName]] = at(k);
            if (Math.abs(dt) < 70 && finger(c).startsWith(side)) lm[TIP[finger(c).split(':')[1] as FingerName]] = at(c);
            return { side, lm };
          }),
        });
      }
    });
    const learned = learnOffset(map, strokes, frames, aspect);
    expect(learned.offset![0] / map.keyPitch).toBeCloseTo(0.1, 1);
    expect(learned.offset![1] / map.keyPitch).toBeCloseTo(-0.7, 1);
    const right = (m: typeof map) => strokes.filter((s) => attributeFinger(frames, s.t, s.typed, aspect, m)?.finger === finger(s.typed)).length;
    expect(right(learned)).toBe(strokes.length);
    expect(learnOffset(map, strokes.slice(0, 10), frames, aspect)).toBe(map); // too little to go on
  });
});
