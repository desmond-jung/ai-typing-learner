import { describe, expect, it } from 'vitest';
import type { FingerId, KeyId, PressEvent } from './tutorial/contracts';
import { COPY } from './tutorial/content/feedback-copy';
import { fingerFor } from './tutorial/content/finger-map';
import { lessonById, LESSONS } from './tutorial/content/lessons';
import { trust } from './tutorial/engine/confidence';
import { canType, knownFor, lockText, microText } from './tutorial/engine/drills';
import { evaluateGate, fingerAccuracy, worstKey } from './tutorial/engine/gates';
import { findHabits, type HabitPress } from './tutorial/engine/habits';
import { DECAY_MS, keyStates } from './tutorial/engine/key-states';
import { LessonEngine, type EngineOptions, type Snapshot } from './tutorial/engine/lesson-machine';
import { place } from './tutorial/engine/placement';
import { recap } from './tutorial/engine/recap';
import { advice, canStartLesson, resume } from './tutorial/engine/session';
import { FakeAdapter, type FakePose } from './tutorial/tracking/fake-adapter';

const seeded = (seed = 7) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

interface Learner {
  e: LessonEngine;
  cam: FakeAdapter;
  s: () => Snapshot;
  said: string[];
  wait(ms: number, pose?: FakePose | null): void;
  press(code: KeyId, finger?: FingerId | null, confidence?: number, shift?: 'left' | 'right' | null): void;
  typeOne(slip?: Slip, n?: number, confidence?: number): void;
  type(until: () => boolean, slip?: Slip, confidence?: number): number;
  toMirror(): void;
  mirror(): void;
  toDo(): void;
  toLock(slip?: Slip): void;
}
type Slip = (key: KeyId, n: number) => FingerId | undefined;

/** A learner with a fake camera and a clock that only moves when told to. */
function learner(id: string, opts: Partial<EngineOptions> = {}) {
  let now = 10_000;
  const clock = { now: () => now };
  const cam = new FakeAdapter(clock);
  const said: string[] = [];
  const e = new LessonEngine({ lesson: lessonById(id)!, mode: 'camera', clock, rng: seeded(), ...opts });
  cam.onFrame((f) => e.recordFrame(f));
  cam.onPress((p) => e.recordCandidate(p));
  e.subscribe(() => {
    const t = e.getSnapshot().feedback?.text;
    if (t && said.at(-1) !== t) said.push(t);
  });
  const s = () => e.getSnapshot();
  const me: Learner = {
    e, cam, s, said,
    wait(ms: number, pose: FakePose | null = {}) {
      for (let t = 0; t < ms; t += 33) {
        now += 33;
        if (pose) cam.pose(pose);
        e.tick();
      }
    },
    /** One key press as it really happens: the key event, then the camera's read of it. */
    press(code: KeyId, finger: FingerId | null = null, confidence = 0.95, shift: 'left' | 'right' | null = null) {
      me.wait(99);
      const t = now;
      e.recordPress({ code, shiftLeft: shift === 'left', shiftRight: shift === 'right', tMs: t });
      now += 80;
      if (finger) cam.press(code, finger, confidence, t);
      e.tick();
    },
    /** Types what's asked for. `slip` can return another finger for some presses. */
    typeOne(slip: (key: KeyId, n: number) => FingerId | undefined = () => undefined, n = 0, confidence = 0.95) {
      const t = s().target!;
      me.press(t.key, slip(t.key, n) ?? t.finger, confidence, t.shift ? (t.shift === 'ShiftLeft' ? 'left' : 'right') : null);
    },
    type(until: () => boolean, slip?: (key: KeyId, n: number) => FingerId | undefined, confidence?: number) {
      let n = 0;
      while (!until() && s().target && n < 3000) me.typeOne(slip, n++, confidence);
      return n;
    },
    toMirror() {
      e.start();
      e.advance();
    },
    mirror() {
      let n = 0;
      while (s().phase === 'mirror' && n++ < 12) {
        const t = s().mirror!.target;
        if (!t) {
          me.wait(6000);
          if (s().phase === 'mirror') me.wait(300, { shift: 3 });
        } else {
          me.wait(150, { lift: { [t.finger]: 0.6 } });
          me.wait(600, { on: { [t.finger]: t.key } });
        }
      }
    },
    toDo() {
      me.toMirror();
      me.mirror();
    },
    toLock(slip) {
      me.toDo();
      me.type(() => s().phase === 'lock', slip);
    },
  };
  return me;
}

