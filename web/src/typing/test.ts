// Word-based typing test state machine. Pure: (state, key, time, form) -> state.
//
// Behaviour:
// - Letters are typed into the current word. Letters past the end of the word
//   are "extra" (shown in red, capped at MAX_EXTRA).
// - Space moves to the next word, even mid-word; the letters skipped are
//   counted as missed. Space at the start of a word is ignored.
// - Backspace deletes within the current word. At the start of a word it moves
//   back into the previous word only if that word has a mistake.
// - "DeleteWord" (Ctrl+Backspace) clears the current word, or the previous
//   incorrect word when the current one is empty.
// - Word/custom tests finish as soon as the last position of the last word is
//   typed (right or wrong), or space is pressed on the last word. Timed tests
//   finish when the time runs out.

import type { FormSnapshot } from '../vision/formTracker';

export const MAX_EXTRA = 12;

export interface Keystroke {
  t: number; // performance.now() ms
  kind: 'char' | 'space' | 'backspace';
  word: number;
  /** char: index typed into; space: letters typed when committing; backspace: index removed (-1 = moved/cleared). */
  pos: number;
  /** Target char at that position; ' ' for space; '' for an extra letter. */
  expected: string;
  typed: string;
  correct: boolean;
  form: FormSnapshot | null;
}

export interface TestState {
  words: string[];
  /** What was typed for each word reached; the last entry is the current word. */
  input: string[];
  keystrokes: Keystroke[];
  startedAt: number | null;
  finishedAt: number | null;
  timeLimitS: number | null;
}

export const newTest = (words: string[], timeLimitS: number | null = null): TestState => ({
  words,
  input: [''],
  keystrokes: [],
  startedAt: null,
  finishedAt: null,
  timeLimitS,
});

export const currentWord = (s: TestState) => s.input.length - 1;

/** End a timed test exactly at its time limit. */
export function finishTimed(s: TestState): TestState {
  if (s.finishedAt !== null || s.startedAt === null || s.timeLimitS === null) return s;
  return { ...s, finishedAt: s.startedAt + s.timeLimitS * 1000 };
}

export const appendWords = (s: TestState, more: string[]): TestState => ({ ...s, words: [...s.words, ...more] });

export function applyKey(state: TestState, key: string, t: number, form: FormSnapshot | null): TestState {
  if (state.finishedAt !== null) return state;
  if (state.timeLimitS !== null && state.startedAt !== null && t - state.startedAt >= state.timeLimitS * 1000) {
    return finishTimed(state);
  }

  const cur = currentWord(state);
  const typed = state.input[cur];
  const target = state.words[cur];
  const withInput = (input: string[], k: Keystroke, extra: Partial<TestState> = {}): TestState => ({
    ...state,
    input,
    keystrokes: [...state.keystrokes, k],
    ...extra,
  });

  if (key === ' ') {
    if (typed.length === 0) return state;
    const k: Keystroke = {
      t, kind: 'space', word: cur, pos: typed.length, expected: ' ', typed: ' ',
      correct: typed.length >= target.length, form,
    };
    if (cur === state.words.length - 1) return withInput(state.input, k, { finishedAt: t });
    return withInput([...state.input, ''], k);
  }

  if (key === 'Backspace' || key === 'DeleteWord') {
    const prevEditable = cur > 0 && state.input[cur - 1] !== state.words[cur - 1];
    if (typed.length > 0) {
      const input = [...state.input];
      input[cur] = key === 'Backspace' ? typed.slice(0, -1) : '';
      const pos = key === 'Backspace' ? typed.length - 1 : -1;
      return withInput(input, { t, kind: 'backspace', word: cur, pos, expected: target[pos] ?? '', typed: '', correct: true, form });
    }
    if (!prevEditable) return state;
    const input = state.input.slice(0, -1);
    if (key === 'DeleteWord') input[cur - 1] = '';
    return withInput(input, { t, kind: 'backspace', word: cur - 1, pos: -1, expected: '', typed: '', correct: true, form });
  }

  if (key.length !== 1) return state;
  if (typed.length >= target.length + MAX_EXTRA) return state;
  const pos = typed.length;
  const expected = target[pos] ?? '';
  const input = [...state.input];
  input[cur] = typed + key;
  const done = cur === state.words.length - 1 && input[cur].length >= target.length;
  return withInput(
    input,
    { t, kind: 'char', word: cur, pos, expected, typed: key, correct: key === expected, form },
    { startedAt: state.startedAt ?? t, finishedAt: done ? t : null },
  );
}

export interface CharCounts {
  correct: number;
  incorrect: number;
  extra: number;
  missed: number;
  correctSpaces: number;
  spaces: number;
}

/** Character breakdown of the final (or current) input. */
export function charCounts(s: TestState): CharCounts {
  const c: CharCounts = { correct: 0, incorrect: 0, extra: 0, missed: 0, correctSpaces: 0, spaces: 0 };
  const cur = currentWord(s);
  s.input.forEach((typed, i) => {
    const target = s.words[i];
    const committed = i < cur || (s.finishedAt !== null && typed.length > 0 && s.timeLimitS === null);
    for (let j = 0; j < Math.min(typed.length, target.length); j++) {
      if (typed[j] === target[j]) c.correct++;
      else c.incorrect++;
    }
    c.extra += Math.max(0, typed.length - target.length);
    if (committed) c.missed += Math.max(0, target.length - typed.length);
    if (i < cur) {
      c.spaces++;
      if (typed === target) c.correctSpaces++;
    }
  });
  return c;
}

/** Live numbers shown while typing. */
export function liveStats(s: TestState, now: number) {
  const strokes = s.keystrokes.filter((k) => k.kind !== 'backspace');
  const end = s.finishedAt ?? now;
  const elapsedS = s.startedAt === null ? 0 : (end - s.startedAt) / 1000;
  const c = charCounts(s);
  const minutes = elapsedS / 60;
  return {
    wpm: minutes > 0 ? (c.correct + c.correctSpaces) / 5 / minutes : 0,
    accuracy: strokes.length ? (100 * strokes.filter((k) => k.correct).length) / strokes.length : 100,
    elapsedS,
    remainingS: s.timeLimitS === null ? null : Math.max(0, s.timeLimitS - elapsedS),
    wordsDone: currentWord(s),
    progress: s.timeLimitS !== null ? Math.min(1, elapsedS / s.timeLimitS) : currentWord(s) / s.words.length,
  };
}
