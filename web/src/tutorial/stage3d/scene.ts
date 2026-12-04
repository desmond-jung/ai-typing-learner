// The stage: keyboard, ghost hands, reach arcs, light and camera. It draws what it's told and
// decides nothing. Everything here moves in one animation loop, outside React.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { BoardStyle, FingerId, KeyId, LayoutId } from '../contracts';
import { FINGER_COLOR, FINGERS, handOf, HOME_KEYS } from '../content/finger-map';
import { GhostHand } from './hands';
import { Keyboard3D, U } from './keyboard';
import { keyboardFor, type Os } from './layouts';

export interface Move {
  key: KeyId;
  finger: FingerId;
  /** Another finger holding a key down meanwhile (Shift). */
  hold?: { key: KeyId; finger: FingerId };
}
export type Flash = 'ok' | 'key' | 'finger';

const PRESS = 0.0012;
const REST_GAP = 0.0052; // from a fingertip's end joint to the key under it
const OPACITY = 0.62;
/** One move at normal speed, in seconds: out, down, hold, up, back, pause. */
const T = { out: 0.4, down: 0.1, hold: 0.14, up: 0.1, back: 0.34, rest: 0.3 };
const TOTAL = Object.values(T).reduce((a, b) => a + b);
const TILT = (15 * Math.PI) / 180;
const MAX_POLAR = (35 * Math.PI) / 180;
const FLASH: Record<Flash, string> = { ok: '#35b765', key: '#f0a020', finger: '#e23a50' };
const ease = (x: number) => x * x * (3 - 2 * x);
const near = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export class StageScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(28, 1, 0.05, 5);
  private keyboard: Keyboard3D | null = null;
  private hands: GhostHand[] = [];
  private home: Partial<Record<FingerId, THREE.Vector3>> = {};
  private scale = { left: 1, right: 1 };
  private arc: THREE.Mesh | null = null;
  private arcFor = '';
  private raf = 0;
  private last = 0;
  private time = 0;
  private gone = false;
  private still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // what it's been told
  private moves: Move[] = [];
  private loop = false;
  private clock = 0;
  private speed = 1;
  private onMove: ((i: number) => void) | null = null;
  private onEnd: (() => void) | null = null;
  private told = -1;
  private arcs = false;
  private target: { key: KeyId; finger: FingerId; hold?: KeyId } | null = null;
  private known = new Set<KeyId>();
  private owner: (k: KeyId) => FingerId = () => 'L-index';
  private ghost = 1;
  private ghostNow = 0;
  private flashes = new Map<KeyId, { colour: THREE.Color; until: number }>();
  private down = new Map<KeyId, number>();
  private pressed = new Map<KeyId, number>();
  private colours = new Map<KeyId, THREE.Color>();
  // camera
  private free = false;
  private polar = TILT;
  private turn = 0;
  private drag: { x: number; y: number } | null = null;

  /** Throws if the browser can't do WebGL; the caller shows the flat keyboard instead. */
  constructor(private el: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    el.append(this.renderer.domElement);

    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.62;
    pm.dispose();
    const sun = new THREE.DirectionalLight('#fff4e4', 2.1);
    sun.position.set(-0.22, 0.6, -0.12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.radius = 5;
    sun.shadow.bias = -0.0002;
    sun.shadow.normalBias = 0.0006;
    const sc = sun.shadow.camera;
    [sc.left, sc.right, sc.top, sc.bottom, sc.near, sc.far] = [-0.32, 0.36, 0.22, -0.22, 0.2, 1.1];
    this.scene.add(sun);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), new THREE.ShadowMaterial({ opacity: 0.2, color: '#3a2a18' }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.0115;
    ground.receiveShadow = true;
    this.scene.add(ground);

    const ro = new ResizeObserver(() => this.resize());
    ro.observe(el);
    this.stop.push(() => ro.disconnect());
    const on = <K extends keyof HTMLElementEventMap>(k: K, f: (e: HTMLElementEventMap[K]) => void) => {
      el.addEventListener(k, f);
      this.stop.push(() => el.removeEventListener(k, f));
    };
    on('pointerdown', (e) => {
      if (!this.free) return;
      this.drag = { x: e.clientX, y: e.clientY };
      el.setPointerCapture(e.pointerId);
    });
    on('pointermove', (e) => {
      if (!this.drag) return;
      this.turn = Math.max(-0.6, Math.min(0.6, this.turn - (e.clientX - this.drag.x) * 0.005));
      this.polar = Math.max(0, Math.min(MAX_POLAR, this.polar - (e.clientY - this.drag.y) * 0.005));
      this.drag = { x: e.clientX, y: e.clientY };
    });
    on('pointerup', () => (this.drag = null));
    on('pointercancel', () => (this.drag = null));

    Promise.all([GhostHand.load('left'), GhostHand.load('right')]).then(
      (hands) => {
        if (this.gone) return hands.forEach((h) => h.dispose());
        this.hands = hands;
        hands.forEach((h) => this.scene.add(h.group));
        this.seat();
        this.el.dataset.ready = 'true';
      },
      (e) => console.error('The guide hands did not load', e),
    );
    this.resize();
    this.raf = requestAnimationFrame(this.frame);
  }
  private stop: (() => void)[] = [];

  // ---------- told by the UI ----------
  setKeyboard(layout: LayoutId, os: Os, look: BoardStyle | null = null) {
    if (this.keyboard) {
      this.scene.remove(this.keyboard.group);
      this.keyboard.dispose();
    }
    this.keyboard = new Keyboard3D(keyboardFor(layout, os), look);
    this.scene.add(this.keyboard.group);
    this.colours.clear();
    this.pressed.clear();
    this.seat();
    this.resize();
  }
  setHandScale(left: number, right: number) {
    this.scale = { left, right };
    this.seat();
  }
  /** Which keys are taught (tinted in their finger's colour) and whose they are. */
  setKeys(known: Set<KeyId>, owner: (k: KeyId) => FingerId) {
    this.known = known;
    this.owner = owner;
  }
  setTarget(t: { key: KeyId; finger: FingerId; hold?: KeyId } | null) {
    this.target = t;
  }
  setGhost(level: number) {
    this.ghost = level;
  }
  setSpeed(s: number) {
    this.speed = s;
  }
  /** Shows these moves, one after another. `key` identifies the sequence: the same one isn't restarted. */
  play(moves: Move[], { loop = false, arcs = false, onMove, onEnd }: { loop?: boolean; arcs?: boolean; onMove?: (i: number) => void; onEnd?: () => void } = {}) {
    this.moves = moves.filter((m) => this.keyboard?.has(m.key));
    this.loop = loop;
    this.arcs = arcs;
    this.onMove = onMove ?? null;
    this.onEnd = onEnd ?? null;
    this.clock = 0;
    this.told = -1;
  }
  rest() {
    this.play([]);
  }
  /** The learner pressed a key. */
  flash(key: KeyId, how: Flash) {
    this.flashes.set(key, { colour: new THREE.Color(FLASH[how]), until: this.time + (this.still ? 0.3 : 0.16) });
  }
  keyDown(key: KeyId) {
    this.down.set(key, this.time);
  }
  keyUp(key: KeyId) {
    this.down.delete(key);
  }
  /** Let the learner turn the view. Off: it glides back. */
  setFree(on: boolean) {
    this.free = on;
    this.drag = null;
    this.el.style.cursor = on ? 'grab' : '';
  }
  /** Finger names, just behind each fingertip. */
  setLabels(on: boolean) {
    this.tags.forEach((t) => t.el.remove());
    this.tags = !on ? [] : FINGERS.map((finger) => {
      const el = document.createElement('span');
      el.className = 't-tag';
      const name = finger.slice(2);
      el.textContent = name[0].toUpperCase() + name.slice(1);
      el.style.borderBottom = `3px solid ${FINGER_COLOR[finger]}`;
      this.el.append(el);
      return { finger, el };
    });
  }
  private tags: { finger: FingerId; el: HTMLElement }[] = [];
  private placeTags() {
    const w = this.el.clientWidth;
    const h = this.el.clientHeight;
    for (const { finger, el } of this.tags) {
      const p = this.hands.find((x) => x.side === handOf(finger))?.label(finger).project(this.camera);
      if (p) el.style.transform = `translate(${((p.x + 1) / 2) * w}px, ${((1 - p.y) / 2) * h}px) translate(-50%, -50%)`;
      el.style.opacity = p && this.ghostNow > 0.4 ? '1' : '0';
    }
  }
  stats() {
    const { render } = this.renderer.info;
    return { calls: render.calls, triangles: render.triangles };
  }
  /** How far each fingertip is from where it should be, in mm. For tests. */
  error(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const h of this.hands) for (const f of FINGERS) if (handOf(f) === h.side && this.wanted[f]) out[f] = h.tipNow(f).distanceTo(this.wanted[f]!) * 1000;
    return out;
  }

  // ---------- drawing ----------
  private seat() {
    const k = this.keyboard;
    if (!k) return;
    this.home = {};
    for (const f of FINGERS) {
      const p = k.place(HOME_KEYS[f], handOf(f));
      if (p) this.home[f] = p.setY(p.y + REST_GAP);
    }
    for (const h of this.hands) {
      h.sit(this.home, this.scale[h.side]);
      h.pose(this.home, new THREE.Vector3(), 40);
    }
  }

  private resize() {
    const w = this.el.clientWidth || 800;
    const h = this.el.clientHeight || 450;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.aim();
  }
  /** The keyboard fills 80% of the width, or as much as the height allows. */
  private aim() {
    const d = this.keyboard?.def;
    const x0 = -7.5 * U;
    const x1 = ((d?.width ?? 15) - 7.5) * U;
    const z0 = ((d?.top ?? -1) - 2) * U - 0.01;
    const z1 = 2.5 * U + 0.055; // room for the backs of the hands
    const half = Math.tan((this.camera.fov * Math.PI) / 360);
    const dist = Math.max((x1 - x0) / 0.82 / (2 * half * this.camera.aspect), (z1 - z0) / 0.94 / (2 * half)) + 0.02;
    const c = new THREE.Vector3((x0 + x1) / 2, 0, (z0 + z1) / 2);
    this.camera.position.set(
      c.x + dist * Math.sin(this.polar) * Math.sin(this.turn),
      dist * Math.cos(this.polar),
      c.z + dist * Math.sin(this.polar) * Math.cos(this.turn),
    );
    this.camera.up.set(-Math.sin(this.turn), 0, -Math.cos(this.turn));
    this.camera.lookAt(c);
  }

  private wanted: Partial<Record<FingerId, THREE.Vector3>> = {};
  /** Fingertip position `p` of the way from home to a key, along an arc. */
  private along(from: THREE.Vector3, to: THREE.Vector3, p: number): THREE.Vector3 {
    const reach = Math.hypot(to.x - from.x, to.z - from.z) / U;
    const lift = reach < 0.3 ? 0.009 : to.z < from.z ? 0.014 : 0.009; // higher over the top row, lower when curling under
    return from.clone().lerp(to, p).setY(THREE.MathUtils.lerp(from.y, to.y, p) + lift * 4 * p * (1 - p) * (reach < 0.3 ? 0 : 1));
  }

  /** Where one move has its finger at time `t`, and how far it has pushed the key. */
  private step(m: Move, t: number): { at: THREE.Vector3; push: number } {
    const k = this.keyboard!;
    const from = this.home[m.finger]!;
    const to = k.place(m.key, handOf(m.finger))!;
    to.y += REST_GAP;
    const tap = from.distanceTo(to) < 0.3 * U; // a home key: up, then down
    const { out, down, hold, up, back } = T;
    if (t < out) {
      const p = ease(t / out);
      return { at: tap ? from.clone().setY(from.y + 0.011 * Math.sin((p * Math.PI) / 2)) : this.along(from, to.clone().setY(to.y + 0.005), p), push: 0 };
    }
    t -= out;
    const above = tap ? 0.011 : 0.005;
    if (t < down) {
      const y = THREE.MathUtils.lerp(above, -PRESS, ease(t / down));
      return { at: to.clone().setY(to.y + y), push: Math.max(0, -y) };
    }
    t -= down;
    if (t < hold) return { at: to.clone().setY(to.y - PRESS), push: PRESS };
    t -= hold;
    if (t < up) {
      const y = THREE.MathUtils.lerp(-PRESS, tap ? 0 : 0.005, ease(t / up));
      return { at: to.clone().setY(to.y + y), push: Math.max(0, -y) };
    }
    t -= up;
    if (tap) return { at: from.clone(), push: 0 };
    return { at: this.along(from, to.clone().setY(to.y + 0.005), 1 - ease(Math.min(1, t / back))), push: 0 };
  }

  private drawArc(m: Move | null) {
    const id = m && this.arcs ? `${m.key}${m.finger}` : '';
    if (id === this.arcFor) return;
    this.arcFor = id;
    if (this.arc) {
      this.scene.remove(this.arc);
      this.arc.geometry.dispose();
      (this.arc.material as THREE.Material).dispose();
      this.arc = null;
    }
    if (!m || !id) return;
    const from = this.home[m.finger]!;
    const to = this.keyboard!.place(m.key, handOf(m.finger))!;
    to.y += REST_GAP;
    if (from.distanceTo(to) < 0.3 * U) return;
    const path = new THREE.CatmullRomCurve3(Array.from({ length: 17 }, (_, i) => this.along(from, to, i / 16)));
    this.arc = new THREE.Mesh(new THREE.TubeGeometry(path, 32, 0.0007, 8), new THREE.MeshBasicMaterial({ color: FINGER_COLOR[m.finger], transparent: true, opacity: 0.9, depthTest: false, toneMapped: false }));
    this.arc.renderOrder = 4;
    this.scene.add(this.arc);
  }

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, (now - (this.last || now)) / 1000);
    this.last = now;
    this.time += dt;
    const k = this.keyboard;
    if (!k) return;

    // the demonstration
    let move: Move | null = null;
    let t = 0;
    if (this.moves.length) {
      this.clock += dt * this.speed;
      let i = Math.floor(this.clock / TOTAL);
      if (i >= this.moves.length) {
        if (this.loop) {
          this.clock %= TOTAL * this.moves.length;
          i = Math.floor(this.clock / TOTAL);
          this.told = -1;
        } else {
          this.moves = [];
          const end = this.onEnd;
          this.onEnd = null;
          end?.();
        }
      }
      move = this.moves[i] ?? null;
      t = this.clock - i * TOTAL;
      if (move && this.told !== i) {
        this.told = i;
        this.onMove?.(i);
      }
    }
    this.drawArc(move);
    const push = new Map<KeyId, number>();
    this.ghostNow += (this.ghost - this.ghostNow) * near(7, dt);
    if (this.hands.length) {
      const want = { ...this.home };
      if (move) {
        const s = this.step(move, t);
        want[move.finger] = s.at;
        if (this.ghostNow > 0.05) push.set(move.key, s.push);
        if (move.hold && k.has(move.hold.key)) {
          const held = t < T.out + T.down + T.hold + T.up;
          const to = k.place(move.hold.key)!;
          to.y += REST_GAP - PRESS;
          const p = held ? ease(Math.min(1, t / (T.out * 0.6))) : 1 - ease(Math.min(1, (t - T.out - T.down - T.hold - T.up) / T.back));
          want[move.hold.finger] = this.along(this.home[move.hold.finger]!, to, p);
          if (p > 0.97 && this.ghostNow > 0.05) push.set(move.hold.key, PRESS);
        }
      }
      for (const h of this.hands) {
        h.setOpacity(this.ghostNow * OPACITY);
        // The hand follows a long reach a little, as a real one does.
        const lean = new THREE.Vector3();
        for (const f of FINGERS)
          if (handOf(f) === h.side && !f.endsWith('thumb')) {
            const d = want[f]!.clone().sub(this.home[f]!).setY(0);
            const far = Math.max(0, d.length() / U - 0.5);
            lean.add(d.multiplyScalar(far > 0 ? Math.min(0.75, 0.16 * far + 0.12) * Math.min(1, far * 2) : 0));
          }
        h.pose(want, lean);
        // Still short: the hand goes the rest of the way, and the other fingers come along.
        const busy = FINGERS.filter((f) => handOf(f) === h.side && (f === move?.finger || f === move?.hold?.finger));
        for (let n = 0; n < 2 && busy.length; n++) {
          const miss = new THREE.Vector3();
          for (const f of busy) miss.add(want[f]!).sub(h.tipNow(f));
          if (miss.setY(0).length() < 0.0004) break;
          lean.add(miss);
          for (const f of FINGERS) if (handOf(f) === h.side && !busy.includes(f)) want[f] = want[f]!.clone().addScaledVector(miss, 0.85);
          h.pose(want, lean);
        }
      }
      this.wanted = want;
    }

    // keys
    for (const [key, since] of this.down) {
      if (this.time - since > 3) this.down.delete(key); // a key-up that never came
      push.set(key, PRESS);
    }
    const c = new THREE.Color();
    for (const key of k.codes) {
      const was = this.pressed.get(key) ?? 0;
      const to = push.get(key) ?? 0;
      if (was !== to) {
        const y = Math.abs(to - was) < 1e-5 ? to : was + (to - was) * near(45, dt);
        this.pressed.set(key, y);
        k.setPress(key, y);
      }
      const known = this.known.has(key);
      const own = k.ownColour(key);
      if (own) c.copy(own);
      else c.set(known ? '#f6f1e8' : '#d8d2c8');
      if (known) c.lerp(tmp.set(FINGER_COLOR[this.owner(key)]), own ? 0.4 : 0.3);
      const aimed = this.target && (this.target.key === key || this.target.hold === key);
      if (aimed) {
        const beat = this.still ? 1 : 0.7 + 0.3 * Math.sin(this.time * 2 * Math.PI * 1.2);
        c.set('#ffffff').lerp(tmp.set(FINGER_COLOR[this.target!.hold === key ? this.owner(key) : this.target!.finger]), beat);
      }
      const f = this.flashes.get(key);
      if (f) {
        if (this.time > f.until) this.flashes.delete(key);
        else c.copy(f.colour);
      }
      const cur = this.colours.get(key) ?? c.clone();
      cur.lerp(c, f ? 1 : near(12, dt));
      this.colours.set(key, cur);
      k.setColour(key, cur);
    }
    k.flush();

    if (!this.free) {
      this.polar += (TILT - this.polar) * near(5, dt);
      this.turn += (0 - this.turn) * near(5, dt);
    }
    this.aim();
    if (this.tags.length) this.placeTags();
    this.renderer.render(this.scene, this.camera);
  };

  dispose() {
    this.gone = true;
    cancelAnimationFrame(this.raf);
    this.stop.forEach((f) => f());
    this.setLabels(false);
    this.keyboard?.dispose();
    this.hands.forEach((h) => h.dispose());
    this.arc?.geometry.dispose();
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
const tmp = new THREE.Color();
