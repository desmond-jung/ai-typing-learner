import { describe, expect, it } from 'vitest';
import type { HandFrame } from './vision/fingerAttribution';
import { averageConfidence, classifyLighting, confidenceLevel, detectEnvironment, frameConfidence, handCoverage, rollingConfidence, selectLargestHands } from './vision/quality';

const lm = () => Array.from({ length: 21 }, () => [0, 0, 0] as [number, number, number]);
const f = (t: number, sides: ('Left' | 'Right')[], score = 1): HandFrame => ({ t, hands: sides.map((side) => ({ side, lm: lm(), score })) });

describe('vision confidence', () => {
  it('scores both hands fully, one hand at half, none at zero', () => {
    expect(frameConfidence(f(0, ['Left', 'Right']))).toBe(1);
    expect(frameConfidence(f(0, ['Left']))).toBe(0.5);
    expect(frameConfidence(f(0, []))).toBe(0);
    expect(frameConfidence(f(0, ['Left', 'Right'], 0.8))).toBeCloseTo(0.8);
  });

  it('averages over a rolling window and over a test', () => {
    const frames = [f(0, []), f(1000, ['Left']), f(2500, ['Left', 'Right']), f(3000, ['Left', 'Right'])];
    expect(rollingConfidence(frames, 3000)).toBeCloseTo((0.5 + 1 + 1) / 3);
    expect(rollingConfidence([], 3000)).toBeNull();
    expect(averageConfidence(frames)).toBeCloseTo(2.5 / 4);
    expect(confidenceLevel(0.8)).toBe('good');
    expect(confidenceLevel(0.6)).toBe('fair');
    expect(confidenceLevel(0.3)).toBe('low');
  });

  it('measures how often each hand was visible', () => {
    expect(handCoverage([f(0, ['Left', 'Right']), f(1, ['Right']), f(2, ['Right']), f(3, [])])).toEqual({ Left: 0.25, Right: 0.75 });
    expect(handCoverage([])).toEqual({ Left: 0, Right: 0 });
  });
});

describe('environment checks', () => {
  it('classifies lighting', () => {
    expect(classifyLighting(0.1)).toBe('dark');
    expect(classifyLighting(0.5)).toBe('ok');
    expect(classifyLighting(0.9)).toBe('backlit');
  });

  it('keeps the two largest hands when several people are in view', () => {
    const box = (s: number) => [{ x: 0, y: 0 }, { x: s, y: s }];
    expect(selectLargestHands([box(0.1), box(0.4), box(0.05), box(0.3)])).toEqual([1, 3]);
    expect(selectLargestHands([box(0.2)])).toEqual([0]);
  });

  it('detects unsupported browsers and mobile devices', () => {
    const md = { getUserMedia: () => {} };
    expect(detectEnvironment({ userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/140', mediaDevices: md }, false)).toBe('ok');
    expect(detectEnvironment({ userAgent: 'Mozilla/5.0 (Windows NT 10.0)', mediaDevices: undefined }, false)).toBe('unsupported');
    expect(detectEnvironment({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Mobile', mediaDevices: md }, true)).toBe('mobile');
    expect(detectEnvironment({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X)', maxTouchPoints: 5, mediaDevices: md }, false)).toBe('mobile');
  });
});