describe('lesson 0.1', () => {
  it('counts a good home position held for 5 seconds', () => {
    const l = learner('0.1');
    l.toMirror();
    l.wait(4500);
    expect(l.s().phase).toBe('mirror');
    l.wait(900);
    expect(l.s().phase).toBe('do');
    l.wait(5500);
    expect(l.s().phase).toBe('passed');
  });
  it.each([
    ['flat fingers', { curl: 0.1 }, COPY.posture.flat],
    ['resting wrists', { wrist: 0.1 }, COPY.posture.wrist],
    ['hands off home', { shift: 2 }, COPY.mirror.home],
    ['one hand', { hands: ['left' as const] }, COPY.mirror.hands],
  ])('rejects %s', (_, pose, copy) => {
    const l = learner('0.1');
    l.toMirror();
    l.wait(7000, pose);
    expect(l.s().phase).toBe('mirror');
    if (copy !== COPY.mirror.hands) expect(l.said).toContain(copy);
  });
  it('0.3 makes the hands leave between holds', () => {
    const l = learner('0.3');
    l.toMirror();
    l.wait(9000);
    expect(l.s().mirror!.rep).toBe(1);
    l.wait(400, { shift: 3 });
    l.wait(2600);
    expect(l.s().mirror!.rep).toBe(2);
  });
});

