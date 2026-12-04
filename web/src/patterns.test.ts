import { describe, expect, it } from 'vitest';
import { analyze } from './analysis/analyze';
import { findFocus, findPatterns, pickMoments, type Patterns } from './analysis/patterns';
import { applyKey, newTest, type Keystroke, type TestState } from './typing/test';

/** Types `text` exactly, with a per-key gap chosen by `gapFor(prevChar, char)`. */
function typeWith(text: string, gapFor: (prev: string, cur: string) => number, keys = [...text]): TestState {
  let s = newTest(text.split(' '));
  let t = 1000;
  keys.forEach((k, i) => {
    if (i > 0) t += gapFor(keys[i - 1], k);
    s = applyKey(s, k, t);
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
    keys.forEach((k, i) => (s = applyKey(s, k, times[i])));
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
    [...'eeeeee'].forEach((k, i) => (s = applyKey(s, k, 1000 + i * 2000)));
    const wrong = new Map(s.keystrokes.map((k) => [k, 'Left:index' as const]));
    expect(pickMoments(s, new Map(), null, wrong).length).toBe(2);
  });

  it('describes typo kinds', () => {
    let s = newTest(['ab', 'cd']);
    ['a', 'x', 'y', ' ', 'c', ' '].forEach((k, i) => (s = applyKey(s, k, 1000 + i * 2000)));
    const titles = pickMoments(s, new Map(), null, new Map(), 10, 0).map((m) => m.title);
    expect(titles).toContain('Typed "x" instead of "b"');
    expect(titles).toContain('Extra letter "y"');
    expect(titles).toContain('Skipped "d"');
  });
});

describe('what to work on', () => {
  const none = { count: 0, errors: 0, timed: 0, medianMs: null, ratio: null, pairs: [] };
  const noPatterns: Patterns = { baselineMs: 100, baselineErrorRate: 0, doubles: none, sameFinger: [] };
  const key = (k: string, attempts: number, errors: number, ms: number, confusions = {}) => ({ key: k, attempts, errors, latencies: Array(attempts - errors).fill(ms), medianMs: ms, confusions });
  const group = (g: ReturnType<typeof findFocus>, id: string) => g.find((x) => x.id === id)!;

  it('lists double letters and same-finger pairs that are wrong or slow, worst first', () => {
    const g = findFocus({
      habits: null,
      typicalMs: 100,
      keys: [],
      patterns: {
        ...noPatterns,
        doubles: { count: 9, errors: 2, timed: 7, medianMs: 110, ratio: 1.1, pairs: [
          { pair: 'll', count: 3, errors: 0, timed: 3, medianMs: 180 },
          { pair: 'oo', count: 4, errors: 2, timed: 2, medianMs: 100 },
          { pair: 'ss', count: 2, errors: 0, timed: 2, medianMs: 105 },
        ] },
        sameFinger: [{ finger: 'Left:middle', count: 3, errors: 1, timed: 2, medianMs: 120, ratio: 1.2, pairs: [{ pair: 'ed', count: 3, errors: 1, timed: 2, medianMs: 120 }] }],
      },
    });
    expect(group(g, 'doubles').items).toEqual([
      { targets: ['oo'], finger: undefined, wrong: { errors: 2, of: 4 }, slow: undefined },
      { targets: ['ll'], finger: undefined, wrong: undefined, slow: { ms: 180, ratio: 1.8 } },
    ]);
    expect(group(g, 'same-finger').items).toMatchObject([{ targets: ['e→d'], finger: 'Left:middle', wrong: { errors: 1, of: 3 } }]);
    expect(g.some((x) => x.id === 'fingers')).toBe(false); // no camera
  });

  it('reports a finger as a whole when its pairs are slow together but were each typed once', () => {
    const pairs = ['rt', 'fg', 'tr'].map((pair) => ({ pair, count: 1, errors: 0, timed: 1, medianMs: 200 }));
    const g = findFocus({ habits: [], typicalMs: 100, keys: [], patterns: { ...noPatterns, sameFinger: [{ finger: 'Left:index', count: 3, errors: 0, timed: 3, medianMs: 200, ratio: 2, pairs }] } });
    expect(group(g, 'same-finger').items).toMatchObject([{ targets: ['r→t', 'f→g', 't→r'], finger: 'Left:index', slow: { ratio: 2 } }]);
  });

  it("doesn't call same-finger pairs slow for taking the extra time everyone needs", () => {
    const pairs = ['rt', 'fg', 'tr'].map((pair) => ({ pair, count: 1, errors: 0, timed: 1, medianMs: 150 }));
    const g = findFocus({ habits: [], typicalMs: 100, keys: [], patterns: { ...noPatterns, sameFinger: [{ finger: 'Left:index', count: 3, errors: 0, timed: 3, medianMs: 150, ratio: 1.5, pairs }] } });
    expect(group(g, 'same-finger').items).toEqual([]);
  });

  it('lists letters missed or slow, with what was typed instead, but not one-off slips', () => {
    const g = findFocus({
      habits: [],
      typicalMs: 100,
      patterns: noPatterns,
      keys: [key('d', 8, 3, 100, { s: 2, f: 1 }), key('x', 4, 0, 160), key('e', 20, 1, 100, { r: 1 }), key('t', 12, 0, 105), key('q', 1, 0, 400)],
    });
    expect(group(g, 'letters').items).toEqual([
      { targets: ['d'], wrong: { errors: 3, of: 8, instead: 's' }, slow: undefined },
      { targets: ['x'], wrong: undefined, slow: { ms: 160, ratio: 1.6 } },
    ]);
  });

  it('lists repeated wrong-finger presses only', () => {
    const habit = (k: string, count: number, total: number) => ({ key: k, used: 'Left:index' as const, count, total, expected: ['Left:middle' as const] });
    const g = findFocus({ habits: [habit('e', 6, 6), habit('c', 1, 2)], typicalMs: 100, keys: [], patterns: noPatterns });
    expect(group(g, 'fingers').items).toEqual([{ targets: ['e'], used: { finger: 'Left:index', should: ['Left:middle'], times: 6, of: 6 } }]);
  });

  it('is wired into analyze', () => {
    const a = analyze(typeWith('book look good', (p, c) => (p === c ? 300 : 100)));
    expect(group(a.focus, 'doubles').items).toMatchObject([{ targets: ['oo'], slow: { ms: 300, ratio: 3 } }]);
    expect(Array.isArray(a.moments)).toBe(true);
  });
});
