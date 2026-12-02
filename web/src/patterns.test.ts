import { describe, expect, it } from 'vitest';
import { analyze } from './analysis/analyze';
import { buildInsights, findPatterns, pickMoments, type Patterns } from './analysis/patterns';
import { applyKey, newTest, type Keystroke, type TestState } from './typing/test';

/** Types `text` exactly, with a per-key gap chosen by `gapFor(prevChar, char)`. */
function typeWith(text: string, gapFor: (prev: string, cur: string) => number, keys = [...text]): TestState {
  let s = newTest(text.split(' '));
  let t = 1000;
  keys.forEach((k, i) => {
    if (i > 0) t += gapFor(keys[i - 1], k);
    s = applyKey(s, k, t, null);
  });
  return s;
}
const latMap = (s: TestState) => analyzeLat(s);
function analyzeLat(s: TestState) {
  // Same clean-latency rule as the analyzer.
  const m = new Map<Keystroke, number>();
  s.keystrokes.forEach((k, i) => {
    const p = s.keystrokes[i - 1];
    if (k.kind !== 'backspace' && k.correct && p && p.kind !== 'backspace' && p.correct && k.t - p.t <= 2000) m.set(k, k.t - p.t);
  });
  return m;
}

describe('patterns', () => {
  it('finds slow double letters', () => {
    // "book look": the second o (double) takes 300ms, everything else 100ms.
    const s = typeWith('book look good', (p, c) => (p === c ? 300 : 100));
    const p = findPatterns(s, latMap(s));
    expect(p.doubles.pairs.map((x) => x.pair)).toEqual(['oo']);
    expect(p.doubles.count).toBe(3);
    expect(p.doubles.medianMs).toBe(300);
    expect(p.baselineMs).toBe(100);
    expect(p.doubles.ratio).toBeCloseTo(3);
  });

  it('groups same-finger pairs by the chart finger', () => {
    // "ed" and "de" are both left middle; "un" is right index. Make left-middle pairs slow.
    const s = typeWith('red den fun', (p, c) => (['ed', 'de'].includes(p + c) ? 260 : 100));
    const p = findPatterns(s, latMap(s));
    const lm = p.sameFinger.find((g) => g.finger === 'Left:middle')!;
    expect(lm.pairs.map((x) => x.pair).sort()).toEqual(['de', 'ed']);
    expect(lm.ratio).toBeCloseTo(2.6);
    expect(p.sameFinger.find((g) => g.finger === 'Right:index')!.pairs[0].pair).toBe('un');
    expect(p.sameFinger[0].finger).toBe('Left:middle'); // worst first
  });

  it('counts errors on the second letter of a pair', () => {
    const s = typeWith('see', () => 100, ['s', 'e', 'x']);
    const p = findPatterns(s, latMap(s));
    expect(p.doubles).toMatchObject({ count: 1, errors: 1 });
  });
});

describe('moments', () => {
  it('picks typos, wrong fingers and hesitations, spaced apart, in time order', () => {
    // "the quick": typo on q (typed w) at ~1.4s, big hesitation before k later.
    const keys = [...'the wuick'];
    let s = newTest(['the', 'quick']);
    const times = [1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700, 3500]; // 1.8s hesitation before k (under the 2s pause cutoff)
    keys.forEach((k, i) => (s = applyKey(s, k, times[i], null)));
    const lat = analyzeLat(s);
    const wrongFinger = new Map([[s.keystrokes[1], 'Left:index' as const]]); // h pressed with left index
    const m = pickMoments(s, lat, 100, wrongFinger);
    expect(m.map((x) => x.kind)).toEqual(['typo', 'slow']);
    expect(m[0].title).toBe('Typed "w" instead of "q"');
    expect(m[1].title).toBe('Hesitated before "k"');
    // the wrong-finger press at 1100 is within 1.5s of the typo, which outranks it
  });

  it('caps repeats of the same mistake at two clips', () => {
    let s = newTest(['eeeeee']);
    [...'eeeeee'].forEach((k, i) => (s = applyKey(s, k, 1000 + i * 2000, null)));
    const wrong = new Map(s.keystrokes.map((k) => [k, 'Left:index' as const]));
    expect(pickMoments(s, new Map(), null, wrong).length).toBe(2);
  });

  it('describes typo kinds', () => {
    let s = newTest(['ab', 'cd']);
    ['a', 'x', 'y', ' ', 'c', ' '].forEach((k, i) => (s = applyKey(s, k, 1000 + i * 2000, null)));
    const titles = pickMoments(s, new Map(), null, new Map(), 10, 0).map((m) => m.title);
    expect(titles).toContain('Typed "x" instead of "b"');
    expect(titles).toContain('Extra letter "y"');
    expect(titles).toContain('Skipped "d"');
  });
});

describe('insights', () => {
  const noPatterns: Patterns = {
    baselineMs: 100, baselineErrorRate: 0,
    doubles: { count: 0, errors: 0, medianMs: null, ratio: null, pairs: [] },
    sameFinger: [],
  };

  it('leads with wrong-finger habits, then patterns', () => {
    const ins = buildInsights({
      habits: [{ key: 'e', used: 'Left:index', count: 6, total: 6, expected: ['Left:middle'] }],
      patterns: {
        ...noPatterns,
        doubles: { count: 4, errors: 0, medianMs: 180, ratio: 1.8, pairs: [{ pair: 'oo', count: 4, errors: 0, medianMs: 180 }] },
        sameFinger: [{ finger: 'Left:index', count: 5, errors: 1, medianMs: 150, ratio: 1.5, pairs: [{ pair: 'rt', count: 3, errors: 1, medianMs: 160 }] }],
      },
      mostMissed: [{ key: 'd', errors: 3, attempts: 8, confusions: { s: 2, f: 1 } }],
      pctBent: { Left: 10, Right: 45 },
    });
    expect(ins[0]).toEqual({ kind: 'finger', text: 'You type **e** with your **left index**. It should be your left middle (6 of 6 times).' });
    expect(ins.map((i) => i.kind)).toEqual(['finger', 'pattern', 'accuracy', 'pattern', 'posture']);
    expect(ins[1].text).toContain('**oo**');
    expect(ins[2].text).toContain('usually typing **s** instead');
    expect(ins[3].text).toContain('**left index** (r→t)');
    expect(ins[4].text).toContain('**right wrist**');
  });

  it('says so when nothing stands out', () => {
    expect(buildInsights({ habits: [], patterns: noPatterns, mostMissed: [], pctBent: null })[0].kind).toBe('good');
  });

  it('is wired into analyze', () => {
    const a = analyze(typeWith('book look good', (p, c) => (p === c ? 300 : 100)));
    expect(a.patterns.doubles.count).toBe(3);
    expect(a.insights[0].kind).toBe('pattern');
    expect(Array.isArray(a.moments)).toBe(true);
  });
});
