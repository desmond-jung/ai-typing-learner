"""Post-session report: printed to the console and saved as JSON."""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path


def _fmt(value, unit: str = "", digits: int = 1) -> str:
    if value is None:
        return "n/a"
    if isinstance(value, float):
        return f"{value:.{digits}f}{unit}"
    return f"{value}{unit}"


def format_report(report: dict) -> str:
    lines = ["", "=" * 52, " AI Typing Learner - session summary", "=" * 52]
    lines.append(f" Duration: {_fmt(report['duration_s'], ' s')}")

    form = report["form"]
    lines.append(f" Frames: {form['frames']}  (hands visible {_fmt(form['pct_frames_with_hands'], '%')})")
    if not form["hands"]:
        lines.append(" No hands were detected after calibration.")
    for label, h in form["hands"].items():
        lines += [
            f"\n [{label} hand]  {h['samples']} samples",
            f"   Wrist angle: avg {_fmt(h['avg_wrist_angle_deg'], 'deg')}"
            f"  (neutral {_fmt(h['baseline_angle_deg'], 'deg')}, max dev {_fmt(h['max_wrist_deviation_deg'], 'deg')})",
            f"   Wrist bent: {_fmt(h['pct_time_wrist_bent'], '% of time')}",
            f"   Finger lift: avg {_fmt(h['avg_finger_lift_mm'], ' mm')}, p90 {_fmt(h['p90_finger_lift_mm'], ' mm')}"
            f"  (high lift {_fmt(h['pct_time_high_lift'], '% of time')})",
        ]

    t = report.get("typing")
    if t is None:
        lines.append("\n Keystroke logging disabled.")
    else:
        lines += [
            "\n [Typing]",
            f"   Keystrokes: {t['keystrokes']}  chars: {t['characters']}  backspaces: {t['backspaces']}",
            f"   WPM: gross {_fmt(t['gross_wpm'])}, net {_fmt(t['net_wpm'])}"
            f"  over {_fmt(t['active_typing_s'], ' s')} active",
            f"   Accuracy (backspace proxy): {_fmt(t['accuracy_pct'], '%')}",
            f"   Mean inter-key interval: {_fmt(t['mean_interkey_ms'], ' ms', 0)}  pauses >2s: {t['pauses_over_2s']}",
        ]

    tips = coaching_tips(report)
    if tips:
        lines.append("\n [Tips]")
        lines += [f"   - {tip}" for tip in tips]
    lines.append("=" * 52)
    return "\n".join(lines)


def coaching_tips(report: dict) -> list[str]:
    tips = []
    for label, h in report["form"]["hands"].items():
        if (h["pct_time_wrist_bent"] or 0) > 20:
            tips.append(f"{label} wrist was bent {h['pct_time_wrist_bent']:.0f}% of the time - keep it level and floating.")
        if (h["pct_time_high_lift"] or 0) > 20:
            tips.append(f"{label} fingers lifted high {h['pct_time_high_lift']:.0f}% of the time - keep fingertips close to the keys.")
    t = report.get("typing")
    if t and t["accuracy_pct"] is not None and t["accuracy_pct"] < 92:
        tips.append("Lots of corrections - slow down slightly; accuracy first, speed follows.")
    return tips


def save_report(report: dict, directory: Path) -> Path:
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / f"session_{datetime.now():%Y%m%d_%H%M%S}.json"
    path.write_text(json.dumps(report, indent=2))
    return path
