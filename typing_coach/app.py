"""Webcam loop: MediaPipe hand landmarks + live form metrics + keystroke logging.

Run with:  python -m typing_coach
"""

from __future__ import annotations

import argparse
import threading
import time
import urllib.request
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks.python import BaseOptions
from mediapipe.tasks.python import vision

from .form import FormConfig, FormTracker, HandReading
from .keylog import KeyLogger, typing_stats
from .summary import format_report, save_report

ROOT = Path(__file__).resolve().parent.parent
MODEL_PATH = ROOT / "models" / "hand_landmarker.task"
MODEL_URL = (
    "https://storage.googleapis.com/mediapipe-models/hand_landmarker/"
    "hand_landmarker/float16/latest/hand_landmarker.task"
)
WINDOW = "AI Typing Learner"
ALERT_COOLDOWN_S = 3.0

GREEN, RED, YELLOW, WHITE = (80, 200, 80), (60, 60, 230), (0, 210, 230), (255, 255, 255)


def ensure_model(path: Path) -> Path:
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        print(f"Downloading hand landmark model to {path} ...")
        urllib.request.urlretrieve(MODEL_URL, path)
    return path


def make_landmarker(model: Path) -> vision.HandLandmarker:
    options = vision.HandLandmarkerOptions(
        base_options=BaseOptions(model_asset_path=str(model)),
        running_mode=vision.RunningMode.VIDEO,
        num_hands=2,
        min_hand_detection_confidence=0.7,
        min_hand_presence_confidence=0.5,
        min_tracking_confidence=0.5,
    )
    return vision.HandLandmarker.create_from_options(options)


def put_text(frame, text, org, color=WHITE, scale=0.6):
    cv2.putText(frame, text, org, cv2.FONT_HERSHEY_SIMPLEX, scale, (0, 0, 0), 4, cv2.LINE_AA)
    cv2.putText(frame, text, org, cv2.FONT_HERSHEY_SIMPLEX, scale, color, 1, cv2.LINE_AA)


def draw_reading(frame, r: HandReading, anchor: tuple[int, int]) -> None:
    x, y = anchor
    put_text(frame, f"{r.label} hand", (x, y), YELLOW)
    if r.calibrating:
        put_text(frame, f"Calibrating neutral... {r.calib_progress:.0%}", (x, y + 22), YELLOW)
        put_text(frame, f"Wrist {r.angle:.0f}deg  Lift {r.lift_mm:+.0f}mm", (x, y + 44))
        return
    put_text(frame, f"Wrist {r.angle:.0f}deg (neutral {r.baseline:.0f})", (x, y + 22),
             RED if r.wrist_bent else GREEN)
    put_text(frame, f"Lift {r.lift_mm:+.0f}mm", (x, y + 44), RED if r.high_lift else GREEN)
    alerts = [msg for flag, msg in ((r.wrist_bent, "WRIST BENT"), (r.high_lift, "FINGERS HIGH")) if flag]
    if alerts:
        put_text(frame, " / ".join(alerts), (x, y + 70), RED, 0.8)


def parse_args(argv=None):
    p = argparse.ArgumentParser(description="Webcam typing form coach (MVP)")
    p.add_argument("--camera", type=int, default=0, help="camera index (default 0)")
    p.add_argument("--width", type=int, default=1280)
    p.add_argument("--height", type=int, default=720)
    p.add_argument("--no-mirror", action="store_true", help="don't mirror the preview")
    p.add_argument("--no-keylog", action="store_true", help="disable keystroke logging")
    p.add_argument("--bent-delta", type=float, default=12.0,
                   help="degrees away from neutral wrist angle that counts as bent")
    p.add_argument("--lift-threshold", type=float, default=25.0,
                   help="average fingertip lift (mm) that counts as high")
    p.add_argument("--calib-frames", type=int, default=60, help="frames used for neutral calibration")
    p.add_argument("--no-console-alerts", action="store_true")
    p.add_argument("--sessions-dir", type=Path, default=ROOT / "sessions")
    p.add_argument("--no-save", action="store_true", help="don't save the session JSON")
    return p.parse_args(argv)


