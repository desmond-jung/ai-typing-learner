// Letter-pair patterns, replay moments and plain-language findings.

import { expectedFingers, fingerLabel, type FingerId } from '../typing/fingerMap';
import type { Keystroke, TestState } from '../typing/test';

const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const isLetter = (c: string | undefined) => !!c && /^[a-z]$/i.test(c);

// ---------------------------------------------------------------------------
// Patterns: double letters and same-finger pairs
// ---------------------------------------------------------------------------

export interface PairStat {
  pair: string; // e.g. "oo" or "ed"
  count: number; // times typed
  errors: number; // times the second letter was mistyped
  medianMs: number | null; // median time for the second letter (clean transitions)
}

export interface PatternGroup {
  count: number;
  errors: number;
  medianMs: number | null;
  /** How much slower than switching fingers (1.5 = 50% slower). */
  ratio: number | null;
  pairs: PairStat[];
}

export interface SameFingerGroup extends PatternGroup {
  finger: FingerId;
}

export interface Patterns {
  /** Median time for transitions between letters on different fingers (the comparison point). */
  baselineMs: number | null;
  baselineErrorRate: number | null;
  doubles: PatternGroup;
  sameFinger: SameFingerGroup[]; // worst first
}

interface PairAcc {
  count: number;
  errors: number;
  lat: number[];
}

function group(pairs: Map<string, PairAcc>, baselineMs: number | null): PatternGroup {
  const list = [...pairs.entries()].map(([pair, a]) => ({ pair, count: a.count, errors: a.errors, medianMs: median(a.lat) }));
  list.sort((a, b) => (b.medianMs ?? -1) - (a.medianMs ?? -1) || b.errors - a.errors);
  const all = [...pairs.values()];
  const med = median(all.flatMap((a) => a.lat));
  return {
    count: all.reduce((n, a) => n + a.count, 0),
    errors: all.reduce((n, a) => n + a.errors, 0),
    medianMs: med,
    ratio: med !== null && baselineMs ? med / baselineMs : null,
    pairs: list,
  };
}

/**
 * Classifies every letter-to-letter transition inside a word (by the target
 * text) as a double letter, a same-finger pair (two different letters the
 * touch-typing chart gives to one finger), or a normal finger switch.
 */
export function findPatterns(state: TestState, latencyOf: Map<Keystroke, number>): Patterns {
  const doubles = new Map<string, PairAcc>();
  const same = new Map<FingerId, Map<string, PairAcc>>();
  const otherLat: number[] = [];
  let otherCount = 0;
  let otherErrors = 0;

  const strokes = state.keystrokes;
  strokes.forEach((s, i) => {
    if (s.kind !== 'char' || s.expected === '' || s.pos < 1) return;
    const prev = strokes[i - 1];
    // Only flowing transitions: the previous keystroke typed the previous letter.
    if (!prev || prev.kind !== 'char' || prev.word !== s.word || prev.pos !== s.pos - 1) return;
    const word = state.words[s.word];
    const a = word[s.pos - 1];
    const b = word[s.pos];
    if (!isLetter(a) || !isLetter(b)) return;
    const pair = (a + b).toLowerCase();
    const lat = latencyOf.get(s);
    const add = (m: Map<string, PairAcc>) => {
      const acc = m.get(pair) ?? { count: 0, errors: 0, lat: [] };
      acc.count++;
      if (!s.correct) acc.errors++;
      if (lat !== undefined) acc.lat.push(lat);
      m.set(pair, acc);
    };
    if (a.toLowerCase() === b.toLowerCase()) return add(doubles);
    const fa = expectedFingers(a)[0];
    const fb = expectedFingers(b)[0];
    if (fa && fa === fb) {
      if (!same.has(fa)) same.set(fa, new Map());
      return add(same.get(fa)!);
    }
    otherCount++;
    if (!s.correct) otherErrors++;
    if (lat !== undefined) otherLat.push(lat);
  });

  const baselineMs = median(otherLat);
  const sameFinger = [...same.entries()]
    .map(([finger, pairs]) => ({ finger, ...group(pairs, baselineMs) }))
    .sort((x, y) => (y.ratio ?? 0) - (x.ratio ?? 0) || y.errors - x.errors);
  return {
    baselineMs,
    baselineErrorRate: otherCount ? otherErrors / otherCount : null,
    doubles: group(doubles, baselineMs),
    sameFinger,
  };
}

