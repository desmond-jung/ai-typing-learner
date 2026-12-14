import { describe, expect, it } from 'vitest';
import { framingAdvice, mapFraming, placementFraming } from './vision/framing';
import { mapFromPicture, type Homography } from './vision/keyboardMap';

const W = 960;
const H = 540;
/** A keyboard seen from above, keys `key` pixels apart, top-left key at (x, y). */
const board = (x: number, y: number, key = 44): Homography => [key, 2, x, 1, key * 0.98, y, 0, 0.002];

describe('is the whole keyboard in the picture?', () => {
  it('accepts a full board in the middle', () => {
    const f = placementFraming(board(150, 180), W, H);
    expect(f.framing).toBe('ok');
    expect(f.share).toBeGreaterThan(0.4);
  });

  it('notices a board cut off on either side, the top or the bottom', () => {
    expect(placementFraming(board(-60, 180), W, H)).toMatchObject({ framing: 'clipped', side: 'left' });
    expect(placementFraming(board(420, 180), W, H)).toMatchObject({ framing: 'clipped', side: 'right' });
    expect(placementFraming(board(150, -20), W, H)).toMatchObject({ framing: 'clipped', side: 'top' });
    expect(placementFraming(board(150, 400), W, H)).toMatchObject({ framing: 'clipped', side: 'bottom' });
  });

  it('notices a key right at the edge, not only ones past it', () => {
    // Q is 1.5 keys in: put the number row's first key just a few pixels inside the edge.
    expect(placementFraming(board(4, 180), W, H).framing).toBe('clipped');
  });

  it('calls a tiny board in a corner too small', () => {
    expect(placementFraming(board(40, 40, 14), W, H)).toMatchObject({ framing: 'small' });
  });

  it('works the same on a saved map', () => {
    const map = (h: Homography) => mapFromPicture(h, {}, H, W / H);
    expect(mapFraming(map(board(150, 180))).framing).toBe('ok');
    expect(mapFraming(map(board(-60, 180)))).toMatchObject({ framing: 'clipped', side: 'left' });
  });

  it('says which side the person sees cut off, however the picture is turned', () => {
    const left = placementFraming(board(-60, 180), W, H);
    expect(framingAdvice(left)).toMatch(/left side/);
    expect(framingAdvice(left, { mirror: true })).toMatch(/right side/);
    expect(framingAdvice(placementFraming(board(150, 180), W, H))).toBeNull();
    expect(framingAdvice(placementFraming(board(40, 40, 14), W, H))).toMatch(/closer/);
  });

  it('gives up quietly on nonsense', () => {
    expect(placementFraming([0, 0, 0, 0, 0, 0, 0, 0], W, H).framing).toBe('unknown');
  });
});
