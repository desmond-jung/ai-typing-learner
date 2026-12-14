// Finger calibration: the user presses a sequence of keys with the finger the
// touch-typing chart assigns. Each press tells us where that key is in the
// camera image (where the instructed fingertip was at that moment). From
// those, a keyboard map is fitted that predicts every key's position, which
// makes finger attribution position-based instead of motion-only.
//
// It also detects a swapped Left/Right labelling (camera facing the other
// way), which would otherwise make every finger come out on the wrong hand.

import type { SeenBoard } from '../tutorial/contracts';
import { expectedFingers, type FingerName, type Hand } from '../typing/fingerMap';
import type { Keystroke } from '../typing/test';
import { attributeFinger, framesBetween, tipPositionAt, type HandFrame } from './fingerAttribution';
import type { Look } from './drift';
import { buildKeyboardMap, keyPosition, type KeyboardMap, type Pt } from './keyboardMap';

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
  /** What the keyboard looked like, to notice later if the camera or keyboard moves. */
  look?: Look;
  /** What kind of keyboard it is, and its colours, for the lessons. */
  board?: SeenBoard;
  /** How the map was made and how sure it was, for deciding how far to trust finger results. */
  quality?: CalibrationQuality;
}

export interface CalibrationQuality {
  /** Found in a picture automatically, placed by hand in the picture, or from key presses. */
  source: 'detected' | 'manual' | 'keys';
  /** 0..1 for an automatic find; null otherwise. */
  confidence: number | null;
  /** Keys that lined up with something in the picture (of 46), for a picture. */
  matched: number | null;
  /** Grid fit error in key widths, for key presses. */
  errorKeys: number | null;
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
    calibration: map
      ? { map, keys: Object.keys(measured).length, createdAt: Date.now(), quality: { source: 'keys', confidence: null, matched: null, errorKeys: map.errorKeys } }
      : null,
    swapped,
    errorKeys: map ? map.errorKeys : null,
  };
}

/**
 * Should "swap L/R" be on? Hands are labelled by on-screen position, so once we
 * know which way the keyboard runs, F must be on the Left label's side of J.
 */
export function shouldSwapHands(map: KeyboardMap, mirror: boolean): boolean {
  const fLeftOfJ = keyPosition(map, 'f')![0] < keyPosition(map, 'j')![0];
  return mirror ? fLeftOfJ : !fLeftOfJ;
}

const FINGERS: FingerName[] = ['index', 'middle', 'ring', 'pinky'];

/**
 * Learn how far tracked fingertips appear from the keycaps, for a map made from
 * a picture. At every key press some fingertip is on that key, whichever finger
 * it is, so the shift that brings a fingertip closest to each pressed key is the
 * right one. Sideways shifts are kept small: a whole key sideways would fit too.
 */
export function learnOffset(map: KeyboardMap, strokes: Keystroke[], frames: HandFrame[], aspect: number): KeyboardMap {
  if (!map.offset) return map;
  const plain = { ...map, offset: undefined };
  const sorted = [...frames].sort((a, b) => a.t - b.t);
  const presses: Pt[][] = []; // per key press: each fingertip relative to the keycap
  for (const s of strokes) {
    const key = s.kind === 'char' && /^[a-z;,./]$/i.test(s.typed) ? keyPosition(plain, s.typed) : null;
    if (!key) continue;
    const tips = (['Left', 'Right'] as Hand[]).flatMap((side) =>
      FINGERS.map((f) => tipPositionAt(sorted, s.t, side, f, aspect)?.p).filter((p): p is Pt => !!p),
    );
    if (tips.length) presses.push(tips.map((p) => [p[0] - key[0], p[1] - key[1]]));
  }
  if (presses.length < 20) return map;
  const u = map.keyPitch;
  const closest = (o: Pt) => presses.map((tips) => Math.min(...tips.map((p) => Math.hypot(p[0] - o[0], p[1] - o[1]))) / u).sort((a, b) => a - b);
  let best: { o: Pt; cost: number } | null = null;
  for (let x = -0.4; x <= 0.401; x += 0.1)
    for (let y = -1; y <= 1.001; y += 0.1) {
      const o: Pt = [x * u, y * u];
      const d = closest(o);
      const cost = d[d.length >> 1] + 0.05 * Math.hypot(x, y); // ties go to the smaller shift
      if (!best || cost < best.cost) best = { o, cost };
    }
  return best && best.cost < 0.45 ? { ...map, offset: best.o } : map; // no clear answer: keep what we had
}
