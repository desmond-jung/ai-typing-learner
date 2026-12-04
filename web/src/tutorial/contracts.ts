// The only vocabulary shared between the tutorial's modules (coding spec, section 5).
// tracking -> engine -> stage3d / ui / store. Fields marked "extension" are additions;
// everything else is as written in the spec.

export type HandSide = 'left' | 'right';
export type FingerId =
  | 'L-pinky' | 'L-ring' | 'L-middle' | 'L-index' | 'L-thumb'
  | 'R-pinky' | 'R-ring' | 'R-middle' | 'R-index' | 'R-thumb';
/** KeyboardEvent.code values: 'KeyF', 'Space', 'Semicolon', 'Digit1', 'ShiftLeft'. */
export type KeyId = string;

/** Extension: where a fingertip is, in key widths on the grid in content/keys.ts. */
export interface FingerRead {
  x: number;
  y: number;
  /** How far this finger is from its own rest pose, in keys, leaving out what the whole hand did. */
  lift: number;
}

export interface HandRead {
  landmarks: { x: number; y: number; z: number }[]; // 21 points, MediaPipe order
  confidence: number; // 0..1
  fingersDown: FingerId[];
  /** Extension: how curled the fingers are against the learner's own calibrated pose. 1 = as calibrated, 0 = flat. */
  curl: number;
}

export interface TrackingFrame {
  tMs: number;
  hands: Partial<Record<HandSide, HandRead>>;
  posture: {
    wristFloatL: number; // 0..1, 1 = floating correctly
    wristFloatR: number;
    homeDriftMm: number;
  };
  status: 'ok' | 'partial' | 'lost-left' | 'lost-right' | 'lost-both';
  /** Extension: only once the keyboard has been found in the picture. */
  fingers?: Partial<Record<FingerId, FingerRead>>;
}

export interface PressCandidate {
  tMs: number;
  key: KeyId;
  finger: FingerId | null;
  confidence: number; // 0..1; below threshold = hint, never verdict
}

export type ScoredPhase = 'see' | 'mirror' | 'do' | 'lock';
export interface PressEvent {
  tMs: number;
  targetKey: KeyId;
  actualKey: KeyId | null;
  expectedFinger: FingerId;
  actualFinger: FingerId | null;
  keyCorrect: boolean;
  fingerCorrect: boolean | null; // null = not judgeable
  confidence: number;
  phase: ScoredPhase;
}

export type DrillKind = 'mirror-hold' | 'call-and-return' | 'pattern-repeat' | 'word-ladder' | 'pattern-interrupt' | 'free-type';
export interface DrillSpec {
  kind: DrillKind;
  text?: string;
  durationSec?: number;
}

export interface GateSpec {
  metric: 'finger-accuracy';
  threshold: number;
  /** 0 (extension): a posture lesson, where the holds are the gate. */
  windowPresses: number;
  minConfidence: number;
  /** Extension, phase 6: also needs the learner's own speed goal, at 95% key accuracy. */
  speedGoal?: boolean;
  /** Extension, repair track: passes needed, in separate sessions. */
  sessions?: number;
}

export interface LessonDefinition {
  id: string;
  phase: number; // 0-6; 7 = repair track
  title: string;
  newKeys: KeyId[];
  requires: string[];
  see: { narration: string; slowMo: true };
  mirror: { reps: number; holdSec?: number };
  drills: DrillSpec[];
  gate: GateSpec;
  watchFor: string;
  /**
   * Extension: where the content came from. 'spec' is quoted in the coding spec. 'draft' was written
   * to fit the spec's rules because the Curriculum Map wasn't available (TODO: replace from the Map).
   */
  source: 'spec' | 'draft';
}

export type LayoutId = 'full' | '96' | 'tkl' | '75' | '65' | '60' | 'laptop-mac' | 'laptop-win' | 'laptop-num';
/** Extension: a keyboard's colours, as hex. */
export interface BoardStyle {
  body: string;
  /** The usual [keycap, letter] colours, for keys not listed below. */
  base: [string, string];
  keys: Record<KeyId, [cap: string, letter: string]>;
}
/** Extension: what the camera could tell about the learner's own keyboard. Never a picture. */
export interface SeenBoard {
  layoutId: LayoutId;
  /** Clear enough to choose for the learner; otherwise it's only a suggestion. */
  sure: boolean;
  style: BoardStyle;
  at: number;
}
export interface CalibrationProfile {
  layoutId: LayoutId;
  handScaleL: number;
  handScaleR: number;
  homeAnchor: { x: number; y: number };
  cameraRegion: { x: number; y: number; w: number; h: number };
  alternateFingering?: Partial<Record<KeyId, FingerId>>;
  createdAt: string;
  /** Extension: key labels, for keyboards sold with either. */
  os?: 'mac' | 'win';
  /** Extension: the learner's own keyboard as the camera saw it; its colours are used on the 3D one. */
  board?: SeenBoard;
  /** Extension: the learner's own good pose, which later posture is compared with. */
  pose?: PoseBaseline;
}
export interface PoseBaseline {
  /** Tilt of the palm (wrist to knuckles) against the camera, in degrees. */
  palmL: number;
  palmR: number;
  /** Straightness of the fingers, 0..1 (1 = straight). */
  straightL: number;
  straightR: number;
}

export interface TrackingAdapter {
  start(calibration: CalibrationProfile | null): Promise<void>;
  stop(): void;
  onFrame(cb: (f: TrackingFrame) => void): () => void;
  onPress(cb: (p: PressCandidate) => void): () => void;
  health(): { fps: number; latencyMs: number; modelLoaded: boolean };
}

/** Every timer goes through this, so tests can run whole lessons instantly. */
export interface Clock {
  now(): number;
}
export const realClock: Clock = { now: () => performance.now() };
