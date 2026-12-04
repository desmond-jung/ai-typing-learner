// The only door to the existing camera tracking. Nothing in it is rewritten: this listens to the
// frames it already records, and asks its own finger attribution about each real key press.
import type { CalibrationProfile, KeyId, PressCandidate, TrackingAdapter, TrackingFrame } from '../contracts';
import { charFor, KEY_POS } from '../content/keys';
import { attributeFinger, type Attribution, type FrameRecorder } from '../../vision/fingerAttribution';
import { applyH, type KeyboardMap } from '../../vision/keyboardMap';
import { FrameReader, fromOld } from './reading';

const READ_AFTER_MS = 70;
const LATEST_MS = 190; // on a slow camera, wait for a picture of the press, up to this long
/** Without a calibrated keyboard the read rests on motion alone: good enough to ask, never to tell. */
const UNCALIBRATED_MAX = 0.79;

/**
 * The tracker says how far ahead the winning finger was (0 = tied, 1 = no contest). The coach
 * needs "how likely is it right", so a tie becomes 0.5 and a lead of half becomes 0.8.
 */
export function toConfidence(a: Attribution, calibrated: boolean): number {
  const p = 1 / (1 + (1 - a.confidence) ** 2);
  return calibrated ? p : Math.min(p, UNCALIBRATED_MAX);
}

/** Keys the camera calibration doesn't name (Shift, Enter, Tab, Backspace), placed on the same grid. */
function withAllKeys(map: KeyboardMap): KeyboardMap {
  const extra = Object.fromEntries(['ShiftLeft', 'ShiftRight', 'Enter', 'Tab', 'Backspace'].map((k) => [k.toLowerCase(), applyH(map.h, KEY_POS[k])]));
  return { ...map, measured: { ...map.measured, ...extra } };
}
const nameFor = (key: KeyId) => {
  const c = charFor(key);
  return c && !/[\n\t\b]/.test(c) ? c : key.toLowerCase();
};

interface Source {
  recorder: FrameRecorder;
  aspect: () => number;
  map: () => KeyboardMap | null;
  fps: () => number;
}

export class LiveAdapter implements TrackingAdapter {
  private frames = new Set<(f: TrackingFrame) => void>();
  private presses = new Set<(p: PressCandidate) => void>();
  private stopFrames: (() => void) | null = null;
  private reader: FrameReader | null = null;
  private map: KeyboardMap | null = null;
  private timers = new Set<number>();
  private latency: number[] = [];
  constructor(private src: Source) {}

  async start(profile: CalibrationProfile | null) {
    this.stop();
    const known = this.src.map();
    this.map = known && withAllKeys(known);
    this.reader = new FrameReader(known, profile);
    this.stopFrames = this.src.recorder.listen((f) => {
      const out = this.reader!.read(f, this.src.aspect());
      this.frames.forEach((cb) => cb(out));
    });
    window.addEventListener('keydown', this.onKey, true);
  }
  stop() {
    this.stopFrames?.();
    this.stopFrames = null;
    window.removeEventListener('keydown', this.onKey, true);
    this.timers.forEach((t) => clearTimeout(t));
    this.timers.clear();
  }
  onFrame(cb: (f: TrackingFrame) => void) {
    this.frames.add(cb);
    return () => void this.frames.delete(cb);
  }
  onPress(cb: (p: PressCandidate) => void) {
    this.presses.add(cb);
    return () => void this.presses.delete(cb);
  }
  health() {
    const l = [...this.latency].sort((a, b) => a - b);
    return { fps: this.src.fps(), latencyMs: l[l.length >> 1] ?? 0, modelLoaded: this.src.recorder.recent.length > 0 };
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.repeat || !(charFor(e.code) || e.code.startsWith('Shift'))) return;
    const t = e.timeStamp || performance.now();
    this.later(READ_AFTER_MS, () => this.read(e.code, t));
  };
  private later(ms: number, fn: () => void) {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, ms);
    this.timers.add(id);
  }
  private read(key: KeyId, t: number) {
    const now = performance.now();
    const { recent } = this.src.recorder;
    const last = recent.at(-1);
    if (last && now - last.t < 500 && last.t < t + 12 && now - t < LATEST_MS) return this.later(16, () => this.read(key, t));
    const a = attributeFinger(recent, t, nameFor(key), this.src.aspect(), this.map);
    this.latency.push(now - t);
    if (this.latency.length > 50) this.latency.shift();
    const p: PressCandidate = { tMs: t, key, finger: a ? fromOld(a.finger) : null, confidence: a ? toConfidence(a, !!this.map) : 0 };
    this.presses.forEach((cb) => cb(p));
  }
}
