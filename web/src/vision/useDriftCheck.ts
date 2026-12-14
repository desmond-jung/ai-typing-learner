import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { Calibration } from './calibration';
import { behindHands, grayOf, judge, matchParts, takeLook, type Drift, type Look } from './drift';
import type { FrameRecorder } from './fingerAttribution';
import type { DriftState } from './readiness';

const EVERY_MS = 1500;
/** Bad checks in a row before saying it moved: one odd picture is not enough. */
const BAD_IN_A_ROW = 3;
/** After "It looks fine", stay quiet this long unless the keyboard is plainly gone. */
export const DISMISS_QUIET_MS = 3 * 60_000;
const GONE_IN_A_ROW = 6;
const openedAt = Date.now();

/** Why calibrating is worth doing now; null when all is well. */
export type CalibrationNeed = 'never' | 'moved' | 'unknown' | null;

interface Options {
  calibration: Calibration | null;
  /** Camera running, and nothing going on that the check would disturb. */
  active: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
  recorderRef: RefObject<FrameRecorder>;
  onLook: (look: Look) => void;
}

/**
 * Should a run of check results raise the "moved" flag? Pure, for tests: `verdicts` are the
 * results since the flag was last cleared, newest last.
 */
export function shouldFlag(verdicts: Drift[], quiet: boolean): boolean {
  const need = quiet ? GONE_IN_A_ROW : BAD_IN_A_ROW;
  const tail = verdicts.slice(-need);
  if (tail.length < need) return false;
  return quiet ? tail.every((v) => v === 'lost') : tail.every((v) => v === 'moved' || v === 'lost');
}

/** Watches whether the camera or keyboard has moved since calibration. */
export function useDriftCheck({ calibration, active, videoRef, recorderRef, onLook }: Options) {
  const [moved, setMoved] = useState(false);
  // The last clear answer: "unclear" checks (hands over the keys) don't change it.
  const [state, setState] = useState<DriftState>('none');
  const map = calibration?.map;
  const look = calibration?.look;
  const createdAt = calibration?.createdAt;
  const runRef = useRef<Drift[]>([]); // checks since the flag was last cleared
  const quietUntil = useRef(0);
  useEffect(() => {
    setMoved(false);
    runRef.current = [];
    quietUntil.current = 0;
    // Calibrated just now: it fits by definition. Loaded from before: not checked yet.
    setState(!createdAt ? 'none' : createdAt > openedAt ? 'ok' : 'unknown');
  }, [createdAt]);

  const picture = useCallback(() => {
    const v = videoRef.current;
    if (!v || v.readyState < 2 || !map) return null;
    const frame = recorderRef.current.recent.at(-1);
    return { ...grayOf(v, v.videoWidth / v.videoHeight), hidden: behindHands(frame, map), hands: frame?.hands.length ?? 0 };
  }, [videoRef, recorderRef, map]);

  /** "It hasn't moved": what the camera sees now becomes the comparison, and we stay quiet a while. */
  const accept = useCallback(() => {
    const p = picture();
    if (p && map) onLook(takeLook(p.gray, p.w, p.h, map, p.hidden));
    setMoved(false);
    setState('ok');
    runRef.current = [];
    quietUntil.current = Date.now() + DISMISS_QUIET_MS;
  }, [picture, map, onLook]);

  // Calibrated by pressing keys just now: take the look once the hands are out of the way.
  const pending = !!map && !look && createdAt! > openedAt;

  useEffect(() => {
    if (!active || !map || (!look && !pending)) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      const p = picture();
      if (!p) return;
      if (!look) {
        if (!p.hands) onLook(takeLook(p.gray, p.w, p.h, map, p.hidden));
        return;
      }
      const verdict = judge(matchParts(look, p.gray, p.w, p.h, map, p.hidden));
      if (verdict === 'ok') {
        runRef.current = [];
        setMoved(false);
        setState('ok');
        return;
      }
      // A hand on the mouse still counts as a hand, so "lost" counts even with hands in view.
      // "unclear" (too much hidden) neither raises nor clears the flag.
      if (verdict === 'unclear') return;
      runRef.current = [...runRef.current.slice(-(GONE_IN_A_ROW - 1)), verdict];
      if (shouldFlag(runRef.current, Date.now() < quietUntil.current)) {
        setMoved(true);
        setState(verdict);
      }
    }, EVERY_MS);
    return () => clearInterval(id);
  }, [active, map, look, pending, picture, onLook]);

  const need: CalibrationNeed = !map ? 'never' : moved ? 'moved' : !look && !pending ? 'unknown' : null;
  return { need, accept, state: !map ? ('none' as const) : state };
}
