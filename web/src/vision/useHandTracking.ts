import { useCallback, useEffect, useRef, useState } from 'react';
import { DrawingUtils, HandLandmarker } from '@mediapipe/tasks-vision';
import { createHandDetector, type HandDetector, type HandResult } from './handDetector';
import { CAMERA_MESSAGES, problemFor, Watchdog, type CameraProblem } from './health';
import { assignSides } from './sides';
import { FrameRecorder } from './fingerAttribution';
import type { FingerId, Hand } from '../typing/fingerMap';
import { keyboardCrop, keyPosition, LAYOUT, type KeyboardMap, type Pt } from './keyboardMap';

const TIP_INDEX: Record<string, number> = { thumb: 4, index: 8, middle: 12, ring: 16, pinky: 20 };
interface Flash {
  finger: FingerId;
  ok: boolean;
  label: string;
  until: number;
}
import { classifyLighting, rollingConfidence, selectLargestHands, type Lighting } from './quality';

export type TrackingStatus = 'off' | 'loading-model' | 'starting-camera' | 'running' | 'error';
export type { CameraProblem };

export interface TrackingOptions {
  deviceId: string | null;
  mirror: boolean;
  swapHands: boolean;
  showOverlay: boolean;
  showKeyMap: boolean;
  /**
   * Flip the view vertically so the hands are at the bottom with fingers
   * pointing up, as if looking down at your own keyboard. Most webcams face
   * the typist, which otherwise shows the hands upside down. Applies to the
   * live view and to replay recordings; labels stay upright.
   */
  firstPerson: boolean;
}

const COLORS = { ok: '#23b354', bad: '#e23a50', hand: '#338ced' };

/**
 * `enabled` = the user has said yes to the camera. Nothing is requested before that.
 * `preload` = load the tracking model early, so the camera view appears quickly after a yes.
 */
