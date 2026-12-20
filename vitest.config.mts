import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname) },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Replays run the full turn pipeline; allow for slow machines.
    testTimeout: 60_000,
    // The older scripts in tests/e2e and tests/stress are standalone tools, not test suites.
    exclude: ["tests/e2e/**", "tests/stress/**", "node_modules/**"],
  },
});