describe('lesson 1.1', () => {
  it('ignores keys during See', () => {
    const l = learner('1.1');
    l.e.start();
    l.press('KeyF', 'L-index');
    expect(l.e.presses).toHaveLength(0);
  });
  it('Mirror: three right lifts advance; a wrong finger does not', () => {
    const l = learner('1.1');
    l.toMirror();
    expect(l.s().mirror!.target).toEqual({ key: 'KeyF', finger: 'L-index' });
    l.wait(3000); // just resting isn't a rep
    expect(l.s().mirror!.rep).toBe(0);
    l.wait(1200, { lift: { 'L-middle': 0.8 } });
    l.wait(1000);
    expect(l.s().mirror!.rep).toBe(0);
    expect(l.said).toContain(COPY.mirror.wrong('L-middle', 'L-index'));
    l.mirror();
    expect(l.s().phase).toBe('do');
  });
  it('Do: scores every press, and corrects a middle-finger F once', () => {
    const l = learner('1.1');
    l.toDo();
    expect(l.s().text.startsWith('fff jjj fjf jfj')).toBe(true);
    l.typeOne();
    l.press('KeyF', 'L-middle');
    expect(l.s().feedback).toMatchObject({ kind: 'finger', text: 'That was your middle finger. F is L-Index.', finger: 'L-index' });
    for (let i = 0; i < 13; i++) l.typeOne();
    expect(l.e.presses).toHaveLength(15);
    expect(l.said.filter((t) => t.startsWith('That was'))).toHaveLength(1);
    expect(l.s().marks.slice(0, 3)).toEqual(['ok', 'finger', 'ok']);
  });
  it('a wrong key is corrected and has to be put right', () => {
    const l = learner('1.1');
    l.toDo();
    l.press('KeyG', 'L-index');
    expect(l.s().pos).toBe(0);
    expect(l.s().feedback!.text).toBe('That was G. F is L-Index.');
    l.typeOne();
    expect(l.s()).toMatchObject({ pos: 1, marks: ['key'] });
  });
  it('a half-sure read asks; an unsure one says nothing; neither counts', () => {
    const l = learner('1.1');
    l.toDo();
    l.press('KeyF', 'L-ring', 0.7);
    expect(l.s().feedback).toMatchObject({ kind: 'check', text: 'That looked like your ring finger - was it?' });
    l.wait(2000);
    l.press('KeyF', 'L-ring', 0.4);
    expect(l.s().feedback!.kind).toBe('next');
    expect(l.e.presses.map((p) => p.fingerCorrect)).toEqual([null, null]);
    expect(l.s().accuracy).toBeNull();
  });
  it('covering the camera pauses within a second, scores nothing, and restarts the set', () => {
    const l = learner('1.1');
    l.toDo();
    for (let i = 0; i < 5; i++) l.typeOne();
    const before = l.e.presses.length;
    l.wait(1000, null);
    expect(l.s()).toMatchObject({ paused: 'both', pos: 5 });
    l.press('KeyF', 'L-index');
    expect(l.e.presses).toHaveLength(before);
    l.wait(700);
    expect(l.s()).toMatchObject({ paused: null, pos: 0, presses: 0 });
  });
  it('offers the keyboard-only way after three losses', () => {
    const l = learner('1.1');
    l.toDo();
    for (let i = 0; i < 3; i++) l.wait(1000, null), i < 2 && l.wait(700);
    expect(l.s().offerKeys).toBe(true);
    l.e.useKeysOnly();
    l.type(() => l.s().phase === 'passed', () => 'L-pinky');
    expect(l.s().phase).toBe('passed');
    expect(l.e.presses.at(-1)!.fingerCorrect).toBeNull();
  });
  it('Lock: 20 clear presses at 90% pass', () => {
    const l = learner('1.1');
    l.toLock();
    expect(l.s()).toMatchObject({ phase: 'lock', ghost: 0 });
    const n = l.type(() => l.s().phase !== 'lock', (_, i) => (i === 3 || i === 9 ? 'L-pinky' : undefined));
    expect(n).toBe(20);
    expect(l.s()).toMatchObject({ phase: 'passed', gate: { accuracy: 0.9, passed: true } });
    expect(l.e.gatePresses).toHaveLength(20);
  });
  it('a miss gives exactly one short drill and one more try, then an easier finish', () => {
    const l = learner('1.1');
    l.toLock();
    const bad = (k: KeyId) => (k === 'KeyF' ? ('L-middle' as const) : undefined);
    l.type(() => l.s().phase !== 'lock', bad);
    expect(l.s()).toMatchObject({ phase: 'micro', text: 'ff ff ff ff ff' });
    l.type(() => l.s().phase !== 'micro');
    expect(l.s()).toMatchObject({ phase: 'lock', attempt: 2 });
    l.type(() => l.s().phase !== 'lock', bad);
    expect(l.s().phase).toBe('step-back');
    l.type(() => l.s().phase !== 'step-back');
    expect(l.s().phase).toBe('stopped');
  });
  it("a gate the camera can't read is neither passed nor failed", () => {
    const l = learner('1.1');
    l.toLock();
    l.type(() => l.s().phase !== 'lock', undefined, 0.6);
    expect(l.s()).toMatchObject({ phase: 'tracking-check', attempt: 1 });
    l.e.retryGate();
    expect(l.s().phase).toBe('lock');
  });
});

describe('every lesson', () => {
  it.each(LESSONS.map((l) => l.id))('%s can be passed with the camera and without', (id) => {
    for (const mode of ['camera', 'keys'] as const) {
      const l = learner(id, { mode });
      l.e.start();
      l.e.advance();
      if (mode === 'camera') l.mirror();
      for (let i = 0; i < 20 && !l.s().target && l.s().phase !== 'passed'; i++) {
        const t = l.s().mirror?.target;
        if (t) l.press(t.key);
        else if (mode === 'keys') l.e.advance();
        else l.wait(1000);
      }
      l.type(() => l.s().phase === 'passed');
      expect(l.s().phase, `${id} ${mode}`).toBe('passed');
      const strange = l.e.presses.filter((p) => !p.keyCorrect || p.fingerCorrect === false);
      expect(strange.slice(0, 1)).toEqual([]);
    }
  });
  it.each(LESSONS.filter((l) => l.gate.windowPresses && l.id !== '4.1').map((l) => l.id))('%s can be failed', (id) => {
    const l = learner(id);
    l.toDo();
    l.type(() => l.s().phase === 'lock');
    const wrong = (k: KeyId): FingerId | undefined => (fingerFor(k) === 'L-ring' ? 'L-middle' : 'L-ring');
    l.type(() => !['lock', 'micro'].includes(l.s().phase), wrong);
    expect(l.s().phase).toBe('step-back');
  });
});

