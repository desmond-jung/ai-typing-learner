# AI Typing Learner

A typing test with a live webcam coach. While you type, MediaPipe tracks your hands to see which finger presses each key. When you finish, it shows which keys, letter pairs and fingers you get wrong or are slow with. Everything runs locally in the browser, and the camera feed never leaves your machine.

## Run

Double-click `start-web.bat`, or run:

```
cd web
npm install   # first time only
npm run dev
```

It opens at http://localhost:5173. Allow camera access when the browser asks, and keep the terminal open while you use it.

## First run

The page opens on a typing test, centred, and a popup asks whether to use your camera. It asks on every visit (the browser's own permission prompt only appears the first time). Allow it and the text glides up while the camera view opens underneath. Click **Calibrate camera** on the camera picture for better finger detection. You can start typing at any point, with or without the camera. Clicking the title returns to the typing test from anywhere.

### When the camera isn't available

| Situation | What happens |
|---|---|
| Camera blocked, no webcam, or the camera unplugged mid-test | Typing keeps working. A line under the text says what happened, with **Try again**. |
| Browser without camera support | Classic typing-test mode with an explanation. |
| Phone or tablet | Same popup. Finger coaching works best on a computer, but you can still type. |
| Camera off by choice | The text stays centred with a **Turn on camera** button under it. The results swap the finger sections for a "What you're missing" teaser, while the keystroke-based patterns (double letters, same-finger pairs) still appear. |
| Poor tracking | A **hand tracking** percentage is always visible on the camera view (hands visible × tracker certainty, averaged over 2 s), with tips for darkness, backlight, or only one hand in view. The results show the test's confidence and flag a hand that was rarely visible. |
| Several people in frame | The two largest (closest) hands are tracked. |
| Switching windows or tabs mid-test | The test restarts with a notice, so the timing isn't distorted. |

## Using it

1. Point the camera at your hands on the keyboard, with both hands in view.
2. **Calibrate (once per camera setup):** click **Calibrate camera** on the camera picture (or under the text while the camera is off), then **Start**. You get 3 seconds to move your hands off the keys (they can stay in the picture), then the app finds the keyboard in the camera picture and draws the letters on your keys. Click **Looks right**, or correct it: **Turn upside down**, or drag the corners onto Q, P, Z and / (they snap to the keys). **Press keys instead** is the backup, and **Save picture** keeps the still if you want to report a miss. Calibration is remembered in this browser. The app compares the picture with how your keyboard looked when you calibrated, and asks you to calibrate again if the camera or keyboard has moved. The calibration window shows your tracked hands and the key letters; after it, the live view is plain. **Tracking overlay** and **Key map** bring them back.
3. Pick a test in the settings bar:
   - `@ punctuation` and `# numbers` add capitals, punctuation and numbers to the text.
   - **time** mode runs 15, 30, 60 or 120 seconds. **words** mode gives 10, 25, 50 or 100 words. **custom** lets you paste your own text.
   - The caret can be a line, a block or an underline.
4. Type. Space moves to the next word, even halfway through one; skipped letters count as missed. Extra letters show in red. Backspace can return to a previous word only if it has a mistake, and `Ctrl+Backspace` deletes a whole word. The menus fade while you type (move the mouse to bring them back), and the camera view stays visible. The finger credited with each press flashes green if it was the right one, red if not.
5. The results appear when you finish:
   - **Tiles:** wpm, accuracy, raw wpm, consistency, and characters (correct / incorrect / extra / missed).
   - **Speed over time:** net and raw WPM each second, with error markers.
   - **Your goals** (signed in): this test against your goals, and what in it would close the gap fastest, such as the time lost to typos or double letters.
   - **What keeps slowing you down** (signed in or not, from your third test): habits that show up again and again over your last 40 tests. These are letters, movements such as jumps between rows or two keys on one finger, slow word starts, and words that trip you up. Each says how much slower it is than normal for someone at your speed, whether it's improving, roughly how many wpm it costs, and has its own practice. Habits that go away are listed as fixed.
   - **In this test:** only what went wrong or was slow, in four groups: keys you press with the **wrong finger**, **double letters** (oo, ll), **same-finger pairs** (one finger types two letters in a row, such as e→d), and single **letters**. Each shows how often it was wrong and what you typed instead, or how much slower than usual it was (25% or more). One-off slips are left out.
   - **Wrong fingers:** the keyboard coloured by the finger you used (✕ = wrong finger, bottom strip = correct finger), next to a table of each letter, the finger you used and the finger it should be. You can also switch the keyboard to time-to-press or miss-rate heatmaps.
   - **Replay your mistakes:** short clips of the plain camera picture around each typo, wrong-finger press and big hesitation. Each one freezes for two seconds on the key press itself, then carries on and loops, in slow motion if you like. Click the picture to pause. Clips stay in memory and are discarded when you start the next test.

**Keys:** `Tab` starts a new test and `Esc` repeats the same text. Settings are remembered between visits.

## Lessons

**Lessons** in the top bar teaches touch typing from nothing: 38 lessons in seven parts, from where to rest your hands to your own speed goal, plus four that fix stubborn habits.

1. **Set-up.** One sentence about privacy before the camera is used, then: point the camera at your keyboard, check the 3D keyboard it made to match yours (type and colours; you can change both), rest your hands for two seconds so the guide hands match yours, and copy a line for 30 seconds to choose where you start. It all works without a camera too, but then only the keys are checked.
2. **A lesson has four steps.** *Watch* the guide hands (replay, slow motion, drag to look around), *copy* them, *practise* short drills, then a *check* with no guide hands. The check usually asks for 90% right fingers over 20 presses. Miss it and you get one short drill on your worst key and one more try.
3. **The coach only corrects what it's sure of.** A clear wrong finger gets a correction. An unclear one gets a question, or nothing, and doesn't count. If the camera loses your hands the drill pauses; after three times it offers the keyboard only.
4. **Keys have three states:** not learned, learning (yellow) and mastered (green: passed in two separate sessions, and used in the last week). Click a yellow key for a short drill on it.
5. **Sessions are short:** a one-minute warm-up, a lesson, a five-line recap. After 15 minutes it suggests stopping.

Settings has the camera accuracy check, your own fingering, sounds, spoken keys, text size, high contrast, the speed goal, and saving or loading your progress as a file. Progress is kept in this browser (IndexedDB), separately from your profile, and never includes pictures.

How it was built, and what still needs testing with real hands: [docs/AUDIT.md](docs/AUDIT.md).

## Your profile

**Sign in** (top right) opens a profile page where you set goals for speed, accuracy, right-finger share and tests a day, and see your progress, weakest letters and past tests. Until you have 5 tests of your own it opens on made-up sample results, clearly marked; **My tests / Sample** switches between them.

There is no server yet. The profile, goals and up to 500 past tests are kept in this browser only, so they don't follow you to another device. Tests taken before signing in are added to the profile when you do. Practice drills aren't counted. `web/src/profile/store.ts` is the one place to swap in a database.

### Turning on Google sign-in (once)

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and fill in the OAuth consent screen (an app name and your email are enough).
2. Under **Credentials**, create an **OAuth client ID** of type **Web application**. Add `http://localhost` and `http://localhost:5173` as authorised JavaScript origins, plus your site's address when you publish it.
3. Copy `web/.env.example` to `web/.env.local`, paste the client ID after `VITE_GOOGLE_CLIENT_ID=`, and restart `npm run dev`.

Without it, the sign-in window offers a profile on this device instead. Google's script is only loaded when the sign-in window opens. The browser can't verify Google's token securely, so once there is a server it must check the token itself.

## How it measures

| Metric | How |
|---|---|
| Time to press a key | The gap since the previous keystroke. Only clean transitions count: both keys correct, no backspace in between, and a gap of 2 s or less. |
| WPM / raw / accuracy | WPM is (correct characters + spaces after correct words) ÷ 5 per minute. Raw counts everything typed. Accuracy is correct keystrokes ÷ all keystrokes. |
| Consistency | How steady your raw speed was from second to second: 100% minus the coefficient of variation. |
| Which finger pressed a key | Hand landmarks are recorded for every camera frame. For each key press, every fingertip's displacement from its rest pose (a median over a wide window, relative to its own hand) is weighted by how close in time it is to the press. A dip toward the keyboard counts extra. The finger with the strongest press motion is credited, and presses without a clear winner are left out. Space considers only thumbs. |
| Key positions (calibration) | Found in a still picture (`web/src/vision/detectKeyboard.ts`, run in a worker): keycap and letter shapes are matched to the standard staggered QWERTY grid, following slight lens bend, and then the picture under all 26 letter keys is compared with the letters themselves to settle which key is which and which way up it is. The user confirms the result, and shapes no camera could see are refused. Fingertips appear slightly above the keycaps, so after a test of 20+ letters the app learns that shift from which fingertips were nearest each pressed key. The backup method measures fingertip positions at 30 guided key presses. Either way a projective transform (homography) gives every key's position, and left/right hands follow from which way the keyboard runs. |
| Position vs motion | After calibration, the finger credited for a key press is mainly the fingertip nearest that key's position at that instant (this works even when you use the wrong finger, because the finger that pressed the key is the one on it), with motion as a tie-breaker. Without calibration it falls back to motion only, and finger results are marked as uncalibrated. |
| Correct finger | The standard QWERTY touch-typing chart taught by most typing courses: home row `ASDF`/`JKL;`, index fingers on the `F`/`J` bumps, each finger owning a diagonal column, thumbs on space. No formal standard exists (ISO 9995 covers key layout, not fingering). `b` and `6` are taught both ways, so either index finger is accepted for them. The full mapping is in `web/src/typing/fingerMap.ts`. |

## Putting it online

The app is a static site. On [Vercel](https://vercel.com):

1. Import the GitHub repository and set **Root Directory** to `web`. The build settings are picked up from `web/vercel.json`.
2. Optional environment variables (see `web/.env.example`): `VITE_GOOGLE_CLIENT_ID` for Google sign-in and `VITE_CONTACT_EMAIL` for the privacy page. The "Send feedback" link appears once `VITE_CONTACT_EMAIL` or `VITE_FEEDBACK_URL` (a form) is set.
3. For Google sign-in, add the site's address to the client ID's authorised JavaScript origins.

Any other host works if it serves `web/dist` over https (the camera needs it) and sends the headers in `web/vercel.json`. To try the built site with those headers locally: `npm run build && npm run preview`.

The privacy page (`#privacy`, `web/src/components/PrivacyPage.tsx`) describes what the app stores and sends. Update it whenever that changes. MediaPipe's own usage reporting is blocked (`web/src/vision/noTelemetry.ts`).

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
  - `habits.ts` finds habits over many tests; `usual.ts` holds what's normal at each speed. Those averages come from a sample of the [136 Million Keystrokes](https://userinterfaces.aalto.fi/136Mkeystrokes/) dataset (Dhakal, Feit, Kristensson and Oulasvirta, CHI 2018), which is free for research and non-commercial use with attribution. Replace them, or ask the authors, before selling anything built on them.
- `src/profile/`: sign-in, goals, past tests and the goal tips
- `src/tutorial/`: the lessons. `contracts.ts` holds the shared types; `content/` the lessons and every sentence the coach says; `engine/` the rules (no screen, no camera); `tracking/` the link to the camera; `stage3d/` the keyboard and guide hands; `store/` saving; `ui/` the screens
- `src/components/`: the typing test, camera panel and results UI
- `assets/blender/`: working Blender files, not used by the app (kept locally, not in the repository)

In development, `/?fake#lessons` replaces the camera with a scripted one (`window.__atlFake`) for automated tests.
- `scripts/setup-assets.mjs`: runs automatically. It copies MediaPipe's WASM runtime and downloads the hand model into `public/mediapipe/`, so the app makes no CDN calls at runtime.
