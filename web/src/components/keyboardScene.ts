// The front page's keyboard: a silver tenkeyless board with matte charcoal keys and a few orange ones.
// The keycaps (sculpted rows, scooped tops, rolled edges) and the case (raised walls, cut edges,
// a seam) are modelled in Blender and come in as keyboard.glb: shapes only, coloured here.
// Keys sink when pressed. Loaded on demand (see HeroKeyboard).

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import modelUrl from './keyboard.glb?url';

/** The shapes from Blender, by name: cap_r{row}_w{width}, top_… (the sheet a key's lettering
    sits on, following its scoop), and the case parts. */
export type Model = Map<string, THREE.BufferGeometry>;

export async function loadModel(): Promise<Model> {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(modelUrl);
  const out: Model = new Map();
  gltf.scene.traverse((o) => {
    if (o instanceof THREE.Mesh) out.set(o.name, o.geometry as THREE.BufferGeometry);
  });
  return out;
}
// the loader drops the dot from names like "w1.5"
const part = (kind: 'cap' | 'top', row: number, w: number) => `${kind}_r${row}_w${String(w).replace('.', '')}`;

/** Fine random grain: the texture of PBT plastic and of bead-blasted metal. */
function grain(low: number, high: number): THREE.Texture {
  const n = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const c = canvas.getContext('2d')!;
  const img = c.createImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    const v = low + Math.random() * (high - low);
    img.data.set([v, v, v, 255], i * 4);
  }
  c.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(0.6, 0.6);
  return map;
}

export type Way = 'test';

/** Where a button key sits on screen, in CSS pixels inside the canvas. */
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Spec {
  x: number;
  row: number;
  w: number;
  label: string;
  look: 'alpha' | 'mod' | 'accent' | 'space' | Way;
}

/** Keys side by side from `x`; a number is a gap. Widths are in ordinary keys. */
function line(row: number, items: (number | [string, number?, Spec['look']?])[]): Spec[] {
  let x = 0;
  const out: Spec[] = [];
  for (const item of items) {
    if (typeof item === 'number') {
      x += item;
      continue;
    }
    const [label, w = 1, look = label.length > 1 ? 'mod' : 'alpha'] = item;
    out.push({ x, row, w, label, look });
    x += w;
  }
  return out;
}

const each = (labels: string): [string][] => [...labels].map((c) => [c]);
const named = (...labels: string[]): [string, number, 'mod'][] => labels.map((l) => [l, 1, 'mod']);

const KEYS: Spec[] = [
  ...line(0, [['esc', 1, 'accent'], 1, ...named('F1', 'F2', 'F3', 'F4'), 0.5, ...named('F5', 'F6', 'F7', 'F8'), 0.5, ...named('F9', 'F10', 'F11', 'F12'), 0.25, ...named('prt', 'scr', 'pse')]),
  ...line(1, [...each('`1234567890-='), ['backspace', 2], 0.25, ...named('ins', 'home', 'pg up')]),
  ...line(2, [['tab', 1.5], ...each('QWERTYUIOP[]'), ['\\', 1.5], 0.25, ...named('del', 'end', 'pg dn')]),
  ...line(3, [['caps lock', 1.75], ...each("ASDFGHJKL;'"), ['enter', 2.25]]),
  ...line(4, [['shift', 2.25], ...each('ZXCVBNM,./'), ['shift', 2.75], 1.25, ['↑', 1, 'accent']]),
  ...line(5, [['ctrl', 1.25], ['win', 1.25], ['alt', 1.25], ['Press any key', 6.25, 'space'], ['Take a typing test ↵', 5, 'test'], 0.25, ['←', 1, 'accent'], ['↓', 1, 'accent'], ['→', 1, 'accent']]),
];

const WIDTH = 18.25;
const ROW_GAP = 0.25; // under the F keys
const DEPTH = 6 + ROW_GAP;
const BEZEL = 0.35;
const BAR = 0.8; // the strip above the F keys, with the little screen
const KEY_HEIGHT = 0.6;
const RIM = 0.32; // how far the case wall stands above the plate
const TILT = THREE.MathUtils.degToRad(5); // the wedge case's typing angle: the back sits higher
const DESK = -1.0; // where the wedge's flat underside meets the desk, once tilted
const TRAVEL = 0.2;
const KEY_LIFT = 0.16; // where the keycaps sit: up near the rim, so they pop out of a shallow well