describe('from phase 4 and 5', () => {
  it('scores Shift by hand', () => {
    const l = learner('4.1');
    l.toDo();
    expect(l.s().target).toMatchObject({ char: 'F', key: 'KeyF', shift: 'ShiftRight' });
    l.press('KeyF', 'L-index', 0.95, 'left');
    expect(l.e.presses[0]).toMatchObject({ targetKey: 'ShiftRight', actualKey: 'ShiftLeft', keyCorrect: false, fingerCorrect: false });
    expect(l.said).toContain(COPY.wrongShift('ShiftRight'));
    l.type(() => l.s().phase === 'lock');
    while (l.s().phase === 'lock') {
      const t = l.s().target!;
      l.press(t.key, t.finger, 0.95, t.shift ? (t.shift === 'ShiftLeft' ? 'right' : 'left') : null);
    }
    expect(l.s().phase).toBe('micro');
  });
  it('a capital needs its Shift', () => {
    const l = learner('4.1');
    l.toDo();
    l.press('KeyF', 'L-index');
    expect(l.s().pos).toBe(0);
    expect(l.s().feedback!.text).toBe(COPY.noShift('ShiftRight'));
  });
  it('the same slip three times in a paragraph interrupts it, then it carries on', () => {
    const l = learner('5.2');
    l.toDo();
    const text = l.s().text;
    l.type(() => l.s().interrupted, (k) => (k === 'KeyE' ? 'L-index' : undefined));
    expect(l.s()).toMatchObject({ interrupted: true, text: microText('KeyE', knownFor(lessonById('5.2')!)) });
    expect(l.s().feedback!.text).toContain('Three times now');
    l.type(() => !l.s().interrupted);
    expect(l.s().text).toBe(text);
    expect([...text.slice(0, l.s().pos)].filter((c) => c.toLowerCase() === 'e')).toHaveLength(3);
  });
  it('stays quiet about single slips', () => {
    const l = learner('5.2');
    l.toDo();
    l.typeOne(() => 'L-index', 0);
    expect(l.said.some((t) => t.startsWith('That was'))).toBe(false);
  });
});

const press = (key: KeyId, used: FingerId | null = fingerFor(key), over: Partial<PressEvent> = {}): PressEvent => ({
  tMs: 0, targetKey: key, actualKey: key, expectedFinger: fingerFor(key), actualFinger: used, keyCorrect: true,
  fingerCorrect: used === null ? null : used === fingerFor(key), confidence: 0.9, phase: 'lock', ...over,
});

