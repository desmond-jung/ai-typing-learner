# Lessons: audit and decisions

Written for the coding spec "Build the 3D Typing Tutorial" (December 2026).

## What was already here

React 19, TypeScript 5.9, Vite 8, plain CSS, no server. Hands are tracked by MediaPipe Hand Landmarker (21 points per hand, two hands) in the browser. The keyboard is found in a still picture. The finger behind each press is worked out from where the fingertips were and how they moved around the keydown.

**Recommendation, and what was done:** build the lessons into this app and reuse its tracking through one adapter (`src/tutorial/tracking/live-adapter.ts`).

## Measured

On the development PC, in headless Chrome, with the real tracker running on a moving photo of two hands. Not measured on a typical laptop.

| | Budget | Measured |
|---|---|---|
| Stage frame rate with tracking on | 60 fps, never under 50 | about 170 fps (95% of frames within 6 ms) |
| Tracking rate | 25–30 a second | 30 a second |
| Key press to finger verdict on screen | under 100 ms | about 70 ms (a slow camera can take up to about 200 ms) |
| Scene | under 150k triangles, 40 draw calls | 51k, 12 |
| Models | under 3 MB | 0.3 MB |
| First download, compressed | under 500 KB | 160 KB (the lessons and three.js add 210 KB when opened) |

Hand tracking moved into a Web Worker for this. On the main thread it blocked the page for about 450 ms of every second; now it is about 30 ms. It falls back to the main thread where a worker can't run.

## Where this differs from the spec, and why

| Spec | Here | Why |
|---|---|---|
| Tailwind, shadcn, Motion | The app's own CSS and cream/orange look | The lessons should look like the rest of the app |
| React Three Fiber, Drei | three.js directly, in one scene class | Nothing in the scene needs React, and it avoids two libraries |
| Zustand, Zod, Dexie, Howler, Comlink | Small modules in the app | Each was needed for one small job |
| One Blender model per keyboard | Keyboards built from layout tables (`stage3d/layouts.ts`) | Nine layouts, always exact, nothing to download |
| Recorded hand animations | Fingers posed live to reach any key | Any finger can reach any key, including your own fingering |
| "See, Mirror, Do, Lock" on screen | "Watch, Copy, Practise, Check" | Plainer for a beginner |
| No new lesson after 17 minutes | The same, with a small "Start it anyway" link | The learner decides |
| Playwright tests and screenshot baselines | Unit tests run every lesson, passed and failed, with a scripted camera; browser runs were done by hand with scripts that aren't in the repo | Worth adding once the look settles |

Finger reads come from the existing tracker. Its lead over the runner-up is turned into a confidence from 0 to 1: 0.80 and up is a verdict, 0.55 to 0.80 a question, less is silence. Without a calibrated keyboard it never goes above a question.

## Draft content

The Curriculum Map wasn't available. Lessons 0.1, 1.1 and 1.5 come from the spec (`source: 'spec'`). **All other drills, narration, the four habit lessons and most coaching sentences are drafts** (`source: 'draft'`), written to the spec's rules and checked so that no drill uses a key before it is taught. Replace them in `src/tutorial/content/`.

## Not tested yet: needs real hands

- [ ] The spec's Appendix C test, with a real camera and someone who doesn't touch-type
- [ ] Whether resting wrists and flat fingers are recognised reliably from a real camera angle
- [ ] How often each finger is read correctly: Lessons, Settings, **Camera accuracy check** fills this in and adjusts the coach
- [ ] Recorded camera clips for regression tests, with consent

| Finger | Number row | Top row | Home row | Bottom row |
|---|---|---|---|---|
| L-Pinky / L-Ring / L-Middle / L-Index | | | | |
| R-Index / R-Middle / R-Ring / R-Pinky | | | | |

## The 3D keyboard copies the learner's own

When the keyboard is found by camera, `vision/boardLook.ts` straightens the still onto the key grid, scores the nine layouts by whether key edges are where each expects them, and reads the colours of keycaps, letters and case. Set-up starts from that. Only the layout name and colours are kept, with the calibration and the lesson profile; never the picture.

Measured on the 20 keyboard photos used for detection, with the letter keys' positions already known (type checked on 19, as one has an unusual layout): 15 of 19 right. On 16 of them seen through a simulated webcam (tilt, perspective, lens bend, blur, noise, coloured light), 8 times each: 115 of 128 right, and none of the 13 wrong ones was marked "sure". These are the photos it was tuned on, so expect somewhat less on new ones. Not yet tried on a real webcam. Known weak spots: RGB backlights, cases as thin as the keys, strong glare. Round keycaps, knobs, split and non-US (ISO) boards are drawn as the nearest standard layout.
