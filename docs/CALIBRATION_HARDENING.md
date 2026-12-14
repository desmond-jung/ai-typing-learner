# Calibration & keyboard detection hardening

**Goal for an overnight / next session:** Make the app *confident* when finger results are trustworthy, and *clear* when they aren’t — without nagging people away from typing.

**Out of scope for this pass:** Cloud sync, branding, lessons content rewrite.

---

## Why this matters

Finger attribution only works when:

1. The full keyboard is in frame  
2. A good keyboard map was fitted (detection or key-press calibration)  
3. That map still matches the live camera (drift)

Today we already have detection (`detectKeyboard.ts`), finder UI (`KeyboardFinder.tsx`), drift (`drift.ts` / `useDriftCheck.ts`), and prompts — but:

- Confidence is underused when deciding whether to **show finger results**  
- Framing (board cut off / too small) isn’t a first-class readiness signal  
- Drift/`lost` UX still has edge cases (hands on mouse, half-board)  
- Recalibrate can feel like a wall instead of a short, skippable coach step  

---

## Research takeaways (don’t repel users)

From AR calibration (NN/g), hand-tracking onboarding (Meta), and similar camera tools:

| Do | Don’t |
|---|---|
| One instruction at a time, big and readable on the live video | Dump three instructions at once |
| Live feedback: “board fully in view”, progress, success pulse | Silent waiting / vague “try again” |
| Typing always works; camera coaching is additive | Block the typing test behind calibration |
| Soft skip: “Type without finger tips” / “Not now” | Modal loops every 2 seconds |
| Recalibrate only when *sure* something changed (N consecutive bad checks) | Flicker prompts on one bad frame |
| Confirm success once, then get out of the way | Re-teach the whole wizard every visit |
| Persistent quiet control: Calibrate on the camera | Hide recalibrate so users feel stuck |

**Journey we want**

1. **Land → Start test** (always allowed)  
2. Camera on → if no good map: **one short prompt** (“Line up your full keyboard, then Calibrate”) with skip  
3. Finder: auto-detect when confident; only ask “Looks right?” when unsure  
4. Success toast → plain camera (overlays off)  
5. Mid-session: if drift **sure** (moved/lost ×3): soft banner or single modal, not every interval  
6. Results: finger sections only if readiness ≥ threshold; otherwise “What you’re missing” + Calibrate CTA — never fake accuracy  

---

## Desired outcomes

### A. Readiness score (single source of truth)

Add something like `vision/readiness.ts` (name flexible) that returns:

```ts
type ReadyLevel = 'ready' | 'weak' | 'unready';

interface CalibrationReadiness {
  level: ReadyLevel;
  /** 0..1 overall trust for finger coaching this session */
  score: number;
  reasons: string[]; // short, user-facing fragments
  // machine details for tests / logging
  detectionConfidence: number | null;
  drift: 'ok' | 'moved' | 'lost' | 'unclear' | 'unknown' | 'none';
  framing: 'ok' | 'clipped' | 'small' | 'unknown';
  mapQuality: 'ok' | 'poor' | 'missing'; // e.g. errorKeys, matched keys
}
```

**Suggested gates (tune with harness):**

| Level | Rough rule | Product behavior |
|---|---|---|
| `ready` | map present, drift ok, framing ok, detection/map quality above bar | Full finger results + habits that need fingers |
| `weak` | map present but drift unclear / framing marginal / low detection confidence | Show finger results with caveat; prefer recalibrate CTA |
| `unready` | no map, drift moved/lost, or board badly framed | No finger accuracy claims; teaser + calibrate |

Wire `Results`, live attribution flashes, and profile finger stats through this — not ad-hoc `!!calibration && need !== 'moved'`.

### B. Framing check

Before/during finder and in drift interval:

