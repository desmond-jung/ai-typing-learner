// What can go wrong with the camera, said in words a person can act on, and noticing
// when it has stopped working without saying so.

export type CameraProblem = 'denied' | 'not-found' | 'busy' | 'ended' | 'frozen' | 'model' | 'unsupported' | 'other';

export const CAMERA_MESSAGES = {
  denied: 'Camera access was blocked. Allow it from the camera icon in the address bar, then try again.',
  'not-found': 'No camera was found. Plug one in, then try again.',
  busy: "The camera couldn't start. Close other apps that use it, such as Zoom or Teams, then try again.",
  ended: 'The camera disconnected. Typing still works. Reconnect it, then try again.',
  frozen: 'The camera picture stopped. Check it is plugged in and no other app took it over, then try again. Reloading the page also helps.',
  model: "Hand tracking didn't load. Check your internet connection, then try again.",
  other: "The camera couldn't start. Try again, or reload the page.",
} as const;

/** Which problem a failed camera request is. */
export function problemFor(errorName: string): keyof typeof CAMERA_MESSAGES {
  if (errorName === 'NotAllowedError' || errorName === 'SecurityError') return 'denied';
  if (errorName === 'NotFoundError' || errorName === 'OverconstrainedError') return 'not-found';
  if (errorName === 'NotReadableError' || errorName === 'AbortError') return 'busy';
  return 'other';
}

const STARTING_MS = 25_000; // the first frames can be very slow while the tracker warms up
const RUNNING_MS = 5_000;
const TICK_GAP_MS = 4_000; // checks further apart than this mean the computer or tab was asleep
const FORGIVE_MS = 60_000;

export type Verdict = 'ok' | 'restart' | 'give-up';

/**
 * Call `progress` for every tracked frame and `check` about once a second. A picture that
 * stops gets one quiet restart; if it stops again soon after, the person is told.
 */
export class Watchdog {
  private last = 0;
  private checked = 0;
  private started = false;
  private restartedAt = -Infinity;

  /** A camera is (re)starting. */
  begin(now: number) {
    this.last = this.checked = now;
    this.started = false;
  }
  progress(now: number) {
    this.last = now;
    this.started = true;
  }
  check(now: number, hidden: boolean): Verdict {
    const slept = now - this.checked > TICK_GAP_MS;
    this.checked = now;
    if (hidden || slept) {
      this.last = now; // no pictures are expected from a hidden tab
      return 'ok';
    }
    if (now - this.last < (this.started ? RUNNING_MS : STARTING_MS)) return 'ok';
    this.last = now;
    if (now - this.restartedAt < FORGIVE_MS) return 'give-up';
    this.restartedAt = now;
    return 'restart';
  }
}
