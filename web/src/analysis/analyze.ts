// Post-test analysis: per-key speed and misses, slow transitions, per-word
// letter timing, and how form (wrist bent) lines up with errors and speed.
//
// Timing model: the "time to press a key" is the gap between the previous
// keystroke and this one. In "good", the time for `d` is the gap between the
// second `o` and `d`. Only clean transitions count toward speed: both strokes
// correct, no backspace in between, and gap <= PAUSE_MS. Corrections and
// pauses would otherwise swamp the numbers.

import type { Keystroke, TestState } from '../typing/test';

export const PAUSE_MS = 2000;
export const MIN_SAMPLES = 2;

export interface KeyStat {
  key: string;
  attempts: number;
  errors: number;
  errorRate: number;
  latencies: number[];
  medianMs: number | null;
  confusions: Record<string, number>; // typed-instead -> count
}

export interface BigramStat {
  from: string;
  to: string;
  count: number;
  medianMs: number;
}

export interface LetterTiming {
  char: string;
  ms: number | null;
  error: boolean;
}

export interface WordStat {
  word: string;
  letters: LetterTiming[];
  avgMs: number;
  slowestIndex: number;
}

export interface FormSplit {
  strokes: number;
  errorRate: number;
  medianMs: number | null;
}

export interface FormAnalysis {
  strokesTracked: number;
  pctBent: { Left: number | null; Right: number | null };
  pctHighLift: number | null;
  bent: FormSplit;
  neutral: FormSplit;
}

