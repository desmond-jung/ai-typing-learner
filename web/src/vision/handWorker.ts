// Hand detection off the main thread, so the page and the 3D stage never wait for it.
// Pictures only ever exist in this worker's memory and the page's: nothing is stored or sent.
import './noTelemetry';
import { HandLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { HAND_OPTIONS, type HandResult } from './handDetector';

export type ToWorker = { kind: 'load' } | { kind: 'frame'; picture: ImageBitmap; t: number };
export type FromWorker = { kind: 'ready' } | { kind: 'failed'; message: string } | { kind: 'result'; result: HandResult | null; picture: ImageBitmap };

const scope = self as unknown as { onmessage: (e: MessageEvent<ToWorker>) => void; postMessage: (m: FromWorker, transfer?: Transferable[]) => void; import?: unknown };
// MediaPipe loads its runtime with import(). Built this way so the dev server doesn't rewrite the address.
scope.import = new Function('url', 'return import(url)');

let hands: HandLandmarker | null = null;

async function load() {
  const files = await FilesetResolver.forVisionTasks('/mediapipe/wasm', true);
  const make = (delegate: 'GPU' | 'CPU') => HandLandmarker.createFromOptions(files, HAND_OPTIONS(delegate));
  hands = await make('GPU').catch(() => make('CPU'));
}

scope.onmessage = ({ data }) => {
  if (data.kind === 'load') {
    load().then(
      () => scope.postMessage({ kind: 'ready' }),
      (e) => scope.postMessage({ kind: 'failed', message: String(e) }),
    );
    return;
  }
  let result: HandResult | null = null;
  try {
    const r = hands!.detectForVideo(data.picture, data.t);
    result = { landmarks: r.landmarks, handedness: r.handedness };
  } catch {
    /* a bad frame: skip it */
  }
  scope.postMessage({ kind: 'result', result, picture: data.picture }, [data.picture]);
};
