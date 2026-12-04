// Habits: what keeps slowing someone down, test after test.
//
// One test says little: most letter pairs come up once or twice, and a single gap
// between keys varies by about 40% for no reason at all. So every test is boiled
// down to a small summary (`summarise`), and `findHabits` adds those up and only
// names something once it is clearly and repeatedly slower than it should be.
//
//  - "Should be" depends on the movement and on the typist's speed (see usual.ts),
//    and is relative to their own pace in that test, so a slow day isn't a habit.
//  - Pairs are also judged in groups that share a position: into one letter, onto
//    one finger, between the top and bottom rows, and so on. The group that explains
//    the most is named first and its pairs set aside, so one weakness isn't
//    reported five times.
//  - Recent tests count for more, and habits that have gone are reported as fixed.

import { fingerLabel, type FingerId } from '../typing/fingerMap';
import { WORDS } from '../typing/words';
import type { Keystroke, TestState } from '../typing/test';
import { expectedKey, median, PAUSE_MS } from './analyze';
import type { Drill, DrillMetrics } from './practice';
import { fingerOf, handOf, moveOf, usualRatio } from './usual';

// ---------------------------------------------------------------------------
// One test, boiled down
// ---------------------------------------------------------------------------

/** [times seen, times wrong, gaps timed, sum of ln(gap / usual gap) × 100] */
export type Tally = [number, number, number, number];

export interface TestDetail {
  /** Usual gap between two letters in this test, ms. */
  base: number;
  /** Letter pairs; a space first means the start of a word. "Wrong" is the second letter. */
  pairs: Record<string, Tally>;
  /** Whole words of 3+ letters. "Wrong" is any mistake in it. */
  words: Record<string, Tally>;
  /** Wrong keys, and the time spent pressing and deleting them (ms). */
  errors: number;
  errorMs: number;
  /** Share of keys pressed before the last one was let go; null if not measured. */
  overlap: number | null;
}

const MIN_GAPS = 20; // fewer clean gaps than this can't give a "usual" speed
const isLower = (c: string | undefined) => !!c && /^[a-z]$/.test(c);
/** One long pause shouldn't outweigh many ordinary presses. */
const logRatio = (gap: number, base: number) => Math.min(1.4, Math.max(-1.4, Math.log(gap / base)));

/** `released` says when each key went up again, by when it went down. */
export function summarise(state: TestState, released: Map<number, number> = new Map()): TestDetail | null {
  const all = state.keystrokes;
  const gapOf = (s: Keystroke, prev: Keystroke | undefined) =>
    s.correct && prev && prev.kind !== 'backspace' && prev.correct && s.t > prev.t && s.t - prev.t <= PAUSE_MS ? s.t - prev.t : null;

  const within: number[] = [];
  all.forEach((s, i) => {
    if (s.kind !== 'char' || s.pos < 1 || !isLower(s.expected) || all[i - 1]?.kind !== 'char') return;
    const g = gapOf(s, all[i - 1]);
    if (g !== null) within.push(g);
  });
  if (within.length < MIN_GAPS) return null;
  const base = median(within)!;

  const pairs: Record<string, Tally> = {};
  const words: Record<string, Tally> = {};
  const tally = (into: Record<string, Tally>, key: string) => (into[key] ??= [0, 0, 0, 0]);
  const tried = new Set<string>(); // retyping a letter after deleting it isn't another try
  const goes = new Map<number, { wrong: boolean; n: number; sum: number }>();
  let errors = 0;
  let errorMs = 0;
  let overlapped = 0;
  let known = 0;

  all.forEach((s, i) => {
    const prev = all[i - 1];
    if (prev && (s.kind === 'backspace' || !s.correct)) errorMs += Math.min(PAUSE_MS, Math.max(0, s.t - prev.t));
    if (s.kind === 'backspace') return;
    if (!s.correct) errors++;
    if (prev && prev.kind !== 'backspace' && released.has(prev.t)) {
      known++;
      if (released.get(prev.t)! > s.t) overlapped++;
    }
    const word = state.words[s.word] ?? '';
    const go = goes.get(s.word) ?? { wrong: false, n: 0, sum: 0 };
    goes.set(s.word, go);
    if (!s.correct) go.wrong = true;
    const to = expectedKey(s, state.words);
    if (s.kind !== 'char' || s.expected !== to || !isLower(to)) return; // extra letters and capitals aren't evidence about pairs
    const from = s.pos === 0 ? (s.word > 0 ? ' ' : '') : word[s.pos - 1];
    if (from !== ' ' && !isLower(from)) return;
    const id = `${s.word}:${s.pos}`;
    if (tried.has(id)) return;
    tried.add(id);
    const t = tally(pairs, from + to);
    t[0]++;
    if (!s.correct) t[1]++;
    const gap = gapOf(s, prev);
    if (gap === null) return;
    const r = logRatio(gap, base);
    t[2]++;
    t[3] += r;
    if (from !== ' ') {
      go.n++;
      go.sum += r;
    }
  });
  const last = state.input.length - 1; // may be unfinished
  for (const [i, go] of goes) {
    const word = state.words[i] ?? '';
    if (!/^[a-z]{3,}$/.test(word) || (i === last && state.input[i].length < word.length)) continue;
    const t = tally(words, word);
    t[0]++;
    if (go.wrong) t[1]++;
    t[2] += go.n;
    t[3] += go.sum;
  }
  for (const t of [...Object.values(pairs), ...Object.values(words)]) t[3] = Math.round(t[3] * 100);
  return {
    base: Math.round(base),
    pairs,
    words,
    errors,
    errorMs: Math.round(errorMs),
    overlap: known >= MIN_GAPS ? Math.round((overlapped / known) * 100) / 100 : null,
  };
}

