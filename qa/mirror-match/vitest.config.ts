import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
export default defineConfig({
  resolve: { alias: { jspdf: fileURLToPath(new URL("./jspdf-stub.ts", import.meta.url)) } },
  test: { include: ["**/*.test.ts"], environment: "node", testTimeout: 1_200_000, fileParallelism: false },
});
