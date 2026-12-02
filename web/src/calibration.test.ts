import { describe, expect, it } from 'vitest';
import type { FingerId, FingerName, Hand } from './typing/fingerMap';
import { expectedFingers } from './typing/fingerMap';
import { buildCalibration, CAL_SEQUENCE, handsVisibleAt } from './vision/calibration';
import { attributeFinger, type HandFrame } from './vision/fingerAttribution';
import { applyH, baseKey, buildKeyboardMap, fitHomography, keyPosition, LAYOUT, type Pt } from './vision/keyboardMap';

// A camera view of the keyboard: layout (key units) -> image (aspect-corrected).
const TRUE_H = [0.07, 0.006, 0.2, -0.003, 0.06, 0.25, 0.01, 0.02];
const where = (k: string) => applyH(TRUE_H, LAYOUT[baseKey(k)]);
const ASPECT = 1;
const TIPS: Record<FingerName, number> = { thumb: 4, index: 8, middle: 12, ring: 16, pinky: 20 };
const HOME: Record<FingerId, string> = {
  'Left:pinky': 'a', 'Left:ring': 's', 'Left:middle': 'd', 'Left:index': 'f', 'Left:thumb': ' ',
  'Right:index': 'j', 'Right:middle': 'k', 'Right:ring': 'l', 'Right:pinky': ';', 'Right:thumb': ' ',
};

/** Hands resting on home row; `press` puts one fingertip on `key` (with a small dip) at the press time. */
function frame(t: number, press: { finger: FingerId; key: string } | null, swapLabels = false, sameMotionNeighbour = false): HandFrame {
  const hands = (['Left', 'Right'] as Hand[]).map((side) => {
    const lm: [number, number, number][] = Array.from({ length: 21 }, () => [0, 0, 0]);
    const homeX = where(side === 'Left' ? 'd' : 'k');
    lm[0] = [homeX[0], homeX[1] + 0.25, 0]; // wrist below the keyboard
    lm[9] = [homeX[0], homeX[1] + 0.1, 0]; // middle MCP
    for (const name of ['index', 'middle', 'ring', 'pinky', 'thumb'] as FingerName[]) {
      const f = `${side}:${name}` as FingerId;
      const p = where(HOME[f] === ' ' ? (side === 'Left' ? 'c' : 'm') : HOME[f]);
      lm[TIPS[name]] = [p[0], p[1], 0];
    }
    if (press && press.finger.startsWith(side)) {
      const name = press.finger.split(':')[1] as FingerName;
      const p = where(press.key);
      lm[TIPS[name]] = [p[0], p[1], 0.03];
      if (sameMotionNeighbour) {
        // A neighbouring finger lifts and moves more than the presser, but isn't on the key.
        const nb: FingerName = name === 'index' ? 'middle' : 'index';
        const q = lm[TIPS[nb]];
        lm[TIPS[nb]] = [q[0] + 0.03, q[1] - 0.04, 0.06];
      }
    }
    return { side: swapLabels ? (side === 'Left' ? 'Right' : 'Left') : side, lm };
  });
  return { t, hands };
}

function session(presses: { key: string; finger: FingerId; t: number }[], swapLabels = false, sameMotionNeighbour = false) {
  const frames: HandFrame[] = [];
  const end = presses.at(-1)!.t + 600;
  for (let t = presses[0].t - 600; t <= end; t += 33) {
    const p = presses.find((x) => t >= x.t - 60 && t <= x.t + 60);
    frames.push(frame(t, p ?? null, swapLabels, sameMotionNeighbour));
  }
  return frames;
}

describe('keyboard map', () => {
  it('maps keys to their base key and fits a homography exactly', () => {
    expect(baseKey('?')).toBe('/');
    expect(baseKey('A')).toBe('a');
    const keys = [...'qazwsxedcrfvujmik,'];
    const h = fitHomography(keys.map((k) => [LAYOUT[k], where(k)] as [Pt, Pt]))!;
    const p = applyH(h, LAYOUT.p);
    expect(p[0]).toBeCloseTo(where('p')[0], 6);
    expect(p[1]).toBeCloseTo(where('p')[1], 6);
  });

  it('predicts unmeasured keys and rejects an outlier', () => {
    const measured: Record<string, Pt> = {};
    for (const k of 'asdfjkl;qwopzx./') measured[k] = where(k);
    measured.q = [measured.q[0] + 0.2, measured.q[1]]; // a bad measurement
    const map = buildKeyboardMap(measured, ASPECT)!;
    expect(map.errorKeys).toBeLessThan(0.05);
    const g = keyPosition(map, 'g')!;
    expect(Math.hypot(g[0] - where('g')[0], g[1] - where('g')[1])).toBeLessThan(map.keyPitch * 0.1);
  });
});

describe('calibration', () => {
  const presses = CAL_SEQUENCE.map((key, i) => ({ key, finger: expectedFingers(key)[0], t: 1000 + i * 700 }));

  it('builds an accurate map from the calibration sequence', () => {
    const frames = session(presses);
    expect(handsVisibleAt(frames, presses[0].t)).toBe(true);
    const r = buildCalibration(presses, frames, ASPECT);
    expect(r.swapped).toBe(false);
    expect(r.calibration!.keys).toBe(CAL_SEQUENCE.length);
    expect(r.errorKeys!).toBeLessThan(0.1);
  });

  it('detects swapped Left/Right labels and still measures keys', () => {
    const r = buildCalibration(presses, session(presses, true), ASPECT);
    expect(r.swapped).toBe(true);
    expect(r.errorKeys!).toBeLessThan(0.1);
  });

  it('position beats motion when a neighbouring finger moves more than the presser', () => {
    // Home-row presses: the pressing finger is already on its key and barely moves.
    const map = buildCalibration(presses, session(presses), ASPECT).calibration!.map;
    const test = [
      { key: 'd', finger: 'Left:middle' as FingerId, t: 1000 },
      { key: 'f', finger: 'Left:index' as FingerId, t: 1700 },
      { key: 'j', finger: 'Right:index' as FingerId, t: 2400 },
      { key: 'k', finger: 'Right:middle' as FingerId, t: 3100 },
    ];
    const frames = session(test, false, true);
    const motionOnly = test.map((p) => attributeFinger(frames, p.t, p.key, ASPECT)?.finger);
    expect(motionOnly).not.toEqual(test.map((p) => p.finger)); // motion alone gets these wrong
    for (const p of test) expect(attributeFinger(frames, p.t, p.key, ASPECT, map)?.finger).toBe(p.finger);
  });

  it('still catches a wrong finger (e pressed with the left index)', () => {
    const map = buildCalibration(presses, session(presses), ASPECT).calibration!.map;
    const frames = session([{ key: 'e', finger: 'Left:index', t: 1000 }]);
    expect(attributeFinger(frames, 1000, 'e', ASPECT, map)?.finger).toBe('Left:index');
  });
});
