// The hand tracking model, in a worker where possible and on the main thread where not.
import './noTelemetry';
import { FilesetResolver, HandLandmarker, type HandLandmarkerOptions, type HandLandmarkerResult } from '@mediapipe/tasks-vision';
import type { FromWorker, ToWorker } from './handWorker';

export type HandResult = Pick<HandLandmarkerResult, 'landmarks' | 'handedness'>;
export interface HandDetector {
  where: 'worker' | 'main';
  /** The result, and the exact picture it belongs to (so drawings line up with it). Call `done` when finished with the picture. */
  detect(video: HTMLVideoElement, t: number): Promise<{ result: HandResult; picture: CanvasImageSource; done: () => void } | null>;
  close(): void;
}

export const HAND_OPTIONS = (delegate: 'GPU' | 'CPU'): HandLandmarkerOptions => ({
  baseOptions: { modelAssetPath: '/mediapipe/hand_landmarker.task', delegate },
  runningMode: 'VIDEO',
  numHands: 4, // track extra hands so we can keep the two closest when several people are in view
  minHandDetectionConfidence: 0.7,
  minHandPresenceConfidence: 0.5,
  minTrackingConfidence: 0.5,
});

const FRAME_TIMEOUT_MS = 15_000; // a tracker that takes this long has stopped answering

function inWorker(): Promise<HandDetector> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./handWorker.ts', import.meta.url), { type: 'module' });
    const send = (m: ToWorker, transfer: Transferable[] = []) => worker.postMessage(m, transfer);
    const fail = (why: string) => {
      worker.terminate();
      reject(new Error(why));
    };
    const giveUp = window.setTimeout(() => fail('timed out'), 90_000); // about 12 MB to fetch the first time
    let dead = false;
    let waiting: ((m: Extract<FromWorker, { kind: 'result' }> | null) => void) | null = null;
    worker.onerror = (e) => {
      clearTimeout(giveUp);
      dead = true;
      waiting?.(null);
      waiting = null;
      fail(e.message);
    };
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.kind === 'result') {
        if (!waiting) data.picture.close(); // answered too late
        waiting?.(data);
        waiting = null;
        return;
      }
      clearTimeout(giveUp);
      if (data.kind === 'failed') return fail(data.message);
      resolve({
        where: 'worker',
        async detect(video, t) {
          if (dead) return null;
          const picture = await createImageBitmap(video).catch(() => null);
          if (!picture) return null;
          const m = await new Promise<Extract<FromWorker, { kind: 'result' }> | null>((r) => {
            const late = window.setTimeout(() => {
              waiting = null;
              r(null);
            }, FRAME_TIMEOUT_MS);
            waiting = (answer) => {
              clearTimeout(late);
              r(answer);
            };
            send({ kind: 'frame', picture, t }, [picture]);
          });
          if (m?.result) return { result: m.result, picture: m.picture, done: () => m.picture.close() };
          m?.picture.close();
          return null;
        },
        close: () => {
          dead = true;
          waiting?.(null);
          waiting = null;
          worker.terminate();
        },
      });
    };
    send({ kind: 'load' });
  });
}

async function onMain(): Promise<HandDetector> {
  const files = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
  const make = (delegate: 'GPU' | 'CPU') => HandLandmarker.createFromOptions(files, HAND_OPTIONS(delegate));
  const hands = await make('GPU').catch(() => make('CPU'));
  return {
    where: 'main',
    async detect(video, t) {
      try {
        return { result: hands.detectForVideo(video, t), picture: video, done: () => {} };
      } catch {
        return null;
      }
    },
    close: () => hands.close(),
  };
}

export const createHandDetector = (): Promise<HandDetector> =>
  inWorker().catch((e) => {
    console.warn('Hand tracking could not run in the background, so it shares the page:', e);
    return onMain();
  });
