import { defineConfig } from "vitest/config";

export default defineConfig({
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
