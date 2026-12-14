// How much to trust finger results right now: one answer that the results page, the live
// finger flashes and the saved profile stats all go by.
//
// ready:   a good map that still matches the camera, with the whole keyboard in view
// weak:    a map, but something is uncertain; results are shown as approximate
// unready: no map, the camera or keyboard moved, or the keyboard is cut off; no finger claims

import type { Calibration } from './calibration';
import { mapFraming, type Framing } from './framing';

export type ReadyLevel = 'ready' | 'weak' | 'unready';
export type DriftState = 'ok' | 'moved' | 'lost' | 'unclear' | 'unknown' | 'none';
export type MapQuality = 'ok' | 'poor' | 'missing';

export interface CalibrationReadiness {
  level: ReadyLevel;
  /** 0..1: overall trust in finger coaching this session. */
  score: number;
  /** Short, plain reasons, for the person. */
  reasons: string[];
  detectionConfidence: number | null;
  drift: DriftState;
  framing: Framing;
  mapQuality: MapQuality;
}

/** A key-press calibration whose grid misses its measurements by more than this (key widths) is poor. */
export const POOR_FIT_KEYS = 0.45;
/** Below this, an automatically found keyboard is only a guess. */
export const SURE_DETECTION = 0.65;
/** Too few keys pressed during key-press calibration to trust the map. */
const FEW_KEYS = 10;

export function mapQualityOf(c: Calibration | null): MapQuality {
  if (!c) return 'missing';
  const q = c.quality;
  if (q?.source === 'keys' || (!q && c.keys > 0)) {
    const err = q?.errorKeys ?? c.map.errorKeys;
    return err > POOR_FIT_KEYS || c.keys < FEW_KEYS ? 'poor' : 'ok';
  }
  // Found in a picture: placed by hand, or confirmed after a confident find, is fine;
  // an unsure find the person accepted without touching is weaker.
  if (q?.source === 'detected' && q.confidence !== null && q.confidence < SURE_DETECTION / 2) return 'poor';
  return 'ok';
}

export function readiness(c: Calibration | null, drift: DriftState): CalibrationReadiness {
  const mapQuality = mapQualityOf(c);
  const framing: Framing = c ? mapFraming(c.map).framing : 'unknown';
  const detectionConfidence = c?.quality?.source === 'detected' ? c.quality.confidence : null;
  const reasons: string[] = [];
  let score = 1;

  if (!c) {
    return { level: 'unready', score: 0, reasons: ['The camera hasn’t been calibrated yet.'], detectionConfidence, drift: 'none', framing, mapQuality };
  }
  if (drift === 'moved') reasons.push('The camera or keyboard has moved since calibrating.');
  if (drift === 'lost') reasons.push('The keyboard isn’t where it was when you calibrated.');
  if (framing === 'clipped') reasons.push('Part of the keyboard was out of the picture when you calibrated.');
  const unready = drift === 'moved' || drift === 'lost' || framing === 'clipped';
  if (unready) return { level: 'unready', score: 0.1, reasons, detectionConfidence, drift, framing, mapQuality };

  if (drift === 'unclear') (score *= 0.75), reasons.push('Hands or something else hid the keyboard, so we couldn’t confirm it’s still lined up.');
  if (drift === 'unknown') (score *= 0.7), reasons.push('We haven’t been able to check the camera hasn’t moved since calibrating.');
  if (framing === 'small') (score *= 0.7), reasons.push('The keyboard is small in the picture.');
  if (mapQuality === 'poor') (score *= 0.6), reasons.push('The calibration was rough.');
  if (mapQuality === 'ok' && detectionConfidence !== null && detectionConfidence < SURE_DETECTION)
    (score *= 0.75), reasons.push('The keyboard was hard to make out when calibrating.');

  const level: ReadyLevel = score >= 0.8 ? 'ready' : 'weak';
  return { level, score, reasons, detectionConfidence, drift, framing, mapQuality };
}

/** Finger results can be shown at all (as fact when ready, as approximate when weak). */
export const showsFingers = (level: ReadyLevel) => level !== 'unready';
