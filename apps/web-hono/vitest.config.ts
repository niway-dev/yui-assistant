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
    server: {
      deps: {
        // Vitest externalizes node_modules by default, which would let
        // use-intl resolve its own React instead of the deduped copy below.
        // This is `test.server.deps`, not the top-level (dev-server) `server`
        // key — see apps/desktop/vitest.config.ts's "renderer" project for
        // the same combination on the same dependency.
        inline: [/use-intl/],
      },
    },
  },
  resolve: {
    // @invisible-assistant/i18n declares "react" as a loose "^19" peer
    // (this app pins "19.2.3" exactly), which bun's isolated linker can
    // resolve to a different patch for i18n's own node_modules. Without
    // deduping, two React copies end up in the module graph and every hook
    // throws "Invalid hook call".
    dedupe: ["react", "react-dom"],
  },
});