// ---------------------------------------------------------------------------
// Groups of pairs that share a position
// ---------------------------------------------------------------------------

const ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const rowOf = (k: string) => ROWS.findIndex((r) => r.includes(k));
const CENTRE = 'tgbyhn';
const outer = (k: string) => /ring|pinky/.test(fingerOf(k));

/** Every group a pair belongs to. */
export function groupsOf(pair: string): string[] {
  const [a, b] = pair;
  if (a === ' ') return [];
  if (a === b) return ['double'];
  const hand = handOf(b);
  const out = [`to:${b}`];
  if (fingerOf(a) === fingerOf(b)) return [...out, `same:${fingerOf(b)}`];
  out.push(`finger:${fingerOf(b)}`);
  if (CENTRE.includes(b)) out.push(`reach:${hand}`);
  if (handOf(a) !== hand) return [...out, `switch:${hand}`];
  if (Math.abs(rowOf(a) - rowOf(b)) === 2) out.push(`jump:${hand}`);
  if (outer(a) && outer(b)) out.push(`outer:${hand}`);
  return [...out, `hand:${hand}`];
}

interface Wording {
  title: string;
  /** Finishes "You take 1.4× as long as you should ..." */
  when: string;
  how: string;
}

function wordingFor(id: string): Wording {
  const cut = id.indexOf(':');
  const kind = cut < 0 ? id : id.slice(0, cut);
  const what = id.slice(cut + 1);
  const hand = what.toLowerCase();
  switch (kind) {
    case 'double':
      return { title: 'Double letters', when: 'on the second of two equal letters', how: "Two quick taps from the same finger, like a drum roll. Don't lift high between them." };
    case 'to': {
      const K = what.toUpperCase();
      return { title: `Getting to ${K}`, when: `getting to ${K}, whatever comes before it`, how: `Start moving your ${fingerLabel(fingerOf(what))} towards ${K} one letter early, while the key before it is still going down.` };
    }
    case 'same': {
      const f = fingerLabel(what as FingerId);
      return { title: `Two keys in a row on your ${f}`, when: `when your ${f} has to type two keys in a row`, how: 'Make it one movement: go straight to the second key as the first one comes up, instead of back to the home row in between.' };
    }
    case 'finger': {
      const f = fingerLabel(what as FingerId);
      return { title: `Keys on your ${f}`, when: `on the keys your ${f} types`, how: `Keep your ${f} resting on its home key, and let it start moving before its turn comes.` };
    }
    case 'reach':
      return { title: `Stretches to the middle, ${hand} hand`, when: `reaching your ${hand} index finger to the middle of the keyboard`, how: 'Stretch only the index finger and leave the rest of the hand on the home row, so nothing has to find its way back.' };
    case 'jump':
      return { title: `Jumps between the top and bottom rows, ${hand} hand`, when: `when your ${hand} hand jumps between the top and bottom rows`, how: 'Curl and stretch your fingers instead of moving your whole hand up and down.' };
    case 'outer':
      return { title: `Ring finger and pinky together, ${hand} hand`, when: `when your ${hand} ring finger and pinky follow each other`, how: 'These two like to move together. Go slowly enough to press them one at a time, then let it speed up.' };
    case 'switch':
      return { title: `Switching to your ${hand} hand`, when: `when the next letter is on your ${hand} hand`, how: `Get your ${hand} hand over its key while the other hand is still typing.` };
    default:
      return { title: `Runs of letters on your ${hand} hand`, when: `when your ${hand} hand types several letters in a row`, how: 'Roll the fingers across the keys in one go, like drumming them on a table, instead of pressing each one separately.' };
  }
}

