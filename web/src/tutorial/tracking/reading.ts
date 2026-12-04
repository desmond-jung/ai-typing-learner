// Turns the existing tracker's frames into the tutorial's contracts. Pure functions.
import type { CalibrationProfile, FingerId, HandRead, HandSide, PoseBaseline, TrackingFrame } from '../contracts';
import { FINGERS, HOME_KEYS } from '../content/finger-map';
import { KEY_POS } from '../content/keys';
import type { HandFrame } from '../../vision/fingerAttribution';
import { applyH, type Homography, type KeyboardMap, type Pt } from '../../vision/keyboardMap';
import type { FingerId as OldFinger } from '../../typing/fingerMap';

export const KEY_MM = 19.05;
const CHAIN: Record<string, number[]> = { thumb: [1, 2, 3, 4], index: [5, 6, 7, 8], middle: [9, 10, 11, 12], ring: [13, 14, 15, 16], pinky: [17, 18, 19, 20] };

/** 'Left:index' -> 'L-index' */
export const fromOld = (f: OldFinger): FingerId => `${f[0]}-${f.split(':')[1]}` as FingerId;
export const toOld = (f: FingerId): OldFinger => `${f[0] === 'L' ? 'Left' : 'Right'}:${f.slice(2)}` as OldFinger;

/** The other way round: picture -> keyboard. */
export function invert(h: Homography): Homography | null {
  const [a, b, c, d, e, f, g, i] = h;
  const det = a * (e - f * i) - b * (d - f * g) + c * (d * i - e * g);
  const m22 = a * e - b * d;
  if (Math.abs(det) < 1e-15 || Math.abs(m22) < 1e-15) return null;
  return [e - f * i, c * i - b, b * f - c * e, f * g - d, a - c * g, c * d - a * f, d * i - e * g, b * g - a * i].map((x) => x / m22) as Homography;
}

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: V3) => Math.hypot(...a);
const scaled = (lm: V3[], aspect: number): V3[] => lm.map(([x, y, z]) => [x * aspect, y, z * aspect]); // MediaPipe's z uses the same scale as x

/** How the palm tilts against the camera, wrist to knuckles, in degrees. */
export function palmTilt(lm: V3[], aspect: number): number {
  const p = scaled(lm, aspect);
  const knuckles: V3 = [5, 9, 13, 17].reduce<V3>((s, i) => [s[0] + p[i][0] / 4, s[1] + p[i][1] / 4, s[2] + p[i][2] / 4], [0, 0, 0]);
  const d = sub(knuckles, p[0]);
  return (Math.atan2(d[2], Math.hypot(d[0], d[1])) * 180) / Math.PI;
}
/** How straight the fingers are, 0..1: knuckle to tip, against the length along the finger. */
export function straightness(lm: V3[], aspect: number): number {
  const p = scaled(lm, aspect);
  const each = ['index', 'middle', 'ring', 'pinky'].map((f) => {
    const [a, b, c, d] = CHAIN[f].map((i) => p[i]);
    return len(sub(d, a)) / (len(sub(b, a)) + len(sub(c, b)) + len(sub(d, c)) || 1);
  });
  return each.reduce((s, x) => s + x, 0) / each.length;
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));
/** Without a baseline there is nothing fair to compare with, so posture is never criticised. */
const float = (tilt: number, base: number | undefined) => (base === undefined ? 1 : clamp(1 - (Math.abs(tilt - base) - 8) / 24));
const curl = (straight: number, base: number | undefined) => (base === undefined ? 1 : clamp(1 - (straight - base - 0.03) / Math.max(0.06, (1 - base) * 0.8)));

const sideOf = (s: string): HandSide => (s === 'Left' ? 'left' : 'right');
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1];

export class FrameReader {
  private inverse: Homography | null;
  private history: { t: number; tips: Partial<Record<FingerId, Pt>> }[] = [];
  private pose: PoseBaseline | undefined;
  constructor(private map: KeyboardMap | null, profile: CalibrationProfile | null) {
    this.inverse = map ? invert(map.h) : null;
    this.pose = profile?.pose;
  }

