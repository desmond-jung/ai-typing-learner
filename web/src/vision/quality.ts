// Vision quality signals: how much to trust the camera right now, plus the
// environment checks behind the camera fallbacks.
//
// Vision confidence (0..1), shown to the user as a percentage:
//   per frame = (hands visible, max 2) / 2 x mean tracker certainty for those hands
//   shown     = average over the last 2 seconds
// So both hands clearly tracked -> ~90-100%; one hand -> <=50%; none -> 0%.

import type { HandFrame } from './fingerAttribution';

export type ConfidenceLevel = 'good' | 'fair' | 'low';
export type Lighting = 'ok' | 'dark' | 'backlit';
export type Environment = 'ok' | 'mobile' | 'unsupported';

export function frameConfidence(f: HandFrame): number {
  const hands = f.hands.slice(0, 2);
  if (!hands.length) return 0;
  const certainty = hands.reduce((s, h) => s + (h.score ?? 1), 0) / hands.length;
  return (hands.length / 2) * certainty;
}

/** Mean confidence of frames in [now - windowMs, now]; null if there are no frames. */
export function rollingConfidence(frames: HandFrame[], now: number, windowMs = 2000): number | null {
  const recent = frames.filter((f) => f.t >= now - windowMs && f.t <= now);
  return recent.length ? recent.reduce((s, f) => s + frameConfidence(f), 0) / recent.length : null;
}

export function averageConfidence(frames: HandFrame[]): number | null {
  return frames.length ? frames.reduce((s, f) => s + frameConfidence(f), 0) / frames.length : null;
}

export const confidenceLevel = (c: number): ConfidenceLevel => (c >= 0.75 ? 'good' : c >= 0.5 ? 'fair' : 'low');

/** Fraction of frames in which each hand was visible. */
export function handCoverage(frames: HandFrame[]): { Left: number; Right: number } {
  if (!frames.length) return { Left: 0, Right: 0 };
  const seen = (side: 'Left' | 'Right') => frames.filter((f) => f.hands.some((h) => h.side === side)).length / frames.length;
  return { Left: seen('Left'), Right: seen('Right') };
}

/** Mean frame luminance (0..1) -> lighting verdict. Very bright usually means a window or lamp behind the hands. */
export const classifyLighting = (meanLuminance: number): Lighting =>
  meanLuminance < 0.22 ? 'dark' : meanLuminance > 0.82 ? 'backlit' : 'ok';

/** Indices of the `max` largest hands by bounding-box area (closest to the camera when several people are in view). */
export function selectLargestHands(hands: { x: number; y: number }[][], max = 2): number[] {
  const area = (lm: { x: number; y: number }[]) => {
    const xs = lm.map((p) => p.x);
    const ys = lm.map((p) => p.y);
    return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
  };
  return hands
    .map((lm, i) => [area(lm), i] as const)
    .sort((a, b) => b[0] - a[0])
    .slice(0, max)
    .map(([, i]) => i)
    .sort((a, b) => a - b);
}

/** Can this browser/device do camera coaching? */
export function detectEnvironment(nav: { userAgent: string; maxTouchPoints?: number; mediaDevices?: unknown }, coarsePointer: boolean): Environment {
  const md = nav.mediaDevices as { getUserMedia?: unknown } | undefined;
  if (!md || typeof md.getUserMedia !== 'function') return 'unsupported';
  const mobileUA = /Android|iPhone|iPad|iPod|Mobile|Silk/i.test(nav.userAgent);
  const iPadOS = /Macintosh/.test(nav.userAgent) && (nav.maxTouchPoints ?? 0) > 1;
  return mobileUA || iPadOS || coarsePointer ? 'mobile' : 'ok';
}

export const currentEnvironment = (): Environment =>
  detectEnvironment(navigator, typeof matchMedia === 'function' && matchMedia('(pointer: coarse) and (hover: none)').matches);