// ---------------------------------------------------------------------------
// Adding tests up
// ---------------------------------------------------------------------------

/** What this needs to know about a past test. */
export interface HabitTest {
  t: number;
  wpm: number;
  durationS: number;
  detail?: TestDetail | null;
}
type Usable = HabitTest & { detail: TestDetail };

export type Trend = 'new' | 'steady' | 'improving' | 'worse';

export interface Habit {
  id: string;
  title: string;
  /** What happens, with the evidence (supports **emphasis**). */
  why: string;
  how: string;
  /** Letter pairs, worst first. */
  pairs: string[];
  words: string[];
  /** How many times longer than it should take; null when it's only about mistakes. */
  ratio: number | null;
  wrong: { errors: number; of: number } | null;
  /** In how many of the tests where it came up it was a problem. */
  tests: { bad: number; of: number };
  days: number;
  trend: Trend;
  /** Roughly how much faster you'd be without it. */
  wpm: number;
  drill: Drill;
}

export interface HabitReport {
  /** Tests with enough detail to use. */
  tests: number;
  /** More tests needed before anything can be called a habit. */
  needed: number;
  habits: Habit[];
  /** Habits from earlier tests that the latest ones no longer show. */
  fixed: { id: string; title: string }[];
  /** Average speed over the latest tests, and what fixing the habits would make it. */
  wpm: number;
  wpmAfter: number;
  /** Share of keys pressed before letting go of the last one, latest tests. */
  overlap: number | null;
}

export const MIN_TESTS = 3;
export const WINDOW = 40; // tests looked at
const HALF_LIFE = 15; // tests
const SD = 0.39; // how much a single gap varies (ln), measured on 5,400 people
const TAU = 0.17; // how much pairs of one kind naturally differ from each other (ln)
const PRIOR = 0.2; // few presses: pull the estimate back towards "nothing special"
const BAD_TEST = Math.log(1.1);
const SLOW_GROUP = Math.log(1.18);
const SLOW_PAIR = Math.log(1.45); // most people have a pair or two that's 30-40% slow; it costs next to nothing
const SLOW_START = Math.log(1.3);
const SLOW_WORD = Math.log(1.25);
const WORTH = 0.003; // share of typing time below which it isn't worth mentioning
const MAX_HABITS = 5;
const RECENT = 10; // tests a habit has to stay away for to count as fixed
const dayOf = (t: number) => new Date(t).toDateString();

interface Point {
  test: number; // index into the window
  w: number; // weight for being recent
  n: number; // gaps timed
  sum: number; // ln above what's usual, added up
  seen: number;
  wrong: number;
  usualMs: number; // time all of them should have taken
}

const add = <K, V>(m: Map<K, V[]>, k: K, v: V) => {
  const xs = m.get(k);
  if (xs) xs.push(v);
  else m.set(k, [v]);
};
const total = (xs: Point[], f: (p: Point) => number) => xs.reduce((s, p) => s + f(p), 0);

