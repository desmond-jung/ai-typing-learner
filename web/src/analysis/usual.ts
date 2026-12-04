// What's normal for each kind of key-to-key movement, so that only what is slow
// for *this* typist's speed gets called slow. Everyone takes longer on two keys
// with one finger; slow typists find double letters easy, fast ones find them hard.
//
// The numbers are averages over a sample of 5,400 people from the Aalto / Cambridge
// "136 million keystrokes" study (Dhakal et al. 2018), as multiples of each person's
// usual gap between letters.

import { expectedFingers, type FingerId, type Hand } from '../typing/fingerMap';

export type Move = 'double' | 'same-finger' | 'same-hand' | 'switch' | 'start';

const SPEED = [86, 102, 120, 144, 176, 220, 285]; // usual gap between letters, ms
const USUAL: Record<Move, number[]> = {
  double: [1.6, 1.41, 1.25, 1.09, 0.96, 0.81, 0.67],
  'same-finger': [1.51, 1.49, 1.43, 1.36, 1.28, 1.19, 1.12],
  'same-hand': [1.0, 1.02, 1.06, 1.09, 1.11, 1.11, 1.09],
  switch: [0.97, 0.95, 0.94, 0.93, 0.97, 1.05, 1.1],
  start: [1.26, 1.3, 1.33, 1.42, 1.61, 1.91, 2.04], // the first letter of a word, after the space
};

/** How long this kind of movement usually takes, compared with the typist's usual gap. */
export function usualRatio(move: Move, baseMs: number): number {
  const ys = USUAL[move];
  const i = SPEED.findIndex((s) => baseMs < s);
  if (i === 0) return ys[0];
  if (i < 0) return ys[ys.length - 1];
  return ys[i - 1] + ((ys[i] - ys[i - 1]) * (baseMs - SPEED[i - 1])) / (SPEED[i] - SPEED[i - 1]);
}

export const fingerOf = (key: string): FingerId => expectedFingers(key)[0];
export const handOf = (key: string) => fingerOf(key).split(':')[0] as Hand;

/** The kind of movement between two letters; a space first means the start of a word. */
export function moveOf(pair: string): Move {
  const [a, b] = pair;
  if (a === ' ') return 'start';
  if (a === b) return 'double';
  if (fingerOf(a) === fingerOf(b)) return 'same-finger';
  return handOf(a) === handOf(b) ? 'same-hand' : 'switch';
}
