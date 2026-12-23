/**
 * Ready-made code (ADR 0015): written and tested by hand, never generated. Text between « and » is
 * only used in TypeScript; in JavaScript the types become documentation. Templates use two spaces,
 * double quotes and a semicolon at the end of a line, which are then changed to the project's style.
 */
export interface Recipe {
  /** What it is called in messages. */
  readonly title: string;
  /** Default name of the function, class or object. */
  readonly name: string;
  readonly doc: string;
  /** The declaration. `NAME` stands for its name. */
  readonly code: string;
  readonly three?: boolean;
  /** Three.js add-ons it needs, by class name. */
  readonly addons?: readonly string[];
  /** Lines to put next to existing objects instead, and which objects those lines need. */
  readonly inline?: { readonly needs: readonly ("scene" | "camera" | "renderer")[]; readonly code: string; readonly declares?: string };
  /** How to use it, shown in the preview. */
  readonly usage: string;
}

export const ADDONS: Readonly<Record<string, string>> = {
  OrbitControls: "controls/OrbitControls.js",
  GLTFLoader: "loaders/GLTFLoader.js",
};

const helper = (name: string, title: string, doc: string, usage: string, code: string): Recipe => ({ name, title, doc, usage, code });

const HELPERS: Readonly<Record<string, Recipe>> = {
  debounce: helper("debounce", "a debounce function", "Runs `callback` once calls have stopped for `wait` milliseconds.", "const search = debounce(runSearch, 300);", `function NAME«<Args extends unknown[]>»(callback«: (...args: Args) => void», wait«: number»)«: (...args: Args) => void» {
  let timer«: ReturnType<typeof setTimeout> | undefined»;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => callback(...args), wait);
  };
}`),
  throttle: helper("throttle", "a throttle function", "Runs `callback` at most once every `wait` milliseconds. The last call always gets through.", "window.addEventListener(\"scroll\", throttle(onScroll, 100));", `function NAME«<Args extends unknown[]>»(callback«: (...args: Args) => void», wait«: number»)«: (...args: Args) => void» {
  let last = 0;
  let timer«: ReturnType<typeof setTimeout> | undefined»;
  return (...args) => {
    const run = () => {
      last = Date.now();
      callback(...args);
    };
    clearTimeout(timer);
    const left = last + wait - Date.now();
    if (left <= 0) run();
    else timer = setTimeout(run, left);
  };
}`),
  sleep: helper("sleep", "a sleep function", "Waits for a number of milliseconds.", "await sleep(500);", `function NAME(milliseconds«: number»)«: Promise<void>» {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}`),
  clamp: helper("clamp", "a clamp function", "Keeps `value` between `min` and `max`.", "clamp(health, 0, 100)", `function NAME(value«: number», min«: number», max«: number»)«: number» {
  return Math.min(Math.max(value, min), max);
}`),
  lerp: helper("lerp", "a lerp function", "The value between `from` and `to`, where `amount` 0 is the start and 1 the end.", "x = lerp(x, targetX, 0.1);", `function NAME(from«: number», to«: number», amount«: number»)«: number» {
  return from + (to - from) * amount;
}`),
  mapRange: helper("mapRange", "a range mapping function", "Moves `value` from one range to the same place in another.", "mapRange(0.5, 0, 1, 0, 100) // 50", `function NAME(value«: number», fromMin«: number», fromMax«: number», toMin«: number», toMax«: number»)«: number» {
  return toMin + ((value - fromMin) / (fromMax - fromMin)) * (toMax - toMin);
}`),
  randomInt: helper("randomInt", "a random integer function", "A random whole number from `min` to `max`, both included. Not for passwords or keys.", "randomInt(1, 6)", `function NAME(min«: number», max«: number»)«: number» {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}`),
  shuffle: helper("shuffle", "a shuffle function", "A copy of `items` in random order.", "const deck = shuffle(cards);", `function NAME«<T>»(items«: readonly T[]»)«: T[]» {
  const result = items.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const item = result[i]«!»;
    result[i] = result[j]«!»;
    result[j] = item;
  }
  return result;
}`),
  chunk: helper("chunk", "a chunk function", "Splits `items` into groups of `size`. The last group may be smaller.", "chunk([1, 2, 3], 2) // [[1, 2], [3]]", `function NAME«<T>»(items«: readonly T[]», size«: number»)«: T[][]» {
  if (!(size >= 1)) throw new RangeError("size must be at least 1");
  const step = Math.floor(size);
  const chunks«: T[][]» = [];
  for (let i = 0; i < items.length; i += step) chunks.push(items.slice(i, i + step));
  return chunks;
}`),
  groupBy: helper("groupBy", "a group-by function", "Groups `items` by the key each one gives.", "groupBy(players, (player) => player.team)", `function NAME«<T, K>»(items«: readonly T[]», keyOf«: (item: T) => K»)«: Map<K, T[]>» {
  const groups = new Map«<K, T[]>»();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}`),
  retry: helper("retry", "a retry function", "Runs `action` again when it fails, waiting twice as long each time. The last error is passed on.", "const data = await retry(() => loadData());", `async function NAME«<T>»(action«: () => Promise<T>», attempts«: number» = 3, wait«: number» = 500)«: Promise<T>» {
  for (let attempt = 1; ; attempt++) {
    try {
      return await action();
    } catch (error) {
      if (attempt >= attempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, wait * 2 ** (attempt - 1)));
    }
  }
}`),
  fetchJson: helper("fetchJson", "a JSON fetch function", "Loads JSON from `url`. Fails when the server answers with an error.", "const user = await fetchJson(\"/api/user\");", `async function NAME(url«: string», options«?: RequestInit»)«: Promise<unknown>» {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(\`Request failed: \${response.status} \${response.statusText}\`);
  return response.json();
}`),
  EventEmitter: helper("EventEmitter", "an event emitter class", "Lets code listen for named events.", "const stop = events.on(\"hit\", (damage) => …); events.emit(\"hit\", 10);", `class NAME {
  «private readonly »listeners = new Map«<string, Set<(...args: unknown[]) => void>>»();

  /** Calls \`listener\` on every \`event\`. Returns a function that stops it. */
  on(event«: string», listener«: (...args: unknown[]) => void»)«: () => void» {
    const listeners = this.listeners.get(event) ?? new Set();
    this.listeners.set(event, listeners.add(listener));
    return () => {
      listeners.delete(listener);
    };
  }

  emit(event«: string», ...args«: unknown[]»)«: void» {
    for (const listener of [...(this.listeners.get(event) ?? [])]) listener(...args);
  }
}`),
};

