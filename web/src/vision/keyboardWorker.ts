// Runs the keyboard search off the main thread: it takes a few seconds.
import { detectKeyboard, snapToKeys, type Glyphs, type KeyboardDetection, type Placement } from './detectKeyboard';
import type { Homography } from './keyboardMap';

export type Job =
  | { id: number; kind: 'detect'; channels: Float32Array[]; w: number; h: number; glyphs: Glyphs }
  | { id: number; kind: 'snap'; channels: Float32Array[]; w: number; h: number; start: Homography };
export type Answer = { id: number; result: KeyboardDetection | Placement | null };

const scope = self as unknown as { onmessage: (e: MessageEvent<Job>) => void; postMessage: (a: Answer) => void };
scope.onmessage = ({ data: j }) => {
  let result: Answer['result'] = null;
  try {
    result = j.kind === 'detect' ? detectKeyboard(j.channels, j.w, j.h, j.glyphs) : snapToKeys(j.channels, j.w, j.h, j.start);
  } catch (e) {
    console.error('Keyboard search failed', e); // "not found": the corners can be placed by hand
  }
  scope.postMessage({ id: j.id, result });
};
