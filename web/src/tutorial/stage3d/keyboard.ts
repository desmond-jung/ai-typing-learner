// The 3D keyboard, built from a layout table at real scale (metres, 19.05 mm between keys).
// All keycaps share one mesh and all legends another, so the whole board is four draw calls,
// and any key can still be coloured, pulsed and pressed on its own.
import * as THREE from 'three';
import type { BoardStyle, KeyId } from '../contracts';
import type { KeyboardDef, KeyDef } from './layouts';

export const U = 0.01905;
const IVORY = new THREE.Color('#f3eee4');
const INK = new THREE.Color('#2a2420');
const CHALK = new THREE.Color('#fbf8f2');
const light = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
const contrast = (a: THREE.Color, b: THREE.Color) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
const CELL = 128;
const COLS = 16;

interface KeyPart {
  def: KeyDef;
  caps: [number, number]; // vertex range
  legend: number; // first vertex, or -1
  y: number; // pressed distance now
  colour: THREE.Color;
  own: [cap: THREE.Color, letter: THREE.Color] | null;
}

/** A keycap: rounded rectangles of shrinking size stacked up, closed on top. */
function cap(w: number, d: number, h: number, flat: boolean) {
  const levels = flat
    ? [[0, 0, 0.0018], [h * 0.75, 0, 0.0018], [h * 0.95, 0.00012, 0.0018], [h, 0.0004, 0.0016]]
    : [[0, 0, 0.0012], [h * 0.35, 0.0002, 0.0016], [h * 0.85, 0.0016, 0.0026], [h * 0.96, 0.0019, 0.0028], [h, 0.0025, 0.0028]];
  const ARC = 4;
  const pos: number[] = [];
  const idx: number[] = [];
  const ring = 4 * (ARC + 1);
  for (const [y, inset, r] of levels)
    for (let c = 0; c < 4; c++)
      for (let i = 0; i <= ARC; i++) {
        const a = ((c + i / ARC) * Math.PI) / 2;
        const sx = c === 0 || c === 3 ? 1 : -1;
        const sz = c < 2 ? 1 : -1;
        pos.push(sx * (w / 2 - inset - r) + Math.cos(a) * r, y, sz * (d / 2 - inset - r) + Math.sin(a) * r);
      }
  for (let l = 0; l + 1 < levels.length; l++)
    for (let i = 0; i < ring; i++) {
      const a = l * ring + i;
      const b = l * ring + ((i + 1) % ring);
      idx.push(a, a + ring, b, b, a + ring, b + ring);
    }
  const last = (levels.length - 1) * ring;
  pos.push(0, h, 0);
  for (let i = 0; i < ring; i++) idx.push(last + i, pos.length / 3 - 1, last + ((i + 1) % ring));
  return { pos, idx };
}

function box(w: number, h: number, d: number, x: number, y: number, z: number) {
  const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  return { pos: [...g.attributes.position.array], idx: [...g.index!.array] };
}

export class Keyboard3D {
  readonly group = new THREE.Group();
  /** Height of the top of a key at rest. */
  readonly topY: number;
  private parts = new Map<KeyId, KeyPart>();
  private caps: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private legends: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private canvas = document.createElement('canvas');
  private mid: number;
  private dirty = false;

