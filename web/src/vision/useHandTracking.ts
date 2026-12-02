import { useCallback, useEffect, useRef, useState } from 'react';
import { DrawingUtils, FilesetResolver, HandLandmarker, type HandLandmarkerResult } from '@mediapipe/tasks-vision';
import { FormTracker, snapshotOf, type FormSnapshot, type HandReading } from './formTracker';
import { assignSides } from './sides';
import { FrameRecorder } from './fingerAttribution';
import type { FingerId } from '../typing/fingerMap';
import { keyPosition, LAYOUT, type KeyboardMap, type Pt } from './keyboardMap';

const TIP_INDEX: Record<string, number> = { thumb: 4, index: 8, middle: 12, ring: 16, pinky: 20 };
interface Flash {
  finger: FingerId;
  ok: boolean;
  label: string;
  until: number;
}
import type { Vec3 } from './metrics';

export type TrackingStatus = 'loading-model' | 'starting-camera' | 'running' | 'error';

export interface TrackingOptions {
  deviceId: string | null;
  mirror: boolean;
  swapHands: boolean;
  showOverlay: boolean;
  showKeyMap: boolean;
}

const COLORS = { ok: '#0aac23', bad: '#dc3c3d', calibrating: '#fbb315' };

async function createLandmarker(): Promise<HandLandmarker> {
  const fileset = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
  const make = (delegate: 'GPU' | 'CPU') =>
    HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: '/mediapipe/hand_landmarker.task', delegate },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.7,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  try {
    return await make('GPU');
  } catch {
    return make('CPU');
  }
}

