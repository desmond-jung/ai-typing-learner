import { describe, expect, it } from 'vitest';
import { findHabits, groupsOf, summarise, type HabitTest } from './analysis/habits';
import { drillText, evaluateDrill, measureDrill } from './analysis/practice';
import { analyze } from './analysis/analyze';
import { moveOf, usualRatio } from './analysis/usual';
import { orderForGoals } from './profile/goalTips';
import { applyKey, newTest, type TestState } from './typing/test';
import { generateWords } from './typing/words';

const DAY = 86_400_000;
const NOW = new Date(2026, 5, 15, 12).getTime();

function random(seed: number) {
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return { rnd, normal: () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd()) };
}

interface Typist {
  base?: number;
  /** Extra slowness for a pair (a space first = word start), by test number. */
  slow?: (pair: string, test: number, word: string) => number;
  /** Chance of a wrong key for a pair. */
  miss?: (pair: string, test: number, word: string) => number;
}

/**
 * Someone typing like real people do: each kind of movement takes its usual time, every
 * pair has its own small quirk, and any single gap is off by about 40%.
 */
function typist({ base = 150, slow = () => 1, miss = () => 0.02 }: Typist, n: number, seed = 1, words = 40): (HabitTest & { state: TestState })[] {
  const { rnd, normal } = random(seed);
  const quirks = new Map<string, number>();
  const quirk = (p: string) => quirks.get(p) ?? (quirks.set(p, Math.exp(0.12 * normal())), quirks.get(p)!);
  return Array.from({ length: n }, (_, i) => {
    const pace = base * Math.exp(0.08 * normal()); // good and bad days
    let s = newTest(generateWords(words, undefined, rnd));
    let t = 1000;
    s.words.forEach((word, w) => {
      [...word].forEach((c, j) => {
        const pair = (j ? word[j - 1] : ' ') + c;
        t += pace * usualRatio(moveOf(pair), pace) * quirk(pair) * slow(pair, i, word) * Math.exp(0.36 * normal());
        if (rnd() < miss(pair, i, word)) {
          s = applyKey(s, c === 'x' ? 'c' : 'x', t);
          s = applyKey(s, 'Backspace', (t += pace * 2));
          t += pace * 1.5;
        }
        s = applyKey(s, c, t);
      });
      if (w < s.words.length - 1) s = applyKey(s, ' ', (t += pace * 0.95));
    });
    const a = analyze(s);
    return { t: NOW - (n - i) * DAY, wpm: a.wpm, durationS: a.durationS, detail: summarise(s), state: s };
  });
}
const ids = (tests: HabitTest[]) => findHabits(tests).habits.map((h) => h.id);

describe('summarise', () => {
  const type = (text: string, keys: string, gap = 100) => {
    let s = newTest(text.split(' '));
    [...keys].forEach((k, i) => (s = applyKey(s, k === '<' ? 'Backspace' : k, 1000 + i * gap)));
    return s;
  };
  it('counts pairs, word starts and whole words, and a retyped letter only once', () => {
    const d = summarise(type('the cat the dog the cow then them other', 'the cat the dxg<<og the cow then them other'))!;
    expect(d.base).toBe(100);
    expect(d.pairs.th.slice(0, 3)).toEqual([6, 0, 6]);
    expect(d.pairs[' t'].slice(0, 2)).toEqual([4, 0]); // the very first letter has nothing before it
    expect(d.pairs.do).toEqual([1, 1, 0, 0]);
    expect(d.words.dog.slice(0, 2)).toEqual([1, 1]);
    expect(d.words.the.slice(0, 2)).toEqual([3, 0]);
    expect(d.errors).toBe(1); // the x
    expect(d.errorMs).toBeGreaterThanOrEqual(300);
  });
  it('gives up on tests too short to say what is usual', () => {
    expect(summarise(type('the cat', 'the cat'))).toBeNull();
  });
  it('measures how often keys overlap', () => {
    const text = 'the quick brown fox jumps over the lazy dog';
    const s = type(text, text);
    const held = (ms: number) => new Map(s.keystrokes.map((k) => [k.t, k.t + ms]));
    expect(summarise(s, held(120))!.overlap).toBe(1);
    expect(summarise(s, held(60))!.overlap).toBe(0);
    expect(summarise(s)!.overlap).toBeNull();
  });
  it('stays small enough to keep with every test', () => {
    expect(JSON.stringify(typist({}, 1)[0].detail).length).toBeLessThan(6000);
  });
});

