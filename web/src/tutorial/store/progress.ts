// Everything the tutorial remembers, and what follows from it. Pure functions: no storage here.
import type { BoardStyle, CalibrationProfile, KeyId, LessonDefinition, PressEvent, SeenBoard } from '../contracts';
import { lessonById, learnedKeysUpTo, MAIN_LESSONS } from '../content/lessons';
import type { ReliabilityGrid } from '../engine/confidence';
import { creditedKeys, fingerAccuracy, keyAccuracy, type Mode } from '../engine/gates';
import type { HabitPress } from '../engine/habits';
import { keyStates, type GatePass, type KeyState } from '../engine/key-states';
import type { Placement } from '../engine/placement';
import type { SessionClock } from '../engine/session';
import { LAYOUT_NAMES, osFor } from '../stage3d/layouts';

export interface Settings {
  /** The privacy sentence was read and accepted. */
  privacyOk: boolean;
  mode: Mode;
  sound: boolean;
  soundInGate: boolean;
  fingerLabels: boolean;
  spoken: boolean;
  textSize: 20 | 24 | 30;
  contrast: boolean;
  /** The 3D keyboard wears the colours of the learner's own, as the camera saw it. */
  ownColours: boolean;
  speedGoal: number | null;
}
export const DEFAULT_SETTINGS: Settings = {
  privacyOk: false, mode: 'camera', sound: true, soundInGate: false, fingerLabels: true, spoken: false, textSize: 24, contrast: false, ownColours: true, speedGoal: null,
};

export interface Attempt {
  at: number;
  sessionId: string;
  mode: Mode;
  accuracy: number | null;
  passed: boolean;
}
export interface LessonProgress {
  attempts: Attempt[];
  best: number | null;
}
export interface SessionSummary {
  id: string;
  at: number;
  minutes: number;
  presses: number;
  accuracy: number | null; // keys
  fingers: number | null;
  /** Share of presses the camera was sure about. */
  readable: number | null;
  posture: number | null;
  lessons: string[];
}
/** Older than 90 days: one line per key per day. */
export interface DayKey {
  n: number;
  keyOk: number;
  judged: number;
  fingerOk: number;
}
export interface State {
  version: 1;
  profile: CalibrationProfile | null;
  settings: Settings;
  placement: Placement | null;
  lessons: Record<string, LessonProgress>;
  passes: GatePass[];
  lastPractised: Record<KeyId, number>;
  grid: ReliabilityGrid;
  daily: Record<string, DayKey>; // "2026-12-03|KeyF"
  sessions: SessionSummary[];
  current: (SessionClock & { warmedUp: boolean; before: Record<KeyId, KeyState>; posture: number[]; lessons: string[] }) | null;
}
export const EMPTY: State = {
  version: 1, profile: null, settings: DEFAULT_SETTINGS, placement: null, lessons: {}, passes: [], lastPractised: {}, grid: {}, daily: {}, sessions: [], current: null,
};
export type StoredPress = HabitPress & { id?: number; sessionId: string };

const REPAIR_SESSIONS = (l: LessonDefinition) => l.gate.sessions ?? 1;
const passesOf = (s: State, id: string) => (s.lessons[id]?.attempts ?? []).filter((a) => a.passed);

/** Repair lessons can be needed again, so only passes after `since` count. */
export const passSessions = (s: State, id: string, since = 0) => new Set(passesOf(s, id).filter((a) => a.at > since).map((a) => a.sessionId)).size;
export function isPassed(s: State, id: string): boolean {
  const l = lessonById(id);
  return !!l && passSessions(s, id) >= REPAIR_SESSIONS(l);
}
/** When a repair lesson was last completed: every third separate session. */
export function repairedAt(s: State): Record<string, number> {
  const out: Record<string, number> = {};
  for (const id of ['R1', 'R2', 'R3', 'R4']) {
    const need = REPAIR_SESSIONS(lessonById(id)!);
    const seen = new Set<string>();
    for (const a of passesOf(s, id)) {
      seen.add(a.sessionId);
      if (seen.size >= need) {
        out[id] = a.at;
        seen.clear();
      }
    }
  }
  return out;
}