export function useHandTracking(options: TrackingOptions) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const optsRef = useRef(options);
  optsRef.current = options;

  const trackerRef = useRef(new FormTracker());
  const snapshotRef = useRef<FormSnapshot | null>(null);
  const recorderRef = useRef(new FrameRecorder());
  const aspectRef = useRef(16 / 9);
  const flashesRef = useRef<Flash[]>([]);
  const keyLabelsRef = useRef<{ k: string; p: Pt }[]>([]);
  const [landmarker, setLandmarker] = useState<HandLandmarker | null>(null);
  const [status, setStatus] = useState<TrackingStatus>('loading-model');
  const [error, setError] = useState<string | null>(null);
  const [readings, setReadings] = useState<HandReading[]>([]);
  const [fps, setFps] = useState(0);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);

  // 1. Load the model once.
  useEffect(() => {
    let cancelled = false;
    let lm: HandLandmarker | null = null;
    createLandmarker()
      .then((l) => {
        lm = l;
        if (cancelled) l.close();
        else setLandmarker(l);
      })
      .catch((e) => {
        if (!cancelled) {
          setStatus('error');
          setError(`Could not load the hand tracking model: ${e}`);
        }
      });
    return () => {
      cancelled = true;
      lm?.close();
    };
  }, []);

  // 2. Start the camera (restart when the chosen device changes).
  useEffect(() => {
    if (!landmarker) return;
    let stream: MediaStream | null = null;
    let cancelled = false;
    setStatus('starting-camera');
    setError(null);
    navigator.mediaDevices
      .getUserMedia({
        video: {
          deviceId: options.deviceId ? { exact: options.deviceId } : undefined,
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
        },
        audio: false,
      })
      .then(async (s) => {
        if (cancelled) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        const video = videoRef.current!;
        video.srcObject = s;
        await video.play();
        setDevices((await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'));
        setStatus('running');
      })
      .catch((e: DOMException) => {
        if (cancelled) return;
        setStatus('error');
        setError(
          e.name === 'NotAllowedError'
            ? 'Camera permission was denied. Allow camera access in the browser and reload.'
            : e.name === 'NotFoundError' || e.name === 'OverconstrainedError'
              ? 'No camera found. Plug one in or pick another camera.'
              : `Could not start the camera: ${e.message}`,
        );
      });
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [landmarker, options.deviceId]);

  // 3. Detection + drawing loop.
  useEffect(() => {
    if (!landmarker || status !== 'running') return;
    const video = videoRef.current!;
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    const draw = new DrawingUtils(ctx);
    let raf = 0;
    let vfc = 0;
    let fallbackTimer = 0;
    let lastVideoTime = -1;
    let lastUiUpdate = 0;
    let frames = 0;
    let processed = 0;
    let fpsWindowStart = performance.now();

    // `captureT` is when the camera captured the frame (performance.now()
    // timeline) so it can be lined up with keystroke timestamps.
    const process = (captureT: number) => {
      if (video.readyState < 2 || video.currentTime === lastVideoTime) return;
      lastVideoTime = video.currentTime;
      processed++;
      const now = performance.now();
      const { mirror, swapHands, showOverlay } = optsRef.current;
      const w = video.videoWidth;
      const h = video.videoHeight;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }

      let result: HandLandmarkerResult;
      try {
        result = landmarker.detectForVideo(video, now);
      } catch {
        return;
      }

      const sides = assignSides(result.landmarks.map((l) => l[0].x), mirror, swapHands);
      aspectRef.current = w / h;
      recorderRef.current.push({
        t: captureT,
        hands: result.landmarks.map((lm, i) => ({ side: sides[i], lm: lm.map((p) => [p.x, p.y, p.z] as [number, number, number]) })),
      });
      const frameReadings = result.landmarks.map((lm, i) => {
        const image: Vec3[] = lm.map((p) => [p.x * w, p.y * h, p.z * w]);
        const world: Vec3[] = result.worldLandmarks[i].map((p) => [p.x, p.y, p.z]);
        return trackerRef.current.update(sides[i], image, world);
      });
      snapshotRef.current = snapshotOf(frameReadings);

      ctx.save();
      if (mirror) {
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(video, 0, 0, w, h);
      if (showOverlay) {
        result.landmarks.forEach((lm, i) => {
          const r = frameReadings[i];
          const color = r.calibrating ? COLORS.calibrating : r.wristBent || r.highLift ? COLORS.bad : COLORS.ok;
          draw.drawConnectors(lm, HandLandmarker.HAND_CONNECTIONS, { color, lineWidth: 3 });
          draw.drawLandmarks(lm, { color: '#ffffff', fillColor: color, lineWidth: 1, radius: 4 });
        });
      }
      ctx.restore();

      if (showOverlay) {
        ctx.font = '600 22px system-ui, sans-serif';
        ctx.textAlign = 'center';
        result.landmarks.forEach((lm, i) => {
          const x = (mirror ? 1 - lm[0].x : lm[0].x) * w;
          const y = Math.min(h - 12, lm[0].y * h + 34);
          ctx.lineWidth = 4;
          ctx.strokeStyle = 'rgba(0,0,0,0.7)';
          ctx.strokeText(frameReadings[i].side, x, y);
          ctx.fillStyle = '#ffffff';
          ctx.fillText(frameReadings[i].side, x, y);
        });
      }

      // Calibrated key map: each letter where the app thinks that key is.
      if (optsRef.current.showKeyMap && keyLabelsRef.current.length) {
        ctx.font = '600 15px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const { k, p } of keyLabelsRef.current) {
          const px = (p[0] / (w / h)) * w;
          const x = mirror ? w - px : px;
          const y = p[1] * h;
          ctx.fillStyle = 'rgba(10, 11, 13, 0.6)';
          ctx.beginPath();
          ctx.roundRect(x - 10, y - 10, 20, 20, 4);
          ctx.fill();
          ctx.fillStyle = '#9dc8f7';
          ctx.fillText(k, x, y + 1);
        }
        ctx.textBaseline = 'alphabetic';
      }

      // Flash the finger credited with the latest key press (green = correct finger).
      flashesRef.current = flashesRef.current.filter((f) => f.until > now);
      for (const f of flashesRef.current) {
        const [side, name] = f.finger.split(':');
        const i = sides.indexOf(side as 'Left' | 'Right');
        if (i < 0) continue;
        const tip = result.landmarks[i][TIP_INDEX[name]];
        const x = (mirror ? 1 - tip.x : tip.x) * w;
        const y = tip.y * h;
        const color = f.ok ? COLORS.ok : COLORS.bad;
        ctx.lineWidth = 4;
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, 16, 0, Math.PI * 2);
        ctx.stroke();
        ctx.font = '700 22px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(0,0,0,0.75)';
        ctx.strokeText(f.label, x, y - 26);
        ctx.fillStyle = color;
        ctx.fillText(f.label, x, y - 26);
      }

      frames++;
      if (now - fpsWindowStart >= 1000) {
        setFps((frames * 1000) / (now - fpsWindowStart));
        frames = 0;
        fpsWindowStart = now;
      }
      if (now - lastUiUpdate > 100) {
        lastUiUpdate = now;
        setReadings([...frameReadings].sort((a, b) => a.side.localeCompare(b.side)));
      }
    };

    // Prefer requestVideoFrameCallback (gives the camera capture time); fall
    // back to requestAnimationFrame if it isn't supported or never fires.
    const rafLoop = () => {
      raf = requestAnimationFrame(rafLoop);
      process(performance.now());
    };
    if ('requestVideoFrameCallback' in video) {
      const onFrame = (now: number, meta: VideoFrameCallbackMetadata) => {
        vfc = video.requestVideoFrameCallback(onFrame);
        const c = meta.captureTime;
        process(c !== undefined && c <= now && now - c < 500 ? c : now);
      };
      vfc = video.requestVideoFrameCallback(onFrame);
      fallbackTimer = window.setTimeout(() => {
        if (processed === 0) {
          video.cancelVideoFrameCallback(vfc);
          rafLoop();
        }
      }, 1500);
    } else {
      rafLoop();
    }
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(fallbackTimer);
      if ('cancelVideoFrameCallback' in video) video.cancelVideoFrameCallback(vfc);
    };
  }, [landmarker, status]);

  const setKeyMap = useCallback((map: KeyboardMap | null) => {
    keyLabelsRef.current = map
      ? Object.keys(LAYOUT)
          .filter((k) => /^[a-z;,./]$/.test(k))
          .map((k) => ({ k, p: keyPosition(map, k)! }))
      : [];
  }, []);

  const flashFinger = useCallback((finger: FingerId, ok: boolean, label: string) => {
    flashesRef.current = [...flashesRef.current.filter((f) => f.finger !== finger), { finger, ok, label, until: performance.now() + 450 }];
  }, []);

  const recalibrate = useCallback(() => trackerRef.current.recalibrate(), []);

  return { videoRef, canvasRef, status, error, readings, fps, devices, recalibrate, snapshotRef, recorderRef, aspectRef, flashFinger, setKeyMap };
}
