import { describe, expect, it } from 'vitest';
import { analyze } from './analysis/analyze';
import { buildPlan, drillText, evaluateDrill, measureDrill, recordAttempt, type Drill } from './analysis/practice';
import { applyKey, newTest, type TestState } from './typing/test';

/** Types `keys` into a test of `text`, with a per-key gap chosen by `gapFor(prevChar, char)`. */
function typeWith(text: string, gapFor: (prev: string, cur: string) => number, keys = [...text]): TestState {
  let s = newTest(text.split(' '));
  let t = 1000;
  keys.forEach((k, i) => {
    if (i > 0) t += gapFor(keys[i - 1], k);
    s = applyKey(s, k, t, null);
  });
  return s;
}

// a seeded rng so drill text is reproducible
const rng = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

describe('buildPlan', () => {
  it('turns slow same-finger pairs into a same-finger drill', () => {
    // e→d / d→e (left middle) are slow; everything else is quick.
    const text = 'need seed deed red bed fed the and red need';
    const slow = (p: string, c: string) => (['ed', 'de'].includes(p + c) ? 420 : 110);
    const a = analyze(typeWith(text, slow));
    const plan = buildPlan(a);
    const d = plan.find((x) => x.kind === 'same-finger');
    expect(d).toBeTruthy();
    expect(d!.finger).toBe('Left:middle');
    expect(d!.pairs).toContain('ed');
    expect(d!.goal.maxRatio).toBeDefined();
  });

  it('turns a repeatedly missed key into a confusion drill against what was typed instead', () => {
    // Every "k" in the target is typed as "j".
    const text = 'kite keep kind make like';
    const keys = [...text].map((c) => (c === 'k' ? 'j' : c));
    const a = analyze(typeWith(text, () => 120, keys));
    const d = buildPlan(a).find((x) => x.kind === 'confusion');
    expect(d).toBeTruthy();
    expect(d!.keys).toEqual(['k']);
    expect(d!.pairs).toEqual(['kj', 'jk']);
  });

  it('falls back to weak keys when nothing specific stands out', () => {
    const a = analyze(typeWith('the cat sat on the mat and then it ran', (_p, c) => (c === 'm' ? 300 : 110)));
    const plan = buildPlan(a);
    expect(plan.length).toBeGreaterThan(0);
  });
});

describe('drillText', () => {
  const pairDrill: Drill = {
    id: 'same-finger:Left:middle:ed', kind: 'same-finger', title: '', why: '', how: '',
    keys: [], pairs: ['ed'], finger: 'Left:middle', goal: { accuracy: 0.95, maxRatio: 1.25, improve: 0.15 }, weight: 1,
  };

  it('starts with isolation reps, then words, and every word has the target', () => {
    const words = drillText(pairDrill, rng(7));
    expect(words.length).toBeGreaterThanOrEqual(20);
    for (const w of words) expect(w.includes('ed') || w.includes('de') || w === 'd' + 'ed').toBe(true);
    expect(words.slice(0, 6).every((w) => /^[ed]+$/.test(w))).toBe(true);
  });

  it('builds finger drills around the finger\'s home key', () => {
    const d: Drill = { ...pairDrill, id: 'finger:e:Left:middle', kind: 'finger', keys: ['e'], pairs: [] };
    const words = drillText(d, rng(3));
    expect(words.slice(0, 6).every((w) => /^[de]+$/.test(w))).toBe(true); // d is the left middle's home key
    expect(words.every((w) => w.includes('e'))).toBe(true);
  });
});

describe('measuring and judging a drill', () => {
  const d: Drill = {
    id: 'bigram:th', kind: 'bigram', title: '', why: '', how: '',
    keys: [], pairs: ['th'], goal: { accuracy: 0.9, maxRatio: 1.3, improve: 0.15 }, weight: 1,
  };

  it('measures only the target pair, and passes when it gets fast enough', () => {
    const text = 'the that this then them with both path math other';
    const before = typeWith(text, (p, c) => (p + c === 'th' ? 400 : 120));
    const after = typeWith(text, (p, c) => (p + c === 'th' ? 150 : 120));
    const mb = measureDrill(d, before, analyze(before));
    const ma = measureDrill(d, after, analyze(after));
    expect(mb.strokes).toBe(10);
    expect(mb.medianMs).toBe(400);
    expect(ma.medianMs).toBe(150);
    expect(ma.accuracy).toBe(1);
    const v = evaluateDrill(d, ma, mb);
    expect(v.passed).toBe(true);
    expect(evaluateDrill(d, mb, mb).passed).toBe(false);
  });

  it("doesn't judge on too little data", () => {
    const s = typeWith('the cat', () => 120);
    const v = evaluateDrill(d, measureDrill(d, s, analyze(s)), null);
    expect(v.checks[0].ok).toBeNull();
    expect(v.passed).toBe(false);
  });
});

describe('progress', () => {
  it('tracks attempts, passes and the streak', () => {
    let p = recordAttempt({}, 'x', true, 1);
    p = recordAttempt(p, 'x', true, 2);
    expect(p.x).toMatchObject({ attempts: 2, passes: 2, streak: 2 });
    p = recordAttempt(p, 'x', false, 3);
    expect(p.x).toMatchObject({ attempts: 3, passes: 2, streak: 0 });
  });
});
