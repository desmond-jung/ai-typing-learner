// Practice plans: turn what the analysis found into short targeted drills, then
// measure each drill on exactly the keys / letter pairs it targets and compare
// with the test it came from.
//
// Flow: test -> analyze() -> buildPlan() -> drillText() -> (typed as a normal
// test) -> analyze() -> measureDrill() before/after -> evaluateDrill() -> history.

import { expectedKey, median, PAUSE_MS, type Analysis } from './analyze';
import { slowFrom } from './patterns';
import { usualRatio } from './usual';
import { expectedFingers, fingerLabel, type FingerId } from '../typing/fingerMap';
import { WORDS, type Rng } from '../typing/words';
import type { Keystroke, TestState } from '../typing/test';

export type DrillKind =
  | 'finger' // a key typed with the wrong finger
  | 'same-finger' // two letters on one finger in a row (e→d)
  | 'double' // the same letter twice (oo)
  | 'confusion' // a key often missed, usually for one particular other key
  | 'bigram' // a slow letter pair on different fingers
  | 'keys' // fallback: generally weak keys
  // From habits seen over many tests (habits.ts):
  | 'position' // pairs that share a position on the keyboard
  | 'starts' // the first letter of each word
  | 'words'; // particular words

export interface Drill {
  /** Stable across tests, so progress can be tracked: kind + target. */
  id: string;
  kind: DrillKind;
  title: string;
  /** The evidence from the test (supports **emphasis**). */
  why: string;
  /** One coaching tip for while you type. */
  how: string;
  /** Single keys the drill targets (finger / confusion / keys drills). */
  keys: string[];
  /** Letter pairs the drill targets (pair drills; confusion uses both orders). */
  pairs: string[];
  /** Whole words the drill targets (words drills). */
  words?: string[];
  /** How it went over many past tests, for drills that don't come from a single one. */
  before?: DrillMetrics;
  /** The finger that should do the work, when one does. */
  finger?: FingerId;
  goal: Goal;
  /** Higher = shown first. */
  weight: number;
}

export interface Goal {
  /** Minimum accuracy on the target keys / pairs (0-1). */
  accuracy: number;
  /** Minimum share of target keys pressed with the right finger (camera on). */
  fingerPct?: number;
  /** Target pairs at most this many times your finger-switching speed... */
  maxRatio?: number;
  /** ...or at least this much faster than in the original test (0.15 = 15%). */
  improve?: number;
}

const HOME: Record<string, string> = {
  'Left:pinky': 'a', 'Left:ring': 's', 'Left:middle': 'd', 'Left:index': 'f',
  'Right:index': 'j', 'Right:middle': 'k', 'Right:ring': 'l', 'Right:pinky': 'p',
};
const isLetter = (c: string) => /^[a-z]$/.test(c);
const pairLabel = (p: string) => (p[0] === p[1] ? p : `${p[0]}→${p[1]}`);
const pct = (r: number) => `${Math.round((r - 1) * 100)}%`;

// ---------------------------------------------------------------------------
// Building a plan
// ---------------------------------------------------------------------------

