// See -> Mirror -> Do -> Lock. The single source of truth during a lesson: the stage and the
// UI draw this state and send actions, and never keep a score or a target of their own.
import type { Clock, DrillSpec, FingerId, HandSide, KeyId, LessonDefinition, PressCandidate, PressEvent, TrackingFrame } from '../contracts';
import { COPY } from '../content/feedback-copy';
import { fingerFor, fingerOk, FINGERS, handOf, HOME_KEYS, shiftFor, type Fingering } from '../content/finger-map';
import { charFor, KEY_POS, strokeFor } from '../content/keys';
import { trust, type ReliabilityGrid, type Trust } from './confidence';
import { focusText, knownFor, lockText, microText, proseText, type Rng } from './drills';
import { evaluateGate, fingerAccuracy, judged, keyAccuracy, worstKey, type GateResult, type Mode } from './gates';
import { IN_PARAGRAPH } from './habits';
import { MAX_LOST, TrackingMachine, type TrackingState } from './tracking-machine';

export type Phase =
  | 'idle' | 'see' | 'mirror' | 'do' | 'lock'
  | 'micro' // the short drill after a missed gate
  | 'step-back' // an easier set to finish on, after two misses
  | 'tracking-check' // the camera couldn't read enough to score the gate
  | 'passed'
  | 'stopped'; // ended without passing

/** How each typed character went. */
export type Mark = 'ok' | 'key' | 'finger' | 'check';
export type FeedbackKind = 'tracking' | 'finger' | 'key' | 'check' | 'posture' | 'praise' | 'next' | 'info';
export interface Feedback {
  kind: FeedbackKind;
  text: string;
  id: number;
  finger?: FingerId;
}
export interface Target {
  char: string;
  key: KeyId;
  finger: FingerId;
  shift: KeyId | null;
}
export interface MirrorState {
  rep: number;
  reps: number;
  /** null: hold the home position. */
  target: { key: KeyId; finger: FingerId } | null;
  /** 0..1 */
  held: number;
}
export interface Snapshot {
  phase: Phase;
  mode: Mode;
  drill: DrillSpec | null;
  set: number;
  sets: number;
  text: string;
  pos: number;
  marks: (Mark | null)[];
  target: Target | null;
  mirror: MirrorState | null;
  feedback: Feedback | null;
  paused: 'left' | 'right' | 'both' | null;
  offerKeys: boolean;
  tracking: TrackingState;
  /** Presses so far in this set, and the one accuracy number to show (fingers, or keys without the camera). */
  presses: number;
  accuracy: number | null;
  /** How visible the ghost hands are, 0..1. */
  ghost: number;
  gate: GateResult | null;
  attempt: number;
  interrupted: boolean;
  /** Seconds left, for timed sets. */
  secondsLeft: number | null;
}

export interface KeyInput {
  code: KeyId;
  shiftLeft: boolean;
  shiftRight: boolean;
  tMs: number;
}
export interface EngineOptions {
  lesson: LessonDefinition;
  mode: Mode;
  clock: Clock;
  rng?: Rng;
  fingering?: Fingering;
  grid?: ReliabilityGrid;
  speedGoal?: number | null;
  /** Only these drills, with no See, Mirror or gate: warm-ups, single-key practice, the baseline. */
  only?: DrillSpec[];
  known?: Set<KeyId>;
  onPress?: (p: PressEvent, info: { trust: Trust; paragraph?: string }) => void;
}

export const PAIR_MS = 120;
const GIVE_UP_MS = 280; // after this, a press without a finger read is scored on its key alone
const HOLD_MS = 400;
const ON_KEY = 0.6; // key widths
const LIFTED = 0.35;
const PRAISE_MS = 2500;
const KEEP_MS = 1100; // a correction stays at least this long
const RANK: Record<FeedbackKind, number> = { tracking: 6, finger: 5, key: 4, check: 3, posture: 2, praise: 1, next: 0, info: 5 };
const REPEAT: Partial<Record<DrillSpec['kind'], number>> = { 'pattern-repeat': 3, 'call-and-return': 2, 'word-ladder': 2 };
const LONG_TEXT = 45; // sentences aren't repeated
const POSTURE_EVERY = 20_000;
const ACTIVE: Phase[] = ['mirror', 'do', 'lock', 'micro', 'step-back'];
const TYPING: Phase[] = ['do', 'lock', 'micro', 'step-back'];

interface Pending {
  event: PressEvent;
  index: number; // character
  done: boolean; // the key was right, so the text moved on
}
interface Stash {
  text: string;
  pos: number;
  marks: (Mark | null)[];
  endsAt: number | null;
  left: number;
}

