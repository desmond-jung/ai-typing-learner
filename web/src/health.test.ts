import { describe, expect, it } from 'vitest';
import { problemFor, Watchdog } from './vision/health';

describe('camera errors', () => {
  it('names what the person can fix', () => {
    expect(problemFor('NotAllowedError')).toBe('denied');
    expect(problemFor('OverconstrainedError')).toBe('not-found');
    expect(problemFor('NotReadableError')).toBe('busy');
    expect(problemFor('SomethingNew')).toBe('other');
  });
});

describe('noticing a frozen camera', () => {
  /** Checks once a second from `from` to `to` seconds; the first thing that isn't 'ok', and when. */
  const run = (dog: Watchdog, from: number, to: number, frames = false, hidden = false) => {
    for (let s = from; s <= to; s++) {
      if (frames) dog.progress(s * 1000);
      const v = dog.check(s * 1000, hidden);
      if (v !== 'ok') return [v, s] as const;
    }
    return null;
  };
  const started = () => {
    const dog = new Watchdog();
    dog.begin(0);
    return dog;
  };

  it('stays quiet while pictures arrive', () => {
    expect(run(started(), 1, 120, true)).toBeNull();
  });
  it('waits longer for the first picture than for the next', () => {
    expect(run(started(), 1, 60)).toEqual(['restart', 25]);
    const dog = started();
    run(dog, 1, 10, true);
    expect(run(dog, 11, 60)).toEqual(['restart', 15]);
  });
  it('restarts once, then says so', () => {
    const dog = started();
    run(dog, 1, 10, true);
    run(dog, 11, 15);
    dog.begin(15_000);
    expect(run(dog, 16, 60)).toEqual(['give-up', 40]);
  });
  it('tries quietly again if the last restart was long ago', () => {
    const dog = started();
    run(dog, 1, 10, true);
    run(dog, 11, 15);
    dog.begin(15_000);
    run(dog, 16, 200, true);
    expect(run(dog, 201, 260)).toEqual(['restart', 205]);
  });
  it("doesn't count a hidden tab or a sleeping computer", () => {
    const dog = started();
    run(dog, 1, 10, true);
    expect(run(dog, 11, 100, false, true)).toBeNull();
    expect(dog.check(5_000_000, false)).toBe('ok');
  });
});