/** Up to `max` drills for the clearest problems in a test, most important first. */
export function buildPlan(a: Analysis, max = 4): Drill[] {
  const drills: Drill[] = [];
  const covered = new Set<string>(); // keys / pairs already drilled
  const add = (d: Drill) => {
    if (drills.some((x) => x.id === d.id)) return;
    drills.push(d);
    [...d.keys, ...d.pairs].forEach((k) => covered.add(k));
  };
  const accuracyGoal = Math.max(0.9, Math.min(0.97, a.accuracy / 100 + 0.02));

  // 1. Wrong-finger habits (needs the camera). Repeat evidence only.
  for (const h of (a.fingers?.habits ?? []).filter((h) => isLetter(h.key) && h.count >= 2 && h.count / h.total >= 0.3).slice(0, 2)) {
    const finger = h.expected[0];
    add({
      id: `finger:${h.key}:${finger}`,
      kind: 'finger',
      title: `${h.key.toUpperCase()} with your ${fingerLabel(finger)}`,
      why: `You pressed **${h.key}** with your **${fingerLabel(h.used)}** ${h.count} of ${h.total} times.`,
      how: `Rest on the home row and reach ${h.key} from ${HOME[finger]?.toUpperCase() ?? 'home'} with your ${fingerLabel(finger)}, then come back. Go slowly; the camera checks every press.`,
      keys: [h.key],
      pairs: [],
      finger,
      goal: { accuracy: accuracyGoal, fingerPct: 0.9 },
      weight: 10 + h.count,
    });
  }

  // 2. Same-finger pairs that are clearly slower than switching fingers.
  const base = a.patterns.baselineMs ?? 150;
  const sf = a.patterns.sameFinger.find((g) => g.count >= 3 && g.ratio !== null && g.ratio >= slowFrom('same-finger', base));
  if (sf) {
    const pairs = sf.pairs.filter((p) => p.count >= 1).slice(0, 3).map((p) => p.pair);
    add({
      id: `same-finger:${sf.finger}:${pairs.join(',')}`,
      kind: 'same-finger',
      title: `${pairs.map(pairLabel).join(', ')} on your ${fingerLabel(sf.finger)}`,
      why: `Pairs your **${fingerLabel(sf.finger)}** types twice in a row were **${pct(sf.ratio!)} slower** than switching fingers.`,
      how: `Make it one smooth movement: start moving to the second key as the first one goes down, instead of pausing in between.`,
      keys: [],
      pairs,
      finger: sf.finger,
      goal: { accuracy: accuracyGoal, maxRatio: 1.1 * usualRatio('same-finger', base), improve: 0.15 },
      weight: 6 + sf.ratio!,
    });
  }

  // 3. Double letters: slow or error-prone.
  const d = a.patterns.doubles;
  const dErr = d.count ? d.errors / d.count : 0;
  const slowDoubles = d.ratio !== null && d.ratio >= slowFrom('double', base);
  if (d.count >= 3 && (slowDoubles || dErr >= 0.2)) {
    const pairs = d.pairs.slice(0, 3).map((p) => p.pair);
    add({
      id: `double:${pairs.join(',')}`,
      kind: 'double',
      title: `Double letters: ${pairs.join(', ')}`,
      why:
        slowDoubles
          ? `Double letters took **${pct(d.ratio!)} longer** than switching fingers.`
          : `You slipped on **${d.errors} of ${d.count}** double letters.`,
      how: `Two quick taps from the same finger, like a drum roll. Don't lift high between them.`,
      keys: [],
      pairs,
      goal: { accuracy: accuracyGoal, maxRatio: 1.1 * Math.max(1, usualRatio('double', base)), improve: 0.15 },
      weight: 5 + (d.ratio ?? 1) + dErr * 5,
    });
  }

  // 4. Keys you miss, usually for one particular other key.
  for (const k of a.mostMissed.filter((k) => isLetter(k.key) && k.errors >= 2 && !covered.has(k.key)).slice(0, 1)) {
    const instead = Object.entries(k.confusions).filter(([c]) => isLetter(c)).sort((x, y) => y[1] - x[1])[0]?.[0];
    const finger = expectedFingers(k.key)[0];
    add({
      id: `confusion:${k.key}:${instead ?? ''}`,
      kind: 'confusion',
      title: instead ? `Tell ${k.key.toUpperCase()} from ${instead.toUpperCase()}` : `Accuracy on ${k.key.toUpperCase()}`,
      why: `You missed **${k.key}** ${k.errors} of ${k.attempts} times${instead ? `, usually typing **${instead}** instead` : ''}.`,
      how: instead
        ? `${k.key} is your ${fingerLabel(finger)}${expectedFingers(instead)[0] ? `, ${instead} is your ${fingerLabel(expectedFingers(instead)[0])}` : ''}. Say the letter in your head and slow down until every press is right.`
        : `Slow down on ${k.key} until every press is right; speed comes back on its own.`,
      keys: [k.key],
      pairs: instead ? [k.key + instead, instead + k.key] : [],
      finger,
      goal: { accuracy: Math.max(0.95, accuracyGoal) },
      weight: 4 + k.errors,
    });
  }

  // 5. Slow letter pairs on different fingers (not already covered).
  const typical = a.overallMedianMs;
  for (const b of a.slowestBigrams.filter((b) => isLetter(b.from) && isLetter(b.to) && b.from !== b.to).slice(0, 4)) {
    const pair = b.from + b.to;
    if (covered.has(pair) || !typical || b.medianMs < typical * 1.5 || drills.length >= max) continue;
    if (expectedFingers(b.from)[0] === expectedFingers(b.to)[0]) continue; // same finger: handled above
    add({
      id: `bigram:${pair}`,
      kind: 'bigram',
      title: `Speed up ${pairLabel(pair)}`,
      why: `**${pairLabel(pair)}** took ${Math.round(b.medianMs)} ms, **${(b.medianMs / typical).toFixed(1)}×** your usual ${Math.round(typical)} ms.`,
      how: `Get your ${fingerLabel(expectedFingers(b.to)[0])} moving towards ${b.to} while ${b.from} is still going down.`,
      keys: [],
      pairs: [pair],
      goal: { accuracy: accuracyGoal, maxRatio: 1.3, improve: 0.15 },
      weight: 3 + b.medianMs / typical,
    });
    break;
  }

  // Fallback: nothing specific stood out, so drill the weakest keys.
  if (!drills.length) {
    const keys = [...a.mostMissed.slice(0, 3), ...a.slowestKeys].map((k) => k.key).filter(isLetter);
    const uniq = [...new Set(keys)].slice(0, 4);
    if (uniq.length) {
      add({
        id: `keys:${uniq.join('')}`,
        kind: 'keys',
        title: `Weakest keys: ${uniq.join(' ').toUpperCase()}`,
        why: `No single pattern stood out, so this drills the keys you were slowest on or missed.`,
        how: `Keep an even rhythm; aim for no errors rather than speed.`,
        keys: uniq,
        pairs: [],
        goal: { accuracy: accuracyGoal },
        weight: 1,
      });
    }
  }

  return drills.sort((x, y) => y.weight - x.weight).slice(0, max);
}

