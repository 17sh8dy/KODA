/** Normalization, identifier-aware tokenization, identifier splitting and light stemming. */

export type TokenKind = "word" | "identifier" | "code" | "number" | "punct";

export interface Token {
  /** Surface form as typed (possessive 's removed). */
  readonly text: string;
  /** Lowercased form used for lexicon lookups; updated by correction and lemmatization. */
  readonly norm: string;
  readonly kind: TokenKind;
  /** Identifiers, code spans and numbers are never spelling-corrected. */
  readonly protected: boolean;
  readonly possessive?: boolean;
}

/** Contractions expanded before tokenization. Possessives ("formatTime's") are left alone. */
const CONTRACTIONS: readonly [RegExp, string][] = [
  [/\b(what|where|how|who|it|that|there|here)'s\b/gi, "$1 is"],
  [/\blet's\b/gi, "let us"],
  [/\b(do|does|did|is|are|was|were|could|would|should|has|have)n't\b/gi, "$1 not"],
  [/\bcan't\b/gi, "can not"],
  [/\bwon't\b/gi, "will not"],
  [/\bi'm\b/gi, "i am"],
  [/\b(i|you|we|they)'(ve|ll|d)\b/gi, "$1"],
];

export function normalize(text: string): string {
  let out = text.normalize("NFKC").replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
  for (const [pattern, replacement] of CONTRACTIONS) out = out.replace(pattern, replacement);
  return out.replace(/\s+/g, " ").trim();
}

const TOKEN_PATTERN =
  /`([^`]+)`|"([^"]+)"|([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+)|([A-Za-z_$][\w$]*)('s)?|(\d+(?:\.\d+)?)|([,;.?!:])/g;

/** Identifier-like: camelCase, contains _ or digits, or Capitalized (when not sentence-initial). */
function isIdentifierLike(word: string, sentenceInitial: boolean): boolean {
  if (/[a-z][A-Z]/.test(word) || /[_$\d]/.test(word)) return true;
  if (/^[A-Z][a-z]/.test(word) && !sentenceInitial) return true;
  return /^[A-Z]{2,}[a-z]/.test(word);
}

export function tokenize(normalized: string): Token[] {
  const tokens: Token[] = [];
  for (const m of normalized.matchAll(TOKEN_PATTERN)) {
    const sentenceInitial = tokens.length === 0 || tokens.at(-1)?.kind === "punct";
    if (m[1] !== undefined || m[2] !== undefined) {
      const text = (m[1] ?? m[2])!.trim();
      tokens.push({ text, norm: text.toLowerCase(), kind: "code", protected: true });
    } else if (m[3] !== undefined) {
      tokens.push({ text: m[3], norm: m[3].toLowerCase(), kind: "identifier", protected: true });
    } else if (m[4] !== undefined) {
      const word = m[4];
      const identifier = isIdentifierLike(word, sentenceInitial);
      tokens.push({
        text: word,
        norm: word.toLowerCase(),
        kind: identifier ? "identifier" : "word",
        protected: identifier,
        ...(m[5] ? { possessive: true } : {}),
      });
    } else if (m[6] !== undefined) {
      tokens.push({ text: m[6], norm: m[6], kind: "number", protected: true });
    } else if (m[7] !== undefined) {
      tokens.push({ text: m[7], norm: m[7], kind: "punct", protected: true });
    }
  }
  return tokens;
}

/** Splits identifiers into lowercase words: "PlayerController.playerSpeed" → player, controller, player, speed. */
export function splitIdentifier(name: string): string[] {
  return name
    .split(/[._$\s]+/)
    .flatMap((part) => part.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").split(" "))
    .map((p) => p.toLowerCase())
    .filter((p) => p.length > 0);
}

/**
 * Light stemmer for matching words against identifier parts (not a linguistic lemmatizer):
 * controls/controller/controlling → control, managing/manager → manag, enemies → enemy.
 */
export function stem(word: string): string {
  let w = word.toLowerCase();
  if (w.length > 4 && w.endsWith("ies")) w = w.slice(0, -3) + "y";
  else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("us") && !w.endsWith("is")) w = w.slice(0, -1);
  for (const suffix of ["ing", "ed", "er"]) {
    if (w.endsWith(suffix) && w.length - suffix.length >= 3) {
      w = w.slice(0, -suffix.length);
      break;
    }
  }
  if (w.length > 3 && w.endsWith("e")) w = w.slice(0, -1);
  if (w.length > 3 && w.at(-1) === w.at(-2) && !/[aeiou]/.test(w.at(-1)!)) w = w.slice(0, -1);
  return w;
}