describe('groups by position', () => {
  it('puts pairs with others that move the same way', () => {
    expect(groupsOf('ee')).toEqual(['double']);
    expect(groupsOf('ed')).toEqual(['to:d', 'same:Left:middle']);
    expect(groupsOf('ct')).toContain('jump:Left');
    expect(groupsOf('ct')).toContain('reach:Left');
    expect(groupsOf('op')).toContain('outer:Right');
    expect(groupsOf('th')).toContain('switch:Right');
  });
});

describe('finding habits', () => {
  it('waits for three tests', () => {
    const tests = typist({ slow: (p) => (p[1] === 'n' ? 2 : 1) }, 2);
    expect(findHabits(tests)).toMatchObject({ needed: 1, habits: [] });
    expect(findHabits([])).toMatchObject({ needed: 3, habits: [] });
  });

  it('stays quiet about people with no weak spot, at any speed', () => {
    let total = 0;
    for (const base of [90, 120, 150, 200, 280]) for (let seed = 1; seed <= 12; seed++) total += ids(typist({ base }, 15, seed * 7 + base)).length;
    expect(total).toBeLessThanOrEqual(3); // of 60 people
  });

  it('names the shared position, not the separate pairs', () => {
    const cases: [string, (p: string) => boolean][] = [
      ['to:n', (p) => p[1] === 'n' && p[0] !== ' ' && p[0] !== 'n'],
      ['double', (p) => p[0] === p[1]],
      ['same:Left:middle', (p) => groupsOf(p).includes('same:Left:middle')],
      ['jump:Right', (p) => groupsOf(p).includes('jump:Right')],
      ['switch:Left', (p) => groupsOf(p).includes('switch:Left')],
    ];
    for (const [id, hit] of cases) {
      let right = 0;
      for (let seed = 1; seed <= 10; seed++) if (ids(typist({ slow: (p) => (hit(p) ? 1.6 : 1) }, 20, seed * 31))[0] === id) right++;
      expect(right, id).toBeGreaterThanOrEqual(8);
    }
  });

  it('finds one slow pair, slow word starts and one hard word', () => {
    expect(ids(typist({ slow: (p) => (p === 'th' ? 2.2 : 1) }, 15))).toContain('pair:th');
    expect(ids(typist({ slow: (p) => (p[0] === ' ' ? 1.6 : 1) }, 10))).toEqual(['start']);
    const r = findHabits(typist({ slow: (_p, _t, w) => (['because', 'through'].includes(w) ? 2 : 1) }, 40));
    expect(r.habits.find((h) => h.id === 'words')?.words.sort()).toEqual(['because', 'through']);
  });

  it('finds a letter that keeps going wrong, and not letters that are wrong as often as any', () => {
    const r = findHabits(typist({ miss: (p) => (p[1] === 'r' ? 0.2 : 0.02) }, 15));
    expect(r.habits.map((h) => h.id)).toEqual(['miss:r']);
    expect(r.habits[0].wpm).toBeGreaterThan(0.5);
    expect(ids(typist({ miss: () => 0.1 }, 15))).toEqual([]);
  });

  it('is not fooled by one terrible test', () => {
    expect(ids(typist({ slow: (p, i) => (i === 5 && p[1] === 'n' ? 4 : 1) }, 12))).toEqual([]);
  });

  it('estimates the size and what it costs about right', () => {
    const slow = (p: string) => (p[1] === 'n' && p[0] !== ' ' ? 1.7 : 1);
    const r = findHabits(typist({ slow }, 25));
    const without = findHabits(typist({}, 25));
    expect(r.habits[0].ratio).toBeGreaterThan(1.5);
    expect(r.habits[0].ratio).toBeLessThan(1.9);
    expect(Math.abs(r.wpmAfter - without.wpm)).toBeLessThan(2.5);
  });

  it('sees a habit improving, then fixed', () => {
    const r = findHabits(typist({ slow: (p, i) => (p[1] === 'n' && p[0] !== ' ' ? (i < 18 ? 2 : 1.35) : 1) }, 26));
    expect(r.habits.find((h) => h.id === 'to:n')?.trend).toBe('improving');
    const gone = findHabits(typist({ slow: (p, i) => (p[1] === 'n' && p[0] !== ' ' ? (i < 20 ? 1.8 : 1) : 1) }, 40));
    expect(gone.habits.map((h) => h.id)).not.toContain('to:n');
    expect(gone.fixed.map((f) => f.id)).toEqual(['to:n']);
  });

  it('skips older tests saved without detail', () => {
    const tests = typist({}, 4);
    expect(findHabits([...tests.slice(0, 2), { ...tests[2], detail: undefined }]).needed).toBe(1);
  });
});