export class LessonEngine {
  readonly lesson: LessonDefinition;
  /** Every scored press, in order. */
  readonly presses: PressEvent[] = [];
  /** Presses in the gate that was passed. */
  gatePresses: PressEvent[] = [];
  private o: EngineOptions;
  private rng: Rng;
  private known: Set<KeyId>;
  private drills: DrillSpec[];
  private tracker: TrackingMachine;
  private listeners = new Set<() => void>();
  private snap: Snapshot;
  private s: Omit<Snapshot, 'accuracy' | 'target' | 'secondsLeft'>;

  private setPresses: PressEvent[] = [];
  private pending: Pending[] = [];
  private early: PressCandidate[] = []; // finger reads that arrived before their key press
  private endsAt: number | null = null;
  private streak = 0;
  private acceptFrom = 0;
  private lastPressAt = 0;
  private feedbackAt = 0;
  private feedbackId = 0;
  private stash: Stash | null = null;
  private slips = new Map<string, number>();
  private paragraph = 0;
  private ghostUntil = 0;
  // mirror
  private holdSince: number | null = null;
  private moved = false;
  private wrongFrames = 0;
  private mustLeave = false;
  private troubleSince: number | null = null;
  // posture
  private wrist: { t: number; v: number; curl: number; drift: number }[] = [];
  private badSince: number | null = null;
  private postureCueAt = -Infinity;
  private posture = { good: 0, total: 0 };

  constructor(o: EngineOptions) {
    this.o = o;
    this.lesson = o.lesson;
    this.rng = o.rng ?? Math.random;
    this.known = o.known ?? knownFor(o.lesson);
    this.drills = o.only ?? o.lesson.drills;
    this.tracker = new TrackingMachine(o.clock.now());
    this.s = {
      phase: 'idle', mode: o.mode, drill: null, set: 0, sets: this.drills.length, text: '', pos: 0, marks: [], mirror: null, feedback: null,
      paused: null, offerKeys: false, tracking: 'searching', presses: 0, ghost: 1, gate: null, attempt: 1, interrupted: false,
    };
    this.snap = this.build();
  }

  // ---------- reading ----------
  subscribe = (cb: () => void) => {
    this.listeners.add(cb);
    return () => void this.listeners.delete(cb);
  };
  getSnapshot = () => this.snap;
  /** Share of time with good posture, 0..1; null if there was no telling. */
  get postureShare() {
    return this.posture.total > 30 ? this.posture.good / this.posture.total : null;
  }

  // ---------- actions ----------
  start() {
    this.o.only ? this.startSet(0) : this.enter('see');
    this.changed();
  }

  /** The learner is ready for the next step (after See, or when the camera can't confirm Mirror). */
  advance() {
    if (this.s.phase === 'see') this.startMirror();
    else if (this.s.phase === 'mirror') this.mirrorDone();
    else if (this.s.phase === 'do' && this.s.drill?.kind === 'mirror-hold') this.holdRepDone();
    this.changed();
  }
  /** Back to the ghost demonstration. */
  showAgain() {
    if (this.s.phase !== 'mirror') return;
    this.enter('see');
    this.changed();
  }
  /** Carry on without finger checks. */
  useKeysOnly() {
    this.s.mode = 'keys';
    this.s.offerKeys = false;
    this.s.paused = null;
    for (const p of [...this.pending]) this.settle(p, null);
    if (this.s.phase === 'tracking-check') this.startLock();
    else if (TYPING.includes(this.s.phase)) this.restartSet();
    this.s.feedback = null;
    this.changed();
  }
  keepCamera() {
    this.s.offerKeys = false;
    this.tracker.episodes = 0;
    this.changed();
  }
  /** Another go at the gate after the camera couldn't score it. */
  retryGate() {
    if (this.s.phase !== 'tracking-check') return;
    this.startLock();
    this.changed();
  }

