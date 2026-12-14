# Keyboard pictures for the detection harness

`npm run test:fixtures` (from `web/`) runs keyboard detection, the framing check and the
"did it move?" check on every case in `manifest.json`.

## Adding a real webcam still

1. Open the app, turn the camera on and click **Calibrate camera**.
2. Once the keyboard is placed, click **Save picture**. That saves `keyboard-picture.png`
   (the exact still the app searched).
3. Rename it (e.g. `desk-laptop-angle.png`) and put it in this folder.
4. Add a case to `manifest.json`:

```json
{
  "id": "desk-laptop-angle",
  "file": "desk-laptop-angle.png",
  "notes": "Laptop webcam, black keyboard, evening light",
  "expect": { "found": true, "framing": "ok" }
}
```

`expect.found` is `true`, `false`, or `"either"`. `expect.framing` is `ok`, `clipped` or `small`.
`minConfidence` / `maxConfidence` are optional; letters aren't read outside the browser, so
confidence here is lower than in the app.

## Did-it-move pairs

Take two stills from the same camera without changing its settings (same size), one before and
one after moving the keyboard or camera, and add `"drift": { "from": "<first id>", "expect": "moved" }`
to the second. `expect` is `ok`, `moved`, `lost`, `unclear` or `not-ok` (moved or lost).

Good pairs to collect: a nudge of half a key, one row up, the keyboard pushed half out of the
picture, a hand resting on the mouse with the keyboard gone, and the same scene with the lights
dimmed (should stay `ok`).

Only PNGs are read (8-bit, as the app saves them). Keep pictures free of anything personal:
they're committed to a public repository.
