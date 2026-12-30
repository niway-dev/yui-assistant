import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["convex/__tests__/**/*.test.ts"],
    environment: "node",
    testTimeout: 30_000,
    // Better Auth reads NODE_ENV once at import; a deployment runs in production, so keep its
    // origin checks on in tests too.
    env: { NODE_ENV: "development" },
    server: { deps: { inline: ["convex-test", "@convex-dev/better-auth"] } },
  },
});
