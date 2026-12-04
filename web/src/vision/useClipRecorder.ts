// Records the plain camera picture (no tracking overlay) during a test so
// moments can be replayed afterwards. Stays in memory only.

import { useCallback, useEffect, useMemo, useRef, type RefObject } from 'react';
import type { HandFrame } from './fingerAttribution';

export interface Clip {
  url: string;
  /** performance.now() when recording was asked to start. (The recorder's own 'start' event comes ~100 ms into the video.) */
  startT: number;
}

/**
 * Where in the video (seconds) a key press at time `t` can be seen. A camera frame
 * reaches the recording a little after it was taken, so this looks up when the
 * first frame taken after the press was shown.
 */
export function clipTime(clip: Clip, frames: HandFrame[], t: number): number {
  const shown = frames.filter((f) => f.shownT !== undefined).sort((a, b) => a.t - b.t);
  const lags = shown.map((f) => f.shownT! - f.t).sort((a, b) => a - b);
  const frame = shown.find((f) => f.t >= t);
  const at = frame && frame.t - t < 200 ? frame.shownT! : t + (lags[lags.length >> 1] ?? 0);
  return Math.max(0, (at - clip.startT + 17) / 1000); // half a frame on, so it lands after the press and not just before
}

interface Active {
  mr: MediaRecorder;
  stream: MediaStream;
  chunks: Blob[];
  startT: number;
  mime: string;
}

const MIME_TYPES = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];

export function useClipRecorder(canvasRef: RefObject<HTMLCanvasElement | null>) {
  const active = useRef<Active | null>(null);

  const discard = useCallback(() => {
    const a = active.current;
    active.current = null;
    if (!a) return;
    a.mr.ondataavailable = null;
    a.mr.onstop = null;
    if (a.mr.state !== 'inactive') a.mr.stop();
    a.stream.getTracks().forEach((t) => t.stop());
  }, []);

  /** Start a fresh recording (any previous one is thrown away). */
  const start = useCallback(() => {
    discard();
    const canvas = canvasRef.current;
    if (!canvas || canvas.width < 320 || typeof MediaRecorder === 'undefined' || !('captureStream' in canvas)) return;
    const mime = MIME_TYPES.find((m) => MediaRecorder.isTypeSupported(m));
    if (!mime) return;
    // Replays are an extra: a browser that can't record must not break the test.
    let stream: MediaStream | null = null;
    try {
      stream = canvas.captureStream(30);
      const mr = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2_500_000 });
      const a: Active = { mr, stream, chunks: [], startT: performance.now(), mime };
      mr.ondataavailable = (e) => e.data.size && a.chunks.push(e.data);
      mr.start(1000);
      active.current = a;
    } catch (e) {
      console.warn('Replays are not available', e);
      stream?.getTracks().forEach((t) => t.stop());
    }
  }, [canvasRef, discard]);

  /** Stop and return the recording, or null if nothing was being recorded. */
  const finish = useCallback(
    (): Promise<Clip | null> =>
      new Promise((resolve) => {
        const a = active.current;
        active.current = null;
        if (!a || a.mr.state === 'inactive') return resolve(null);
        a.mr.onstop = () => {
          a.stream.getTracks().forEach((t) => t.stop());
          resolve(a.chunks.length ? { url: URL.createObjectURL(new Blob(a.chunks, { type: a.mime })), startT: a.startT } : null);
        };
        a.mr.stop();
      }),
    [],
  );

  const ageMs = useCallback(() => (active.current ? performance.now() - active.current.startT : Infinity), []);

  useEffect(() => discard, [discard]);

  // Stable identity: callers use this in effect deps, and the app re-renders ~10x/s while the camera runs.
  return useMemo(() => ({ start, finish, ageMs }), [start, finish, ageMs]);
}
