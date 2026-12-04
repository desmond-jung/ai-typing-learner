// Letter-pair patterns, replay moments and what to work on.

import { expectedFingers, fingerLabel, type FingerId } from '../typing/fingerMap';
import type { Keystroke, TestState } from '../typing/test';
import { usualRatio, type Move } from './usual';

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
  timed: number; // how many of those there were
}

export interface PatternGroup {
  count: number;
  timed: number;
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
  const list = [...pairs.entries()].map(([pair, a]) => ({ pair, count: a.count, errors: a.errors, medianMs: median(a.lat), timed: a.lat.length }));
  list.sort((a, b) => (b.medianMs ?? -1) - (a.medianMs ?? -1) || b.errors - a.errors);
  const all = [...pairs.values()];
  const med = median(all.flatMap((a) => a.lat));
  return {
    count: all.reduce((n, a) => n + a.count, 0),
    errors: all.reduce((n, a) => n + a.errors, 0),
    timed: all.reduce((n, a) => n + a.lat.length, 0),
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
// What to work on
// ---------------------------------------------------------------------------

export interface FocusItem {
  /** Keys or pairs: "e", "oo", "e→d", or several for a whole group. */
  targets: string[];
  finger?: FingerId;
  /** Got wrong this often, and what was typed instead most of the time. */
  wrong?: { errors: number; of: number; instead?: string };
  /** Slower than the comparison speed by this factor. */
  slow?: { ms: number; ratio: number };
  /** Pressed with the wrong finger. */
  used?: { finger: FingerId; should: FingerId[]; times: number; of: number };
}

export interface FocusGroup {
  id: 'fingers' | 'doubles' | 'same-finger' | 'letters';
  items: FocusItem[]; // worst first; empty = nothing stood out
  /** Was there anything of this kind in the test to judge? */
  seen: boolean;
}

export interface FocusInput {
  /** null = the camera saw no hands. */
  habits: { key: string; used: FingerId; count: number; total: number; expected: FingerId[] }[] | null;
  patterns: Patterns;
  keys: { key: string; attempts: number; errors: number; latencies: number[]; medianMs: number | null; confusions: Record<string, number> }[];
  typicalMs: number | null;
}

const SLOW = 1.25; // 25% slower than usual
/** Two keys on one finger take everyone longer, so a pair is only slow when it's beyond what's normal at this speed. */
export const slowFrom = (move: Move, baselineMs: number) => SLOW * Math.max(1, usualRatio(move, baselineMs));
const often = (errors: number, of: number) => errors >= 2 ? errors / of >= 0.1 : errors === 1 && of >= 2 && of <= 4;
const severity = (i: FocusItem) => (i.wrong ? i.wrong.errors * (1 + i.wrong.errors / i.wrong.of) : 0) + (i.slow ? i.slow.ratio - 1 : 0);
const worstFirst = (items: FocusItem[], max: number) => items.sort((a, b) => severity(b) - severity(a)).slice(0, max);
const pairName = (p: string) => (p[0] === p[1] ? p : `${p[0]}→${p[1]}`);

/** Problems among letter pairs; if no single pair stands out but together they're slow, says that instead. */
function pairItems(g: PatternGroup, baselineMs: number | null, finger?: FingerId): FocusItem[] {
  const items: FocusItem[] = [];
  const limit = baselineMs ? slowFrom(finger ? 'same-finger' : 'double', baselineMs) : Infinity;
  for (const p of g.pairs) {
    const ratio = p.medianMs !== null && baselineMs ? p.medianMs / baselineMs : 0;
    const wrong = often(p.errors, p.count) ? { errors: p.errors, of: p.count } : undefined;
    const slow = p.timed >= 2 && ratio >= limit ? { ms: p.medianMs!, ratio } : undefined;
    if (wrong || slow) items.push({ targets: [pairName(p.pair)], finger, wrong, slow });
  }
  if (!items.length && g.timed >= 3 && g.ratio !== null && g.ratio >= limit)
    items.push({ targets: g.pairs.slice(0, 4).map((p) => pairName(p.pair)), finger, slow: { ms: g.medianMs!, ratio: g.ratio } });
  return items;
}

/** Everything that went wrong or was slow in a test, grouped. One-off slips on common keys are left out. */
export function findFocus({ habits, patterns, keys, typicalMs }: FocusInput): FocusGroup[] {
  const groups: FocusGroup[] = [];
  if (habits)
    groups.push({
      id: 'fingers',
      seen: true,
      // A habit needs repeat evidence: at least twice, and at least 30% of that key's presses.
      items: habits
        .filter((h) => h.count >= 2 && h.count / h.total >= 0.3)
        .slice(0, 5)
        .map((h) => ({ targets: [h.key], used: { finger: h.used, should: h.expected, times: h.count, of: h.total } })),
    });
  groups.push({ id: 'doubles', seen: patterns.doubles.count > 0, items: worstFirst(pairItems(patterns.doubles, patterns.baselineMs), 5) });
  groups.push({
    id: 'same-finger',
    seen: patterns.sameFinger.length > 0,
    items: worstFirst(patterns.sameFinger.flatMap((g) => pairItems(g, patterns.baselineMs, g.finger)), 6),
  });
  const letters: FocusItem[] = [];
  for (const k of keys) {
    const ratio = k.medianMs !== null && typicalMs ? k.medianMs / typicalMs : 0;
    const instead = Object.entries(k.confusions).sort((a, b) => b[1] - a[1])[0]?.[0];
    const wrong = often(k.errors, k.attempts) ? { errors: k.errors, of: k.attempts, instead } : undefined;
    const slow = k.latencies.length >= 3 && ratio >= SLOW ? { ms: k.medianMs!, ratio } : undefined;
    if (wrong || slow) letters.push({ targets: [k.key], wrong, slow });
  }
  groups.push({ id: 'letters', seen: keys.length > 0, items: worstFirst(letters, 6) });
  return groups;
}
