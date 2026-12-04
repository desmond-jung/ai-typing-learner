// What kind of keyboard is in the picture, and what colours is it?
//
// Once the letter keys are found, the picture can be straightened onto the key
// grid. Each known layout says where its other keys should be, and a key shows
// as straight edges on its four sides. The letter keys of the same picture tell
// how strong such edges look here, so lighting and blur matter little.
// Only the answer is kept (a layout and some colours), never the picture.

import type { BoardStyle, LayoutId, SeenBoard } from '../tutorial/contracts';
import { keyboardFor, LAYOUT_NAMES, type KeyDef, type Os } from '../tutorial/stage3d/layouts';
import { applyH, fitHomography, LAYOUT, type Homography, type KeyboardMap, type Pt } from './keyboardMap';

export interface Picture {
  data: ArrayLike<number>; // RGBA
  w: number;
  h: number;
}
type RGB = [number, number, number];

const S = 20; // samples per key width
const X0 = -1.5; // the area looked at, in layout units: a little more than the biggest keyboard
const Y0 = -2.8;
const GW = 25 * S;
const GH = 9 * S;

// ---------- straightening ----------

/**
 * Layout to picture, following the bend of a webcam lens. The letters only cover the
 * middle of a keyboard, so a bend has to be fitted as a lens to still hold at the far ends.
 */
export function lensMap(map: KeyboardMap): (p: Pt) => Pt {
  const keys = Object.keys(map.measured).filter((k) => LAYOUT[k]);
  const c: Pt = [map.aspect / 2, 0.5];
  const straighten = ([x, y]: Pt, k: number): Pt => {
    const m = 1 + k * ((x - c[0]) ** 2 + (y - c[1]) ** 2);
    return [c[0] + (x - c[0]) * m, c[1] + (y - c[1]) * m];
  };
  let best: { k: number; h: Homography; cost: number } = { k: 0, h: map.h, cost: Infinity };
  if (keys.length >= 20)
    for (let k = 0; k <= 0.4001; k += 0.02) {
      const at = keys.map((q) => straighten(map.measured[q], k));
      const h = fitHomography(keys.map((q, i) => [LAYOUT[q], at[i]]));
      if (!h) continue;
      const miss = keys.map((q, i) => {
        const p = applyH(h, LAYOUT[q]);
        return Math.hypot(p[0] - at[i][0], p[1] - at[i][1]);
      });
      const cost = Math.sqrt(miss.reduce((a, b) => a + b * b, 0) / miss.length) / map.keyPitch + 0.02 * k;
      if (cost < best.cost) best = { k, h, cost };
    }
  return ([x, y]) => {
    const flat = applyH(best.h, [x - 0.5, y]); // LAYOUT counts from the middle of the first key
    let p = flat;
    for (let i = 0; i < 8 && best.k; i++) {
      const q = straighten(p, best.k);
      p = [p[0] + flat[0] - q[0], p[1] + flat[1] - q[1]];
    }
    return p;
  };
}

interface Flat {
  rgb: Float32Array; // GW x GH x 3, red = -1 where there is nothing to see
  gray: Float32Array;
}

function flatten({ data, w, h }: Picture, map: KeyboardMap, hidden: (p: Pt) => boolean): Flat {
  const at = lensMap(map);
  const rgb = new Float32Array(GW * GH * 3).fill(-1);
  const gray = new Float32Array(GW * GH).fill(-1);
  // Average over each sample's own patch of picture: a key can be several samples' worth of pixels.
  const n = Math.max(1, Math.min(4, Math.round((map.keyPitch * h) / S)));
  for (let j = 0; j < GH; j++)
    for (let i = 0; i < GW; i++) {
      const p = at([X0 + (i + 0.5) / S, Y0 + (j + 0.5) / S]);
      const x = Math.round(p[0] * h - n / 2);
      const y = Math.round(p[1] * h - n / 2);
      if (x < 0 || y < 0 || x + n > w || y + n > h || hidden(p)) continue;
      let r = 0, g = 0, b = 0;
      for (let v = 0; v < n; v++)
        for (let u = 0; u < n; u++) {
          const k = 4 * ((y + v) * w + x + u);
          (r += data[k]), (g += data[k + 1]), (b += data[k + 2]);
        }
      const o = j * GW + i;
      rgb[3 * o] = r / n / n;
      rgb[3 * o + 1] = g / n / n;
      rgb[3 * o + 2] = b / n / n;
      gray[o] = (0.3 * r + 0.59 * g + 0.11 * b) / n / n;
    }
  return { rgb, gray };
}

