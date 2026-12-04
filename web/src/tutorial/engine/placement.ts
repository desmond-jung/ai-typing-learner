// Where to start, from the 30-second baseline. Never shown as a grade.
import type { PressEvent } from '../contracts';
import { rowOf, type RowName } from '../content/keys';
import { fingerAccuracy, keyAccuracy, wpm, type Mode } from './gates';

export interface Placement {
  lesson: string;
  why: string;
  /** Types quickly already, with fingers of their own: rebuild, don't start from nothing. */
  rebuild: boolean;
}
const ENOUGH = 5;

export function place(ps: PressEvent[], mode: Mode): Placement {
  const speed = wpm(ps) ?? 0;
  const keys = keyAccuracy(ps) ?? 0;
  const start = (lesson: string, why: string, rebuild = false): Placement => ({ lesson, why, rebuild });
  if (mode === 'keys') {
    // Without the camera there's no telling which fingers were used, so only a confident typist skips ahead.
    if (speed >= 40 && keys >= 0.95) return start('1.1', 'You already type quickly. Without the camera I can’t see your fingers, so start at the home row and move through it fast.', true);
    return start('0.1', 'Start at the beginning: hands first, then one pair of keys at a time.');
  }
  const good = (row: RowName, at: number) => {
    const on = ps.filter((p) => rowOf(p.targetKey) === row && p.fingerCorrect !== null);
    return on.length >= ENOUGH && fingerAccuracy(on)! >= at;
  };
  if (!good('home', 0.9)) {
    const quick = speed >= 30;
    return quick
      ? start('1.1', 'You type quickly, with your own choice of fingers. Start at the home row and rebuild from there.', true)
      : start('0.1', 'Start at the beginning: hands first, then one pair of keys at a time.');
  }
  if (!good('top', 0.9)) return start('2.1', 'Your home row is solid. Start with the top row.');
  if (!good('bottom', 0.9)) return start('3.1', 'Your home and top rows are solid. Start with the bottom row.');
  if (keys >= 0.95 && speed >= 30) return start('5.1', 'You already use the right fingers. Start with fluency; the earlier lessons stay open.');
  return start('4.1', 'You know where the letters are. Start with capitals, numbers and symbols.');
}