/** Lessons the placement says can be skipped: everything the starting lesson builds on. */
export function skipped(s: State): Set<string> {
  const out = new Set<string>();
  const walk = (id: string) =>
    lessonById(id)?.requires.forEach((r) => {
      if (!out.has(r)) {
        out.add(r);
        walk(r);
      }
    });
  if (s.placement) walk(s.placement.lesson);
  return out;
}

export type NodeStatus = 'locked' | 'available' | 'passed' | 'mastered';
export function lessonStatus(s: State, id: string, skip = skipped(s)): NodeStatus {
  const l = lessonById(id)!;
  if (isPassed(s, id)) return new Set(passesOf(s, id).filter((a) => a.mode === 'camera').map((a) => a.sessionId)).size >= 2 ? 'mastered' : 'passed';
  if (l.phase === 7 || id === s.placement?.lesson || skip.has(id)) return 'available';
  return l.requires.every((r) => isPassed(s, r) || skip.has(r)) ? 'available' : 'locked';
}
export function nextLesson(s: State): LessonDefinition | null {
  const skip = skipped(s);
  return MAIN_LESSONS.find((l) => !skip.has(l.id) && !isPassed(s, l.id) && lessonStatus(s, l.id, skip) === 'available') ?? null;
}

/** Keys from lessons that were tried, passed or placed past. */
export function introducedKeys(s: State): Set<KeyId> {
  const out = new Set<KeyId>();
  for (const id of [...Object.keys(s.lessons), ...skipped(s)]) {
    lessonById(id)?.newKeys.forEach((k) => out.add(k));
    if (s.lessons[id]) lessonById(id)?.requires.forEach((r) => learnedKeysUpTo(r).forEach((k) => out.add(k)));
  }
  return out;
}
export const statesOf = (s: State, now: number) => keyStates(introducedKeys(s), s.passes, s.lastPractised, now);

/** The result of one go at a lesson. `null` accuracy: a posture lesson. */
export function recordLesson(s: State, l: LessonDefinition, a: Omit<Attempt, 'sessionId'>, gatePresses: PressEvent[]): State {
  const sessionId = s.current?.id ?? 'none';
  const old = s.lessons[l.id] ?? { attempts: [], best: null };
  const fingers = a.mode === 'camera';
  return {
    ...s,
    lessons: { ...s.lessons, [l.id]: { attempts: [...old.attempts, { ...a, sessionId }], best: fingers && a.accuracy !== null ? Math.max(old.best ?? 0, a.accuracy) : old.best } },
    passes: a.passed && l.gate.windowPresses ? [...s.passes, { at: a.at, sessionId, fingers, keys: fingers ? creditedKeys(gatePresses, l.gate, l.newKeys) : l.newKeys }] : s.passes,
    current: s.current && { ...s.current, lessons: [...new Set([...s.current.lessons, l.id])] },
  };
}

/** Yellow keys, the ones in most need first: what the warm-up and "next time" are about. */
export function warmupKeys(s: State, now: number): KeyId[] {
  const st = statesOf(s, now);
  return Object.keys(st)
    .filter((k) => st[k] === 'yellow' && k !== 'Space' && !k.startsWith('Shift'))
    .sort((a, b) => (s.lastPractised[a] ?? 0) - (s.lastPractised[b] ?? 0))
    .slice(0, 6);
}

export function summarise(s: State, ps: StoredPress[], now: number): SessionSummary | null {
  const c = s.current;
  if (!c) return null;
  const mine = ps.filter((p) => p.sessionId === c.id);
  const judged = mine.filter((p) => p.fingerCorrect !== null).length;
  return {
    id: c.id, at: c.startedAt, minutes: (now - c.startedAt) / 60_000, presses: mine.length,
    accuracy: keyAccuracy(mine), fingers: fingerAccuracy(mine), readable: mine.length && s.settings.mode === 'camera' ? judged / mine.length : null,
    posture: c.posture.length ? c.posture.reduce((a, b) => a + b, 0) / c.posture.length : null, lessons: c.lessons,
  };
}
export const withSummary = (s: State, sum: SessionSummary | null): State =>
  sum && (sum.presses || sum.lessons.length) ? { ...s, sessions: [...s.sessions.filter((x) => x.id !== sum.id), sum].slice(-400) } : s;

