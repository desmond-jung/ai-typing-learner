import { describe, expect, it } from 'vitest';
import type { Calibration, CalibrationQuality } from './vision/calibration';
import { mapFromPicture, type Homography } from './vision/keyboardMap';
import { readiness, showsFingers, type DriftState } from './vision/readiness';

const W = 960;
const H = 540;
const board = (x: number, y: number, key = 44): Homography => [key, 2, x, 1, key * 0.98, y, 0, 0.002];
const cal = (quality: CalibrationQuality | undefined, h = board(150, 180), keys = 0): Calibration => {
  const map = mapFromPicture(h, {}, H, W / H);
  return { map: quality?.source === 'keys' ? { ...map, errorKeys: quality.errorKeys ?? 0 } : map, keys, createdAt: 1, quality };
};
const found = (confidence: number): CalibrationQuality => ({ source: 'detected', confidence, matched: 44, errorKeys: null });
const level = (c: Calibration | null, d: DriftState) => readiness(c, d).level;

describe('how far to trust finger results', () => {
  it('is ready with a confident map that still matches and fits the picture', () => {
    expect(level(cal(found(0.9)), 'ok')).toBe('ready');
    expect(level(cal({ source: 'manual', confidence: null, matched: null, errorKeys: null }), 'ok')).toBe('ready');
    expect(level(cal({ source: 'keys', confidence: null, matched: null, errorKeys: 0.2 }, undefined, 24), 'ok')).toBe('ready');
  });

  it('is unready without a map, or when it moved, went missing or was cut off', () => {
    expect(level(null, 'none')).toBe('unready');
    expect(level(cal(found(0.9)), 'moved')).toBe('unready');
    expect(level(cal(found(0.9)), 'lost')).toBe('unready');
    expect(level(cal(found(0.9), board(-60, 180)), 'ok')).toBe('unready');
  });

  it('is weak when something is uncertain', () => {
    expect(level(cal(found(0.9)), 'unclear')).toBe('weak');
    expect(level(cal(found(0.9)), 'unknown')).toBe('weak');
    expect(level(cal(found(0.5)), 'ok')).toBe('weak'); // an unsure find, accepted as it was
    expect(level(cal(found(0.9), board(40, 40, 14)), 'ok')).toBe('weak'); // tiny in the picture
    expect(level(cal({ source: 'keys', confidence: null, matched: null, errorKeys: 0.7 }, undefined, 24), 'ok')).toBe('weak'); // rough fit
  });

  it('explains itself in plain words, and only shows fingers when not unready', () => {
    const r = readiness(cal(found(0.9)), 'moved');
    expect(r.reasons.join(' ')).toMatch(/moved/);
    expect(showsFingers(r.level)).toBe(false);
    expect(showsFingers(readiness(cal(found(0.9)), 'unclear').level)).toBe(true);
    expect(readiness(cal(found(0.9)), 'ok').score).toBeGreaterThan(readiness(cal(found(0.9)), 'unclear').score);
  });

  it('treats calibrations saved before quality was recorded sensibly', () => {
    expect(level(cal(undefined), 'ok')).toBe('ready'); // from a picture
    expect(level({ ...cal(undefined), keys: 24 }, 'ok')).toBe('ready'); // from key presses, good fit
  });
});
