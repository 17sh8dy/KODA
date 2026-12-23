/**
 * Recognizes requests for ready-made code ("create a scene with lights and orbit controls", "write
 * a debounce function"). A request must match as a whole; anything else goes the usual way. The
 * code itself belongs to the language adapter.
 */
export interface RecipeRequest {
  readonly id: string;
  /** Name for the new function, class or object. */
  readonly name?: string;
  /** What a scene should contain. */
  readonly parts?: readonly string[];
  /** Parts KODA has no code for. */
  readonly unknown?: readonly string[];
  readonly path?: string;
  readonly here?: boolean;
}

interface Wording {
  readonly id: string;
  /** Regular expression for the thing asked for. */
  readonly words: string;
  /** Understood without "function" or "class" behind it. */
  readonly alone?: boolean;
}

const HELPERS: readonly Wording[] = [
  { id: "debounce", words: "debounce", alone: true },
  { id: "throttle", words: "throttle", alone: true },
  { id: "sleep", words: "sleep|wait|delay" },
  { id: "clamp", words: "clamp" },
  { id: "lerp", words: "lerp|linear interpolation" },
  { id: "mapRange", words: "map ?range|range mapping" },
  { id: "randomInt", words: "random (?:int|integer|whole number)" },
  { id: "shuffle", words: "shuffle(?: array)?" },
  { id: "chunk", words: "chunk(?: array)?" },
  { id: "groupBy", words: "group ?by" },
  { id: "retry", words: "retry" },
  { id: "fetchJson", words: "fetch ?json" },
  { id: "EventEmitter", words: "(?:event ?)?emitter", alone: true },
];
const SHAPES: readonly Wording[] = [
  { id: "cube", words: "cube|box" },
  { id: "sphere", words: "sphere|ball" },
  { id: "floor", words: "floor|ground|plane" },
  { id: "cylinder", words: "cylinder" },
  { id: "cone", words: "cone" },
  { id: "torus", words: "torus|donut|doughnut" },
];
const THREE: readonly Wording[] = [
  { id: "lights", words: "lights?|lighting" },
  { id: "controls", words: "(?:orbit ?|camera |mouse )?controls" },
  { id: "resize", words: "(?:window )?resize (?:handler|handling|listener)|(?:window )?resizing" },
  { id: "loadModel", words: "(?:gltf |glb |model )loader|function (?:that|which|to) loads? (?:an? )?(?:3d |gltf |glb )?models?" },
  { id: "pickObject", words: "raycaster|object picker|click detection|function (?:that|which|to) (?:finds?|picks?) (?:the )?clicked objects?" },
  ...SHAPES,
];
/** Every scene has these, so naming them changes nothing. */
const BUILT_IN = /^(?:camera|renderer|(?:an )?animation(?: loop)?|render loop|(?:window )?resiz\w*(?: handl\w+)?)$/i;
const PARTS = THREE.filter((w) => ["lights", "controls"].includes(w.id) || SHAPES.includes(w));

const START = /^(?:(?:please|can you|could you)\s+)?(?:create|make|add|write|build|generate|set up|give me|i need|i want)\s+(?:me\s+)?/i;
const FILLER = /^(?:(?:a|an|the|some|my|new|basic|simple|working|three\.?js|3d)\s+)+/i;
const LIST = /\s*(?:,\s*and\b|,|\band\b)\s*/i;
const EXTENSION = "(?:[cm]?[jt]s|[jt]sx)";
const HERE = /\s+(?:in|into|to|inside)\s+(?:this|the current)\s+file\b/i;
const PATH = new RegExp(`\\s+(?:in|into|inside|to|under|at)\\s+(?:the\\s+)?(?:(?:file|folder)\\s+)?((?:\\.\\/)?(?:[\\w.@-]+[\\\\/])+[\\w.@-]*|[\\w-][\\w.-]*\\.${EXTENSION})(?:\\s+(?:file|folder))?(?=[\\s,]|$)`, "i");
const NAMED = /\s+(?:called|named)\s+([A-Za-z_$][\w$]*)(?=\s+with\b|$)/i;

const find = (list: readonly Wording[], text: string) => list.find((w) => new RegExp(`^(?:${w.words})$`, "i").test(text));

function readOne(input: string): RecipeRequest | undefined {
  const start = START.exec(input);
  if (!start) return undefined;
  let text = input.slice(start[0].length);
  text = text.replace(/\s+(?:in|with|using|for)\s+three(?:\.?js)?(?=\s|$)/i, "").replace(/\s+(?:to|in|into)\s+(?:the|my|this)\s+scene(?=\s|$)/i, "");
  const place: { path?: string; here?: boolean } = {};
  text = text.replace(HERE, () => ((place.here = true), ""));
  text = text.replace(PATH, (_, path: string) => ((place.path = path.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/$/, "")), ""));
  let name: string | undefined;
  text = text.replace(NAMED, (_, given: string) => ((name = given), "")).trim().replace(FILLER, "").trim();
  const result = (id: string, more: Partial<RecipeRequest> = {}): RecipeRequest => ({ id, ...(name ? { name } : {}), ...more, ...place });

  const scene = /^scene(?:\s+(?:with|that has|including)\s+(.+))?$/i.exec(text);
  if (scene) {
    const parts: string[] = [];
    const unknown: string[] = [];
    for (const item of scene[1]?.split(LIST) ?? []) {
      const word = item.trim().replace(FILLER, "");
      if (!word || BUILT_IN.test(word)) continue;
      const part = find(PARTS, word);
      if (part) parts.push(part.id);
      else unknown.push(word);
    }
    return result("scene", { parts: [...new Set(parts)], ...(unknown.length > 0 ? { unknown } : {}) });
  }
  const three = find(THREE, text);
  if (three) return result(three.id);

  // "a clamp function", or "a function called clamp" when that is a helper's usual name.
  const noun = /\s+(?:function|helper|utility|util|class)$/i;
  const helper = find(HELPERS, text.replace(noun, ""));
  if (helper && (helper.alone || noun.test(text))) return result(helper.id);
  const bare = /^(?:function|helper|class)(?:\s+([\w$]+))?$/i.exec(text);
  const wanted = bare && (name ?? bare[1]);
  const usual = wanted ? HELPERS.find((w) => w.id === wanted) : undefined;
  return usual ? { id: usual.id, name: usual.id, ...place } : undefined;
}

/** The ready-made pieces a request asks for, or undefined when any part of it is something else. */
export function readRecipes(input: string): readonly RecipeRequest[] | undefined {
  const text = input.trim().replace(/(?:\s+please)?[.!?]*$/i, "");
  const one = readOne(text);
  if (one) return [one];
  const verb = START.exec(text)?.[0];
  if (!verb) return undefined;
  const all = text.split(LIST).map((item, i) => readOne(i === 0 || START.test(item) ? item : verb + item));
  return all.length > 1 && all.every((r) => r !== undefined) ? all : undefined;
}
