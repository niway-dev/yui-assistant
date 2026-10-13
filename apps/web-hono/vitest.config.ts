import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [tsconfigPaths(), react()],
  test: {
    environment: "jsdom",
    // @testing-library/react's auto-cleanup (unmounting after each test)
    // hooks into a global `afterEach` — without `globals`, nothing calls it
    // and every test's render stays in the DOM for the next one.
    globals: true,
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["./src/vitest.setup.ts"],
  },
});
