import { describe, expect, it } from 'vitest';
import { analyze } from './analysis/analyze';
import { findHabits } from './analysis/habits';
import { compareWithGoals } from './profile/goalTips';
import { accountFromToken } from './profile/google';
import { change, current, daysToGoal, sampleTests, streak, testsToday, weakKeys } from './profile/stats';
import { toRecord, type Goals, type TestRecord } from './profile/store';
import { applyKey, newTest } from './typing/test';

const DAY = 86_400_000;
const NOW = new Date(2026, 5, 15, 12).getTime();
const rec = (daysAgo: number, wpm: number, keys: TestRecord['keys'] = {}): TestRecord => ({ t: NOW - daysAgo * DAY, label: 'words 25', wpm, accuracy: 95, fingers: null, durationS: 30, keys });

/** Types `keys` (< = backspace) towards `text`; each key takes `gap` ms. */
function run(text: string, keys: string, gap: (c: string, p: string) => number = () => 100) {
  let s = newTest(text.split(' '));
  let t = 1000;
  [...keys].forEach((k, i) => {
    if (i) t += gap(k, keys[i - 1]);
    s = applyKey(s, k === '<' ? 'Backspace' : k, t);
  });
  return s;
}
const goals = (g: Partial<Goals>): Goals => ({ wpm: null, accuracy: null, fingers: null, testsPerDay: null, ...g });

describe('past tests', () => {
  it('averages the last 10 and compares with the 10 before', () => {
    const tests = Array.from({ length: 20 }, (_, i) => rec(20 - i, i < 10 ? 40 : 50));
    expect(current(tests, 'wpm')).toBe(50);
    expect(change(tests, 'wpm')).toBe(10);
    expect(change(tests.slice(1), 'wpm')).toBeNull();
    expect(current(tests, 'fingers')).toBeNull();
  });
  it('counts days in a row, and today can still be to come', () => {
    expect(streak([rec(2, 50), rec(1, 50), rec(0, 50)], NOW)).toBe(3);
    expect(streak([rec(2, 50), rec(1, 50)], NOW)).toBe(2);
    expect(streak([rec(3, 50), rec(2, 50)], NOW)).toBe(0);
    expect(testsToday([rec(1, 50), rec(0, 50), rec(0.1, 50)], NOW)).toBe(2);
  });
  it('only predicts a goal when there is steady progress', () => {
    const rising = Array.from({ length: 20 }, (_, i) => rec(19 - i, 40 + i)); // a word a minute more each day
    expect(daysToGoal(rising, 'wpm', 64.5, NOW)).toBe(10); // the last 10 average 54.5
    expect(daysToGoal([...rising].map((r) => ({ ...r, wpm: 50 })), 'wpm', 60, NOW)).toBeNull();
    expect(daysToGoal(rising.slice(-5), 'wpm', 70, NOW)).toBeNull();
  });
  it('finds letters that are missed or slow', () => {
    const keys: TestRecord['keys'] = { a: [10, 0, 100], b: [10, 2, 100], c: [10, 0, 150], d: [10, 0, 100], e: [10, 0, 100] };
    expect(weakKeys([rec(0, 50, keys), rec(0, 50, keys)]).map((k) => k.key)).toEqual(['b', 'c']);
  });
  it('makes believable sample results, the same every time', () => {
    const s = sampleTests(NOW);
    expect(s.length).toBeGreaterThan(30);
    expect(s).toEqual(sampleTests(NOW));
    expect(s.every((r, i) => r.t <= NOW && r.accuracy <= 100 && (!i || r.t > s[i - 1].t))).toBe(true);
    expect(weakKeys(s).length).toBeGreaterThan(2);
    const { habits, fixed } = findHabits(s);
    expect(habits.map((h) => h.id)).toEqual(expect.arrayContaining(['to:p', 'jump:Left', 'words']));
    expect(fixed.length).toBe(1);
  });
});

describe('goal tips', () => {
  it('says how many mistakes the accuracy goal allows, and where they were', () => {
    const s = run('abcde abcde abcde abcde', 'xbcde xbcde abcde abcde');
    const { rows, tips } = compareWithGoals(analyze(s), s, goals({ accuracy: 95 }), false);
    expect(rows[0]).toMatchObject({ id: 'accuracy', met: false });
    expect(tips[0].title).toBe('Take care with A');
    expect(tips[0].text).toContain('You made 2 mistakes; 95% allows 1 in');
  });
  it('works out what slow double letters cost', () => {
    const text = 'book look good need feel soon';
    const s = run(text, text, (c, p) => (c === p ? 400 : 100));
    const a = analyze(s);
    const [tip] = compareWithGoals(a, s, goals({ wpm: 200 }), false).tips;
    expect(tip.title).toBe('Speed up double letters');
    expect(tip.text).toContain('1.5 s'); // six doubles, each 400 ms instead of the 143 that's normal at this speed
    const faster = run(text, text, (c, p) => (c === p ? 143 : 100));
    expect(tip.text).toContain(`about ${Math.round(analyze(faster).wpm)} wpm`);
  });
  it('gives no tips for goals that are met or switched off, and waits for the camera', () => {
    const s = run('some easy words', 'some easy words');
    const a = analyze(s);
    expect(compareWithGoals(a, s, goals({ wpm: 20, accuracy: 90 }), false).tips).toEqual([]);
    expect(compareWithGoals(a, s, goals({ fingers: 90 }), false)).toEqual({ rows: [{ id: 'fingers', now: null, goal: 90, met: false }], tips: [] });
    expect(toRecord(a, 'x', true).keys.s).toEqual([3, 0, 100]);
  });
});

describe('Google sign-in token', () => {
  const token = (p: object) => `h.${btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(p))))}.s`;
  const good = { aud: 'me', exp: NOW / 1000 + 60, sub: '7', name: 'Zoë Ünal', email: 'z@example.com' };
  it('reads the account, and refuses other apps, old tokens and junk', () => {
    expect(accountFromToken(token(good), 'me', NOW)).toMatchObject({ id: 'google-7', kind: 'google', name: 'Zoë Ünal' });
    expect(accountFromToken(token({ ...good, aud: 'other' }), 'me', NOW)).toBeNull();
    expect(accountFromToken(token({ ...good, exp: NOW / 1000 - 1 }), 'me', NOW)).toBeNull();
    expect(accountFromToken('nonsense', 'me', NOW)).toBeNull();
  });
});
