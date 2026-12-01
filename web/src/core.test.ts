import { describe, expect, it } from 'vitest';
import { analyze, weakKeys } from './analysis/analyze';
import { buildTest, DEFAULT_CONFIG, describe as describeConfig } from './typing/config';
import { applyKey, charCounts, finishTimed, newTest, type TestState } from './typing/test';
import { decorate, generateDrill, generateWords, parseCustom } from './typing/words';
import { FormTracker, type FormSnapshot } from './vision/formTracker';
import { fingerLiftMm, wristAngle, type Vec3 } from './vision/metrics';
import { assignSides } from './vision/sides';

/** Type `keys` (strings, or 'BS' for backspace / 'DW' for ctrl+backspace) with gaps in ms. */
function type(text: string, keys: string[], gaps: number | number[] = 100, form: FormSnapshot | null = null, limit: number | null = null): TestState {
  let s = newTest(text.split(' '), limit);
  let t = 1000;
  keys.forEach((k, i) => {
    if (i > 0) t += Array.isArray(gaps) ? gaps[i - 1] : gaps;
    s = applyKey(s, k === 'BS' ? 'Backspace' : k === 'DW' ? 'DeleteWord' : k, t, form);
  });
  return s;
}
const chars = (str: string) => [...str];

const zeros = (): Vec3[] => Array.from({ length: 21 }, () => [0, 0, 0] as Vec3);

describe('metrics', () => {
  it('wrist angle widens when the hand is foreshortened', () => {
    const p = zeros();
    p[5] = [30, -100, 0];
    p[17] = [-30, -100, 0];
    const neutral = wristAngle(p);
    p[5] = [30, -50, 0];
    p[17] = [-30, -50, 0];
    expect(wristAngle(p)).toBeGreaterThan(neutral + 10);
  });

  it('finger lift is signed and survives mirroring', () => {
    const w = zeros();
    w[5] = [0.03, -0.08, 0];
    w[17] = [-0.03, -0.07, 0];
    for (const i of [4, 8, 12, 16, 20]) w[i] = [0, -0.15, -0.02];
    expect(fingerLiftMm(w)).toBeCloseTo(20);
    expect(fingerLiftMm(w.map(([x, y, z]) => [-x, y, z] as Vec3))).toBeCloseTo(20);
  });

  it('tracker calibrates then flags a bent wrist', () => {
    const tr = new FormTracker({ calibrationFrames: 3, smoothing: 1 });
    const img = zeros();
    img[5] = [30, -100, 0];
    img[17] = [-30, -100, 0];
    for (let i = 0; i < 3; i++) expect(tr.update('Left', img, zeros()).calibrating).toBe(true);
    expect(tr.update('Left', img, zeros()).wristBent).toBe(false);
    const bent = zeros();
    bent[5] = [30, -50, 0];
    bent[17] = [-30, -50, 0];
    expect(tr.update('Left', bent, zeros()).wristBent).toBe(true);
  });

  it('labels hands by on-screen position', () => {
    expect(assignSides([0.8, 0.2], true, false)).toEqual(['Left', 'Right']);
    expect(assignSides([0.8, 0.2], false, false)).toEqual(['Right', 'Left']);
    expect(assignSides([0.8, 0.2], true, true)).toEqual(['Right', 'Left']);
    expect(assignSides([0.3], false, false)).toEqual(['Left']);
  });
});

describe('word-based typing', () => {
  it('finishes when the last word is typed correctly', () => {
    const s = type('hi you', chars('hi you'));
    expect(s.input).toEqual(['hi', 'you']);
    expect(s.finishedAt).not.toBeNull();
  });

  it('space skips the rest of a word; skipped letters are missed', () => {
    const s = type('hello world', [...chars('hel'), ' ', ...chars('world')]);
    expect(s.input).toEqual(['hel', 'world']);
    expect(s.keystrokes[3]).toMatchObject({ kind: 'space', correct: false, pos: 3 });
    expect(charCounts(s)).toMatchObject({ correct: 8, missed: 2, incorrect: 0 });
  });

  it('ignores space at the start of a word', () => {
    const s = type('a b', ['a', ' ', ' ', 'b']);
    expect(s.input).toEqual(['a', 'b']);
    expect(s.keystrokes.filter((k) => k.kind === 'space')).toHaveLength(1);
  });

  it('extra letters stay in the word and are capped', () => {
    const s = type('ab cd', [...chars('abxyz')]);
    expect(s.input).toEqual(['abxyz']);
    expect(s.keystrokes[2]).toMatchObject({ expected: '', correct: false });
    expect(charCounts(s).extra).toBe(3);
    const capped = type('ab cd', Array(40).fill('z'));
    expect(capped.input[0].length).toBe(2 + 12);
  });

  it('backspace returns to the previous word only if it has a mistake', () => {
    const ok = type('ab cd', [...chars('ab '), 'BS']);
    expect(ok.input).toEqual(['ab', '']); // correct word is locked
    const bad = type('ab cd', [...chars('ax '), 'BS', 'BS', 'b']);
    expect(bad.input).toEqual(['ab']);
  });

  it('ctrl+backspace clears the current word', () => {
    expect(type('hello there', [...chars('hel'), 'DW']).input).toEqual(['']);
  });

  it('finishes on the last position of the last word, right or wrong', () => {
    const wrong = type('ab cd', chars('ab cx'));
    expect(wrong.finishedAt).not.toBeNull();
    expect(wrong.input).toEqual(['ab', 'cx']);
    expect(type('ab cd', chars('ab c')).finishedAt).toBeNull(); // not at the last position yet
    expect(type('ab cd', [...chars('ab c'), ' ']).finishedAt).not.toBeNull(); // space on the last word also ends it
  });

  it('timed tests stop accepting keys after the limit', () => {
    const s = type('aa bb cc dd', [...chars('aa bb')], 400, null, 1);
    expect(s.finishedAt).toBe(2000);
    expect(finishTimed(newTest(['x'], 30))).toMatchObject({ finishedAt: null }); // not started
  });
});