export const KEEP_MS = 90 * 86_400_000;
/** Adds presses that are about to be deleted to the daily totals. */
export function foldDaily(daily: State['daily'], old: StoredPress[]): State['daily'] {
  const out = { ...daily };
  for (const p of old) {
    const id = `${new Date(p.at).toISOString().slice(0, 10)}|${p.targetKey}`;
    const d = out[id] ?? { n: 0, keyOk: 0, judged: 0, fingerOk: 0 };
    out[id] = { n: d.n + 1, keyOk: d.keyOk + +p.keyCorrect, judged: d.judged + +(p.fingerCorrect !== null), fingerOk: d.fingerOk + +!!p.fingerCorrect };
  }
  return out;
}

const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const hex = (x: unknown) => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x);
const pair = (x: unknown) => Array.isArray(x) && x.length === 2 && x.every(hex);
function goodBoard(b: unknown): b is SeenBoard {
  if (!obj(b) || !obj(b.style) || typeof b.at !== 'number' || !(String(b.layoutId) in LAYOUT_NAMES)) return false;
  return hex(b.style.body) && pair(b.style.base) && obj(b.style.keys) && Object.values(b.style.keys).every(pair);
}

/** The colours for the 3D keyboard, or null for the plain one. */
export const colours = (s: Settings, p: Pick<CalibrationProfile, 'board'> | null): BoardStyle | null => (s.ownColours && !s.contrast && p?.board?.style) || null;

/**
 * The keyboard was found again. Its colours are always taken over; the type only when the camera
 * is sure and sees something else than last time, so a type chosen by hand isn't undone.
 */
export function withBoard(p: CalibrationProfile, board: SeenBoard): CalibrationProfile {
  if (p.board && board.at <= p.board.at) return p;
  const changed = board.sure && p.board && board.layoutId !== p.board.layoutId;
  return { ...p, board, ...(changed ? { layoutId: board.layoutId, os: osFor(board.layoutId, p.os) } : {}) };
}

/** Saved data or an import, checked; null if it isn't ours. Unknown or missing parts fall back to empty. */
export function parseState(x: unknown): State | null {
  if (!obj(x) || x.version !== 1 || !obj(x.lessons) || !Array.isArray(x.passes) || !Array.isArray(x.sessions)) return null;
  const s = { ...EMPTY, ...x } as State;
  const lessons = Object.fromEntries(Object.entries(s.lessons).filter(([id, l]) => lessonById(id) && obj(l) && Array.isArray(l.attempts)));
  const part = <K extends keyof State>(k: K) => (obj(s[k]) ? s[k] : EMPTY[k]);
  const goal = Number(s.settings?.speedGoal);
  return {
    ...EMPTY, lessons,
    passes: s.passes.filter((p) => obj(p) && Array.isArray(p.keys) && typeof p.at === 'number'),
    sessions: s.sessions.filter((r) => obj(r) && typeof r.at === 'number' && Array.isArray(r.lessons)),
    settings: { ...DEFAULT_SETTINGS, ...(obj(s.settings) ? s.settings : {}), speedGoal: goal > 0 ? goal : null },
    profile: obj(s.profile) && s.profile.layoutId in LAYOUT_NAMES ? { ...s.profile, board: goodBoard(s.profile.board) ? s.profile.board : undefined } : null,
    placement: obj(s.placement) && lessonById(s.placement.lesson) ? s.placement : null,
    lastPractised: part('lastPractised'), grid: part('grid'), daily: part('daily'),
    current: obj(s.current) && Array.isArray(s.current.posture) && Array.isArray(s.current.lessons) ? s.current : null,
  };
}
