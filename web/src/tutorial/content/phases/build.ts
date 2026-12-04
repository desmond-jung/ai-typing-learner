// Shorthand for writing lesson files. No lesson content lives here.
import type { DrillSpec, GateSpec, KeyId, LessonDefinition } from '../../contracts';
import { strokeFor } from '../keys';

/** 'fj ' -> KeyF, KeyJ, Space */
export const keys = (chars: string): KeyId[] => [...chars].map((c) => strokeFor(c)!.key);
export const gate = (threshold = 0.9, windowPresses = 20, more: Partial<GateSpec> = {}): GateSpec => ({ metric: 'finger-accuracy', threshold, windowPresses, minConfidence: 0.8, ...more });

export const call = (text: string): DrillSpec => ({ kind: 'call-and-return', text });
export const pattern = (text: string): DrillSpec => ({ kind: 'pattern-repeat', text });
export const words = (text: string): DrillSpec => ({ kind: 'word-ladder', text });
export const interrupt = (text: string): DrillSpec => ({ kind: 'pattern-interrupt', text });
export const free = (durationSec: number): DrillSpec => ({ kind: 'free-type', durationSec });
export const hold = (durationSec: number): DrillSpec => ({ kind: 'mirror-hold', durationSec });

type Short = Omit<LessonDefinition, 'phase' | 'see' | 'mirror' | 'source'> & { see: string; mirror?: LessonDefinition['mirror']; source?: LessonDefinition['source'] };
export const lessons = (phase: number, list: Short[]): LessonDefinition[] =>
  list.map((l) => ({ ...l, phase, see: { narration: l.see, slowMo: true }, mirror: l.mirror ?? { reps: 3 }, source: l.source ?? 'draft' }));
