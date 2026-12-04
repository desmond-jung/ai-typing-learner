// Finger ownership: every key belongs to exactly one finger, with 6 on the right index.
import type { CalibrationProfile, FingerId, HandSide, KeyId } from '../contracts';

const OWNED: Partial<Record<FingerId, string>> = {
  'L-pinky': 'Backquote Digit1 KeyQ KeyA KeyZ Tab CapsLock ShiftLeft',
  'L-ring': 'Digit2 KeyW KeyS KeyX',
  'L-middle': 'Digit3 KeyE KeyD KeyC',
  'L-index': 'Digit4 Digit5 KeyR KeyT KeyF KeyG KeyV KeyB',
  'R-index': 'Digit6 Digit7 KeyY KeyU KeyH KeyJ KeyN KeyM',
  'R-middle': 'Digit8 KeyI KeyK Comma',
  'R-ring': 'Digit9 KeyO KeyL Period',
  'R-pinky': 'Digit0 Minus Equal KeyP BracketLeft BracketRight Backslash Semicolon Quote Slash Enter ShiftRight Backspace',
  'R-thumb': 'Space',
};
export const FINGER_MAP: Record<KeyId, FingerId> = Object.fromEntries(
  Object.entries(OWNED).flatMap(([f, keys]) => keys.split(' ').map((k) => [k, f as FingerId])),
);

export type Fingering = CalibrationProfile['alternateFingering'];
/** The finger this learner uses for a key: their own choice if they made one, else the standard. */
export const fingerFor = (key: KeyId, alt?: Fingering): FingerId => alt?.[key] ?? FINGER_MAP[key];
/** Either thumb may press Space, unless the learner chose one. */
export const fingerOk = (key: KeyId, used: FingerId, alt?: Fingering): boolean =>
  used === fingerFor(key, alt) || (key === 'Space' && !alt?.Space && used.endsWith('thumb'));

/** Left to right. */
export const FINGERS: FingerId[] = ['L-pinky', 'L-ring', 'L-middle', 'L-index', 'L-thumb', 'R-thumb', 'R-index', 'R-middle', 'R-ring', 'R-pinky'];
export const HOME_KEYS: Record<FingerId, KeyId> = {
  'L-pinky': 'KeyA', 'L-ring': 'KeyS', 'L-middle': 'KeyD', 'L-index': 'KeyF',
  'R-index': 'KeyJ', 'R-middle': 'KeyK', 'R-ring': 'KeyL', 'R-pinky': 'Semicolon',
  'L-thumb': 'Space', 'R-thumb': 'Space',
};
export const handOf = (f: FingerId): HandSide => (f[0] === 'L' ? 'left' : 'right');
/** 'L-Index' */
export const fingerTag = (f: FingerId) => `${f.slice(0, 2)}${f[2].toUpperCase()}${f.slice(3)}`;
/** 'left index' */
export const fingerWords = (f: FingerId) => `${handOf(f)} ${f.slice(2)}`;
/** 'index finger', 'thumb' */
export const fingerNoun = (f: FingerId) => (f.endsWith('thumb') ? 'thumb' : `${f.slice(2)} finger`);

/** The Shift on the other side from the hand that types the key. */
export const shiftFor = (key: KeyId, alt?: Fingering): KeyId => (handOf(fingerFor(key, alt)) === 'left' ? 'ShiftRight' : 'ShiftLeft');

/** One colour per finger, everywhere (based on Okabe-Ito). Never the only signal: labels always go with it. */
export const FINGER_COLOR: Record<FingerId, string> = {
  'L-pinky': '#e69f00', 'L-ring': '#56b4e9', 'L-middle': '#009e73', 'L-index': '#f0d935', 'L-thumb': '#8d949e',
  'R-thumb': '#8d949e', 'R-index': '#d55e00', 'R-middle': '#cc79a7', 'R-ring': '#0072b2', 'R-pinky': '#8f5a2a',
};
