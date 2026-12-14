// Is the whole keyboard in the picture, and big enough to make out?
//
// Finger results depend on every key being where the map says it is. A keyboard cut off at
// the edge of the picture (or a tiny one in a corner) still gives a map, just a bad one, so
// this is checked before a map is saved and whenever readiness is worked out.

import { applyH, LAYOUT, type Homography, type KeyboardMap, type Pt } from './keyboardMap';

export type Framing = 'ok' | 'clipped' | 'small' | 'unknown';
export type Side = 'left' | 'right' | 'top' | 'bottom';

export interface FramingCheck {
  framing: Framing;
  /** Where the keyboard runs out of the picture, when clipped. */
  side: Side | null;
  /** Width of the letter rows as a share of the picture's width. */
  share: number;
}

/** Keys at the outside of the main block: number row ends, letter corners, the space bar. */
const OUTER = ['`', '=', 'q', 'p', 'z', '/'];
const SPACE_ENDS: Pt[] = [
  [3.75, 4],
  [9.75, 4],
];
/** Keys must sit at least this far (in keys) inside the picture's edge. */
const MARGIN_KEYS = 0.3;
/** Below this share of the picture's width the keys are too small to tell apart reliably. */
export const MIN_SHARE = 0.28;

/** Framing of a keyboard whose layout lands at `project(layoutPoint)`, in a `w` x `h` picture. */
export function framingOf(project: (p: Pt) => Pt, w: number, h: number): FramingCheck {
  const q = project(LAYOUT.q);
  const p = project(LAYOUT.p);
  const pitch = Math.hypot(p[0] - q[0], p[1] - q[1]) / 9;
  if (!(pitch > 0) || !Number.isFinite(pitch)) return { framing: 'unknown', side: null, share: 0 };
  const share = (pitch * 10) / w;
  const margin = MARGIN_KEYS * pitch;
  const out: Record<Side, number> = { left: 0, right: 0, top: 0, bottom: 0 };
  for (const at of [...OUTER.map((k) => LAYOUT[k]), ...SPACE_ENDS]) {
    const [x, y] = project(at);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return { framing: 'unknown', side: null, share };
    if (x < margin) out.left++;
    if (x > w - margin) out.right++;
    if (y < margin) out.top++;
    if (y > h - margin) out.bottom++;
  }
  const worst = (Object.entries(out) as [Side, number][]).sort((a, b) => b[1] - a[1])[0];
  if (worst[1] > 0) return { framing: 'clipped', side: worst[0], share };
  return { framing: share < MIN_SHARE ? 'small' : 'ok', side: null, share };
}

/** Framing of a saved keyboard map (its pictures are `aspect` wide and 1 tall). */
export const mapFraming = (map: KeyboardMap): FramingCheck => framingOf((pt) => applyH(map.h, pt), map.aspect, 1);

/** Framing of a layout placed on a picture, in pixels. */
export const placementFraming = (h: Homography, w: number, height: number): FramingCheck => framingOf((pt) => applyH(h, pt), w, height);

const SWAP: Record<Side, Side> = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };

/**
 * One instruction for the person, or null when the framing is fine. `shown` says how the picture
 * is turned on screen, so "left" means the left they see.
 */
export function framingAdvice(f: FramingCheck, shown: { mirror?: boolean; flipY?: boolean } = {}): string | null {
  if (f.framing === 'clipped') {
    let side = f.side;
    if (side && ((shown.mirror && (side === 'left' || side === 'right')) || (shown.flipY && (side === 'top' || side === 'bottom')))) side = SWAP[side];
    return side === 'left' || side === 'right'
      ? `The ${side} side of the keyboard is cut off. Move the keyboard or camera so all of it is in the picture.`
      : 'Part of the keyboard is out of the picture. Tilt the camera so all of it is visible.';
  }
  if (f.framing === 'small') return 'The keyboard looks small. Move the camera closer so the keyboard fills more of the picture.';
  return null;
}