interface Est {
  mean: number; // ln
  n: number; // effective number of gaps
  shrunk: number;
}
function estimate(points: Point[]): Est {
  const w = total(points, (p) => p.w * p.n);
  if (!w) return { mean: 0, n: 0, shrunk: 0 };
  const mean = total(points, (p) => p.w * p.sum) / w;
  const n = w ** 2 / total(points, (p) => p.w ** 2 * p.n);
  return { mean, n, shrunk: (mean * PRIOR ** 2) / (PRIOR ** 2 + SD ** 2 / n) };
}

/** Chance of at least x events when mu are expected. */
function atLeast(x: number, mu: number): number {
  let term = Math.exp(-mu);
  let below = 0;
  for (let k = 0; k < x; k++) {
    below += term;
    term *= mu / (k + 1);
  }
  return Math.max(0, 1 - below);
}

/** One point per test, so "in 7 of 9 tests" counts tests and not pairs. */
function perTest(points: Point[]): Point[] {
  const by = new Map<number, Point>();
  for (const p of points) {
    const q = by.get(p.test);
    if (!q) by.set(p.test, { ...p });
    else for (const k of ['n', 'sum', 'seen', 'wrong', 'usualMs'] as const) q[k] += p[k];
  }
  return [...by.values()].sort((a, b) => a.test - b.test);
}

function slowTests(points: Point[]) {
  const t = perTest(points).filter((p) => p.n > 0);
  return { bad: t.filter((p) => p.sum / p.n >= BAD_TEST).length, of: t.length };
}
/** A habit shows up again and again: in at least 3 tests, and in most of those it could. */
const repeated = (c: { bad: number; of: number }) => c.bad >= MIN_TESTS && c.bad / c.of >= 0.6;

function trendOf(points: Point[]): Trend {
  const t = perTest(points).filter((p) => p.n > 0);
  if (t.length < 6) return 'new';
  const cut = Math.max(3, Math.floor(t.length / 3));
  const now = t.slice(-cut);
  const then = t.slice(0, -cut);
  const n1 = total(now, (p) => p.n);
  const n0 = total(then, (p) => p.n);
  const d = total(now, (p) => p.sum) / n1 - total(then, (p) => p.sum) / n0;
  const z = d / (SD * Math.sqrt(1 / n1 + 1 / n0));
  return z < -2 && d < -0.08 ? 'improving' : z > 2 && d > 0.08 ? 'worse' : 'steady';
}

// Pairs in words people actually type, to find similar ones to practise.
const PAIRS_IN_WORDS = (() => {
  const m = new Map<string, number>();
  for (const w of new Set(WORDS)) for (let i = 1; i < w.length; i++) m.set(w.slice(i - 1, i + 1), (m.get(w.slice(i - 1, i + 1)) ?? 0) + 1);
  return m;
})();
const show = (p: string) => (p[0] === p[1] ? p : `${p[0]}→${p[1]}`);
const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
const bold = (xs: string[]) => list(xs.map((x) => `**${x}**`));
const inTests = (c: { bad: number; of: number }) => (c.bad === c.of ? `in all ${c.of} tests it came up in` : `in ${c.bad} of the ${c.of} tests it came up in`);