const ORANGE = 'orange';
const LOOKS: Record<Spec['look'], { cap: string; legend: string }> = {
  // 60-30-10: charcoal keys lead, the silver case supports, orange is the one loud colour.
  // The silver palette: deep charcoal #1B1B1B, cool silver #C0C5CE, bright silver #E5E7EB.
  // ORANGE is replaced by the app's --accent when the board is built, so the two always match.
  alpha: { cap: '#222222', legend: '#e5e7eb' }, // a deep neutral black, like black PBT
  mod: { cap: '#1a1a1a', legend: '#c0c5ce' },
  accent: { cap: ORANGE, legend: '#ffffff' },
  space: { cap: '#222222', legend: '#e5e7eb' },
  test: { cap: ORANGE, legend: '#ffffff' },
};

function roundedRect(w: number, d: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -d / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + d - r);
  s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
  s.lineTo(x + r, y + d);
  s.quadraticCurveTo(x, y + d, x, y + d - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** What the polished silver reflects: a dark photo studio with big soft-box lights and a glossy
    grey floor, so the metal shows hard bright highlights against near-black, like a product shot. */
function chromeRoom(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const c = canvas.getContext('2d')!;
  // Across: 256 is behind the board (what its top reflects), 768 is in front (what the front
  // faces reflect), 0 and 512 are the sides. Down: the middle line is the horizon.
  const sky = c.createLinearGradient(0, 0, 0, 512);
  for (const [at, color] of [[0, '#2e3035'], [0.42, '#16171a'], [0.5, '#f2f3f5'], [0.56, '#b4b8bf'], [0.8, '#8a8e95'], [1, '#4a4d52']] as const) {
    sky.addColorStop(at, color);
  }
  c.fillStyle = sky;
  c.fillRect(0, 0, 1024, 512);
  c.filter = 'blur(14px)';
  // the big key light behind and above: the top of the case
  c.fillStyle = '#ffffff';
  c.fillRect(150, 40, 230, 150);
  // a dark gap through it, so the top shows a band of shade like a real studio shot
  c.fillStyle = '#1a1b1e';
  c.fillRect(150, 112, 230, 18);
  // a low strip in front: the front faces
  c.fillStyle = 'rgba(255, 255, 255, 0.9)';
  c.fillRect(640, 280, 260, 150);
  // tall strips at the sides
  c.fillStyle = 'rgba(255, 255, 255, 0.45)';
  c.fillRect(470, 120, 80, 200);
  c.fillRect(0, 120, 50, 200);
  c.fillRect(980, 120, 44, 200);
  c.filter = 'none';
  const map = new THREE.CanvasTexture(canvas);
  map.mapping = THREE.EquirectangularReflectionMapping;
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

/** Brushed aluminium: fine streaks running along the board. */
function brushed(): THREE.Texture {
  const n = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const c = canvas.getContext('2d')!;
  for (let y = 0; y < n; y++) {
    const v = 170 + Math.random() * 85;
    c.fillStyle = `rgb(${v}, ${v}, ${v})`;
    c.fillRect(0, y, n, 1);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(0.3, 3);
  return map;
}

/** The weight under the front lip: machined in overlapping fish-scale arcs. */
function scales(): THREE.Texture {
  const n = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#d6d9de';
  c.fillRect(0, 0, n, n);
  c.lineWidth = 1.6;
  const r = n / 4;
  for (let row = -1; row < 5; row++) {
    for (let col = -1; col < 5; col++) {
      const cx = col * (n / 4) + (row % 2 ? n / 8 : 0);
      const cy = row * (n / 8);
      for (let k = r; k > 2; k -= 5) {
        c.strokeStyle = k % 10 < 5 ? '#8e939b' : '#f4f5f7';
        c.beginPath();
        c.arc(cx, cy, k, 0, Math.PI);
        c.stroke();
      }
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1.4, 4);
  return map;
}

/** A broad diagonal sweep of light and shade across the case, as a big studio light gives. */
function sweep(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const c = canvas.getContext('2d')!;
  const g = c.createLinearGradient(0, 128, 512, 0);
  for (const [at, color] of [[0, '#c3c6cb'], [0.3, '#ffffff'], [0.45, '#f6f7f8'], [0.7, '#cdd0d4'], [1, '#e2e4e7']] as const) g.addColorStop(at, color);
  c.fillStyle = g;
  c.fillRect(0, 0, 512, 128);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  // the case's UVs run about ±4.8 across and ±2 deep; fit the sweep to that
  map.repeat.set(0.1, 0.22);
  map.offset.set(0.5, 0.5);
  return map;
}

/** A rounded block standing on y = 0, `height` tall, its top narrower than its foot by `taper` a side. */
function block(w: number, d: number, height: number, radius: number, bevel: number, taper = 0): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(roundedRect(w - 2 * bevel, d - 2 * bevel, radius), {
    depth: height - 2 * bevel,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 5,
  });
  g.translate(0, 0, bevel);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = taper * (p.getZ(i) / height);
    p.setX(i, p.getX(i) * (1 - (2 * t) / w));
    p.setY(i, p.getY(i) * (1 - (2 * t) / d));
  }
  g.rotateX(-Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

// Lettering in the style of a modern GMK-like set: a bold grotesque, set in the top-left corner
// of the key; number and symbol keys show both characters stacked; modifiers are Title Case with
// a small icon, sitting left and centred top to bottom; navigation keys are centred.
const SHIFTED: Record<string, string> = {
  '`': '~', '1': '!', '2': '@', '3': '#', '4': '$', '5': '%', '6': '^', '7': '&', '8': '*', '9': '(', '0': ')',
  '-': '_', '=': '+', '[': '{', ']': '}', '\\': '|', ';': ':', "'": '"', ',': '<', '.': '>', '/': '?',
};
const MODS: Record<string, [string, string?]> = {
  esc: ['Esc'], tab: ['Tab', '⇥'], 'caps lock': ['Caps Lock'], shift: ['Shift', '⇧'], enter: ['Enter', '↵'],
  backspace: ['Backspace', '←'], ctrl: ['Ctrl'], win: ['Win'], alt: ['Alt'],
};
const NAV: Record<string, string> = {
  ins: 'Ins', home: 'Home', 'pg up': 'PgUp', del: 'Delete', end: 'End', 'pg dn': 'PgDn', prt: 'PrtSc', scr: 'ScrLk', pse: 'Pause',
};
const FONT = "'Inter Variable', 'Helvetica Neue', Arial, sans-serif";
const ARROWS: Record<string, number> = { '→': 0, '↓': Math.PI / 2, '←': Math.PI, '↑': -Math.PI / 2 };

type Icon = '⇥' | '⇧' | '↵' | '←';
/** Key icons drawn as bold strokes, so they match each other better than font glyphs do.
    Draws in a box `s` wide with its left edge at x, centred on y; returns the width used. */
function icon(c: CanvasRenderingContext2D, kind: Icon | keyof typeof ARROWS, x: number, y: number, s: number): number {
  c.save();
  c.strokeStyle = c.fillStyle;
  c.lineWidth = s * 0.14;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  const head = s * 0.32;
  const arrow = (x0: number, y0: number, x1: number, y1: number) => {
    const a = Math.atan2(y1 - y0, x1 - x0);
    c.beginPath();
    c.moveTo(x0, y0);
    c.lineTo(x1, y1);
    c.moveTo(x1 - head * Math.cos(a - 0.7), y1 - head * Math.sin(a - 0.7));
    c.lineTo(x1, y1);
    c.lineTo(x1 - head * Math.cos(a + 0.7), y1 - head * Math.sin(a + 0.7));
    c.stroke();
  };
  if (kind in ARROWS && kind !== '←') {
    const a = ARROWS[kind];
    const cx = x + s / 2;
    arrow(cx - (Math.cos(a) * s) / 2, y - (Math.sin(a) * s) / 2, cx + (Math.cos(a) * s) / 2, y + (Math.sin(a) * s) / 2);
  } else if (kind === '←') {
    arrow(x + s, y, x, y);
  } else if (kind === '⇥') {
    arrow(x, y, x + s * 0.85, y);
    c.beginPath();
    c.moveTo(x + s, y - s * 0.35);
    c.lineTo(x + s, y + s * 0.35);
    c.stroke();
  } else if (kind === '↵') {
    c.beginPath();
    c.moveTo(x + s, y - s * 0.45);
    c.lineTo(x + s, y + s * 0.1);
    c.stroke();
    arrow(x + s, y + s * 0.1, x, y + s * 0.1);
  } else if (kind === '⇧') {
    const w = s * 0.5;
    c.lineWidth = s * 0.11;
    c.beginPath();
    c.moveTo(x + s / 2, y - s * 0.5);
    c.lineTo(x + s, y);
    c.lineTo(x + s / 2 + w * 0.42, y);
    c.lineTo(x + s / 2 + w * 0.42, y + s * 0.45);
    c.lineTo(x + s / 2 - w * 0.42, y + s * 0.45);
    c.lineTo(x + s / 2 - w * 0.42, y);
    c.lineTo(x, y);
    c.closePath();
    c.stroke();
  }
  c.restore();
  return s;
}

/** Lettering for the top of a key, drawn flat and laid over it (on the model's curved sheet if there is one). */
function legend(text: string, w: number, d: number, color: string, look: Spec['look'] | 'name', sheet?: THREE.BufferGeometry): THREE.Mesh {
  const px = 256; // per key width
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * px);
  canvas.height = Math.round(d * px);
  const c = canvas.getContext('2d')!;
  c.fillStyle = color;
  const u = (n: number) => n * px; // key units to pixels
  // where the flat of the key top starts inside this sheet, plus a margin
  const left = u(0.11);
  const top = u(0.1);
  const font = (size: number, weight = 700) => (c.font = `${weight} ${u(size)}px ${FONT}`);
  const room = canvas.width - left * 2;

  if (look === 'test' || look === 'space') {
    // the two big buttons keep their centred call to action
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    font(0.17);
    c.fillText(text, canvas.width / 2, canvas.height / 2, canvas.width * 0.92);
  } else if (text in MODS) {
    const [name, mark] = MODS[text];
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    font(0.13);
    let x = left;
    if (mark) x += icon(c, mark as Icon, x, canvas.height / 2, u(0.13)) + u(0.05);
    c.fillText(name, x, canvas.height / 2, room - (x - left));
  } else if (text in NAV || /^F\d+$/.test(text)) {
    const name = NAV[text] ?? text;
    c.textAlign = /^F/.test(text) ? 'left' : 'center';
    c.textBaseline = 'middle';
    font(/^F/.test(text) ? 0.13 : 0.11);
    c.fillText(name, /^F/.test(text) ? left : canvas.width / 2, canvas.height / 2, room);
  } else if (text in SHIFTED) {
    // shifted character above, the plain one below
    c.textAlign = 'left';
    c.textBaseline = 'top';
    font(0.19);
    c.fillText(SHIFTED[text], left, top);
    c.fillText(text, left, top + u(0.24));
  } else if (text.length === 1 && /[A-Z0-9]/.test(text)) {
    c.textAlign = 'left';
    c.textBaseline = 'top';
    font(0.25);
    c.fillText(text, left, top);
  } else if (text in ARROWS) {
    icon(c, text, canvas.width / 2 - u(0.11), canvas.height / 2, u(0.22));
  } else {
    // anything else: centred
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    font(text.length === 1 ? 0.24 : 0.13);
    c.fillText(text, canvas.width / 2, canvas.height / 2, room);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  map.flipY = !sheet; // the model's sheets are mapped the glTF way up
  const mesh = new THREE.Mesh(sheet ? sheet.clone() : new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }));
  if (!sheet) mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

interface Cap {
  spec: Spec;
  group: THREE.Group;
  material: THREE.MeshStandardMaterial;
  text: THREE.Mesh | null;
  /** When it was last pressed, in ms. */
  at: number;
  lit: boolean;
}

export interface KeyboardScene {
  /** Put lettering on the two button keys and the space bar, or leave them blank on small screens. */
  setLabels(on: boolean, spaceHint: boolean): void;
  highlight(way: Way, on: boolean): void;
  press(way: Way): void;
  dispose(): void;
}

interface Options {
  still: boolean;
  /** What the board types when it arrives: the page's headline and the line under it. */
  text: string;
  /** Characters of `text` typed so far. */
  onType: (count: number) => void;
  onLayout: (boxes: Record<Way, Box>) => void;
  /** The Blender shapes; without them the board is built from plain blocks. */
  model?: Model;
}

export function createKeyboard(canvas: HTMLCanvasElement, opts: Options): KeyboardScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.NeutralToneMapping; // keeps the colours flat and true
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const orange = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#b04a0b';
  // the orange keycaps: a vivid safety orange, like orange PBT (the rest of the page keeps --accent)
  const burnt = '#ee5f00';
  const capOf = (spec: Spec) => (LOOKS[spec.look].cap === ORANGE ? burnt : LOOKS[spec.look].cap);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const env = pmrem.fromScene(room, 0.04);
  scene.environment = env.texture;
  // less fill light, so the sun's shadows read: keys shade their neighbours, sides fall dark
  scene.environmentIntensity = 0.45;

  // A low sun from the back left, like late light through a window: every key throws a short
  // shadow down and to the right, and the case throws one across the desk.
  const sun = new THREE.DirectionalLight('#fffaf2', 2.8);
  sun.position.set(-9, 13, -5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 11, bottom: -11, near: 1, far: 60 });
  sun.shadow.radius = 3;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  const rim = new THREE.DirectionalLight('#ffffff', 0.5);
  rim.position.set(9, 4, -8);
  // soft sky fill from above, so the silver stays light where the sun doesn't reach
  const sky = new THREE.HemisphereLight('#ffffff', '#6b6f76', 0.9);
  scene.add(sun, rim, sky);

  const board = new THREE.Group();
  scene.add(board);

  // ---- the case: a wedge of satin anodized aluminium, low at the front and tall at the back,
  // with flat crisp faces, softened edges, a diamond-cut edge into the key well and a thin
  // copper-orange strip along the back
  const { model } = opts;
  const caseW = WIDTH + BEZEL * 2;
  const caseD = DEPTH + BEZEL * 2 + BAR;
  const chrome = chromeRoom();
  const blasted = grain(225, 255);
  const pbt = grain(205, 255);
  // anodized: smooth and satin, so the light rolls across each face as a soft gradient
  const lines = brushed();
  const weight = scales();
  const light = sweep();
  // polished, brushed silver: sharp studio reflections, streaks along the board, a sweep of light
  // One satin silver for the whole case (top and walls alike), so it reads as a single block
  // of metal: soft reflections and a gentle sweep of light, never a mirror.
  const metal = new THREE.MeshPhysicalMaterial({
    color: '#dcdfe3',
    map: light,
    metalness: 0.3,
    roughness: 0.42,
    roughnessMap: lines,
    envMap: chrome,
    envMapIntensity: 0.75,
  });
  const wall = model?.has('case_body') ? RIM : 0;
  if (wall) {
    const finishes: [string, THREE.Material][] = [
      ['case_body', metal],
      // the cut edges: just a little brighter than the faces either side
      ['case_chamfer', new THREE.MeshPhysicalMaterial({ color: '#eef0f2', metalness: 0.4, roughness: 0.25, envMap: chrome, envMapIntensity: 0.9 })],
      ['case_edge', new THREE.MeshPhysicalMaterial({ color: '#eef0f2', metalness: 0.4, roughness: 0.28, envMap: chrome, envMapIntensity: 0.9 })],
      // the walls: satin rather than mirror, with baked shading (darker towards the desk and on
      // the ends), so the case reads as one solid block instead of glass
      ['case_side', new THREE.MeshPhysicalMaterial({ color: '#dcdfe3', metalness: 0.3, roughness: 0.42, envMap: chrome, envMapIntensity: 0.75, vertexColors: true })],
      ['case_weight', new THREE.MeshPhysicalMaterial({ color: '#ffffff', map: weight, metalness: 1, roughness: 0.3, envMap: chrome, envMapIntensity: 1.2 })],
      // inside the well: in the shadow of the rim and the keys, so dark, not a bright mirror
      ['case_well', new THREE.MeshStandardMaterial({ color: '#2a2c30', metalness: 0.4, roughness: 0.7, envMap: chrome, envMapIntensity: 0.25 })],
    ];
    for (const [name, material] of finishes) {
      const shape = model!.get(name);
      if (!shape) continue;
      const piece = new THREE.Mesh(shape, material);
      piece.receiveShadow = true;
      piece.castShadow = true;
      board.add(piece);
    }
  } else {
    const shell = new THREE.Mesh(block(caseW, caseD, 0.8, 0.35, 0.09), metal);
    shell.position.y = -0.8;
    shell.receiveShadow = true;
    board.add(shell);
  }
  const plate = new THREE.Mesh(
    block(WIDTH + 0.22, DEPTH + 0.22, 0.04, 0.14, 0.01),
    // the plate under the keys: dark, so the gaps between keycaps read as shadow and the keys
    // seem to rise straight out of the case
    new THREE.MeshStandardMaterial({ color: '#1c1d20', roughness: 0.85, metalness: 0.2, envMap: chrome, envMapIntensity: 0.2 }),
  );
  plate.position.set(0, -0.06, BAR / 2); // deep enough for a pressed key to travel
  plate.receiveShadow = true;
  board.add(plate);
  if (wall) {
    board.rotation.x = TILT;
    const strip = new THREE.Mesh(
      block(caseW - 1.2, 0.07, 0.014, 0.03, 0.005),
      new THREE.MeshStandardMaterial({ color: orange, metalness: 0.7, roughness: 0.35, envMap: chrome, envMapIntensity: 0.8 }),
    );
    strip.position.set(0, RIM - 0.004, -caseD / 2 + 0.13);
    board.add(strip);
  }

  const barZ = -caseD / 2 + BEZEL / 2 + BAR / 2;
  // A little screen set into the top, like the ones on modern boards, showing a typing speed.
  const SCREEN = { w: 2.3, d: 0.6 };
  const screenX = WIDTH / 2 - SCREEN.w / 2 - 0.05;
  const frameMesh = new THREE.Mesh(
    block(SCREEN.w + 0.12, SCREEN.d + 0.12, 0.03, 0.08, 0.01),
    new THREE.MeshPhysicalMaterial({ color: '#0d0e10', roughness: 0.35, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08 }),
  );
  frameMesh.position.set(screenX, wall, barZ);
  const lcd = document.createElement('canvas');
  lcd.width = 512;
  lcd.height = Math.round((512 * SCREEN.d) / SCREEN.w);
  const lcdMap = new THREE.CanvasTexture(lcd);
  lcdMap.colorSpace = THREE.SRGBColorSpace;
  lcdMap.anisotropy = 8;
  // glass: black and glossy, lit from behind by the display
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(SCREEN.w, SCREEN.d),
    new THREE.MeshStandardMaterial({ color: '#000000', roughness: 0.12, metalness: 0, emissive: '#ffffff', emissiveMap: lcdMap, emissiveIntensity: 1.1 }),
  );
  glass.rotation.x = -Math.PI / 2;
  glass.position.set(screenX, wall + 0.032, barZ);
  const led = new THREE.Mesh(new THREE.CircleGeometry(0.07, 24), new THREE.MeshBasicMaterial({ color: orange, toneMapped: false }));
  led.rotation.x = -Math.PI / 2;
  led.position.set(screenX - SCREEN.w / 2 - 0.35, wall + 0.004, barZ);
  board.add(frameMesh, glass, led);
  const history: number[] = [];
  const showWpm = (wpm: number) => {
    history.push(wpm);
    if (history.length > 24) history.shift();
    const c = lcd.getContext('2d')!;
    const { width: W, height: H } = lcd;
    c.fillStyle = '#050607';
    c.fillRect(0, 0, W, H);
    c.textBaseline = 'alphabetic';
    c.fillStyle = '#8b909b';
    c.font = "600 26px 'JetBrains Mono Variable', ui-monospace, monospace";
    c.fillText('WPM', 26, 44);
    c.fillStyle = orange;
    c.shadowColor = orange;
    c.shadowBlur = 14;
    c.font = "700 74px 'JetBrains Mono Variable', ui-monospace, monospace";
    c.fillText(String(Math.round(wpm)).padStart(3, ' '), 18, H - 22);
    c.shadowBlur = 0;
    // a small speed graph on the right
    const gx = W * 0.5;
    const gw = W - gx - 24;
    const bw = gw / 24;
    history.forEach((v, i) => {
      const h = Math.max(3, (v / 160) * (H - 40));
      c.fillStyle = i === history.length - 1 ? orange : '#3a3d42';
      c.fillRect(gx + i * bw, H - 20 - h, bw - 3, h);
    });
    lcdMap.needsUpdate = true;
  };
  let wpm = 0;
  let nextWpm = 0;
  showWpm(opts.still ? 124 : 0);

  // A soft shadow on the desk, falling towards the viewer, so the white board stands off the cream.
  const spread = 4; // room around the case for the shadow to fade out
  const desk = document.createElement('canvas');
  const px = 32; // per key width
  desk.width = (caseW + spread * 2) * px;
  desk.height = (caseD + spread * 2) * px;
  const ink = desk.getContext('2d')!;
  // The shape is drawn off the canvas, leaving only its shadow on it.
  const away = desk.width * 2;
  ink.shadowOffsetX = away;
  ink.fillStyle = '#000';
  for (const [blur, alpha, drop] of [[1.5, 0.32, 0.8], [0.5, 0.3, 0.35]]) {
    ink.shadowBlur = blur * px;
    ink.shadowColor = `rgba(22, 28, 48, ${alpha})`;
    ink.beginPath();
    ink.roundRect((spread + 0.2) * px - away, (spread + drop) * px, (caseW - 0.4) * px, (caseD - 0.3) * px, 0.5 * px);
    ink.fill();
  }
  const shade = new THREE.Mesh(
    new THREE.PlaneGeometry(caseW + spread * 2, caseD + spread * 2),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(desk), transparent: true, depthWrite: false, toneMapped: false }),
  );
  shade.rotation.x = -Math.PI / 2;
  // the shadow lies on the desk, not on the tilted board
  if (wall) {
    shade.position.y = DESK - 0.01;
    scene.add(shade);
    // the desk itself is invisible; it only catches the sun's shadow of the board
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 50), new THREE.ShadowMaterial({ color: '#1b1e26', opacity: 0.3 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = DESK - 0.005;
    ground.receiveShadow = true;
    scene.add(ground);
  } else {
    shade.position.y = -0.82;
    board.add(shade);
  }

  // ---- the keys
  const blocks = new Map<number, THREE.BufferGeometry>();
  const caps: Cap[] = KEYS.map((spec) => {
    let shape = model?.get(part('cap', spec.row, spec.w)) ?? blocks.get(spec.w);
    if (!shape) blocks.set(spec.w, (shape = block(spec.w - 0.1, 0.9, KEY_HEIGHT, 0.1, 0.05, 0.07)));
    // Dry, grainy PBT plastic: no gloss, a fine speckle, and a soft sheen where the light grazes it.
    const material = new THREE.MeshPhysicalMaterial({
      color: capOf(spec),
      roughness: 1,
      roughnessMap: pbt,
      bumpMap: pbt,
      bumpScale: 0.4,
      metalness: 0,
      envMapIntensity: 0.35,
      sheen: 0.12,
      sheenRoughness: 0.9,
      sheenColor: new THREE.Color('#ffffff'),
      emissive: '#ffffff',
      emissiveIntensity: 0,
      // the model carries baked shading: walls darken towards the foot, where the keys crowd
      vertexColors: shape.getAttribute('color') !== undefined,
    });
    const body = new THREE.Mesh(shape, material);
    body.castShadow = true;
    body.receiveShadow = true;
    const group = new THREE.Group();
    group.position.set(-WIDTH / 2 + spec.x + spec.w / 2, KEY_LIFT, -DEPTH / 2 + BAR / 2 + spec.row + (spec.row ? ROW_GAP : 0) + 0.5);
    group.add(body);
    board.add(group);
    return { spec, group, material, text: null, at: -1e9, lit: false };
  });

  const write = (cap: Cap) => {
    const { spec } = cap;
    const sheet = model?.get(part('top', spec.row, spec.w));
    const text = legend(spec.label, spec.w - 0.3, 0.68, LOOKS[spec.look].legend, spec.look, sheet);
    if (!sheet) text.position.y = KEY_HEIGHT + 0.004;
    cap.group.add(text);
    cap.text = text;
  };
  const erase = (cap: Cap) => {
    if (!cap.text) return;
    cap.group.remove(cap.text);
    const m = cap.text.material as THREE.MeshBasicMaterial;
    m.map?.dispose();
    m.dispose();
    cap.text.geometry.dispose();
    cap.text = null;
  };
  let labels = { on: true, hint: true };
  const letter = () => {
    for (const cap of caps) {
      erase(cap);
      const { look } = cap.spec;
      if (look === 'space' ? labels.on && labels.hint : look === 'test' ? labels.on : true) write(cap);
    }
  };

  // ---- the camera: looking down at the desk, far enough back to fit the whole board
  const camera = new THREE.PerspectiveCamera(13, 1, 1, 400); // a long lens, so lettering near the edges doesn't lean
  const towards = new THREE.Vector3(0, Math.sin(1.1), Math.cos(1.1)); // about 63° down: nearly head on, depth from the shadows
  board.updateMatrixWorld();
  const corners = [-1, 1].flatMap((x) => [-1.4, 0.7].flatMap((y) => [-1, 1].map((z) => new THREE.Vector3((x * caseW) / 2, y, (z * caseD) / 2).applyMatrix4(board.matrixWorld))));
  let size = { w: 1, h: 1 };

  const place = (distance: number) => {
    camera.position.copy(towards).multiplyScalar(distance);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
  };
  const frame = () => {
    size = { w: canvas.clientWidth || 1, h: canvas.clientHeight || 1 };
    renderer.setSize(size.w, size.h, false);
    camera.aspect = size.w / size.h;
    camera.clearViewOffset();
    camera.updateProjectionMatrix();
    let distance = 110;
    let span = { x: 1, top: 0, bottom: 0 };
    for (let i = 0; i < 6; i++) {
      place(distance);
      const pts = corners.map((c) => c.clone().project(camera));
      span = { x: Math.max(...pts.map((p) => Math.abs(p.x))), top: Math.max(...pts.map((p) => p.y)), bottom: Math.min(...pts.map((p) => p.y)) };
      distance *= Math.max(span.x / 0.92, (span.top - span.bottom) / 1.7); // leaving room for the shadow
    }
    place(distance);
    // Sit the board nearer the top of the space than the bottom, close to the headline.
    const top = 1 - Math.max(0.05, (2 - (span.top - span.bottom)) * 0.3);
    camera.setViewOffset(size.w, size.h, 0, ((top - span.top) * size.h) / 2, size.w, size.h);
  };

  const boxOf = (cap: Cap): Box => {
    const hw = cap.spec.w / 2 - 0.08;
    const pts = [-hw, hw].flatMap((x) => [-0.42, 0.42].map((z) => new THREE.Vector3(x, KEY_HEIGHT, z).add(cap.group.position).applyMatrix4(board.matrixWorld).project(camera)));
    const xs = pts.map((p) => ((p.x + 1) / 2) * size.w);
    const ys = pts.map((p) => ((1 - p.y) / 2) * size.h);
    return { left: Math.min(...xs), top: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
  };
  const way = (w: Way) => caps.find((c) => c.spec.look === w)!;
  const report = () => {
    board.updateMatrixWorld();
    opts.onLayout({ test: boxOf(way('test')) });
  };

  // ---- movement: keys going down and up. First they type the page's words out, very fast,
  // then they carry on tapping away at random.
  const keyFor = new Map(caps.filter((c) => c.spec.look === 'alpha').map((c) => [c.spec.label.toLowerCase(), c]));
  const letters = caps.filter((c) => c.spec.look === 'alpha' && /^[A-Z0-9]$/.test(c.spec.label)); // just letters and numbers
  const glow = new THREE.Color(burnt);
  let count = 0;
  let raf = 0;
  let next = 0;
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    if (!opts.still) {
      next ||= now + 250;
      // Faster than one key a frame at times, so catch up rather than fall behind.
      const before = count;
      while (now >= next && count < opts.text.length) {
        const key = keyFor.get(opts.text[count++].toLowerCase());
        if (key) key.at = now;
        next += 18 + Math.random() * 20;
      }
      if (count !== before) opts.onType(count);
      // the screen: speed climbs while the headline is typed, then hovers around 125
      if (now >= nextWpm) {
        const goal = count < opts.text.length ? 140 : 118 + Math.random() * 16;
        wpm += (goal - wpm) * (count < opts.text.length ? 0.35 : 0.5);
        showWpm(wpm);
        nextWpm = now + 450;
      }
      else if (count === opts.text.length && now >= next) {
        letters[Math.floor(Math.random() * letters.length)].at = now;
        next = now + 120 + Math.random() * 260;
      }
      // after a pause (a hidden tab), don't machine-gun to make up for it
      if (now - next > 500) next = now;
    }
    for (const cap of caps) {
      const t = now - cap.at;
      // Down in 70ms, held a moment, back up.
      const down = t < 70 ? t / 70 : t < 190 ? 1 : t < 360 ? 1 - (t - 190) / 170 : 0;
      cap.group.position.y = KEY_LIFT - TRAVEL * Math.max(0, down);
      cap.material.color.set(capOf(cap.spec)).lerp(glow, Math.max(0, down) * (cap.spec.look === 'space' ? 0.3 : 0.85));
      cap.material.emissiveIntensity = cap.lit ? 0.12 : 0;
    }
    renderer.render(scene, camera);
  };

  const resize = () => {
    frame();
    report();
    renderer.render(scene, camera);
  };
  const watcher = new ResizeObserver(resize);
  let gone = false;
  // The lettering needs the app's font to be in first.
  document.fonts.load("600 40px 'Inter Variable'").finally(() => {
    if (gone) return;
    letter();
    resize();
    watcher.observe(canvas);
    raf = requestAnimationFrame(tick);
  });

  return {
    setLabels(on, hint) {
      labels = { on, hint };
      letter();
    },
    highlight(w, on) {
      way(w).lit = on;
    },
    press(w) {
      way(w).at = performance.now();
    },
    dispose() {
      gone = true;
      cancelAnimationFrame(raf);
      watcher.disconnect();
      caps.forEach(erase);
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          const m = o.material as THREE.MeshBasicMaterial;
          m.map?.dispose();
          m.dispose();
        }
      });
      env.dispose();
      chrome.dispose();
      blasted.dispose();
      lines.dispose();
      weight.dispose();
      light.dispose();
      lcdMap.dispose();
      pbt.dispose();
      pmrem.dispose();
      room.dispose();
      renderer.dispose();
    },
  };
}
