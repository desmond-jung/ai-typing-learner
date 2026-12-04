// Drills made by rule, only ever from keys already taught.
import type { KeyId, LessonDefinition } from '../contracts';
import { fingerFor, HOME_KEYS } from '../content/finger-map';
import { charFor, strokeFor } from '../content/keys';
import { learnedKeysUpTo, LESSONS } from '../content/lessons';
import { WORDS } from '../../typing/words';

export type Rng = () => number;
const pick = <T,>(xs: T[], rng: Rng): T => xs[Math.floor(rng() * xs.length)];

export const canType = (text: string, known: Set<KeyId>) =>
  [...text].every((c) => {
    const s = strokeFor(c);
    return !!s && known.has(s.key) && (!s.shift || known.has('ShiftLeft'));
  });

const POOL = [
  ...new Set([
    ...LESSONS.flatMap((l) => l.drills.filter((d) => d.kind === 'word-ladder').flatMap((d) => (d.text ?? '').split(/\s+/)))
      .map((w) => w.replace(/[^a-z]/g, ''))
      .filter((w) => w.length > 1),
    ...WORDS,
  ]),
];
export const wordsFor = (known: Set<KeyId>) => POOL.filter((w) => canType(w, known));

const isShift = (k: KeyId) => k.startsWith('Shift');
const letter = (k: KeyId) => /^Key[A-Z]$/.test(k) || k === 'Semicolon';

/** Fresh practice on `focus` keys, mixed with keys already known. At least `presses` of them. */
export function focusText(focus: KeyId[], known: Set<KeyId>, presses: number, rng: Rng): string {
  const spaced = known.has('Space');
  const chars = focus.filter((k) => !isShift(k) && k !== 'Space').map((k) => charFor(k)!);
  const shift = focus.some(isShift);
  const words = wordsFor(known);
  const withFocus = words.filter((w) => chars.some((c) => w.includes(c)));
  const letters = [...known].filter(letter).map((k) => charFor(k)!);
  const out: string[] = [];
  let hits = 0;
  while (hits < presses && out.length < 400) {
    let token = '';
    if (shift) {
      const w = pick(words, rng).slice(0, rng() < 0.6 ? 2 : 5);
      token = w[0].toUpperCase() + w.slice(1);
      hits++;
    } else if (withFocus.length >= 4 && rng() < 0.5) token = pick(withFocus, rng);
    else if (chars.length) {
      // the new key, next to the home key its finger comes from
      const n = 3 + Math.floor(rng() * 2);
      for (let i = 0; i < n; i++) {
        const c = pick(chars, rng);
        const home = charFor(HOME_KEYS[fingerFor(strokeFor(c)!.key)])!;
        const other = known.has(strokeFor(home)!.key) && home !== ' ' ? home : c;
        token += i % 2 ? (rng() < 0.3 && letters.length ? pick(letters, rng) : other) : c;
      }
    } else token = words.length ? pick(words, rng) : pick(letters, rng).repeat(3);
    if (token === out.at(-1)) continue;
    hits += [...token].filter((c) => chars.includes(c)).length + (focus.includes('Space') || !focus.length ? 1 : 0);
    if (!focus.length) hits += token.length - 1;
    out.push(token);
  }
  return out.join(spaced ? ' ' : '');
}

/** Plain writing from known words; with capitals and punctuation once those are taught. */
export function proseText(known: Set<KeyId>, presses: number, rng: Rng): string {
  const words = wordsFor(known);
  if (words.length < 12) return focusText([], known, presses, rng);
  let text = '';
  while (text.length < presses) {
    const n = 5 + Math.floor(rng() * 5);
    const s: string[] = [];
    while (s.length < n) {
      const w = pick(words, rng);
      if (w !== s.at(-1)) s.push(w);
    }
    let line = s.join(' ');
    if (known.has('Comma') && rng() < 0.4) line = s.slice(0, 3).join(' ') + ', ' + s.slice(3).join(' ');
    if (known.has('ShiftLeft')) line = line[0].toUpperCase() + line.slice(1);
    if (known.has('Period')) line += '.';
    text += (text ? ' ' : '') + line;
  }
  return text;
}

/** The gate's own text: never seen before, and long enough to fill its window. */
export function lockText(l: LessonDefinition, known: Set<KeyId>, rng: Rng, presses = l.gate.windowPresses + 4): string {
  if (l.newKeys.length) return focusText(l.newKeys, known, presses, rng);
  if (l.phase === 7) return focusText([...new Set([...(l.drills[0].text ?? '')].map((c) => strokeFor(c)!.key))].filter((k) => k !== 'Space'), known, presses, rng);
  return proseText(known, presses, rng);
}

/** Ten slow presses of one key, coming back to its finger's home key in between. */
export function microText(key: KeyId, known: Set<KeyId>): string {
  if (isShift(key)) return key === 'ShiftRight' ? 'F D S A G F D S A G' : 'J K L H J K L H J K';
  const c = charFor(key)!;
  const home = charFor(HOME_KEYS[fingerFor(key)])!;
  const gap = known.has('Space') && c !== ' ' ? ' ' : '';
  if (c === ' ') return 'f j f j f j f j f j f';
  if (c === home || !known.has(strokeFor(home)!.key) || home === ' ') return Array(5).fill(c + c).join(gap);
  return Array(5).fill(`${c}${home}${c}`).join(gap);
}

/** Every key a lesson may use. */
export const knownFor = (l: LessonDefinition) => learnedKeysUpTo(l.id);