describe('text generation', () => {
  it('generates plain, punctuated and numbered text', () => {
    expect(generateWords(10)).toHaveLength(10);
    let n = 0;
    const rng = () => ((n = (n * 9301 + 49297) % 233280) / 233280);
    const words = decorate(generateWords(200, undefined, rng), { punctuation: true, numbers: true }, rng);
    const text = words.join(' ');
    expect(text[0]).toMatch(/[A-Z0-9"(]/);
    expect(text.endsWith('.')).toBe(true);
    expect(text).toMatch(/[,.?!;:]/);
    expect(text).toMatch(/\d/);
  });

  it('drills use words containing the weak keys', () => {
    expect(generateDrill(['z', 'q'], 20).every((w) => /[zq]/.test(w))).toBe(true);
  });

  it('builds tests from config', () => {
    expect(buildTest({ ...DEFAULT_CONFIG, mode: 'words', words: 10 }, null).words).toHaveLength(10);
    expect(buildTest({ ...DEFAULT_CONFIG, mode: 'time', time: 15 }, null).timeLimitS).toBe(15);
    expect(buildTest({ ...DEFAULT_CONFIG, mode: 'custom', customText: ' one  two\nthree ' }, null).words).toEqual(['one', 'two', 'three']);
    expect(parseCustom('')).toEqual([]);
    expect(describeConfig({ ...DEFAULT_CONFIG, mode: 'time', time: 60, punctuation: true }, null)).toBe('time 60s · punctuation');
  });
});

describe('analyze', () => {
  it('finds the slow letter inside a word ("good" -> d)', () => {
    const gaps = [100, 100, 400, 100, 100, 100, 100, 400];
    const a = analyze(type('good good', chars('good good'), gaps));
    expect(a.slowestKeys[0]).toMatchObject({ key: 'd', medianMs: 400 });
    expect(a.slowestWords[0].word).toBe('good');
    expect(a.slowestWords[0].letters[a.slowestWords[0].slowestIndex].char).toBe('d');
    expect(a.slowestBigrams[0]).toMatchObject({ from: 'o', to: 'd', medianMs: 400, count: 2 });
    expect(a.accuracy).toBe(100);
    expect(a.durationS).toBeCloseTo(1.4);
    expect(a.wpm).toBeCloseTo(9 / 5 / (1.4 / 60));
    expect(a.chars).toMatchObject({ correct: 8, incorrect: 0, extra: 0, missed: 0 });
  });

  it('attributes typos, extras and early spaces to the right key', () => {
    // "the end": types r for e (typo), then an extra x on "the", then space; "end" skipped after "en".
    const s = type('the end ok', [...chars('thr'), 'x', ' ', ...chars('en'), ' ', ...chars('ok')]);
    const a = analyze(s);
    expect(a.keys.e.confusions).toEqual({ r: 1 });
    expect(a.keys[' '].confusions).toEqual({ x: 1 }); // typed x where space was expected
    expect(a.keys.d.confusions).toEqual({ ' ': 1 }); // pressed space where d was expected
    expect(a.chars).toMatchObject({ incorrect: 1, extra: 1, missed: 1 });
    expect(weakKeys(a)).toEqual(expect.arrayContaining(['e', 'd']));
    expect(weakKeys(a)).not.toContain(' ');
  });

  it('excludes corrections and pauses from key timing', () => {
    const s = type('the end', ['t', 'h', 'r', 'BS', 'e', ' ', 'e', 'n', 'd'], [100, 100, 100, 100, 5000, 100, 100, 100]);
    const a = analyze(s);
    expect(a.keys.e.latencies).toEqual([100]); // e after backspace excluded; e in "end" counts
    expect(a.keys[' '].latencies).toEqual([]); // space came after a 5s pause
  });

  it('builds a per-second timeline with errors', () => {
    const keys = chars('aa bb cc dd');
    keys[4] = 'x';
    const a = analyze(type('aa bb cc dd', keys, 250));
    expect(a.timeline.map((p) => p.s)).toEqual([1, 2, 2.5]);
    expect(a.timeline.reduce((n, p) => n + p.errors, 0)).toBe(1);
    expect(a.timeline[0].raw).toBeCloseTo(5 / 5 / (1 / 60)); // 5 strokes in the first second
    expect(a.consistency).toBeGreaterThan(0);
    expect(a.consistency).toBeLessThanOrEqual(100);
  });

  it('splits miss rate by wrist posture', () => {
    const bent = { Left: { bent: true, highLift: false } };
    const ok = { Left: { bent: false, highLift: false } };
    let s = newTest(['aaaaaaaaaaaa']);
    let t = 0;
    const plan: [string, FormSnapshot][] = [
      ...Array.from({ length: 6 }, () => ['a', ok] as [string, FormSnapshot]),
      ['b', bent], ['Backspace', bent], ['a', bent], ['a', bent], ['a', bent], ['a', bent], ['a', bent], ['a', bent],
    ];
    for (const [k, f] of plan) s = applyKey(s, k, (t += 100), f);
    const a = analyze(s);
    expect(a.form!.neutral).toMatchObject({ strokes: 6, errorRate: 0 });
    expect(a.form!.bent.strokes).toBe(7);
    expect(a.form!.bent.errorRate).toBeCloseTo(1 / 7);
  });

  it('handles an empty test', () => {
    const a = analyze(newTest(['hi']));
    expect(a.wpm).toBe(0);
    expect(a.timeline).toEqual([]);
    expect(a.form).toBeNull();
  });
});
