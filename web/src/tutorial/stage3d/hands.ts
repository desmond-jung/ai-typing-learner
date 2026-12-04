// The ghost hands: a rigged hand model (CC0, see public/models/HANDS-LICENSE.txt) posed by solving
// each finger for where its tip should be. Nothing is a baked clip, so any finger can reach any key.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { FingerId, HandSide } from '../contracts';
import { FINGER_COLOR } from '../content/finger-map';

const BONES: Record<string, [string, string, string]> = {
  thumb: ['Thumb_Metacarpal', 'Thumb_Proximal', 'Thumb_Distal'],
  index: ['Index_Proximal', 'Index_Intermediate', 'Index_Distal'],
  middle: ['Middle_Proximal', 'Middle_Intermediate', 'Middle_Distal'],
  ring: ['Ring_Proximal', 'Ring_Intermediate', 'Ring_Distal'],
  pinky: ['Little_Proximal', 'Little_Intermediate', 'Little_Distal'],
};
const TIPS: Record<string, string> = { thumb: 'Thumb_Tip', index: 'Index_Tip', middle: 'Middle_Tip', ring: 'Ring_Tip', pinky: 'Little_Tip' };
type Angles = [spread: number, first: number, second: number];
/** A relaxed curl, which solutions are pulled towards. */
const EASY: Angles = [0, -0.02, 0.25];
const EASY_THUMB: Angles = [0, 0.1, 0.2];
const LOW_THUMB: Angles = [-1, -1, -0.2];
const HIGH_THUMB: Angles = [1, 1, 0.9];
const LOW: Angles = [-0.65, -0.8, -0.35];
const HIGH: Angles = [0.65, 1.5, 1.7];
const PITCH = -0.1;
const YAW = 0.16;
const ROLL = 0.06; // little finger side down
const SKIN = new THREE.Color('#efe6da');

interface Chain {
  finger: FingerId;
  thumb: boolean;
  bones: THREE.Object3D[];
  rest: THREE.Quaternion[];
  /** From the hand's root to the first joint. */
  baseQ: THREE.Quaternion;
  baseP: THREE.Vector3;
  next: THREE.Vector3[]; // to the next joint, and finally the tip
  angles: Angles;
}

const X = new THREE.Vector3(1, 0, 0);
const Z = new THREE.Vector3(0, 0, 1);
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const v1 = new THREE.Vector3();

export class GhostHand {
  readonly group = new THREE.Group();
  private chains = new Map<FingerId, Chain>();
  private sign: number;
  private skin: THREE.MeshPhysicalMaterial;
  private mesh: THREE.SkinnedMesh;
  private depth: THREE.SkinnedMesh;
  private home = new THREE.Vector3();

