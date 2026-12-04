// Work out which finger pressed a key from the hand landmarks recorded around
// the moment of the key press.
//
// For each fingertip we measure how far it is from its own rest pose,
// relative to its hand (wrist-anchored, scaled by hand size), at the moment of
// the press. A pressing finger dips toward the keyboard (away from an overhead
// camera: +z) and shifts in the image; the other fingers mostly ride along.
//
// - Rest pose = the median over a wide window around the press. Fingers are
//   at rest most of the time, so brief dips (including neighbouring keys'
//   presses) don't move the median much.
// - Motion is weighted by how close in time it is to the key press, so at
//   fast typing speeds the finger pressing *this* key beats the neighbours.
// - Whole-hand movement is discounted by subtracting part of the hand's
//   median finger motion.
//
// When a calibrated keyboard map is available, position dominates: at the
// instant a key goes down, the finger pressing it is on that key, so the
// fingertip nearest the key's known image position is the strongest signal.
// Motion then breaks ties.
//
// This is a heuristic: it reports a confidence, and keystrokes without a
// clear winner are left unattributed.

import type { FingerId, FingerName, Hand } from '../typing/fingerMap';
import { keyPosition, type KeyboardMap, type Pt } from './keyboardMap';

export interface HandFrame {
  t: number; // performance.now() timeline (ms) when the frame was captured
  /** When this frame was drawn on screen, and so recorded for replays (a little after `t`). */
  shownT?: number;
  hands: { side: Hand; lm: [number, number, number][]; score?: number }[]; // 21 normalized landmarks; score = tracker certainty 0..1
}

export interface Attribution {
  finger: FingerId;
  confidence: number; // 0..1: how far ahead of the runner-up the winner was
  score: number;
}

const TIPS: Record<FingerName, number> = { thumb: 4, index: 8, middle: 12, ring: 16, pinky: 20 };
const WRIST = 0;
const MIDDLE_MCP = 9;

export const REST_WINDOW: [number, number] = [-450, 300]; // ms relative to keydown
export const PRESS_WINDOW: [number, number] = [-110, 80];
const TIME_SIGMA = 40; // ms: how quickly motion away from the key press stops counting
export const MIN_CONFIDENCE = 0.15;
const Z_WEIGHT = 2.0;
const SPATIAL_SIGMA = 0.25; // hand-size units (a key is roughly 0.2 hand units wide)

type V3 = [number, number, number];

function relTip(lm: V3[], tip: number, aspect: number): V3 | null {
  const w = lm[WRIST];
  const m = lm[MIDDLE_MCP];
  const scale = Math.hypot((m[0] - w[0]) * aspect, m[1] - w[1]);
  if (scale < 1e-6) return null;
  const p = lm[tip];
  return [((p[0] - w[0]) * aspect) / scale, (p[1] - w[1]) / scale, (p[2] - w[2]) / scale];
}

function medianV(vs: V3[]): V3 {
  const med = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  return [med(vs.map((v) => v[0])), med(vs.map((v) => v[1])), med(vs.map((v) => v[2]))];
}

/** Frames in [t0, t1], assuming `frames` is sorted by time. */
export function framesBetween(frames: HandFrame[], t0: number, t1: number): HandFrame[] {
  let lo = 0;
  let hi = frames.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t < t0) lo = mid + 1;
    else hi = mid;
  }
  const out: HandFrame[] = [];
  for (let i = lo; i < frames.length && frames[i].t <= t1; i++) out.push(frames[i]);
  return out;
}

/**
 * Which finger pressed `char` at time `t`. Space considers only thumbs; other
 * keys consider only the eight non-thumb fingers. Returns null when there is
 * not enough data or no clear winner.
 */
/** Fingertip position (aspect-corrected image coords) around time t, time-weighted. Also returns the hand size. */
export function tipPositionAt(frames: HandFrame[], t: number, side: Hand, finger: FingerName, aspect: number): { p: Pt; scale: number } | null {
  let sx = 0, sy = 0, ss = 0, sw = 0;
  for (const f of framesBetween(frames, t - 90, t + 90)) {
    const h = f.hands.find((x) => x.side === side);
    if (!h) continue;
    const dt = f.t - t;
    const w = Math.exp(-(dt * dt) / (2 * TIME_SIGMA * TIME_SIGMA));
    const tip = h.lm[TIPS[finger]];
    const wr = h.lm[WRIST];
    const m = h.lm[MIDDLE_MCP];
    sx += w * tip[0] * aspect;
    sy += w * tip[1];
    ss += w * Math.hypot((m[0] - wr[0]) * aspect, m[1] - wr[1]);
    sw += w;
  }
  return sw > 1e-6 ? { p: [sx / sw, sy / sw], scale: ss / sw } : null;
}