/** Everything measured over a window of tests. */
function measure(tests: Usable[]) {
  const weight = (i: number) => 0.5 ** ((tests.length - 1 - i) / HALF_LIFE);
  const pairs = new Map<string, Point[]>();
  const starts: Point[] = [];
  const raw: { pair: string; p: Point }[] = [];
  tests.forEach(({ detail: d }, i) => {
    for (const [pair, [seen, wrong, n, sum]] of Object.entries(d.pairs)) {
      const usual = usualRatio(moveOf(pair), d.base);
      const p = { test: i, w: weight(i), n, sum: sum / 100 - n * Math.log(usual), seen, wrong, usualMs: seen * d.base * usual };
      if (pair[0] === ' ') starts.push(p);
      else raw.push({ pair, p });
    }
  });
  // Judge every pair against this person's own average, not the study's.
  const mid = estimate(raw.map((x) => x.p)).mean;
  for (const { pair, p } of raw) {
    p.sum -= p.n * mid;
    add(pairs, pair, p);
  }
  const est = new Map([...pairs].map(([k, ps]) => [k, estimate(ps)]));

  // A word is only a problem of its own beyond what its letter pairs explain.
  const words = new Map<string, Point[]>();
  tests.forEach(({ detail: d }, i) => {
    for (const [word, [seen, wrong, n, sum]] of Object.entries(d.words)) {
      let expected = 0;
      let usualMs = 0;
      for (let j = 1; j < word.length; j++) {
        const pair = word.slice(j - 1, j + 1);
        const e = Math.log(usualRatio(moveOf(pair), d.base)) + mid + (est.get(pair)?.shrunk ?? 0);
        expected += e;
        usualMs += d.base * Math.exp(e);
      }
      add(words, word, { test: i, w: weight(i), n, sum: sum / 100 - (n * expected) / (word.length - 1), seen, wrong, usualMs: seen * usualMs });
    }
  });
  const count = (f: (p: Point) => number) => raw.reduce((s, x) => s + f(x.p), 0);
  const errors = tests.reduce((s, t) => s + t.detail.errors, 0);
  return {
    pairs,
    est,
    starts,
    words,
    errorRate: count((p) => p.wrong) / Math.max(1, count((p) => p.seen)),
    msPerError: errors ? tests.reduce((s, t) => s + t.detail.errorMs, 0) / errors : 0,
    /** Weighted the same way as the points, so the two can be divided. */
    totalMs: tests.reduce((s, t, i) => s + weight(i) * t.durationS * 1000, 0),
    base: median(tests.slice(-RECENT).map((t) => t.detail.base))!,
  };
}
type Measured = ReturnType<typeof measure>;

interface Found {
  id: string;
  kind: 'group' | 'pair' | 'start' | 'words' | 'miss';
  pairs: string[];
  words: string[];
  points: Point[];
  excess: number; // ln
  miss: { errors: number; of: number; tests: number; from: number } | null;
}

/** The best single explanation among the pairs still unexplained, or null. */
function bestSlow(m: Measured, left: Set<string>): Found | null {
  let best: Found | null = null;
  let bestScore = 0;
  const consider = (f: Found, score: number) => {
    if (score > bestScore) [best, bestScore] = [f, score];
  };
  const groups = new Map<string, string[]>();
  for (const p of left) if (m.est.get(p)!.n >= 1.5) for (const g of groupsOf(p)) add(groups, g, p);
  for (const [id, pairs] of groups) {
    if (pairs.length < (id === 'double' || id.startsWith('same:') ? 2 : 3)) continue;
    const xs = pairs.map((p) => {
      const e = m.est.get(p)!;
      return { p, ...e, prec: 1 / (TAU ** 2 + SD ** 2 / e.n) };
    });
    const sum = xs.reduce((s, x) => s + x.prec, 0);
    const mean = xs.reduce((s, x) => s + x.prec * x.mean, 0) / sum;
    const z = mean * Math.sqrt(sum);
    if (mean < SLOW_GROUP || z < 3.2) continue;
    // It has to be the whole group: most of its pairs, and not just the worst one.
    if (xs.filter((x) => x.mean > Math.log(1.08)).length / xs.length < 0.65) continue;
    const top = xs.reduce((a, b) => (b.prec * b.mean > a.prec * a.mean ? b : a));
    if ((mean * sum - top.prec * top.mean) / (sum - top.prec) < Math.log(1.12)) continue;
    const points = pairs.flatMap((p) => m.pairs.get(p)!);
    if (!repeated(slowTests(points))) continue;
    const worst = xs.sort((a, b) => b.shrunk * Math.sqrt(b.n) - a.shrunk * Math.sqrt(a.n)).map((x) => x.p);
    consider({ id, kind: 'group', pairs: worst, words: [], points, excess: mean, miss: null }, z);
  }
  for (const p of left) {
    const e = m.est.get(p)!;
    if (e.n < 6 || e.mean < SLOW_PAIR || (e.mean * Math.sqrt(e.n)) / SD < 4) continue;
    const points = m.pairs.get(p)!;
    if (!repeated(slowTests(points))) continue;
    // Scored on the same scale as the groups.
    consider({ id: `pair:${p}`, kind: 'pair', pairs: [p], words: [], points, excess: e.shrunk, miss: null }, e.mean / Math.sqrt(TAU ** 2 + SD ** 2 / e.n));
  }
  return best;
}