// ---------- which keys are there ----------

const col = (x: number) => Math.round((x - X0) * S);
const rowOf = (y: number) => Math.round((y - Y0) * S);

/** How straight an edge runs along each key side, at every sample. */
function edges(gray: Float32Array) {
  const up = new Float32Array(GW * GH).fill(-1); // edges running up and down (a key's left and right sides)
  const across = new Float32Array(GW * GH).fill(-1);
  const R = Math.round(S * 0.3);
  const run = (out: Float32Array, side: number, along: number) => {
    for (let j = 1 + (along === GW ? R : 0); j < GH - 1 - (along === GW ? R : 0); j++)
      for (let i = 1 + (along === 1 ? R : 0); i < GW - 1 - (along === 1 ? R : 0); i++) {
        const o = j * GW + i;
        let sum = 0;
        let ok = true;
        for (let t = -R; t <= R && ok; t++) {
          const a = gray[o + t * along - side];
          const b = gray[o + t * along + side];
          ok = a >= 0 && b >= 0;
          sum += b - a;
        }
        if (ok) out[o] = Math.abs(sum) / (2 * R + 1);
      }
  };
  run(up, 1, GW);
  run(across, GW, 1);
  return { up, across };
}

type Sides = ReturnType<typeof edges>;
const NEAR = Math.round(S * 0.14);

/** The weaker sides decide: wood grain or a lone gap may look like one side of a key, not like four. */
function keySides({ up, across }: Sides, k: KeyDef, dx: number, dy: number): number | null {
  const strongest = (e: Float32Array, x: number, y: number, step: number) => {
    let m = -1;
    for (let d = -NEAR; d <= NEAR; d++) {
      const i = x + (step === 1 ? d : 0);
      const j = y + (step === 1 ? 0 : d);
      if (i >= 0 && j >= 0 && i < GW && j < GH) m = Math.max(m, e[j * GW + i]);
    }
    return m;
  };
  const x = k.x + dx;
  const y = k.y + dy;
  const rows = k.h > 1.5 ? [-0.5, 0.5] : [0];
  const cols = k.w >= 1.5 ? [-k.w / 2 + 0.6, 0, k.w / 2 - 0.6] : [0];
  const mean = (a: number[]) => (a.some((v) => v < 0) ? -1 : a.reduce((p, q) => p + q, 0) / a.length);
  const s = [
    mean(rows.map((r) => strongest(up, col(x - k.w / 2), rowOf(y + r), 1))),
    mean(rows.map((r) => strongest(up, col(x + k.w / 2), rowOf(y + r), 1))),
    mean(cols.map((c) => strongest(across, col(x + c), rowOf(y - k.h / 2), GW))),
    mean(cols.map((c) => strongest(across, col(x + c), rowOf(y + k.h / 2), GW))),
  ];
  if (s.some((v) => v < 0)) return null;
  s.sort((a, b) => a - b);
  return (s[0] + s[1]) / 2;
}

const median = (a: number[]) => [...a].sort((p, q) => p - q)[a.length >> 1];
const LETTERS = /^(Key[A-Z]|Semicolon|Comma|Period|Slash|Digit[2-9])$/;
const SHIFTS: Pt[] = [];
for (let x = -6; x <= 6; x++) for (let y = -6; y <= 6; y++) SHIFTS.push([x / S, y / S]);
SHIFTS.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
/** Separate arrow and number blocks can stand further out, as there's nothing to keep them in step. */
const FURTHER = [...SHIFTS, ...[7, 8, 9, 10, 11, 12, 13, 14, 15, 16].flatMap((x) => [-4, -2, 0, 2, 4].map((y): Pt => [x / S, y / S]))];

/** Parts of a keyboard that may sit a little off from where the table says. */
const part = (k: KeyDef) => (k.y < -0.5 ? (k.x > 15 ? 'top-right' : 'top') : k.x > 18.4 ? 'pad' : k.x > 15 ? 'right' : k.code.startsWith('Arrow') ? 'arrows' : 'main');