- All four corners (or Q/P/Z/`) project inside the frame with margin  
- Keyboard occupies a minimum share of the frame (not a tiny board in the corner)  
- Reject “Looks right” / auto-accept when clipped (your screenshot case: board cut off on the left)

Expose framing in readiness + finder copy: *“Move so the whole keyboard is visible.”*

### C. Detection acceptance bar

In `KeyboardFinder` / `detectKeyboard`:

- Auto-place only when `confidence` is high **and** framing ok (today ~0.5 — raise or split sure/unsure more aggressively)  
- Unsure path: always show overlay + “Looks right” / flip / drag corners  
- Refuse to save a map that fails `plausible` or framing  
- Persist `confidence` + `matched` + `errorKeys` on `Calibration` for later readiness

### D. Drift hardened (partially done; finish + test)

Already fixed: treat `lost` even when hands are visible.

Still do:

- Harness cases: half-key shift, one-row shift, board gone, board clipped, hands covering keys, lighting change  
- Don’t prompt while actively typing (keep current pause)  
- After dismiss (“It looks fine”), update look **and** don’t re-prompt for a cooldown unless score drops hard  
- Optional: if framing becomes `clipped` mid-session, treat like `weak`/`unready` without claiming “moved”

### E. UX flow (non-repellent)

1. **Never calibrated + camera on**  
   - One modal *or* sticky camera chip (not both forever)  
   - Primary: Calibrate · Secondary: Not now (skip for session)  
   - Copy focuses on *setup once*, not fear  

2. **Finder**  
   - Step 1: “Fill the frame with your keyboard, hands off the keys”  
   - Step 2: Auto or confirm  
   - Step 3: Brief success (“Locked in”) then close  

3. **Moved / lost (sure)**  
   - Single recalibrate prompt; dismiss = trust current look for a while  
   - Always keep a **Recalibrate** control on the camera  

4. **Results**  
   - `unready` → no finger % / wrong-finger tables as facts  
   - `weak` → show with “Approximate — recalibrate for accuracy”  
   - `ready` → full coaching  

---

## Harness to build overnight

### 1. Unit / synthetic (extend what exists)

Already have: `detectKeyboard.test.ts`, `drift.test.ts`, `calibration.test.ts`.

Add / extend:

| Suite | Cases |
|---|---|
| `framing.test.ts` | Full board ok; left/right/top clipped; board too small |
| `readiness.test.ts` | Combinations of map/drift/framing → level |
| `detectKeyboard` | Low-confidence refuse; flip candidate; empty desk |
| `drift` | Lost with hands present; unclear under full occlusion; ok under lighting swing |

Keep synthetic drawers (like current tests) so CI stays headless and fast.

### 2. Fixture harness (for real photos later)

Folder e.g. `web/fixtures/keyboards/` (git-lfs or small JPEGs):

```
fixtures/keyboards/
  manifest.json    # id, expected: found|null, framing, notes
  good-centered.jpg
  clipped-left.jpg
  tiny-board.jpg
  no-keyboard.jpg
  after-nudge.jpg  # pair with look from good-centered
```

Script: `npm run test:fixtures` (or vitest project) that:

- Loads image → grayscale → `detectKeyboard`  
- Asserts found/not, confidence bands, framing  
- Optional drift pair: look from A vs frame B → `moved`/`ok`/`lost`

**Overnight:** build manifest format + runner + 4–8 synthetic or checked-in fixtures.  
**Later (needs Desmond):** drop real webcam stills into the folder and tighten thresholds.

### 3. Manual checklist (Appendix C style)

Keep in this doc or AUDIT:

- [ ] Full board centered → auto or one-click calibrate  
- [ ] Board half out of frame → blocked with clear instruction  
- [ ] After calibrate, nudge camera → prompt within ~5s when idle  
- [ ] Hand on mouse, board still → no false “moved” from hands alone; still detects if board left frame  
- [ ] Skip calibrate → typing works; results don’t claim finger accuracy  
- [ ] Recalibrate success → prompt gone, toast, overlays optional  

---

## Implementation outline (suggested order)

1. **`framing.ts` + tests** — pure geometry on map/homography  
2. **`readiness.ts` + tests** — compose map + drift + framing + stored confidence  
3. **Gate Results / analyze path** — finger UI and saved `fingers` field respect readiness  
4. **KeyboardFinder** — enforce framing + higher sure threshold; store quality on Calibration  
5. **useDriftCheck + RecalibratePrompt** — cooldown, clipped framing, single prompt policy  
6. **Fixture runner + manifest** — even if only synthetic images first  
7. **Copy pass** — one instruction at a time in finder; success state  

Touch points (likely):

- `web/src/vision/detectKeyboard.ts`  
- `web/src/vision/drift.ts`, `useDriftCheck.ts`  
- `web/src/vision/calibration.ts` (extend `Calibration`)  
- `web/src/components/KeyboardFinder.tsx`  
- `web/src/components/RecalibratePrompt.tsx`, `CameraPanel.tsx`, `Results.tsx`  
- `web/src/App.tsx` (wire readiness)  
- New: `web/src/vision/framing.ts`, `readiness.ts`, `*.test.ts`, `fixtures/…`

---

## Success criteria

- [ ] Finger accuracy / wrong-finger UI never appears as authoritative when readiness is `unready`  
- [ ] Clipped keyboard cannot be saved as a good calibration  
- [ ] Drift prompt appears when board is gone or shifted, including with a hand still in frame  
- [ ] User can always type; calibrate is ≤ ~30s when conditions are good  
- [ ] Harness tests green in CI; fixture runner documented for adding real stills  
- [ ] No prompt spam: at most one blocking ask per “bad state” until dismiss or successful recalibrate  

---

## Explicit non-goals

- Perfect detection on RGB glare / split boards / ISO (note as known limits; degrade to unsure)  
- Requiring calibration before first keystroke  
- Server-side vision  

---

## References for the implementer

- In-repo: `docs/AUDIT.md` (real-hands checklist), `web/src/detectKeyboard.test.ts`, `web/src/drift.test.ts`  
- UX: [NN/g AR calibration guidelines](https://www.nngroup.com/articles/ar-calibration/) — one instruction, feedback, salience  
- Hand onboarding: Meta Horizon hand onboarding — show don’t wall-of-text; require success only for critical steps  
- Product rule: Monkeytype-style freedom for typing; Keybr-style guidance only when coaching is claimed  

---

## Status (2026-12-14)

Done in code:

- `vision/framing.ts`: whole-keyboard-in-view check (`ok` / `clipped` + side / `small`), with on-screen-aware advice text.
- `vision/readiness.ts`: one `ready` / `weak` / `unready` answer from map quality, drift and framing, with plain reasons.
- `Calibration.quality` saved with every new calibration (`detected` + confidence + matched keys, `manual`, or `keys` + fit error). Older saved calibrations still work.
- KeyboardFinder: auto-accepts only at confidence ≥ 0.65 **and** whole board in view; "Looks right" is disabled for a clipped board, with one instruction; small boards get a warning. Success toast: "Locked in."
- useDriftCheck: exposes a steady drift state (unclear checks don't change it); 3 bad checks in a row to flag; after "It looks fine", 3 minutes of quiet unless the keyboard is plainly gone (6 `lost` in a row).
- Results: `unready` hides finger %, the finger-coloured keyboard and wrong-finger tables, and drops finger items from "Holding you back"; `weak` shows them marked "Approximate" with the reason and a Recalibrate link.
- Live wrong-finger flashes and saved profile finger stats only when not `unready`.
- RecalibratePrompt copy shortened; "Not now" / "It looks fine" never loop.
- Tests: `framing.test.ts`, `readiness.test.ts`, more cases in `drift.test.ts` and `detectKeyboard.test.ts`.
- Fixture harness: `npm run test:fixtures`, `fixtures/keyboards/manifest.json` (8 drawn cases), PNG loader, README on adding real stills.

Known limits:

- Framing is checked on the saved map. If the camera later moves so the board is half out of view, that shows up as drift (`moved` / `lost`), not as `clipped`.
- The fixture runner doesn't read key letters (needs a browser canvas), so confidence there is lower than in the app.
- Thresholds (0.65 sure, 0.28 share, 0.45 key-press fit error) are first guesses until real stills are in the fixtures.

## Manual checklist (needs a real camera)

- [ ] Full board centred → auto-found or one-click "Looks right"
- [ ] Board half out of frame → "Looks right" disabled, instruction names the side you see cut off
- [ ] Small board far away → warning, still saveable, results marked Approximate
- [ ] After calibrating, nudge the camera, hands off → "Did your keyboard move?" within ~5 s
- [ ] Click "It looks fine" → no prompt again for 3 minutes unless the keyboard is removed
- [ ] Hand on the mouse, board still → no false "moved"; remove the board → prompt
- [ ] "Not now" on first prompt → typing works, results say finger results are hidden, no ✕ flashes
- [ ] Recalibrate → prompt gone, "Locked in" toast, full finger results again