// ---------------------------------------------------------------------------
// Drill text: isolate the movement, then use it in real and made-up words
// ---------------------------------------------------------------------------

const PREFIX = ['', '', 's', 't', 'b', 'm', 'r', 'pl', 'st', 'h'];
const SUFFIX = ['', 'a', 'o', 'in', 'er', 's', 'y', 'an', 'ing'];
const pick = <T,>(xs: T[], rng: Rng) => xs[Math.floor(rng() * xs.length)];
function shuffle<T>(xs: T[], rng: Rng): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Short sequences that repeat just the movement being trained. */
function isolation(d: Drill, rng: Rng): string[] {
  if (d.kind === 'finger') {
    const k = d.keys[0];
    let anchor = HOME[d.finger!] ?? 'f';
    if (anchor === k) anchor = d.finger === 'Left:index' ? 'r' : d.finger === 'Right:index' ? 'u' : 'f';
    return [`${anchor}${k}${anchor}`, `${k}${anchor}${k}`, `${anchor}${k}${k}${anchor}`, `${k}${anchor}`, `${anchor}${anchor}${k}`, `${k}${anchor}${anchor}${k}`];
  }
  if (d.kind === 'confusion' && d.pairs.length) {
    const [a, b] = d.pairs[0];
    return [`${a}${a}${b}`, `${a}${b}${a}`, `${b}${a}${a}`, `${a}${b}${b}${a}`, `${a}${a}`, `${b}${a}${b}${a}`];
  }
  const units = d.pairs.length ? d.pairs : d.keys;
  const variants = shuffle(
    units.flatMap((p) => (p.length === 2 ? [p, p + p, p[1] + p, p + p[0]] : [p + p, p + p + p, p])),
    rng,
  );
  return Array.from({ length: 6 }, (_, i) => variants[i % variants.length]);   // always six reps
}

/** Real words containing the targets, weighted by how many times they appear. */
function realWords(d: Drill, n: number, rng: Rng): string[] {
  const targets = d.pairs.length && !(d.kind === 'confusion' && d.keys.length) ? d.pairs : d.keys;
  const weighted: string[] = [];
  for (const w of WORDS) {
    let hits = 0;
    for (const t of targets) for (let i = w.indexOf(t); i !== -1; i = w.indexOf(t, i + 1)) hits++;
    for (let i = 0; i < hits; i++) weighted.push(w);
  }
  if (!weighted.length) return [];
  const out: string[] = [];
  const distinct = new Set(weighted).size;
  for (let guard = 0; out.length < Math.min(n, distinct * 2) && guard < n * 20; guard++) {
    const w = pick(weighted, rng);
    if (w !== out[out.length - 1]) out.push(w);
  }
  return out;
}