  // ---------- input ----------
  recordPress(k: KeyInput) {
    const { phase } = this.s;
    if (this.s.paused || this.s.offerKeys || (!TYPING.includes(phase) && phase !== 'mirror')) return;
    if (phase === 'mirror') return this.mirrorPress(k);
    if (!charFor(k.code) || this.o.clock.now() < this.acceptFrom) return;
    const t = this.target();
    if (!t) return;
    // Editing keys only count where they're being practised.
    if (['Backspace', 'Enter', 'Tab'].includes(k.code) && k.code !== t.key) return;

    const index = this.s.pos;
    const held = k.shiftLeft || k.shiftRight;
    const shiftOk = !!t.shift === held;
    const keyCorrect = k.code === t.key && shiftOk;
    this.lastPressAt = this.o.clock.now();

    // Which Shift was held is known for certain from the keyboard, so it needs no camera.
    if (t.shift && k.code === t.key) {
      const right = t.shift === 'ShiftLeft' ? k.shiftLeft : k.shiftRight;
      const actual: KeyId | null = right ? t.shift : held ? (k.shiftLeft ? 'ShiftLeft' : 'ShiftRight') : null;
      const finger = fingerFor(t.shift, this.o.fingering);
      this.score({
        tMs: k.tMs, targetKey: t.shift, actualKey: actual, expectedFinger: finger, actualFinger: actual ? fingerFor(actual, this.o.fingering) : null,
        keyCorrect: right, fingerCorrect: right, confidence: 1, phase: this.scoredPhase(),
      }, 'verdict');
      if (!right) this.say('key', held ? COPY.wrongShift(t.shift) : COPY.noShift(t.shift), finger);
    }

    const event: PressEvent = {
      tMs: k.tMs, targetKey: t.key, actualKey: k.code, expectedFinger: t.finger, actualFinger: null,
      keyCorrect, fingerCorrect: null, confidence: 0, phase: this.scoredPhase(),
    };
    if (keyCorrect) {
      this.s.marks[index] ??= 'ok';
      this.s.pos++;
    } else {
      this.s.marks[index] = 'key';
      this.streak = 0;
      if (k.code !== t.key) this.say('key', COPY.wrongKey(k.code, t.key, t.finger), t.finger);
      else if (held && !t.shift) this.say('key', COPY.extraShift);
      this.ghostUntil = this.o.clock.now() + 2500;
    }
    const p: Pending = { event, index, done: keyCorrect };
    this.pending.push(p);
    if (this.s.mode === 'keys') this.settle(p, null);
    else {
      const i = this.early.findIndex((c) => c.key === event.actualKey && Math.abs(c.tMs - event.tMs) <= PAIR_MS);
      if (i >= 0) this.settle(p, this.early.splice(i, 1)[0]);
    }
    this.changed();
  }

  /** The camera's read of a press. Paired with the real key event; on its own it means nothing. */
  recordCandidate(c: PressCandidate) {
    if (this.s.mode === 'keys' || this.s.paused) return;
    if (this.s.phase === 'mirror') {
      this.mirrorRead(c);
      return this.changed();
    }
    const p = this.pending.find((x) => x.event.actualKey === c.key && Math.abs(x.event.tMs - c.tMs) <= PAIR_MS);
    if (p) this.settle(p, c);
    else {
      this.early.push(c);
      if (this.early.length > 8) this.early.shift();
    }
    this.changed();
  }

  recordFrame(f: TrackingFrame) {
    const now = this.o.clock.now();
    if (this.s.mode === 'keys') return;
    this.tracker.frame(f, now);
    this.applyTracking();
    if (this.s.paused) return;
    if (this.s.phase === 'mirror' || (this.s.phase === 'do' && this.s.drill?.kind === 'mirror-hold')) this.mirrorFrame(f, now);
    else if (TYPING.includes(this.s.phase)) this.postureFrame(f, now);
  }

  /** Call often (every frame is fine): timers only move here. */
  tick() {
    const now = this.o.clock.now();
    if (this.s.mode === 'camera' && ACTIVE.includes(this.s.phase)) {
      this.tracker.tick(now);
      this.applyTracking();
    }
    for (const p of [...this.pending]) if (now - p.event.tMs > GIVE_UP_MS) this.settle(p, null), this.changed();
    if (this.s.paused || this.s.offerKeys) return;
    if (this.endsAt !== null && TYPING.includes(this.s.phase)) {
      const left = this.secondsLeft();
      if (now >= this.endsAt && !this.pending.length) {
        this.endsAt = null;
        this.setDone();
        this.acceptFrom = now + 700; // time ran out mid-word: the next key or two were meant for the old text
        this.changed();
      } else if (left !== this.snap.secondsLeft) this.changed();
    }
    const fb = this.s.feedback;
    if (fb && TYPING.includes(this.s.phase)) {
      const age = now - this.feedbackAt;
      if ((fb.kind === 'praise' && age > PRAISE_MS) || (fb.kind !== 'next' && fb.kind !== 'tracking' && age > 6000)) this.sayNext(true), this.changed();
    }
    if (this.ghostUntil && now > this.ghostUntil) {
      this.ghostUntil = 0;
      this.s.ghost = this.ghostLevel();
      this.changed();
    } else if (this.ghostUntil && this.s.ghost !== this.ghostLevel()) {
      this.s.ghost = this.ghostLevel();
      this.changed();
    }
  }

