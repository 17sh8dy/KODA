import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  applyChangeset,
  checkPath,
  editFile,
  invertChangeset,
  sha256Hex,
  validateChangeset,
  type Changeset,
  type FileOperation,
  type PathProblem,
  type TextEdit,
} from "../src/index.js";

const nodeSha = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

/** Small deterministic PRNG (mulberry32) so property tests are reproducible. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("sha256Hex", () => {
  it("matches the FIPS 180-4 test vectors", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")).toBe(
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    );
  });

  it("matches Node's crypto on boundary lengths, unicode and lone surrogates", () => {
    const samples = ["a".repeat(55), "a".repeat(56), "a".repeat(63), "a".repeat(64), "a".repeat(65), "é ü ß", "日本語", "😀 emoji 😀", "line\r\nbreak\n", "\ud800 lone", "lone \udc00"];
    for (const s of samples) expect(sha256Hex(s)).toBe(nodeSha(s));
  });

  it("matches Node's crypto on random strings", () => {
    const next = rng(7);
    const alphabet = ["a", "Z", " ", "\n", "\r\n", "é", "日", "😀", "{", "}", "\u0000"];
    for (let i = 0; i < 300; i++) {
      let s = "";
      const length = Math.floor(next() * 200);
      for (let j = 0; j < length; j++) s += alphabet[Math.floor(next() * alphabet.length)];
      expect(sha256Hex(s)).toBe(nodeSha(s));
    }
  });
});

describe("checkPath (hostile paths)", () => {
  const cases: Array<[string, PathProblem | undefined]> = [
    ["src/player.ts", undefined],
    ["a/b/c.tsx", undefined],
    ["src/Player.MTS", undefined],
    ["", "empty"],
    ["/etc/passwd.ts", "absolute"],
    ["C:/x/a.ts", "drive_or_stream"],
    ["C:a.ts", "drive_or_stream"],
    ["a.ts:hidden", "drive_or_stream"],
    ["src\\a.ts", "backslash"],
    ["..\\a.ts", "backslash"],
    ["../a.ts", "traversal"],
    ["src/../../a.ts", "traversal"],
    ["src/./a.ts", "traversal"],
    ["src//a.ts", "empty_segment"],
    ["src/", "empty_segment"],
    ["a.ts.", "bad_character"],
    ["a.ts ", "bad_character"],
    ["a\u0000.ts", "bad_character"],
    ["a\n.ts", "bad_character"],
    ["a?.ts", "bad_character"],
    ["con.ts", "windows_reserved"],
    ["src/NUL.ts", "windows_reserved"],
    ["lpt1.tsx", "windows_reserved"],
    [".git/hooks/pre-commit.ts", "forbidden_directory"],
    ["node_modules/pkg/index.ts", "forbidden_directory"],
    ["src/Node_Modules/x.ts", "forbidden_directory"],
    [".vscode/tasks.ts", "forbidden_directory"],
    ["package.json", "unsupported_type"],
    ["package-lock.json", "unsupported_type"],
    ["tsconfig.json", "unsupported_type"],
    ["src/a.py", "unsupported_type"],
    ["src/noext", "unsupported_type"],
    [".ts", "unsupported_type"],
  ];
  for (const [path, expected] of cases) {
    it(`${JSON.stringify(path)} → ${expected ?? "ok"}`, () => {
      expect(checkPath(path)).toBe(expected);
    });
  }
});

describe("validateChangeset", () => {
  const h = sha256Hex("x");
  const edit = (path: string, edits: TextEdit[] = [{ start: 0, end: 1, newText: "y" }]): FileOperation => ({ kind: "edit", path, baseHash: h, edits });
  const codes = (cs: Changeset): string[] => {
    const v = validateChangeset(cs);
    return v.ok ? [] : v.errors.map((e) => e.code);
  };

  it("rejects an empty changeset", () => {
    expect(codes({ description: "d", operations: [] })).toEqual(["empty_changeset"]);
  });

  it("summarizes a valid changeset", () => {
    const v = validateChangeset({
      description: "d",
      operations: [edit("b.ts", [{ start: 0, end: 1, newText: "y" }, { start: 2, end: 2, newText: "z" }]), { kind: "create", path: "a.ts", content: "" }, { kind: "move", from: "m.ts", to: "n.ts", baseHash: h }],
    });
    expect(v.ok && v.summary).toMatchObject({ files: 3, edited: 1, textEdits: 2, created: 1, moved: 1, deleted: 0, paths: ["a.ts", "b.ts", "m.ts", "n.ts"], requiresExpansion: false });
  });

  it("asks for expansion above the file limit, but does not reject", () => {
    const operations = Array.from({ length: 26 }, (_, i) => edit(`f${i}.ts`));
    const v = validateChangeset({ description: "d", operations });
    expect(v.ok && v.summary.requiresExpansion).toBe(true);
  });

  it("rejects one bad path and reports it", () => {
    expect(codes({ description: "d", operations: [edit("ok.ts"), edit("../evil.ts")] })).toEqual(["bad_path"]);
  });

  it("rejects the same file twice, including case-only aliases", () => {
    expect(codes({ description: "d", operations: [edit("a.ts"), edit("a.ts")] })).toEqual(["duplicate_path"]);
    expect(codes({ description: "d", operations: [edit("Player.ts"), { kind: "create", path: "player.ts", content: "" }] })).toEqual(["duplicate_path"]);
    expect(codes({ description: "d", operations: [edit("a.ts"), { kind: "move", from: "b.ts", to: "a.ts", baseHash: h }] })).toEqual(["duplicate_path"]);
  });

  it("rejects moves onto themselves, bad hashes and bad edits", () => {
    expect(codes({ description: "d", operations: [{ kind: "move", from: "a.ts", to: "A.ts", baseHash: h }] })).toContain("move_to_self");
    expect(codes({ description: "d", operations: [{ kind: "delete", path: "a.ts", baseHash: "nope" }] })).toEqual(["bad_hash"]);
    expect(codes({ description: "d", operations: [edit("a.ts", [])] })).toEqual(["empty_edit_list"]);
    for (const bad of [
      [{ start: 2, end: 1, newText: "" }],
      [{ start: -1, end: 0, newText: "" }],
      [{ start: 0.5, end: 1, newText: "" }],
      [{ start: 0, end: 3, newText: "" }, { start: 2, end: 4, newText: "" }],
      [{ start: 5, end: 6, newText: "" }, { start: 0, end: 1, newText: "" }],
    ] as TextEdit[][]) {
      expect(codes({ description: "d", operations: [edit("a.ts", bad)] })).toEqual(["bad_edit"]);
    }
  });
});

describe("applyChangeset", () => {
  const files = new Map([
    ["src/a.ts", "export const speed = 1;\n"],
    ["src/b.ts", "import { speed } from './a';\nconsole.log(speed);\n"],
    ["src/old.ts", "// old\n"],
  ]);

  it("edits, creates, moves and deletes in one atomic step, without mutating the input", () => {
    const before = new Map(files);
    const cs: Changeset = {
      description: "mixed",
      operations: [
        editFile("src/a.ts", files.get("src/a.ts")!, [{ start: 13, end: 18, newText: "moveSpeed" }]),
        { kind: "create", path: "src/new.ts", content: "export {};\n" },
        { kind: "move", from: "src/old.ts", to: "src/older.ts", baseHash: sha256Hex("// old\n") },
        { kind: "delete", path: "src/b.ts", baseHash: sha256Hex(files.get("src/b.ts")!) },
      ],
    };
    const result = applyChangeset(cs, files);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.files.get("src/a.ts")).toBe("export const moveSpeed = 1;\n");
    expect(result.files.get("src/new.ts")).toBe("export {};\n");
    expect(result.files.get("src/older.ts")).toBe("// old\n");
    expect(result.files.has("src/old.ts")).toBe(false);
    expect(result.files.has("src/b.ts")).toBe(false);
    expect(result.changes.map((c) => c.path)).toEqual(["src/a.ts", "src/new.ts", "src/old.ts", "src/older.ts", "src/b.ts"]);
    expect(files).toEqual(before); // input untouched
  });

  it("aborts everything when one file is stale", () => {
    const cs: Changeset = {
      description: "stale",
      operations: [
        editFile("src/a.ts", files.get("src/a.ts")!, [{ start: 0, end: 6, newText: "const" }]),
        editFile("src/b.ts", "something else", [{ start: 0, end: 1, newText: "x" }]),
      ],
    };
    const result = applyChangeset(cs, files);
    expect(result).toMatchObject({ ok: false, error: { code: "stale_base", path: "src/b.ts" } });
  });

  it("reports missing files, existing targets (even case-only) and out-of-range edits", () => {
    const h = sha256Hex("x");
    expect(applyChangeset({ description: "d", operations: [{ kind: "delete", path: "src/gone.ts", baseHash: h }] }, files)).toMatchObject({ ok: false, error: { code: "missing_file" } });
    expect(applyChangeset({ description: "d", operations: [{ kind: "create", path: "src/a.ts", content: "" }] }, files)).toMatchObject({ ok: false, error: { code: "already_exists" } });
    expect(applyChangeset({ description: "d", operations: [{ kind: "create", path: "SRC/A.ts", content: "" }] }, files)).toMatchObject({ ok: false, error: { code: "already_exists" } });
    expect(applyChangeset({ description: "d", operations: [{ kind: "move", from: "src/old.ts", to: "src/b.ts", baseHash: sha256Hex("// old\n") }] }, files)).toMatchObject({ ok: false, error: { code: "already_exists" } });
    expect(
      applyChangeset({ description: "d", operations: [editFile("src/old.ts", "// old\n", [{ start: 0, end: 999, newText: "" }])] }, files),
    ).toMatchObject({ ok: false, error: { code: "edit_out_of_range" } });
  });

  it("refuses an invalid changeset before looking at any file", () => {
    const result = applyChangeset({ description: "d", operations: [{ kind: "create", path: "../x.ts", content: "" }] }, files);
    expect(result).toMatchObject({ ok: false, error: { code: "invalid_changeset" } });
  });
});

describe("invertChangeset", () => {
  it("undoes a rename-style multi-file edit exactly", () => {
    const files = new Map([
      ["a.ts", "export const speed = 1;\n"],
      ["b.ts", "import { speed } from './a';\nspeed + speed;\n"],
    ]);
    const cs: Changeset = {
      description: "Rename speed to moveSpeed",
      operations: [
        editFile("a.ts", files.get("a.ts")!, [{ start: 13, end: 18, newText: "moveSpeed" }]),
        editFile("b.ts", files.get("b.ts")!, [
          { start: 9, end: 14, newText: "moveSpeed" },
          { start: 29, end: 34, newText: "moveSpeed" },
          { start: 37, end: 42, newText: "moveSpeed" },
        ]),
      ],
    };
    const applied = applyChangeset(cs, files);
    const inverse = invertChangeset(cs, files);
    expect(applied.ok && inverse.ok).toBe(true);
    if (!applied.ok || !inverse.ok) return;
    expect(inverse.inverse.description).toBe("Undo: Rename speed to moveSpeed");
    const restored = applyChangeset(inverse.inverse, applied.files);
    expect(restored.ok && restored.files).toEqual(files);
  });

  it("refuses to undo over a file that changed since", () => {
    const files = new Map([["a.ts", "let x = 1;\n"]]);
    const cs: Changeset = { description: "d", operations: [editFile("a.ts", files.get("a.ts")!, [{ start: 4, end: 5, newText: "y" }])] };
    const applied = applyChangeset(cs, files);
    const inverse = invertChangeset(cs, files);
    if (!applied.ok || !inverse.ok) throw new Error("setup failed");
    const edited = new Map(applied.files).set("a.ts", "let y = 1; // user edit\n");
    expect(applyChangeset(inverse.inverse, edited)).toMatchObject({ ok: false, error: { code: "stale_base" } });
  });

  it("does not invert a changeset that cannot be applied", () => {
    const files = new Map([["a.ts", "x"]]);
    const cs: Changeset = { description: "d", operations: [{ kind: "delete", path: "a.ts", baseHash: sha256Hex("different") }] };
    expect(invertChangeset(cs, files)).toMatchObject({ ok: false, error: { code: "stale_base" } });
  });

  it("property: apply then invert restores the original bytes (500 random changesets)", () => {
    const next = rng(2026);
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]!;
    const alphabet = ["a", "b", "speed", " ", "\n", "\r\n", "é", "日", "😀", "{", "}", ";"];
    const text = (max: number): string => {
      let s = "";
      for (let i = Math.floor(next() * max); i > 0; i--) s += pick(alphabet);
      return s;
    };
    // Edits must not split a surrogate pair; real language-service offsets never do.
    const boundary = (s: string, i: number): number => (i > 0 && i < s.length && /[\udc00-\udfff]/.test(s[i]!) && /[\ud800-\udbff]/.test(s[i - 1]!) ? i - 1 : i);

    const exercised = { rounds: 0, edit: 0, delete: 0, move: 0, create: 0, multiEdit: 0 };
    for (let round = 0; round < 500; round++) {
      const files = new Map<string, string>();
      const names = ["a", "b", "c", "d", "e", "f"].map((n) => `src/${n}.ts`);
      for (const n of names) if (next() < 0.8) files.set(n, text(60));
      const operations: FileOperation[] = [];
      const used = new Set<string>();
      for (const [path, content] of files) {
        const roll = next();
        if (roll < 0.5) {
          const edits: TextEdit[] = [];
          let cursor = 0;
          for (let k = Math.floor(next() * 4) + 1; k > 0 && cursor <= content.length; k--) {
            const start = boundary(content, cursor + Math.floor(next() * (content.length - cursor + 1)));
            const end = boundary(content, Math.min(content.length, start + Math.floor(next() * 6)));
            edits.push({ start, end: Math.max(start, end), newText: text(8) });
            cursor = Math.max(start, end);
          }
          operations.push(editFile(path, content, edits));
          used.add(path);
        } else if (roll < 0.65) {
          operations.push({ kind: "delete", path, baseHash: sha256Hex(content) });
          used.add(path);
        } else if (roll < 0.8) {
          const to = `src/moved-${path.slice(4)}`;
          operations.push({ kind: "move", from: path, to, baseHash: sha256Hex(content) });
          used.add(path);
        }
      }
      if (next() < 0.5) operations.push({ kind: "create", path: "src/created.ts", content: text(30) });
      if (operations.length === 0) continue;

      exercised.rounds++;
      for (const op of operations) {
        exercised[op.kind]++;
        if (op.kind === "edit" && op.edits.length > 1) exercised.multiEdit++;
      }
      const cs: Changeset = { description: `round ${round}`, operations };
      const applied = applyChangeset(cs, files);
      const inverse = invertChangeset(cs, files);
      expect(applied.ok, `round ${round} apply`).toBe(true);
      expect(inverse.ok, `round ${round} invert`).toBe(true);
      if (!applied.ok || !inverse.ok) return;
      const restored = applyChangeset(inverse.inverse, applied.files);
      expect(restored.ok, `round ${round} undo`).toBe(true);
      if (!restored.ok) return;
      expect([...restored.files.entries()].sort()).toEqual([...files.entries()].sort());
    }
    // Guard against a vacuous property test: every kind of operation must really have been used.
    expect(exercised.rounds).toBeGreaterThan(450);
    for (const kind of ["edit", "delete", "move", "create", "multiEdit"] as const) expect(exercised[kind], kind).toBeGreaterThan(100);
  });
});
