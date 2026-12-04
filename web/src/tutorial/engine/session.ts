// Warm-up, one lesson, recap. Short sessions on purpose.
export const SUGGEST_MIN = 15;
export const FIRM_MIN = 20;
const LAST_START_MIN = FIRM_MIN - 3;
export const WARMUP_SEC = 60;
/** After a break this long, coming back is a new session. */
export const NEW_SESSION_MS = 30 * 60_000;

export interface SessionClock {
  id: string;
  startedAt: number; // Date.now()
  lastAt: number;
}
export const minutes = (s: SessionClock, now: number) => (now - s.startedAt) / 60_000;

export type Advice = 'fine' | 'suggest' | 'firm';
export const advice = (min: number): Advice => (min >= FIRM_MIN ? 'firm' : min >= SUGGEST_MIN ? 'suggest' : 'fine');
/** No new lesson in the last three minutes. */
export const canStartLesson = (min: number) => min < LAST_START_MIN;

export function resume(s: SessionClock | null, now: number, newId: () => string): SessionClock {
  return s && now - s.lastAt < NEW_SESSION_MS ? { ...s, lastAt: now } : { id: newId(), startedAt: now, lastAt: now };
}