  // ---------- phases ----------
  private enter(phase: Phase) {
    this.s.phase = phase;
    this.s.feedback = null;
    this.s.drill = null;
    this.s.text = '';
    this.s.pos = 0;
    this.s.marks = [];
    this.s.mirror = null;
    this.s.interrupted = false;
    this.endsAt = null;
    this.stash = null;
    this.pending = [];
    this.s.ghost = this.ghostLevel();
    const now = this.o.clock.now();
    if (ACTIVE.includes(phase)) this.tracker.reset(now);
    this.tracker.needs = ['left', 'right'];
  }

  private startMirror() {
    this.enter('mirror');
    const { reps, holdSec } = this.lesson.mirror;
    this.s.mirror = { rep: 0, reps, target: null, held: 0 };
    if (!holdSec) this.s.mirror.target = this.mirrorTarget(0);
    this.resetHold();
    this.mustLeave = false;
    this.sayMirror();
  }
  /** The keys to mirror: the new ones, or the first few in the drill. */
  private mirrorTarget(rep: number) {
    const keys = this.lesson.newKeys.length
      ? this.lesson.newKeys
      : [...new Set([...(this.lesson.drills[0]?.text ?? 'fj')].map((c) => strokeFor(c)!.key))].filter((k) => k !== 'Space').slice(0, 4);
    const key = keys.length ? keys[rep % keys.length] : 'KeyF';
    return { key, finger: fingerFor(key, this.o.fingering) };
  }
  private mirrorDone() {
    this.startSet(0);
  }

  private startSet(i: number) {
    const d = this.drills[i];
    if (!d) {
      if (this.o.only) return this.enter('passed');
      return this.lesson.gate.windowPresses ? this.startLock() : this.passed();
    }
    this.enter('do');
    this.s.set = i;
    this.begin(d, this.textFor(d));
    if (d.kind === 'mirror-hold') {
      this.s.mirror = { rep: 0, reps: 1, target: null, held: 0 };
      this.resetHold();
      this.mustLeave = false;
      this.say('info', this.s.mode === 'keys' ? COPY.mirror.self : COPY.mirror.hold);
    }
  }
  private textFor(d: DrillSpec): string {
    if (d.kind === 'mirror-hold') return '';
    if (!d.text) return proseText(this.known, 160, this.rng);
    return d.text.length >= LONG_TEXT || this.o.only ? d.text : Array(REPEAT[d.kind] ?? 1).fill(d.text).join(/[\n\t\b]$/.test(d.text) ? '' : ' ');
  }
  private begin(d: DrillSpec, text: string) {
    this.s.drill = d;
    this.s.text = text;
    this.s.pos = 0;
    this.s.marks = [];
    this.setPresses = [];
    this.s.presses = 0;
    this.slips.clear();
    this.paragraph++;
    this.streak = 0;
    this.endsAt = d.durationSec && d.kind !== 'mirror-hold' ? this.o.clock.now() + d.durationSec * 1000 : null;
    this.s.ghost = this.ghostLevel();
    this.tracker.needs = this.handsFor(text);
    if (text) this.sayNext(true);
  }
  private handsFor(text: string): HandSide[] {
    const used = new Set([...text].filter((c) => c !== ' ').map((c) => handOf(fingerFor(strokeFor(c)!.key, this.o.fingering))));
    return used.size ? [...used] : ['left', 'right'];
  }
  /** The current set from the top: what happens after the camera has lost the hands. */
  private restartSet() {
    if (this.s.phase === 'mirror') return this.resetHold();
    const d = this.s.drill;
    if (!d) return;
    this.pending = [];
    if (this.stash) {
      this.stash = null;
      this.s.interrupted = false;
    }
    if (this.s.phase === 'lock') return this.startLock();
    this.begin(d, this.s.interrupted ? this.s.text : this.textFor(d));
  }

  private startLock() {
    const again = this.s.attempt > 1;
    this.enter('lock');
    const timed = this.lesson.drills.some((d) => d.kind === 'free-type');
    this.begin({ kind: timed ? 'free-type' : 'word-ladder' }, lockText(this.lesson, this.known, this.rng));
    this.s.gate = evaluateGate([], this.lesson.gate, this.lesson.newKeys, this.s.mode, this.o.speedGoal);
    this.say('info', again ? COPY.gate.retest : COPY.gate.start);
  }