export interface Analysis {
  durationS: number;
  wpm: number;
  rawWpm: number;
  accuracy: number;
  charStrokes: number;
  errors: number;
  overallMedianMs: number | null;
  keys: Record<string, KeyStat>;
  slowestKeys: KeyStat[];
  mostMissed: KeyStat[];
  slowestBigrams: BigramStat[];
  slowestWords: WordStat[];
  form: FormAnalysis | null;
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export const keyLabel = (k: string) => (k === ' ' ? 'space' : k);

const anyBent = (k: Keystroke) => !!(k.form?.Left?.bent || k.form?.Right?.bent);
const hasForm = (k: Keystroke) => !!(k.form && (k.form.Left || k.form.Right));

export function analyze(state: TestState): Analysis {
  const strokes = state.keystrokes;
  const chars = strokes.filter((k) => k.kind === 'char');
  const keys: Record<string, KeyStat> = {};
  const bigrams: Record<string, { from: string; to: string; lat: number[] }> = {};
  const cleanLatencyAt: Record<number, number> = {};
  const errorAt = new Set<number>();
  const cleanLatencies: number[] = [];
  const latencyOf = new Map<Keystroke, number>();

  const stat = (key: string) =>
    (keys[key] ??= { key, attempts: 0, errors: 0, errorRate: 0, latencies: [], medianMs: null, confusions: {} });

  strokes.forEach((s, i) => {
    if (s.kind !== 'char' || s.expected === undefined) return;
    const k = stat(s.expected.toLowerCase());
    k.attempts++;
    if (!s.correct) {
      k.errors++;
      k.confusions[s.typed] = (k.confusions[s.typed] ?? 0) + 1;
      errorAt.add(s.index);
      return;
    }
    const prev = strokes[i - 1];
    if (!prev || prev.kind !== 'char' || !prev.correct) return;
    const gap = s.t - prev.t;
    if (gap > PAUSE_MS) return;
    k.latencies.push(gap);
    cleanLatencies.push(gap);
    cleanLatencyAt[s.index] = gap;
    latencyOf.set(s, gap);
    const from = prev.expected.toLowerCase();
    const to = s.expected.toLowerCase();
    (bigrams[from + to] ??= { from, to, lat: [] }).lat.push(gap);
  });

  for (const k of Object.values(keys)) {
    k.errorRate = k.attempts ? k.errors / k.attempts : 0;
    k.medianMs = median(k.latencies);
  }

  const slowestKeys = Object.values(keys)
    .filter((k) => k.latencies.length >= MIN_SAMPLES)
    .sort((a, b) => b.medianMs! - a.medianMs!)
    .slice(0, 8);

  const mostMissed = Object.values(keys)
    .filter((k) => k.errors > 0)
    .sort((a, b) => b.errors - a.errors || b.errorRate - a.errorRate)
    .slice(0, 8);

  const slowestBigrams = Object.values(bigrams)
    .filter((b) => b.lat.length >= MIN_SAMPLES)
    .map((b) => ({ from: b.from, to: b.to, count: b.lat.length, medianMs: median(b.lat)! }))
    .sort((a, b) => b.medianMs - a.medianMs)
    .slice(0, 8);

  // Per-word letter timing ("g 180ms, o 120ms, o 95ms, d 410ms").
  const words: WordStat[] = [];
  let start = 0;
  for (const word of state.target.split(' ')) {
    const letters = [...word].map((char, j) => ({
      char,
      ms: cleanLatencyAt[start + j] ?? null,
      error: errorAt.has(start + j),
    }));
    const timed = letters.filter((l) => l.ms !== null);
    if (timed.length >= 2) {
      let slowestIndex = 0;
      letters.forEach((l, j) => {
        if ((l.ms ?? -1) > (letters[slowestIndex].ms ?? -1)) slowestIndex = j;
      });
      words.push({ word, letters, avgMs: timed.reduce((s, l) => s + l.ms!, 0) / timed.length, slowestIndex });
    }
    start += word.length + 1;
  }
  const slowestWords = words.sort((a, b) => b.avgMs - a.avgMs).slice(0, 5);

  // Form vs typing.
  let form: FormAnalysis | null = null;
  const tracked = chars.filter(hasForm);
  if (tracked.length > 0) {
    const split = (xs: Keystroke[]): FormSplit => ({
      strokes: xs.length,
      errorRate: xs.length ? xs.filter((k) => !k.correct).length / xs.length : 0,
      medianMs: median(xs.filter((k) => latencyOf.has(k)).map((k) => latencyOf.get(k)!)),
    });
    const pct = (side: 'Left' | 'Right') => {
      const seen = tracked.filter((k) => k.form![side]);
      return seen.length ? (100 * seen.filter((k) => k.form![side]!.bent).length) / seen.length : null;
    };
    form = {
      strokesTracked: tracked.length,
      pctBent: { Left: pct('Left'), Right: pct('Right') },
      pctHighLift:
        (100 * tracked.filter((k) => k.form!.Left?.highLift || k.form!.Right?.highLift).length) / tracked.length,
      bent: split(tracked.filter(anyBent)),
      neutral: split(tracked.filter((k) => !anyBent(k))),
    };
  }

  const durationS =
    state.startedAt !== null && state.finishedAt !== null ? (state.finishedAt - state.startedAt) / 1000 : 0;
  const minutes = durationS / 60;
  let correctChars = 0;
  for (let i = 0; i < state.typed.length; i++) if (state.typed[i] === state.target[i]) correctChars++;
  const errors = chars.filter((k) => !k.correct).length;

  return {
    durationS,
    wpm: minutes > 0 ? correctChars / 5 / minutes : 0,
    rawWpm: minutes > 0 ? state.typed.length / 5 / minutes : 0,
    accuracy: chars.length ? (100 * (chars.length - errors)) / chars.length : 0,
    charStrokes: chars.length,
    errors,
    overallMedianMs: median(cleanLatencies),
    keys,
    slowestKeys,
    mostMissed,
    slowestBigrams,
    slowestWords,
    form,
  };
}

/** Keys worth drilling: slowest relative to your median, plus most missed. */
export function weakKeys(a: Analysis, n = 5): string[] {
  const out: string[] = [];
  for (const k of [...a.mostMissed.slice(0, 3), ...a.slowestKeys]) {
    if (k.key !== ' ' && !out.includes(k.key)) out.push(k.key);
    if (out.length >= n) break;
  }
  return out;
}
