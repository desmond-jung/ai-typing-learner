// searching -> locked -> degraded -> lost -> searching
import type { HandSide, TrackingFrame } from '../contracts';

export type TrackingState = 'searching' | 'locked' | 'degraded' | 'lost';
export const LOST_MS = 800;
export const MAX_LOST = 3;
const LOCK_MS = 400;
const LOW = 0.5;

export class TrackingMachine {
  state: TrackingState = 'searching';
  /** Which hands are missing while lost. */
  missing: 'left' | 'right' | 'both' | null = null;
  episodes = 0;
  private lastSeen: Record<HandSide, number>;
  private goodSince: number | null = null;
  /** `needs`: the hands the current drill uses. */
  constructor(now: number, public needs: HandSide[] = ['left', 'right']) {
    this.lastSeen = { left: now, right: now };
  }

  frame(f: TrackingFrame, now: number) {
    for (const side of ['left', 'right'] as const) if (f.hands[side]) this.lastSeen[side] = now;
    const seen = this.needs.map((s) => f.hands[s]);
    if (seen.every((h) => h)) {
      this.goodSince ??= now;
      if (this.state === 'locked' || this.state === 'degraded') this.state = seen.some((h) => h!.confidence < LOW) ? 'degraded' : 'locked';
      else if (now - this.goodSince >= LOCK_MS) {
        this.state = 'locked';
        this.missing = null;
      }
    } else {
      this.goodSince = null;
      if (this.state === 'locked') this.state = 'degraded';
    }
    this.tick(now);
  }

  /** Also called without frames, so a camera that stops sending pictures counts as lost. */
  tick(now: number) {
    const gone = this.needs.filter((s) => now - this.lastSeen[s] > LOST_MS);
    if (gone.length) {
      if (this.state !== 'lost') this.episodes++;
      this.state = 'lost';
      this.goodSince = null;
      this.missing = gone.length === 2 ? 'both' : gone[0];
    } else if (this.state === 'lost') this.state = 'searching';
  }

  /** A fresh start, for example after a break in the lesson. */
  reset(now: number) {
    this.lastSeen = { left: now, right: now };
    this.state = 'searching';
    this.missing = null;
    this.goodSince = null;
  }
}