// ---- Three.js ----

const LIGHTS = `const ambient = new THREE.AmbientLight(0xffffff, 0.6);
const sun = new THREE.DirectionalLight(0xffffff, 2.5);
sun.position.set(5, 10, 7);
scene.add(ambient, sun);`;

const RESIZE = `window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});`;

const SHAPES: Readonly<Record<string, readonly [geometry: string, color: string, place?: string]>> = {
  cube: ["BoxGeometry(1, 1, 1)", "0x4f8cff"],
  sphere: ["SphereGeometry(0.5, 32, 16)", "0xff7a59"],
  floor: ["PlaneGeometry(20, 20)", "0x6b7280", "OBJECT.rotation.x = -Math.PI / 2;\nOBJECT.position.y = -0.5;"],
  cylinder: ["CylinderGeometry(0.5, 0.5, 1, 32)", "0x35c48d"],
  cone: ["ConeGeometry(0.5, 1, 32)", "0xf5b83d"],
  torus: ["TorusGeometry(0.5, 0.2, 16, 48)", "0xb07cff"],
};
const mesh = (id: string, name: string) => {
  const [geometry, color, place] = SHAPES[id]!;
  return `const ${name} = new THREE.Mesh(new THREE.${geometry}, new THREE.MeshStandardMaterial({ color: ${color} }));${place ? `\n${place.replace(/OBJECT/g, name)}` : ""}`;
};
const indent = (text: string) => text.replace(/^(?=.)/gm, "  ");
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const THREE: Readonly<Record<string, Recipe>> = {
  lights: {
    title: "lights", name: "addLights", three: true, doc: "Adds soft light from everywhere and a sun.", usage: "addLights(scene);",
    code: `function NAME(scene«: THREE.Scene»)«: void» {\n${indent(LIGHTS)}\n}`,
    inline: { needs: ["scene"], code: LIGHTS, declares: "ambient sun" },
  },
  controls: {
    title: "orbit controls", name: "createControls", three: true, addons: ["OrbitControls"], doc: "Lets the mouse or touch turn, zoom and move the camera.", usage: "createControls(camera, renderer);",
    code: `function NAME(camera«: THREE.Camera», renderer«: THREE.WebGLRenderer»)«: OrbitControls» {\n  return new OrbitControls(camera, renderer.domElement);\n}`,
    inline: { needs: ["camera", "renderer"], code: "const controls = new OrbitControls(camera, renderer.domElement);", declares: "controls" },
  },
  resize: {
    title: "resize handling", name: "handleResize", three: true, doc: "Keeps the picture as large as the window.", usage: "handleResize(camera, renderer);",
    code: `function NAME(camera«: THREE.PerspectiveCamera», renderer«: THREE.WebGLRenderer»)«: void» {\n${indent(RESIZE)}\n}`,
    inline: { needs: ["camera", "renderer"], code: RESIZE },
  },
  loadModel: {
    title: "a model loader", name: "loadModel", three: true, addons: ["GLTFLoader"], doc: "Loads a .glb or .gltf model.", usage: "scene.add(await loadModel(\"/models/robot.glb\"));",
    code: `async function NAME(url«: string»)«: Promise<THREE.Object3D>» {\n  const model = await new GLTFLoader().loadAsync(url);\n  return model.scene;\n}`,
  },
  pickObject: {
    title: "click detection", name: "pickObject", three: true, doc: "The nearest object under the pointer, if any.", usage: "renderer.domElement.addEventListener(\"click\", (event) => pickObject(event, camera, scene.children, renderer.domElement));",
    code: `function NAME(event«: MouseEvent», camera«: THREE.Camera», objects«: THREE.Object3D[]», canvas«: HTMLElement»)«: THREE.Object3D | undefined» {
  const box = canvas.getBoundingClientRect();
  const x = ((event.clientX - box.left) / box.width) * 2 - 1;
  const y = -((event.clientY - box.top) / box.height) * 2 + 1;
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(new THREE.Vector2(x, y), camera);
  return raycaster.intersectObjects(objects)[0]?.object;
}`,
  },
  ...Object.fromEntries(Object.keys(SHAPES).map((id): [string, Recipe] => [id, {
    title: `a ${id}`, name: `create${capital(id)}`, three: true, doc: `Creates a ${id}. It needs light to be visible.`, usage: `scene.add(create${capital(id)}());`,
    code: `function NAME()«: THREE.Mesh» {\n${indent(mesh(id, id))}\n  return ${id};\n}`,
    inline: { needs: ["scene"], code: `${mesh(id, "OBJECT")}\nscene.add(OBJECT);`, declares: "OBJECT" },
  }])),
};