/** Made-up but pronounceable words built around the targets (fills in where real words run out). */
function madeUpWords(d: Drill, n: number, rng: Rng): string[] {
  const units = d.pairs.length ? d.pairs : d.keys;
  const out: string[] = [];
  while (out.length < n) {
    const w = pick(PREFIX, rng) + pick(units, rng) + pick(SUFFIX, rng);
    if (w.length >= 2 && w !== out[out.length - 1]) out.push(w);
  }
  return out;
}

/** The words to type for one round of a drill (~26 words). */
export function drillText(d: Drill, rng: Rng = Math.random): string[] {
  if (d.kind === 'starts') {
    // Short words, so there's a new one to get to every few letters.
    const short = WORDS.filter((w) => w.length <= 4);
    const out: string[] = [];
    while (out.length < 30) {
      const w = pick(short, rng);
      if (w !== out[out.length - 1]) out.push(w);
    }
    return out;
  }
  if (d.words?.length) {
    const again = d.words.flatMap((w) => [w, w]);
    const pairs = new Set(d.words.flatMap((w) => [...w].slice(1).map((c, i) => w[i] + c)));
    const alike = shuffle(WORDS.filter((w) => !d.words!.includes(w) && [...w].slice(1).filter((c, i) => pairs.has(w[i] + c)).length >= 2), rng).slice(0, 8);
    const each = Math.ceil(12 / d.words.length); // then each one again, between words that share letters with it
    return [...again, ...shuffle([...Array.from({ length: each }, () => d.words!).flat(), ...alike], rng)];
  }
  const real = realWords(d, 14, rng);
  const made = madeUpWords(d, 20 - real.length, rng);
  return [...isolation(d, rng), ...shuffle([...real, ...made], rng)];
}

// ---------------------------------------------------------------------------
// Measuring a drill
// ---------------------------------------------------------------------------

export interface DrillMetrics {
  /** Target keystrokes found (keys, or the second letter of target pairs). */
  strokes: number;
  accuracy: number | null;
  /** Median clean time to press the target (ms). */
  medianMs: number | null;
  /** Your median finger-switching time in this test, the comparison point (ms). */
  baselineMs: number | null;
  /** Share of target keys pressed with the right finger, and how many the camera credited. */
  fingerPct: number | null;
  fingerN: number;
}

/** Measures how you did on exactly what a drill targets, in any test (the original or a drill round). */
export function measureDrill(d: Drill, state: TestState, a: Analysis): DrillMetrics {
  const all = state.keystrokes;
  const pairSet = new Set(d.kind === 'confusion' && d.keys.length ? [] : d.pairs);
  const keySet = new Set(d.keys);
  let n = 0;
  let ok = 0;
  const lats: number[] = [];
  let fingerN = 0;
  let fingerOk = 0;

  all.forEach((s: Keystroke, i) => {
    if (s.kind === 'backspace') return;
    let hit = false;
    const word = state.words[s.word] ?? '';
    if (d.kind === 'starts') {
      hit = s.kind === 'char' && s.pos === 0 && s.word > 0;
    } else if (d.words?.length) {
      hit = d.words.includes(word);
    } else if (pairSet.size) {
      hit = s.kind === 'char' && s.pos >= 1 && s.expected !== '' && pairSet.has(word.slice(s.pos - 1, s.pos + 1).toLowerCase());
    } else {
      hit = keySet.has(expectedKey(s, state.words));
    }
    if (!hit) return;
    n++;
    if (s.correct) ok++;
    const prev = all[i - 1];
    if (s.correct && prev && prev.kind !== 'backspace' && prev.correct && s.t - prev.t <= PAUSE_MS) {
      // pairs only count when the previous keystroke really was the pair's first letter
      if (!pairSet.size || (prev.word === s.word && prev.pos === s.pos - 1)) lats.push(s.t - prev.t);
    }
    if (d.finger) {
      const used = a.fingers?.byStroke.get(s);
      if (used) {
        fingerN++;
        if (expectedFingers(s.typed).includes(used)) fingerOk++;
      }
    }
  });

  return {
    strokes: n,
    accuracy: n ? ok / n : null,
    medianMs: median(lats),
    baselineMs: a.patterns.baselineMs,
    fingerPct: fingerN ? fingerOk / fingerN : null,
    fingerN,
  };
}

