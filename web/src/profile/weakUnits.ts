// Weak keys and letter pairs pulled from saved test history — feeds "For you" text.

import { findHabits } from '../analysis/habits';
import { loadHistory, type TestRecord } from './store';

export interface WeakUnits {
  /** Single letters that are slow or error-prone. */
  keys: string[];
  /** Two-letter pairs like "th" or "ed". */
  pairs: string[];
  /** How many saved tests informed this (0 = nothing to go on yet). */
  fromTests: number;
}

const empty = (): WeakUnits => ({ keys: [], pairs: [], fromTests: 0 });

/** Score letters from recent key tallies when habits aren't ready yet. */
function fromKeyStats(tests: TestRecord[]): { keys: string[]; pairs: string[] } {
  const score = new Map<string, number>();
  let typical = 0;
  let n = 0;
  for (const t of tests) {
    for (const [, [, , ms]] of Object.entries(t.keys)) {
      if (ms !== null) {
        typical += ms;
        n++;
      }
    }
  }
  const base = n ? typical / n : 180;
  for (const t of tests) {
    for (const [k, [attempts, errors, ms]] of Object.entries(t.keys)) {
      if (!/^[a-z]$/.test(k) || attempts < 2) continue;
      const err = errors / attempts;
      const slow = ms !== null && ms > base * 1.25 ? (ms / base - 1) : 0;
      if (err < 0.08 && slow <= 0) continue;
      score.set(k, (score.get(k) ?? 0) + err * 2 + slow);
    }
  }
  const keys = [...score.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([k]) => k);

  const pairScore = new Map<string, number>();
  for (const t of tests) {
    if (!t.detail) continue;
    for (const [pair, [seen, wrong, timed, sum]] of Object.entries(t.detail.pairs)) {
      if (pair.length !== 2 || pair[0] === ' ') continue;
      const p = pair.toLowerCase();
      if (!/^[a-z]{2}$/.test(p)) continue;
      const miss = seen ? wrong / seen : 0;
      const lag = timed > 0 ? sum / timed / 100 : 0; // average ln-ratio units
      if (miss < 0.1 && lag < 0.2) continue;
      pairScore.set(p, (pairScore.get(p) ?? 0) + miss * 2 + Math.max(0, lag));
    }
  }
  const pairs = [...pairScore.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([p]) => p);
  return { keys, pairs };
}

/** Weak units for the signed-in (or signed-out) history bucket. */
export function weakUnitsFor(accountId: string | null): WeakUnits {
  const tests = loadHistory(accountId);
  if (!tests.length) return empty();
  const habits = findHabits(tests);
  const keys = new Set<string>();
  const pairs = new Set<string>();
  for (const h of habits.habits) {
    for (const k of h.drill.keys) if (/^[a-z]$/.test(k)) keys.add(k);
    for (const p of h.drill.pairs) {
      const clean = p.replace(/[^a-z]/gi, '').toLowerCase();
      if (clean.length >= 2) pairs.add(clean.slice(0, 2));
      for (const c of clean) if (/[a-z]/.test(c)) keys.add(c);
    }
  }
  if (keys.size < 2) {
    const fallback = fromKeyStats(tests.slice(-30));
    for (const k of fallback.keys) keys.add(k);
    for (const p of fallback.pairs) pairs.add(p);
  }
  return {
    keys: [...keys].slice(0, 10),
    pairs: [...pairs].slice(0, 8),
    fromTests: tests.length,
  };
}
