// What the camera sees, with the skeleton drawn on top. Pictures are drawn and forgotten: nothing here is kept.
import { useEffect, useRef, useState } from 'react';
import type { FingerId, HandSide } from '../contracts';
import { FINGER_COLOR } from '../content/finger-map';
import type { TrackingState } from '../engine/tracking-machine';
import { applyH } from '../../vision/keyboardMap';
import type { Camera } from './camera';

const CHAINS: [string, number[]][] = [['thumb', [1, 2, 3, 4]], ['index', [5, 6, 7, 8]], ['middle', [9, 10, 11, 12]], ['ring', [13, 14, 15, 16]], ['pinky', [17, 18, 19, 20]]];
const PALM = [0, 1, 5, 9, 13, 17, 0];
/** The edges of the typing keys, on the key grid. */
const OUTLINE: [number, number][] = [[-0.5, -0.5], [14.5, -0.5], [14.5, 4.5], [-0.5, 4.5]];

interface Props {
  camera: Camera;
  state?: TrackingState;
  missing?: 'left' | 'right' | 'both' | null;
  outline?: boolean;
  big?: boolean;
}
export function LiveYou({ camera, state = 'locked', missing = null, outline = false, big = false }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [score, setScore] = useState<Record<HandSide, number | null>>({ left: null, right: null });
  const cam = useRef(camera);
  cam.current = camera;

  useEffect(() => {
    let raf = 0;
    let seen = -1;
    let told = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const { recorder, picture, mirror, flip, aspect, map } = cam.current;
      const f = recorder.recent.at(-1);
      const pic = picture.current;
      const c = ref.current;
      if (!f || !pic || !c || f.t === seen || !pic.width) return;
      seen = f.t;
      const w = big ? 960 : 480;
      const h = Math.round(w / aspect());
      if (c.width !== w || c.height !== h) [c.width, c.height] = [w, h];
      const g = c.getContext('2d')!;
      g.drawImage(pic, 0, 0, w, h);
      const at = (x: number, y: number): [number, number] => [(mirror ? 1 - x : x) * w, (flip ? 1 - y : y) * h];
      const line = (pts: [number, number][], color: string, width: number) => {
        g.strokeStyle = color;
        g.lineWidth = width;
        g.beginPath();
        pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p)));
        g.stroke();
      };
      g.lineJoin = g.lineCap = 'round';
      const k = w / 480;
      if (outline && map) {
        const pts = OUTLINE.map((p) => applyH(map.h, p)).map(([x, y]) => at(x / map.aspect, y));
        g.setLineDash([8 * k, 6 * k]);
        line([...pts, pts[0]], '#fff', 2.5 * k);
        g.setLineDash([]);
      }
      const now = performance.now();
      const next: Record<HandSide, number | null> = { left: null, right: null };
      for (const hand of now - f.t < 600 ? f.hands : []) {
        next[hand.side === 'Left' ? 'left' : 'right'] = hand.score ?? 1;
        const p = hand.lm.map(([x, y]) => at(x, y));
        line(PALM.map((i) => p[i]), 'rgba(255,255,255,0.75)', 2 * k);
        for (const [name, ids] of CHAINS) {
          const color = FINGER_COLOR[`${hand.side[0]}-${name}` as FingerId];
          line(ids.map((i) => p[i]), 'rgba(0,0,0,0.45)', 6 * k);
          line(ids.map((i) => p[i]), color, 3.5 * k);
        }
      }
      if (now - told > 400) {
        told = now;
        setScore((s) => (s.left === next.left && s.right === next.right ? s : next));
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [big, outline]);

  const hand = (side: HandSide) => {
    const v = score[side];
    const gone = missing === 'both' || missing === side || v === null;
    return (
      <span className={gone ? 'gone' : undefined}>
        {side === 'left' ? 'Left' : 'Right'} hand {gone ? 'not seen' : `${Math.round(v! * 100)}%`}
      </span>
    );
  };
  return (
    <figure className={`t-live ${state}`}>
      <canvas ref={ref} aria-label="Your hands, as the camera sees them" />
      <figcaption>
        {hand('left')}
        {hand('right')}
      </figcaption>
    </figure>
  );
}
