import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { Calibration } from './calibration';
import { behindHands, grayOf, judge, matchParts, takeLook, type Look } from './drift';
import type { FrameRecorder } from './fingerAttribution';

const EVERY_MS = 1500;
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

/** Watches whether the camera or keyboard has moved since calibration. */
export function useDriftCheck({ calibration, active, videoRef, recorderRef, onLook }: Options) {
  const [moved, setMoved] = useState(false);
  const map = calibration?.map;
  const look = calibration?.look;
  const createdAt = calibration?.createdAt;
  const offRef = useRef(0); // checks in a row that looked wrong
  useEffect(() => {
    setMoved(false);
    offRef.current = 0;
  }, [createdAt]);

  const picture = useCallback(() => {
    const v = videoRef.current;
    if (!v || v.readyState < 2 || !map) return null;
    const frame = recorderRef.current.recent.at(-1);
    return { ...grayOf(v, v.videoWidth / v.videoHeight), hidden: behindHands(frame, map), hands: frame?.hands.length ?? 0 };
  }, [videoRef, recorderRef, map]);

  /** "It hasn't moved": what the camera sees now becomes the comparison. */
  const accept = useCallback(() => {
    const p = picture();
    if (!p || !map) return;
    onLook(takeLook(p.gray, p.w, p.h, map, p.hidden));
    setMoved(false);
    offRef.current = 0;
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
        offRef.current = 0;
        setMoved(false);
      } else if (verdict === 'moved' || (verdict === 'lost' && !p.hands)) {
        // Something passing in front of the camera is gone again by the next checks.
        if (++offRef.current >= 3) setMoved(true);
      }
    }, EVERY_MS);
    return () => clearInterval(id);
  }, [active, map, look, pending, picture, onLook]);

  const need: CalibrationNeed = !map ? 'never' : moved ? 'moved' : !look && !pending ? 'unknown' : null;
  return { need, accept };
}