  /** Looks at the gate after every scored press. */
  private completeGate() {
    const g = evaluateGate(this.setPresses, this.lesson.gate, this.lesson.newKeys, this.s.mode, this.o.speedGoal);
    this.s.gate = g;
    if (!g.full) {
      // Enough typed to fill the window twice over, and still not enough of it readable.
      const { newKeys, gate } = this.lesson;
      const tried = this.setPresses.filter((p) => !newKeys.length || newKeys.includes(p.targetKey)).length;
      if (tried > 2 * gate.windowPresses) {
        this.enter('tracking-check');
        this.say('info', COPY.gate.trackingCheck);
      }
      return;
    }
    if (g.passed) {
      this.gatePresses = this.setPresses;
      return this.passed();
    }
    const counted = judged(this.setPresses, this.lesson.gate, this.lesson.newKeys, this.s.mode);
    const worst = worstKey(counted, this.s.mode) ?? this.lesson.newKeys[0] ?? 'KeyF';
    if (this.s.attempt === 1) {
      // Never two gates back to back: one short drill on the worst key, then one more try.
      this.s.attempt = 2;
      this.enter('micro');
      this.begin({ kind: 'pattern-repeat' }, microText(worst, this.known));
      this.say('info', COPY.gate.miss(worst));
    } else {
      // Two misses: stop whatever the result, and finish on something that works.
      this.enter('step-back');
      const easy = new Set([...this.known].filter((k) => !this.lesson.newKeys.includes(k)));
      easy.add('Space');
      const enough = [...easy].filter((k) => k.startsWith('Key')).length >= 2;
      this.begin({ kind: 'pattern-repeat' }, enough ? focusText([], easy, 24, this.rng) : microText('KeyF', this.known));
      this.say('info', COPY.gate.stepBack);
    }
  }
  private passed() {
    const gate = this.s.gate;
    this.enter('passed');
    this.s.gate = gate;
  }

  /** The text (or the time) of a set has run out. */
  private setDone() {
    if (this.stash) {
      // Back to the paragraph that was interrupted.
      const b = this.stash;
      this.stash = null;
      this.s.interrupted = false;
      this.s.text = b.text;
      this.s.pos = b.pos;
      this.s.marks = b.marks;
      this.endsAt = b.endsAt === null ? null : this.o.clock.now() + b.left;
      this.slips.clear();
      this.s.ghost = this.ghostLevel();
      this.tracker.needs = this.handsFor(b.text);
      return this.sayNext(true);
    }
    if (this.s.phase === 'micro') return this.startLock();
    if (this.s.phase === 'step-back') return this.enter('stopped');
    if (this.s.phase === 'do') return this.startSet(this.s.set + 1);
  }

  // ---------- scoring ----------
  private scoredPhase() {
    return this.s.phase === 'lock' ? ('lock' as const) : ('do' as const);
  }

  private settle(p: Pending, read: PressCandidate | null) {
    const i = this.pending.indexOf(p);
    if (i < 0) return;
    this.pending.splice(i, 1);
    const e = p.event;
    const level = read ? trust(read.confidence, read.finger, e.targetKey, this.o.grid) : 'none';
    if (read?.finger) {
      e.actualFinger = read.finger;
      e.confidence = read.confidence;
      if (level === 'verdict') e.fingerCorrect = fingerOk(e.targetKey, read.finger, this.o.fingering);
    }
    const wrong = read?.finger && !fingerOk(e.targetKey, read.finger, this.o.fingering);
    if (e.keyCorrect && wrong && level === 'verdict') {
      this.s.marks[p.index] = 'finger';
      this.streak = 0;
      if (this.lesson.phase < 5 || this.o.only || this.s.phase !== 'do') this.say('finger', COPY.wrongFinger(read.finger!, e.expectedFinger, e.targetKey), e.expectedFinger);
      this.ghostUntil = this.o.clock.now() + 2500;
      this.noteSlip(e);
    } else if (e.keyCorrect && wrong && level === 'check') {
      if (this.s.marks[p.index] === 'ok') this.s.marks[p.index] = 'check';
      if (this.lesson.phase < 5) this.say('check', COPY.checkFinger(read.finger!));
    } else if (e.keyCorrect) {
      this.streak++;
      if (this.streak && this.streak % 8 === 0) this.say('praise', this.s.mode === 'keys' ? COPY.streakKeys(this.streak) : COPY.streak(this.streak));
      else if (level === 'verdict' && this.lesson.phase < 5 && this.streak === 3) this.say('praise', COPY.praise[this.paragraph % COPY.praise.length]);
      else this.sayNext();
    }
    this.score(e, level);
  }