describe('rules', () => {
  it('confidence: verdict from 0.80, check from 0.55', () => {
    const at = (c: number) => trust(c, 'L-index', 'KeyF');
    expect([at(0.8), at(0.79), at(0.55), at(0.54)]).toEqual(['verdict', 'check', 'check', 'none']);
    expect(trust(0.99, 'L-ring', 'KeyX', { 'L-ring|bottom': { n: 10, ok: 7 } })).toBe('check');
    expect(trust(0.99, 'L-ring', 'KeyX', { 'L-ring|bottom': { n: 10, ok: 9 } })).toBe('verdict');
  });
  it('gates: unclear presses count for nothing', () => {
    const spec = lessonById('1.1')!.gate;
    const ps = [...Array(18).fill(press('KeyF')), press('KeyF', 'L-middle'), press('KeyF', null), press('KeyD'), press('KeyF', 'L-index', { confidence: 0.7 })];
    expect(evaluateGate(ps, spec, ['KeyF'], 'camera')).toMatchObject({ judged: 19, full: false, passed: false });
    expect(evaluateGate([...ps, press('KeyF')], spec, ['KeyF'], 'camera')).toMatchObject({ judged: 20, accuracy: 0.95, passed: true });
    expect(fingerAccuracy(ps)).toBeCloseTo(20 / 21);
    expect(worstKey(ps, 'camera')).toBe('KeyF');
  });
  it('key states: green needs two sessions with fingers, and fades after a week', () => {
    const t = 1e12;
    const pass = (sessionId: string, fingers = true) => ({ at: t, sessionId, keys: ['KeyF'], fingers });
    const state = (passes: ReturnType<typeof pass>[], now = t) => keyStates(['KeyF'], passes, { KeyF: t }, now).KeyF;
    expect(state([])).toBe('yellow');
    expect(state([pass('a'), pass('a')])).toBe('yellow');
    expect(state([pass('a'), pass('b', false)])).toBe('yellow');
    expect(state([pass('a'), pass('b')])).toBe('green');
    expect(state([pass('a'), pass('b')], t + DECAY_MS + 1)).toBe('yellow');
    expect(keyStates([], [], {}, t).KeyF).toBeUndefined();
  });
  it('habits: 3 in a paragraph or 15 in all, and repairs clear the slate', () => {
    const p = (n: number, over: Partial<HabitPress> = {}): HabitPress[] => Array(n).fill({ ...press('KeyQ', 'L-ring'), at: 5, lessonId: '2.4', ...over });
    expect(findHabits(p(14))).toEqual([]);
    expect(findHabits(p(15))).toMatchObject([{ lesson: 'R1', key: 'KeyQ', count: 15 }]);
    expect(findHabits(p(3, { paragraph: 'x' }))).toHaveLength(1);
    expect(findHabits([...p(2, { paragraph: 'x' }), ...p(1, { paragraph: 'y' })])).toEqual([]);
    expect(findHabits(p(15), { R1: 9 })).toEqual([]);
  });
  it('sessions: stop at 15, firmly at 20, nothing new after 17', () => {
    expect([14, 15, 20].map(advice)).toEqual(['fine', 'suggest', 'firm']);
    expect([16.9, 17].map(canStartLesson)).toEqual([true, false]);
    const s = resume(null, 0, () => 'a');
    expect(resume(s, 60_000, () => 'b').id).toBe('a');
    expect(resume(s, 31 * 60_000, () => 'b').id).toBe('b');
  });
  it('drills only ever use keys already taught', () => {
    for (const l of LESSONS.filter((x) => x.gate.windowPresses)) {
      const known = knownFor(l);
      for (let i = 1; i < 6; i++) expect(canType(lockText(l, known, seeded(i * 99)), known), l.id).toBe(true);
      for (const k of l.newKeys) expect(canType(microText(k, known), known), `${l.id} ${k}`).toBe(true);
    }
  });
  it('placement sorts typists into each starting point', () => {
    const line = 'asdfjkl;asdfj' + 'qwertyuiop' + 'zxcvbnm';
    const typed = (wrongFrom: string, msPerKey: number, keyOk = true) =>
      [...line].map((c, i) => {
        const key = c === ';' ? 'Semicolon' : `Key${c.toUpperCase()}`;
        return press(key, wrongFrom.includes(c) ? (fingerFor(key) === 'L-ring' ? 'L-index' : 'L-ring') : undefined, { tMs: i * msPerKey, keyCorrect: keyOk || i % 4 > 0 });
      });
    expect(place(typed('asdfjkl;', 900), 'camera').lesson).toBe('0.1');
    expect(place(typed('asdfjkl;', 200), 'camera')).toMatchObject({ lesson: '1.1', rebuild: true });
    expect(place(typed('qwertyuiop', 400), 'camera').lesson).toBe('2.1');
    expect(place(typed('zxcvbnm', 400), 'camera').lesson).toBe('3.1');
    expect(place(typed('', 900), 'camera').lesson).toBe('4.1');
    expect(place(typed('', 200), 'camera').lesson).toBe('5.1');
    expect(place([], 'camera').lesson).toBe('0.1');
    expect(place(typed('', 200), 'keys').lesson).toBe('1.1');
  });
  it('recap has exactly five lines', () => {
    const r = recap({
      presses: [press('KeyF'), press('KeyF', 'L-middle'), press('KeyJ'), press('KeyJ')], mode: 'camera',
      before: {}, after: { KeyF: 'yellow', KeyJ: 'yellow' }, posture: 0.8, lastPosture: 0.7, next: 'Lesson 1.2: D and K.',
    });
    expect(r.map((x) => x.text)).toEqual([
      'F and J: learning.', '2 in a row without a wrong key or finger.', 'Left middle on F, 1 time. It belongs to your left index.',
      'Good 80% of the time, 10 points up on last session.', 'Lesson 1.2: D and K.',
    ]);
  });
});
