// Launches the INSTALLED VS Code with the extension under development. Never downloads VS Code.
import { runTests } from "@vscode/test-electron";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const extensionRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** KODA_VSCODE_PATH, else the default per-user Windows install location. */
export function vscodeExecutable() {
  const path =
    process.env.KODA_VSCODE_PATH ??
    (process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, "Programs", "Microsoft VS Code", "Code.exe") : "");
  if (!path || !existsSync(path)) {
    throw new Error(
      `VS Code executable not found${path ? ` at ${path}` : ""}. Set KODA_VSCODE_PATH to Code.exe. No download is attempted.`,
    );
  }
  return path;
}

/** The game fixture project, opened as the workspace during integration and perf runs. */
export const fixtureWorkspace = resolve(extensionRoot, "..", "..", "bench", "fixtures", "projects", "game");

/** Runs dist-test/suite.cjs once in an isolated, throwaway profile. Resolves on success. */
export async function launchTests(env = {}, workspace = fixtureWorkspace) {
  const sandbox = mkdtempSync(join(tmpdir(), "koda-vscode-"));
  try {
    await runTests({
      vscodeExecutablePath: vscodeExecutable(),
      extensionDevelopmentPath: extensionRoot,
      extensionTestsPath: join(extensionRoot, "dist-test", "suite.cjs"),
      launchArgs: [
        "--disable-extensions",
        `--user-data-dir=${join(sandbox, "user-data")}`,
        `--extensions-dir=${join(sandbox, "extensions")}`,
        "--disable-workspace-trust",
        "--skip-welcome",
        "--skip-release-notes",
        "--new-window",
        workspace,
      ],
      extensionTestsEnv: env,
    });
  } finally {
    try {
      rmSync(sandbox, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // A lingering VS Code helper process can briefly lock files; the temp dir is harmless.
    }
  }
}