export interface Match {
  layout: LayoutId;
  score: number;
  /** Share of the layout's keys that are in the picture. */
  seen: number;
  shifts: Record<string, Pt>;
}
/** How well each layout fits, best first. Keys that are there count for it, missing ones against it. */
export function matchLayouts(gray: Float32Array, os: Os): Match[] {
  const sides = edges(gray);
  const main = keyboardFor('tkl', os).keys;
  const known = main.filter((k) => LETTERS.test(k.code)).map((k) => keySides(sides, k, 0, 0)).filter((v): v is number => v !== null);
  if (known.length < 15) return [];
  const usual = median(known);
  if (usual < 1) return []; // no keys to speak of
  return (Object.keys(LAYOUT_NAMES) as LayoutId[])
    .map((layout): Match => {
      const groups = new Map<string, KeyDef[]>();
      let seen = 0;
      const def = keyboardFor(layout, os);
      const others = def.keys.filter((k) => !LETTERS.test(k.code));
      for (const k of others) groups.set(part(k), [...(groups.get(part(k)) ?? []), k]);
      let score = 0;
      const shifts: Record<string, Pt> = {};
      for (const [name, keys] of groups) {
        // Laptops have either half-height or full-height F-keys.
        const tall = name.startsWith('top') && def.flat ? keys.map((k) => ({ ...k, y: -1, h: 1 })) : null;
        let best = -Infinity;
        const loose = (layout === 'full' || layout === 'tkl') && name !== 'top';
        for (const s of name === 'main' ? [SHIFTS[0]] : loose ? FURTHER : SHIFTS)
          for (const set of tall ? [keys, tall] : [keys]) {
            let sum = -0.5 * Math.hypot(...s);
            for (const k of set) {
              const v = keySides(sides, k, ...s);
              // Set-up asks for the whole keyboard, so keys outside the picture probably don't exist.
              sum += v === null ? -0.2 : Math.min(1, v / usual) - 0.5;
            }
            if (sum > best + 1e-9) (best = sum), (shifts[name] = s);
          }
        seen += keys.filter((k) => keySides(sides, k, 0, 0) !== null).length;
        score += best;
      }
      return { layout, score, seen: seen / others.length, shifts };
    })
    .sort((a, b) => b.score - a.score);
}

// ---------- colours ----------

const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gam = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
/** OKLab (lightness 0-1, and two colour axes): distances are about as big as they look. */
export function toLab([r, g, b]: RGB): RGB {
  const [R, G, B] = [lin(r / 255), lin(g / 255), lin(b / 255)];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function toHex([L, a, b]: RGB): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return '#' + rgb.map((v) => Math.round(255 * gam(Math.min(1, Math.max(0, v)))).toString(16).padStart(2, '0')).join('');
}
const mid = (a: RGB[]): RGB => [0, 1, 2].map((i) => median(a.map((v) => v[i]))) as RGB;
/** Lightness counts half: one side of a keyboard is often in shade. */
const apart = (a: RGB, b: RGB) => Math.hypot(0.5 * (a[0] - b[0]), a[1] - b[1], a[2] - b[2]);
const chroma = (c: RGB) => Math.hypot(c[1], c[2]);

/** The samples of a patch, in layout units. */
function patch({ rgb }: Flat, x0: number, x1: number, y0: number, y1: number): RGB[] {
  const out: RGB[] = [];
  for (let j = Math.max(0, rowOf(y0)); j < Math.min(GH, rowOf(y1)); j++)
    for (let i = Math.max(0, col(x0)); i < Math.min(GW, col(x1)); i++) {
      const o = 3 * (j * GW + i);
      if (rgb[o] >= 0) out.push([rgb[o], rgb[o + 1], rgb[o + 2]]);
    }
  return out;
}

/** The colour of the light, from the picture's brighter parts; only partly trusted, as the room may be colourful. */
function lightOf({ data }: Picture): RGB {
  const sum = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < data.length; i += 4 * 37) {
    if (Math.max(data[i], data[i + 1], data[i + 2]) > 250) continue; // blown out
    for (let c = 0; c < 3; c++) sum[c] += lin(data[i + c] / 255) ** 4;
    n++;
  }
  const v = sum.map((s) => (s / Math.max(1, n)) ** 0.25 + 1e-4);
  const g = (v[0] * v[1] * v[2]) ** (1 / 3);
  return v.map((s) => Math.min(1.6, Math.max(0.625, s / g)) ** 0.6) as RGB;
}

