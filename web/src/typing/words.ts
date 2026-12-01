// ~300 common English words (lowercase, letters only).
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

export function generateWords(count: number, rng: Rng = Math.random, pool: string[] = WORDS): string {
  const out: string[] = [];
  while (out.length < count) {
    const w = pool[Math.floor(rng() * pool.length)];
    if (w !== out[out.length - 1]) out.push(w);
  }
  return out.join(' ');
}

/**
 * Drill text built from words that contain the given weak keys, weighted by
 * how many weak-key occurrences each word has. Falls back to the full list if
 * too few words match.
 */
export function generateDrill(weakKeys: string[], count: number, rng: Rng = Math.random): string {
  const keys = new Set(weakKeys.map((k) => k.toLowerCase()).filter((k) => k.trim()));
  if (keys.size === 0) return generateWords(count, rng);
  const weighted: string[] = [];
  for (const w of WORDS) {
    const hits = [...w].filter((c) => keys.has(c)).length;
    for (let i = 0; i < hits; i++) weighted.push(w);
  }
  if (new Set(weighted).size < 8) return generateWords(count, rng);
  return generateWords(count, rng, weighted);
}
