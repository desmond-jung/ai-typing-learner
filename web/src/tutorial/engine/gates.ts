// Scoring and gate maths. Thresholds come from the lesson data, never from here.
import type { GateSpec, KeyId, PressEvent } from '../contracts';

/** 'camera': fingers are scored. 'keys': no camera, so only the keys can be. */
export type Mode = 'camera' | 'keys';

export const ratio = (a: number, b: number) => (b ? a / b : null);
export const keyAccuracy = (ps: PressEvent[]) => ratio(ps.filter((p) => p.keyCorrect).length, ps.length);
export function fingerAccuracy(ps: PressEvent[]) {
  const judged = ps.filter((p) => p.fingerCorrect !== null);
  return ratio(judged.filter((p) => p.fingerCorrect).length, judged.length);
}
/** Words per minute over correct keys, from the first press to the last. */
export function wpm(ps: PressEvent[]): number | null {
  if (ps.length < 10) return null;
  const minutes = (ps.at(-1)!.tMs - ps[0].tMs) / 60000;
  return minutes > 0 ? ps.filter((p) => p.keyCorrect).length / 5 / minutes : null;
}

/** The presses that count towards a gate: the lesson's new keys (or everything, if it has none), clearly read. */
export function judged(ps: PressEvent[], spec: GateSpec, newKeys: KeyId[], mode: Mode): PressEvent[] {
  return ps.filter(
    (p) => (!newKeys.length || newKeys.includes(p.targetKey)) && (mode === 'keys' || (p.fingerCorrect !== null && p.confidence >= spec.minConfidence)),
  );
}

export interface GateResult {
  judged: number;
  of: number;
  /** Over the last `of` judged presses. */
  accuracy: number | null;
  full: boolean;
  passed: boolean;
  wpm: number | null;
}
export function evaluateGate(ps: PressEvent[], spec: GateSpec, newKeys: KeyId[], mode: Mode, speedGoal: number | null = null): GateResult {
  const all = judged(ps, spec, newKeys, mode);
  const last = all.slice(-spec.windowPresses);
  const accuracy = mode === 'keys' ? keyAccuracy(last) : fingerAccuracy(last);
  const full = last.length >= spec.windowPresses;
  const speed = wpm(ps);
  const fast = !spec.speedGoal || speedGoal === null || ((speed ?? 0) >= speedGoal && (keyAccuracy(ps) ?? 0) >= 0.95);
  return { judged: last.length, of: spec.windowPresses, accuracy, full, passed: full && (accuracy ?? 0) >= spec.threshold - 1e-9 && fast, wpm: speed };
}

/** The key that went wrong most, for the short drill after a miss. */
export function worstKey(ps: PressEvent[], mode: Mode): KeyId | null {
  const by = new Map<KeyId, { bad: number; n: number }>();
  for (const p of ps) {
    const s = by.get(p.targetKey) ?? { bad: 0, n: 0 };
    s.n++;
    if (!p.keyCorrect || (mode === 'camera' && p.fingerCorrect === false)) s.bad++;
    by.set(p.targetKey, s);
  }
  const worst = [...by].sort((a, b) => b[1].bad / b[1].n - a[1].bad / a[1].n || b[1].bad - a[1].bad)[0];
  return worst && worst[1].bad ? worst[0] : null;
}

/** Keys a passed gate says something about: its new keys, and any other key used enough in it and good enough. */
export function creditedKeys(ps: PressEvent[], spec: GateSpec, newKeys: KeyId[]): KeyId[] {
  const out = new Set(newKeys);
  const by = new Map<KeyId, PressEvent[]>();
  for (const p of judged(ps, spec, [], 'camera')) by.set(p.targetKey, [...(by.get(p.targetKey) ?? []), p]);
  for (const [k, list] of by) if (list.length >= 3 && fingerAccuracy(list)! >= spec.threshold) out.add(k);
  return [...out];
}
