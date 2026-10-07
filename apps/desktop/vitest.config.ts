import { resolve } from "path";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

const alias = {
  "@shared": resolve(import.meta.dirname, "src/shared"),
  "@renderer": resolve(import.meta.dirname, "src/renderer/src"),
};

/**
 * Two suites in one run. The main-process code is plain Node (SQLite, fs), the
 * renderer needs a DOM — so they are separate projects rather than one config
 * with a shared environment.
 */
export default defineConfig({
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: "main",
          environment: "node",
          include: ["src/{main,preload,shared}/**/*.{test,spec}.ts", "scripts/**/*.test.ts"],
        },
      },
      {
        plugins: [react()],
        resolve: { alias },
        test: {
          name: "renderer",
          environment: "jsdom",
          globals: true,
          setupFiles: ["./src/renderer/src/test/setup.ts"],
          include: ["src/renderer/**/*.{test,spec}.{ts,tsx}"],
        },
      },
    ],
  },
});
