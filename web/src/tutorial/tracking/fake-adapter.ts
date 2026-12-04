// A scripted stand-in for the camera. Every lesson can be passed and failed against it.
import type { Clock, FingerId, HandRead, HandSide, KeyId, PressCandidate, TrackingAdapter, TrackingFrame } from '../contracts';
import { FINGERS, HOME_KEYS } from '../content/finger-map';
import { KEY_POS } from '../content/keys';

export interface FakePose {
  hands?: HandSide[];
  curl?: number;
  wrist?: number;
  confidence?: number;
  /** Fingers lifted off, or reaching for another key. */
  lift?: Partial<Record<FingerId, number>>;
  on?: Partial<Record<FingerId, KeyId>>;
  /** The whole hand away from home, in keys. */
  shift?: number;
}
export function fakeFrame(tMs: number, { hands = ['left', 'right'], curl = 1, wrist = 1, confidence = 0.95, lift = {}, on = {}, shift = 0 }: FakePose = {}): TrackingFrame {
  const read: HandRead = { landmarks: Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 })), confidence, fingersDown: [], curl };
  const fingers: TrackingFrame['fingers'] = {};
  for (const f of FINGERS) {
    if (!hands.includes(f[0] === 'L' ? 'left' : 'right')) continue;
    const [x, y] = KEY_POS[on[f] ?? HOME_KEYS[f]];
    const thumb = f.endsWith('thumb') ? (f[0] === 'L' ? -0.8 : 0.8) : 0;
    fingers[f] = { x: x + thumb, y: y + shift - (lift[f] ?? 0), lift: lift[f] ?? 0 };
  }
  const missing = (['left', 'right'] as const).filter((s) => !hands.includes(s));
  return {
    tMs,
    hands: Object.fromEntries(hands.map((h) => [h, read])),
    posture: { wristFloatL: wrist, wristFloatR: wrist, homeDriftMm: Math.abs(shift) * 19 },
    status: missing.length === 2 ? 'lost-both' : missing.length ? `lost-${missing[0]}` : 'ok',
    fingers,
  };
}

export class FakeAdapter implements TrackingAdapter {
  private frames = new Set<(f: TrackingFrame) => void>();
  private presses = new Set<(p: PressCandidate) => void>();
  constructor(private clock: Clock) {}
  async start() {}
  stop() {}
  onFrame(cb: (f: TrackingFrame) => void) {
    this.frames.add(cb);
    return () => void this.frames.delete(cb);
  }
  onPress(cb: (p: PressCandidate) => void) {
    this.presses.add(cb);
    return () => void this.presses.delete(cb);
  }
  health() {
    return { fps: 30, latencyMs: 0, modelLoaded: true };
  }
  pose(p?: FakePose) {
    const f = fakeFrame(this.clock.now(), p);
    this.frames.forEach((cb) => cb(f));
  }
  press(key: KeyId, finger: FingerId | null, confidence = 0.95, tMs = this.clock.now()) {
    this.presses.forEach((cb) => cb({ tMs, key, finger, confidence }));
  }
}
