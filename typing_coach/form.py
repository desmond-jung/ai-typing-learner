"""Per-hand form tracking: smoothing, neutral-baseline calibration, alerts, stats."""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from .metrics import finger_lift_mm, wrist_angle


@dataclass
class FormConfig:
    calibration_frames: int = 60       # ~2 s at 30 fps of neutral posture
    bent_delta_deg: float = 12.0       # deviation from baseline that counts as "bent"
    lift_threshold_mm: float = 25.0    # average fingertip lift that counts as "high"
    smoothing: float = 0.3             # EMA alpha for displayed values


@dataclass
class HandState:
    calib_samples: list[float] = field(default_factory=list)
    baseline_angle: float | None = None
    smooth_angle: float | None = None
    smooth_lift: float | None = None
    angles: list[float] = field(default_factory=list)
    lifts: list[float] = field(default_factory=list)
    bent_frames: int = 0
    high_lift_frames: int = 0

    @property
    def calibrated(self) -> bool:
        return self.baseline_angle is not None


@dataclass
class HandReading:
    label: str
    angle: float
    lift_mm: float
    baseline: float | None
    calibrating: bool
    calib_progress: float
    wrist_bent: bool
    high_lift: bool


def _ema(prev: float | None, value: float, alpha: float) -> float:
    return value if prev is None else alpha * value + (1 - alpha) * prev


class FormTracker:
    """Feeds per-frame landmarks in, keeps session statistics per hand."""

    def __init__(self, config: FormConfig | None = None):
        self.config = config or FormConfig()
        self.hands: dict[str, HandState] = {}
        self.frames = 0
        self.frames_with_hands = 0

    def recalibrate(self) -> None:
        for state in self.hands.values():
            state.calib_samples.clear()
            state.baseline_angle = None

    def new_frame(self, any_hands: bool) -> None:
        self.frames += 1
        if any_hands:
            self.frames_with_hands += 1

    def update(self, label: str, image_pts: np.ndarray, world_pts: np.ndarray) -> HandReading:
        cfg = self.config
        state = self.hands.setdefault(label, HandState())

        angle = wrist_angle(image_pts)
        lift = finger_lift_mm(world_pts)
        state.smooth_angle = _ema(state.smooth_angle, angle, cfg.smoothing)
        state.smooth_lift = _ema(state.smooth_lift, lift, cfg.smoothing)

        calibrating = not state.calibrated
        if calibrating:
            state.calib_samples.append(angle)
            if len(state.calib_samples) >= cfg.calibration_frames:
                state.baseline_angle = float(np.median(state.calib_samples))

        wrist_bent = (
            state.calibrated
            and abs(state.smooth_angle - state.baseline_angle) > cfg.bent_delta_deg
        )
        high_lift = state.smooth_lift > cfg.lift_threshold_mm

        # Only record session stats once a baseline exists, so the summary
        # reflects actual typing rather than the calibration pose.
        if state.calibrated and not calibrating:
            state.angles.append(angle)
            state.lifts.append(lift)
            state.bent_frames += int(wrist_bent)
            state.high_lift_frames += int(high_lift)

        return HandReading(
            label=label,
            angle=state.smooth_angle,
            lift_mm=state.smooth_lift,
            baseline=state.baseline_angle,
            calibrating=calibrating,
            calib_progress=min(1.0, len(state.calib_samples) / cfg.calibration_frames),
            wrist_bent=bool(wrist_bent),
            high_lift=bool(high_lift),
        )

    def summary(self) -> dict:
        hands = {}
        for label, s in sorted(self.hands.items()):
            n = len(s.angles)
            hands[label] = {
                "samples": n,
                "baseline_angle_deg": s.baseline_angle,
                "avg_wrist_angle_deg": float(np.mean(s.angles)) if n else None,
                "max_wrist_deviation_deg": (
                    float(np.max(np.abs(np.array(s.angles) - s.baseline_angle))) if n else None
                ),
                "pct_time_wrist_bent": 100.0 * s.bent_frames / n if n else None,
                "avg_finger_lift_mm": float(np.mean(s.lifts)) if n else None,
                "p90_finger_lift_mm": float(np.percentile(s.lifts, 90)) if n else None,
                "pct_time_high_lift": 100.0 * s.high_lift_frames / n if n else None,
            }
        return {
            "frames": self.frames,
            "pct_frames_with_hands": 100.0 * self.frames_with_hands / self.frames if self.frames else 0.0,
            "hands": hands,
        }
