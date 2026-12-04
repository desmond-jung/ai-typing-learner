// Numbers for the profile page, from past tests (oldest first).

import { groupsOf, type TestDetail } from '../analysis/habits';
import { moveOf, usualRatio } from '../analysis/usual';
import { generateWords } from '../typing/words';
import type { TestRecord } from './store';

export type Metric = 'wpm' | 'accuracy' | 'fingers';
const DAY = 86_400_000;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const values = (tests: TestRecord[], m: Metric) => tests.map((r) => r[m]).filter((v): v is number => v !== null);

/** Where you are now: the average of your last 10 tests. */
export const current = (tests: TestRecord[], m: Metric) => mean(values(tests, m).slice(-10));

/** How much better than the 10 tests before that; null until there are enough. */
export function change(tests: TestRecord[], m: Metric): number | null {
  const v = values(tests, m);
  return v.length < 20 ? null : mean(v.slice(-10))! - mean(v.slice(-20, -10))!;
}

/** Calendar day number, unaffected by clock changes. */
const dayOf = (t: number) => {
  const d = new Date(t);
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);
};
export const testsToday = (tests: TestRecord[], now = Date.now()) => tests.filter((r) => dayOf(r.t) === dayOf(now)).length;

/** Days in a row with a test. Today not being done yet doesn't break it. */
export function streak(tests: TestRecord[], now = Date.now()): number {
  const days = new Set(tests.map((r) => dayOf(r.t)));
  let d = dayOf(now);
  if (!days.has(d)) d--;
  let n = 0;
  while (days.has(d--)) n++;
  return n;
}

/** Days until the goal at the recent rate of progress; null when that can't honestly be said. */
export function daysToGoal(tests: TestRecord[], m: Metric, goal: number, now = Date.now()): number | null {
  const pts = tests.filter((r) => r[m] !== null && now - r.t < 30 * DAY).map((r) => [(r.t - now) / DAY, r[m]!]);
  const at = current(tests, m);
  if (at === null || at >= goal || pts.length < 10 || new Set(pts.map(([x]) => Math.floor(x))).size < 5) return null;
  const mx = mean(pts.map((p) => p[0]))!;
  const my = mean(pts.map((p) => p[1]))!;
  const slope = pts.reduce((s, [x, y]) => s + (x - mx) * (y - my), 0) / pts.reduce((s, [x]) => s + (x - mx) ** 2, 0);
  const days = (goal - at) / slope;
  return slope > 0 && days < 180 ? Math.max(1, Math.round(days)) : null;
}

export interface WeakKey {
  key: string;
  typed: number;
  wrong: number;
  ms: number | null;
  /** Compared with your usual key: 1.3 = 30% slower. */
  ratio: number | null;
}

/** The letters that cost most over the last 20 tests. */
export function weakKeys(tests: TestRecord[], max = 6): WeakKey[] {
  const sum = new Map<string, { typed: number; wrong: number; ms: number; timed: number }>();
  for (const r of tests.slice(-20))
    for (const [k, [typed, wrong, ms]] of Object.entries(r.keys)) {
      const s = sum.get(k) ?? { typed: 0, wrong: 0, ms: 0, timed: 0 };
      s.typed += typed;
      s.wrong += wrong;
      if (ms !== null) {
        s.ms += ms * typed;
        s.timed += typed;
      }
      sum.set(k, s);
    }
  const all = [...sum].map(([key, s]) => ({ key, typed: s.typed, wrong: s.wrong, ms: s.timed ? s.ms / s.timed : null }));
  const times = all.flatMap((k) => (k.ms === null ? [] : [k.ms])).sort((a, b) => a - b);
  const usual = times[times.length >> 1];
  const cost = (k: WeakKey) => (k.wrong / k.typed) * 5 + Math.max(0, (k.ratio ?? 1) - 1);
  return all
    .filter((k) => k.typed >= 5)
    .map((k) => ({ ...k, ratio: k.ms !== null && usual ? k.ms / usual : null }))
    .filter((k) => (k.wrong >= 2 && k.wrong / k.typed >= 0.05) || (k.ratio ?? 0) >= 1.25)
    .sort((a, b) => cost(b) - cost(a))
    .slice(0, max);
}

