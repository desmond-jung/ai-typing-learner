// What the tutorial needs from the app's camera, and the adapter that turns it into finger reads.
import { useEffect, useMemo, type RefObject } from 'react';
import { realClock, type CalibrationProfile, type SeenBoard, type TrackingAdapter } from '../contracts';
import { FakeAdapter } from '../tracking/fake-adapter';
import { LiveAdapter } from '../tracking/live-adapter';
import type { FrameRecorder } from '../../vision/fingerAttribution';
import { applyH, type KeyboardMap } from '../../vision/keyboardMap';

export interface Camera {
  recorder: FrameRecorder;
  aspect: () => number;
  fps: () => number;
  /** The calibrated keyboard, if it was found and hasn't moved since. */
  map: KeyboardMap | null;
  /** What the keyboard looked like when it was last found. */
  board: SeenBoard | null;
  picture: RefObject<HTMLCanvasElement | null>;
  mirror: boolean;
  flip: boolean;
  on: boolean;
  ready: boolean;
  error: string | null;
  unsupported: boolean;
  onEnable: () => void;
  onFindKeyboard: () => void;
}

/** Development only: `?fake` replaces the camera with a scripted one, for automated tests. */
const FAKE = import.meta.env.DEV && new URLSearchParams(location.search).has('fake');
export const isFake = FAKE;

export function useAdapter(camera: Camera, profile: CalibrationProfile | null, active: boolean): TrackingAdapter {
  const { recorder, aspect, fps, map } = camera;
  const adapter = useMemo<TrackingAdapter>(() => {
    if (FAKE) return ((window as unknown as { __atlFake: FakeAdapter }).__atlFake = new FakeAdapter(realClock));
    return new LiveAdapter({ recorder, aspect, fps, map: () => map });
  }, [recorder, aspect, fps, map]);
  useEffect(() => {
    if (!active) return;
    void adapter.start(profile);
    return () => adapter.stop();
  }, [adapter, profile, active]);
  return adapter;
}

/** Is every typing key inside the picture? */
export function wholeKeyboardIn(map: KeyboardMap | null): boolean {
  if (FAKE) return true;
  return !!map && [[0, 0], [13.2, 0], [13.2, 4], [0, 4]].every(([x, y]) => {
    const [px, py] = applyH(map.h, [x, y]);
    return px > 0 && py > 0 && px < map.aspect && py < 1;
  });
}
