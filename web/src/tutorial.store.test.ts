import { describe, expect, it } from 'vitest';
import type { PressEvent } from './tutorial/contracts';
import { lessonById, MAIN_LESSONS } from './tutorial/content/lessons';
import { EMPTY, foldDaily, introducedKeys, isPassed, lessonStatus, nextLesson, parseState, recordLesson, repairedAt, statesOf, summarise, warmupKeys, type State, type StoredPress } from './tutorial/store/progress';

const at = Date.parse('2026-12-01T10:00:00Z');
const inSession = (s: State, id: string): State => ({ ...s, current: { id, startedAt: at, lastAt: at, warmedUp: false, before: {}, posture: [], lessons: [] } });
const press = (key: string, more: Partial<PressEvent> = {}): PressEvent => ({
  tMs: 0, targetKey: key, actualKey: key, expectedFinger: 'L-index', actualFinger: 'L-index', keyCorrect: true, fingerCorrect: true, confidence: 0.95, phase: 'lock', ...more,
});
const pass = (s: State, id: string, session: string, mode: 'camera' | 'keys' = 'camera', t = at) =>
  recordLesson(inSession(s, session), lessonById(id)!, { at: t, mode, accuracy: 0.95, passed: true }, []);

describe('progress', () => {
  it('starts at 0.1 and opens one lesson at a time', () => {
    expect(nextLesson(EMPTY)!.id).toBe('0.1');
    expect(lessonStatus(EMPTY, '0.2')).toBe('locked');
    const s = pass(EMPTY, '0.1', 'a');
    expect(nextLesson(s)!.id).toBe('0.2');
    expect(lessonStatus(s, '0.1')).toBe('passed');
    expect(lessonStatus(pass(s, '0.1', 'b'), '0.1')).toBe('mastered');
  });
  it('every main lesson can be reached', () => {
    let s = EMPTY;
    for (const _ of MAIN_LESSONS) s = pass(s, nextLesson(s)!.id, 'a');
    expect(nextLesson(s)).toBeNull();
  });
  it('a placement opens everything before it, and nothing after', () => {
    const s: State = { ...EMPTY, placement: { lesson: '2.1', why: '', rebuild: false } };
    expect(nextLesson(s)!.id).toBe('2.1');
    expect(lessonStatus(s, '1.3')).toBe('available');
    expect(lessonStatus(s, '2.2')).toBe('locked');
    expect(introducedKeys(s).has('KeyF')).toBe(true);
    expect(nextLesson(pass(s, '2.1', 'a'))!.id).toBe('2.2');
  });
  it('a failed try opens nothing but is remembered', () => {
    const s = recordLesson(inSession(EMPTY, 'a'), lessonById('0.1')!, { at, mode: 'camera', accuracy: 0.6, passed: false }, []);
    expect(isPassed(s, '0.1')).toBe(false);
    expect(s.lessons['0.1'].attempts).toHaveLength(1);
  });
  it('keys turn green after two sessions with fingers, never without the camera', () => {
    const once = pass(EMPTY, '1.1', 'a');
    expect(statesOf(once, at).KeyF).toBe('yellow');
    expect(statesOf(pass(once, '1.1', 'b'), at).KeyF).toBe('green');
    const keysOnly = pass(pass(EMPTY, '1.1', 'a', 'keys'), '1.1', 'b', 'keys');
    expect(statesOf(keysOnly, at).KeyF).toBe('yellow');
    expect(isPassed(keysOnly, '1.1')).toBe(true);
    expect(warmupKeys(keysOnly, at)).toEqual(expect.arrayContaining(['KeyF', 'KeyJ']));
  });
  it('a repair lesson takes three separate sessions, and can be needed again', () => {
    let s = pass(pass(pass(EMPTY, 'R3', 'a'), 'R3', 'a'), 'R3', 'b');
    expect(isPassed(s, 'R3')).toBe(false);
    s = pass(s, 'R3', 'c', 'camera', at + 5);
    expect(isPassed(s, 'R3')).toBe(true);
    expect(repairedAt(s).R3).toBe(at + 5);
  });
  it('sums up a session', () => {
    const ps: StoredPress[] = [press('KeyF'), press('KeyF', { fingerCorrect: false }), press('KeyJ', { fingerCorrect: null }), press('KeyJ', { keyCorrect: false, fingerCorrect: null })].map((p) => ({ ...p, at, lessonId: '1.1', sessionId: 'a' }));
    const sum = summarise({ ...inSession(EMPTY, 'a') }, [...ps, { ...ps[0], sessionId: 'other' }], at + 120_000)!;
    expect(sum).toMatchObject({ presses: 4, minutes: 2, accuracy: 0.75, fingers: 0.5, readable: 0.5, posture: null });
  });
  it('folds old presses into daily totals', () => {
    const p = { ...press('KeyF'), at, lessonId: '1.1', sessionId: 'a' };
    const d = foldDaily({}, [p, { ...p, fingerCorrect: null }, { ...p, keyCorrect: false }]);
    expect(d['2026-12-01|KeyF']).toEqual({ n: 3, keyOk: 2, judged: 2, fingerOk: 2 });
  });
  it('an export comes back the same; rubbish is refused', () => {
    const s = pass({ ...EMPTY, placement: { lesson: '1.1', why: 'x', rebuild: true } }, '1.1', 'a');
    expect(parseState(JSON.parse(JSON.stringify(s)))).toEqual(s);
    for (const bad of [null, 3, [], {}, { version: 2 }, { version: 1, lessons: [], passes: [], sessions: [] }]) expect(parseState(bad)).toBeNull();
    expect(parseState({ ...s, settings: null, grid: 'x', profile: 5 })).toMatchObject({ grid: {}, profile: null });
  });
});
