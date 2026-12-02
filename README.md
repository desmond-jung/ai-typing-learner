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
2. **Calibrate fingers (once per camera setup, about 30 s):** click **Calibrate fingers** in the camera panel and press each key shown with the finger named. The app learns where every key is in the camera image, which makes finger detection much more accurate. It also fixes a swapped Left/Right automatically. Turn on **Key map** to check that the letters line up with your keyboard, and calibrate again if you move the camera or keyboard.
3. Pick a test in the settings bar:
   - `@ punctuation` and `# numbers` add capitals, punctuation and numbers to the text.
   - **time** mode runs 15, 30, 60 or 120 seconds. **words** mode gives 10, 25, 50 or 100 words. **custom** lets you paste your own text.
   - The caret can be a line, a block or an underline.
4. Type. Space moves to the next word, even halfway through one; skipped letters count as missed. Extra letters show in red. Backspace can return to a previous word only if it has a mistake, and `Ctrl+Backspace` deletes a whole word. The menus fade while you type (move the mouse to bring them back), and the camera panel stays visible with live posture warnings.
5. The results appear when you finish:
   - **Tiles:** wpm, accuracy, raw wpm, consistency, and characters (correct / incorrect / extra / missed).
   - **Speed over time:** net and raw WPM each second, with error markers and shaded seconds when your wrist was bent.
   - **What to work on:** a short, ranked list of plain-English findings, for example "You type **e** with your **left index**. It should be your left middle (6 of 6 times)", slow double letters, slow same-finger pairs, frequently missed keys, and wrist posture.
   - **Wrong fingers:** the keyboard coloured by the finger you used (✕ = wrong finger, bottom strip = correct finger), next to a table of each letter, the finger you used and the finger it should be. You can also switch the keyboard to time-to-press or miss-rate heatmaps.
   - **Double letters** (oo, ll, ss) and **same-finger pairs** (two different letters in a row that the chart gives to one finger, such as e→d or u→n, grouped by finger), each compared with how fast you switch between fingers.
   - **Replay your mistakes:** short clips of the camera view (with the tracking overlay) around each typo, wrong-finger press and big hesitation, looped and in slow motion if you like. Clips stay in memory and are discarded when you start the next test.

**Keys:** `Tab` starts a new test and `Esc` repeats the same text. Settings are remembered between visits.

## How it measures

| Metric | How |
|---|---|
| Time to press a key | The gap since the previous keystroke. Only clean transitions count: both keys correct, no backspace in between, and a gap of 2 s or less. |
| WPM / raw / accuracy | WPM is (correct characters + spaces after correct words) ÷ 5 per minute. Raw counts everything typed. Accuracy is correct keystrokes ÷ all keystrokes. |
| Consistency | How steady your raw speed was from second to second: 100% minus the coefficient of variation. |
| Wrist bent | The angle between the wrist→index-knuckle and wrist→pinky-knuckle lines (landmarks 0, 5 and 17). With an overhead camera, bending the wrist foreshortens the hand and widens this angle. Alerts fire when it moves more than 12° from your calibrated neutral. |
| Which finger pressed a key | Hand landmarks are recorded for every camera frame. For each key press, every fingertip's displacement from its rest pose (a median over a wide window, relative to its own hand) is weighted by how close in time it is to the press. A dip toward the keyboard counts extra. The finger with the strongest press motion is credited, and presses without a clear winner are left out. Space considers only thumbs. |
| Key positions (calibration) | During calibration, the instructed fingertip's position at each key press gives that key's location in the image. A projective transform (homography) from the standard staggered QWERTY grid is fitted to those points, with outliers dropped, so every key's position can be predicted. Left/Right labels are checked against which hand's finger actually moved. |
| Position vs motion | After calibration, the finger credited for a key press is mainly the fingertip nearest that key's position at that instant (this works even when you use the wrong finger, because the finger that pressed the key is the one on it), with motion as a tie-breaker. Without calibration it falls back to motion only, and finger results are marked as uncalibrated. |
| Correct finger | The standard QWERTY touch-typing chart taught by most typing courses: home row `ASDF`/`JKL;`, index fingers on the `F`/`J` bumps, each finger owning a diagonal column, thumbs on space. No formal standard exists (ISO 9995 covers key layout, not fingering). `b` and `6` are taught both ways, so either index finger is accepted for them. The full mapping is in `web/src/typing/fingerMap.ts`. |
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