export function useHandTracking(options: TrackingOptions, enabled: boolean, preload = false) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const replayCanvasRef = useRef<HTMLCanvasElement | null>(null); // the same picture without anything drawn on it, for replays
  const optsRef = useRef(options);
  optsRef.current = options;

  const recorderRef = useRef(new FrameRecorder());
  const aspectRef = useRef(16 / 9);
  const flashesRef = useRef<Flash[]>([]);
  const keyLabelsRef = useRef<{ k: string; p: Pt }[]>([]);
  const keyMapRef = useRef<KeyboardMap | null>(null);
  const [landmarker, setLandmarker] = useState<HandDetector | null>(null);
  const [live, setLive] = useState(false); // the camera stream is playing
  const [session, setSession] = useState(0); // bumps when a new stream starts (camera switched)
  const [ready, setReady] = useState(false); // tracked frames are on screen: safe to reveal the camera view
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<CameraProblem | null>(null);
  const [confidence, setConfidence] = useState<number | null>(null);
  const [lighting, setLighting] = useState<Lighting>('ok');
  const [restarts, setRestarts] = useState(0); // bumps to start the camera and tracker afresh
  const watchdog = useRef(new Watchdog());
  const fail = useCallback((kind: keyof typeof CAMERA_MESSAGES) => {
    setProblem(kind);
    setError(CAMERA_MESSAGES[kind]);
    setLive(false);
    setReady(false);
  }, []);
  const status: TrackingStatus = !enabled ? 'off' : problem ? 'error' : !live ? 'starting-camera' : !landmarker ? 'loading-model' : 'running';
  const [hands, setHands] = useState<Hand[]>([]); // which hands are in view
  const [fps, setFps] = useState(0);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);

  // 1. Load the model once. A load started by `preload` is reused when the camera is enabled.
  const loadRef = useRef<Promise<HandDetector> | null>(null);
  useEffect(() => {
    if (!(enabled || preload) || landmarker) return;
    let cancelled = false;
    loadRef.current ??= createHandDetector();
    loadRef.current.then(
      (l) => !cancelled && setLandmarker(l),
      (e) => {
        loadRef.current = null; // let the next attempt retry
        console.error('Hand tracking did not load', e);
        if (!cancelled && enabled) fail('model');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [enabled, preload, restarts]); // eslint-disable-line react-hooks/exhaustive-deps
  const landmarkerRef = useRef<HandDetector | null>(null);
  landmarkerRef.current = landmarker;
  useEffect(() => () => landmarkerRef.current?.close(), []);
  /** Throw the tracker away; the next start loads a fresh one. */
  const dropTracker = useCallback(() => {
    landmarkerRef.current?.close();
    landmarkerRef.current = null;
    loadRef.current = null;
    setLandmarker(null);
  }, []);

  const clearPreview = useCallback(() => {
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.srcObject = null;
    }
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
  }, []);

  const releaseStream = (stream: MediaStream | null) => {
    stream?.getTracks().forEach((t) => t.stop());
  };

  // 2. Start the camera (restart when the chosen device changes, or after a recover).
  useEffect(() => {
    let stream: MediaStream | null = null;
    let cancelled = false;

    setProblem(null);
    setError(null);
    setLive(false);
    setReady(false);
    setHands([]);
    setConfidence(null);
    setFps(0);

    if (!enabled) {
      clearPreview();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      fail('other');
      return;
    }

    // Drop the old picture immediately so a restart never looks "frozen".
    clearPreview();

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
          releaseStream(s);
          return;
        }
        stream = s;
        // Camera unplugged, or permission revoked mid-session.
        s.getVideoTracks()[0]?.addEventListener('ended', () => {
          if (!cancelled) fail('ended');
        });
        const video = videoRef.current;
        if (!video) {
          releaseStream(s);
          return;
        }
        video.srcObject = s;
        try {
          await video.play();
        } catch (e) {
          // AbortError is normal when we tear down mid-start (toggle off/on).
          if (cancelled || (e instanceof DOMException && e.name === 'AbortError')) {
            releaseStream(s);
            return;
          }
          throw e;
        }
        if (cancelled) {
          releaseStream(s);
          clearPreview();
          return;
        }
        try {
          setDevices((await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'));
        } catch {
          /* device list is optional */
        }
        if (cancelled) {
          releaseStream(s);
          clearPreview();
          return;
        }
        setSession((n) => n + 1);
        setLive(true);
      })
      .catch((e: DOMException) => {
        releaseStream(stream);
        clearPreview();
        if (cancelled) return;
        console.error('Camera did not start', e);
        fail(problemFor(e.name));
      });

    return () => {
      cancelled = true;
      releaseStream(stream);
      // Only detach if this session still owns the element (a newer start may have replaced it).
      const video = videoRef.current;
      if (video && stream && video.srcObject === stream) {
        video.pause();
        video.srcObject = null;
      }
    };
  }, [options.deviceId, enabled, restarts, fail, clearPreview]);

  // Cameras and trackers can stop without saying so: restart once, then explain.
  const awaitingPictures = status === 'running'; // not while the person is still being asked for permission
  useEffect(() => {
    if (!awaitingPictures) return;
    watchdog.current.begin(performance.now());
    const id = window.setInterval(() => {
      const verdict = watchdog.current.check(performance.now(), document.hidden);
      if (verdict === 'ok') return;
      console.warn(`No camera pictures: ${verdict}`);
      dropTracker();
      setLive(false);
      setReady(false);
      clearPreview();
      if (verdict === 'give-up') return fail('frozen');
      setRestarts((n) => n + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [awaitingPictures, restarts, fail, dropTracker, clearPreview]);

  // 3. Detection + drawing loop.
  useEffect(() => {
    if (!landmarker || status !== 'running') return;
    const video = videoRef.current!;
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    const replay = (replayCanvasRef.current ??= document.createElement('canvas'));
    const replayCtx = replay.getContext('2d')!;
    const draw = new DrawingUtils(ctx);
    let raf = 0;
    let vfc = 0;
    let fallbackTimer = 0;
    let lastVideoTime = -1;
    let lastUiUpdate = 0;
    let frames = 0;
    let processed = 0;
    let fpsWindowStart = performance.now();
    let lastLightCheck = 0;
    const probe = document.createElement('canvas');
    probe.width = 32;
    probe.height = 18;
    const probeCtx = probe.getContext('2d', { willReadFrequently: true })!;

    // `captureT` is when the camera captured the frame (performance.now()
    // timeline) so it can be lined up with keystroke timestamps.
    let busy = false;
    let stopped = false;
    const process = async (captureT: number) => {
      if (busy || video.readyState < 2 || video.currentTime === lastVideoTime) return;
      lastVideoTime = video.currentTime;
      busy = true;
      let found: Awaited<ReturnType<HandDetector['detect']>> = null;
      try {
        found = await landmarker.detect(video, performance.now());
        if (found && !stopped) {
          show(captureT, found.result, found.picture);
          watchdog.current.progress(performance.now());
        }
      } catch (e) {
        console.warn('A camera frame could not be processed', e); // the watchdog acts if they all fail
      } finally {
        found?.done();
        busy = false;
      }
    };
    const show = (captureT: number, raw: HandResult, picture: CanvasImageSource) => {
      processed++;
      const now = performance.now();
      const { mirror, swapHands, showOverlay, firstPerson } = optsRef.current;
      const flipY = firstPerson ?? true;
      const w = video.videoWidth;
      const h = video.videoHeight;
      // When calibrated, zoom the live view to the keyboard so desk/background isn't wasted.
      const map = keyMapRef.current;
      const crop = map ? keyboardCrop(map) : null;
      const sx = crop ? Math.round(crop.x * w) : 0;
      const sy = crop ? Math.round(crop.y * h) : 0;
      const sw = crop ? Math.max(1, Math.round(crop.w * w)) : w;
      const sh = crop ? Math.max(1, Math.round(crop.h * h)) : h;
      if (canvas.width !== sw || canvas.height !== sh) {
        canvas.width = sw;
        canvas.height = sh;
        // The page sizes the video box to the (possibly cropped) picture shape.
        document.documentElement.style.setProperty('--cam-ar', String(sw / sh));
      }
      if (replay.width !== w || replay.height !== h) {
        replay.width = w;
        replay.height = h;
      }

      // Several people in view: keep the two largest (closest) hands.
      const keep = selectLargestHands(raw.landmarks, 2);
      const result: HandResult = { landmarks: keep.map((i) => raw.landmarks[i]), handedness: keep.map((i) => raw.handedness[i] ?? []) };
      // Landmarks remapped into the cropped view (DrawingUtils uses 0–1 of the canvas).
      const viewLm = result.landmarks.map((lm) =>
        lm.map((p) => ({ ...p, x: (p.x * w - sx) / sw, y: (p.y * h - sy) / sh })),
      );

      // Lighting check (twice a second): average brightness of a tiny copy of the frame.
      if (now - lastLightCheck > 500) {
        lastLightCheck = now;
        probeCtx.drawImage(video, 0, 0, 32, 18);
        const px = probeCtx.getImageData(0, 0, 32, 18).data;
        let lum = 0;
        for (let i = 0; i < px.length; i += 4) lum += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
        setLighting(classifyLighting(lum / (px.length / 4) / 255));
      }

      const sides = assignSides(result.landmarks.map((l) => l[0].x), mirror, swapHands);
      aspectRef.current = w / h; // full-frame aspect — attribution still uses raw landmark coords
      recorderRef.current.push({
        t: captureT,
        shownT: performance.now(),
        hands: result.landmarks.map((lm, i) => ({
          side: sides[i],
          lm: lm.map((p) => [p.x, p.y, p.z] as [number, number, number]),
          score: result.handedness[i]?.[0]?.score ?? 1,
        })),
      });
      ctx.save();
      if (mirror || flipY) {
        ctx.translate(mirror ? sw : 0, flipY ? sh : 0);
        ctx.scale(mirror ? -1 : 1, flipY ? -1 : 1);
      }
      ctx.drawImage(picture, sx, sy, sw, sh, 0, 0, sw, sh);
      replayCtx.drawImage(picture, 0, 0, w, h); // full frame for replays / drift checks
      if (showOverlay) {
        viewLm.forEach((lm) => {
          draw.drawConnectors(lm, HandLandmarker.HAND_CONNECTIONS, { color: COLORS.hand, lineWidth: 3 });
          draw.drawLandmarks(lm, { color: '#ffffff', fillColor: COLORS.hand, lineWidth: 1, radius: 4 });
        });
      }
      ctx.restore();

      const toView = (nx: number, ny: number): Pt => {
        const x = (nx * w - sx) / sw;
        const y = (ny * h - sy) / sh;
        return [mirror ? 1 - x : x, flipY ? 1 - y : y];
      };

      if (showOverlay) {
        ctx.font = '600 22px system-ui, sans-serif';
        ctx.textAlign = 'center';
        result.landmarks.forEach((lm, i) => {
          const [vx, vy] = toView(lm[0].x, lm[0].y);
          const x = vx * sw;
          const wristY = vy * sh;
          const y = flipY ? Math.max(28, wristY - 26) : Math.min(sh - 12, wristY + 34); // label just outside the wrist
          ctx.lineWidth = 4;
          ctx.strokeStyle = 'rgba(0,0,0,0.7)';
          ctx.strokeText(sides[i], x, y);
          ctx.fillStyle = '#ffffff';
          ctx.fillText(sides[i], x, y);
        });
      }

      // Calibrated key map: each letter where the app thinks that key is.
      if (optsRef.current.showKeyMap && keyLabelsRef.current.length) {
        ctx.font = '600 15px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const { k, p } of keyLabelsRef.current) {
          const [vx, vy] = toView(p[0] / (w / h), p[1]);
          const x = vx * sw;
          const y = vy * sh;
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
        const [vx, vy] = toView(tip.x, tip.y);
        const x = vx * sw;
        const y = vy * sh;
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

      if (processed === 2) setReady(true); // the first detection is slow; reveal once it's behind us
      frames++;
      if (now - fpsWindowStart >= 1000) {
        setFps((frames * 1000) / (now - fpsWindowStart));
        frames = 0;
        fpsWindowStart = now;
      }
      if (now - lastUiUpdate > 100) {
        lastUiUpdate = now;
        setConfidence(rollingConfidence(recorderRef.current.recent, captureT));
        const seen = [...sides].sort();
        setHands((h) => (h.join() === seen.join() ? h : seen));
      }
    };

    // Prefer requestVideoFrameCallback (gives the camera capture time); fall
    // back to requestAnimationFrame if it isn't supported or never fires.
    const rafLoop = () => {
      raf = requestAnimationFrame(rafLoop);
      process(performance.now());
    };
    if ('requestVideoFrameCallback' in video) {
      let fired = false;
      const onFrame = (now: number, meta: VideoFrameCallbackMetadata) => {
        fired = true;
        vfc = video.requestVideoFrameCallback(onFrame);
        const c = meta.captureTime;
        process(c !== undefined && c <= now && now - c < 500 ? c : now);
      };
      vfc = video.requestVideoFrameCallback(onFrame);
      fallbackTimer = window.setTimeout(() => {
        if (!fired) {
          video.cancelVideoFrameCallback(vfc);
          rafLoop();
        }
      }, 1500);
    } else {
      rafLoop();
    }
    return () => {
      stopped = true;
      busy = false;
      cancelAnimationFrame(raf);
      clearTimeout(fallbackTimer);
      if ('cancelVideoFrameCallback' in video) video.cancelVideoFrameCallback(vfc);
    };
  }, [landmarker, status, session]);

  const setKeyMap = useCallback((map: KeyboardMap | null) => {
    keyMapRef.current = map;
    keyLabelsRef.current = map
      ? Object.keys(LAYOUT)
          .filter((k) => /^[a-z;,./]$/.test(k))
          .map((k) => ({ k, p: keyPosition(map, k)! }))
      : [];
    // Reset the live aspect until the next frame sizes the crop.
    if (!map) document.documentElement.style.removeProperty('--cam-ar');
  }, []);

  const flashFinger = useCallback((finger: FingerId, ok: boolean, label: string) => {
    flashesRef.current = [...flashesRef.current.filter((f) => f.finger !== finger), { finger, ok, label, until: performance.now() + 450 }];
  }, []);

  /** Tear down and start again — used after a freeze, model failure, or explicit retry. */
  const recover = useCallback(() => {
    dropTracker();
    setLive(false);
    setReady(false);
    setProblem(null);
    setError(null);
    clearPreview();
    setRestarts((n) => n + 1);
  }, [dropTracker, clearPreview]);

  return { recover, where: landmarker?.where ?? null, videoRef, canvasRef, replayCanvasRef, status, error, hands, fps, devices, recorderRef, aspectRef, flashFinger, setKeyMap, problem, confidence, lighting, ready };
}
