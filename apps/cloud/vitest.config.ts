import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["convex/__tests__/**/*.test.ts"],
    environment: "node",
    testTimeout: 30_000,
    // `NODE_ENV: "development"` only keeps NODE_ENV out of `"test"` so Better Auth's origin
    // checks stay on, matching `tests/helpers.ts`.
    env: { NODE_ENV: "development" },
    server: { deps: { inline: ["convex-test", "@convex-dev/better-auth"] } },
  },
});
