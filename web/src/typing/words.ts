// Word lists and text generation (punctuation / numbers / drills / custom text).
// Pool: Google's 10k most common US English words (no-swears cut), frequency order.
import ENGLISH_WORDS from './englishWords.json';

export const WORDS: readonly string[] = ENGLISH_WORDS;

/** Everyday typing words — top of the frequency list, not the exotic tail. */
export const COMMON_WORDS: readonly string[] = WORDS.slice(0, 1200);
/** Slightly wider pool when biasing toward weak letters (still normal English). */
const COACH_WORDS: readonly string[] = WORDS.slice(0, 2500);

export type Rng = () => number;
export type TextSource = 'free' | 'focus';

export interface TextOptions {
  punctuation: boolean;
  numbers: boolean;
}

export const PLAIN: TextOptions = { punctuation: false, numbers: false };

/** Prefer earlier (more common) entries in a frequency-ordered list. */
function pickBiased(pool: readonly string[], rng: Rng): string {
  const t = rng() * rng(); // square → more weight on the front
  return pool[Math.min(pool.length - 1, Math.floor(t * pool.length))];
}

function pickWords(count: number, rng: Rng, pool: readonly string[], biased = true): string[] {
  const out: string[] = [];
  while (out.length < count) {
    const w = biased ? pickBiased(pool, rng) : pool[Math.floor(rng() * pool.length)];
    if (w !== out[out.length - 1]) out.push(w);
  }
  return out;
}

/** Turns plain words into sentence-like text with capitals, punctuation and numbers. */
export function decorate(words: string[], opts: TextOptions, rng: Rng): string[] {
  const out: string[] = [];
  let capitalize = true;
  words.forEach((word, i) => {
    let w = word;
    if (opts.numbers && rng() < 0.12) {
      w = String(Math.floor(rng() * (rng() < 0.6 ? 100 : 10000)));
    }
    if (!opts.punctuation) {
      out.push(w);
      return;
    }
    if (capitalize && /^[a-z]/.test(w)) w = w[0].toUpperCase() + w.slice(1);
    capitalize = false;
    const r = rng();
    if (i === words.length - 1) w += '.';
    else if (r < 0.08) [w, capitalize] = [w + '.', true];
    else if (r < 0.1) [w, capitalize] = [w + '?', true];
    else if (r < 0.11) [w, capitalize] = [w + '!', true];
    else if (r < 0.21) w += ',';
    else if (r < 0.225) w += ';';
    else if (r < 0.235) w += ':';
    else if (r < 0.26) w = `"${w}"`;
    else if (r < 0.275) w = `(${w})`;
    out.push(w);
    if (r >= 0.275 && r < 0.29 && i < words.length - 1) out.push('-');
  });
  return out;
}

/** Random everyday English (Free mode). */
export function generateWords(count: number, opts: TextOptions = PLAIN, rng: Rng = Math.random, pool: readonly string[] = COMMON_WORDS): string[] {
  return decorate(pickWords(count, rng, pool, true), opts, rng);
}

/**
 * For you: mostly normal words, with extra hits of the typist's weak letters/pairs.
 * Falls back to Free when there isn't enough history yet.
 */
export function generateFocusWords(
  count: number,
  weak: { keys: string[]; pairs: string[] },
  opts: TextOptions = PLAIN,
  rng: Rng = Math.random,
): string[] {
  const keys = weak.keys.map((k) => k.toLowerCase()).filter((k) => /^[a-z]$/.test(k));
  const pairs = weak.pairs.map((p) => p.toLowerCase()).filter((p) => /^[a-z]{2}$/.test(p));
  if (!keys.length && !pairs.length) return generateWords(count, opts, rng);

  const keySet = new Set(keys);
  const targeted: string[] = [];
  for (const w of COACH_WORDS) {
    let hits = 0;
    for (const c of w) if (keySet.has(c)) hits++;
    for (const p of pairs) if (w.includes(p)) hits += 2;
    for (let i = 0; i < hits; i++) targeted.push(w);
  }
  const focusPool = new Set(targeted).size >= 12 ? targeted : COACH_WORDS;
  const out: string[] = [];
  while (out.length < count) {
    // ~35% focused, ~65% everyday — still reads like English.
    const w = rng() < 0.35 ? pickBiased(focusPool, rng) : pickBiased(COMMON_WORDS, rng);
    if (w !== out[out.length - 1]) out.push(w);
  }
  return decorate(out, opts, rng);
}

/**
 * Drill words that contain the given weak keys, weighted by how many weak-key
 * occurrences each word has. Falls back to common words if too few match.
 */
export function generateDrill(weakKeys: string[], count: number, opts: TextOptions = PLAIN, rng: Rng = Math.random): string[] {
  const keys = new Set(weakKeys.map((k) => k.toLowerCase()).filter((k) => k.trim()));
  const weighted: string[] = [];
  for (const w of COACH_WORDS) {
    const hits = [...w].filter((c) => keys.has(c)).length;
    for (let i = 0; i < hits; i++) weighted.push(w);
  }
  const pool = new Set(weighted).size >= 8 ? weighted : COMMON_WORDS;
  return generateWords(count, opts, rng, pool);
}

/** Splits pasted custom text into words (whitespace collapsed). */
export const parseCustom = (text: string): string[] => text.trim().split(/\s+/).filter(Boolean);
