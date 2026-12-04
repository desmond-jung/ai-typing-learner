import { describe, expect, it } from 'vitest';
import type { CalibrationProfile, LayoutId, SeenBoard } from './tutorial/contracts';
import { keyboardFor, LAYOUT_NAMES } from './tutorial/stage3d/layouts';
import { colours, DEFAULT_SETTINGS, EMPTY, parseState, withBoard } from './tutorial/store/progress';
import { readBoard, toLab } from './vision/boardLook';
import { applyH, LAYOUT, mapFromPicture, type Homography, type Pt } from './vision/keyboardMap';

const W = 1280;
const H = 720;
type RGB = [number, number, number];
const CREAM: RGB = [226, 218, 196];
const NAVY: RGB = [40, 48, 92];
const RED: RGB = [190, 36, 40];

/** A drawn keyboard, seen from a slight angle and lit from the left. */
function draw(layout: LayoutId, cap: (code: string) => RGB, body: RGB, ink: RGB = [30, 30, 30]) {
  const def = keyboardFor(layout, 'win');
  const u = 1100 / (def.width + 1);
  const h: Homography = [u, 0.04 * u, 90 + u / 2, -0.03 * u, 0.9 * u, 290, 0, 0.004];
  const data = new Uint8ClampedArray(W * H * 4);
  const [a, b, c, d, e, f, g, i] = h;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      // picture to layout
      const [A, B, C, D] = [a - g * x, b - i * x, d - g * y, e - i * y];
      const det = A * D - B * C;
      const kx = ((x - c) * D - B * (y - f)) / det + 0.5;
      const ky = (A * (y - f) - C * (x - c)) / det;
      const light = 1.05 - 0.2 * (x / W);
      let v: RGB = [120, 96, 70]; // desk
      if (kx > -0.4 && kx < def.width + 0.4 && ky > def.top - 0.4 && ky < def.bottom + (def.flat ? 4 : 0.4)) v = body;
      for (const k of def.keys)
        if (Math.abs(kx - k.x) < k.w / 2 - 0.07 && Math.abs(ky - k.y) < k.h / 2 - 0.07) v = k.label && Math.abs(kx - k.x) < 0.07 && Math.abs(ky - k.y) < 0.15 ? ink : cap(k.code);
      for (let n = 0; n < 3; n++) data[4 * (y * W + x) + n] = v[n] * light + ((x * 31 + y * 17 + n * 7) % 9) - 4;
    }
  const keys = Object.fromEntries(Object.entries(LAYOUT).map(([k, p]): [string, Pt] => [k, applyH(h, p)]));
  return { pic: { data, w: W, h: H }, map: mapFromPicture(h, keys, H, W / H) };
}
const far = (hex: string, rgb: RGB) => {
  const a = toLab([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB);
  const b = toLab(rgb);
  return Math.hypot(a[1] - b[1], a[2] - b[2]);
};
const none = () => false;

describe('reading the keyboard in the picture', () => {
  it.each(Object.keys(LAYOUT_NAMES) as LayoutId[])('tells a %s keyboard', (layout) => {
    const { pic, map } = draw(layout, () => [45, 45, 48], [150, 152, 155], [220, 220, 220]);
    const b = readBoard(pic, map, none, 'win', 1)!;
    expect(b.layoutId).toBe(layout);
    expect(b.sure).toBe(true);
  });

  it('keeps differently coloured keys apart, and ignores uneven light', () => {
    const { pic, map } = draw('75', (c) => (c === 'Escape' ? RED : /^(Shift|Control|Tab|Caps|Enter|Back|Alt|Meta|Fn)/.test(c) && c !== 'Backslash' && c !== 'Backquote' ? NAVY : CREAM), [60, 60, 60]);
    const { style } = readBoard(pic, map, none, 'win', 1)!;
    expect(far(style.keys.Escape[0], RED)).toBeLessThan(0.05);
    expect(far(style.keys.ShiftLeft[0], NAVY)).toBeLessThan(0.05);
    expect(style.keys.ShiftLeft).toEqual(style.keys.Enter);
    expect(style.keys.KeyA).toBeUndefined(); // the usual colour
    expect(style.keys.KeyP).toBeUndefined();
  });

  it('is not sure when part of the keyboard is hidden, and gives up on a blank picture', () => {
    const { pic, map } = draw('full', () => CREAM, [60, 60, 60]);
    expect(readBoard(pic, map, ([x]) => x > 0.9, 'win', 1)?.sure ?? false).toBe(false);
    expect(readBoard({ data: new Uint8ClampedArray(W * H * 4).fill(90), w: W, h: H }, map, none, 'win', 1)).toBeNull();
  });
});

describe('using it in the lessons', () => {
  const board = (layoutId: LayoutId, at: number, sure = true): SeenBoard => ({ layoutId, sure, at, style: { body: '#111111', base: ['#222222', '#eeeeee'], keys: {} } });
  const profile = { layoutId: 'tkl', os: 'win', board: board('75', 1) } as CalibrationProfile; // corrected by hand

  it('follows a new keyboard, but does not undo a choice made by hand', () => {
    expect(withBoard(profile, board('75', 2)).layoutId).toBe('tkl');
    expect(withBoard(profile, board('60', 2, false)).layoutId).toBe('tkl');
    expect(withBoard(profile, board('laptop-mac', 2))).toMatchObject({ layoutId: 'laptop-mac', os: 'mac' });
    expect(withBoard(profile, board('60', 1))).toBe(profile); // seen already
  });

  it('can be switched off, and gives way to high contrast', () => {
    expect(colours(DEFAULT_SETTINGS, profile)).toBe(profile.board!.style);
    expect(colours({ ...DEFAULT_SETTINGS, ownColours: false }, profile)).toBeNull();
    expect(colours({ ...DEFAULT_SETTINGS, contrast: true }, profile)).toBeNull();
  });

  it('drops damaged colours from an import, not the rest', () => {
    const bad = { ...profile, board: { ...profile.board!, style: { body: 'url(x)', base: [], keys: {} } } };
    expect(parseState({ ...EMPTY, profile: bad })!.profile).toMatchObject({ layoutId: 'tkl', board: undefined });
    expect(parseState({ ...EMPTY, profile })!.profile!.board).toEqual(profile.board);
  });
});
