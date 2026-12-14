import { HandLandmarker } from '@mediapipe/tasks-vision';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { plausible, SHOWN_KEYS, type Glyphs, type KeyboardDetection, type Placement } from '../vision/detectKeyboard';
import { behindHands } from '../vision/drift';
import type { FrameRecorder, HandFrame } from '../vision/fingerAttribution';
import { makeGlyphs } from '../vision/glyphs';
import { applyH, fitHomography, keyPosition, LAYOUT, mapFromPicture, type Homography, type KeyboardMap, type Pt } from '../vision/keyboardMap';
import type { Answer, Job } from '../vision/keyboardWorker';
import type { CalibrationQuality } from '../vision/calibration';
import { framingAdvice, placementFraming } from '../vision/framing';
import { SURE_DETECTION } from '../vision/readiness';

const W = 1280; // working width: enough to make out the letters
const TRIES = 3;
const TRIES_HANDS = 5; // more while hands are over the keys: they may still be moving away
const HANDS_OVER = 3; // this many covered keys count as hands on the keyboard
const COUNTDOWN = 3; // seconds to move your hands away
const CORNERS = ['q', 'p', '/', 'z'] as const; // in drawing order around the letters
/** The letter block turned upside down lands on itself, with these corners trading places. */
const OPPOSITE: Record<string, string> = { q: '/', p: 'z', z: 'p', '/': 'q' };

interface Props {
  videoRef: RefObject<HTMLVideoElement | null>;
  mirror: boolean;
  firstPerson: boolean;
  recorderRef: RefObject<FrameRecorder>;
  known: KeyboardMap | null; // the calibration in use until now
  cameraReady: boolean;
  cameraError: string | null;
  onFound: (map: KeyboardMap, still: HTMLCanvasElement, hands: HandFrame | undefined, quality: CalibrationQuality) => void;
  onPressKeys: () => void;
  onClose: () => void;
}

/** One still picture: what's searched, and what's shown. */
interface Shot {
  channels: Float32Array[]; // brightness, and the darkest of red/green/blue (shows gaps between coloured-lit keys)
  h: number;
  still: HTMLCanvasElement;
  hands: HandFrame | undefined; // where the hands were
}
type Spot = Pick<Placement, 'h' | 'keys'>;
interface Placed {
  shot: Shot;
  spot: Spot;
  flipped: Spot | null;
  /** Confident, a guess, or placed by hand. */
  how: 'sure' | 'unsure' | 'manual';
  /** The automatic find's confidence, and how many keys it lined up. */
  confidence: number | null;
  matched: number | null;
}

/** Sure enough to show as found: confident, and the whole keyboard in the picture. */
const isSure = (found: KeyboardDetection, h: number) => found.confidence >= SURE_DETECTION && placementFraming(found.h, W, h).framing === 'ok';

/** The layout whose four corner keys are at these points (picture pixels, in CORNERS order). */
function fromCorners(corners: Pt[]): Spot | null {
  const n = fitHomography(CORNERS.map((k, i) => [LAYOUT[k], [corners[i][0] / W, corners[i][1] / W]]));
  if (!n) return null;
  const h: Homography = [n[0] * W, n[1] * W, n[2] * W, n[3] * W, n[4] * W, n[5] * W, n[6], n[7]];
  return { h, keys: Object.fromEntries(SHOWN_KEYS.map((k) => [k, applyH(h, LAYOUT[k])])) };
}