  private constructor(readonly side: HandSide, root: THREE.Object3D) {
    const S = side === 'left' ? 'L' : 'R';
    this.sign = side === 'left' ? -1 : 1; // which way the joints curl
    this.group.add(root);
    // The model's hand points away from you with its thumb up. Palm down, tipped forward, turned a little inwards.
    this.group.quaternion
      .setFromAxisAngle(new THREE.Vector3(0, 1, 0), side === 'left' ? -YAW : YAW)
      .multiply(new THREE.Quaternion().setFromAxisAngle(X, PITCH))
      .multiply(new THREE.Quaternion().setFromAxisAngle(Z, side === 'left' ? -Math.PI / 2 + ROLL : Math.PI / 2 - ROLL));

    root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(this.group.matrixWorld).invert();
    const bone = (n: string) => root.getObjectByName(`${n}_${S}`)!;
    for (const [name, list] of Object.entries(BONES)) {
      const bones = list.map(bone);
      const m = inv.clone().multiply(bones[0].parent!.matrixWorld);
      const baseP = new THREE.Vector3();
      const baseQ = new THREE.Quaternion();
      m.decompose(baseP, baseQ, v1);
      baseP.add(bones[0].position.clone().applyQuaternion(baseQ));
      const thumb = name === 'thumb';
      const finger = `${S}-${name}` as FingerId;
      this.chains.set(finger, {
        finger, thumb, bones, rest: bones.map((b) => b.quaternion.clone()), baseQ, baseP,
        next: [bones[1].position.clone(), bones[2].position.clone(), bone(TIPS[name]).position.clone()],
        angles: [...(thumb ? EASY_THUMB : EASY)],
      });
    }

    let mesh: THREE.SkinnedMesh | null = null;
    root.traverse((o) => ((o as THREE.SkinnedMesh).isSkinnedMesh ? (mesh = o as THREE.SkinnedMesh) : 0));
    this.mesh = mesh!;
    this.paint(S);
    this.skin = new THREE.MeshPhysicalMaterial({ vertexColors: true, transparent: true, opacity: 0.55, roughness: 0.35, depthWrite: false });
    // A light rim, so a see-through hand still has an edge.
    this.skin.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace(
        '#include <opaque_fragment>',
        'float rim = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.2);\noutgoingLight = mix(outgoingLight, diffuseColor.rgb * 0.55, rim * 0.5);\ndiffuseColor.a = min(1.0, diffuseColor.a * (1.0 + rim * 0.75));\n#include <opaque_fragment>',
      );
    };
    this.mesh.material = this.skin;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.castShadow = true;
    // Drawn first into the depth buffer only, so you see the hand's surface and not its insides.
    this.depth = this.mesh.clone();
    this.depth.material = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true });
    this.depth.renderOrder = 2;
    this.depth.castShadow = false;
    this.depth.bind(this.mesh.skeleton, this.mesh.bindMatrix);
    this.mesh.parent!.add(this.depth);
  }

  static async load(side: HandSide): Promise<GhostHand> {
    const gltf = await new GLTFLoader().loadAsync(`/models/hand-${side}.glb`);
    return new GhostHand(side, gltf.scene);
  }

  /** Each finger in its own colour, fading out at the wrist. */
  private paint(S: string) {
    const g = this.mesh.geometry;
    const names = this.mesh.skeleton.bones.map((b) => b.name);
    const si = g.attributes.skinIndex;
    const sw = g.attributes.skinWeight;
    const p = g.attributes.position;
    const out = new Float32Array(p.count * 4);
    const c = new THREE.Color();
    const tint = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      c.copy(SKIN);
      let mix = 0;
      const got = new THREE.Color(0, 0, 0);
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        const n = names[si.getComponent(i, k)] ?? '';
        const f = /^(Thumb|Index|Middle|Ring|Little)_(Proximal|Intermediate|Distal|Tip)/.exec(n);
        if (!w || !f) continue;
        const finger = `${S}-${f[1] === 'Little' ? 'pinky' : f[1].toLowerCase()}` as FingerId;
        const strength = f[2] === 'Proximal' ? 0.6 : 1;
        got.add(tint.set(FINGER_COLOR[finger]).multiplyScalar(w * strength));
        mix += w * strength;
      }
      if (mix > 0) c.multiplyScalar(1 - mix * 0.9).add(got.multiplyScalar(0.9));
      const fade = THREE.MathUtils.smoothstep(-p.getZ(i), -0.02, 0.045); // wrist end -> palm
      out.set([c.r, c.g, c.b, fade], i * 4);
    }
    g.setAttribute('color', new THREE.BufferAttribute(out, 4));
  }

  /** Where the fingertip is for these angles, in the hand's own space. */
  private tip(c: Chain, a: Angles, out: THREE.Vector3): THREE.Vector3 {
    const s = this.sign;
    const q = q1.copy(c.baseQ);
    out.copy(c.baseP);
    const bends = c.thumb ? [a[1], a[2], a[2] * 0.8] : [a[1], a[2], a[2] * 0.6];
    for (let i = 0; i < 3; i++) {
      q.multiply(c.rest[i]).multiply(q2.setFromAxisAngle(Z, s * bends[i]));
      if (i === 0) q.multiply(q2.setFromAxisAngle(X, a[0]));
      out.add(v1.copy(c.next[i]).applyQuaternion(q));
    }
    return out;
  }

  /** Bends one finger so its tip is at `target` (hand space), staying as relaxed as it can. */
  private solve(c: Chain, target: THREE.Vector3, steps: number) {
    const easy = c.thumb ? EASY_THUMB : EASY;
    // Always from the same start, so a pose depends only on where the finger should be.
    const a = c.angles;
    for (let i = 0; i < 3; i++) a[i] = easy[i];
    const low = c.thumb ? LOW_THUMB : LOW;
    const high = c.thumb ? HIGH_THUMB : HIGH;
    const at = new THREE.Vector3();
    const moved = new THREE.Vector3();
    const pull = c.thumb ? 2e-5 : 1.2e-5;
    for (let n = 0; n < steps; n++) {
      this.tip(c, a, at);
      const e = [target.x - at.x, target.y - at.y, target.z - at.z];
      const J: number[][] = [];
      for (let k = 0; k < 3; k++) {
        const b: Angles = [...a];
        b[k] += 1e-3;
        this.tip(c, b, moved);
        J.push([(moved.x - at.x) / 1e-3, (moved.y - at.y) / 1e-3, (moved.z - at.z) / 1e-3]);
      }
      // (J Jt + pull) d = J e + pull (easy - a)
      const m = new THREE.Matrix3();
      const A = J.map((r, i) => J.map((s, j) => r[0] * s[0] + r[1] * s[1] + r[2] * s[2] + (i === j ? pull : 0)));
      m.set(A[0][0], A[0][1], A[0][2], A[1][0], A[1][1], A[1][2], A[2][0], A[2][1], A[2][2]).invert();
      const rhs = new THREE.Vector3(...(J.map((r, i) => r[0] * e[0] + r[1] * e[1] + r[2] * e[2] + pull * 0.2 * (easy[i] - a[i])) as [number, number, number])).applyMatrix3(m);
      [rhs.x, rhs.y, rhs.z].forEach((d, i) => (a[i] = Math.min(high[i], Math.max(low[i], a[i] + Math.min(0.3, Math.max(-0.3, d))))));
    }
    const bends = c.thumb ? [a[1], a[2], a[2] * 0.8] : [a[1], a[2], a[2] * 0.6];
    c.bones.forEach((b, i) => {
      b.quaternion.copy(c.rest[i]).multiply(q2.setFromAxisAngle(Z, this.sign * bends[i]));
      if (i === 0) b.quaternion.multiply(q2.setFromAxisAngle(X, a[0]));
    });
  }

  /** Sits the hand so relaxed fingers fall on their home keys. */
  sit(home: Partial<Record<FingerId, THREE.Vector3>>, scale: number) {
    this.group.scale.setScalar(scale);
    const sum = new THREE.Vector3();
    let n = 0;
    for (const c of this.chains.values()) {
      if (c.thumb || !home[c.finger]) continue;
      const t = this.tip(c, EASY, new THREE.Vector3()).multiplyScalar(scale).applyQuaternion(this.group.quaternion);
      const weight = c.finger.endsWith('pinky') ? 4 : 1; // the shortest finger decides how far forward the hand sits
      sum.addScaledVector(home[c.finger]!, weight).addScaledVector(t, -weight);
      n += weight;
    }
    this.home.copy(sum.divideScalar(n || 1));
    this.group.position.copy(this.home);
  }

  /** Moves the whole hand by `lean` and bends every finger to its target (scene space). */
  pose(targets: Partial<Record<FingerId, THREE.Vector3>>, lean: THREE.Vector3, steps = 8) {
    this.group.position.copy(this.home).add(lean);
    this.group.updateMatrix();
    const inv = new THREE.Matrix4().copy(this.group.matrix).invert();
    for (const c of this.chains.values()) {
      const t = targets[c.finger];
      if (t) this.solve(c, t.clone().applyMatrix4(inv), steps);
    }
  }
  /** Where a fingertip ended up, for tests. */
  tipNow(f: FingerId): THREE.Vector3 {
    const c = this.chains.get(f)!;
    return this.tip(c, c.angles, new THREE.Vector3()).applyMatrix4(this.group.matrix);
  }

  /** Where a finger's name goes: on its middle joint. */
  label(f: FingerId): THREE.Vector3 {
    const c = this.chains.get(f)!;
    return c.bones[c.thumb ? 2 : 1].getWorldPosition(new THREE.Vector3());
  }

  setOpacity(o: number) {
    this.group.visible = o > 0.01;
    this.skin.opacity = o;
    this.mesh.castShadow = o > 0.3;
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.skin.dispose();
    (this.depth.material as THREE.Material).dispose();
  }
}