  private score(e: PressEvent, level: Trust) {
    this.presses.push(e);
    this.setPresses.push(e);
    this.s.presses = this.setPresses.length;
    this.o.onPress?.(e, { trust: level, paragraph: this.lesson.phase >= 5 ? String(this.paragraph) : undefined });
    if (this.s.phase === 'lock') {
      this.completeGate();
      if (this.s.phase !== 'lock') return;
    }
    if (this.s.pos < this.s.text.length || this.pending.length) {
      if (this.endsAt !== null && this.s.text.length - this.s.pos < 40) this.more();
      return;
    }
    // A gate or a timed set needs more text than it started with.
    if (this.s.phase === 'lock' || this.endsAt !== null) this.more();
    else this.setDone();
  }
  private more() {
    const d = this.s.drill;
    const next = this.s.phase === 'lock' ? lockText(this.lesson, this.known, this.rng, 12) : d?.text && this.o.only ? d.text : proseText(this.known, 80, this.rng);
    this.s.text += ` ${next}`;
  }

  /** From phase 5: the same slip three times in a paragraph stops the drill for ten slow ones. */
  private noteSlip(e: PressEvent) {
    if (this.lesson.phase < 5 || this.lesson.phase > 6 || this.o.only || this.s.phase !== 'do' || this.stash || !e.actualFinger) return;
    const id = `${e.targetKey}|${e.actualFinger}`;
    const n = (this.slips.get(id) ?? 0) + 1;
    this.slips.set(id, n);
    if (n < IN_PARAGRAPH) return;
    const now = this.o.clock.now();
    this.stash = { text: this.s.text, pos: this.s.pos, marks: this.s.marks, endsAt: this.endsAt, left: this.endsAt === null ? 0 : Math.max(5000, this.endsAt - now) };
    this.endsAt = null;
    this.s.interrupted = true;
    this.s.text = microText(e.targetKey, this.known);
    this.s.pos = 0;
    this.s.marks = [];
    this.s.ghost = this.ghostLevel();
    this.pending = [];
    this.say('info', COPY.interrupt(e.actualFinger, e.expectedFinger, e.targetKey), e.expectedFinger);
  }

  // ---------- mirror ----------
  private mirrorPress(k: KeyInput) {
    const m = this.s.mirror;
    if (!m?.target) return;
    if (k.code !== m.target.key) this.say('key', COPY.wrongKey(k.code, m.target.key, m.target.finger), m.target.finger);
    else if (this.s.mode === 'keys') this.repDone();
    this.changed();
  }
  /** A real key press during Mirror, as the camera saw it. */
  private mirrorRead(c: PressCandidate) {
    const m = this.s.mirror;
    if (!m?.target || c.key !== m.target.key || !c.finger) return;
    const level = trust(c.confidence, c.finger, c.key, this.o.grid);
    const ok = fingerOk(c.key, c.finger, this.o.fingering);
    if (ok && level !== 'none') this.repDone();
    else if (!ok && level === 'verdict') this.say('finger', COPY.mirror.wrong(c.finger, m.target.finger), m.target.finger);
    else if (!ok && level === 'check') this.say('check', COPY.checkFinger(c.finger));
  }

  private resetHold() {
    this.holdSince = null;
    this.moved = false;
    this.wrongFrames = 0;
    this.troubleSince = null;
    if (this.s.mirror) this.s.mirror = { ...this.s.mirror, held: 0 };
  }
  private repDone() {
    const m = this.s.mirror!;
    const rep = m.rep + 1;
    if (rep >= m.reps) return this.mirrorDone();
    this.s.mirror = { ...m, rep, held: 0, target: m.target ? this.mirrorTarget(rep) : null };
    this.resetHold();
    this.s.feedback = null;
    if (m.target) this.sayMirror();
    else {
      this.mustLeave = true;
      this.say('info', COPY.mirror.leave);
    }
  }
  private holdRepDone() {
    this.setDone();
  }