/** Made-up typing with a few clear habits in it: P, row jumps and two words, and double letters until they got fixed. */
function sampleDetail(ms: number, day: number, rnd: () => number): TestDetail {
  const d: TestDetail = { base: Math.round(ms), pairs: {}, words: {}, errors: 0, errorMs: 0, overlap: 0.18 + 0.1 * (1 - day / 29) };
  const noise = () => (rnd() + rnd() + rnd() - 1.5) * 0.7;
  const slow = (p: string, word: string) =>
    (p[1] === 'p' && p[0] !== 'p' && p[0] !== ' ' ? 1.65 : 1) *
    (groupsOf(p).includes('jump:Left') ? 1.55 : 1) *
    (p[0] === p[1] && day > 10 ? 1.7 : 1) *
    (['because', 'through', 'people', 'between'].includes(word) ? 1.6 : 1);
  generateWords(45, undefined, rnd).forEach((word, i) => {
    const w = word.length > 2 ? (d.words[word] ??= [0, 0, 0, 0]) : [0, 0, 0, 0];
    w[0]++;
    [...word].forEach((c, j) => {
      if (!i && !j) return;
      const pair = (j ? word[j - 1] : ' ') + c;
      const t = (d.pairs[pair] ??= [0, 0, 0, 0]);
      t[0]++;
      if (rnd() < (c === 'b' ? 0.14 : 0.03)) {
        t[1]++;
        w[1] = Math.min(w[0], w[1] + 1);
        d.errors++;
        d.errorMs += Math.round(ms * 4);
        return;
      }
      const r = Math.round(100 * (Math.log(usualRatio(moveOf(pair), ms) * slow(pair, word)) + noise()));
      t[2]++;
      t[3] += r;
      if (j) {
        w[2]++;
        w[3] += r;
      }
    });
  });
  return d;
}

/** Made-up tests over the past month, to show what the page looks like before there are real ones. */
export function sampleTests(now = Date.now()): TestRecord[] {
  let seed = 42;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let seed2 = 7;
  const rnd2 = () => (seed2 = (seed2 * 16807) % 2147483647) / 2147483647;
  const wobble = (by: number) => (rnd() + rnd() - 1) * by;
  const round = (x: number) => Math.round(x * 10) / 10;
  const slow: Record<string, number> = { q: 1.7, z: 1.6, x: 1.5, p: 1.35, b: 1.3 };
  const missed: Record<string, number> = { b: 0.13, p: 0.1, x: 0.09, n: 0.07 };
  const out: TestRecord[] = [];
  for (let day = 29; day >= 0; day--) {
    if (day > 4 && rnd() < 0.2) continue; // a day off now and then
    const p = 1 - day / 29;
    const n = 1 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) {
      const wpm = 44 + 13 * p + wobble(6);
      const ms = 12000 / wpm;
      const keys: TestRecord['keys'] = {};
      for (const k of 'abcdefghijklmnopqrstuvwxyz') {
        const typed = 'qzxjv'.includes(k) ? 1 + Math.floor(rnd() * 3) : 4 + Math.floor(rnd() * 8);
        const wrong = Array.from({ length: typed }, rnd).filter((r) => r < (missed[k] ?? 0.02)).length;
        keys[k] = [typed, wrong, Math.round(ms * (slow[k] ?? 1) * (1 + wobble(0.12)))];
      }
      out.push({
        t: now - day * DAY - (n - i) * 6 * 60_000,
        label: rnd() < 0.5 ? 'time 30s' : 'words 50',
        wpm: round(wpm),
        accuracy: round(Math.min(100, 92 + 3.5 * p + wobble(2.5))),
        fingers: round(Math.min(100, 70 + 14 * p + wobble(6))),
        durationS: 30 + Math.round(rnd() * 25),
        keys,
        detail: sampleDetail(ms * 0.85, day, rnd2),
      });
    }
  }
  return out;
}