export function attributeFinger(
  frames: HandFrame[],
  t: number,
  char: string,
  aspect = 16 / 9,
  map: KeyboardMap | null = null,
): Attribution | null {
  const rest = framesBetween(frames, t + REST_WINDOW[0], t + REST_WINDOW[1]);
  const press = framesBetween(frames, t + PRESS_WINDOW[0], t + PRESS_WINDOW[1]);
  if (rest.length < 3 || !press.length) return null;
  const names: FingerName[] = char === ' ' ? ['thumb'] : ['index', 'middle', 'ring', 'pinky'];

  const candidates: { finger: FingerId; score: number }[] = [];
  for (const side of ['Left', 'Right'] as Hand[]) {
    const pre = rest.flatMap((f) => f.hands.filter((h) => h.side === side));
    const now = press.flatMap((f) => f.hands.filter((h) => h.side === side).map((h) => ({ h, dt: f.t - t })));
    if (pre.length < 3 || !now.length) continue;
    const raw: Partial<Record<FingerName, number>> = {};
    for (const name of ['thumb', 'index', 'middle', 'ring', 'pinky'] as FingerName[]) {
      const base = pre.map((h) => relTip(h.lm, TIPS[name], aspect)).filter((v): v is V3 => v !== null);
      if (!base.length) continue;
      const b = medianV(base);
      let best = 0;
      for (const { h, dt } of now) {
        const r = relTip(h.lm, TIPS[name], aspect);
        if (!r) continue;
        const planar = Math.hypot(r[0] - b[0], r[1] - b[1]);
        const dip = Math.max(0, r[2] - b[2]);
        const weight = Math.exp(-(dt * dt) / (2 * TIME_SIGMA * TIME_SIGMA));
        best = Math.max(best, weight * (planar + Z_WEIGHT * dip));
      }
      raw[name] = best;
    }
    // Discount motion shared by the whole hand.
    const values = Object.values(raw) as number[];
    const shared = values.length ? [...values].sort((a, b) => a - b)[values.length >> 1] : 0;
    for (const name of names) {
      if (raw[name] === undefined) continue;
      candidates.push({ finger: `${side}:${name}`, score: Math.max(0, raw[name]! - 0.5 * shared) });
    }
  }
  if (!candidates.length) return null;

  // Position: how close each candidate fingertip is to where this key is.
  const key = map ? keyPosition(map, char) : null;
  if (key) {
    const maxMotion = Math.max(...candidates.map((c) => c.score), 1e-9);
    for (const c of candidates) {
      const [side, name] = c.finger.split(':') as [Hand, FingerName];
      const tip = tipPositionAt(frames, t, side, name, aspect);
      if (!tip || tip.scale < 1e-6) {
        c.score = 0;
        continue;
      }
      const d = Math.hypot(tip.p[0] - key[0], tip.p[1] - key[1]) / tip.scale;
      const spatial = Math.exp(-(d * d) / (2 * SPATIAL_SIGMA * SPATIAL_SIGMA));
      c.score = spatial * (0.6 + 0.4 * (c.score / maxMotion));
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const [top, second] = candidates;
  if (top.score <= 1e-6) return null;
  const confidence = second ? (top.score - second.score) / top.score : 1;
  return { finger: top.finger, confidence, score: top.score };
}

/** Rolling buffer of recent frames, plus an optional full recording for a test. */
export class FrameRecorder {
  private ring: HandFrame[] = [];
  private recording: HandFrame[] | null = null;
  private listeners = new Set<(f: HandFrame) => void>();
  constructor(private keepMs = 3000) {}

  push(frame: HandFrame) {
    this.ring.push(frame);
    const cutoff = frame.t - this.keepMs;
    let drop = 0;
    while (drop < this.ring.length && this.ring[drop].t < cutoff) drop++;
    if (drop) this.ring.splice(0, drop);
    this.recording?.push(frame);
    this.listeners.forEach((cb) => cb(frame));
  }

  /** Calls back with every new frame, until the returned function is called. */
  listen(cb: (f: HandFrame) => void): () => void {
    this.listeners.add(cb);
    return () => void this.listeners.delete(cb);
  }

  /** Start recording, keeping the recent history (frames before the first key matter). */
  start() {
    this.recording = [...this.ring];
  }

  stop(): HandFrame[] {
    const r = this.recording ?? [];
    this.recording = null;
    return r;
  }

  get recent(): HandFrame[] {
    return this.ring;
  }
}
