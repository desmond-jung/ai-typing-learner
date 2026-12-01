// Word lists and text generation (punctuation / numbers / drills / custom text).

export const WORDS = `the be to of and a in that have it for not on with he as you do at this but his by from
they we say her she or an will my one all would there their what so up out if about who get which go me when
make can like time no just him know take people into year your good some could them see other than then now
look only come its over think also back after use two how our work first well way even new want because any
these give day most us is was are been has had were said did made find long down very much through where
before right too mean old same tell boy follow came show around form three small set put end does another
large must big high such turn here why ask went men read need land different home move try kind hand picture
again change off play spell air away animal house point page letter mother answer found study still learn
should world every near add food between own below country plant last school father keep tree never start
city earth eye light thought head under story saw left few while along might close something seem next hard
open example begin life always those both paper together got group often run important until children side
feet car mile night walk white sea began grow took river four carry state once book hear stop without second
later miss idea enough eat face watch far really almost let above girl sometimes mountain cut young talk soon
list song being leave family quick brown fox jumps lazy dog quiet zone jazz quiz box wax fix mix exact
puzzle frozen jacket keyboard practice question quality equal require major object subject journey zebra
amazing explain extra galaxy oxygen vivid wizard beyond quickly justify knowledge` .split(/\s+/).filter(Boolean);

export type Rng = () => number;

export interface TextOptions {
  punctuation: boolean;
  numbers: boolean;
}

export const PLAIN: TextOptions = { punctuation: false, numbers: false };

function pickWords(count: number, rng: Rng, pool: string[]): string[] {
  const out: string[] = [];
  while (out.length < count) {
    const w = pool[Math.floor(rng() * pool.length)];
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

export function generateWords(count: number, opts: TextOptions = PLAIN, rng: Rng = Math.random, pool = WORDS): string[] {
  return decorate(pickWords(count, rng, pool), opts, rng);
}

/**
 * Drill words that contain the given weak keys, weighted by how many weak-key
 * occurrences each word has. Falls back to the full list if too few match.
 */
export function generateDrill(weakKeys: string[], count: number, opts: TextOptions = PLAIN, rng: Rng = Math.random): string[] {
  const keys = new Set(weakKeys.map((k) => k.toLowerCase()).filter((k) => k.trim()));
  const weighted: string[] = [];
  for (const w of WORDS) {
    const hits = [...w].filter((c) => keys.has(c)).length;
    for (let i = 0; i < hits; i++) weighted.push(w);
  }
  const pool = new Set(weighted).size >= 8 ? weighted : WORDS;
  return generateWords(count, opts, rng, pool);
}

/** Splits pasted custom text into words (whitespace collapsed). */
export const parseCustom = (text: string): string[] => text.trim().split(/\s+/).filter(Boolean);
