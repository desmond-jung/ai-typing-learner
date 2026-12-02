import { describe, expect, it } from 'vitest';
import { analyze } from './analysis/analyze';
import { expectedFingers, isCorrectFinger, type FingerId, type FingerName, type Hand } from './typing/fingerMap';
import { applyKey, newTest } from './typing/test';
import { attributeFinger, FrameRecorder, type HandFrame } from './vision/fingerAttribution';

const TIPS: Record<FingerName, number> = { thumb: 4, index: 8, middle: 12, ring: 16, pinky: 20 };

/** A resting hand (normalized coords) with optional dip of one fingertip. */
function hand(side: Hand, dip: { finger: FingerName; amount: number } | null, jitter = 0) {
  const ox = side === 'Left' ? 0.3 : 0.7;
  const lm: [number, number, number][] = Array.from({ length: 21 }, (_, i) => [ox + (i % 5) * 0.01, 0.6 - Math.floor(i / 4) * 0.02, 0]);
  lm[0] = [ox, 0.8, 0];
  lm[9] = [ox, 0.6, 0];
  for (const idx of Object.values(TIPS)) lm[idx] = [ox + (idx / 4 - 2.5) * 0.03, 0.45, jitter * Math.sin(idx)];
  if (dip) {
    const p = lm[TIPS[dip.finger]];
    lm[TIPS[dip.finger]] = [p[0], p[1] + dip.amount * 0.3, p[2] + dip.amount];
  }
  return { side, lm };
}

/** Frames every 33ms around key presses; each press dips `finger` near its time. */
function framesFor(presses: { t: number; finger: FingerId }[], from: number, to: number): HandFrame[] {
  const frames: HandFrame[] = [];
  for (let t = from; t <= to; t += 33) {
    const active = presses.find((p) => t >= p.t - 60 && t <= p.t + 40);
    const [h, f] = (active?.finger.split(':') ?? []) as [Hand, FingerName];
    frames.push({
      t,
      hands: (['Left', 'Right'] as Hand[]).map((side) => hand(side, active && side === h ? { finger: f, amount: 0.05 } : null, 0.002)),
    });
  }
  return frames;
}

describe('finger chart', () => {
  it('maps keys to the standard touch-typing fingers', () => {
    expect(expectedFingers('f')).toEqual(['Left:index']);
    expect(expectedFingers('J')).toEqual(['Right:index']);
    expect(expectedFingers('a')).toEqual(['Left:pinky']);
    expect(expectedFingers(';')).toEqual(['Right:pinky']);
    expect(expectedFingers('?')).toEqual(['Right:pinky']);
    expect(expectedFingers('3')).toEqual(['Left:middle']);
    expect(expectedFingers(' ')).toEqual(['Left:thumb', 'Right:thumb']);
    expect(expectedFingers('é')).toEqual([]);
  });

  it('accepts either index finger for b and 6', () => {
    expect(isCorrectFinger('b', 'Left:index')).toBe(true);
    expect(isCorrectFinger('b', 'Right:index')).toBe(true);
    expect(isCorrectFinger('6', 'Left:index')).toBe(true);
    expect(isCorrectFinger('v', 'Right:index')).toBe(false);
  });
});

describe('finger attribution', () => {
  it('credits the finger that dipped at the key press', () => {
    for (const finger of ['Left:index', 'Left:pinky', 'Right:middle', 'Right:ring'] as FingerId[]) {
      const frames = framesFor([{ t: 1000, finger }], 500, 1300);
      const a = attributeFinger(frames, 1000, 'k', 1);
      expect(a?.finger).toBe(finger);
      expect(a!.confidence).toBeGreaterThan(0.5);
    }
  });

  it('stays accurate at fast typing speeds (presses 90ms apart, overlapping motion)', () => {
    const fingers: FingerId[] = ['Left:index', 'Right:ring', 'Left:pinky', 'Right:middle', 'Left:ring', 'Right:index', 'Left:middle', 'Right:pinky'];
    const presses = fingers.map((finger, i) => ({ t: 1000 + i * 90, finger }));
    const frames = framesFor(presses, 400, 2000);
    const credited = presses.map((p) => attributeFinger(frames, p.t, 'k', 1)?.finger);
    expect(credited).toEqual(fingers);
  });

  it('only considers thumbs for space, and returns null without data', () => {
    const frames = framesFor([{ t: 1000, finger: 'Right:thumb' }], 500, 1300);
    expect(attributeFinger(frames, 1000, ' ', 1)?.finger).toBe('Right:thumb');
    expect(attributeFinger([], 1000, 'a', 1)).toBeNull();
    expect(attributeFinger(framesFor([], 500, 1300), 1000, 'a', 1)).toBeNull(); // nobody moved
  });

  it('recorder keeps recent history and records a test', () => {
    const r = new FrameRecorder(100);
    for (let t = 0; t <= 300; t += 50) r.push({ t, hands: [] });
    expect(r.recent.map((f) => f.t)).toEqual([200, 250, 300]);
    r.start();
    r.push({ t: 350, hands: [] });
    expect(r.stop().map((f) => f.t)).toEqual([200, 250, 300, 350]); // history at start + new frames
  });
});

describe('finger analysis', () => {
  it('scores correct-finger use and finds wrong-finger habits', () => {
    // Type "fab": f with left index (correct), a with left ring (wrong), b with right index (accepted).
    const plan: [string, FingerId, number][] = [
      ['f', 'Left:index', 1000],
      ['a', 'Left:ring', 1400],
      ['b', 'Right:index', 1800],
    ];
    let s = newTest(['fab']);
    for (const [k, , t] of plan) s = applyKey(s, k, t, null);
    const frames = framesFor(plan.map(([, finger, t]) => ({ t, finger })), 500, 2200);
    const f = analyze(s, frames, 1).fingers!;
    expect(f.attributed).toBe(3);
    expect(f.correct).toBe(2);
    expect(f.correctPct).toBeCloseTo(200 / 3);
    expect(f.habits).toEqual([expect.objectContaining({ key: 'a', used: 'Left:ring', count: 1, expected: ['Left:pinky'] })]);
    expect(f.perKey.a.majority).toBe('Left:ring');
    const load = Object.fromEntries(f.fingers.map((x) => [x.finger, [x.presses, x.expected]]));
    expect(load['Left:ring']).toEqual([1, 0]);
    expect(load['Left:pinky']).toEqual([0, 1]);
    expect(load['Right:index']).toEqual([1, 1]); // b with right index is accepted, so the chart count follows it
    expect(load['Left:index']).toEqual([1, 1]);
  });

  it('is null when no hands were seen', () => {
    expect(analyze(newTest(['a'])).fingers).toBeNull();
  });
});
