# AI Typing Learner

A real-time typing form coach that uses a normal webcam and MediaPipe hand landmarks to watch wrist and finger posture while you type. Everything runs locally and no video is saved or sent anywhere.

There are two versions:
- **Web app (`web/`, the main one):** a typing test with a live camera panel and hand tracking beside it, plus per-key analysis afterwards.
- **Python prototype (`typing_coach/`):** the original MVP. It shows a camera window and runs alongside any typing site.

## Web app

**Start:** double-click `start-web.bat`, or run `cd web`, then `npm install` (first time only), then `npm run dev`. It opens at http://localhost:5173. Allow camera access when the browser asks.

1. Point the camera at your hands on the keyboard. Each hand card turns yellow while it calibrates. Hold a relaxed typing posture until both cards turn green.
2. Type the words on screen. The camera panel shows the tracking live, and warnings appear above the text if a wrist bends or your fingers lift.
3. The results appear when you finish:
   - **Keyboard heatmap:** the median time to press each key, or its miss rate. Hover a key for details.
   - **Slowest words, letter by letter:** each letter's time from the previous key, with the biggest hesitation highlighted. For example, in "good" a slow `d` means the o→d move is the problem.
   - **Slowest keys**, **most-missed keys** (with what you typed instead), and **slowest transitions** between key pairs.
   - **Form while typing:** how much of the time each wrist was bent, and miss rate and speed with the wrist neutral vs bent.
   - **Practice weak keys** builds a drill from words that contain your worst keys.

**Keys:** `Tab` restarts the same text and `Esc` gives new text. Camera options are in the panel: choose a camera, mirror, swap left/right if your camera faces the other way, toggle the overlay, and recalibrate.

**Timing model:** a key's "time to press" is the gap since the previous keystroke. Only clean transitions count toward speed: both keys correct, no backspace in between, and the gap no longer than 2 s.

**Dev:** `npm test` runs the unit tests, `npm run typecheck` checks types, and `npm run build` makes a production build. `scripts/setup-assets.mjs`, which runs automatically, copies MediaPipe's WASM runtime and the hand model into `public/mediapipe/`, so the app makes no CDN calls.

## Python prototype

### Setup (Windows)

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
```

The hand model (`models/hand_landmarker.task`, about 7.8 MB) downloads automatically on the first run.

### Run

```powershell
.venv\Scripts\python -m typing_coach
```

1. Point the webcam down at the keyboard, either from overhead or slightly in front. Both hands should be in view, the lighting should be even, and there shouldn't be strong backlight.
2. **Calibrate.** For the first ~2 s, rest your hands in a comfortable, neutral typing posture. Each hand gets its own neutral wrist-angle baseline. Press `c` in the video window to recalibrate.
3. Type in any other window, such as a typing-test site. The overlay shows each hand's wrist angle and finger lift, and turns red when something is off. Console alerts are rate-limited to one every 3 s per hand.
4. To quit, press **Esc** in the video window, press **Ctrl+Shift+Q** anywhere, or close the window. The summary is printed and saved to `sessions/session_*.json`.

Useful flags: `--camera 1`, `--no-keylog`, `--bent-delta 15`, `--lift-threshold 30`, `--no-mirror`, `--no-save`. Run with `--help` to see them all.

> **Privacy:** the keystroke logger (pynput) hooks the keyboard system-wide while a session runs. Don't type passwords during a session. Keystrokes are only kept in memory, and the saved JSON contains aggregate stats only.

### Metrics

| Metric | How | Notes |
|---|---|---|
| Wrist angle | Angle between the wrist→index-MCP and wrist→pinky-MCP vectors (landmarks 0, 5, 17), in aspect-corrected pixels | With an overhead camera, bending the wrist foreshortens the hand, which widens this projected angle. Because the absolute value depends on the camera, alerts fire on deviation from your calibrated neutral (default ±12°). |
| Finger lift | Average signed height of the fingertips (4, 8, 12, 16, 20) above the palm plane (0, 5, 17), from MediaPipe's 3D world landmarks, in mm | Positive means lifted and negative means curled. This assumes the camera sees the back of the hand. Depth comes from one camera, so treat it as a trend rather than a ruler. |
| WPM | (chars ÷ 5) ÷ active minutes; gaps over 2 s are excluded | Gross and net WPM are both reported. Net WPM subtracts 2 chars for each backspace. |
| Accuracy | 1 − backspaces ÷ chars | A proxy, because free typing has no reference text. |

### Layout

```
typing_coach/
  app.py      webcam loop, MediaPipe HandLandmarker, overlay, CLI
  metrics.py  pure landmark math (wrist angle, finger lift)
  form.py     per-hand smoothing, calibration, thresholds, session stats
  keylog.py   background pynput logger + typing stats
  summary.py  console report, tips, JSON save
tests/        unit tests (no camera needed): .venv\Scripts\python -m pytest
```

### Notes

- The spec's starter code uses `mp.solutions.hands`. MediaPipe 1.x has removed that API, so this project uses the Tasks API (`vision.HandLandmarker` in VIDEO mode).
- On Windows the default OpenCV backend (Media Foundation) gives about 30 fps at 720p. DirectShow was about 8 fps on the dev machine.

## Next steps (from the spec)

Home-row drift (`metrics.hand_center_x` is stubbed), saving clips when the wrist is bent, slow bigrams and weak keys, correlating form spikes with typing slowdowns, drills, and packaging as a desktop app.
