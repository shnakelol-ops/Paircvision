import { defineConfig } from "vitest/config";

// Runs only the regression capture harness (the normal config ignores it).
export default defineConfig({
  test: { include: ["src/outcome-insights/regression/capture.harness.ts"] },
});
