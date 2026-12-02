import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Test against core sources so unit tests never depend on a stale build.
    alias: {
      "@koda/core": fileURLToPath(new URL("./packages/core/src/index.ts", import.meta.url)),
      "@koda/lang-ts": fileURLToPath(new URL("./packages/lang-ts/src/index.ts", import.meta.url)),
    },
  },
  test: {
    include: [
      "packages/*/test/**/*.test.ts",
      "bench/runner/test/**/*.test.ts",
      "scripts/test/**/*.test.ts",
    ],
    // Integration tests run inside a real VS Code instance (npm run test:integration).
    exclude: ["**/node_modules/**", "packages/extension/test/integration/**"],
  },
});