export interface Check {
  label: string;
  value: string;
  target: string;
  /** null = not enough data to judge (doesn't count against passing). */
  ok: boolean | null;
}

export interface DrillVerdict {
  passed: boolean;
  checks: Check[];
}

const MIN_STROKES = 5;
const fmtPct = (v: number | null) => (v === null ? '–' : `${Math.round(v * 100)}%`);
const fmtMs = (v: number | null) => (v === null ? '–' : `${Math.round(v)} ms`);

/** Did this round meet the drill's goal? Compares with the original test where that's the goal. */
export function evaluateDrill(d: Drill, after: DrillMetrics, before: DrillMetrics | null): DrillVerdict {
  const checks: Check[] = [];
  const enough = after.strokes >= MIN_STROKES;
  checks.push({
    label: 'Accuracy on target',
    value: fmtPct(after.accuracy),
    target: `≥ ${Math.round(d.goal.accuracy * 100)}%`,
    ok: enough ? (after.accuracy ?? 0) >= d.goal.accuracy : null,
  });
  if (d.goal.fingerPct !== undefined) {
    checks.push({
      label: 'Right finger',
      value: after.fingerN ? `${fmtPct(after.fingerPct)} (${after.fingerN} seen)` : 'camera off',
      target: `≥ ${Math.round(d.goal.fingerPct * 100)}%`,
      ok: after.fingerN >= MIN_STROKES ? (after.fingerPct ?? 0) >= d.goal.fingerPct : null,
    });
  }
  if (d.goal.maxRatio !== undefined || d.goal.improve !== undefined) {
    const ratio = after.medianMs !== null && after.baselineMs ? after.medianMs / after.baselineMs : null;
    const gain = after.medianMs !== null && before?.medianMs ? 1 - after.medianMs / before.medianMs : null;
    const fastEnough = ratio !== null && d.goal.maxRatio !== undefined && ratio <= d.goal.maxRatio;
    const improved = gain !== null && d.goal.improve !== undefined && gain >= d.goal.improve;
    checks.push({
      label: 'Speed on target',
      value:
        after.medianMs === null
          ? '–'
          : `${fmtMs(after.medianMs)}${gain !== null ? ` (${gain >= 0 ? `${Math.round(gain * 100)}% faster` : `${Math.round(-gain * 100)}% slower`})` : ''}`,
      target: [
        d.goal.maxRatio !== undefined && after.baselineMs ? `≤ ${fmtMs(after.baselineMs * d.goal.maxRatio)}` : null,
        d.goal.improve !== undefined && before?.medianMs ? `or ${Math.round(d.goal.improve * 100)}% faster` : null,
      ]
        .filter(Boolean)
        .join(' '),
      ok: after.medianMs === null || !enough ? null : fastEnough || improved,
    });
  }
  const judged = checks.filter((c) => c.ok !== null);
  return { passed: judged.length > 0 && judged.every((c) => c.ok), checks };
}

// ---------------------------------------------------------------------------
// Progress across sessions (local only)
// ---------------------------------------------------------------------------

export interface DrillProgress {
  attempts: number;
  passes: number;
  /** Passes in a row; 2+ counts as mastered. */
  streak: number;
  lastAt: number;
}
export type ProgressMap = Record<string, DrillProgress>;
export const MASTERED_STREAK = 2;
const PROGRESS_KEY = 'atl.practice';

export function loadProgress(): ProgressMap {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? '{}');
    return typeof saved === 'object' && saved !== null ? (saved as ProgressMap) : {};
  } catch {
    return {};
  }
}

export function recordAttempt(progress: ProgressMap, id: string, passed: boolean, now = Date.now()): ProgressMap {
  const p = progress[id] ?? { attempts: 0, passes: 0, streak: 0, lastAt: 0 };
  const next = {
    ...progress,
    [id]: { attempts: p.attempts + 1, passes: p.passes + (passed ? 1 : 0), streak: passed ? p.streak + 1 : 0, lastAt: now },
  };
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable: progress just won't persist */
  }
  return next;
}
