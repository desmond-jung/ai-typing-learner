// React's side of the stage: passes on what changed, and never draws a frame itself.
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import type { BoardStyle, CalibrationProfile, KeyId, LayoutId } from '../contracts';
import { fingerFor, type Fingering } from '../content/finger-map';
import { KeyMap } from '../ui/KeyMap';
import type { Os } from './layouts';
import { StageScene, type Flash, type Move } from './scene';

export interface StageHandle {
  flash(key: KeyId, how: Flash): void;
  down(key: KeyId): void;
  up(key: KeyId): void;
  replay(): void;
}
interface Props {
  ref?: Ref<StageHandle>;
  layout: LayoutId;
  os: Os;
  /** Colours to wear instead of the plain ones. */
  look?: BoardStyle | null;
  scale?: Pick<CalibrationProfile, 'handScaleL' | 'handScaleR'> | null;
  known?: Set<KeyId>;
  alt?: Fingering;
  moves?: Move[];
  /** The same id keeps the demonstration going instead of starting it again. */
  movesId?: string;
  arcs?: boolean;
  speed?: number;
  target?: Move | null;
  ghost?: number;
  labels?: boolean;
  free?: boolean;
  onMove?: (i: number) => void;
}
const NONE = new Set<KeyId>();

export function Stage({ ref, layout, os, look = null, scale, known = NONE, alt, moves = [], movesId = '', arcs = false, speed = 1, target = null, ghost = 1, labels = false, free = false, onMove }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const scene = useRef<StageScene | null>(null);
  const [flat, setFlat] = useState(false);
  const [again, setAgain] = useState(0);
  const tell = useRef(onMove);
  tell.current = onMove;

  useEffect(() => {
    try {
      scene.current = new StageScene(box.current!);
    } catch (e) {
      console.warn('3D graphics are not available; showing the flat keyboard', e);
      return setFlat(true);
    }
    const s = scene.current;
    const lost = () => setFlat(true);
    const canvas = box.current!.querySelector('canvas')!;
    canvas.addEventListener('webglcontextlost', lost);
    if (import.meta.env.DEV) (window as unknown as { __atlStage: unknown }).__atlStage = s;
    return () => {
      canvas.removeEventListener('webglcontextlost', lost);
      s.dispose();
      scene.current = null;
    };
  }, []);
  useEffect(() => scene.current?.setKeyboard(layout, os, look), [layout, os, look]);
  useEffect(() => scene.current?.setHandScale(scale?.handScaleL ?? 1, scale?.handScaleR ?? 1), [scale?.handScaleL, scale?.handScaleR]);
  useEffect(() => scene.current?.setKeys(known, (k) => fingerFor(k, alt) ?? 'R-pinky'), [known, alt]);
  useEffect(() => scene.current?.play(moves, { loop: true, arcs, onMove: (i) => tell.current?.(i) }), [movesId, arcs, again]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => scene.current?.setSpeed(speed), [speed]);
  useEffect(() => scene.current?.setGhost(ghost), [ghost]);
  useEffect(() => scene.current?.setLabels(labels), [labels]);
  useEffect(() => scene.current?.setFree(free), [free]);
  useEffect(() => scene.current?.setTarget(target && { key: target.key, finger: target.finger, hold: target.hold?.key }), [target?.key, target?.finger, target?.hold?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  useImperativeHandle(ref, () => ({
    flash: (k, how) => scene.current?.flash(k, how),
    down: (k) => scene.current?.keyDown(k),
    up: (k) => scene.current?.keyUp(k),
    replay: () => setAgain((n) => n + 1),
  }), []);

  return (
    <div className="t-stage" ref={box} aria-hidden={!flat}>
      {flat && <KeyMap os={os} owner={(k) => (known.has(k) ? fingerFor(k, alt) : null)} target={target} />}
    </div>
  );
}