  constructor(readonly def: KeyboardDef, look: BoardStyle | null = null) {
    const h = def.flat ? 0.0016 : 0.0085;
    const baseY = def.flat ? 0.0002 : 0.002;
    this.topY = baseY + h;
    this.mid = 7.5; // the main block stays centred; a number pad sticks out to the right
    const pos: number[] = [];
    const idx: number[] = [];
    const lp: number[] = [];
    const uv: number[] = [];
    const li: number[] = [];
    this.canvas.width = CELL * COLS;
    this.canvas.height = CELL * 8;
    const add = (g: { pos: number[]; idx: number[] }, x: number, y: number, z: number) => {
      const at = pos.length / 3;
      for (let i = 0; i < g.pos.length; i += 3) pos.push(g.pos[i] + x, g.pos[i + 1] + y, g.pos[i + 2] + z);
      for (const i of g.idx) idx.push(i + at);
    };
    def.keys.forEach((k, n) => {
      const [x, z] = this.at(k.x, k.y);
      const gap = def.flat ? 0.0026 : 0.00105;
      const from = pos.length / 3;
      add(cap(k.w * U - gap, k.h * U - gap, h, def.flat), x, baseY, z);
      if (k.code === 'KeyF' || k.code === 'KeyJ') add(box(0.0046, 0.0007, 0.0009, 0, 0, 0), x, this.topY + 0.0002, z + (def.flat ? 0.0052 : 0.0048));
      let legend = -1;
      if (k.label) {
        legend = lp.length / 3;
        const s = Math.min(0.0135, k.h * U * 0.7);
        for (const [cx, cz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) lp.push(x + (cx * s) / 2, this.topY + 0.00015, z + (cz * s) / 2);
        const u0 = (n % COLS) / COLS;
        const v0 = 1 - (Math.floor(n / COLS) + 1) / 8;
        uv.push(u0, v0 + 1 / 8, u0 + 1 / COLS, v0 + 1 / 8, u0 + 1 / COLS, v0, u0, v0);
        li.push(legend, legend + 3, legend + 1, legend + 1, legend + 3, legend + 2);
      }
      const own = look && (look.keys[k.code] ?? look.base);
      this.parts.set(k.code, { def: k, caps: [from, pos.length / 3], legend, y: 0, colour: IVORY.clone(), own: own && [new THREE.Color(own[0]), new THREE.Color(own[1])] });
    });

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(1), 3).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(idx);
    g.computeVertexNormals();
    this.caps = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: look ? 0.7 : 0.45, envMapIntensity: look ? 0.55 : 1 }));
    this.caps.castShadow = this.caps.receiveShadow = true;

    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3).setUsage(THREE.DynamicDrawUsage));
    lg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    lg.setAttribute('color', new THREE.Float32BufferAttribute(lp.map((_, i) => [INK.r, INK.g, INK.b][i % 3]), 3).setUsage(THREE.DynamicDrawUsage));
    lg.setIndex(li);
    const map = new THREE.CanvasTexture(this.canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    this.legends = new THREE.Mesh(lg, new THREE.MeshBasicMaterial({ map, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    this.legends.renderOrder = 1;
    this.drawLegends();
    document.fonts?.load("600 60px 'Inter Variable'").then(() => this.drawLegends(), () => {});

    // The case: a soft slab with the keys standing in (or on) it.
    const m = def.flat ? 0.012 : 0.007;
    const x0 = -this.mid * U - m;
    const x1 = (def.width - this.mid) * U + m;
    const z0 = this.at(0, def.top)[1] - m;
    const z1 = this.at(0, def.bottom)[1] + (def.flat ? 0.014 : m);
    const r = 0.006;
    const s = new THREE.Shape();
    s.moveTo(x0 + r, z0);
    s.lineTo(x1 - r, z0).quadraticCurveTo(x1, z0, x1, z0 + r);
    s.lineTo(x1, z1 - r).quadraticCurveTo(x1, z1, x1 - r, z1);
    s.lineTo(x0 + r, z1).quadraticCurveTo(x0, z1, x0, z1 - r);
    s.lineTo(x0, z0 + r).quadraticCurveTo(x0, z0, x0 + r, z0);
    const depth = def.flat ? 0.006 : 0.012;
    const body = new THREE.ExtrudeGeometry(s, { depth, bevelSize: 0.0012, bevelThickness: 0.0012, bevelSegments: 3, curveSegments: 8 });
    body.rotateX(Math.PI / 2).translate(0, def.flat ? -0.0011 : 0.0024, 0);
    const shell = new THREE.Mesh(body, new THREE.MeshStandardMaterial({ color: look?.body ?? (def.flat ? '#8f8a85' : '#4a433d'), roughness: def.flat ? 0.38 : 0.6, metalness: def.flat && !look ? 0.35 : 0, envMapIntensity: look ? 0.55 : 1 }));
    shell.castShadow = shell.receiveShadow = true;
    this.group.add(shell, this.caps, this.legends);
  }

  /** Layout units to the scene (x right, z towards the learner, home row at z = 0). */
  private at(x: number, y: number): [number, number] {
    return [(x - this.mid) * U, (y - 2) * U];
  }
  /** Centre of a key's top, at rest. Space gives a spot under each thumb. */
  place(key: KeyId, hand?: 'left' | 'right'): THREE.Vector3 | null {
    const p = this.parts.get(key);
    if (!p) return null;
    const [x, z] = this.at(key === 'Space' && hand ? (hand === 'left' ? 5.7 : 6.95) : p.def.x, p.def.y);
    return new THREE.Vector3(x, this.topY, z);
  }
  has = (key: KeyId) => this.parts.has(key);
  get codes() {
    return [...this.parts.keys()];
  }

  setColour(key: KeyId, c: THREE.Color) {
    const p = this.parts.get(key);
    if (!p || p.colour.equals(c)) return;
    p.colour.copy(c);
    const a = this.caps.geometry.attributes.color as THREE.BufferAttribute;
    for (let i = p.caps[0]; i < p.caps[1]; i++) a.setXYZ(i, c.r, c.g, c.b);
    this.dirty = true;
    if (!p.own || p.legend < 0) return;
    // The letter keeps its own colour while that can be read on the key's colour of the moment.
    const ink = contrast(p.own[1], c) >= 4.5 ? p.own[1] : contrast(CHALK, c) > contrast(INK, c) ? CHALK : INK;
    const l = this.legends.geometry.attributes.color as THREE.BufferAttribute;
    for (let i = p.legend; i < p.legend + 4; i++) l.setXYZ(i, ink.r, ink.g, ink.b);
    l.needsUpdate = true;
  }
  /** The key's colour on the learner's own keyboard, if that's being copied. */
  ownColour = (key: KeyId) => this.parts.get(key)?.own?.[0] ?? null;
  /** Push a key down by this many metres. */
  setPress(key: KeyId, y: number) {
    const p = this.parts.get(key);
    if (!p || Math.abs(p.y - y) < 1e-6) return;
    const d = p.y - y;
    p.y = y;
    const move = (a: THREE.BufferAttribute, from: number, to: number) => {
      for (let i = from; i < to; i++) a.setY(i, a.getY(i) + d);
      a.needsUpdate = true;
    };
    move(this.caps.geometry.attributes.position as THREE.BufferAttribute, ...p.caps);
    if (p.legend >= 0) move(this.legends.geometry.attributes.position as THREE.BufferAttribute, p.legend, p.legend + 4);
  }
  flush() {
    if (this.dirty) this.caps.geometry.attributes.color.needsUpdate = true;
    this.dirty = false;
  }

  private drawLegends() {
    const c = this.canvas.getContext('2d')!;
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.fillStyle = '#fff'; // coloured per key
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    this.def.keys.forEach((k, n) => {
      const x = ((n % COLS) + 0.5) * CELL;
      const y = (Math.floor(n / COLS) + 0.5) * CELL;
      const font = (size: number) => (c.font = `600 ${size}px 'Inter Variable', system-ui, sans-serif`);
      if (k.top) {
        font(48);
        c.fillText(k.top, x, y - 30);
        c.fillText(k.label, x, y + 30);
      } else {
        font(k.label.length > 2 ? 38 : k.label.length > 1 ? 46 : 78);
        c.fillText(k.label, x, y + 3, CELL - 8);
      }
    });
    this.legends.material.map!.needsUpdate = true;
  }

  dispose() {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    });
    this.legends.material.map!.dispose();
  }
}