def run(argv=None) -> int:
    args = parse_args(argv)
    model = ensure_model(MODEL_PATH)

    # Default backend (MSMF on Windows) delivers ~30 fps at 720p; DirectShow is
    # much slower at that resolution on many webcams.
    cap = cv2.VideoCapture(args.camera)
    if not cap.isOpened():
        print(f"Could not open camera {args.camera}. Try --camera 1.")
        return 1
    cap.set(cv2.CAP_PROP_FRAME_WIDTH, args.width)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, args.height)

    tracker = FormTracker(FormConfig(
        calibration_frames=args.calib_frames,
        bent_delta_deg=args.bent_delta,
        lift_threshold_mm=args.lift_threshold,
    ))

    quit_event = threading.Event()
    keylogger = None
    if not args.no_keylog:
        keylogger = KeyLogger(on_quit=quit_event.set)
        keylogger.start()

    print("Session started. Hold a neutral typing posture for ~2 s to calibrate, then type.")
    print("Quit: Esc in the video window or Ctrl+Shift+Q anywhere.  Recalibrate: 'c' in the window.")

    last_alert: dict[str, float] = {}
    start = time.perf_counter()
    last_ts_ms = -1
    mirror = not args.no_mirror

    with make_landmarker(model) as landmarker:
        while not quit_event.is_set():
            ok, frame = cap.read()
            if not ok:
                print("Camera frame grab failed; stopping.")
                break
            if mirror:
                frame = cv2.flip(frame, 1)
            h, w = frame.shape[:2]

            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
            ts_ms = max(last_ts_ms + 1, int((time.perf_counter() - start) * 1000))
            last_ts_ms = ts_ms
            result = landmarker.detect_for_video(image, ts_ms)

            tracker.new_frame(bool(result.hand_landmarks))
            for i, landmarks in enumerate(result.hand_landmarks):
                vision.drawing_utils.draw_landmarks(
                    frame, landmarks, vision.HandLandmarksConnections.HAND_CONNECTIONS,
                    vision.drawing_styles.get_default_hand_landmarks_style(),
                    vision.drawing_styles.get_default_hand_connections_style(),
                )
                label = result.handedness[i][0].category_name if result.handedness else f"Hand{i}"
                if mirror:  # handedness assumes an un-mirrored image
                    label = {"Left": "Right", "Right": "Left"}.get(label, label)

                image_pts = np.array([[lm.x * w, lm.y * h, lm.z * w] for lm in landmarks])
                world_pts = np.array([[lm.x, lm.y, lm.z] for lm in result.hand_world_landmarks[i]])
                reading = tracker.update(label, image_pts, world_pts)

                anchor = (10, 30) if label == "Left" else (w - 330, 30)
                draw_reading(frame, reading, anchor)

                if not args.no_console_alerts and (reading.wrist_bent or reading.high_lift):
                    now = time.perf_counter()
                    if now - last_alert.get(label, 0) > ALERT_COOLDOWN_S:
                        last_alert[label] = now
                        issues = [m for f, m in ((reading.wrist_bent, "wrist bent"),
                                                 (reading.high_lift, "fingers lifting high")) if f]
                        print(f"[{now - start:6.1f}s] {label}: {', '.join(issues)}")

            elapsed = time.perf_counter() - start
            footer = f"{elapsed:5.0f}s"
            if keylogger:
                footer += f"  keys: {len(keylogger.events)}"
            footer += "   Esc/Ctrl+Shift+Q quit   c recalibrate"
            put_text(frame, footer, (10, h - 15), WHITE, 0.5)
            cv2.imshow(WINDOW, frame)

            key = cv2.waitKey(1) & 0xFF
            if key == 27:
                break
            if key == ord("c"):
                tracker.recalibrate()
                print("Recalibrating neutral posture...")
            if cv2.getWindowProperty(WINDOW, cv2.WND_PROP_VISIBLE) < 1:
                break

    duration = time.perf_counter() - start
    cap.release()
    cv2.destroyAllWindows()
    if keylogger:
        keylogger.stop()

    report = {
        "duration_s": duration,
        "form": tracker.summary(),
        "typing": typing_stats(keylogger.events) if keylogger else None,
    }
    print(format_report(report))
    if not args.no_save:
        print(f"Saved: {save_report(report, args.sessions_dir)}")
    return 0
