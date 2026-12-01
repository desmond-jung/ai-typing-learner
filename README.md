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
2. Pick a test in the settings bar:
   - `@ punctuation` and `# numbers` add capitals, punctuation and numbers to the text.
   - **time** mode runs 15, 30, 60 or 120 seconds. **words** mode gives 10, 25, 50 or 100 words. **custom** lets you paste your own text.
   - The caret can be a line, a block or an underline.
3. Type. Space moves to the next word, even halfway through one; skipped letters count as missed. Extra letters show in red. Backspace can return to a previous word only if it has a mistake, and `Ctrl+Backspace` deletes a whole word. The menus fade while you type (move the mouse to bring them back), and the camera panel stays visible with live posture warnings.
4. The results appear when you finish:
   - **wpm, accuracy, raw wpm, consistency**, and the character breakdown (correct / incorrect / extra / missed).
   - **Speed over time:** net and raw WPM each second, with error markers. Shaded bands show seconds when your wrist was bent.
   - **Keyboard heatmap:** the median time to press each key, or its miss rate.
   - **Slowest words, letter by letter:** each letter's time from the previous key, with the biggest hesitation highlighted. For example, in "good" a slow `d` means the o→d move is the problem.
   - **Slowest keys**, **most-missed keys** (with what you typed instead; letters typed when you should have pressed space are counted against space), and **slowest transitions**.
   - **Form while typing:** how much of the time each wrist was bent, and miss rate and speed with the wrist neutral vs bent.
   - **Practice weak keys** builds a drill from words that contain your worst keys.

**Keys:** `Tab` starts a new test and `Esc` repeats the same text. Settings are remembered between visits.

## How it measures

| Metric | How |
|---|---|
| Time to press a key | The gap since the previous keystroke. Only clean transitions count: both keys correct, no backspace in between, and a gap of 2 s or less. |
| WPM / raw / accuracy | WPM is (correct characters + spaces after correct words) ÷ 5 per minute. Raw counts everything typed. Accuracy is correct keystrokes ÷ all keystrokes. |
| Consistency | How steady your raw speed was from second to second: 100% minus the coefficient of variation. |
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
- `src/typing/`: the word-based typing engine, test settings, and text generation (word list, punctuation, numbers, drills)
- `src/analysis/`: post-test analysis
- `src/components/`: the typing test, camera panel and results UI
- `scripts/setup-assets.mjs`: runs automatically. It copies MediaPipe's WASM runtime and downloads the hand model into `public/mediapipe/`, so the app makes no CDN calls at runtime.
