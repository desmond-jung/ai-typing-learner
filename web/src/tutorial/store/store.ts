// Keeps the tutorial's progress in this browser (IndexedDB). Nothing is sent anywhere, and no
// pictures are ever stored: only key presses, results and settings.
import type { PressEvent } from '../contracts';
import { NEW_SESSION_MS, resume } from '../engine/session';
import { EMPTY, foldDaily, KEEP_MS, parseState, statesOf, summarise, withSummary, type State, type StoredPress } from './progress';

const DB = 'atl-tutorial';
const VERSION = 1; // raise this, and add a step in `upgrade`, when the shape changes
const wrap = <T,>(r: IDBRequest<T>) => new Promise<T>((ok, no) => ((r.onsuccess = () => ok(r.result)), (r.onerror = () => no(r.error))));
const done = (t: IDBTransaction) => new Promise<void>((ok, no) => ((t.oncomplete = () => ok()), (t.onerror = t.onabort = () => no(t.error))));

function open(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open(DB, VERSION);
    r.onupgradeneeded = (e) => {
      if (e.oldVersion < 1) {
        r.result.createObjectStore('state');
        r.result.createObjectStore('presses', { keyPath: 'id', autoIncrement: true }).createIndex('at', 'at');
      }
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
    r.onblocked = () => no(new Error('blocked'));
  });
}

export class TutorialStore {
  /** The last 90 days, oldest first. */
  presses: StoredPress[] = [];
  /** False if this browser won't store anything (some private windows). */
  saving = true;
  private db: IDBDatabase | null = null;
  private state: State = EMPTY;
  private listeners = new Set<() => void>();
  private timer = 0;
  private queue: StoredPress[] = [];
  private loading: Promise<void> | null = null;

  subscribe = (cb: () => void) => {
    this.listeners.add(cb);
    return () => void this.listeners.delete(cb);
  };
  getSnapshot = () => this.state;

  load = () => (this.loading ??= this.read());
  private async read() {
    try {
      this.db = await open();
      this.db.onversionchange = () => this.db?.close();
      const t = this.db.transaction(['state', 'presses']);
      const [state, presses] = await Promise.all([wrap(t.objectStore('state').get('state')), wrap(t.objectStore('presses').getAll() as IDBRequest<StoredPress[]>)]);
      this.state = parseState(state) ?? EMPTY;
      this.presses = presses;
      this.fold();
    } catch (e) {
      console.warn('Lesson progress cannot be saved in this browser', e);
      this.saving = false;
    }
    addEventListener('pagehide', () => void this.flush());
    this.tell();
  }
  /** Presses older than 90 days become daily totals. */
  private fold() {
    const cut = Date.now() - KEEP_MS;
    const n = this.presses.findIndex((p) => p.at >= cut);
    const old = n < 0 ? this.presses : this.presses.slice(0, n);
    if (!old.length || !this.db) return;
    this.presses = this.presses.slice(old.length);
    this.state = { ...this.state, daily: foldDaily(this.state.daily, old) };
    const t = this.db.transaction(['state', 'presses'], 'readwrite'); // together, so nothing is counted twice
    t.objectStore('state').put(this.state, 'state');
    old.forEach((p) => p.id !== undefined && t.objectStore('presses').delete(p.id));
  }

  private tell() {
    this.listeners.forEach((f) => f());
  }
  update(f: (s: State) => State) {
    const next = f(this.state);
    if (next === this.state) return;
    this.state = next;
    this.tell();
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), 400);
  }
  async flush() {
    clearTimeout(this.timer);
    if (!this.db) return;
    const presses = this.queue;
    this.queue = [];
    try {
      const t = this.db.transaction(['state', 'presses'], 'readwrite');
      t.objectStore('state').put(this.state, 'state');
      presses.forEach((p) => t.objectStore('presses').add(p));
      await done(t);
    } catch (e) {
      console.warn('Could not save lesson progress', e);
      this.saving = false;
      this.tell();
    }
  }

  /** Starts a practice session, or carries on with one from the last half hour. */
  session(now = Date.now()) {
    this.update((s) => {
      const c = s.current;
      const next = resume(c, now, () => Math.random().toString(36).slice(2, 10));
      if (c && next.id === c.id) return { ...s, current: { ...c, ...next } };
      const closed = c ? withSummary(s, summarise(s, this.presses, c.lastAt)) : s;
      return { ...closed, current: { ...next, warmedUp: false, before: statesOf(s, now), posture: [], lessons: [] } };
    });
    return this.state.current!;
  }
  /** Minutes into the session, or 0 between sessions. */
  minutes(now = Date.now()) {
    const c = this.state.current;
    return c && now - c.lastAt < NEW_SESSION_MS ? (now - c.startedAt) / 60_000 : 0;
  }
  addPress(p: PressEvent, info: { lessonId: string; paragraph?: string }) {
    const at = Date.now();
    const c = this.state.current;
    const row: StoredPress = { ...p, at, lessonId: info.lessonId, sessionId: c?.id ?? 'none' };
    if (info.paragraph) row.paragraph = `${c?.id}|${info.lessonId}|${info.paragraph}`;
    this.presses.push(row);
    this.queue.push(row);
    this.update((s) => ({ ...s, lastPractised: { ...s.lastPractised, [p.targetKey]: at }, current: s.current && { ...s.current, lastAt: at } }));
  }
  /** Brings the session's summary up to date. */
  closeLesson(posture: number | null) {
    this.update((s) => {
      const with1 = posture === null || !s.current ? s : { ...s, current: { ...s.current, posture: [...s.current.posture, posture] } };
      return withSummary(with1, summarise(with1, this.presses, Date.now()));
    });
  }

  export() {
    return { app: 'ai-typing-learner', kind: 'lesson-progress', exportedAt: new Date().toISOString(), state: this.state, presses: this.presses.map(({ id: _, ...p }) => p) };
  }
  /** Replaces everything with an exported file. Returns what's wrong with it, or null. */
  async import(text: string): Promise<string | null> {
    let data: { kind?: string; state?: unknown; presses?: unknown };
    try {
      data = JSON.parse(text);
    } catch {
      return "That file isn't a progress export.";
    }
    const state = data?.kind === 'lesson-progress' ? parseState(data.state) : null;
    if (!state) return "That file isn't a progress export.";
    const presses = (Array.isArray(data.presses) ? (data.presses as StoredPress[]) : []).filter((p) => p && typeof p.at === 'number' && typeof p.targetKey === 'string' && typeof p.lessonId === 'string');
    await this.replace(state, presses);
    return null;
  }
  reset = () => this.replace({ ...EMPTY, settings: { ...this.state.settings } }, []);
  private async replace(state: State, presses: StoredPress[]) {
    this.state = state;
    this.presses = [...presses];
    this.queue = [];
    if (this.db) {
      const t = this.db.transaction('presses', 'readwrite');
      t.objectStore('presses').clear();
      await done(t);
    }
    this.queue = [...presses];
    this.tell();
    await this.flush();
  }
}
export const store = new TutorialStore();