  private mirrorFrame(f: TrackingFrame, now: number) {
    const m = this.s.mirror;
    if (!m) return;
    const needMs = m.target ? HOLD_MS : (this.s.phase === 'do' ? this.s.drill!.durationSec! : this.lesson.mirror.holdSec!) * 1000;
    const problem = m.target ? this.tapProblem(f, m.target) : this.homeProblem(f);

    if (this.mustLeave) {
      // Between holds, the hands have to go away and come back.
      if (problem === COPY.mirror.hands || problem === COPY.mirror.home) {
        this.mustLeave = false;
        this.s.feedback = null;
        this.sayMirror();
        this.changed();
      }
      return;
    }
    if (problem === null) {
      this.troubleSince = null;
      this.holdSince ??= now;
      const held = Math.min(1, (now - this.holdSince) / needMs);
      if (held >= 1) {
        this.s.phase === 'do' ? this.holdRepDone() : this.repDone();
        return this.changed();
      }
      // Ten steps are enough for the ring on screen, without redrawing on every camera frame.
      const step = Math.floor(held * 20) / 20;
      if (step !== m.held) {
        this.s.mirror = { ...m, held: step };
        if (!m.target && this.s.feedback?.text !== COPY.mirror.holding) this.say('info', COPY.mirror.holding);
        this.changed();
      }
      return;
    }
    // One bad frame isn't a mistake.
    this.troubleSince ??= now;
    if (now - this.troubleSince < 250) return;
    this.holdSince = null;
    if (m.held) this.s.mirror = { ...m, held: 0 };
    if (problem && this.s.feedback?.text !== problem && now - this.troubleSince > 600) this.say('info', problem);
    this.changed();
  }

  /** What's wrong with the home position, if anything. One thing at a time, the most basic first. */
  private homeProblem(f: TrackingFrame): string | null {
    if (!f.hands.left || !f.hands.right) return COPY.mirror.hands;
    if (!f.fingers) return COPY.mirror.hands;
    for (const finger of FINGERS) {
      if (finger.endsWith('thumb')) continue;
      const at = f.fingers[finger];
      const [x, y] = KEY_POS[HOME_KEYS[finger]];
      if (!at || Math.abs(at.x - x) > 0.75 || Math.abs(at.y - y) > 0.9) return COPY.mirror.home;
    }
    if (Math.min(f.hands.left.curl, f.hands.right.curl) < 0.5) return COPY.posture.flat;
    if (Math.min(f.posture.wristFloatL, f.posture.wristFloatR) < 0.5) return COPY.posture.wrist;
    return null;
  }

  /** The right finger lifts, then settles on the key. null while it is settled; '' while still waiting. */
  private tapProblem(f: TrackingFrame, { key, finger }: { key: KeyId; finger: FingerId }): string | null {
    const at = f.fingers?.[finger];
    if (!at) return '';
    const [kx, ky] = KEY_POS[key];
    const far = (r: { x: number; y: number }) => (key === 'Space' ? Math.max(0, Math.abs(r.x - kx) - 3) + Math.abs(r.y - ky) * 0.6 : Math.hypot(r.x - kx, r.y - ky));
    const home = HOME_KEYS[finger] === key;
    const others = FINGERS.filter((x) => x !== finger && x[0] === finger[0] && (key === 'Space') === x.endsWith('thumb')).flatMap((x) => (f.fingers![x] ? [[x, f.fingers![x]!] as const] : []));
    const rival = others.sort((a, b) => b[1].lift - a[1].lift)[0];
    const wrong = home
      ? rival && rival[1].lift > 0.5 && rival[1].lift > at.lift * 1.5
      : others.some(([, r]) => far(r) < 0.45) && far(at) > 0.8;
    if (wrong) {
      if (++this.wrongFrames >= 4) {
        this.moved = false;
        const used = home ? rival[0] : others.find(([, r]) => far(r) < 0.45)![0];
        return COPY.mirror.wrong(used, finger);
      }
      return '';
    }
    this.wrongFrames = 0;
    if (home ? at.lift > LIFTED : far(at) < ON_KEY) this.moved = true;
    return this.moved && far(at) < ON_KEY && (!home || at.lift < LIFTED) ? null : '';
  }

  // ---------- posture and tracking ----------
  private postureFrame(f: TrackingFrame, now: number) {
    if (!f.hands.left || !f.hands.right || !f.fingers) return;
    const w = this.wrist;
    w.push({ t: now, v: Math.min(f.posture.wristFloatL, f.posture.wristFloatR), curl: Math.min(f.hands.left.curl, f.hands.right.curl), drift: f.posture.homeDriftMm });
    while (w[0].t < now - 500) w.shift();
    const mean = (k: 'v' | 'curl' | 'drift') => w.reduce((s, x) => s + x[k], 0) / w.length;
    const cue = mean('v') < 0.4 ? COPY.posture.wrist : mean('curl') < 0.35 ? COPY.posture.flat : mean('drift') > 16 ? COPY.posture.drift : null;
    this.posture.total++;
    if (!cue) {
      this.posture.good++;
      this.badSince = null;
      return;
    }
    this.badSince ??= now;
    // Fingers before posture, never mid-correction, and not in a gate or once the coach has gone quiet.
    if (now - this.badSince < 1500 || now - this.postureCueAt < POSTURE_EVERY || this.s.phase === 'lock' || this.lesson.phase >= 5) return;
    this.postureCueAt = now;
    this.say('posture', cue);
    this.changed();
  }

