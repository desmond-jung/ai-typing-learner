import type { KeyId, LessonDefinition } from '../contracts';
import { strokeFor } from './keys';
import phase0 from './phases/phase-0';
import phase1 from './phases/phase-1';
import phase2 from './phases/phase-2';
import phase3 from './phases/phase-3';
import phase4 from './phases/phase-4';
import phase5 from './phases/phase-5';
import phase6 from './phases/phase-6';
import { REPAIR } from './repair';

export const PHASES = [
  { title: 'Posture', lessons: phase0 },
  { title: 'Home row', lessons: phase1 },
  { title: 'Top row', lessons: phase2 },
  { title: 'Bottom row', lessons: phase3 },
  { title: 'Capitals, numbers and symbols', lessons: phase4 },
  { title: 'Fluency', lessons: phase5 },
  { title: 'Speed', lessons: phase6 },
];
export const MAIN_LESSONS: LessonDefinition[] = PHASES.flatMap((p) => p.lessons);
export const LESSONS: LessonDefinition[] = [...MAIN_LESSONS, ...REPAIR];
const BY_ID = new Map(LESSONS.map((l) => [l.id, l]));
export const lessonById = (id: string) => BY_ID.get(id);

/** Every key introduced by a lesson and everything it requires. */
export function learnedKeysUpTo(id: string, all = BY_ID): Set<KeyId> {
  const out = new Set<KeyId>();
  const seen = new Set<string>();
  const walk = (at: string) => {
    if (seen.has(at)) return;
    seen.add(at);
    const l = all.get(at);
    if (!l) return;
    l.newKeys.forEach((k) => out.add(k));
    l.requires.forEach(walk);
  };
  walk(id);
  return out;
}

/** Gates that differ from the standard 90% of 20, with the reason. Anything else is a mistake. */
export const GATE_EXCEPTIONS: Record<string, [number, number]> = {
  '0.1': [0.9, 0], '0.2': [0.9, 0], '0.3': [0.9, 0], // posture: no presses
  '1.7': [0.95, 40], '2.7': [0.93, 50], '3.7': [0.93, 50], // phase exits
  '4.2': [0.88, 20], '4.3': [0.88, 20], '4.4': [0.88, 20], '4.7': [0.88, 20], // numbers and symbols
  '5.1': [0.9, 40], '5.2': [0.9, 40], '5.3': [0.9, 40], '5.4': [0.93, 50],
  '6.1': [0.9, 40], '6.2': [0.9, 40], '6.3': [0.9, 50],
};

/** Everything wrong with a set of lessons, in words. Run by the tests, so bad content fails the build. */
export function validateLessons(list: LessonDefinition[] = LESSONS): string[] {
  const problems: string[] = [];
  const all = new Map(list.map((l) => [l.id, l]));
  if (all.size !== list.length) problems.push('two lessons share an id');
  for (const l of list) {
    const bad = (what: string) => problems.push(`${l.id}: ${what}`);
    for (const r of l.requires) if (!all.has(r)) bad(`requires ${r}, which doesn't exist`);
    const known = learnedKeysUpTo(l.id, all);
    for (const d of l.drills) {
      if (!d.text && !d.durationSec) bad(`${d.kind} drill has neither text nor a duration`);
      const untaught = new Set<string>();
      for (const c of d.text ?? '') {
        const s = strokeFor(c);
        if (!s) bad(`"${c}" isn't on the keyboard`);
        else if (!known.has(s.key) || (s.shift && !known.has('ShiftLeft'))) untaught.add(c);
      }
      if (untaught.size) bad(`"${d.text}" uses "${[...untaught].join('')}" before it is taught`);
    }
    const [threshold, window] = GATE_EXCEPTIONS[l.id] ?? [0.9, 20];
    if (l.gate.threshold !== threshold || l.gate.windowPresses !== window) bad('its gate differs from the standard with no noted exception');
    if (!l.see.narration || !l.title || !l.watchFor) bad('missing text');
  }
  return problems;
}