describe('practice for a habit', () => {
  const round = (words: string[], gap: (p: string) => number) => {
    let s = newTest(words);
    let t = 1000;
    words.forEach((w, i) => {
      [...w].forEach((c, j) => (s = applyKey(s, c, (t += gap((j ? w[j - 1] : ' ') + c)))));
      if (i < words.length - 1) s = applyKey(s, ' ', (t += 140));
    });
    return s;
  };
  it('drills the movement in many words, and can be passed or failed', () => {
    const cases: Typist[] = [
      { slow: (p) => (p[1] === 'n' && p[0] !== ' ' ? 1.8 : 1) },
      { slow: (p) => (p[0] === ' ' ? 1.7 : 1) },
      { slow: (p) => (p === 'th' ? 2.2 : 1) },
      { slow: (p) => (groupsOf(p).includes('jump:Right') ? 1.8 : 1) },
    ];
    for (const c of cases) {
      const d = findHabits(typist(c, 20)).habits[0].drill;
      const words = drillText(d, random(3).rnd);
      const fast = round(words, (p) => 140 * Math.min(1.2, usualRatio(moveOf(p), 140)));
      const slow = round(words, (p) => 150 * usualRatio(moveOf(p), 150) * c.slow!(p, 0, ''));
      const good = measureDrill(d, fast, analyze(fast));
      expect(good.strokes, d.id).toBeGreaterThan(15);
      expect(evaluateDrill(d, good, d.before!).passed, d.id).toBe(true);
      expect(evaluateDrill(d, measureDrill(d, slow, analyze(slow)), d.before!).passed, d.id).toBe(false);
    }
  });
  it('repeats hard words between others like them', () => {
    const d = findHabits(typist({ slow: (_p, _t, w) => (['because', 'through'].includes(w) ? 2 : 1) }, 40)).habits.find((h) => h.id === 'words')!.drill;
    const words = drillText(d, random(3).rnd);
    expect(words.filter((w) => w === 'because').length).toBeGreaterThanOrEqual(5);
    expect(new Set(words).size).toBeGreaterThan(4);
  });
  it('puts mistakes first when accuracy is the goal still to reach', () => {
    const r = findHabits(typist({ slow: (p) => (p[1] === 'n' && p[0] !== ' ' ? 1.8 : 1), miss: (p) => (p[1] === 'r' ? 0.2 : 0.02) }, 20));
    const goals = { wpm: 40, accuracy: 97, fingers: null, testsPerDay: null };
    expect(r.habits.map((h) => h.id)).toContain('miss:r');
    expect(orderForGoals(r, goals, { wpm: 60, accuracy: 94 }).habits[0].id).toBe('miss:r');
    expect(orderForGoals(r, { ...goals, wpm: 90 }, { wpm: 60, accuracy: 94 })).toBe(r);
  });
});
