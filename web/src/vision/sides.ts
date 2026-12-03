import type { Hand } from '../typing/fingerMap';

/** Assigns Left/Right by on-screen position (robust to mirroring and camera placement). */
export function assignSides(wristXs: number[], mirror: boolean, swap: boolean): Hand[] {
  const disp = wristXs.map((x) => (mirror ? 1 - x : x));
  let sides: Hand[];
  if (disp.length === 1) {
    sides = [disp[0] < 0.5 ? 'Left' : 'Right'];
  } else {
    const order = disp.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
    sides = new Array(disp.length);
    order.forEach(([, i], rank) => (sides[i] = rank === 0 ? 'Left' : 'Right'));
  }
  return swap ? sides.map((s) => (s === 'Left' ? 'Right' : 'Left')) : sides;
}
