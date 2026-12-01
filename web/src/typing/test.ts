// Typing test state machine. Pure: (state, key, time, form) -> state.

import type { FormSnapshot } from '../vision/formTracker';

export interface Keystroke {
  t: number; // performance.now() ms
  kind: 'char' | 'backspace';
  index: number; // position in the target text this stroke typed (or deleted)
  expected: string;
  typed: string; // '' for backspace
  correct: boolean;
  form: FormSnapshot | null;
}

export interface TestState {
  target: string;
  typed: string;
  keystrokes: Keystroke[];
  startedAt: number | null;
  finishedAt: number | null;
}

export const newTest = (target: string): TestState => ({
  target,
  typed: '',
  keystrokes: [],
  startedAt: null,
  finishedAt: null,
});

export function applyKey(state: TestState, key: string, t: number, form: FormSnapshot | null): TestState {
  if (state.finishedAt !== null) return state;

  if (key === 'Backspace') {
    if (state.typed.length === 0) return state;
    const index = state.typed.length - 1;
    return {
      ...state,
      typed: state.typed.slice(0, -1),
      keystrokes: [
        ...state.keystrokes,
        { t, kind: 'backspace', index, expected: state.target[index], typed: '', correct: true, form },
      ],
    };
  }

  if (key.length !== 1 || state.typed.length >= state.target.length) return state;
  const index = state.typed.length;
  const expected = state.target[index];
  const typed = state.typed + key;
  return {
    ...state,
    typed,
    keystrokes: [...state.keystrokes, { t, kind: 'char', index, expected, typed: key, correct: key === expected, form }],
    startedAt: state.startedAt ?? t,
    // Finish once the end is reached with a correct final character; a wrong
    // last character leaves the test open so it can be fixed with backspace.
    finishedAt: typed.length === state.target.length && key === expected ? t : null,
  };
}

/** Live numbers shown while typing. */
export function liveStats(state: TestState, now: number) {
  const chars = state.keystrokes.filter((k) => k.kind === 'char');
  const correctStrokes = chars.filter((k) => k.correct).length;
  const end = state.finishedAt ?? now;
  const minutes = state.startedAt === null ? 0 : (end - state.startedAt) / 60000;
  let correctChars = 0;
  for (let i = 0; i < state.typed.length; i++) if (state.typed[i] === state.target[i]) correctChars++;
  return {
    wpm: minutes > 0 ? correctChars / 5 / minutes : 0,
    accuracy: chars.length ? (100 * correctStrokes) / chars.length : 100,
    progress: state.typed.length / state.target.length,
    elapsedS: minutes * 60,
  };
}
