// Records the camera canvas (video + tracking overlay + finger flashes) during
// a test so moments can be replayed afterwards. Stays in memory only.

import { useCallback, useEffect, useRef, type RefObject } from 'react';

export interface Clip {
  url: string;
  /** performance.now() when recording started: keystroke time t is at (t - startT) / 1000 s in the video. */
  startT: number;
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
    const stream = canvas.captureStream(30);
    const mr = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2_500_000 });
    const a: Active = { mr, stream, chunks: [], startT: performance.now(), mime };
    mr.ondataavailable = (e) => e.data.size && a.chunks.push(e.data);
    mr.onstart = () => (a.startT = performance.now());
    mr.start(1000);
    active.current = a;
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

  return { start, finish, ageMs };
}
