import { describe, expect, it } from 'vitest';
import type { CalibrationProfile } from './tutorial/contracts';
import { KEY_POS } from './tutorial/content/keys';
import { HOME_KEYS } from './tutorial/content/finger-map';
import { toConfidence } from './tutorial/tracking/live-adapter';
import { FrameReader, fromOld, invert, measureHands, palmTilt, straightness, toOld } from './tutorial/tracking/reading';
import type { HandFrame } from './vision/fingerAttribution';
import { applyH, mapFromPicture, type Homography, type Pt } from './vision/keyboardMap';

// A camera looking down at a slightly turned keyboard; 1 key is about 0.05 of the picture's height.
const h: Homography = [0.05, -0.004, 0.45, 0.004, 0.05, 0.4, 0.002, 0.004];
const aspect = 16 / 9;
const map = mapFromPicture(h, {}, 1, aspect);

/** Both hands at home. `up` moves one fingertip, in keys; `tilt` and `flat` change the posture. */
function frame(t: number, { up = {}, tilt = 0, flat = false }: { up?: Record<string, Pt>; tilt?: number; flat?: boolean } = {}): HandFrame {
  const hand = (side: 'Left' | 'Right') => {
    const L = side[0] as 'L' | 'R';
    const at = (x: number, y: number, z: number): [number, number, number] => {
      const p = applyH(h, [x, y]);
      return [p[0] / aspect, p[1], z / aspect];
    };
    const mid = L === 'L' ? 3.2 : 9.3;
    const lm = Array.from({ length: 21 }, () => at(mid, 7, 0));
    const names = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;
    names.forEach((n, i) => {
      const [x0, y0] = KEY_POS[HOME_KEYS[`${L}-${n}`]];
      const x = x0 + (n === 'thumb' ? (L === 'L' ? -1 : 1) : 0);
      const [dx, dy] = up[`${L}-${n}`] ?? [0, 0];
      const b = 1 + i * 4;
      lm[b] = at(x, y0 + 3, -tilt);
      lm[b + 1] = at(x, y0 + 1.6, flat ? 0 : -0.06);
      lm[b + 2] = at(x, y0 + 0.6, flat ? 0 : -0.04);
      lm[b + 3] = at(x + dx, y0 + dy, 0);
    });
    return { side, lm, score: 0.95 };
  };
  return { t, hands: [hand('Left'), hand('Right')] };
}
const rest = Array.from({ length: 40 }, (_, i) => frame(i * 33));
const profile = { ...measureHands(rest, map, aspect)!, layoutId: 'full', cameraRegion: { x: 0, y: 0, w: 1, h: 1 }, createdAt: '' } as CalibrationProfile;

describe('reading frames', () => {
  it('turns picture positions back into keys', () => {
    const back = invert(h)!;
    for (const k of ['KeyQ', 'KeyP', 'KeyZ', 'Slash', 'Space']) {
      const p = applyH(back, applyH(h, KEY_POS[k]));
      expect(p[0]).toBeCloseTo(KEY_POS[k][0], 6);
      expect(p[1]).toBeCloseTo(KEY_POS[k][1], 6);
    }
  });
  it('sees the home position, and one finger lifting', () => {
    const r = new FrameReader(map, profile);
    rest.forEach((f) => r.read(f, aspect));
    const home = r.read(frame(1400), aspect);
    expect(home.fingers!['L-index']!.x).toBeCloseTo(KEY_POS.KeyF[0], 3);
    expect(home.posture.homeDriftMm).toBeLessThan(1);
    expect(home.status).toBe('ok');
    const up = r.read(frame(1433, { up: { 'L-index': [0, -0.7] } }), aspect);
    expect(up.fingers!['L-index']!.lift).toBeGreaterThan(0.5);
    expect(up.fingers!['L-middle']!.lift).toBeLessThan(0.1);
    expect(up.hands.left!.fingersDown).not.toContain('L-index');
  });
  it('compares posture with the learner’s own', () => {
    const r = new FrameReader(map, profile);
    const good = r.read(frame(0), aspect);
    expect(good.posture.wristFloatL).toBe(1);
    expect(good.hands.left!.curl).toBeGreaterThan(0.9);
    const sunk = r.read(frame(33, { tilt: 0.14 }), aspect);
    expect(sunk.posture.wristFloatL).toBeLessThan(0.5);
    const flat = r.read(frame(66, { flat: true }), aspect);
    expect(flat.hands.left!.curl).toBeLessThan(0.5);
    expect(straightness(frame(0, { flat: true }).hands[0].lm, aspect)).toBeGreaterThan(0.99);
    expect(palmTilt(frame(0).hands[0].lm, aspect)).toBeCloseTo(0);
  });
  it('never criticises posture it has no baseline for', () => {
    const f = new FrameReader(map, null).read(frame(0, { tilt: 0.2, flat: true }), aspect);
    expect([f.posture.wristFloatL, f.hands.left!.curl]).toEqual([1, 1]);
  });
  it('reports missing hands, and works without a keyboard map', () => {
    const f = new FrameReader(null, null).read({ t: 0, hands: [frame(0).hands[1]] }, aspect);
    expect(f.status).toBe('lost-left');
    expect(f.fingers).toBeUndefined();
  });
  it('translates finger names', () => {
    expect(fromOld('Left:index')).toBe('L-index');
    expect(toOld('R-pinky')).toBe('Right:pinky');
  });
  it('turns the tracker’s lead into a confidence', () => {
    const c = (lead: number, cal = true) => toConfidence({ finger: 'Left:index', confidence: lead, score: 1 }, cal);
    expect(c(0)).toBe(0.5);
    expect(c(0.5)).toBe(0.8);
    expect(c(1)).toBe(1);
    expect(c(1, false)).toBe(0.79);
  });
});
