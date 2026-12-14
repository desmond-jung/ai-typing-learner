// Test configuration (persisted) and building a test from it.

import { newTest, type TestState } from './test';
import { generateDrill, generateFocusWords, generateWords, parseCustom, type TextOptions, type TextSource } from './words';

export type Mode = 'time' | 'words' | 'custom';
export type CaretStyle = 'line' | 'block' | 'underline';
export type { TextSource };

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
  /** Free = random everyday words; focus = biased toward weak units. */
  textSource: TextSource;
}

export const DEFAULT_CONFIG: TestConfig = {
  mode: 'words',
  time: 30,
  words: 25,
  punctuation: false,
  numbers: false,
  customText: 'The quick brown fox jumps over the lazy dog.',
  caret: 'line',
  textSource: 'free',
};

/** Words generated up front for a timed test; more are appended as you go. */
export const TIMED_CHUNK = 60;

export interface WeakHint {
  keys: string[];
  pairs: string[];
}

function gen(c: TestConfig, n: number, drill: string[] | null, weak: WeakHint | null): string[] {
  const opts: TextOptions = { punctuation: c.punctuation, numbers: c.numbers };
  if (drill) return generateDrill(drill, n, opts);
  if (c.mode !== 'custom' && c.textSource === 'focus' && weak) return generateFocusWords(n, weak, opts);
  return generateWords(n, opts);
}

export function buildTest(c: TestConfig, drill: string[] | null, weak: WeakHint | null = null): TestState {
  if (c.mode === 'time') return newTest(gen(c, TIMED_CHUNK, drill, weak), c.time);
  if (c.mode === 'custom') {
    const words = parseCustom(c.customText);
    return newTest(words.length ? words : parseCustom(DEFAULT_CONFIG.customText));
  }
  return newTest(gen(c, c.words, drill, weak));
}

export function moreWords(c: TestConfig, drill: string[] | null, n: number, weak: WeakHint | null = null): string[] {
  return gen(c, n, drill, weak);
}

export function describe(c: TestConfig, drill: string[] | null): string {
  const parts = [c.mode === 'time' ? `time ${c.time}s` : c.mode === 'words' ? `words ${c.words}` : 'custom'];
  if (c.mode !== 'custom') {
    parts.push(c.textSource === 'focus' ? 'for you' : 'random');
    if (c.punctuation) parts.push('punctuation');
    if (c.numbers) parts.push('numbers');
  }
  if (drill) parts.push(`drill ${drill.join('')}`);
  return parts.join(' · ');
}
