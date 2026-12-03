// Accounts, goals and past tests. Everything is kept in this browser for now:
// this file is the one place to swap for a real database later.

import type { Analysis } from '../analysis/analyze';

export interface Account {
  id: string;
  kind: 'google' | 'device';
  name: string;
  email?: string;
  picture?: string;
}

/** null = no goal for that one. */
export interface Goals {
  wpm: number | null;
  accuracy: number | null;
  /** Share of key presses with the right finger, %. */
  fingers: number | null;
  testsPerDay: number | null;
}
export const DEFAULT_GOALS: Goals = { wpm: 60, accuracy: 97, fingers: 90, testsPerDay: 3 };
export const GOAL_LIMITS: Record<keyof Goals, [number, number]> = { wpm: [10, 250], accuracy: [50, 100], fingers: [10, 100], testsPerDay: [1, 50] };

/** One finished test, as kept in the history. */
export interface TestRecord {
  t: number; // when it finished (Date.now)
  label: string;
  wpm: number;
  accuracy: number;
  fingers: number | null; // null: camera off or not calibrated
  durationS: number;
  /** Per letter: times typed, times wrong, usual ms to press (null = too few to tell). */
  keys: Record<string, [number, number, number | null]>;
}

const ACCOUNT = 'atl.account';
const DEVICE_NAME = 'atl.deviceName'; // remembered across signing out
const SIGNED_OUT = 'signed-out'; // tests taken before signing in; they join the profile afterwards
const MAX_TESTS = 500;
const goalsKey = (id: string) => `atl.goals.${id}`;
const historyKey = (id: string) => `atl.history.${id}`;

function read<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false; // storage full or unavailable: it just won't be remembered
  }
}

export const loadAccount = () => read<Account | null>(ACCOUNT, null);
export const loadDeviceName = () => read<string | null>(DEVICE_NAME, null);
export function saveAccount(a: Account) {
  write(ACCOUNT, a);
  if (a.kind === 'device') write(DEVICE_NAME, a.name);
}
export const loadGoals = (id: string): Goals => ({ ...DEFAULT_GOALS, ...read<Partial<Goals>>(goalsKey(id), {}) });
export const saveGoals = (id: string, g: Goals) => write(goalsKey(id), g);
export const loadHistory = (id: string | null) => read<TestRecord[]>(historyKey(id ?? SIGNED_OUT), []);

/** Signs in, and moves any tests taken while signed out into the profile. */
export function signIn(a: Account) {
  saveAccount(a);
  const loose = loadHistory(null);
  if (!loose.length) return;
  const merged = [...loadHistory(a.id), ...loose].sort((x, y) => x.t - y.t).slice(-MAX_TESTS);
  if (write(historyKey(a.id), merged)) localStorage.removeItem(historyKey(SIGNED_OUT));
}
export function signOut() {
  try {
    localStorage.removeItem(ACCOUNT);
  } catch {
    /* nothing was stored */
  }
}

export function toRecord(a: Analysis, label: string, calibrated: boolean, t = Date.now()): TestRecord {
  const keys: TestRecord['keys'] = {};
  for (const k of Object.values(a.keys))
    if (/^[a-z]$/.test(k.key)) keys[k.key] = [k.attempts, k.errors, k.medianMs === null ? null : Math.round(k.medianMs)];
  const round = (x: number) => Math.round(x * 10) / 10;
  return {
    t,
    label,
    wpm: round(a.wpm),
    accuracy: round(a.accuracy),
    fingers: calibrated && a.fingers && a.fingers.correctPct !== null ? round(a.fingers.correctPct) : null,
    durationS: round(a.durationS),
    keys,
  };
}
export const addTest = (id: string | null, r: TestRecord) => write(historyKey(id ?? SIGNED_OUT), [...loadHistory(id), r].slice(-MAX_TESTS));
