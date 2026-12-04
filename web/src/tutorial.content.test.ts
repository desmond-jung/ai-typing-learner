import { describe, expect, it } from 'vitest';
import { FINGER_MAP, fingerOk, shiftFor } from './tutorial/content/finger-map';
import { charFor, KEY_POS, KEY_ROWS, strokeFor } from './tutorial/content/keys';
import { learnedKeysUpTo, lessonById, LESSONS, MAIN_LESSONS, validateLessons } from './tutorial/content/lessons';
import { LAYOUT } from './vision/keyboardMap';

describe('lesson content', () => {
  it('has 42 lessons and no problems', () => {
    expect(validateLessons()).toEqual([]);
    expect(LESSONS).toHaveLength(42);
    expect(MAIN_LESSONS).toHaveLength(38);
  });
  it('catches "glad" in lesson 1.5, before G is taught', () => {
    const broken = LESSONS.map((l) => (l.id === '1.5' ? { ...l, drills: [{ kind: 'word-ladder' as const, text: 'ask glad' }] } : l));
    expect(validateLessons(broken)).toEqual(['1.5: "ask glad" uses "g" before it is taught']);
  });
  it('catches a missing requirement and a changed gate', () => {
    const broken = LESSONS.map((l) => (l.id === '2.1' ? { ...l, requires: ['1.7', '9.9'], gate: { ...l.gate, threshold: 0.7 } } : l));
    expect(validateLessons(broken)).toHaveLength(2);
  });
  it('knows exactly the home row by 1.5', () => {
    expect([...learnedKeysUpTo('1.5')].sort()).toEqual(['KeyA', 'KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL', 'KeyS', 'Semicolon', 'Space']);
    expect(lessonById('1.1')!.drills[0].text).toBe('fff jjj fjf jfj');
  });
});

describe('finger map', () => {
  it('gives every key one finger, and 6 to the right index', () => {
    for (const k of KEY_ROWS.flat()) expect(FINGER_MAP[k], k).toBeTruthy();
    expect(FINGER_MAP.Digit6).toBe('R-index');
    expect(FINGER_MAP.KeyB).toBe('L-index');
  });
  it("accepts either thumb, and a learner's own fingering", () => {
    expect(fingerOk('Space', 'L-thumb')).toBe(true);
    expect(fingerOk('KeyQ', 'L-ring')).toBe(false);
    expect(fingerOk('KeyQ', 'L-ring', { KeyQ: 'L-ring' })).toBe(true);
    expect(fingerOk('KeyQ', 'L-pinky', { KeyQ: 'L-ring' })).toBe(false);
  });
  it('puts Shift on the opposite hand', () => {
    expect(strokeFor('A')).toEqual({ key: 'KeyA', shift: true });
    expect(shiftFor('KeyA')).toBe('ShiftRight');
    expect(shiftFor('KeyP')).toBe('ShiftLeft');
  });
  it('uses the same key grid as the camera calibration', () => {
    for (const [key, p] of Object.entries(KEY_POS)) {
      const c = charFor(key);
      if (c && c !== ' ' && LAYOUT[c]) expect(p, key).toEqual(LAYOUT[c]);
    }
  });
});
