"""Background keystroke logger and typing statistics.

Keystrokes are kept in memory for the session only. Note that pynput hooks the
keyboard system-wide while the session runs, so avoid typing passwords.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass

import numpy as np

# Pauses longer than this are treated as breaks and excluded from active time.
IDLE_GAP_S = 2.0


@dataclass(frozen=True)
class KeyEvent:
    t: float   # time.perf_counter() seconds
    key: str   # printable character, or a name like "backspace", "space", "shift"


def key_to_str(key) -> str:
    char = getattr(key, "char", None)
    if char is not None:
        return char
    name = getattr(key, "name", None)
    return name if name else str(key)


class KeyLogger:
    def __init__(self, on_quit=None):
        self._events: list[KeyEvent] = []
        self._lock = threading.Lock()
        self._listener = None
        self._hotkeys = None
        self._on_quit = on_quit

    def start(self) -> None:
        from pynput import keyboard

        self._listener = keyboard.Listener(on_press=self._on_press)
        self._listener.daemon = True
        self._listener.start()
        if self._on_quit:
            self._hotkeys = keyboard.GlobalHotKeys({"<ctrl>+<shift>+q": self._on_quit})
            self._hotkeys.daemon = True
            self._hotkeys.start()

    def stop(self) -> None:
        for listener in (self._listener, self._hotkeys):
            if listener:
                listener.stop()

    def _on_press(self, key) -> None:
        event = KeyEvent(time.perf_counter(), key_to_str(key))
        with self._lock:
            self._events.append(event)

    @property
    def events(self) -> list[KeyEvent]:
        with self._lock:
            return list(self._events)


def typing_stats(events: list[KeyEvent]) -> dict:
    """WPM / accuracy estimates from free typing (no reference text).

    - Characters = printable keys + space; corrections = backspaces.
    - Net characters = characters - 2*backspaces (each correction removes a
      wrong char and costs the retype), floored at 0.
    - WPM uses the standard 5 chars/word over *active* typing time (pauses
      longer than IDLE_GAP_S are dropped).
    - Accuracy proxy = 1 - backspaces / characters.
    """
    chars = sum(1 for e in events if len(e.key) == 1 or e.key == "space")
    backspaces = sum(1 for e in events if e.key == "backspace")

    times = np.array([e.t for e in events])
    gaps = np.diff(times) if len(times) > 1 else np.array([])
    active_gaps = gaps[gaps <= IDLE_GAP_S]
    active_s = float(active_gaps.sum())

    net_chars = max(0, chars - 2 * backspaces)
    minutes = active_s / 60.0
    return {
        "keystrokes": len(events),
        "characters": chars,
        "backspaces": backspaces,
        "active_typing_s": active_s,
        "gross_wpm": (chars / 5) / minutes if minutes > 0 else 0.0,
        "net_wpm": (net_chars / 5) / minutes if minutes > 0 else 0.0,
        "accuracy_pct": 100.0 * max(0.0, 1 - backspaces / chars) if chars else None,
        "mean_interkey_ms": float(active_gaps.mean() * 1000) if len(active_gaps) else None,
        "pauses_over_2s": int((gaps > IDLE_GAP_S).sum()),
    }
