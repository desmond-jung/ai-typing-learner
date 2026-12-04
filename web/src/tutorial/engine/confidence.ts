// The one place that decides how much to trust a finger read.
// Verdict: say it and score it. Check: ask, don't score. None: say nothing.
import type { FingerId, KeyId } from '../contracts';
import { fingerFor } from '../content/finger-map';
import { rowOf, type RowName } from '../content/keys';

export const VERDICT = 0.8;
export const CHECK = 0.55;

export type Trust = 'verdict' | 'check' | 'none';

/** From the tracking check: how often each finger was read correctly on each row. */
export type ReliabilityGrid = Partial<Record<`${FingerId}|${RowName}`, { n: number; ok: number }>>;
const ENOUGH = 5;
const RELIABLE = 0.9;

/** Fingers and rows the camera gets wrong too often on this setup: hints only there. */
export function hintOnly(grid: ReliabilityGrid | undefined, finger: FingerId, key: KeyId): boolean {
  const cell = grid?.[`${finger}|${rowOf(key)}`];
  return !!cell && cell.n >= ENOUGH && cell.ok / cell.n < RELIABLE;
}

/** `target` is the key asked for; its finger decides which part of the grid applies. */
export function trust(confidence: number, used: FingerId | null, target: KeyId, grid?: ReliabilityGrid): Trust {
  if (!used || confidence < CHECK) return 'none';
  if (confidence < VERDICT || hintOnly(grid, used, target) || hintOnly(grid, fingerFor(target), target)) return 'check';
  return 'verdict';
}
