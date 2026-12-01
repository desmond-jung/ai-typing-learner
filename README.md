# AI Typing Learner

A typing test with a live webcam coach. While you type, MediaPipe tracks your hands to check wrist and finger posture. When you finish, it shows which keys, letters and key transitions slow you down. Everything runs locally in the browser, and the camera feed never leaves your machine.

## Run

Double-click `start-web.bat`, or run:

```
cd web
npm install   # first time only
npm run dev
```

It opens at http://localhost:5173. Allow camera access when the browser asks, and keep the terminal open while you use it.

## Using it

1. Point the camera at your hands on the keyboard. Each hand card turns yellow while it calibrates. Hold a relaxed typing posture until both cards turn green.
2. Type the words on screen. The camera panel shows the tracking live, and warnings appear above the text if a wrist bends or your fingers lift.
3. The results appear when you finish:
   - **Keyboard heatmap:** the median time to press each key, or its miss rate. Hover a key for details.
   - **Slowest words, letter by letter:** each letter's time from the previous key, with the biggest hesitation highlighted. For example, in "good" a slow `d` means the o→d move is the problem.
   - **Slowest keys**, **most-missed keys** (with what you typed instead), and **slowest transitions** between key pairs.
   - **Form while typing:** how much of the time each wrist was bent, and miss rate and speed with the wrist neutral vs bent.
   - **Practice weak keys** builds a drill from words that contain your worst keys.

**Keys:** `Tab` restarts the same text and `Esc` gives new text. Camera options are in the panel: choose a camera, mirror, swap left/right if your camera faces the other way, toggle the overlay, and recalibrate.

## How it measures

| Metric | How |
|---|---|
| Time to press a key | The gap since the previous keystroke. Only clean transitions count: both keys correct, no backspace in between, and a gap of 2 s or less. |
| WPM / accuracy | WPM is correct characters ÷ 5 per minute. Accuracy is correct keystrokes ÷ all keystrokes. |
| Wrist bent | The angle between the wrist→index-knuckle and wrist→pinky-knuckle lines (landmarks 0, 5 and 17). With an overhead camera, bending the wrist foreshortens the hand and widens this angle. Alerts fire when it moves more than 12° from your calibrated neutral. |
| Finger lift | The average height of the fingertips above the palm plane, from MediaPipe's 3D landmarks, in mm. It comes from a single camera, so treat it as a trend rather than a measurement. |

## Development

```
cd web
npm test            # unit tests (analysis, typing logic, landmark math)
npm run typecheck
npm run build
```

- `src/vision/`: camera and MediaPipe hand tracking, landmark math, calibration
- `src/typing/`: the typing test state machine and word lists
- `src/analysis/`: post-test analysis
- `src/components/`: the typing test, camera panel and results UI
- `scripts/setup-assets.mjs`: runs automatically. It copies MediaPipe's WASM runtime and downloads the hand model into `public/mediapipe/`, so the app makes no CDN calls at runtime.
