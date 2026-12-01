// Post-test analysis: per-key speed and misses, slow transitions, per-word
// letter timing, a per-second timeline, and how form (wrist bent) lines up
// with errors and speed.
//
// Timing model: the "time to press" a key is the gap between the previous
// keystroke and this one. In "good", the time for `d` is the gap between the
// second `o` and `d`. Only clean transitions count toward speed: both strokes
// correct, no backspace in between, and gap <= PAUSE_MS.
//
// Every non-backspace keystroke has an "expected key":
// - a letter typed into a word position -> that position's letter
// - an extra letter past the end of a word -> space (you should have moved on)
// - space pressed with letters still left -> the first skipped letter

import { charCounts, currentWord, type CharCounts, type Keystroke, type TestState } from '../typing/test';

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

export interface TimelinePoint {
  s: number; // seconds since start (end of the bucket)
  wpm: number; // running net WPM up to this second
  raw: number; // raw WPM within this second
  errors: number;
  bent: number | null; // fraction of tracked keystrokes in this second with a bent wrist
}

export interface Analysis {
  durationS: number;
  wpm: number;
  rawWpm: number;
  accuracy: number;
  consistency: number | null;
  chars: CharCounts;
  strokes: number;
  errors: number;
  overallMedianMs: number | null;
  keys: Record<string, KeyStat>;
  slowestKeys: KeyStat[];
  mostMissed: KeyStat[];
  slowestBigrams: BigramStat[];
  slowestWords: WordStat[];
  timeline: TimelinePoint[];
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

export function expectedKey(s: Keystroke, words: string[]): string {
  if (s.kind === 'space') return s.correct ? ' ' : (words[s.word][s.pos] ?? ' ').toLowerCase();
  return s.expected === '' ? ' ' : s.expected.toLowerCase();
}

export function analyze(state: TestState): Analysis {
  const all = state.keystrokes;
  const strokes = all.filter((k) => k.kind !== 'backspace');
  const keys: Record<string, KeyStat> = {};
  const bigrams: Record<string, { from: string; to: string; lat: number[] }> = {};
  const cleanLatencyAt = new Map<string, number>();
  const errorAt = new Set<string>();
  const cleanLatencies: number[] = [];
  const latencyOf = new Map<Keystroke, number>();

  const stat = (key: string) =>
    (keys[key] ??= { key, attempts: 0, errors: 0, errorRate: 0, latencies: [], medianMs: null, confusions: {} });

  all.forEach((s, i) => {
    if (s.kind === 'backspace') return;
    const key = expectedKey(s, state.words);
    const k = stat(key);
    k.attempts++;
    if (!s.correct) {
      k.errors++;
      k.confusions[s.typed] = (k.confusions[s.typed] ?? 0) + 1;
      if (s.kind === 'space' || s.expected !== '') errorAt.add(`${s.word}:${s.pos}`);
      return;
    }
    const prev = all[i - 1];
    if (!prev || prev.kind === 'backspace' || !prev.correct) return;
    const gap = s.t - prev.t;
    if (gap > PAUSE_MS) return;
    k.latencies.push(gap);
    cleanLatencies.push(gap);
    latencyOf.set(s, gap);
    if (s.kind === 'char') cleanLatencyAt.set(`${s.word}:${s.pos}`, gap);
    const from = expectedKey(prev, state.words);
    (bigrams[from + key] ??= { from, to: key, lat: [] }).lat.push(gap);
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
  for (let w = 0; w <= currentWord(state); w++) {
    const word = state.words[w];
    const letters = [...word].map((char, j) => ({
      char,
      ms: cleanLatencyAt.get(`${w}:${j}`) ?? null,
      error: errorAt.has(`${w}:${j}`),
    }));
    const timed = letters.filter((l) => l.ms !== null);
    if (timed.length < 2) continue;
    let slowestIndex = 0;
    letters.forEach((l, j) => {
      if ((l.ms ?? -1) > (letters[slowestIndex].ms ?? -1)) slowestIndex = j;
    });
    words.push({ word, letters, avgMs: timed.reduce((sum, l) => sum + l.ms!, 0) / timed.length, slowestIndex });
  }
  const slowestWords = words.sort((a, b) => b.avgMs - a.avgMs).slice(0, 5);

  // Form vs typing.
  let form: FormAnalysis | null = null;
  const tracked = strokes.filter(hasForm);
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
      pctHighLift: (100 * tracked.filter((k) => k.form!.Left?.highLift || k.form!.Right?.highLift).length) / tracked.length,
      bent: split(tracked.filter(anyBent)),
      neutral: split(tracked.filter((k) => !anyBent(k))),
    };
  }

  const durationS =
    state.startedAt !== null && state.finishedAt !== null ? (state.finishedAt - state.startedAt) / 1000 : 0;

  // Per-second timeline.
  const timeline: TimelinePoint[] = [];
  if (state.startedAt !== null && durationS > 0) {
    const buckets = Math.max(1, Math.ceil(durationS - 1e-9));
    let cumCorrect = 0;
    let idx = 0;
    for (let b = 1; b <= buckets; b++) {
      const endS = Math.min(b, durationS);
      const endT = state.startedAt + endS * 1000;
      const inBucket: Keystroke[] = [];
      while (idx < strokes.length && strokes[idx].t <= endT + 1e-6) inBucket.push(strokes[idx++]);
      cumCorrect += inBucket.filter((k) => k.correct).length;
      const span = endS - (b - 1);
      const formed = inBucket.filter(hasForm);
      timeline.push({
        s: endS,
        wpm: cumCorrect / 5 / (endS / 60),
        raw: span > 0 ? inBucket.length / 5 / (span / 60) : 0,
        errors: inBucket.filter((k) => !k.correct).length,
        bent: formed.length ? formed.filter(anyBent).length / formed.length : null,
      });
    }
  }
  // Consistency: how steady raw speed was second to second (100 = perfectly even).
  const raws = timeline.filter((p) => p.s >= 1).map((p) => p.raw);
  let consistency: number | null = null;
  if (raws.length >= 3) {
    const mean = raws.reduce((a, b) => a + b, 0) / raws.length;
    const sd = Math.sqrt(raws.reduce((a, b) => a + (b - mean) ** 2, 0) / raws.length);
    consistency = mean > 0 ? Math.max(0, Math.min(100, 100 * (1 - sd / mean))) : 0;
  }

  const chars = charCounts(state);
  const minutes = durationS / 60;
  const errors = strokes.filter((k) => !k.correct).length;
  const typedChars = state.input.reduce((n, w) => n + w.length, 0) + chars.spaces;

  return {
    durationS,
    wpm: minutes > 0 ? (chars.correct + chars.correctSpaces) / 5 / minutes : 0,
    rawWpm: minutes > 0 ? typedChars / 5 / minutes : 0,
    accuracy: strokes.length ? (100 * (strokes.length - errors)) / strokes.length : 0,
    consistency,
    chars,
    strokes: strokes.length,
    errors,
    overallMedianMs: median(cleanLatencies),
    keys,
    slowestKeys,
    mostMissed,
    slowestBigrams,
    slowestWords,
    timeline,
    form,
  };
}

/** Keys worth drilling: most missed first, then slowest. Letters only. */
export function weakKeys(a: Analysis, n = 5): string[] {
  const out: string[] = [];
  for (const k of [...a.mostMissed.slice(0, 3), ...a.slowestKeys]) {
    if (/^[a-z]$/.test(k.key) && !out.includes(k.key)) out.push(k.key);
    if (out.length >= n) break;
  }
  return out;
}
