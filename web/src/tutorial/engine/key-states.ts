// Grey: not taught yet. Yellow: learning. Green: its gate was passed, fingers and all, in two
// separate sessions, and it has been used in the last week.
import type { KeyId } from '../contracts';

export type KeyState = 'grey' | 'yellow' | 'green';
export const DECAY_MS = 7 * 86_400_000;

export interface GatePass {
  at: number; // Date.now()
  sessionId: string;
  keys: KeyId[];
  /** Passed on fingers (true), or on keys only, without the camera. */
  fingers: boolean;
}

/** Pure, so states can always be rebuilt from the history. */
export function keyStates(introduced: Iterable<KeyId>, passes: GatePass[], lastPractised: Record<KeyId, number>, now: number): Record<KeyId, KeyState> {
  const out: Record<KeyId, KeyState> = {};
  for (const k of introduced) {
    const good = passes.filter((p) => p.fingers && p.keys.includes(k));
    const last = Math.max(lastPractised[k] ?? 0, ...good.map((p) => p.at));
    out[k] = new Set(good.map((p) => p.sessionId)).size >= 2 && now - last < DECAY_MS ? 'green' : 'yellow';
  }
  return out;
}
