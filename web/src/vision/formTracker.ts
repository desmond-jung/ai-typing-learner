// Per-hand smoothing, neutral calibration and thresholds (port of form.py).

import { fingerLiftMm, wristAngle, type Vec3 } from './metrics';

export type HandSide = 'Left' | 'Right';

export interface FormConfig {
  calibrationFrames: number;
  bentDeltaDeg: number;
  liftThresholdMm: number;
  smoothing: number;
}

export const DEFAULT_FORM_CONFIG: FormConfig = {
  calibrationFrames: 60,
  bentDeltaDeg: 12,
  liftThresholdMm: 25,
  smoothing: 0.3,
};

export interface HandReading {
  side: HandSide;
  angle: number;
  liftMm: number;
  baseline: number | null;
  calibrating: boolean;
  calibProgress: number;
  wristBent: boolean;
  highLift: boolean;
}

/** What the typing test records alongside each keystroke. */
export interface FormSnapshot {
  Left?: { bent: boolean; highLift: boolean };
  Right?: { bent: boolean; highLift: boolean };
}

interface HandState {
  calib: number[];
  baseline: number | null;
  angle: number | null;
  lift: number | null;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export class FormTracker {
  config: FormConfig;
  private hands: Partial<Record<HandSide, HandState>> = {};

  constructor(config: Partial<FormConfig> = {}) {
    this.config = { ...DEFAULT_FORM_CONFIG, ...config };
  }

  recalibrate() {
    for (const s of Object.values(this.hands)) {
      if (s) {
        s.calib = [];
        s.baseline = null;
      }
    }
  }

  update(side: HandSide, imagePts: Vec3[], worldPts: Vec3[]): HandReading {
    const c = this.config;
    const s = (this.hands[side] ??= { calib: [], baseline: null, angle: null, lift: null });
    const angle = wristAngle(imagePts);
    const lift = fingerLiftMm(worldPts);
    s.angle = s.angle === null ? angle : c.smoothing * angle + (1 - c.smoothing) * s.angle;
    s.lift = s.lift === null ? lift : c.smoothing * lift + (1 - c.smoothing) * s.lift;

    const calibrating = s.baseline === null;
    if (calibrating) {
      s.calib.push(angle);
      if (s.calib.length >= c.calibrationFrames) s.baseline = median(s.calib);
    }
    const wristBent = s.baseline !== null && Math.abs(s.angle - s.baseline) > c.bentDeltaDeg;
    return {
      side,
      angle: s.angle,
      liftMm: s.lift,
      baseline: s.baseline,
      calibrating,
      calibProgress: Math.min(1, s.calib.length / c.calibrationFrames),
      wristBent,
      highLift: s.lift > c.liftThresholdMm,
    };
  }
}

export function snapshotOf(readings: HandReading[]): FormSnapshot {
  const snap: FormSnapshot = {};
  for (const r of readings) {
    if (!r.calibrating) snap[r.side] = { bent: r.wristBent, highLift: r.highLift };
  }
  return snap;
}
