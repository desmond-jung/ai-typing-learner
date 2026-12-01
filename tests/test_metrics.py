import numpy as np
import pytest

from typing_coach.form import FormConfig, FormTracker
from typing_coach.keylog import KeyEvent, typing_stats
from typing_coach.metrics import FINGERTIPS, angle_between, finger_lift_mm, wrist_angle
from typing_coach.summary import format_report


def flat_hand(tip_height=0.0):
    """Synthetic world landmarks: palm in the z=0 plane, camera looking down +z."""
    pts = np.zeros((21, 3))
    pts[5] = [0.03, -0.08, 0]   # index MCP
    pts[17] = [-0.03, -0.07, 0]  # pinky MCP
    for tip in FINGERTIPS:
        pts[tip] = [0, -0.15, -tip_height]  # toward the camera is -z
    return pts


def test_angle_between():
    assert angle_between(np.array([1, 0]), np.array([0, 1])) == pytest.approx(90)
    assert angle_between(np.array([0, 0]), np.array([0, 1])) == 0.0


def test_wrist_angle_widens_when_foreshortened():
    pts = np.zeros((21, 3))
    pts[0] = [0, 0, 0]
    pts[5] = [30, -100, 0]
    pts[17] = [-30, -100, 0]
    neutral = wrist_angle(pts)
    pts[[5, 17], 1] = -50  # hand appears shorter (wrist extended toward camera)
    assert wrist_angle(pts) > neutral + 10


@pytest.mark.parametrize("height_m, expected_mm", [(0.0, 0.0), (0.02, 20.0), (-0.01, -10.0)])
def test_finger_lift_signed(height_m, expected_mm):
    assert finger_lift_mm(flat_hand(height_m)) == pytest.approx(expected_mm)


def test_finger_lift_independent_of_mirroring():
    pts = flat_hand(0.02)
    pts[:, 0] *= -1  # mirroring flips the palm normal orientation
    assert finger_lift_mm(pts) == pytest.approx(20.0)


def test_tracker_calibrates_then_flags_bent():
    tracker = FormTracker(FormConfig(calibration_frames=5, smoothing=1.0, bent_delta_deg=10))
    img = np.zeros((21, 3))
    img[5] = [30, -100, 0]
    img[17] = [-30, -100, 0]
    world = flat_hand()
    for _ in range(5):
        r = tracker.update("Left", img, world)
    assert r.calibrating and tracker.hands["Left"].calibrated
    assert not tracker.update("Left", img, world).wrist_bent
    bent = img.copy()
    bent[[5, 17], 1] = -50
    assert tracker.update("Left", bent, world).wrist_bent
    s = tracker.summary()["hands"]["Left"]
    assert s["samples"] == 2 and s["pct_time_wrist_bent"] == pytest.approx(50)


def test_typing_stats():
    # 10 chars + 1 backspace at 0.2 s intervals, then a long pause, then 1 char.
    events = [KeyEvent(i * 0.2, c) for i, c in enumerate("hello worl") ]
    events.append(KeyEvent(2.0, "backspace"))
    events.append(KeyEvent(10.0, "d"))
    s = typing_stats(events)
    assert s["characters"] == 11 and s["backspaces"] == 1
    assert s["pauses_over_2s"] == 1
    assert s["active_typing_s"] == pytest.approx(2.0)
    assert s["gross_wpm"] == pytest.approx((11 / 5) / (2.0 / 60))
    assert s["accuracy_pct"] == pytest.approx(100 * (1 - 1 / 11))


def test_typing_stats_empty_and_report_renders():
    assert typing_stats([])["gross_wpm"] == 0.0
    tracker = FormTracker()
    report = {"duration_s": 1.0, "form": tracker.summary(), "typing": typing_stats([])}
    assert "session summary" in format_report(report)
