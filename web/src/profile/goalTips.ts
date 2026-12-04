// How one test compares with your goals, and what in it would close the gap fastest.

import { keyLabel, type Analysis } from '../analysis/analyze';
import type { HabitReport } from '../analysis/habits';
import { slowFrom } from '../analysis/patterns';
import { usualRatio, type Move } from '../analysis/usual';
import { fingerLabel } from '../typing/fingerMap';
import type { TestState } from '../typing/test';
import type { Goals } from './store';

export interface GoalRow {
  id: 'wpm' | 'accuracy' | 'fingers';
  now: number | null;
  goal: number;
  met: boolean;
}
export interface GoalTip {
  id: GoalRow['id'];
  title: string;
  text: string;
}
export interface GoalReport {
  rows: GoalRow[];
  tips: GoalTip[];
}

const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
const upper = (k: string) => (k === ' ' ? 'space' : keyLabel(k).toUpperCase());

interface Loss {
  title: string;
  what: string;
  ms: number;
}

/** Time this test lost to each thing, compared with your own usual speed in it. */
function timeLost(a: Analysis, test: TestState): Loss[] {
  const base = a.patterns.baselineMs;
  const slowPairs = (move: Move, g: { pairs: { pair: string; medianMs: number | null; timed: number }[] }) =>
    base === null
      ? []
      : g.pairs.filter((p) => p.medianMs !== null && p.medianMs >= base * slowFrom(move, base)).map((p) => ({ pair: p.pair, ms: (p.medianMs! - base * Math.max(1, usualRatio(move, base))) * p.timed }));
  const sum = (xs: { ms: number }[]) => xs.reduce((n, x) => n + x.ms, 0);
  const top = (xs: { pair: string; ms: number }[]) =>
    [...xs]
      .sort((x, y) => y.ms - x.ms)
      .slice(0, 3)
      .map((x) => x.pair)
      .join(', ');
  const doubles = slowPairs('double', a.patterns.doubles);
  const same = a.patterns.sameFinger.flatMap((g) => slowPairs('same-finger', g));
  let fixing = 0; // pressing a wrong key, then deleting it
  test.keystrokes.forEach((k, i) => {
    const prev = test.keystrokes[i - 1];
    if (prev && (k.kind === 'backspace' || !k.correct)) fixing += Math.min(2000, k.t - prev.t);
  });
  return [
    { title: 'Make fewer typos', what: 'Typing and deleting wrong letters', ms: fixing },
    { title: 'Speed up double letters', what: `Double letters (${top(doubles)})`, ms: sum(doubles) },
    { title: 'Speed up same-finger pairs', what: `Letter pairs on one finger (${top(same)})`, ms: sum(same) },
  ].sort((x, y) => y.ms - x.ms);
}

/** Costliest habit first, unless the speed goal is met or not set and the accuracy goal isn't: then mistakes first. */
export function orderForGoals(r: HabitReport, goals: Goals, now: { wpm: number | null; accuracy: number | null }): HabitReport {
  const behind = (goal: number | null, v: number | null) => goal !== null && v !== null && Math.round(v) < goal;
  if (behind(goals.wpm, now.wpm) || !behind(goals.accuracy, now.accuracy)) return r;
  return { ...r, habits: [...r.habits.filter((h) => h.wrong), ...r.habits.filter((h) => !h.wrong)] };
}

export function compareWithGoals(a: Analysis, test: TestState, goals: Goals, calibrated: boolean): GoalReport {
  const rows: GoalRow[] = [];
  const tips: GoalTip[] = [];
  /** Adds the row; returns the goal if this test missed it. */
  const missed = (id: GoalRow['id'], now: number | null): number | null => {
    const goal = goals[id];
    if (goal === null) return null;
    const met = now !== null && Math.round(now) >= goal;
    rows.push({ id, now, goal, met });
    return now === null || met ? null : goal;
  };
  const f = calibrated ? a.fingers : null;
  const wpm = missed('wpm', a.wpm);
  const accuracy = missed('accuracy', a.accuracy);
  const fingers = missed('fingers', f?.correctPct ?? null);

  // Accuracy first: typos also cost speed.
  if (accuracy !== null) {
    const allowed = Math.floor(a.strokes * (1 - accuracy / 100) + 1e-9);
    const worst = a.mostMissed.filter((k) => k.errors >= 2).slice(0, 2);
    const where = worst.length
      ? `You missed ${list(worst.map((k) => `${upper(k.key)} ${times(k.errors)}`))}.`
      : 'They were spread out, so ease off the speed until they stop.';
    tips.push({
      id: 'accuracy',
      title: worst.length ? `Take care with ${list(worst.map((k) => upper(k.key)))}` : 'Slow down a little',
      text: `You made ${a.errors} mistakes; ${accuracy}% allows ${allowed || 'none'} in a test this long. ${where}`,
    });
  }
  if (wpm !== null) {
    const total = a.durationS * 1000;
    const gains = timeLost(a, test)
      .map((l) => ({ ...l, to: (a.wpm * total) / Math.max(total * 0.5, total - l.ms) }))
      .filter((l) => l.ms >= 400 && l.to - a.wpm >= 1);
    for (const g of gains.slice(0, accuracy !== null ? 1 : 2))
      tips.push({
        id: 'wpm',
        title: g.title,
        text: `${g.what} cost you about ${(g.ms / 1000).toFixed(1)} s. Without that, this test would have been about ${Math.round(g.to)} wpm.`,
      });
    if (!gains.length)
      tips.push({
        id: 'wpm',
        title: 'Keep the rhythm, then push',
        text: `No single thing held you back. You're ${Math.ceil(wpm - a.wpm)} wpm short, so try short tests slightly faster than feels comfortable.`,
      });
  }
  const habit = f?.habits[0];
  if (fingers !== null && f && habit) {
    const after = Math.round((100 * (f.correct + habit.count)) / f.attributed);
    tips.push({
      id: 'fingers',
      title: `Use your ${habit.expected.map((x) => fingerLabel(x)).join(' or ')} for ${upper(habit.key)}`,
      text: `You used your ${fingerLabel(habit.used)} ${habit.count} of ${habit.total} times. Fixing just this key takes you from ${Math.round(f.correctPct!)}% to ${after}%.`,
    });
  }
  return { rows, tips };
}