function slowPairs(m: Measured): Found[] {
  const found: Found[] = [];
  const left = new Set(m.pairs.keys());
  for (let f = bestSlow(m, left); f; f = bestSlow(m, left)) {
    found.push(f);
    f.pairs.forEach((p) => left.delete(p));
  }
  return found;
}

function slowStarts(m: Measured): Found[] {
  const e = estimate(m.starts);
  if (e.n < 20 || e.mean < SLOW_START || !repeated(slowTests(m.starts))) return [];
  return [{ id: 'start', kind: 'start', pairs: [], words: [], points: m.starts, excess: e.mean, miss: null }];
}

/** Words slower than their own letters explain, or often mistyped. */
function hardWords(m: Measured): Found[] {
  const hard: { word: string; score: number; points: Point[] }[] = [];
  for (const [word, points] of m.words) {
    const tests = perTest(points);
    if (tests.length < MIN_TESTS) continue;
    const e = estimate(points);
    const seen = total(points, (p) => p.seen);
    const wrong = total(points, (p) => p.wrong);
    const mu = seen * (1 - (1 - m.errorRate) ** word.length);
    // Gaps within one go at a word rise and fall together, so they count for less than separate ones.
    const slow = e.mean >= SLOW_WORD && (e.mean * Math.sqrt(e.n / 1.6)) / SD >= 3.2 && repeated(slowTests(points));
    const missed = wrong >= 3 && tests.filter((p) => p.wrong).length >= MIN_TESTS && wrong / seen >= 0.4 && atLeast(wrong, mu) < 0.001;
    if (slow || missed) hard.push({ word, points, score: e.mean * Math.sqrt(seen) + wrong / seen });
  }
  if (!hard.length) return [];
  const top = hard.sort((a, b) => b.score - a.score).slice(0, 5);
  const points = top.flatMap((h) => h.points);
  const of = total(points, (p) => p.seen);
  const errors = total(points, (p) => p.wrong);
  const tests = perTest(points);
  const miss = errors / of >= 0.3 ? { errors, of, tests: tests.filter((p) => p.wrong).length, from: tests.length } : null;
  return [{ id: 'words', kind: 'words', pairs: [], words: top.map((h) => h.word), points, excess: estimate(points).shrunk, miss }];
}

/** Letters, then pairs, that go wrong clearly more often than this person's other keys. */
function missedKeys(m: Measured): Found[] {
  const found: Found[] = [];
  const byLetter = new Map<string, string[]>();
  for (const p of m.pairs.keys()) add(byLetter, p[1], p);
  const check = (id: string, pairs: string[], chance: number) => {
    const points = pairs.flatMap((p) => m.pairs.get(p)!);
    const of = total(points, (p) => p.seen);
    const errors = total(points, (p) => p.wrong);
    const tests = perTest(points);
    const bad = tests.filter((p) => p.wrong).length;
    if (errors < 4 || bad < MIN_TESTS || errors / of < Math.max(0.07, 2 * m.errorRate) || atLeast(errors, of * m.errorRate) > chance) return false;
    const wrongs = (p: string) => total(m.pairs.get(p)!, (x) => x.wrong);
    const worst = pairs.filter(wrongs).sort((a, b) => wrongs(b) - wrongs(a));
    found.push({ id, kind: 'miss', pairs: worst.slice(0, 4), words: [], points, excess: 0, miss: { errors, of, tests: bad, from: tests.length } });
    return true;
  };
  const taken = new Set<string>();
  for (const [k, pairs] of byLetter) if (check(`miss:${k}`, pairs, 0.0005)) taken.add(k);
  for (const p of m.pairs.keys()) if (!taken.has(p[1])) check(`miss:${p}`, [p], 0.0002);
  return found;
}

function findAll(m: Measured): Found[] {
  const slow = slowPairs(m);
  const misses = missedKeys(m);
  // Slow and wrong on the same letter or pair is one habit, not two.
  for (const s of slow) {
    const same = misses.findIndex((x) => x.id === s.id.replace(/^(to|pair):/, 'miss:'));
    if (same >= 0) s.miss = misses.splice(same, 1)[0].miss;
  }
  return [...slow, ...slowStarts(m), ...hardWords(m), ...misses];
}

