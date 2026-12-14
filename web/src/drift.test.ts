import { describe, expect, it } from 'vitest';
import { judge, matchParts, takeLook } from './vision/drift';
import { applyH, LAYOUT, mapFromPicture, type Homography } from './vision/keyboardMap';
import { shouldFlag } from './vision/useDriftCheck';

const W = 640;
const H = 360;
const KEY = 34;
const at = (dx: number, dy: number): Homography => [KEY, 2, 80 + dx * KEY, -1, KEY, 110 + dy * KEY, 0, 0];
const keys = Object.fromEntries(Object.entries(LAYOUT).map(([k, p]) => [k, applyH(at(0, 0), p)]));
const map = mapFromPicture(at(0, 0), keys, H, W / H);

/** Dark keys with a different mark on each, on a light board, with noise. */
function picture(dx = 0, dy = 0, light = 1, keyboard = true): Float32Array {
  const g = new Float32Array(W * H).fill(140);
  if (keyboard)
    for (const [k, [x, y]] of Object.entries(LAYOUT))
      for (let v = -0.5; v < 0.5; v += 0.02)
        for (let u = -0.5; u < 0.5; u += 0.02) {
          const [px, py] = applyH(at(dx, dy), [x + u, y + v]).map(Math.round);
          const code = k.charCodeAt(0);
          const mark = Math.abs(u) < 0.25 && Math.abs(v) < 0.25 && (code >> (((u > 0 ? 1 : 0) + (v > 0 ? 2 : 0)) as number)) & 1;
          if (px >= 0 && py >= 0 && px < W && py < H) g[py * W + px] = Math.abs(u) < 0.42 && Math.abs(v) < 0.42 ? (mark ? 200 : 50) : 170;
        }
  let seed = 11;
  return g.map((v, i) => v * light * (0.7 + (0.6 * (i % W)) / W) + ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 14);
}
const look = takeLook(picture(), W, H, map);
const check = (p: Float32Array, hidden?: Parameters<typeof matchParts>[5]) => judge(matchParts(look, p, W, H, map, hidden));

describe('noticing that the camera or keyboard moved', () => {
  it('stays quiet when nothing moved, whatever the light', () => {
    for (const light of [0.5, 1, 1.3]) expect(check(picture(0, 0, light))).toBe('ok');
    expect(check(picture(0.1, 0))).not.toBe('moved');
  });
  it('notices half a key, exactly one key, and one row', () => {
    for (const [dx, dy] of [[0.5, 0], [1, 0], [-2, 0], [0, 1], [0, -0.5]]) expect(check(picture(dx, dy))).toBe('moved');
  });
  it('notices when the keyboard is gone', () => expect(check(picture(0, 0, 1, false))).toBe('lost'));
  it('looks around hands, and says nothing when they hide too much', () => {
    const p = picture(0.5, 0);
    expect(check(p, ([, y]) => y * H > 110 + 2 * KEY)).toBe('moved');
    expect(check(p, () => true)).toBe('unclear');
  });
});

describe('harder drift cases', () => {
  it('notices the keyboard is gone even with a hand still in the picture', () => {
    const hand = ([x, y]: [number, number]) => x * H > 500 && y * H > 200; // a hand on the mouse, bottom right
    expect(check(picture(0, 0, 1, false), hand)).toBe('lost');
  });
  it('notices a board pushed partly out of the picture', () => {
    expect(['moved', 'lost']).toContain(check(picture(-3, 0)));
  });
  it('stays calm about a darker or brighter room', () => {
    for (const light of [0.4, 1.5]) expect(check(picture(0, 0, light))).not.toBe('moved');
  });
  it('says nothing under hands covering the whole keyboard', () => {
    expect(check(picture(1, 0), () => true)).toBe('unclear');
  });
});

describe('when to raise the "moved" flag', () => {
  it('needs a few bad checks in a row, not one odd picture', () => {
    expect(shouldFlag(['moved'], false)).toBe(false);
    expect(shouldFlag(['moved', 'moved'], false)).toBe(false);
    expect(shouldFlag(['moved', 'lost', 'moved'], false)).toBe(true);
    expect(shouldFlag(['moved', 'ok', 'moved', 'moved'], false)).toBe(false);
  });
  it('after "It looks fine", only speaks up if the keyboard is plainly gone', () => {
    expect(shouldFlag(['moved', 'moved', 'moved', 'moved', 'moved', 'moved'], true)).toBe(false);
    expect(shouldFlag(['lost', 'lost', 'lost'], true)).toBe(false);
    expect(shouldFlag(['lost', 'lost', 'lost', 'lost', 'lost', 'lost'], true)).toBe(true);
  });
});
