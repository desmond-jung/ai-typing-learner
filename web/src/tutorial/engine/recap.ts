// The five lines at the end of a session.
import type { KeyId, PressEvent } from '../contracts';
import { fingerWords } from '../content/finger-map';
import { keyLabel } from '../content/keys';
import type { Mode } from './gates';
import { substitutions } from './habits';
import type { KeyState } from './key-states';

export interface RecapInput {
  presses: PressEvent[];
  mode: Mode;
  before: Record<KeyId, KeyState>;
  after: Record<KeyId, KeyState>;
  posture: number | null; // 0..1
  lastPosture: number | null;
  next: string;
}
export interface RecapLine {
  id: 'states' | 'streak' | 'substitution' | 'posture' | 'next';
  label: string;
  text: string;
}

export function bestStreak(ps: PressEvent[], mode: Mode): number {
  let best = 0;
  let run = 0;
  for (const p of ps) {
    const ok = p.keyCorrect && (mode === 'keys' || p.fingerCorrect !== false);
    run = ok ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

export const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : (xs[0] ?? ''));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function recap({ presses, mode, before, after, posture, lastPosture, next }: RecapInput): RecapLine[] {
  const changed = (to: KeyState) => Object.keys(after).filter((k) => after[k] === to && (before[k] ?? 'grey') !== to && !(to === 'yellow' && before[k] === 'green'));
  const parts = [
    changed('green').length && `${list(changed('green').map(keyLabel))}: mastered`,
    changed('yellow').length && `${list(changed('yellow').map(keyLabel))}: learning`,
  ].filter(Boolean) as string[];
  const top = substitutions(presses)[0];
  const pct = posture === null ? null : Math.round(posture * 100);
  const diff = pct !== null && lastPosture !== null ? pct - Math.round(lastPosture * 100) : null;
  return [
    { id: 'states', label: 'Keys', text: parts.length ? `${cap(parts.join('. '))}.` : 'No key changed colour this time. That takes a passed check.' },
    { id: 'streak', label: 'Best streak', text: presses.length ? `${bestStreak(presses, mode)} in a row${mode === 'camera' ? ' without a wrong key or finger' : ' without a wrong key'}.` : 'No typing this time, just hands.' },
    {
      id: 'substitution', label: 'Watch for',
      text: mode === 'keys' ? 'Finger checks need the camera.' : top ? `${cap(fingerWords(top.used))} on ${keyLabel(top.key)}, ${top.count} time${top.count === 1 ? '' : 's'}. It belongs to your ${fingerWords(top.want)}.` : 'No wrong fingers seen.',
    },
    {
      id: 'posture', label: 'Posture',
      text: pct === null ? 'Not measured.' : `Good ${pct}% of the time${diff === null ? '' : diff === 0 ? ', the same as last session' : `, ${Math.abs(diff)} points ${diff > 0 ? 'up' : 'down'} on last session`}.`,
    },
    { id: 'next', label: 'Next time', text: next },
  ];
}