/** Do the latest tests show, with enough presses to tell, that this isn't a problem any more? */
function gone(f: Found, now: Measured): boolean {
  if (f.kind === 'words') return false; // a word comes up too rarely to say
  const points = f.kind === 'start' ? now.starts : f.pairs.flatMap((p) => now.pairs.get(p) ?? []);
  if (f.kind === 'miss') {
    const of = total(points, (p) => p.seen);
    return of >= 15 && total(points, (p) => p.wrong) / of <= Math.max(0.03, 1.2 * now.errorRate);
  }
  const e = estimate(points);
  return e.n >= 10 && e.mean <= Math.log(1.08) && f.excess - e.mean > (2 * SD) / Math.sqrt(e.n);
}

/** Share of all typing time a habit costs. */
function costOf(f: Found, m: Measured): number {
  const slow = total(f.points, (p) => p.w * p.usualMs) * Math.max(0, Math.exp(f.excess) - 1);
  const wrong = f.miss ? total(f.points, (p) => p.w * (p.wrong - p.seen * m.errorRate)) * m.msPerError : 0;
  return m.totalMs ? Math.max(0, slow + wrong) / m.totalMs : 0;
}

/** Pairs of the same kind that haven't come up much yet, so practice covers the movement and not just the evidence. */
function similar(f: Found, m: Measured, max: number): string[] {
  return [...PAIRS_IN_WORDS]
    .filter(([p]) => !f.pairs.includes(p) && groupsOf(p).includes(f.id) && (m.est.get(p)?.n ?? 0) < 5)
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([p]) => p);
}

function toHabit(f: Found, m: Measured, tests: Usable[], wpm: number): Habit {
  const ratio = Math.exp(f.excess);
  const slow = f.kind !== 'miss' && ratio >= 1.1;
  const count = f.miss && !slow ? { bad: f.miss.tests, of: f.miss.from } : slowTests(f.points);
  const worst = f.pairs.slice(0, 4);
  const times = `**${ratio.toFixed(1)}×** as long`;
  const missed = f.miss ? ` You also get it wrong ${f.miss.errors} of ${f.miss.of} times.` : '';
  const key = f.id.slice(f.id.indexOf(':') + 1);
  const usual = usualRatio(worst.length ? moveOf(worst[0]) : 'start', m.base);

  let text: Pick<Wording, 'title' | 'how'>;
  let why: string;
  let kind: Drill['kind'] = 'position';
  if (f.kind === 'start') {
    text = { title: 'Starting the next word', how: 'Read one word ahead: your eyes should be on the next word while your fingers finish this one.' };
    why = `You take ${times} as others at your speed to press the first letter of a word, ${inTests(count)}.`;
    kind = 'starts';
  } else if (f.kind === 'words') {
    text = { title: 'Words that trip you up', how: 'Type each word as one movement, not letter by letter. Go slowly enough to get it right every time, then let it speed up.' };
    const wrong = f.miss && `wrong ${f.miss.errors} of ${f.miss.of} times`;
    const [take, get] = f.words.length === 1 ? ['takes', 'it'] : ['take', 'them'];
    why = slow ? `${bold(f.words)} ${take} you ${times} as the letters in ${get} should.${wrong ? ` You get ${get} ${wrong}.` : ''}` : `You get ${bold(f.words)} ${wrong}.`;
    kind = 'words';
  } else if (f.kind === 'miss') {
    const name = key.length === 2 ? show(key) : key.toUpperCase();
    text = { title: `Missing ${name}`, how: `Slow down on ${name} until every press is right. Speed comes back on its own.` };
    why = `You press a wrong key for **${name}** ${f.miss!.errors} of ${f.miss!.of} times, ${inTests(count)}. Your keys overall go wrong ${Math.round(m.errorRate * 1000) / 10}% of the time.`;
    kind = 'confusion';
  } else if (f.kind === 'pair') {
    const [a, b] = [key[0].toUpperCase(), key[1].toUpperCase()];
    text = { title: `${a} then ${b}`, how: a === b ? wordingFor('double').how : `Get your ${fingerLabel(fingerOf(key[1]))} moving towards ${b} while ${a} is still going down.` };
    why = `**${show(key)}** takes you ${times} as it should, ${inTests(count)}.${missed}`;
    kind = a === b ? 'double' : 'bigram';
  } else {
    const w = wordingFor(f.id);
    text = w;
    why = `You take ${times} as you should ${w.when}, ${inTests(count)}.${missed}`;
    if (f.id === 'double') kind = 'double';
    else if (f.id.startsWith('same:')) kind = 'same-finger';
  }

  const cost = costOf(f, m);
  const of = total(f.points, (p) => p.seen);
  const before: DrillMetrics = {
    strokes: of,
    accuracy: of ? 1 - total(f.points, (p) => p.wrong) / of : null,
    medianMs: kind === 'words' || kind === 'confusion' ? null : m.base * usual * ratio,
    baselineMs: m.base,
    fingerPct: null,
    fingerN: 0,
  };
  const letter = kind === 'confusion' && key.length === 1;
  const drillPairs = letter ? [] : kind === 'confusion' ? [key] : f.kind === 'group' ? [...worst, ...similar(f, m, 2)] : f.pairs;
  return {
    id: f.id,
    title: text.title,
    why,
    how: text.how,
    pairs: worst,
    words: f.words,
    ratio: slow ? ratio : null,
    wrong: f.miss && { errors: f.miss.errors, of: f.miss.of },
    tests: count,
    days: new Set(f.points.map((p) => dayOf(tests[p.test].t))).size,
    trend: f.kind === 'miss' ? (count.of < 6 ? 'new' : 'steady') : trendOf(f.points),
    wpm: wpm / (1 - Math.min(0.4, cost)) - wpm,
    drill: {
      id: `habit:${f.id}`,
      kind,
      title: text.title,
      why,
      how: text.how,
      keys: letter ? [key] : [],
      pairs: drillPairs,
      words: f.words.length ? f.words : undefined,
      goal: kind === 'words' || kind === 'confusion' ? { accuracy: 0.95 } : { accuracy: 0.92, maxRatio: usual * 1.1, improve: 0.15 },
      weight: cost,
      before,
    },
  };
}