  read(f: HandFrame, aspect: number): TrackingFrame {
    const hands: TrackingFrame['hands'] = {};
    const tips: Partial<Record<FingerId, Pt>> = {};
    const tilt = { left: 0, right: 0 };
    for (const h of f.hands) {
      const side = sideOf(h.side);
      const letter = side === 'left' ? 'L' : 'R';
      tilt[side] = palmTilt(h.lm, aspect);
      const read: HandRead = {
        landmarks: h.lm.map(([x, y, z]) => ({ x, y, z })),
        confidence: h.score ?? 1,
        fingersDown: [],
        curl: curl(straightness(h.lm, aspect), this.pose?.[side === 'left' ? 'straightL' : 'straightR']),
      };
      hands[side] = read;
      if (this.inverse)
        for (const [name, chain] of Object.entries(CHAIN)) {
          const [x, y] = h.lm[chain[3]];
          const [ox, oy] = this.map!.offset ?? [0, 0];
          tips[`${letter}-${name}` as FingerId] = applyH(this.inverse, [x * aspect - ox, y - oy]);
        }
    }

    let fingers: TrackingFrame['fingers'];
    let drift = 0;
    if (this.inverse) {
      const hist = this.history;
      hist.push({ t: f.t, tips });
      while (hist.length && hist[0].t < f.t - 1500) hist.shift();
      fingers = {};
      const moved: Partial<Record<FingerId, Pt>> = {};
      for (const id of FINGERS) {
        const at = tips[id];
        if (!at) continue;
        const past = hist.flatMap((x) => (x.tips[id] ? [x.tips[id]!] : []));
        moved[id] = [at[0] - median(past.map((p) => p[0])), at[1] - median(past.map((p) => p[1]))];
      }
      for (const side of ['L', 'R'] as const) {
        const ids = FINGERS.filter((id) => id[0] === side && moved[id]);
        if (!ids.length) continue;
        // What the whole hand did is what its middle finger (in the ranking) did.
        const hand: Pt = [median(ids.map((id) => moved[id]![0])), median(ids.map((id) => moved[id]![1]))];
        for (const id of ids) fingers[id] = { x: tips[id]![0], y: tips[id]![1], lift: Math.hypot(moved[id]![0] - hand[0], moved[id]![1] - hand[1]) };
        const off = ids.filter((id) => !id.endsWith('thumb')).map((id) => [tips[id]![0] - KEY_POS[HOME_KEYS[id]][0], tips[id]![1] - KEY_POS[HOME_KEYS[id]][1]]);
        if (off.length) drift = Math.max(drift, Math.hypot(median(off.map((o) => o[0])), median(off.map((o) => o[1]))) * KEY_MM);
      }
      for (const id of FINGERS) if (fingers[id] && fingers[id]!.lift < 0.3) hands[id[0] === 'L' ? 'left' : 'right']?.fingersDown.push(id);
    }

    const missing = (['left', 'right'] as const).filter((s) => !hands[s]);
    return {
      tMs: f.t,
      hands,
      posture: {
        wristFloatL: hands.left ? float(tilt.left, this.pose?.palmL) : 1,
        wristFloatR: hands.right ? float(tilt.right, this.pose?.palmR) : 1,
        homeDriftMm: drift,
      },
      status: missing.length === 2 ? 'lost-both' : missing.length ? `lost-${missing[0]}` : Object.values(hands).some((h) => h.confidence < 0.5) ? 'partial' : 'ok',
      fingers,
    };
  }
}

/** Calibration C3: hand size, home anchor and good posture, from two seconds at rest on the home row. */
export function measureHands(frames: HandFrame[], map: KeyboardMap | null, aspect: number): Pick<CalibrationProfile, 'handScaleL' | 'handScaleR' | 'homeAnchor' | 'pose'> | null {
  const of = (side: 'Left' | 'Right') => frames.flatMap((f) => f.hands.filter((h) => h.side === side).map((h) => h.lm));
  const L = of('Left');
  const R = of('Right');
  if (L.length < 10 || R.length < 10) return null;
  // Wrist to middle knuckle doesn't change as the fingers curl. The guide hands' own measure is 100 mm.
  const scale = (hand: V3[][]) => {
    if (!map) return 1;
    const mm = (median(hand.map((lm) => Math.hypot((lm[9][0] - lm[0][0]) * aspect, lm[9][1] - lm[0][1]))) / map.keyPitch) * KEY_MM;
    return Math.min(1.15, Math.max(0.82, mm / 100));
  };
  const tips = [...L, ...R].map((lm) => lm[8]);
  return {
    handScaleL: scale(L),
    handScaleR: scale(R),
    homeAnchor: { x: median(tips.map((p) => p[0])), y: median(tips.map((p) => p[1])) },
    pose: {
      palmL: median(L.map((lm) => palmTilt(lm, aspect))),
      palmR: median(R.map((lm) => palmTilt(lm, aspect))),
      straightL: median(L.map((lm) => straightness(lm, aspect))),
      straightR: median(R.map((lm) => straightness(lm, aspect))),
    },
  };
}
