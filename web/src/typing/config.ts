// Test configuration (persisted) and building a test from it.

import { newTest, type TestState } from './test';
import { generateDrill, generateWords, parseCustom, type TextOptions } from './words';

export type Mode = 'time' | 'words' | 'custom';
export type CaretStyle = 'line' | 'block' | 'underline';

export const TIME_OPTIONS = [15, 30, 60, 120] as const;
export const WORD_OPTIONS = [10, 25, 50, 100] as const;

export interface TestConfig {
  mode: Mode;
  time: number;
  words: number;
  punctuation: boolean;
  numbers: boolean;
  customText: string;
  caret: CaretStyle;
}

export const DEFAULT_CONFIG: TestConfig = {
  mode: 'words',
  time: 30,
  words: 25,
  punctuation: false,
  numbers: false,
  customText: 'The quick brown fox jumps over the lazy dog.',
  caret: 'line',
};

/** Words generated up front for a timed test; more are appended as you go. */
export const TIMED_CHUNK = 60;

export function buildTest(c: TestConfig, drill: string[] | null): TestState {
  const opts: TextOptions = { punctuation: c.punctuation, numbers: c.numbers };
  const gen = (n: number) => (drill ? generateDrill(drill, n, opts) : generateWords(n, opts));
  if (c.mode === 'time') return newTest(gen(TIMED_CHUNK), c.time);
  if (c.mode === 'custom') {
    const words = parseCustom(c.customText);
    return newTest(words.length ? words : parseCustom(DEFAULT_CONFIG.customText));
  }
  return newTest(gen(c.words));
}

export function moreWords(c: TestConfig, drill: string[] | null, n: number): string[] {
  const opts: TextOptions = { punctuation: c.punctuation, numbers: c.numbers };
  return drill ? generateDrill(drill, n, opts) : generateWords(n, opts);
}

export function describe(c: TestConfig, drill: string[] | null): string {
  const parts = [c.mode === 'time' ? `time ${c.time}s` : c.mode === 'words' ? `words ${c.words}` : 'custom'];
  if (c.mode !== 'custom') {
    if (c.punctuation) parts.push('punctuation');
    if (c.numbers) parts.push('numbers');
  }
  if (drill) parts.push(`drill ${drill.join('')}`);
  return parts.join(' · ');
}
