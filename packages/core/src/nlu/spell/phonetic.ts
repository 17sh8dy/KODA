/**
 * A small consonant-skeleton phonetic key (in the spirit of Metaphone, much simpler):
 * words that sound alike — "explane"/"explain", "fizics"/"physics" — share a key.
 */
export function phoneticKey(word: string): string {
  let w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (w.length === 0) return "";
  w = w
    .replace(/^kn/, "n")
    .replace(/^wr/, "r")
    .replace(/ph/g, "f")
    .replace(/ck/g, "k")
    .replace(/wh/g, "w")
    .replace(/gh/g, "g")
    .replace(/sch/g, "sk")
    .replace(/tion|sion/g, "shn")
    .replace(/c(?=[eiy])/g, "s")
    .replace(/c/g, "k")
    .replace(/q/g, "k")
    .replace(/x/g, "ks")
    .replace(/z/g, "s")
    .replace(/v/g, "f");
  const first = w[0]!;
  const rest = w.slice(1).replace(/[aeiouyhw]/g, "");
  return (first + rest).replace(/(.)\1+/g, "$1");
}