/** Everything that keeps slowing this person down, costliest first. `tests` are oldest first. */
export function findHabits(tests: HabitTest[]): HabitReport {
  const usable = tests.filter((t): t is Usable => !!t.detail).slice(-WINDOW);
  const latest = usable.slice(-RECENT);
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const wpm = latest.length ? mean(latest.map((t) => t.wpm)) : 0;
  const overlaps = latest.flatMap((t) => (t.detail.overlap === null ? [] : [t.detail.overlap]));
  const report: HabitReport = {
    tests: usable.length,
    needed: Math.max(0, MIN_TESTS - usable.length),
    habits: [],
    fixed: [],
    wpm,
    wpmAfter: wpm,
    overlap: overlaps.length ? mean(overlaps) : null,
  };
  if (report.needed) return report;

  const m = measure(usable);
  const now = measure(latest);
  const found = findAll(m).filter((f) => !gone(f, now) && costOf(f, m) >= WORTH);
  report.habits = found
    .map((f) => toHabit(f, m, usable, wpm))
    .sort((a, b) => b.wpm - a.wpm)
    .slice(0, MAX_HABITS);
  report.wpmAfter = wpm / (1 - Math.min(0.4, report.habits.reduce((s, h) => s + h.drill.weight, 0)));

  // What earlier stretches of tests showed and the latest ones don't.
  const overlapping = (f: Found, id: string, pairs: string[]) => f.id === id || f.pairs.some((p) => pairs.includes(p));
  const fixed: Found[] = [];
  for (const end of [RECENT, 2 * RECENT]) {
    const older = usable.slice(0, -end);
    if (older.length < 5) break;
    const then = measure(older);
    for (const f of findAll(then)) {
      if (costOf(f, then) < WORTH || !gone(f, now) || [...found, ...fixed].some((x) => overlapping(f, x.id, x.pairs))) continue;
      fixed.push(f);
      report.fixed.push({ id: f.id, title: toHabit(f, then, older, wpm).title });
    }
  }
  report.fixed = report.fixed.slice(0, 3);
  return report;
}
