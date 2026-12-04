// Stubborn wrong-finger habits, found in the stored presses rather than tracked live.
import type { FingerId, KeyId, PressEvent } from '../contracts';
import { repairFor } from '../content/repair';

export const IN_PARAGRAPH = 3;
export const ON_ONE_KEY = 15;

export interface Substitution {
  key: KeyId;
  want: FingerId;
  used: FingerId;
  count: number;
}
/** Right key, wrong finger, most often first. */
export function substitutions(ps: PressEvent[]): Substitution[] {
  const by = new Map<string, Substitution>();
  for (const p of ps) {
    if (p.fingerCorrect !== false || !p.keyCorrect || !p.actualFinger) continue;
    const id = `${p.targetKey}|${p.actualFinger}`;
    const s = by.get(id) ?? { key: p.targetKey, want: p.expectedFinger, used: p.actualFinger, count: 0 };
    s.count++;
    by.set(id, s);
  }
  return [...by.values()].sort((a, b) => b.count - a.count);
}

export interface Habit extends Substitution {
  lesson: string;
}
export interface HabitPress extends PressEvent {
  at: number; // Date.now()
  lessonId: string;
  /** Presses typed as one paragraph, from phase 5 on. */
  paragraph?: string;
}
/** `repaired`: when each repair lesson was last completed; older presses no longer count against it. */
export function findHabits(ps: HabitPress[], repaired: Record<string, number> = {}): Habit[] {
  const out = new Map<string, Habit>();
  const add = (s: Substitution) => {
    const lesson = repairFor(s.key, s.want, s.used);
    if (!out.has(lesson) || out.get(lesson)!.count < s.count) out.set(lesson, { ...s, lesson });
  };
  const wrong = ps.filter((p) => p.fingerCorrect === false && p.keyCorrect && p.actualFinger && p.at > (repaired[repairFor(p.targetKey, p.expectedFinger, p.actualFinger)] ?? 0));
  const paragraphs = new Map<string, HabitPress[]>();
  for (const p of wrong) if (p.paragraph) paragraphs.set(p.paragraph, [...(paragraphs.get(p.paragraph) ?? []), p]);
  for (const list of paragraphs.values()) substitutions(list).filter((s) => s.count >= IN_PARAGRAPH).forEach(add);
  substitutions(wrong).filter((s) => s.count >= ON_ONE_KEY).forEach(add);
  return [...out.values()].sort((a, b) => b.count - a.count);
}