  private applyTracking() {
    const { state, missing, episodes } = this.tracker;
    const shown = this.s.tracking;
    this.s.tracking = state;
    if (ACTIVE.includes(this.s.phase)) {
      if (state === 'lost' && this.s.paused !== missing) {
        const first = !this.s.paused;
        this.s.paused = missing;
        if (first) {
          this.pending = []; // a lost read is never scored
        }
        if (episodes >= MAX_LOST) this.s.offerKeys = true;
        this.say('tracking', this.s.offerKeys ? COPY.tracking.offerKeys : COPY.tracking[missing!]);
        return this.changed();
      }
      if (state === 'locked' && this.s.paused) {
        this.s.paused = null;
        this.s.feedback = null;
        const typed = this.s.pos > 0;
        this.restartSet();
        if (typed) this.say('info', COPY.tracking.back);
        else if (this.s.phase === 'mirror') this.sayMirror();
        return this.changed();
      }
    }
    if (shown !== state) this.changed();
  }

  // ---------- talking ----------
  /** One message at a time. A correction isn't pushed aside by anything less important for a moment. */
  private say(kind: FeedbackKind, text: string, finger?: FingerId) {
    const now = this.o.clock.now();
    const cur = this.s.feedback;
    if (cur && RANK[kind] < RANK[cur.kind] && now - this.feedbackAt < KEEP_MS) return;
    this.s.feedback = { kind, text, finger, id: ++this.feedbackId };
    this.feedbackAt = now;
  }
  private sayNext(force = false) {
    const t = this.target();
    if (!t || this.s.phase === 'lock') {
      if (force || (this.s.feedback && this.o.clock.now() - this.feedbackAt > KEEP_MS)) this.s.feedback = null;
      return;
    }
    if (this.lesson.phase >= 5 && !this.s.interrupted) {
      if (force) this.s.feedback = null;
      return;
    }
    if (force) this.s.feedback = null;
    this.say('next', COPY.next(t.shift ?? t.key, t.shift ? fingerFor(t.shift, this.o.fingering) : t.finger), t.finger);
  }
  private sayMirror() {
    const m = this.s.mirror!;
    if (!m.target) return this.say('info', this.s.mode === 'keys' ? COPY.mirror.self : COPY.mirror.hold);
    const { key, finger } = m.target;
    this.say('info', this.s.mode === 'keys' ? COPY.mirror.press(key, finger) : COPY.mirror.tap(key, finger), finger);
  }

  // ---------- state ----------
  private target(): Target | null {
    if (!TYPING.includes(this.s.phase)) return null;
    const char = this.s.text[this.s.pos];
    const st = char ? strokeFor(char) : null;
    if (!st) return null;
    return { char, key: st.key, finger: fingerFor(st.key, this.o.fingering), shift: st.shift ? shiftFor(st.key, this.o.fingering) : null };
  }
  private ghostLevel(): number {
    const { phase, set, drill, interrupted } = this.s;
    if (phase === 'idle' || phase === 'see' || phase === 'mirror' || drill?.kind === 'mirror-hold') return 1;
    if (phase === 'micro' || interrupted) return 0.7;
    if (phase !== 'do' || drill?.kind === 'free-type') return 0;
    if (this.lesson.phase >= 5) return this.ghostUntil > this.o.clock.now() ? 0.7 : 0;
    if (this.ghostUntil > this.o.clock.now()) return 0.7;
    return set === 0 ? 0.5 : 0.25;
  }
  private secondsLeft(): number | null {
    return this.endsAt === null ? null : Math.max(0, Math.ceil((this.endsAt - this.o.clock.now()) / 1000));
  }
  /** Time since the last press, so the stage knows when to show the move again. */
  get idleMs() {
    return this.o.clock.now() - this.lastPressAt;
  }
  private build(): Snapshot {
    return {
      ...this.s,
      marks: [...this.s.marks],
      target: this.target(),
      accuracy: this.s.mode === 'keys' ? keyAccuracy(this.setPresses) : fingerAccuracy(this.setPresses),
      secondsLeft: this.secondsLeft(),
    };
  }
  private changed() {
    this.snap = this.build();
    for (const cb of this.listeners) cb();
  }
}
