// Which finger is "supposed" to press each key.
//
// Source of truth: the standard QWERTY touch-typing finger chart taught by
// virtually all typing courses (home row A S D F / J K L ;, index fingers on
// the F and J bumps, each finger owning a diagonal column, thumbs on space).
// There is no formal standard for fingering (ISO 9995 covers key layout, not
// fingers), and a couple of keys are taught both ways; for those we accept
// either finger (b: left or right index; 6: left or right index).

export type Hand = 'Left' | 'Right';
export type FingerName = 'thumb' | 'index' | 'middle' | 'ring' | 'pinky';
export type FingerId = `${Hand}:${FingerName}`;

export const FINGER_NAMES: FingerName[] = ['thumb', 'index', 'middle', 'ring', 'pinky'];
/** Display order: left pinky -> left thumb, right thumb -> right pinky. */
export const ALL_FINGERS: FingerId[] = [
  'Left:pinky', 'Left:ring', 'Left:middle', 'Left:index', 'Left:thumb',
  'Right:thumb', 'Right:index', 'Right:middle', 'Right:ring', 'Right:pinky',
];

const COLUMNS: Record<Exclude<FingerId, 'Left:thumb' | 'Right:thumb'>, string> = {
  'Left:pinky': '`~1!qQaAzZ',
  'Left:ring': '2@wWsSxX',
  'Left:middle': '3#eEdDcC',
  'Left:index': '4$5%rRtTfFgGvVbB',
  'Right:index': '6^7&yYuUhHjJnNmM',
  'Right:middle': '8*iIkK,<',
  'Right:ring': '9(oOlL.>',
  'Right:pinky': `0)-_=+pP[{]}\\|;:'"/?`,
};

const PRIMARY = new Map<string, FingerId>();
for (const [finger, keys] of Object.entries(COLUMNS)) for (const k of keys) PRIMARY.set(k, finger as FingerId);

const ALTERNATES: Record<string, FingerId[]> = {
  b: ['Right:index'], B: ['Right:index'],
  '6': ['Left:index'], '^': ['Left:index'],
};

/** Fingers accepted as correct for a typed character (primary first). Empty if unknown. */
export function expectedFingers(char: string): FingerId[] {
  if (char === ' ') return ['Left:thumb', 'Right:thumb'];
  const primary = PRIMARY.get(char);
  return primary ? [primary, ...(ALTERNATES[char] ?? [])] : [];
}

export const isCorrectFinger = (char: string, used: FingerId) => expectedFingers(char).includes(used);

export function fingerLabel(f: FingerId, short = false): string {
  const [hand, name] = f.split(':') as [Hand, FingerName];
  return short ? `${hand[0]} ${name}` : `${hand.toLowerCase()} ${name}`;
}

/** Categorical colour per finger type (same hue on both hands; labels carry the hand). */
export const FINGER_COLORS: Record<FingerName, string> = {
  index: '#338ced',
  middle: '#d28e05',
  ring: '#00a888',
  pinky: '#9887ef',
  thumb: '#9c9c9c',
};
export const fingerColor = (f: FingerId) => FINGER_COLORS[f.split(':')[1] as FingerName];