/** A whole scene: camera, renderer, resizing and render loop, plus the parts asked for. */
function scene(parts: readonly string[]): Recipe {
  const shapes = parts.filter((p) => p in SHAPES);
  // Without light, the shapes would be black.
  const lit = parts.includes("lights") || shapes.length > 0;
  const controls = parts.includes("controls");
  const row = shapes.filter((id) => id !== "floor");
  const objects = shapes.map((id) => {
    const x = (row.indexOf(id) - (row.length - 1) / 2) * 1.5;
    return `${mesh(id, id)}\n${id !== "floor" && x !== 0 ? `${id}.position.x = ${x};\n` : ""}scene.add(${id});`;
  });
  const blocks = [
    "const scene = new THREE.Scene();\nscene.background = new THREE.Color(0x20242b);",
    "const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);\ncamera.position.set(2, 2, 4);\ncamera.lookAt(0, 0, 0);",
    'const renderer = new THREE.WebGLRenderer({ antialias: true });\nrenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));\nrenderer.domElement.style.display = "block";\ncontainer.append(renderer.domElement);',
    ...(lit ? [LIGHTS] : []),
    ...objects,
    ...(controls ? ["const controls = new OrbitControls(camera, renderer.domElement);\ncontrols.enableDamping = true;"] : []),
    'const resize = () => {\n  camera.aspect = window.innerWidth / window.innerHeight;\n  camera.updateProjectionMatrix();\n  renderer.setSize(window.innerWidth, window.innerHeight);\n};\nwindow.addEventListener("resize", resize);\nresize();',
    `renderer.setAnimationLoop(() => {\n${controls ? "  controls.update();\n" : ""}  renderer.render(scene, camera);\n});`,
    `const dispose = () => {\n  renderer.setAnimationLoop(null);\n  window.removeEventListener("resize", resize);\n${controls ? "  controls.dispose();\n" : ""}  renderer.dispose();\n  renderer.domElement.remove();\n};`,
  ];
  return {
    title: "a Three.js scene", name: "createScene", three: true, addons: controls ? ["OrbitControls"] : [],
    doc: "Shows a Three.js scene that fills the window. Call `dispose` to stop it.",
    usage: "const { scene } = createScene();  — and set `body { margin: 0 }` in your CSS",
    code: `function NAME(container«: HTMLElement» = document.body) {\n${indent(blocks.join("\n\n"))}\n\n  return { scene, camera, renderer${controls ? ", controls" : ""}, dispose };\n}`,
  };
}

export const recipeFor = (id: string, parts: readonly string[] = []): Recipe | undefined => (id === "scene" ? scene(parts) : (HELPERS[id] ?? THREE[id]));
export const RECIPE_IDS: readonly string[] = ["scene", ...Object.keys(HELPERS), ...Object.keys(THREE)];
