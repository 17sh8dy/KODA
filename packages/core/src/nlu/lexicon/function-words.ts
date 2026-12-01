/** Closed-class word lists used by clause analysis. */

const set = (words: string) => new Set(words.split(/\s+/).filter(Boolean));

/** Informal spellings normalized before anything else (all approaches). */
export const SHORTHAND: ReadonlyMap<string, readonly string[]> = new Map([
  ["whats", ["what", "is"]],
  ["wats", ["what", "is"]],
  ["wat", ["what"]],
  ["wheres", ["where", "is"]],
  ["hows", ["how", "is"]],
  ["whos", ["who", "is"]],
  ["dont", ["do", "not"]],
  ["doesnt", ["does", "not"]],
  ["cant", ["can", "not"]],
  ["isnt", ["is", "not"]],
  ["im", ["i", "am"]],
  ["pls", ["please"]],
  ["plz", ["please"]],
  ["u", ["you"]],
  ["ur", ["your"]],
  ["thx", ["thanks"]],
  ["ty", ["thanks"]],
]);

export const DETERMINERS = set("the a an all every each some any these those my our your their another its");
export const PRONOUNS = set("i me you we us he she they them myself yourself mine");
export const EDITOR_REFS = set("this it its here");
export const AUX = set(
  "is are was were be been being am do does did doing done have has had can could would should will shall may might must not",
);
export const PREPOSITIONS = set("to for in of on from with into inside within at by about between over under as");
export const FILLERS = set(
  "please just also then again now so ok okay hey kindly really actually maybe too very more less much quick quickly some thanks thank something anything everything nothing someone somewhere",
);
export const QUESTION_WORDS = set("what how why where who whom which");
export const COORDINATORS = set("and then also");
export const RELATIVE_MARKERS = set("that which who");
/** Adjectives that are not names ("a new class", "a quick function"). */
export const ADJECTIVES = set(
  "new quick simple small little basic separate generic reusable main big good nice proper custom own extra additional single short long whole entire unused current old private public static async",
);
/** Kind words → symbol kinds they hint at (removed from target phrases, used as filters). */
export const KIND_WORDS: ReadonlyMap<string, readonly string[]> = new Map([
  ["class", ["class"]],
  ["struct", ["class"]],
  ["interface", ["interface"]],
  ["type", ["type", "interface", "class"]],
  ["method", ["method"]],
  ["function", ["function", "method"]],
  ["func", ["function", "method"]],
  ["fn", ["function", "method"]],
  ["helper", ["function"]],
  ["field", ["field"]],
  ["property", ["field"]],
  ["attribute", ["field"]],
  ["member", ["field", "method"]],
  ["variable", ["variable", "field"]],
  ["var", ["variable", "field"]],
  ["prop", ["field"]],
  ["file", ["file"]],
  ["module", ["file"]],
  ["code", []],
  ["logic", []],
  ["loop", []],
  ["line", []],
  ["snippet", []],
  ["stuff", []],
  ["thing", []],
  ["things", []],
]);

/** Verbs that start a new clause after a coordinator ("... and then find its usages"). */
export const CLAUSE_VERBS = set(
  "create make write generate build implement add give put find search locate show list look explain describe summarize fix repair correct resolve rename change optimize optimise speed improve test go jump open navigate take delete remove erase drop deploy push commit install upgrade publish",
);
