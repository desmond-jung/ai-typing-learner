// Runs keyboard detection, framing and drift on every case in fixtures/keyboards/manifest.json.
//   npm run test:fixtures
// Letters on the keys aren't read here (that needs a browser canvas), so confidence is lower
// than in the app; keep confidence bands loose, or leave them out.

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { detectKeyboard, type KeyboardDetection } from '../src/vision/detectKeyboard';
import { judge, matchParts, takeLook } from '../src/vision/drift';
import { placementFraming } from '../src/vision/framing';
import { mapFromPicture } from '../src/vision/keyboardMap';
import { drawPicture, loadPicture, type FixtureCase, type Shot } from './harness';

const DIR = fileURLToPath(new URL('./keyboards/', import.meta.url));
const { cases } = JSON.parse(readFileSync(DIR + 'manifest.json', 'utf8')) as { cases: FixtureCase[] };

const shots = new Map<string, Shot>();
const found = new Map<string, KeyboardDetection | null>();
function shot(c: FixtureCase): Shot {
  if (!shots.has(c.id)) {
    if (c.file) {
      if (!existsSync(DIR + c.file)) throw new Error(`${c.file} is listed in the manifest but isn't in fixtures/keyboards`);
      shots.set(c.id, loadPicture(DIR + c.file));
    } else if (c.synthetic) shots.set(c.id, drawPicture(c.synthetic));
    else throw new Error(`Case ${c.id} needs a "file" or a "synthetic" picture`);
  }
  return shots.get(c.id)!;
}
function detect(c: FixtureCase): KeyboardDetection | null {
  if (!found.has(c.id)) {
    const s = shot(c);
    found.set(c.id, detectKeyboard(s.channels, s.w, s.h, null));
  }
  return found.get(c.id)!;
}

describe('keyboard pictures', () => {
  for (const c of cases)
    it(`${c.id}${c.notes ? ` (${c.notes})` : ''}`, () => {
      const s = shot(c);
      const d = detect(c);
      const e = c.expect;
      if (e.found !== 'either') expect(!!d, d ? 'a keyboard was found' : 'no keyboard was found').toBe(e.found);
      if (!d) return;
      const f = placementFraming(d.h, s.w, s.h);
      if (e.framing) expect(f.framing, `framing (side: ${f.side}, share ${f.share.toFixed(2)})`).toBe(e.framing);
      if (e.minConfidence !== undefined) expect(d.confidence).toBeGreaterThanOrEqual(e.minConfidence);
      if (e.maxConfidence !== undefined) expect(d.confidence).toBeLessThanOrEqual(e.maxConfidence);
    });
});

describe('did it move? (pairs of pictures)', () => {
  for (const c of cases.filter((x) => x.drift))
    it(`${c.drift!.from} → ${c.id}: ${c.drift!.expect}`, () => {
      const base = cases.find((x) => x.id === c.drift!.from);
      if (!base) throw new Error(`Case ${c.id} compares with "${c.drift!.from}", which isn't in the manifest`);
      const a = shot(base);
      const d = detect(base);
      expect(d, `the keyboard in ${base.id} must be found to compare with it`).toBeTruthy();
      const map = mapFromPicture(d!.h, d!.keys, a.h, a.w / a.h);
      const look = takeLook(a.channels[0], a.w, a.h, map);
      const b = shot(c);
      expect([b.w, b.h], 'both pictures must be the same size').toEqual([a.w, a.h]);
      const verdict = judge(matchParts(look, b.channels[0], b.w, b.h, map));
      if (c.drift!.expect === 'not-ok') expect(verdict).not.toBe('ok');
      else expect(verdict).toBe(c.drift!.expect);
    });
});