const STEP = 0.023; // neighbours this close are the same plastic
const SAME = 0.055; // and so are separate patches this close

function readStyle(pic: Picture, flat: Flat, match: Match, os: Os): BoardStyle | null {
  const light = lightOf(pic);
  const lab = (c: RGB) => toLab(c.map((v, i) => 255 * gam(lin(v / 255) / light[i])) as RGB);
  const def = keyboardFor(match.layout, os);
  const all: { k: KeyDef; cap: RGB; marks: RGB[] }[] = [];
  for (const k of def.keys) {
    const [dx, dy] = match.shifts[part(k)] ?? [0, 0];
    const px = patch(flat, k.x + dx - k.w / 2 + 0.2, k.x + dx + k.w / 2 - 0.2, k.y + dy - k.h / 2 + 0.2, k.y + dy + k.h / 2 - 0.2);
    if (px.length < 0.7 * (k.w - 0.4) * (k.h - 0.4) * S * S) continue; // hidden or outside
    const labs = px.map(lab);
    const cap = mid(labs);
    // The letter is what differs most from the keycap.
    const marks = labs.sort((a, b) => Math.abs(b[0] - cap[0]) + chroma(b) * 0.3 - Math.abs(a[0] - cap[0]) - chroma(a) * 0.3).slice(0, Math.ceil(labs.length * 0.04));
    all.push({ k, cap, marks });
  }
  const letters = all.filter((a) => LETTERS.test(a.k.code));
  if (letters.length < 15) return null;

  // Light fades gradually from key to key, while a differently coloured key is a sudden change:
  // so first join neighbours that are nearly alike, then joined patches of the same colour.
  const patchOf = all.map((_, i) => i);
  const root = (i: number): number => (patchOf[i] === i ? i : (patchOf[i] = root(patchOf[i])));
  all.forEach((p, i) => {
    for (let j = 0; j < i; j++) {
      const q = all[j];
      const beside = Math.abs(p.k.x - q.k.x) < (p.k.w + q.k.w) / 2 + 0.3 && Math.abs(p.k.y - q.k.y) < (p.k.h + q.k.h) / 2 + 0.4;
      if (beside && apart(p.cap, q.cap) < STEP) patchOf[root(i)] = root(j);
    }
  });
  type Group = { colour: RGB; keys: typeof all };
  const patches = new Map<number, Group>();
  all.forEach((p, i) => {
    const r = root(i);
    if (!patches.has(r)) patches.set(r, { colour: p.cap, keys: [] });
    patches.get(r)!.keys.push(p);
  });
  const groups: Group[] = [];
  for (const g of [...patches.values()].sort((p, q) => q.keys.length - p.keys.length)) {
    g.colour = mid(g.keys.map((p) => p.cap));
    const like = groups.filter((h) => apart(h.colour, g.colour) < SAME || (g.keys.length < 3 && apart(h.colour, g.colour) < 0.085));
    const near = like.sort((p, q) => apart(p.colour, g.colour) - apart(q.colour, g.colour))[0];
    if (near) near.keys.push(...g.keys); // a lone key only slightly different is a shadow, not a design
    else groups.push(g);
  }
  const lettersIn = (g: Group) => g.keys.filter((p) => LETTERS.test(p.k.code)).length;
  const base = groups.reduce((p, q) => (lettersIn(q) > lettersIn(p) ? q : p));
  // Letter keys in a lighter and a darker shade of one colour: that's glare or a shadow.
  for (const g of groups) if (g !== base && lettersIn(g) >= 4 && Math.hypot(g.colour[1] - base.colour[1], g.colour[2] - base.colour[2]) < 0.025) base.keys.push(...g.keys.splice(0));
  // One or two odd grey keys are something else showing through, such as a gap in the wrong place. Accents have a colour.
  for (const g of groups) if (g !== base && g.keys.length < 3 && chroma(g.colour) < 0.03) base.keys.push(...g.keys.splice(0));
  base.colour = mid(base.keys.map((p) => p.cap));

  // White keys look grey in a dim picture. If the lightest pale thing is fairly light, take it as near white.
  const top = Math.max(0.2, ...groups.filter((g) => g.keys.length >= 4 && chroma(g.colour) < 0.05).map((g) => g.colour[0]));
  const lift = 1 + (Math.max(1, 0.93 / top) - 1) * Math.min(1, Math.max(0, (top - 0.58) / 0.1));

  const tidy = (colour: RGB): RGB => {
    const [, a, b] = colour;
    const c = Math.hypot(a, b);
    const L = colour[0] * (1 + (lift - 1) * (c > 0.06 ? 0.4 : 1));
    const keep = Math.min(1, Math.max(0.15, (c - 0.012) / 0.03)); // almost grey is grey: the light did that
    return [Math.min(0.96, Math.max(0.2, L)), a * keep, b * keep];
  };
  // A letter as readable as a real one, though the camera blurs it into the keycap.
  const letter = (g: Group, cap: RGB): RGB => {
    const m = mid(g.keys.flatMap((a) => a.marks)).map((v) => v * lift) as RGB;
    const sign = Math.abs(m[0] - cap[0]) > 0.06 ? Math.sign(m[0] - cap[0]) : cap[0] < 0.62 ? 1 : -1;
    const room = sign > 0 ? 1 - cap[0] : cap[0];
    const s = room < 0.35 ? -sign : sign;
    const tint = chroma(m) > 0.07 && s === sign ? 1 : 0.3;
    return [s > 0 ? Math.max(m[0], Math.min(0.96, cap[0] + 0.45)) : Math.min(m[0], Math.max(0.16, cap[0] - 0.5)), m[1] * tint, m[2] * tint];
  };
  const looks = new Map(groups.filter((g) => g.keys.length).map((g) => {
    const cap = tidy(g.colour);
    return [g, [toHex(cap), toHex(letter(g, cap))] as [string, string]];
  }));
  const keys: BoardStyle['keys'] = {};
  for (const [g, look] of looks) if (g !== base) for (const a of g.keys) keys[a.k.code] = look;

  // The case: the palm rest of a laptop, or the strip around the keys of a separate keyboard.
  const strip = (from: number, to: number) => {
    const px = patch(flat, 1, def.width - 1, def.bottom + from, def.bottom + to);
    if (!def.flat) px.push(...patch(flat, -to, -from, 0, 4), ...patch(flat, def.width + from, def.width + to, 0, 4));
    return px.length > 40 ? mid(px.map(lab)) : null;
  };
  let body = strip(0.2, def.flat ? 0.6 : 0.35);
  if (def.flat) {
    // Thin separate keyboards have hardly any case: what's below the space bar may be the desk.
    // The gaps between the keys show the real thing, if darker.
    const gaps = mid([0.5, 1.5, 2.5].flatMap((y) => patch(flat, 3, 10, y - 0.05, y + 0.05)).map(lab));
    if (body && Math.hypot(body[1] - gaps[1], body[2] - gaps[2]) > 0.035) body = [(base.colour[0] + gaps[0]) / 2, gaps[1], gaps[2]];
  } else {
    const close = strip(0.05, 0.17);
    if (close && body && apart(close, body) > 0.1) body = close;
  }
  return { body: toHex(tidy(body ?? base.colour)), base: looks.get(base)!, keys };
}

// ---------- all together ----------

/** `hidden`: is this spot of the picture (map coordinates) covered by a hand? */
export function readBoard(pic: Picture, map: KeyboardMap, hidden: (p: Pt) => boolean, os: Os, at: number): SeenBoard | null {
  const flat = flatten(pic, map, hidden);
  const found = matchLayouts(flat.gray, os);
  if (!found.length) return null;
  const style = readStyle(pic, flat, found[0], os);
  return style && { layoutId: found[0].layout, sure: found[0].score - found[1].score > 2 && found[0].seen > 0.8, style, at };
}

/** The same, from a still in the browser. Finding the keyboard must never fail over its looks. */
export function boardFrom(still: HTMLCanvasElement, map: KeyboardMap, hidden: (p: Pt) => boolean): SeenBoard | null {
  try {
    const { width: w, height: h } = still;
    const { data } = still.getContext('2d')!.getImageData(0, 0, w, h);
    return readBoard({ data, w, h }, map, hidden, /mac/i.test(navigator.platform) ? 'mac' : 'win', Date.now());
  } catch (e) {
    console.warn('Could not read what the keyboard looks like', e);
    return null;
  }
}