/** Calibration: find the keyboard in the camera picture, then let the user confirm or adjust it. */
export function KeyboardFinder({ videoRef, mirror, firstPerson, recorderRef, known, cameraReady, cameraError, onFound, onPressKeys, onClose }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [placed, setPlaced] = useState<Placed | null>(null);
  const [height, setHeight] = useState(720);
  const [tries, setTries] = useState(0);
  // null: waiting for Start. Above 0: counting down. 0: searching, or done.
  const [count, setCount] = useState<number | null>(null);
  const searching = count === 0;
  useEffect(() => {
    if (!count) return;
    const id = window.setTimeout(() => setCount(count - 1), 1000);
    return () => clearTimeout(id);
  }, [count]);
  const [handsOver, setHandsOver] = useState(false);
  const lastRef = useRef<Shot | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const jobs = useRef(new Map<number, (r: Answer['result']) => void>());
  const glyphs = useRef<Glyphs | null>(null);
  useEffect(() => {
    const worker = new Worker(new URL('../vision/keyboardWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<Answer>) => {
      jobs.current.get(data.id)?.(data.result);
      jobs.current.delete(data.id);
    };
    worker.onerror = (e) => {
      console.error('Keyboard search could not run', e.message);
      jobs.current.forEach((resolve) => resolve(null)); // carry on to placing it by hand
      jobs.current.clear();
      workerRef.current = null;
    };
    workerRef.current = worker;
    return () => worker.terminate();
  }, []);
  const ask = useCallback(
    (shot: Shot, start?: Homography) =>
      new Promise<Answer['result']>((resolve) => {
        const id = Math.random();
        if (!workerRef.current) return resolve(null);
        jobs.current.set(id, resolve);
        const base = { id, channels: shot.channels, w: W, h: shot.h };
        const job: Job = start ? { ...base, kind: 'snap', start } : { ...base, kind: 'detect', glyphs: (glyphs.current ??= makeGlyphs()) };
        workerRef.current.postMessage(job);
      }),
    [],
  );

  // Show the picture the same way round as the main camera view (the transform is its own inverse).
  const view = useCallback(([x, y]: Pt): Pt => [mirror ? W - x : x, firstPerson ? height - y : y], [mirror, firstPerson, height]);
  const show = useCallback(
    (src: CanvasImageSource, h: number) => {
      const out = canvasRef.current;
      if (!out) return;
      if (out.width !== W || out.height !== h) (out.width = W), (out.height = h);
      const o = out.getContext('2d')!;
      o.setTransform(mirror ? -1 : 1, 0, 0, firstPerson ? -1 : 1, mirror ? W : 0, firstPerson ? h : 0);
      o.drawImage(src, 0, 0, W, h);
    },
    [mirror, firstPerson],
  );

  const place = useCallback(
    (shot: Shot, found: KeyboardDetection | null) => {
      show(shot.still, shot.h);
      if (found) return setPlaced({ shot, spot: found, flipped: found.flipped, how: isSure(found, shot.h) ? 'sure' : 'unsure', confidence: found.confidence, matched: found.matched });
      // A starting box in the middle, the way round it looks on screen.
      const box: Pt[] = [[0.25, 0.4], [0.72, 0.4], [0.76, 0.6], [0.29, 0.6]];
      const spot = fromCorners(box.map(([x, y]) => [mirror ? W * (1 - x) : W * x, shot.h * (firstPerson ? 1 - y : y)]))!;
      setPlaced({ shot, spot, flipped: null, how: 'manual', confidence: null, matched: null });
    },
    [show, mirror, firstPerson],
  );

  // Draw the tracked hands, and where the keys were last time, over the live picture.
  const drawTracking = useCallback(
    (h: number, keys: boolean) => {
      const o = canvasRef.current?.getContext('2d');
      if (!o) return;
      o.setTransform(1, 0, 0, 1, 0, 0);
      const flip = ([x, y]: Pt): Pt => [mirror ? W - x : x, firstPerson ? h - y : y];
      const frame = recorderRef.current.recent.at(-1);
      if (frame && performance.now() - frame.t < 500)
        for (const { lm } of frame.hands) {
          const at = lm.map(([x, y]) => flip([x * W, y * h]));
          o.strokeStyle = '#338ced';
          o.lineWidth = 3;
          o.beginPath();
          for (const { start, end } of HandLandmarker.HAND_CONNECTIONS) {
            o.moveTo(...at[start]);
            o.lineTo(...at[end]);
          }
          o.stroke();
          o.fillStyle = '#fff';
          for (const p of at) {
            o.beginPath();
            o.arc(p[0], p[1], 4, 0, 7);
            o.fill();
          }
        }
      if (!keys || !known) return;
      o.font = '600 15px monospace';
      o.textAlign = 'center';
      o.textBaseline = 'middle';
      for (const k of SHOWN_KEYS) {
        const p = keyPosition(known, k)!;
        const [x, y] = flip([p[0] * h, p[1] * h]);
        o.fillStyle = 'rgba(10, 11, 13, 0.6)';
        o.beginPath();
        o.roundRect(x - 10, y - 10, 20, 20, 4);
        o.fill();
        o.fillStyle = '#9dc8f7';
        o.fillText(k, x, y + 1);
      }
    },
    [mirror, firstPerson, recorderRef, known],
  );

  // Until something is placed, show the live picture.
  useEffect(() => {
    if (placed) return;
    let raf = 0;
    const live = () => {
      const v = videoRef.current;
      if (v && v.readyState >= 2) {
        const h = Math.round((W * v.videoHeight) / v.videoWidth);
        setHeight(h);
        show(v, h);
        drawTracking(h, !searching);
      }
      raf = requestAnimationFrame(live);
    };
    live();
    return () => cancelAnimationFrame(raf);
  }, [placed, searching, videoRef, show, drawTracking]);

  // After the countdown, search stills. Hands may be in the picture, just not over the keys.
  useEffect(() => {
    if (placed || !searching) return;
    let stop = false;
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
    (async () => {
      lastRef.current = null;
      let best: { shot: Shot; found: KeyboardDetection; over: boolean } | null = null;
      for (let n = 0; !stop; ) {
        const v = videoRef.current;
        if (!v || v.readyState < 2) {
          await pause(150);
          continue;
        }
        const still = document.createElement('canvas');
        still.width = W;
        still.height = Math.round((W * v.videoHeight) / v.videoWidth);
        const ctx = still.getContext('2d', { willReadFrequently: true })!;
        const gray = new Float32Array(W * still.height);
        const dark = new Float32Array(W * still.height);
        // Average a few frames: webcam noise can be as strong as the gaps between keys.
        const FRAMES = 6;
        for (let f = 0; f < FRAMES && !stop; f++) {
          ctx.drawImage(v, 0, 0, W, still.height);
          const px = ctx.getImageData(0, 0, W, still.height).data;
          for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
            gray[i] += (0.3 * px[j] + 0.59 * px[j + 1] + 0.11 * px[j + 2]) / FRAMES;
            dark[i] += Math.min(px[j], px[j + 1], px[j + 2]) / FRAMES;
          }
          await pause(45);
        }
        if (stop) return;
        const shot: Shot = { channels: [gray, dark], h: still.height, still, hands: recorderRef.current.recent.at(-1) };
        lastRef.current = shot;
        const found = (await ask(shot)) as KeyboardDetection | null;
        if (stop) return;
        // Hands over the keys, or over something unrecognisable: give them time to move. Never
        // wait for good, as the tracker can also mistake other things for a hand.
        let over = !found && !!shot.hands?.hands.length;
        if (found) {
          const hidden = behindHands(shot.hands, mapFromPicture(found.h, found.keys, shot.h, W / shot.h));
          over = SHOWN_KEYS.filter((k) => hidden([found.keys[k][0] / shot.h, found.keys[k][1] / shot.h])).length >= HANDS_OVER;
        }
        setHandsOver(over);
        const score = (f: KeyboardDetection, covered: boolean) => f.confidence - (covered ? 1 : 0);
        if (found && (!best || score(found, over) > score(best.found, best.over))) best = { shot, found, over };
        setTries(++n);
        if (best && !best.over && isSure(best.found, best.shot.h)) return place(best.shot, best.found);
        if (n >= (over ? TRIES_HANDS : TRIES)) return best ? place(best.shot, best.found) : place(shot, null);
      }
    })().catch((e) => {
      console.error('Keyboard search failed', e);
      if (!stop && lastRef.current) place(lastRef.current, null);
      else if (!stop) setCount(null); // back to the Start button
    });
    return () => {
      stop = true;
    };
  }, [placed, searching, videoRef, recorderRef, ask, place]);

  const possible = !!placed && plausible(placed.spot.h, W, placed.shot.h);
  // A keyboard cut off at the edge of the picture can't be saved: half its keys would be guesses.
  const framing = placed ? placementFraming(placed.spot.h, W, placed.shot.h) : null;
  const advice = framing && framingAdvice(framing, { mirror, flipY: firstPerson });
  const ok = possible && framing?.framing !== 'clipped';
  const pitch = placed ? Math.hypot(...([0, 1] as const).map((i) => placed.spot.keys.g[i] - placed.spot.keys.f[i])) : 0;

  const drag = useRef<number | null>(null);
  const moveTo = (e: React.PointerEvent) => {
    const m = svgRef.current?.getScreenCTM();
    if (drag.current === null || !m) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const at = view([Math.min(W, Math.max(0, p.x)), Math.min(height, Math.max(0, p.y))]);
    const i = drag.current;
    setPlaced((c) => {
      const spot = c && fromCorners(CORNERS.map((k, j) => (j === i ? at : c.spot.keys[k])));
      return c && spot ? { ...c, spot, flipped: null, how: 'manual' } : c;
    });
  };
  const drop = async () => {
    if (drag.current === null || !placed) return;
    drag.current = null;
    const dropped = placed.spot;
    const snapped = (await ask(placed.shot, dropped.h)) as Placement | null;
    if (snapped) setPlaced((c) => (c?.spot === dropped ? { ...c, spot: snapped } : c)); // unless it was moved again meanwhile
  };
  const flip = () =>
    setPlaced((c) => {
      if (!c) return c;
      const turned = c.flipped ?? fromCorners(CORNERS.map((k) => c.spot.keys[OPPOSITE[k]]));
      return turned ? { ...c, spot: turned, flipped: c.spot } : c;
    });
  const savePicture = () =>
    placed?.shot.still.toBlob((b) => {
      if (!b) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(b);
      a.download = 'keyboard-picture.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });

  return (
    <div className="dialog-backdrop">
      <div className="dialog finder" role="dialog" aria-modal="true" aria-label="Calibrate camera">
        <h3>
          {!placed ? (searching ? 'Finding your keyboard' : 'Calibrate camera') : !ok && possible ? 'Get the whole keyboard in view' : placed.how === 'sure' ? 'Do the letters match your keys?' : placed.how === 'unsure' ? "I'm not sure about this one" : 'Line up the letters'}
        </h3>
        <p>
          {!placed
            ? count === null
              ? `Fill the picture with your whole keyboard. After you click Start, you have ${COUNTDOWN} seconds to take your hands off the keys.`
              : 'Keep your hands off the keys. They can stay in the picture.'
            : !ok && possible
              ? `${advice} Then click Look again.`
              : placed.how === 'sure'
              ? 'Check a few, like Q, P and Z. If they are off, drag the corners onto the right keys.'
              : 'Drag the four corners onto your Q, P, Z and / keys. Close is fine: they snap to the keys when they can.'}
        </p>
        <div className="finder-stage">
          <canvas ref={canvasRef} />
          {placed && (
            <svg ref={svgRef} viewBox={`0 0 ${W} ${height}`} onPointerMove={moveTo} onPointerUp={drop} onPointerCancel={drop}>
              <polygon className={`finder-edge ${ok ? '' : 'bad'}`} strokeWidth={2} points={CORNERS.map((k) => view(placed.spot.keys[k]).join(',')).join(' ')} />
              {CORNERS.map((k, i) => {
                const [x, y] = view(placed.spot.keys[k]);
                return (
                  <circle
                    key={k}
                    data-corner={k}
                    className="finder-corner"
                    cx={x}
                    cy={y}
                    r={17}
                    strokeWidth={3}
                    onPointerDown={(e) => {
                      drag.current = i;
                      svgRef.current?.setPointerCapture(e.pointerId);
                    }}
                  />
                );
              })}
              {SHOWN_KEYS.map((k) => {
                const [x, y] = view(placed.spot.keys[k]);
                return (
                  <text key={k} className="finder-key" x={x} y={y} fontSize={Math.max(14, Math.min(28, pitch * 0.5))} strokeWidth={4}>
                    {k.toUpperCase()}
                  </text>
                );
              })}
            </svg>
          )}
          {!placed && !!count && (
            <div className="finder-count" role="status" aria-label={`Move your hands away: ${count}`}>
              <strong key={count}>{count}</strong>
              <span>Move your hands away</span>
            </div>
          )}
          {!placed && !cameraReady && (
            <div className="finder-status" role="status">{cameraError ?? 'Starting the camera…'}</div>
          )}
          {!placed && searching && cameraReady && (
            <div className="finder-status" role="status">
              {handsOver ? 'Move your hands off the keys…' : tries ? 'Still looking…' : 'Looking… this takes a few seconds.'}
            </div>
          )}
        </div>
        {placed && !possible && <p className="finder-bad">A keyboard can't look like that from any angle. Drag the corners onto Q, P, Z and /.</p>}
        {placed && possible && framing?.framing === 'small' && <p className="finder-bad">{advice} It will still work, but finger results will be rougher.</p>}
        <div className="finder-actions">
          <span className="finder-links">
            <button className="link" disabled={!cameraReady} onClick={onPressKeys}>
              Press keys instead
            </button>
            {placed && (
              <button className="link" title="Saves this still to your computer, to send along if the keyboard wasn't found" onClick={savePicture}>
                Save picture
              </button>
            )}
          </span>
          <button className="secondary" onClick={onClose}>
            Cancel
          </button>
          {!placed && !searching ? (
            <button key="start" autoFocus disabled={!cameraReady || count !== null} onClick={() => setCount(COUNTDOWN)}>
              Start
            </button>
          ) : !placed ? (
            <button className="secondary" onClick={() => lastRef.current && place(lastRef.current, null)}>
              Place it myself
            </button>
          ) : (
            <>
              <button className="secondary" onClick={() => { setTries(0); setPlaced(null); setCount(COUNTDOWN); }}>
                Look again
              </button>
              <button className="secondary" onClick={flip}>
                Turn upside down
              </button>
              <button
                disabled={!ok}
                onClick={() =>
                  onFound(mapFromPicture(placed.spot.h, placed.spot.keys, placed.shot.h, W / placed.shot.h), placed.shot.still, placed.shot.hands, {
                    source: placed.how === 'manual' ? 'manual' : 'detected',
                    confidence: placed.how === 'manual' ? null : placed.confidence,
                    matched: placed.matched,
                    errorKeys: null,
                  })
                }
              >
                Looks right
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
