// Finger calibration: the user presses a sequence of keys with the finger the
// touch-typing chart assigns. Each press tells us where that key is in the
// camera image (where the instructed fingertip was at that moment). From
// those, a keyboard map is fitted that predicts every key's position, which
// makes finger attribution position-based instead of motion-only.
//
// It also detects a swapped Left/Right labelling (camera facing the other
// way), which would otherwise make every finger come out on the wrong hand.

import { expectedFingers, type FingerName, type Hand } from '../typing/fingerMap';
import { attributeFinger, framesBetween, tipPositionAt, type HandFrame } from './fingerAttribution';
import { buildKeyboardMap, type KeyboardMap, type Pt } from './keyboardMap';

/** Home row first (easiest), then the top and bottom rows. */
export const CAL_SEQUENCE = [...'fjdksla;ghrueiwoqptyvmc,x.z/bn'];

export interface CalSample {
  key: string;
  t: number;
}

export interface Calibration {
  map: KeyboardMap;
  keys: number; // keys measured
  createdAt: number;
}

export interface CalibrationResult {
  calibration: Calibration | null;
  /** Left/Right labels looked reversed; the caller should flip "swap L/R". */
  swapped: boolean;
  /** Fit quality in key widths (lower is better), or null if it failed. */
  errorKeys: number | null;
}

const other = (h: Hand): Hand => (h === 'Left' ? 'Right' : 'Left');

/** True if at least one hand was tracked around time t. */
export function handsVisibleAt(frames: HandFrame[], t: number): boolean {
  const near = framesBetween([...frames].sort((a, b) => a.t - b.t), t - 120, t + 120);
  return near.filter((f) => f.hands.length > 0).length >= 2;
}

export function buildCalibration(samples: CalSample[], frames: HandFrame[], aspect: number): CalibrationResult {
  frames = [...frames].sort((a, b) => a.t - b.t);

  // Swap check: does the finger that moved belong to the expected hand?
  let match = 0;
  let mismatch = 0;
  for (const s of samples) {
    const [side, name] = expectedFingers(s.key)[0].split(':') as [Hand, FingerName];
    const a = attributeFinger(frames, s.t, s.key, aspect);
    if (!a || a.confidence < 0.1) continue;
    const [aSide, aName] = a.finger.split(':') as [Hand, FingerName];
    if (aName !== name) continue;
    if (aSide === side) match++;
    else mismatch++;
  }
  const swapped = mismatch >= 3 && mismatch > match * 1.5;

  // Measure each key: where the instructed fingertip was at the press.
  const sums: Record<string, { x: number; y: number; n: number }> = {};
  for (const s of samples) {
    const [side, name] = expectedFingers(s.key)[0].split(':') as [Hand, FingerName];
    const tip = tipPositionAt(frames, s.t, swapped ? other(side) : side, name, aspect);
    if (!tip) continue;
    const acc = (sums[s.key] ??= { x: 0, y: 0, n: 0 });
    acc.x += tip.p[0];
    acc.y += tip.p[1];
    acc.n++;
  }
  const measured: Record<string, Pt> = {};
  for (const [k, a] of Object.entries(sums)) measured[k] = [a.x / a.n, a.y / a.n];

  const map = Object.keys(measured).length >= 6 ? buildKeyboardMap(measured, aspect) : null;
  return {
    calibration: map ? { map, keys: Object.keys(measured).length, createdAt: Date.now() } : null,
    swapped,
    errorKeys: map ? map.errorKeys : null,
  };
}
