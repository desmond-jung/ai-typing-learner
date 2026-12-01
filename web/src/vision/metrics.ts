// Landmark math ported from typing_coach/metrics.py. Pure functions, unit tested.

export type Vec3 = [number, number, number];

export const WRIST = 0;
export const INDEX_MCP = 5;
export const PINKY_MCP = 17;
export const FINGERTIPS = [4, 8, 12, 16, 20];

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);

export function angleBetween(a: Vec3, b: Vec3): number {
  const na = norm(a);
  const nb = norm(b);
  if (na < 1e-9 || nb < 1e-9) return 0;
  const cos = Math.min(1, Math.max(-1, dot(a, b) / (na * nb)));
  return (Math.acos(cos) * 180) / Math.PI;
}

/**
 * Angle between wrist->index-MCP and wrist->pinky-MCP in the image plane.
 * `pts` must be in pixel units (aspect-corrected). With an overhead camera,
 * bending the wrist foreshortens the hand and widens this angle, so compare it
 * with a calibrated neutral baseline rather than an absolute number.
 */
export function wristAngle(pts: Vec3[]): number {
  const flat = (p: Vec3): Vec3 => [p[0], p[1], 0];
  const w = flat(pts[WRIST]);
  return angleBetween(sub(flat(pts[INDEX_MCP]), w), sub(flat(pts[PINKY_MCP]), w));
}

/**
 * Mean signed fingertip height above the palm plane (wrist, index MCP, pinky
 * MCP) in millimetres, from MediaPipe world landmarks (metres, z away from the
 * camera). Positive = lifted toward the camera, negative = curled down.
 */
export function fingerLiftMm(world: Vec3[]): number {
  const w = world[WRIST];
  let n = cross(sub(world[INDEX_MCP], w), sub(world[PINKY_MCP], w));
  const len = norm(n);
  if (len < 1e-9) return 0;
  n = [n[0] / len, n[1] / len, n[2] / len];
  if (n[2] > 0) n = [-n[0], -n[1], -n[2]];
  const heights = FINGERTIPS.map((i) => dot(sub(world[i], w), n));
  return (heights.reduce((s, h) => s + h, 0) / heights.length) * 1000;
}
