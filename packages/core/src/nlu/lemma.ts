/** Rule-based lemmatization: suffix rules plus an irregular-forms table. */

const IRREGULAR: ReadonlyMap<string, string> = new Map(
  Object.entries({
    does: "do", did: "do", done: "do", doing: "do",
    is: "be", are: "be", was: "be", were: "be", been: "be", being: "be", am: "be",
    has: "have", had: "have", having: "have",
    made: "make", making: "make",
    wrote: "write", written: "write", writing: "write",
    built: "build", found: "find", gave: "give", given: "give", went: "go", gone: "go", goes: "go",
    took: "take", taken: "take", ran: "run", got: "get", gotten: "get",
    children: "child", lives: "life", knives: "knife", leaves: "leaf", indices: "index", indexes: "index",
    better: "better", faster: "faster", slower: "slower", quicker: "quicker",
  }),
);

/** Candidate base forms, most likely first (the word itself is not included). */
export function lemmaCandidates(word: string): string[] {
  const w = word.toLowerCase();
  const out: string[] = [];
  const irregular = IRREGULAR.get(w);
  if (irregular) out.push(irregular);
  const push = (s: string) => {
    if (s.length >= 2 && !out.includes(s)) out.push(s);
  };
  if (w.endsWith("ies") && w.length > 4) push(w.slice(0, -3) + "y");
  if (/(ss|x|z|ch|sh)es$/.test(w)) push(w.slice(0, -2));
  if (w.endsWith("s") && !w.endsWith("ss")) push(w.slice(0, -1));
  for (const suffix of ["ing", "ed"]) {
    if (!w.endsWith(suffix) || w.length - suffix.length < 2) continue;
    const base = w.slice(0, -suffix.length);
    push(base + "e");
    push(base);
    if (base.length >= 3 && base.at(-1) === base.at(-2)) push(base.slice(0, -1));
    if (suffix === "ed" && base.endsWith("i")) push(base.slice(0, -1) + "y");
  }
  return out;
}

/**
 * Lemma of `word`: the word itself if `preferred` knows it, else the first candidate `preferred`
 * knows, else the first candidate `fallback` knows, else the word unchanged.
 */
export function lemmatize(word: string, preferred: (w: string) => boolean, fallback: (w: string) => boolean = () => false): string {
  const w = word.toLowerCase();
  if (preferred(w)) return w;
  const candidates = lemmaCandidates(w);
  return candidates.find(preferred) ?? (fallback(w) ? w : candidates.find(fallback)) ?? w;
}