// ---------------------------------------------------------------------------
// Replay moments
// ---------------------------------------------------------------------------

export type MomentKind = 'wrong-finger' | 'typo' | 'slow';

export interface Moment {
  t: number; // keystroke time (performance.now timeline)
  kind: MomentKind;
  title: string;
  detail: string;
  word: string;
  pos: number; // letter position within the word
}

const PRIORITY: Record<MomentKind, number> = { typo: 3, 'wrong-finger': 2.5, slow: 1 };
const MAX_REPEATS = 2; // at most this many clips of the same mistake (same kind + title)
const label = (c: string) => (c === ' ' ? 'space' : `"${c}"`);

/**
 * Picks up to `max` moments worth replaying, at least `gapMs` apart, in time
 * order. Real typos rank first, then wrong fingers, then hesitations, and no
 * single repeated mistake gets more than MAX_REPEATS clips.
 */
export function pickMoments(
  state: TestState,
  latencyOf: Map<Keystroke, number>,
  typicalMs: number | null,
  fingerOf: Map<Keystroke, FingerId>,
  max = 8,
  gapMs = 1500,
): Moment[] {
  const candidates: (Moment & { score: number })[] = [];
  const slowCutoff = typicalMs ? Math.max(typicalMs * 2.5, typicalMs + 250) : Infinity;

  for (const s of state.keystrokes) {
    if (s.kind === 'backspace') continue;
    const word = state.words[s.word] ?? '';
    const base = { t: s.t, word, pos: Math.min(s.pos, word.length) };
    const used = fingerOf.get(s);
    const expected = expectedFingers(s.typed);
    if (used && expected.length && !expected.includes(used)) {
      candidates.push({
        ...base, kind: 'wrong-finger', score: PRIORITY['wrong-finger'],
        title: `Wrong finger on ${label(s.typed)}`,
        detail: `${fingerLabel(used)} instead of ${expected.map((f) => fingerLabel(f)).join(' or ')}`,
      });
    }
    if (!s.correct) {
      const title =
        s.kind === 'space'
          ? `Skipped ${label(word.slice(s.pos))}`
          : s.expected === ''
            ? `Extra letter ${label(s.typed)}`
            : `Typed ${label(s.typed)} instead of ${label(s.expected)}`;
      candidates.push({ ...base, kind: 'typo', score: PRIORITY.typo, title, detail: `in "${word}"` });
    }
    const lat = latencyOf.get(s);
    if (lat !== undefined && lat > slowCutoff && typicalMs) {
      candidates.push({
        ...base, kind: 'slow', score: PRIORITY.slow + Math.min(0.9, lat / typicalMs / 10),
        title: `Hesitated before ${label(s.typed)}`,
        detail: `${Math.round(lat)} ms, ${(lat / typicalMs).toFixed(1)}× your usual`,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score || a.t - b.t);
  const chosen: Moment[] = [];
  const repeats = new Map<string, number>();
  for (const c of candidates) {
    if (chosen.length >= max) break;
    if (chosen.some((m) => Math.abs(m.t - c.t) < gapMs)) continue;
    const id = `${c.kind}:${c.title}`;
    if ((repeats.get(id) ?? 0) >= MAX_REPEATS) continue;
    repeats.set(id, (repeats.get(id) ?? 0) + 1);
    const { score: _score, ...m } = c;
    void _score;
    chosen.push(m);
  }
  return chosen.sort((a, b) => a.t - b.t);
}

// ---------------------------------------------------------------------------
// Plain-language findings ("What to work on")
// ---------------------------------------------------------------------------

export type InsightKind = 'finger' | 'pattern' | 'accuracy' | 'posture' | 'good';

export interface Insight {
  kind: InsightKind;
  /** Short text; segments wrapped in **double asterisks** are emphasised. */
  text: string;
}

export interface InsightInput {
  habits: { key: string; used: FingerId; count: number; total: number; expected: FingerId[] }[];
  patterns: Patterns;
  mostMissed: { key: string; errors: number; attempts: number; confusions: Record<string, number> }[];
  pctBent: { Left: number | null; Right: number | null } | null;
}

const pct = (r: number) => `${Math.round((r - 1) * 100)}%`;
const keyName = (k: string) => (k === ' ' ? 'space' : k);

export function buildInsights({ habits, patterns, mostMissed, pctBent }: InsightInput, max = 5): Insight[] {
  const out: (Insight & { weight: number })[] = [];

  // A habit needs repeat evidence: at least twice, and at least 30% of that key's presses.
  for (const h of habits.filter((h) => h.count >= 2 && h.count / h.total >= 0.3).slice(0, 3)) {
    out.push({
      kind: 'finger',
      weight: 10 + h.count,
      text: `You type **${keyName(h.key)}** with your **${fingerLabel(h.used)}**. It should be your ${h.expected.map((f) => fingerLabel(f)).join(' or ')} (${h.count} of ${h.total} times).`,
    });
  }

  const d = patterns.doubles;
  if (d.count >= 3 && d.ratio !== null && d.ratio >= 1.25) {
    const worst = d.pairs.filter((p) => p.medianMs !== null).slice(0, 3).map((p) => p.pair).join(', ');
    out.push({ kind: 'pattern', weight: 6 + d.ratio, text: `Double letters slow you down: **${worst}** take ${pct(d.ratio)} longer than switching fingers.` });
  } else if (d.count >= 3 && d.errors / d.count >= 0.2) {
    out.push({ kind: 'pattern', weight: 6, text: `You often slip on double letters (${d.errors} of ${d.count} wrong).` });
  }

  const sf = patterns.sameFinger.find((g) => g.count >= 3 && g.ratio !== null && g.ratio >= 1.25);
  if (sf) {
    const pairs = sf.pairs.slice(0, 3).map((p) => `${p.pair[0]}→${p.pair[1]}`).join(', ');
    out.push({ kind: 'pattern', weight: 5 + sf.ratio!, text: `Same-finger pairs on your **${fingerLabel(sf.finger)}** (${pairs}) are ${pct(sf.ratio!)} slower than switching fingers.` });
  }

  const miss = mostMissed.find((k) => k.errors >= 2);
  if (miss) {
    const instead = Object.entries(miss.confusions).sort((a, b) => b[1] - a[1])[0]?.[0];
    out.push({
      kind: 'accuracy',
      weight: 4 + miss.errors,
      text: `You miss **${keyName(miss.key)}** often (${miss.errors} of ${miss.attempts})${instead !== undefined ? `, usually typing **${keyName(instead)}** instead` : ''}.`,
    });
  }

  for (const side of ['Left', 'Right'] as const) {
    const p = pctBent?.[side];
    if (p !== null && p !== undefined && p >= 30) {
      out.push({ kind: 'posture', weight: 3 + p / 50, text: `Your **${side.toLowerCase()} wrist** was bent ${Math.round(p)}% of the time. Keep it level and floating.` });
    }
  }

  out.sort((a, b) => b.weight - a.weight);
  const insights = out.slice(0, max).map(({ kind, text }) => ({ kind, text }));
  if (!insights.length) insights.push({ kind: 'good', text: 'No clear problem patterns in this test. Try a longer test, or turn on punctuation, for more to analyse.' });
  return insights;
}
