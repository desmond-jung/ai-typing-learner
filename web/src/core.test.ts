import { describe, expect, it } from 'vitest';
import { analyze, weakKeys } from './analysis/analyze';
import { applyKey, newTest, type TestState } from './typing/test';
import { generateDrill, generateWords } from './typing/words';
import { FormTracker } from './vision/formTracker';
import { fingerLiftMm, wristAngle, type Vec3 } from './vision/metrics';
import { assignSides } from './vision/sides';
import type { FormSnapshot } from './vision/formTracker';

/** Type `keys` with the given gaps (ms) between strokes. */
function type(target: string, keys: string[], gaps: number[], form: FormSnapshot | null = null): TestState {
  let s = newTest(target);
  let t = 1000;
  keys.forEach((k, i) => {
    t += i === 0 ? 0 : gaps[i - 1];
    s = applyKey(s, k, t, form);
  });
  return s;
}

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
    const mirrored = w.map(([x, y, z]) => [-x, y, z] as Vec3);
    expect(fingerLiftMm(mirrored)).toBeCloseTo(20);
  });

  it('tracker calibrates then flags a bent wrist', () => {
    const tr = new FormTracker({ calibrationFrames: 3, smoothing: 1 });
    const img = zeros();
    img[5] = [30, -100, 0];
    img[17] = [-30, -100, 0];
    const world = zeros();
    for (let i = 0; i < 3; i++) expect(tr.update('Left', img, world).calibrating).toBe(true);
    expect(tr.update('Left', img, world).wristBent).toBe(false);
    const bent = zeros();
    bent[5] = [30, -50, 0];
    bent[17] = [-30, -50, 0];
    expect(tr.update('Left', bent, world).wristBent).toBe(true);
  });
});

describe('assignSides', () => {
  it('labels by on-screen position', () => {
    // Un-mirrored x: 0.8 appears on the left once mirrored.
    expect(assignSides([0.8, 0.2], true, false)).toEqual(['Left', 'Right']);
    expect(assignSides([0.8, 0.2], false, false)).toEqual(['Right', 'Left']);
    expect(assignSides([0.8, 0.2], true, true)).toEqual(['Right', 'Left']);
    expect(assignSides([0.3], false, false)).toEqual(['Left']);
  });
});

describe('typing test', () => {
  it('tracks typed text, errors, backspace and completion', () => {
    const wrongEnd = type('ab', ['a', 'x', 'y'], [100, 100]);
    expect(wrongEnd.finishedAt).toBeNull(); // wrong last char keeps the test open
    expect(wrongEnd.typed).toBe('ax'); // can't type past the end
    const s = type('ab', ['a', 'x', 'Backspace', 'b'], [100, 100, 100]);
    expect(s.typed).toBe('ab');
    expect(s.finishedAt).not.toBeNull();
    expect(s.keystrokes.map((k) => k.kind)).toEqual(['char', 'char', 'backspace', 'char']);
    expect(s.keystrokes[1]).toMatchObject({ expected: 'b', typed: 'x', correct: false });
    expect(applyKey(s, 'z', 9999, null)).toBe(s); // ignored after finishing
  });

  it('generates word and drill text', () => {
    expect(generateWords(10).split(' ')).toHaveLength(10);
    const drill = generateDrill(['z', 'q'], 20);
    const hits = drill.split(' ').filter((w) => /[zq]/.test(w)).length;
    expect(hits).toBe(20);
  });
});

describe('analyze', () => {
  it('finds the slow letter inside a word ("good" -> d)', () => {
    // g o o d _ g o o d : the d's come 400ms after the o's, everything else 100ms.
    const target = 'good good';
    const keys = [...target];
    const gaps = [100, 100, 400, 100, 100, 100, 100, 400];
    const a = analyze(type(target, keys, gaps));
    expect(a.slowestKeys[0].key).toBe('d');
    expect(a.slowestKeys[0].medianMs).toBe(400);
    expect(a.slowestWords[0].word).toBe('good');
    expect(a.slowestWords[0].letters[a.slowestWords[0].slowestIndex].char).toBe('d');
    expect(a.slowestBigrams[0]).toMatchObject({ from: 'o', to: 'd', medianMs: 400, count: 2 });
    expect(a.accuracy).toBe(100);
    expect(a.durationS).toBeCloseTo(1.4);
    expect(a.wpm).toBeCloseTo(9 / 5 / (1.4 / 60));
  });

  it('counts misses with confusions and excludes corrections and pauses from timing', () => {
    // "the": types r instead of e, backspaces, then e. Then a 5s pause before the space.
    const s = type('the end', ['t', 'h', 'r', 'Backspace', 'e', ' ', 'e', 'n', 'd'], [100, 100, 100, 100, 5000, 100, 100, 100]);
    const a = analyze(s);
    expect(a.keys.e.errors).toBe(1);
    expect(a.keys.e.confusions).toEqual({ r: 1 });
    expect(a.keys.e.latencies).toEqual([100]); // e after backspace excluded; e in 'end' (after space) counts
    expect(a.keys[' '].latencies).toEqual([]); // space came after a 5s pause
    expect(a.mostMissed[0].key).toBe('e');
    expect(a.accuracy).toBeCloseTo((100 * 7) / 8);
    expect(weakKeys(a)[0]).toBe('e');
  });

  it('splits miss rate by wrist posture', () => {
    const bent = { Left: { bent: true, highLift: false } };
    const ok = { Left: { bent: false, highLift: false } };
    let s = newTest('aaaaaaaaaaaa');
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
    expect(a.form!.pctBent.Left).toBeCloseTo((100 * 7) / 13);
  });

  it('handles an empty test', () => {
    const a = analyze(newTest('hi'));
    expect(a.wpm).toBe(0);
    expect(a.form).toBeNull();
  });
});
