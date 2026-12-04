// What the ghost hands demonstrate for a lesson, taken from the lesson's own data.
import type { KeyId, LessonDefinition } from '../contracts';
import { fingerFor, shiftFor, type Fingering } from '../content/finger-map';
import { strokeFor } from '../content/keys';
import type { Move } from './scene';

export function moveFor(key: KeyId, shift: KeyId | null, alt?: Fingering): Move {
  return { key, finger: fingerFor(key, alt), hold: shift ? { key: shift, finger: fingerFor(shift, alt) } : undefined };
}
/** Up to eight moves: the new keys, or the characters the first drill is about. */
export function seeMoves(l: LessonDefinition, alt?: Fingering): Move[] {
  if (!l.gate.windowPresses) return []; // posture: the hands just rest
  const shifty = l.newKeys.some((k) => k.startsWith('Shift'));
  const chars = [...new Set(l.drills.map((d) => d.text ?? '').join(''))].filter((c) => {
    const s = strokeFor(c)!;
    return !l.newKeys.length ? c !== ' ' : l.newKeys.includes(s.key) || (shifty && s.shift);
  });
  if (!chars.length) return l.newKeys.map((k) => moveFor(k, null, alt));
  const order = (c: string) => (l.newKeys.indexOf(strokeFor(c)!.key) + 100) % 100;
  return (l.newKeys.length && !shifty ? chars.sort((a, b) => order(a) - order(b)) : chars).slice(0, 8).map((c) => {
    const s = strokeFor(c)!;
    return moveFor(s.key, s.shift ? shiftFor(s.key, alt) : null, alt);
  });
}
