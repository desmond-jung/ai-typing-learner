import { describe, expect, it, vi } from 'vitest';
import { feedbackHref } from './profile/feedback';
import { deleteEverything, resetSettings } from './profile/wipe';

function store(keys: string[]) {
  const all = new Set(keys);
  return {
    all,
    get length() {
      return all.size;
    },
    key: (i: number) => [...all][i] ?? null,
    removeItem: (k: string) => void all.delete(k),
  };
}

describe('deleting saved data', () => {
  const keys = ['atl.account', 'atl.history.signed-out', 'atl.goals.device', 'atl.testConfig', 'someone-else'];

  it('removes everything of ours, lessons included, and nothing else', () => {
    const local = store(keys);
    const dropped: string[] = [];
    deleteEverything(local, { deleteDatabase: (name: string) => (dropped.push(name), {} as IDBOpenDBRequest) });
    expect([...local.all]).toEqual(['someone-else']);
    expect(dropped).toEqual(['atl-tutorial']);
  });
  it('keeps tests and goals when only resetting settings', () => {
    const local = store(keys);
    resetSettings(local);
    expect([...local.all]).toEqual(['atl.history.signed-out', 'atl.goals.device', 'someone-else']);
  });
});

describe('hand tracking telemetry', () => {
  it("never reaches the network, and other requests still do", async () => {
    const real = vi.fn(async () => new Response('ok'));
    vi.stubGlobal('fetch', real);
    await import('./vision/noTelemetry');
    expect((await fetch('https://odml.pa.googleapis.com/v1/log', { method: 'POST' })).status).toBe(204);
    expect(real).not.toHaveBeenCalled();
    await fetch('/mediapipe/hand_landmarker.task');
    await fetch(new URL('https://accounts.google.com/gsi/client'));
    expect(real).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });
});

describe('feedback link', () => {
  it('prefers the form, falls back to email, and is left out with neither', () => {
    expect(feedbackHref('https://forms.example/x', 'help@example.com', 'B')).toBe('https://forms.example/x');
    const mail = feedbackHref(undefined, 'help@example.com', 'Test Browser')!;
    expect(mail.startsWith('mailto:help@example.com?subject=')).toBe(true);
    expect(decodeURIComponent(mail)).toContain('Browser: Test Browser');
    expect(feedbackHref('javascript:alert(1)', undefined, 'B')).toBeNull();
    expect(feedbackHref('', '', 'B')).toBeNull();
  });
});
