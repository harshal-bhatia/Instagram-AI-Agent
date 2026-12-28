import { defineConfig } from "vitest/config";

try {
  process.loadEnvFile(".env.local");
} catch {
  // No .env.local: the eval skips itself.
}

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    environment: "node",
    include: ["evals/**/*.eval.ts"],
    testTimeout: 10 * 60 * 1000,
  },
});
